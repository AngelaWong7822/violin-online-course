// "My courses": enrolled courses plus courses available as a free trial.
import { mountLayout, esc, formatHKD } from './layout.js';
import { getClient } from './supabase.js';
import { requireProfile, supabaseConfigured, authErrorMessage } from './auth.js';
import { listCourses } from './data.js';
import { loadProgress, countCompleted, resumeLesson, progressBar } from './progress.js';
import { STATUS_LABELS } from './shop-data.js';

mountLayout();
const root = document.getElementById('page-root');

const formatDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

async function loadEnrollments() {
  const sb = await getClient();
  const { data, error } = await sb
    .from('enrollments')
    .select('id, status, starts_at, expires_at, stripe_checkout_session_id, courses(id, slug, title, audience_label, lessons(number))')
    .eq('status', 'active')
    .order('expires_at', { ascending: false });
  if (error) throw error;
  return data.filter((e) => e.courses);
}

let progress = {}; // { [courseId]: { [lessonNumber]: {...} } }
const lessonUrl = (slug, n) => `lesson.html?c=${encodeURIComponent(slug)}&l=${n}`;

function enrolledCard(e) {
  const expired = new Date(e.expires_at) < new Date();
  const c = e.courses;
  const numbers = (c.lessons || []).map((l) => l.number).sort((a, b) => a - b);
  const mine = progress[c.id] || {};
  const done = countCompleted(mine, numbers);
  const next = resumeLesson(mine, numbers);
  const started = Object.keys(mine).length > 0;
  return `
    <article class="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-muted">${esc(c.audience_label)}</div>
        <h3 class="mt-1 font-serif text-xl font-bold">${esc(c.title)}</h3>
        <p class="mt-2 text-sm ${expired ? 'text-[#8A2E1C]' : 'text-muted'}">
          ${expired ? `觀看期已於 ${formatDate(e.expires_at)} 屆滿` : `觀看期至 ${formatDate(e.expires_at)}`}
        </p>
        ${numbers.length ? `<div class="mt-3 max-w-sm">${progressBar(done, numbers.length)}</div>` : ''}
        ${expired ? '' : `<a href="points.html?c=${encodeURIComponent(c.slug)}" target="_blank" rel="noopener" class="mt-3 inline-block text-sm">⬇ 下載練習重點 PDF</a>`}
      </div>
      ${expired
        ? `<a href="course.html?c=${encodeURIComponent(c.slug)}" class="btn-outline shrink-0">查看課程</a>`
        : `<a href="${lessonUrl(c.slug, next)}" class="btn-primary shrink-0">${started ? `繼續上課 · 第 ${next} 堂` : '開始上課'}</a>`}
    </article>`;
}

function trialCard(c) {
  const mine = progress[c.id] || {};
  const free = Array.from({ length: c.free_lessons }, (_, i) => i + 1);
  const started = free.some((n) => mine[n]);
  const next = resumeLesson(mine, free);
  return `
    <article class="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm text-muted">${esc(c.audience_label)}</span>
          <span class="tag bg-cream text-gold-deep">首 ${c.free_lessons} 堂免費</span>
        </div>
        <h3 class="mt-1 font-serif text-xl font-bold">${esc(c.title)}</h3>
        <p class="mt-2 text-sm text-muted">${esc(c.summary)}</p>
      </div>
      <div class="flex shrink-0 gap-2">
        <a href="course.html?c=${encodeURIComponent(c.slug)}" class="btn-outline">課程介紹</a>
        <a href="${lessonUrl(c.slug, next)}" class="btn-primary px-5 py-2.5 text-sm">${started ? '繼續試看' : '免費試看'}</a>
      </div>
    </article>`;
}

async function loadOrders() {
  const sb = await getClient();
  const { data: { session } } = await sb.auth.getSession();
  const { data, error } = await sb
    .from('orders')
    .select('id, order_no, product_name, variant_label, quantity, amount_hkd, fulfilment, status, paid_at, stripe_checkout_session_id')
    .eq('user_id', session.user.id)
    .order('paid_at', { ascending: false });
  if (error) throw error;
  return data;
}

