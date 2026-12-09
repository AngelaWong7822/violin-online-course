// Lesson page: lesson.html?c=<slug>&l=<number>
// Free lessons: any logged-in member. Other lessons: active enrollment.
// The video link comes from the lesson-video Edge Function, which checks
// access again on the server and returns a player link that expires.
import { getCourse } from './data.js';
import { mountLayout, esc, icons, formatHKD } from './layout.js';
import { requireProfile, supabaseConfigured, getSession } from './auth.js';
import { getClient } from './supabase.js';
import { myEnrollment } from './checkout.js';

mountLayout();
const root = document.getElementById('page-root');

const lockIcon = (cls = 'h-4 w-4') =>
  `<svg class="${cls} shrink-0" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;

const lessonUrl = (slug, n) => `lesson.html?c=${encodeURIComponent(slug)}&l=${n}`;

function notFound(message) {
  document.title = "找不到課堂 | Tom's Violin Studio";
  root.innerHTML = `
    <div class="flex flex-col items-center gap-4 py-24 text-center">
      <h1 class="section-title">找不到此課堂</h1>
      <p class="text-muted">${esc(message)}</p>
      <a href="my-courses.html" class="btn-primary">返回我的課程</a>
    </div>`;
}

function lockedPanel(course) {
  return `
    <div class="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-cream">
      <span class="flex h-14 w-14 items-center justify-center rounded-full bg-cream text-ink">${lockIcon('h-6 w-6')}</span>
      <p class="text-base font-medium">報讀課程後即可觀看此堂</p>
      <a href="course.html?c=${encodeURIComponent(course.slug)}#price" class="btn-primary px-6 py-3 text-[15px]">報讀完整課程 · ${formatHKD(course.price_hkd)}</a>
    </div>`;
}

const messagePanel = (text) =>
  `<div class="flex h-full items-center justify-center p-6 text-center text-[15px] leading-7 text-cream">${esc(text)}</div>`;

function sidebar(course, current, canWatch) {
  const items = course.lessons.map((l) => {
    const open = canWatch(l.number);
    const active = l.number === current;
    return `
      <li>
        <a href="${lessonUrl(course.slug, l.number)}"
           class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] no-underline ${active ? 'bg-cream font-bold text-ink' : 'text-ink hover:bg-sand'}"
           ${active ? 'aria-current="page"' : ''}>
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${active ? 'bg-white' : 'bg-cream'} font-serif text-sm font-bold text-gold-deep">${l.number}</span>
          <span class="min-w-0 flex-1 truncate">${esc(l.title)}</span>
          ${open ? '' : `<span class="text-muted" title="需報讀">${lockIcon()}</span>`}
        </a>
      </li>`;
  }).join('');
  return `
    <aside class="card h-fit p-3 lg:sticky lg:top-6">
      <h2 class="px-3 pb-2 pt-1 text-sm font-bold text-muted">課程內容</h2>
      <ol class="flex flex-col gap-0.5">${items}</ol>
    </aside>`;
}

function render(course, lesson, enrolment) {
  const canWatch = (n) => n <= course.free_lessons || Boolean(enrolment);
  const total = course.lessons.length;
  const prev = course.lessons.find((l) => l.number === lesson.number - 1);
  const next = course.lessons.find((l) => l.number === lesson.number + 1);
  const free = lesson.number <= course.free_lessons;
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
        <div id="player" class="relative aspect-video overflow-hidden rounded-2xl bg-ink">
          ${canWatch(lesson.number) ? messagePanel('影片載入中…') : lockedPanel(course)}
        </div>

        ${points ? `
        <section aria-labelledby="points-title" class="flex flex-col gap-4">
          <h2 id="points-title" class="font-serif text-xl font-bold">本堂練習重點</h2>
          <ul class="flex flex-col gap-3">${points}</ul>
        </section>` : ''}

        <nav class="flex items-stretch justify-between gap-3" aria-label="上一堂及下一堂">
          ${navButton(prev, '上一堂', 'items-start')}
          ${navButton(next, '下一堂', 'items-end')}
        </nav>

        ${trialNote}
      </div>
      ${sidebar(course, lesson.number, canWatch)}
    </div>`;

  return canWatch(lesson.number);
}

async function loadVideo(course, lesson) {
  const player = document.getElementById('player');
  const session = await getSession();
  const sb = await getClient();
  const { data, error } = await sb.functions.invoke('lesson-video', {
    body: { course_slug: course.slug, lesson_number: lesson.number },
    headers: { Authorization: `Bearer ${session?.access_token}` },
  });

  if (!error && data?.embed_url) {
    const frame = document.createElement('iframe');
    frame.src = data.embed_url;
    frame.title = `第 ${lesson.number} 堂 · ${lesson.title}`;
    frame.className = 'absolute inset-0 h-full w-full border-0';
    frame.allow = 'accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    player.replaceChildren(frame);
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
    player.innerHTML = lockedPanel(course);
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

  await requireProfile(); // login + profile first (free lessons are for members)

  try {
    const course = slug ? await getCourse(slug) : null;
    if (!course || course.status !== 'published') {
      notFound('課程可能已下架或連結有誤。');
      return;
    }
    const lesson = course.lessons.find((l) => l.number === number);
    if (!lesson) {
      notFound('課堂編號有誤。');
      return;
    }
    const enrolment = await myEnrollment(course.id).catch(() => null);
    if (render(course, lesson, enrolment)) await loadVideo(course, lesson);
  } catch (err) {
    console.error(err);
    root.innerHTML = '<div class="alert alert-error">暫時未能載入課堂，請稍後再試。</div>';
  }
}

init();
