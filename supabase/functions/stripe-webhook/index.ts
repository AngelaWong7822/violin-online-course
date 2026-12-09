// stripe-webhook: Stripe tells us a payment finished (or was refunded).
// Handles both course payments (open the course) and 樂器商店 orders
// (metadata.kind = 'shop': record the order, take the stock).
//
// Stripe → POST /functions/v1/stripe-webhook
// Events to subscribe to in Stripe (Developers → Webhooks):
//   checkout.session.completed
//   checkout.session.async_payment_succeeded
//   charge.refunded
//
// Every request is checked against STRIPE_WEBHOOK_SECRET (whsec_…), so only
// Stripe can open courses. Repeated deliveries are harmless: one Checkout
// Session can create only one enrollment.
// Deploy with JWT verification OFF (Stripe has no Supabase login):
//   supabase functions deploy stripe-webhook --no-verify-jwt
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  sendEmail, STUDIO_EMAIL, orderConfirmationEmail, adminNewOrderEmail, courseConfirmationEmail, refundEmail,
} from '../_shared/email.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Check the Stripe-Signature header (t=…,v1=…) against the raw body. */
async function verifySignature(payload: string, header: string | null, secret: string) {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.split('='));
  const timestamp = parts.find(([k]) => k === 't')?.[1];
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!timestamp || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const expected = toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${payload}`)));
  return signatures.some((sig) => safeEqual(sig, expected));
}

function addMonths(date: Date, months: number) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0); // e.g. 31 Jan + 1 month → 28/29 Feb
  return d;
}

// deno-lint-ignore no-explicit-any
async function openCourse(session: any) {
  if (session.payment_status !== 'paid') return 'not paid yet';
  const userId = session.metadata?.user_id || session.client_reference_id;
  const courseId = session.metadata?.course_id;
  if (!userId || !courseId) throw new Error(`session ${session.id} has no user/course metadata`);

  // Access period from the course itself (fallback: metadata, then 12)
  const { data: course } = await admin.from('courses').select('title, slug, access_months').eq('id', courseId).maybeSingle();
  const months = Number(course?.access_months || session.metadata?.access_months || 12);

  const now = new Date();
  const { data: inserted, error } = await admin.from('enrollments').upsert({
    user_id: userId,
    course_id: courseId,
    status: 'active',
    source: 'stripe',
    amount_hkd: Math.round((session.amount_total || 0) / 100),
    starts_at: now.toISOString(),
    expires_at: addMonths(now, months).toISOString(),
    stripe_checkout_session_id: session.id,
    stripe_payment_intent_id: typeof session.payment_intent === 'string' ? session.payment_intent : null,
  }, { onConflict: 'stripe_checkout_session_id', ignoreDuplicates: true }).select('id, amount_hkd, expires_at');
  if (error) throw error;
  if (!inserted?.length) return 'already enrolled';

  // Confirmation e-mail (once; a failed e-mail does not fail the payment)
  const enrolment = inserted[0];
  const { data: profile } = await admin.from('profiles').select('name').eq('id', userId).maybeSingle();
  const to = session.customer_details?.email || session.customer_email;
  const sent = course && await sendEmail({
    to,
    ...courseConfirmationEmail({
      name: profile?.name, title: course.title, slug: course.slug,
      amount: enrolment.amount_hkd, expiresAt: enrolment.expires_at,
    }),
  });
  if (sent) await admin.from('enrollments').update({ confirmation_email_at: new Date().toISOString() }).eq('id', enrolment.id);
  return 'enrolled';
}

// deno-lint-ignore no-explicit-any
function formatAddress(address: any) {
  if (!address) return null;
  return [address.line1, address.line2, address.city, address.state]
    .filter(Boolean).join(', ') || null;
}

// deno-lint-ignore no-explicit-any
async function recordOrder(session: any) {
  if (session.payment_status !== 'paid') return 'not paid yet';
  const meta = session.metadata || {};
  const userId = meta.user_id || session.client_reference_id;
  if (!userId || !meta.variant_id) throw new Error(`session ${session.id} has no shop metadata`);

  const { data: variant } = await admin
    .from('product_variants')
    .select('id, label, products(id, brand, name)')
    .eq('id', meta.variant_id)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const product = variant?.products as any;
  const { data: profile } = await admin.from('profiles').select('name, whatsapp').eq('id', userId).maybeSingle();

  const quantity = Number(meta.quantity || 1);
  const shippingHkd = Math.round((session.shipping_cost?.amount_total || 0) / 100);
  const amountHkd = Math.round((session.amount_total || 0) / 100);
  const shipping = session.collected_information?.shipping_details || session.shipping_details || null;
  const brand = product?.brand && !String(product.brand).startsWith('[') ? `${product.brand} ` : '';

  const { data: inserted, error } = await admin.from('orders').upsert({
    user_id: userId,
    product_id: product?.id || meta.product_id || null,
    variant_id: variant?.id || null,
    product_name: product ? `${brand}${product.name}` : '（貨品已刪除）',
    variant_label: variant?.label || '',
    quantity,
    unit_price_hkd: Math.round((amountHkd - shippingHkd) / quantity),
    shipping_hkd: shippingHkd,
    amount_hkd: amountHkd,
    fulfilment: meta.fulfilment === 'delivery' ? 'delivery' : 'pickup',
    customer_name: profile?.name || session.customer_details?.name || '',
    customer_whatsapp: profile?.whatsapp || '',
    customer_email: session.customer_details?.email || session.customer_email || '',
    shipping_name: shipping?.name || null,
    shipping_phone: session.customer_details?.phone || null,
    shipping_address: formatAddress(shipping?.address),
    status: 'paid',
    stripe_checkout_session_id: session.id,
    stripe_payment_intent_id: typeof session.payment_intent === 'string' ? session.payment_intent : null,
    paid_at: new Date().toISOString(),
  }, { onConflict: 'stripe_checkout_session_id', ignoreDuplicates: true }).select('*');
  if (error) throw error;
  if (!inserted?.length) return 'order already recorded';

  // Only the first delivery of this event creates the row → take stock once.
  const order = inserted[0];
  if (variant?.id) {
    const { error: stockError } = await admin.rpc('shop_take_stock', { p_variant: variant.id, p_qty: quantity });
    if (stockError) console.error('stock', stockError.message);
  }

  // E-mails: confirmation to the customer, notice to the studio
  const stamps: Record<string, string> = {};
  if (await sendEmail({ to: order.customer_email, ...orderConfirmationEmail(order) })) {
    stamps.confirmation_email_at = new Date().toISOString();
  }
  if (await sendEmail({ to: STUDIO_EMAIL, replyTo: order.customer_email || undefined, ...adminNewOrderEmail(order) })) {
    stamps.admin_email_at = new Date().toISOString();
  }
  if (Object.keys(stamps).length) await admin.from('orders').update(stamps).eq('id', order.id);
  return 'order recorded';
}

// deno-lint-ignore no-explicit-any
async function handleRefund(charge: any) {
  // Full refund closes access / marks the order refunded; every new refund
  // (full or partial) is e-mailed once (refunded_hkd remembers what was sent).
  if (!charge.payment_intent) return 'no payment intent';
  const refundedTotal = Math.round((charge.amount_refunded || 0) / 100);
  const full = Boolean(charge.refunded);
  const results: string[] = [];

  // Shop orders
  const { data: orders, error: orderError } = await admin
    .from('orders').select('*').eq('stripe_payment_intent_id', charge.payment_intent);
  if (orderError) throw orderError;
  for (const o of orders || []) {
    const before = o.refunded_hkd || 0;
    const change: Record<string, unknown> = {};
    if (full) change.status = 'refunded';
    if (refundedTotal > before) change.refunded_hkd = refundedTotal;
    if (!Object.keys(change).length) continue;
    const { error } = await admin.from('orders').update(change).eq('id', o.id);
    if (error) throw error;
    if (refundedTotal > before) {
      await sendEmail({
        to: o.customer_email,
        ...refundEmail({
          name: o.customer_name,
          item: `${o.product_name}（${o.variant_label}）× ${o.quantity}`,
          reference: `訂單 #${o.order_no}`,
          refundNow: refundedTotal - before,
          refundTotal: refundedTotal,
          paid: o.amount_hkd,
          full,
        }),
      });
    }
    results.push(`order #${o.order_no}`);
  }

  // Course enrollments
  const { data: enrolments, error: enrolError } = await admin
    .from('enrollments')
    .select('id, user_id, amount_hkd, refunded_hkd, courses(title)')
    .eq('stripe_payment_intent_id', charge.payment_intent);
  if (enrolError) throw enrolError;
  for (const e of enrolments || []) {
    const before = e.refunded_hkd || 0;
    const change: Record<string, unknown> = {};
    if (full) change.status = 'refunded';
    if (refundedTotal > before) change.refunded_hkd = refundedTotal;
    if (!Object.keys(change).length) continue;
    const { error } = await admin.from('enrollments').update(change).eq('id', e.id);
    if (error) throw error;
    if (refundedTotal > before) {
      const { data: userData } = await admin.auth.admin.getUserById(e.user_id);
      const { data: profile } = await admin.from('profiles').select('name').eq('id', e.user_id).maybeSingle();
      // deno-lint-ignore no-explicit-any
      const title = (e.courses as any)?.title || '網上課程';
      await sendEmail({
        to: userData?.user?.email || charge.billing_details?.email,
        ...refundEmail({
          name: profile?.name,
          item: title,
          reference: `課程「${title}」`,
          refundNow: refundedTotal - before,
          refundTotal: refundedTotal,
          paid: e.amount_hkd || 0,
          full,
        }),
      });
    }
    results.push('enrollment');
  }
  return results.length ? `refund: ${results.join(', ')}` : 'refund: nothing to update';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

  const payload = await req.text();
  const ok = await verifySignature(
    payload,
    req.headers.get('Stripe-Signature'),
    Deno.env.get('STRIPE_WEBHOOK_SECRET') || '',
  );
  if (!ok) return new Response('invalid signature', { status: 400 });

  const event = JSON.parse(payload);
  try {
    let result = 'ignored';
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        result = event.data.object?.metadata?.kind === 'shop'
          ? await recordOrder(event.data.object)
          : await openCourse(event.data.object);
        break;
      case 'charge.refunded':
        result = await handleRefund(event.data.object);
        break;
    }
    console.log(event.type, event.id, result);
    return new Response(JSON.stringify({ received: true, result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    // 500 makes Stripe retry later
    console.error(event.type, event.id, err);
    return new Response('error', { status: 500 });
  }
});