function orderRow(o) {
  const tone = { paid: 'bg-[#FFF5D6] text-[#6B5320]', ready: 'bg-[#E3F0E3] text-[#2F5D3A]', shipped: 'bg-[#E3F0E3] text-[#2F5D3A]' }[o.status] || 'bg-[#EFE9DC] text-[#4A4136]';
  return `
    <article class="card flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-muted">訂單 #${o.order_no} · ${formatDate(o.paid_at)}</div>
        <div class="mt-1 font-medium">${esc(o.product_name)}（${esc(o.variant_label)}）× ${o.quantity}</div>
      </div>
      <div class="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
        <span class="tag ${tone}">${esc(STATUS_LABELS[o.status] || o.status)}</span>
        <span class="text-sm font-bold">${formatHKD(o.amount_hkd)}</span>
      </div>
    </article>`;
}

async function init() {
  if (!supabaseConfigured()) {
    root.innerHTML = '<div class="alert alert-info">登入功能尚未設定。</div>';
    return;
  }
  const { profile } = await requireProfile();
  const paidSession = new URLSearchParams(location.search).get('paid'); // Stripe session id
  const orderSession = new URLSearchParams(location.search).get('order'); // shop order
  if (paidSession || orderSession) history.replaceState(null, '', location.pathname + location.hash);
  try {
    let enrollments = await loadEnrollments();
    // Stripe's confirmation can arrive a few seconds after the redirect: wait for it.
    const opened = () => enrollments.some((e) => e.stripe_checkout_session_id === paidSession);
    for (let i = 0; paidSession && !opened() && i < 8; i += 1) {
      root.innerHTML = '<div class="alert alert-info">已收到付款，正在開通課程，請稍候…</div>';
      await new Promise((r) => setTimeout(r, 2000));
      enrollments = await loadEnrollments();
    }
    let orders = await loadOrders().catch((err) => { console.error('orders', err); return []; });
    const orderIn = () => orders.some((o) => o.stripe_checkout_session_id === orderSession);
    for (let i = 0; orderSession && !orderIn() && i < 8; i += 1) {
      root.innerHTML = '<div class="alert alert-info">已收到付款，正在建立訂單，請稍候…</div>';
      await new Promise((r) => setTimeout(r, 2000));
      orders = await loadOrders().catch(() => orders);
    }
    const courses = await listCourses();
    progress = await loadProgress().catch((err) => { console.error('progress', err); return {}; });
    const orderBanner = !orderSession ? ''
      : orderIn()
        ? '<div class="alert alert-ok mt-6">付款成功，已收到閣下的訂單。我們會盡快透過 WhatsApp 與閣下聯絡安排交收。</div>'
        : '<div class="alert alert-info mt-6">已收到閣下的付款，訂單需時建立，請於數分鐘後重新整理此頁。如仍未顯示，請與我們聯絡。</div>';
    const banner = !paidSession ? orderBanner
      : opened()
        ? '<div class="alert alert-ok mt-6">付款成功，課程已開通。</div>'
        : '<div class="alert alert-info mt-6">已收到閣下的付款，課程開通需時，請於數分鐘後重新整理此頁。如仍未顯示，請與我們聯絡。</div>';
    const enrolledIds = new Set(enrollments.map((e) => e.courses.id));
    const trials = courses.filter((c) => c.status === 'published' && c.free_lessons > 0 && !enrolledIds.has(c.id));

    root.innerHTML = `
      <h1 class="font-serif text-3xl font-bold">我的課程</h1>
      <p class="mt-2 text-muted">歡迎回來，${esc(profile.name)}。</p>
      ${banner}

      <section class="mt-10" aria-labelledby="enrolled-title">
        <h2 id="enrolled-title" class="mb-4 font-serif text-xl font-bold">已報讀課程</h2>
        ${enrollments.length
          ? `<div class="space-y-4">${enrollments.map(enrolledCard).join('')}</div>`
          : '<div class="card p-6 text-muted">閣下尚未報讀任何課程。可先免費試看，或<a href="index.html#courses">瀏覽所有課程</a>。</div>'}
      </section>

      ${trials.length ? `
      <section class="mt-12" aria-labelledby="trial-title">
        <h2 id="trial-title" class="mb-4 font-serif text-xl font-bold">免費試看</h2>
        <div class="space-y-4">${trials.map(trialCard).join('')}</div>
      </section>` : ''}

      ${orders.length ? `
      <section id="orders" class="mt-12 scroll-mt-6" aria-labelledby="orders-title">
        <h2 id="orders-title" class="mb-4 font-serif text-xl font-bold">我的訂單</h2>
        <div class="space-y-3">${orders.map(orderRow).join('')}</div>
      </section>` : ''}`;
    if (location.hash === '#orders') document.getElementById('orders')?.scrollIntoView();
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">未能載入課程：${esc(authErrorMessage(err))}</div>`;
  }
}

init();
