// create-shop-checkout: start a Stripe Checkout payment for a shop item
// (樂器商店). Same set-up as create-checkout:
//   POST /functions/v1/create-shop-checkout
//     { variant_id, quantity, return_base }   (delivery only, Hong Kong)
//   Authorization: Bearer <user access token>
// Returns { url }. Price, stock and delivery fee always come from the database.
// The stripe-webhook function records the order and takes the stock.
//
// Deploy: supabase functions deploy create-shop-checkout --no-verify-jwt
// Secrets: STRIPE_SECRET_KEY (shared with create-checkout), optional
// ALLOWED_ORIGINS / PAYMENT_METHODS.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const DEFAULT_ORIGINS = [
  'https://academy.tomlee-violin.com',
  'https://angelawong7822.github.io',
  'http://localhost:5180',
];
const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || DEFAULT_ORIGINS.join(','))
  .split(',').map((s) => s.trim()).filter(Boolean);
const PAYMENT_METHODS = (Deno.env.get('PAYMENT_METHODS') || 'card,alipay,wechat_pay')
  .split(',').map((s) => s.trim()).filter(Boolean);
const MAX_QUANTITY = 10;

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function reply(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

/** Stripe's API takes form-encoded bodies with bracket keys. */
function formEncode(data: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (typeof item === 'object') formEncode(item as Record<string, unknown>, `${name}[${i}]`, out);
        else out.append(`${name}[${i}]`, String(item));
      });
    } else if (typeof value === 'object') {
      formEncode(value as Record<string, unknown>, name, out);
    } else {
      out.append(name, String(value));
    }
  }
  return out;
}

function safeReturnBase(raw: unknown): string {
  try {
    const url = new URL(String(raw));
    if (ALLOWED_ORIGINS.includes(url.origin)) return url.origin + url.pathname.replace(/[^/]*$/, '');
  } catch { /* fall through */ }
  return `${ALLOWED_ORIGINS[0]}/`;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });

  // 1. Who is buying?
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: userError } = token
    ? await admin.auth.getUser(token)
    : { data: { user: null }, error: null };
  const user = userData?.user;
  if (userError || !user) return reply(origin, 401, { error: 'not_logged_in' });

  let body: { variant_id?: string; quantity?: number; fulfilment?: string; return_base?: string };
  try {
    body = await req.json();
  } catch {
    return reply(origin, 400, { error: 'bad_request' });
  }
  const quantity = Number(body.quantity || 1);
  const fulfilment = 'delivery'; // no pickup: every order is delivered
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return reply(origin, 400, { error: 'bad_request' });
  }

  // 2. Profile must be complete (name + WhatsApp)
  const { data: profile } = await admin.from('profiles').select('id').eq('id', user.id).maybeSingle();
  if (!profile) return reply(origin, 400, { error: 'no_profile' });

  // 3. Item, price, stock
  const { data: variant, error: variantError } = await admin
    .from('product_variants')
    .select('id, label, price_hkd, stock, products(id, slug, brand, name, status)')
    .eq('id', String(body.variant_id || ''))
    .maybeSingle();
  if (variantError) return reply(origin, 500, { error: 'server_error' });
  // deno-lint-ignore no-explicit-any
  const product = variant?.products as any;
  if (!variant || !product || product.status !== 'published') {
    return reply(origin, 404, { error: 'not_available' });
  }
  if (variant.stock < quantity) return reply(origin, 409, { error: 'out_of_stock', stock: variant.stock });

  // 4. Pickup / delivery from the shop settings
  const { data: settings } = await admin.from('shop_settings').select('*').eq('id', 1).maybeSingle();
  if (!settings) return reply(origin, 500, { error: 'server_error' });
  if (!settings.delivery_enabled) return reply(origin, 400, { error: 'fulfilment_unavailable' });

  const subtotal = variant.price_hkd * quantity;
  const freeDelivery = settings.free_delivery_over_hkd != null && subtotal >= settings.free_delivery_over_hkd;
  const shippingFee = freeDelivery ? 0 : settings.delivery_fee_hkd;
  const itemName = [product.brand, product.name].filter((s: string) => s && !s.startsWith('[')).join(' ');

  // 5. Stripe Checkout Session
  const base = safeReturnBase(body.return_base);
  const params = formEncode({
    mode: 'payment',
    locale: 'zh-HK',
    adaptive_pricing: { enabled: false },
    customer_email: user.email,
    client_reference_id: user.id,
    allowed_payment_method_types: PAYMENT_METHODS,
    payment_method_options: PAYMENT_METHODS.includes('wechat_pay') ? { wechat_pay: { client: 'web' } } : undefined,
    line_items: [{
      quantity,
      price_data: {
        currency: 'hkd',
        unit_amount: variant.price_hkd * 100,
        product_data: { name: `${itemName || product.name}（${variant.label}）` },
      },
    }],
    // Delivery address and phone (Hong Kong only)
    shipping_address_collection: { allowed_countries: ['HK'] },
    phone_number_collection: { enabled: true },
    shipping_options: [{
      shipping_rate_data: {
        type: 'fixed_amount',
        display_name: shippingFee ? '送貨（香港）' : '送貨（香港，免運費）',
        fixed_amount: { amount: shippingFee * 100, currency: 'hkd' },
      },
    }],
    metadata: {
      kind: 'shop',
      user_id: user.id,
      product_id: product.id,
      variant_id: variant.id,
      quantity,
      fulfilment,
    },
    payment_intent_data: {
      description: `樂器商店：${itemName || product.name}（${variant.label}）x ${quantity}`,
      metadata: { kind: 'shop', user_id: user.id, variant_id: variant.id },
    },
    success_url: `${base}my-courses.html?order={CHECKOUT_SESSION_ID}#orders`,
    cancel_url: `${base}product.html?p=${encodeURIComponent(product.slug)}`,
  });

  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${Deno.env.get('STRIPE_SECRET_KEY')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });
  const session = await stripeRes.json();
  if (!stripeRes.ok) {
    console.error('Stripe error', session?.error?.message);
    return reply(origin, 502, { error: 'stripe_error', message: session?.error?.message });
  }
  return reply(origin, 200, { url: session.url });
});
