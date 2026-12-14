// Lesson page: lesson.html?c=<slug>&l=<number>
// Free lessons: any logged-in member. Other lessons: active enrollment.
// The video link comes from the lesson-video Edge Function, which checks
// access again on the server and returns a player link that expires.
// Progress: opening a lesson is recorded; it is marked finished when ~90% of
// the video has played (Bunny player events) or with the button.
import { getCourse } from './data.js';
import { mountLayout, esc, icons, formatHKD, toast } from './layout.js';
import { requireProfile, supabaseConfigured, getSession } from './auth.js';
import { getClient } from './supabase.js';
import { myEnrollment } from './checkout.js';
import { loadProgress, recordVisit, setCompleted } from './progress.js';

mountLayout();
const root = document.getElementById('page-root');
const DONE_RATIO = 0.9; // share of the video that counts as "watched"

const lockIcon = (cls = 'h-4 w-4') =>
  `<svg class="${cls} shrink-0" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
const doneIcon = '<span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#3E7A4B] text-white" title="已完成"><svg class="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

const lessonUrl = (slug, n) => `lesson.html?c=${encodeURIComponent(slug)}&l=${n}`;

// Page state
let user;
let course;
let lesson;
let enrolment;
let progress = {}; // { [lessonNumber]: { completed, viewedAt } }

const canWatch = (n) => n <= course.free_lessons || Boolean(enrolment);
const isDone = (n) => Boolean(progress[n]?.completed);

function notFound(message) {
  document.title = "找不到課堂 | Tom's Violin Studio";
  root.innerHTML = `
    <div class="flex flex-col items-center gap-4 py-24 text-center">
      <h1 class="section-title">找不到此課堂</h1>
      <p class="text-muted">${esc(message)}</p>
      <a href="my-courses.html" class="btn-primary">返回我的課程</a>
    </div>`;
}

function lockedPanel() {
  return `
    <div class="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-cream">
      <span class="flex h-14 w-14 items-center justify-center rounded-full bg-cream text-ink">${lockIcon('h-6 w-6')}</span>
      <p class="text-base font-medium">報讀課程後即可觀看此堂</p>
      <a href="course.html?c=${encodeURIComponent(course.slug)}#price" class="btn-primary px-6 py-3 text-[15px]">報讀完整課程 · ${formatHKD(course.price_hkd)}</a>
    </div>`;
}

const messagePanel = (text) =>
  `<div class="flex h-full items-center justify-center p-6 text-center text-[15px] leading-7 text-cream">${esc(text)}</div>`;

function sidebarItems() {
  return course.lessons.map((l) => {
    const active = l.number === lesson.number;
    let mark = '';
    if (!canWatch(l.number)) mark = `<span class="text-muted" title="需報讀">${lockIcon()}</span>`;
    else if (isDone(l.number)) mark = doneIcon;
    return `
      <li>
        <a href="${lessonUrl(course.slug, l.number)}"
           class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] no-underline ${active ? 'bg-cream font-bold text-ink' : 'text-ink hover:bg-sand'}"
           ${active ? 'aria-current="page"' : ''}>
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${active ? 'bg-white' : 'bg-cream'} font-serif text-sm font-bold text-gold-deep">${l.number}</span>
          <span class="min-w-0 flex-1 truncate">${esc(l.title)}</span>
          ${mark}
        </a>
      </li>`;
  }).join('');
}

function completeRow() {
  const done = isDone(lesson.number);
  return done
    ? `<p class="flex items-center gap-2 text-[15px] font-medium text-[#2F5D3A]">${doneIcon}已完成本堂</p>
       <button type="button" id="complete-btn" class="text-sm text-muted underline underline-offset-4">標記為未完成</button>`
    : `<p class="text-[15px] text-muted">看完影片後會自動標記為已完成。</p>
       <button type="button" id="complete-btn" class="btn-outline">✓ 標記為已完成</button>`;
}

function doneBanner() {
  const total = course.lessons.length;
  const allDone = enrolment && course.lessons.every((l) => isDone(l.number));
  if (!allDone) return '';
  return `
    <div class="alert alert-ok flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span class="text-[15px] font-medium">🎉 恭喜完成全部 ${total} 堂課程！</span>
      <a href="course.html?c=${encodeURIComponent(course.slug)}#price" class="font-medium">了解下一步</a>
    </div>`;
}

/** Redraw the parts that depend on progress. */
function refreshProgress() {
  document.getElementById('lesson-list').innerHTML = sidebarItems();
  const row = document.getElementById('complete-row');
  if (row) {
    row.innerHTML = completeRow();
    row.querySelector('#complete-btn').addEventListener('click', () => markDone(!isDone(lesson.number), true));
  }
  document.getElementById('done-banner').innerHTML = doneBanner();
}

async function markDone(done, byHand = false) {
  if (isDone(lesson.number) === done) return;
  const before = progress[lesson.number];
  progress[lesson.number] = { viewedAt: new Date(), ...before, completed: done };
  refreshProgress();
  try {
    await setCompleted(user.id, lesson.id, done);
    if (!byHand) toast('已完成本堂 ✓');
  } catch (err) {
    console.error(err);
    progress[lesson.number] = before;
    refreshProgress();
    if (byHand) toast('未能儲存，請稍後再試。', 3500);
  }
}

function render() {
  const total = course.lessons.length;
  const prev = course.lessons.find((l) => l.number === lesson.number - 1);
  const next = course.lessons.find((l) => l.number === lesson.number + 1);
  const free = lesson.number <= course.free_lessons;
  const open = canWatch(lesson.number);
  const points = (lesson.points || []).map((pt) => `
    <li class="flex items-start gap-3 text-[15px] leading-7">
      ${icons.check}
      <span><span class="font-medium">${esc(pt.name)}</span>${pt.detail ? `<span class="text-muted"> – ${esc(pt.detail)}</span>` : ''}</span>
    </li>`).join('');

  const navButton = (l, label, align) => l
    ? `<a href="${lessonUrl(course.slug, l.number)}" class="btn-outline flex-col ${align} gap-0.5 px-5 py-3">
         <span class="text-xs text-muted">${label}</span>
         <span class="max-w-[12em] truncate">第 ${l.number} 堂 · ${esc(l.title)}</span>
       </a>`
    : '<span></span>';

  const trialNote = !enrolment ? `
    <div class="card flex flex-col gap-3 bg-cream/40 p-5 sm:flex-row sm:items-center sm:justify-between">
      <p class="text-[15px] leading-7">${free ? '閣下正在免費試看。' : ''}報讀完整課程後，可於 ${course.access_months} 個月內無限次觀看全部 ${total} 堂。</p>
      <a href="course.html?c=${encodeURIComponent(course.slug)}#price" class="btn-primary shrink-0 px-6 py-3 text-[15px]">立即報讀</a>
    </div>` : '';

  document.title = `第 ${lesson.number} 堂 · ${lesson.title} | ${course.title}`;
  root.innerHTML = `
    <a href="course.html?c=${encodeURIComponent(course.slug)}" class="text-sm font-medium no-underline">‹ ${esc(course.title)}</a>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <span class="text-sm text-muted">第 ${lesson.number} 堂 / 共 ${total} 堂</span>
      ${free && !enrolment ? '<span class="tag bg-[#E3F0E3] text-[#2F5D3A]">免費試看</span>' : ''}
    </div>
    <h1 class="mt-1 font-serif text-2xl font-bold sm:text-3xl">${esc(lesson.title)}</h1>

    <div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div class="flex min-w-0 flex-col gap-8">
        <div class="flex flex-col gap-4">
          <div id="player" class="relative aspect-video overflow-hidden rounded-2xl bg-ink">
            ${open ? messagePanel('影片載入中…') : lockedPanel()}
          </div>
          ${open ? '<div id="complete-row" class="flex flex-wrap items-center justify-between gap-3"></div>' : ''}
          <div id="done-banner"></div>
        </div>

        ${points ? `
        <section aria-labelledby="points-title" class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 id="points-title" class="font-serif text-xl font-bold">本堂練習重點</h2>
            ${open ? `<div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <a href="points.html?c=${encodeURIComponent(course.slug)}&l=${lesson.number}" target="_blank" rel="noopener">⬇ 下載本堂 PDF</a>
              ${enrolment ? `<a href="points.html?c=${encodeURIComponent(course.slug)}" target="_blank" rel="noopener">⬇ 全課程 PDF</a>` : ''}
            </div>` : ''}
          </div>
          <ul class="flex flex-col gap-3">${points}</ul>
        </section>` : ''}

        <nav class="flex items-stretch justify-between gap-3" aria-label="上一堂及下一堂">
          ${navButton(prev, '上一堂', 'items-start')}
          ${navButton(next, '下一堂', 'items-end')}
        </nav>

        ${trialNote}
      </div>
      <aside class="card h-fit p-3 lg:sticky lg:top-6">
        <h2 class="px-3 pb-2 pt-1 text-sm font-bold text-muted">課程內容</h2>
        <ol id="lesson-list" class="flex flex-col gap-0.5"></ol>
        <a href="shop.html?cat=violin" class="mx-3 mb-1 mt-3 block border-t border-sand pt-3 text-sm no-underline">🎻 未有小提琴？選購入門套裝 ›</a>
      </aside>
    </div>`;
  refreshProgress();
  return open;
}

/**
 * Listen to the Bunny player (player.js protocol over postMessage) and call
 * onWatched once ~90% has played or the video ends.
 */
function trackPlayer(frame, onWatched) {
  let subscribed = false;
  let fired = false;
  const send = (msg) => frame.contentWindow?.postMessage(
    JSON.stringify({ context: 'player.js', version: '0.0.11', ...msg }), '*');
  const subscribe = () => {
    if (subscribed) return;
    subscribed = true;
    send({ method: 'addEventListener', value: 'timeupdate', listener: 'tvs-time' });
    send({ method: 'addEventListener', value: 'ended', listener: 'tvs-ended' });
  };
  window.addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow || !/^https:\/\/[a-z0-9.-]+\.mediadelivery\.net$/.test(event.origin)) return;
    let msg = event.data;
    if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch { return; }
    }
    if (!msg || msg.context !== 'player.js') return;
    if (msg.event === 'ready') { subscribe(); return; }
    if (fired) return;
    const v = msg.value || {};
    const almost = msg.event === 'timeupdate' && v.duration > 0 && v.seconds / v.duration >= DONE_RATIO;
    if (msg.event === 'ended' || almost) {
      fired = true;
      onWatched();
    }
  });
  // In case the "ready" message was missed, subscribe shortly after loading.
  frame.addEventListener('load', () => setTimeout(subscribe, 1500));
}

async function loadVideo() {
  const player = document.getElementById('player');
  const session = await getSession();
  const sb = await getClient();
  const { data, error } = await sb.functions.invoke('lesson-video', {
    body: { course_slug: course.slug, lesson_number: lesson.number },
    headers: { Authorization: `Bearer ${session?.access_token}` },
  });

  if (!error && data?.embed_url) {
    const frame = document.createElement('iframe');
    frame.title = `第 ${lesson.number} 堂 · ${lesson.title}`;
    frame.className = 'absolute inset-0 h-full w-full border-0';
    frame.allow = 'accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    player.replaceChildren(frame);
    trackPlayer(frame, () => markDone(true));
    frame.src = data.embed_url;
    return;
  }

  let code = data?.error;
  if (error?.context && typeof error.context.json === 'function') {
    try { code = (await error.context.json()).error; } catch { /* keep generic */ }
  }
  const messages = {
    not_logged_in: '登入狀態已失效，請重新登入後再試。',
    video_not_ready: '本堂影片即將上載，敬請期待。',
    not_found: '找不到此課堂的影片。',
  };
  if (code === 'not_enrolled') {
    player.innerHTML = lockedPanel();
    document.getElementById('complete-row')?.remove();
    return;
  }
  player.innerHTML = messagePanel(messages[code] || '暫時未能載入影片，請重新整理頁面或稍後再試。');
}

async function init() {
  if (!supabaseConfigured()) {
    root.innerHTML = '<div class="alert alert-info">上課功能尚未設定。</div>';
    return;
  }
  const params = new URLSearchParams(location.search);
  const slug = params.get('c');
  const number = Number(params.get('l') || 1);

  ({ user } = await requireProfile()); // login + profile first (free lessons are for members)

  try {
    course = slug ? await getCourse(slug) : null;
    if (!course || course.status !== 'published') {
      notFound('課程可能已下架或連結有誤。');
      return;
    }
    lesson = course.lessons.find((l) => l.number === number);
    if (!lesson) {
      notFound('課堂編號有誤。');
      return;
    }
    if (!lesson.id) {
      // An older cached data.js may not load lesson ids yet: look it up.
      const sb = await getClient();
      const { data } = await sb.from('lessons').select('id').eq('course_id', course.id).eq('number', number).maybeSingle();
      lesson.id = data?.id;
    }
    [enrolment, progress] = await Promise.all([
      myEnrollment(course.id).catch(() => null),
      loadProgress(course.id).then((p) => p[course.id] || {}).catch((err) => { console.error(err); return {}; }),
    ]);
    if (render()) {
      recordVisit(user.id, lesson.id).catch((err) => console.error('progress', err));
      await loadVideo();
    }
  } catch (err) {
    console.error(err);
    root.innerHTML = '<div class="alert alert-error">暫時未能載入課堂，請稍後再試。</div>';
  }
}

init();
