// lesson-video: give a logged-in viewer a short-lived Bunny Stream player link.
//
// Called from lesson.html:
//   POST /functions/v1/lesson-video   { course_slug, lesson_number }
//   Authorization: Bearer <user access token>
// Returns { embed_url, expires_at }.
//
// Who may watch:
//   free lessons (number <= courses.free_lessons) → any logged-in user
//   other lessons → active, unexpired enrollment for the course
// Video IDs are only in public.lesson_media, which the website cannot read.
//
// Deploy with JWT verification OFF (the user token is checked below):
//   supabase functions deploy lesson-video --no-verify-jwt
//
// Secrets (Supabase → Edge Functions → Secrets):
//   BUNNY_TOKEN_KEY   Bunny → Stream → library → Security → Token authentication key
//   ALLOWED_ORIGINS   optional, comma separated; defaults below
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const DEFAULT_ORIGINS = [
  'https://academy.tomlee-violin.com',
  'https://angelawong7822.github.io',
  'http://localhost:5180',
];
const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || DEFAULT_ORIGINS.join(','))
  .split(',').map((s) => s.trim()).filter(Boolean);
const LINK_SECONDS = 2 * 60 * 60; // player link works for 2 hours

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
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(origin, 405, { error: 'method_not_allowed' });

  const tokenKey = Deno.env.get('BUNNY_TOKEN_KEY');
  if (!tokenKey) {
    console.error('BUNNY_TOKEN_KEY is not set');
    return reply(origin, 500, { error: 'not_configured' });
  }

  // 1. Who is watching?
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: userError } = token
    ? await admin.auth.getUser(token)
    : { data: { user: null }, error: null };
  const user = userData?.user;
  if (userError || !user) return reply(origin, 401, { error: 'not_logged_in' });

  let body: { course_slug?: string; lesson_number?: number };
  try {
    body = await req.json();
  } catch {
    return reply(origin, 400, { error: 'bad_request' });
  }
  const number = Number(body.lesson_number);
  if (!Number.isInteger(number) || number < 1) return reply(origin, 400, { error: 'bad_request' });

  // 2. Course and lesson
  const { data: course, error: courseError } = await admin
    .from('courses')
    .select('id, status, free_lessons')
    .eq('slug', String(body.course_slug || ''))
    .maybeSingle();
  if (courseError) return reply(origin, 500, { error: 'server_error' });
  if (!course || course.status !== 'published') return reply(origin, 404, { error: 'not_found' });

  const { data: lesson, error: lessonError } = await admin
    .from('lessons')
    .select('id')
    .eq('course_id', course.id)
    .eq('number', number)
    .maybeSingle();
  if (lessonError) return reply(origin, 500, { error: 'server_error' });
  if (!lesson) return reply(origin, 404, { error: 'not_found' });

  // 3. May this user watch it?
  if (number > course.free_lessons) {
    const { data: enrolled, error: enrolError } = await admin
      .from('enrollments')
      .select('id')
      .eq('user_id', user.id)
      .eq('course_id', course.id)
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString())
      .limit(1);
    if (enrolError) return reply(origin, 500, { error: 'server_error' });
    if (!enrolled || !enrolled.length) return reply(origin, 403, { error: 'not_enrolled' });
  }

  // 4. Video for this lesson
  const { data: media, error: mediaError } = await admin
    .from('lesson_media')
    .select('bunny_library_id, bunny_video_id')
    .eq('lesson_id', lesson.id)
    .maybeSingle();
  if (mediaError) {
    console.error('lesson_media', mediaError.message);
    return reply(origin, 500, { error: 'server_error' });
  }
  if (!media) return reply(origin, 404, { error: 'video_not_ready' });

  // 5. Signed, short-lived player link (Bunny embed token authentication):
  //    token = sha256_hex(token_key + video_id + expires)
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const signature = await sha256Hex(tokenKey + media.bunny_video_id + expires);
  const params = new URLSearchParams({
    token: signature,
    expires: String(expires),
    autoplay: 'false',
    preload: 'true',
    responsive: 'true',
  });
  const embedUrl = `https://iframe.mediadelivery.net/embed/${media.bunny_library_id}/${media.bunny_video_id}?${params}`;

  return reply(origin, 200, { embed_url: embedUrl, expires_at: new Date(expires * 1000).toISOString() });
});
