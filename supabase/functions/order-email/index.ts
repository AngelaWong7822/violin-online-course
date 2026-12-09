// order-email: admins send the "order shipped" e-mail from admin.html.
//   POST /functions/v1/order-email   { order_id }
//   Authorization: Bearer <admin's access token>
// Sends once per order (orders.shipped_email_at); returns { sent: true }
// or { error: 'already_sent' | 'forbidden' | … }.
//
// Deploy: supabase functions deploy order-email --no-verify-jwt
// Secrets: RESEND_API_KEY (see _shared/email.ts).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { sendEmail, orderShippedEmail } from '../_shared/email.ts';

const ALLOWED_ORIGINS = [
  'https://academy.tomlee-violin.com',
  'https://angelawong7822.github.io',
  'http://localhost:5180',
];

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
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

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });

  // Admins only
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: userData } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  const user = userData?.user;
  if (!user) return reply(origin, 401, { error: 'not_logged_in' });
  const { data: isAdmin } = await admin.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (!isAdmin) return reply(origin, 403, { error: 'forbidden' });

  let body: { order_id?: string };
  try {
    body = await req.json();
  } catch {
    return reply(origin, 400, { error: 'bad_request' });
  }

  const { data: order, error } = await admin.from('orders').select('*').eq('id', String(body.order_id || '')).maybeSingle();
  if (error) return reply(origin, 500, { error: 'server_error' });
  if (!order) return reply(origin, 404, { error: 'not_found' });
  if (order.shipped_email_at) return reply(origin, 409, { error: 'already_sent', at: order.shipped_email_at });

  const sent = await sendEmail({ to: order.customer_email, ...orderShippedEmail(order) });
  if (!sent) return reply(origin, 502, { error: 'send_failed' });

  const at = new Date().toISOString();
  await admin.from('orders').update({ shipped_email_at: at }).eq('id', order.id);
  return reply(origin, 200, { sent: true, at });
});
