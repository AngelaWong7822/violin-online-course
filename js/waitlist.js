// "推出時通知我": members join a course's waiting list (course_waitlist).
// Not logged in → log in first, then come back to the course page and join.
import { getClient, supabaseConfigured } from './supabase.js';
import { getSession, getProfile } from './auth.js';
import { toast } from './layout.js';

const DONE_LABEL = '已登記 · 推出時通知閣下';

/** Course ids the logged-in member is already waiting for. */
async function myWaitlist() {
  if (!supabaseConfigured() || !(await getSession())) return new Set();
  const sb = await getClient();
  const { data, error } = await sb.from('course_waitlist').select('course_id');
  if (error) return new Set();
  return new Set(data.map((r) => r.course_id));
}

function markDone(button) {
  button.textContent = DONE_LABEL;
  button.disabled = true;
}

async function join(button) {
  const { course, slug } = button.dataset;
  const back = `course.html?c=${encodeURIComponent(slug)}&notify=1`;
  const session = await getSession();
  if (!session) {
    location.href = `login.html?next=${encodeURIComponent(back)}`;
    return;
  }
  // Name and WhatsApp are needed to contact them at launch.
  const profile = await getProfile(session.user.id).catch(() => null);
  if (!profile) {
    location.href = `account.html?setup=1&next=${encodeURIComponent(back)}`;
    return;
  }
  button.disabled = true;
  const sb = await getClient();
  const { error } = await sb.from('course_waitlist').insert({ user_id: session.user.id, course_id: course });
  if (error && error.code !== '23505') { // 23505 = already on the list
    console.error(error);
    button.disabled = false;
    toast('暫時未能登記，請稍後再試。', 3500);
    return;
  }
  markDone(button);
  toast('已登記。課程推出時，我們會以 WhatsApp 或電郵通知閣下。', 4000);
}

/**
 * Wire every [data-notify] button inside root. With ?notify=1 in the URL
 * (back from login), join the first one automatically.
 */
export async function setUpNotifyButtons(root = document) {
  const buttons = [...root.querySelectorAll('[data-notify]')];
  if (!buttons.length) return;
  const waiting = await myWaitlist();
  buttons.forEach((button) => {
    if (waiting.has(button.dataset.course)) markDone(button);
    else button.addEventListener('click', () => join(button));
  });
  const params = new URLSearchParams(location.search);
  if (params.get('notify') === '1') {
    params.delete('notify');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    const first = buttons.find((b) => !b.disabled);
    if (first) join(first);
  }
}
