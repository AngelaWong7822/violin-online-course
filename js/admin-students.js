// admin.html — 學生 and 課堂影片 tabs (admin-only database functions, 0010).
import { esc, formatHKD, toast } from './layout.js';

const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString('zh-HK', { timeZone: 'Asia/Hong_Kong' }) : '—');
const dateInput = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' }); // yyyy-mm-dd
const waLink = (num) => (num ? `https://wa.me/${String(num).replace(/[^0-9]/g, '')}` : '');
const contact = (r) => `
  <div class="font-medium">${esc(r.name || '（未填姓名）')}</div>
  <div class="text-sm text-muted">${esc(r.email)}</div>
  ${r.whatsapp ? `<a class="text-sm" href="${waLink(r.whatsapp)}" target="_blank" rel="noopener">WhatsApp ${esc(r.whatsapp)}</a>` : ''}`;

const ENROL_STATUS = { active: '有效', refunded: '已退款', cancelled: '已取消' };
const GRANT_ERRORS = {
  user_not_found: '找不到此電郵的帳戶。請先請對方在網站註冊。',
  already_enrolled: '此帳戶已報讀此課程，可在下面的名單修改到期日。',
  course_not_found: '找不到課程。',
  bad_months: '觀看期須為 1–60 個月。',
};
const errorCode = (err) => Object.keys(GRANT_ERRORS).find((k) => String(err?.message).includes(k));

let view = 'enrolled';
let search = '';

