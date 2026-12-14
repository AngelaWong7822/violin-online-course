// points.html — printable practice sheet ("下載練習重點 PDF").
//   points.html?c=<slug>&l=<n>   one lesson (free lessons, or enrolled)
//   points.html?c=<slug>         whole course (enrolled only)
// The browser's print dialog saves it as PDF, so Chinese text needs no
// embedded font and the file stays small.
import { getCourse } from './data.js';
import { esc } from './layout.js';
import { requireProfile, supabaseConfigured } from './auth.js';
import { myEnrollment } from './checkout.js';

const root = document.getElementById('page-root');
const printBtn = document.getElementById('print-btn');
const DAYS = ['一', '二', '三', '四', '五', '六', '日'];

function message(text, link) {
  root.innerHTML = `<div class="py-16 text-center">
    <p class="text-[15px] text-muted">${text}</p>
    ${link ? `<a href="${link.href}" class="btn-primary mt-6 inline-flex">${link.label}</a>` : ''}
  </div>`;
}

function lessonBlock(lesson) {
  const points = (lesson.points || []).map((pt) => `
    <li class="flex gap-2.5 text-[14px] leading-6">
      <span class="mt-[3px] inline-block h-4 w-4 shrink-0 rounded border-[1.5px] border-gold-deep"></span>
      <span><b class="font-medium">${esc(pt.name)}</b>${pt.detail ? `<span class="text-muted"> – ${esc(pt.detail)}</span>` : ''}</span>
    </li>`).join('');
  return `
  <section class="lesson-block mt-7 first:mt-0">
    <div class="flex items-baseline gap-3 border-b-2 border-gold pb-1.5">
      <span class="font-serif text-[15px] font-bold text-gold-deep">第 ${lesson.number} 堂</span>
      <h2 class="font-serif text-lg font-bold">${esc(lesson.title)}</h2>
    </div>
    ${points ? `<ul class="mt-3 flex flex-col gap-2">${points}</ul>` : '<p class="mt-3 text-sm text-muted">本堂未有練習重點。</p>'}
    <table class="days mt-4 w-full table-fixed border-collapse text-center text-[12px]">
      <caption class="pb-1.5 text-left text-[12px] text-muted">每日練習紀錄（練習後在格內打 ✓ 或寫下分鐘數）</caption>
      <tr>${DAYS.map((d) => `<th class="border border-line bg-cream/60 py-1 font-medium">${d}</th>`).join('')}</tr>
      <tr>${DAYS.map(() => '<td class="h-9 border border-line"></td>').join('')}</tr>
    </table>
  </section>`;
}

function render(course, lessons, profile, single) {
  const title = single ? `第 ${single.number} 堂 · ${single.title}` : '全課程練習重點';
  document.title = `${course.title} ${title} | 練習重點`;
  root.innerHTML = `
    <header class="flex items-start justify-between gap-4 border-b border-line pb-5">
      <div class="flex items-center gap-3">
        <img src="img/logo.png" alt="" class="h-11 w-11">
        <div>
          <p class="text-[12px] tracking-wide text-muted">Tom's Violin Studio 網上學堂</p>
          <h1 class="font-serif text-xl font-bold leading-tight">${esc(course.title)}</h1>
          <p class="text-[14px] text-gold-deep">${esc(title)}</p>
        </div>
      </div>
      <dl class="shrink-0 text-right text-[12px] leading-6 text-muted">
        <div>學員：<span class="text-ink">${esc(profile?.name || '')}</span></div>
        <div>日期：<span class="text-ink">${new Date().toLocaleDateString('zh-HK', { timeZone: 'Asia/Hong_Kong' })}</span></div>
      </dl>
    </header>
    <div class="mt-6">${lessons.map(lessonBlock).join('')}</div>
    <footer class="mt-8 border-t border-line pt-3 text-center text-[11px] text-muted">
      © Tom's Violin Studio · academy.tomlee-violin.com · 只供學員個人練習使用
    </footer>`;
  printBtn.disabled = false;
}

async function init() {
  if (!supabaseConfigured()) { message('功能尚未設定。'); return; }
  const params = new URLSearchParams(location.search);
  const slug = params.get('c');
  const number = params.get('l') ? Number(params.get('l')) : null;
  document.getElementById('back-link').href = slug
    ? (number ? `lesson.html?c=${encodeURIComponent(slug)}&l=${number}` : `course.html?c=${encodeURIComponent(slug)}`)
    : 'my-courses.html';

  const { profile } = await requireProfile();
  try {
    const course = slug ? await getCourse(slug) : null;
    if (!course || course.status !== 'published') { message('找不到此課程。'); return; }
    const lessons = [...course.lessons].sort((a, b) => a.number - b.number);
    const enrolled = Boolean(await myEnrollment(course.id).catch(() => null));
    const buy = { href: `course.html?c=${encodeURIComponent(slug)}#price`, label: '報讀課程' };

    if (number) {
      const lesson = lessons.find((l) => l.number === number);
      if (!lesson) { message('課堂編號有誤。'); return; }
      if (number > course.free_lessons && !enrolled) { message('報讀課程後即可下載本堂練習重點。', buy); return; }
      render(course, [lesson], profile, lesson);
    } else {
      if (!enrolled) { message('報讀課程後即可下載全課程練習重點。', buy); return; }
      render(course, lessons, profile, null);
    }

    printBtn.addEventListener('click', () => window.print());
    // Open the print dialog straight away once the fonts are ready.
    await document.fonts?.ready;
    setTimeout(() => window.print(), 300);
  } catch (err) {
    console.error(err);
    message('暫時未能載入，請稍後再試。');
  }
}

init();
