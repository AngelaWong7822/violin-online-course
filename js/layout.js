// Shared header, footer, "coming soon" notice and small helpers.
import { CONFIG } from './config.js';
import { sessionStorageKey } from './supabase.js';

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const formatHKD = (n) => `HK$${Number(n).toLocaleString('en-HK')}`;

export const icons = {
  check: '<svg class="h-6 w-6 shrink-0 text-gold-dark" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg class="h-7 w-7" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
  chevron: '<svg class="h-5 w-5 shrink-0 text-gold-deep transition-transform" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const logo = `
  <a href="index.html" class="flex items-center gap-3 text-ink no-underline">
    <img src="img/logo.png" alt="" width="40" height="40" class="h-10 w-10">
    <span class="hidden font-serif text-base font-bold min-[480px]:inline sm:text-lg">Tom's Violin Studio</span>
  </a>`;

/**
 * Logged in = a saved Supabase session exists in this browser. Checked
 * without loading supabase-js so plain pages stay light; member pages verify
 * the session properly.
 */
function looksLoggedIn() {
  const key = sessionStorageKey();
  try {
    return Boolean(key && localStorage.getItem(key));
  } catch {
    return false;
  }
}

/** E-mail of the saved session (shown when hovering the account icon). */
function savedEmail() {
  try {
    return JSON.parse(localStorage.getItem(sessionStorageKey()) || 'null')?.user?.email || '';
  } catch {
    return '';
  }
}

const accountIcon = '<svg class="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function accountLinks() {
  if (!looksLoggedIn()) {
    const next = encodeURIComponent((location.pathname.split('/').pop() || 'index.html') + location.search);
    return `<a href="login.html?next=${next}" class="btn-outline whitespace-nowrap">登入</a>`;
  }
  const email = savedEmail();
  return `
        <a href="admin.html" data-admin-link class="hidden whitespace-nowrap text-ink no-underline hover:text-gold-deep">管理</a>
        <a href="my-courses.html" class="btn-outline whitespace-nowrap">我的課程</a>
        <div class="group relative -ml-3" data-account-menu>
          <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-cream/60 group-focus-within:bg-cream/60" aria-haspopup="true" aria-expanded="false" aria-label="帳戶選單${email ? `（${esc(email)}）` : ''}" data-account-toggle>
            ${accountIcon}
          </button>
          <div class="absolute right-0 top-full z-40 hidden pt-2 group-hover:block group-focus-within:block group-[.open]:block">
            <div class="min-w-[13rem] overflow-hidden rounded-xl border border-line bg-white text-left shadow-lg">
              ${email ? `<div class="border-b border-sand px-4 py-3 text-[13px] leading-5 text-muted">已登入帳戶<br><span class="font-medium text-ink">${esc(email)}</span></div>` : ''}
              <a href="account.html" class="block px-4 py-2.5 text-[15px] text-ink no-underline hover:bg-sand">我的帳戶</a>
              <button type="button" class="block w-full px-4 py-2.5 text-left text-[15px] text-[#8A2E1C] hover:bg-sand" data-sign-out>登出</button>
            </div>
          </div>
        </div>`;
}

function header() {
  return `
  <header class="border-b border-line bg-ivory">
    <div class="container-page flex items-center justify-between gap-4 py-3.5">
      ${logo}
      <nav aria-label="主要選單" class="flex items-center gap-4 text-[15px] sm:gap-7">
        <a href="index.html#courses" class="hidden text-ink no-underline hover:text-gold-deep md:inline">所有課程</a>
        <a href="index.html#about" class="hidden text-ink no-underline hover:text-gold-deep md:inline">關於 Tom sir</a>
        <a href="index.html#offline" class="hidden text-ink no-underline hover:text-gold-deep md:inline">實體課程</a>
        <a href="shop.html" class="whitespace-nowrap text-ink no-underline hover:text-gold-deep">樂器商店</a>
        ${accountLinks()}
      </nav>
    </div>
  </header>`;
}

function footer() {
  const social = [
    CONFIG.youtubeUrl && `<a href="${esc(CONFIG.youtubeUrl)}" target="_blank" rel="noopener">YouTube</a>`,
    CONFIG.instagramUrl && `<a href="${esc(CONFIG.instagramUrl)}" target="_blank" rel="noopener">Instagram</a>`,
  ].filter(Boolean).join('');
  return `
  <footer class="mt-20 bg-cream">
    <div class="container-page flex flex-col gap-4 py-9 text-sm text-[#4A4136] sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="font-serif text-base font-bold text-ink">Tom's Violin Studio</div>
        <div class="mt-1">© ${new Date().getFullYear()} Tom's Violin Studio</div>
      </div>
      <nav aria-label="頁尾連結" class="flex flex-wrap gap-x-6 gap-y-2">
        <a href="terms.html">條款及細則</a>
        <a href="privacy.html">私隱政策</a>
        <a href="refund.html">退款政策</a>
        ${social}
      </nav>
    </div>
  </footer>`;
}

/** Small notice for features that arrive in later phases. */
export function toast(message, ms = 2600) {
  let box = document.getElementById('toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    box.setAttribute('role', 'status');
    box.className =
      'fixed inset-x-4 bottom-6 z-50 mx-auto max-w-sm rounded-xl bg-ink px-5 py-3.5 text-center text-sm text-ivory shadow-lg transition-opacity';
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.style.opacity = '1';
  clearTimeout(box._timer);
  box._timer = setTimeout(() => { box.style.opacity = '0'; }, ms);
}

/** Show the "管理" link to admins (the database decides who is one). */
async function revealAdminLink() {
  const link = document.querySelector('[data-admin-link]');
  if (!link) return;
  let userId;
  try {
    userId = JSON.parse(localStorage.getItem(sessionStorageKey()) || 'null')?.user?.id;
  } catch { /* not logged in */ }
  if (!userId) return;
  const cacheKey = `tvs-admin2-${userId}`; // v2: older cache could hold a wrong "0"
  let isAdmin = sessionStorage.getItem(cacheKey);
  if (isAdmin === null) {
    try {
      const { getClient } = await import('./supabase.js');
      const sb = await getClient();
      // Wait for the saved login to load; otherwise the query runs logged out.
      const { data: { session } } = await sb.auth.getSession();
      if (session?.user?.id !== userId) return;
      const { data, error } = await sb.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
      if (error) return;
      isAdmin = data ? '1' : '0';
      sessionStorage.setItem(cacheKey, isAdmin);
    } catch {
      return;
    }
  }
  if (isAdmin === '1') link.classList.remove('hidden');
}

/** Account menu: hover on desktop, tap to open on phones; quick sign-out. */
function setUpAccountMenu() {
  const menu = document.querySelector('[data-account-menu]');
  if (!menu) return;
  const toggle = menu.querySelector('[data-account-toggle]');
  const setOpen = (open) => {
    menu.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!menu.classList.contains('open'));
  });
  document.addEventListener('click', (event) => {
    if (!menu.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { setOpen(false); toggle.blur(); }
  });
  menu.querySelector('[data-sign-out]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = '登出中…';
    try {
      Object.keys(sessionStorage).filter((k) => k.startsWith('tvs-admin')).forEach((k) => sessionStorage.removeItem(k));
      const { signOut } = await import('./auth.js');
      await signOut(); // goes to the home page
    } catch {
      button.disabled = false;
      button.textContent = '登出';
      toast('未能登出，請稍後再試。');
    }
  });
}

export function mountLayout() {
  document.getElementById('site-header').innerHTML = header();
  document.getElementById('site-footer').innerHTML = footer();
  revealAdminLink();
  setUpAccountMenu();
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-soon]');
    if (!trigger) return;
    event.preventDefault();
    toast(`${trigger.dataset.soon}即將推出，敬請期待。`);
  });
}

/** Fill links/text that come from config (WhatsApp, contact email). */
export function applyConfigLinks(root = document) {
  root.querySelectorAll('[data-whatsapp]').forEach((el) => {
    if (CONFIG.whatsappUrl) {
      el.href = CONFIG.whatsappUrl;
      el.target = '_blank';
      el.rel = 'noopener';
    } else {
      el.dataset.soon = 'WhatsApp 查詢';
    }
  });
  root.querySelectorAll('[data-contact-email]').forEach((el) => {
    el.textContent = CONFIG.contactEmail || '[聯絡電郵待定]';
  });
}

export function showError(container, message) {
  container.innerHTML = `<div class="card p-6 text-center text-muted">${esc(message)}</div>`;
}