// ------------------------------------------------------------------
// 學生
// ------------------------------------------------------------------
function enrolmentCard(r) {
  const expired = r.status === 'active' && new Date(r.expires_at) <= new Date();
  const done = r.lessons_done || 0;
  const total = r.lessons_total || 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const tone = r.status !== 'active' ? 'bg-[#EFE9DC] text-[#4A4136]'
    : expired ? 'bg-[#FDF1EE] text-[#8A2E1C]' : 'bg-[#E3F0E3] text-[#2F5D3A]';
  return `
  <article class="card flex flex-col gap-4 p-5" data-enrolment="${r.enrollment_id}">
    <div class="grid gap-4 sm:grid-cols-[1fr_1fr_11rem]">
      <div>${contact(r)}</div>
      <div class="text-[15px] leading-7">
        <div class="font-medium">${esc(r.course_title)}</div>
        <div class="text-sm text-muted">${r.source === 'manual' ? '手動開通' : `網上付款 ${formatHKD(r.amount_hkd || 0)}`} · ${formatDate(r.starts_at)} 開始</div>
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="tag ${tone}">${expired ? '已過期' : ENROL_STATUS[r.status] || r.status}</span>
          <span class="text-muted">到期 ${formatDate(r.expires_at)}</span>
        </div>
      </div>
      <div class="text-sm">
        <div class="flex justify-between"><span class="text-muted">進度</span><b>${done} / ${total} 堂</b></div>
        <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-sand"><div class="h-full rounded-full bg-gold" style="width:${pct}%"></div></div>
        <div class="mt-1.5 text-muted">最後上課：${formatDate(r.last_viewed_at)}</div>
        ${done >= total && total ? '<div class="mt-1 font-medium text-[#2F5D3A]">🎉 已完成全部課堂</div>' : ''}
      </div>
    </div>
    <details class="rounded-xl bg-sand/60 px-4 py-2 text-[15px]">
      <summary class="cursor-pointer py-1 text-sm text-muted">修改狀態／到期日／備註</summary>
      <div class="grid gap-3 py-3 sm:grid-cols-[9rem_11rem_1fr_auto] sm:items-end">
        <div><label class="form-label" for="es-${r.enrollment_id}">狀態</label>
          <select id="es-${r.enrollment_id}" class="form-input py-2" data-field="status">
            ${Object.entries(ENROL_STATUS).map(([v, l]) => `<option value="${v}" ${v === r.status ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
        <div><label class="form-label" for="ex-${r.enrollment_id}">到期日</label>
          <input id="ex-${r.enrollment_id}" type="date" class="form-input py-2" data-field="expires" value="${dateInput(r.expires_at)}"></div>
        <div><label class="form-label" for="en-${r.enrollment_id}">備註</label>
          <input id="en-${r.enrollment_id}" class="form-input py-2" data-field="note" value="${esc(r.note || '')}" maxlength="300"></div>
        <button type="button" class="btn-primary px-6 py-2.5 text-[15px]" data-save-enrolment>儲存</button>
      </div>
      <p class="pb-2 text-xs text-muted">網上付款的退款請於 Stripe 處理（會自動更新狀態）。此處適合延長觀看期或停止手動開通的課程。</p>
    </details>
  </article>`;
}

function memberRow(r) {
  return `
  <article class="card grid gap-3 p-5 sm:grid-cols-[1fr_12rem_10rem] sm:items-center">
    <div>${contact(r)}</div>
    <div class="text-sm text-muted">註冊：${formatDate(r.joined_at)}<br>已試看 ${r.lessons_viewed} 堂 · 最後 ${formatDate(r.last_viewed_at)}</div>
    <div class="text-sm">${r.marketing_consent ? '<span class="tag bg-[#E3F0E3] text-[#2F5D3A]">可發推廣訊息</span>' : '<span class="tag bg-[#EFE9DC] text-[#4A4136]">反對推廣訊息</span>'}</div>
  </article>`;
}

function waitRow(r) {
  return `
  <article class="card grid gap-3 p-5 sm:grid-cols-[1fr_12rem_10rem] sm:items-center">
    <div>${contact(r)}</div>
    <div class="text-sm"><b>${esc(r.course_title)}</b><br><span class="text-muted">登記：${formatDate(r.joined_at)}</span></div>
    <div class="text-sm">${r.marketing_consent ? '<span class="tag bg-[#E3F0E3] text-[#2F5D3A]">可發推廣訊息</span>' : '<span class="tag bg-[#EFE9DC] text-[#4A4136]">反對推廣訊息</span>'}</div>
  </article>`;
}

const matches = (r) => !search || [r.name, r.email, r.whatsapp, r.course_title]
  .some((v) => String(v || '').toLowerCase().includes(search));

export async function studentsTab(tab, sb, rerender) {
  const [enrolled, members, waitlist, courses] = await Promise.all([
    sb.rpc('admin_students'), sb.rpc('admin_members'), sb.rpc('admin_waitlist'),
    sb.from('courses').select('id, title, status, access_months').order('sort_order'),
  ]);
  for (const res of [enrolled, members, waitlist, courses]) if (res.error) throw res.error;

  const views = {
    enrolled: { label: '已報讀', rows: enrolled.data, card: enrolmentCard, empty: '未有學生報讀。' },
    members: { label: '試看會員', rows: members.data, card: memberRow, empty: '未有只註冊未報讀的會員。' },
    waitlist: { label: '推出通知名單', rows: waitlist.data, card: waitRow, empty: '未有人登記。' },
  };
  const v = views[view];
  const rows = v.rows.filter(matches);
  const published = courses.data.filter((c) => c.status === 'published');

  tab.innerHTML = `
    <details class="card mb-6 p-5" ${published.length ? '' : 'hidden'}>
      <summary class="cursor-pointer font-bold">＋ 手動開通課程 <span class="ml-2 text-sm font-normal text-muted">例如贈送予實體班學生，不經網上付款</span></summary>
      <form id="grant-form" class="mt-4 grid gap-3 sm:grid-cols-[1fr_14rem_8rem] sm:items-end" novalidate>
        <div><label class="form-label" for="g-email">學生帳戶電郵（對方須先在網站註冊）</label>
          <input id="g-email" name="email" type="email" class="form-input py-2" required autocomplete="off"></div>
        <div><label class="form-label" for="g-course">課程</label>
          <select id="g-course" name="course" class="form-input py-2">
            ${published.map((c) => `<option value="${c.id}" data-months="${c.access_months}">${esc(c.title)}</option>`).join('')}
          </select></div>
        <div><label class="form-label" for="g-months">觀看期（月）</label>
          <input id="g-months" name="months" type="number" min="1" max="60" class="form-input py-2" value="${published[0]?.access_months || 12}"></div>
        <div class="sm:col-span-2"><label class="form-label" for="g-note">備註（只有管理員看到）</label>
          <input id="g-note" name="note" class="form-input py-2" maxlength="300" placeholder="例如：實體班學生贈送"></div>
        <button type="submit" class="btn-primary py-2.5 text-[15px]">開通</button>
      </form>
    </details>

    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap gap-2">
        ${Object.entries(views).map(([key, x]) => `
          <button type="button" data-view="${key}" class="rounded-full px-4 py-1.5 text-sm ${key === view ? 'bg-ink text-ivory' : 'bg-white ring-1 ring-line hover:bg-sand'}">${x.label} <span class="opacity-70">${x.rows.length}</span></button>`).join('')}
      </div>
      <input type="search" id="student-search" class="form-input w-full py-2 sm:w-64" placeholder="搜尋姓名、電郵、電話" value="${esc(search)}">
    </div>
    <div class="flex flex-col gap-4">
      ${rows.length ? rows.map(v.card).join('') : `<div class="card p-8 text-center text-muted">${search ? '沒有符合的結果。' : v.empty}</div>`}
    </div>`;

  tab.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; rerender(); }));
  const searchBox = tab.querySelector('#student-search');
  searchBox.addEventListener('change', () => { search = searchBox.value.trim().toLowerCase(); rerender(); });

  const grant = tab.querySelector('#grant-form');
  grant.course.addEventListener('change', () => {
    grant.months.value = grant.course.selectedOptions[0]?.dataset.months || 12;
  });
  grant.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = grant.email.value.trim();
    const months = Number(grant.months.value);
    if (!email.includes('@')) { toast('請輸入電郵。', 3500); return; }
    if (!Number.isInteger(months) || months < 1 || months > 60) { toast(GRANT_ERRORS.bad_months, 3500); return; }
    const title = grant.course.selectedOptions[0].textContent;
    if (!confirm(`為 ${email} 開通「${title}」${months} 個月？`)) return;
    const button = grant.querySelector('[type="submit"]');
    button.disabled = true;
    const { error } = await sb.rpc('admin_grant_course', {
      p_email: email, p_course: grant.course.value, p_months: months, p_note: grant.note.value.trim(),
    });
    button.disabled = false;
    if (error) { toast(GRANT_ERRORS[errorCode(error)] || `未能開通：${error.message}`, 5000); return; }
    toast('已開通課程', 3000);
    view = 'enrolled';
    rerender();
  });

  tab.querySelectorAll('[data-save-enrolment]').forEach((button) => button.addEventListener('click', async () => {
    const card = button.closest('[data-enrolment]');
    const expires = card.querySelector('[data-field="expires"]').value;
    if (!expires) { toast('請選擇到期日。', 3000); return; }
    button.disabled = true;
    const { error } = await sb.rpc('admin_update_enrollment', {
      p_id: card.dataset.enrolment,
      p_status: card.querySelector('[data-field="status"]').value,
      p_expires: new Date(`${expires}T23:59:59+08:00`).toISOString(),
      p_note: card.querySelector('[data-field="note"]').value.trim(),
    });
    button.disabled = false;
    if (error) { toast(`未能儲存：${error.message}`, 4000); return; }
    toast('已儲存');
    rerender();
  }));
}

// ------------------------------------------------------------------
// 課堂影片
// ------------------------------------------------------------------
export async function videosTab(tab, sb, rerender) {
  const { data, error } = await sb.rpc('admin_lesson_videos');
  if (error) throw error;
  const defaultLibrary = data.find((r) => r.bunny_library_id)?.bunny_library_id || '';
  const byCourse = {};
  data.forEach((r) => { (byCourse[r.course_title] ||= []).push(r); });

  tab.innerHTML = `
    <p class="mb-5 max-w-3xl text-[15px] leading-7 text-muted">
      在 Bunny Stream 上載影片後，複製影片的 <b>Video ID</b> 貼到對應課堂並儲存，學生即可觀看。
      清空 Video ID 再儲存，課堂會顯示「影片即將上載」。
    </p>
    ${Object.entries(byCourse).map(([title, rows]) => `
    <section class="mb-8">
      <h2 class="mb-3 font-serif text-xl font-bold">${esc(title)}</h2>
      <div class="card divide-y divide-sand">
        ${rows.map((r) => `
        <div class="grid gap-3 p-4 lg:grid-cols-[14rem_8rem_1fr_auto] lg:items-end" data-lesson="${r.lesson_id}">
          <div>
            <div class="font-medium">第 ${r.number} 堂 · ${esc(r.title)}</div>
            <div class="text-sm ${r.bunny_video_id ? 'text-[#2F5D3A]' : 'text-[#8A2E1C]'}">${r.bunny_video_id ? `✓ 已設定影片 · ${formatDate(r.updated_at)}` : '未有影片'}</div>
          </div>
          <div><label class="form-label text-xs" for="lib-${r.lesson_id}">Library ID</label>
            <input id="lib-${r.lesson_id}" class="form-input py-2 font-mono text-sm" data-field="library" value="${esc(r.bunny_library_id || defaultLibrary)}" inputmode="numeric"></div>
          <div><label class="form-label text-xs" for="vid-${r.lesson_id}">Video ID</label>
            <input id="vid-${r.lesson_id}" class="form-input py-2 font-mono text-sm" data-field="video" value="${esc(r.bunny_video_id || '')}" placeholder="例如 b2a50c8c-2f0e-405c-9563-42061d91afae" autocomplete="off"></div>
          <div class="flex items-center gap-3">
            <button type="button" class="btn-primary px-5 py-2.5 text-[15px]" data-save-video>儲存</button>
            <a href="lesson.html?c=${encodeURIComponent(r.course_slug)}&l=${r.number}" target="_blank" rel="noopener" class="text-sm">試播 ↗</a>
          </div>
        </div>`).join('')}
      </div>
    </section>`).join('') || '<div class="card p-8 text-center text-muted">未有課堂。</div>'}`;

  tab.querySelectorAll('[data-save-video]').forEach((button) => button.addEventListener('click', async () => {
    const row = button.closest('[data-lesson]');
    const library = row.querySelector('[data-field="library"]').value.trim();
    const video = row.querySelector('[data-field="video"]').value.trim();
    if (video && !/^\d+$/.test(library)) { toast('Library ID 應為數字。', 3500); return; }
    if (video && !/^[0-9a-f-]{36}$/i.test(video)) { toast('Video ID 格式不正確（應為 36 個字元，例如 b2a50c8c-…）。', 4500); return; }
    if (!video && !confirm('清空後，此課堂會顯示「影片即將上載」。確定？')) return;
    button.disabled = true;
    const { error: saveError } = await sb.rpc('admin_set_lesson_video', { p_lesson: row.dataset.lesson, p_library: library, p_video: video });
    button.disabled = false;
    if (saveError) { toast(`未能儲存：${saveError.message}`, 4000); return; }
    toast(video ? '影片已更新' : '已移除影片');
    rerender();
  }));
}
