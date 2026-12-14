// admin.html — shop management for admins (public.admins).
// The page only shows the tools; the database (RLS) decides what an account
// may read or change, so hiding the page is not the protection.
import { mountLayout, esc, formatHKD, toast } from './layout.js';
import { requireUser, supabaseConfigured } from './auth.js';
import { getClient } from './supabase.js';
import { CATEGORIES, STATUS_LABELS } from './shop-data.js';
import { studentsTab, videosTab } from './admin-students.js';

mountLayout();
const root = document.getElementById('page-root');
let sb;

const LOW_STOCK = 2;
const MAX_IMAGES = 5;
const formatDateTime = (iso) => new Date(iso).toLocaleString('zh-HK', {
  year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});
const statusTone = {
  paid: 'bg-[#FDF1EE] text-[#8A2E1C]',
  ready: 'bg-[#FFF5D6] text-[#6B5320]',
  shipped: 'bg-[#FFF5D6] text-[#6B5320]',
  completed: 'bg-[#E3F0E3] text-[#2F5D3A]',
  refunded: 'bg-[#EFE9DC] text-[#4A4136]',
  cancelled: 'bg-[#EFE9DC] text-[#4A4136]',
};
const waLink = (num) => (num ? `https://wa.me/${String(num).replace(/[^0-9]/g, '')}` : '');

// ------------------------------------------------------------------
// Layout: tabs
// ------------------------------------------------------------------
const TABS = { orders: '訂單', products: '貨品', settings: '商店設定', students: '學生', videos: '課堂影片' };

function shell(newCount) {
  const current = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'orders';
  root.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="font-serif text-3xl font-bold">管理</h1>
        <p class="mt-1 text-sm text-muted">只限管理員使用。</p>
      </div>
      <a href="shop.html" class="btn-outline" target="_blank" rel="noopener">查看商店 ↗</a>
    </div>
    <nav class="mt-6 flex gap-1 overflow-x-auto border-b border-line sm:gap-2" aria-label="管理分頁">
      ${Object.entries(TABS).map(([key, label]) => `
        <a href="#${key}" class="-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 sm:px-4 text-[15px] no-underline ${key === current ? 'border-gold-dark font-bold text-ink' : 'border-transparent text-muted hover:text-ink'}">
          ${label}${key === 'orders' && newCount ? `<span class="rounded-full bg-[#C0462B] px-2 py-0.5 text-xs font-bold text-white">${newCount}</span>` : ''}
        </a>`).join('')}
    </nav>
    <div id="tab" class="mt-6"><div class="py-16 text-center text-muted">載入中…</div></div>`;
  return current;
}

async function countNew() {
  const { count } = await sb.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'paid');
  return count || 0;
}

async function show() {
  const current = shell(await countNew().catch(() => 0));
  const tab = document.getElementById('tab');
  try {
    if (current === 'orders') await ordersTab(tab);
    else if (current === 'products') await productsTab(tab);
    else if (current === 'students') await studentsTab(tab, sb, show);
    else if (current === 'videos') await videosTab(tab, sb, show);
    else await settingsTab(tab);
  } catch (err) {
    console.error(err);
    tab.innerHTML = `<div class="alert alert-error">載入失敗：${esc(err.message || err)}</div>`;
  }
}

// ------------------------------------------------------------------
// Orders
// ------------------------------------------------------------------
const ORDER_FILTERS = {
  new: { label: '未處理', statuses: ['paid'] },
  open: { label: '處理中', statuses: ['ready', 'shipped'] },
  done: { label: '已完成', statuses: ['completed'] },
  refunded: { label: '已退款／取消', statuses: ['refunded', 'cancelled'] },
  all: { label: '全部', statuses: null },
};
let orderFilter = 'new';

function orderCard(o) {
  const delivery = o.fulfilment === 'delivery';
  return `
    <article class="card flex flex-col gap-4 p-5" data-order="${o.id}">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-serif text-lg font-bold">#${o.order_no}</span>
          <span class="tag ${statusTone[o.status] || ''}">${esc(STATUS_LABELS[o.status] || o.status)}</span>
        </div>
        <span class="text-sm text-muted">${formatDateTime(o.paid_at)}</span>
      </div>
      <div class="grid gap-4 text-[15px] leading-7 sm:grid-cols-2">
        <div>
          <div class="font-medium">${esc(o.product_name)}（${esc(o.variant_label)}）× ${o.quantity}</div>
          <div class="text-muted">合共 ${formatHKD(o.amount_hkd)}${o.shipping_hkd ? `（包括運費 ${formatHKD(o.shipping_hkd)}）` : ''}</div>
        </div>
        <div>
          <div class="font-medium">${esc(o.customer_name || '—')}</div>
          ${o.customer_whatsapp ? `<a href="${waLink(o.customer_whatsapp)}" target="_blank" rel="noopener">WhatsApp ${esc(o.customer_whatsapp)}</a><br>` : ''}
          <span class="text-muted">${esc(o.customer_email)}</span>
        </div>
      </div>
      ${delivery ? `
      <div class="rounded-xl bg-sand px-4 py-3 text-[15px] leading-7">
        <div class="text-sm text-muted">送貨地址</div>
        <div>${esc(o.shipping_name || '')}${o.shipping_phone ? ` · ${esc(o.shipping_phone)}` : ''}</div>
        <div>${esc(o.shipping_address || '（未有地址）')}</div>
      </div>` : ''}
      <div>
        <label class="form-label" for="trk-${o.id}">物流資料（會顯示在「已寄出」電郵，例如 順豐單號 SF1234567890）</label>
        <input id="trk-${o.id}" class="form-input py-2" data-field="tracking" value="${esc(o.tracking_info || '')}" maxlength="300">
      </div>
      <div class="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
        <div>
          <label class="form-label" for="st-${o.id}">狀態</label>
          <select id="st-${o.id}" class="form-input py-2" data-field="status">
            ${Object.entries(STATUS_LABELS).map(([v, l]) => `<option value="${v}" ${v === o.status ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="form-label" for="note-${o.id}">備註（只有管理員看到）</label>
          <input id="note-${o.id}" class="form-input py-2" data-field="note" value="${esc(o.admin_note)}" maxlength="500">
        </div>
        <button type="button" class="btn-primary px-6 py-2.5 text-[15px]" data-save-order>儲存</button>
      </div>
      <p class="text-xs leading-5 text-muted">
        確認電郵：${o.confirmation_email_at ? `已寄（${formatDateTime(o.confirmation_email_at)}）` : '未寄'}
        · 已寄出電郵：${o.shipped_email_at ? `已寄（${formatDateTime(o.shipped_email_at)}）` : '未寄'}
      </p>
    </article>`;
}

async function ordersTab(tab) {
  const filter = ORDER_FILTERS[orderFilter];
  let query = sb.from('orders').select('*').order('paid_at', { ascending: false }).limit(200);
  if (filter.statuses) query = query.in('status', filter.statuses);
  const { data, error } = await query;
  if (error) throw error;

  tab.innerHTML = `
    <div class="mb-5 flex flex-wrap gap-2">
      ${Object.entries(ORDER_FILTERS).map(([key, f]) => `
        <button type="button" data-filter="${key}" class="rounded-full px-4 py-1.5 text-sm ${key === orderFilter ? 'bg-ink text-ivory' : 'bg-white ring-1 ring-line hover:bg-sand'}">${f.label}</button>`).join('')}
    </div>
    <div class="flex flex-col gap-4">
      ${data.length ? data.map(orderCard).join('') : '<div class="card p-8 text-center text-muted">沒有訂單。</div>'}
    </div>
    <p class="mt-6 text-sm leading-6 text-muted">提示：退款請於 Stripe 處理，全數退款後訂單會自動變成「已退款」；如需補回存貨，請到「貨品」修改數量。</p>`;

  tab.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    orderFilter = b.dataset.filter;
    show();
  }));
  tab.querySelectorAll('[data-save-order]').forEach((button) => button.addEventListener('click', async () => {
    const card = button.closest('[data-order]');
    const order = data.find((o) => o.id === card.dataset.order);
    const status = card.querySelector('[data-field="status"]').value;
    button.disabled = true;
    const { error: saveError } = await sb.from('orders').update({
      status,
      admin_note: card.querySelector('[data-field="note"]').value.trim(),
      tracking_info: card.querySelector('[data-field="tracking"]').value.trim(),
    }).eq('id', card.dataset.order);
    button.disabled = false;
    if (saveError) {
      toast(`未能儲存：${saveError.message}`, 4000);
      return;
    }
    // Newly shipped → offer to e-mail the customer (once per order)
    if (status === 'shipped' && !order.shipped_email_at
        && confirm(`已儲存。
同時寄「已寄出」電郵通知客人（${order.customer_email}）？`)) {
      const { data: { session } } = await sb.auth.getSession();
      const { data: res, error: mailError } = await sb.functions.invoke('order-email', {
        body: { order_id: order.id },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      toast(!mailError && res?.sent ? '已儲存，並已寄出電郵' : '已儲存，但電郵未能寄出，請稍後再試。', 4000);
    } else {
      toast('已儲存');
    }
    show();
  }));
}

// ------------------------------------------------------------------
// Products: list + editor
// ------------------------------------------------------------------
async function productsTab(tab) {
  const { data, error } = await sb
    .from('products')
    .select('*, product_variants(id, label, price_hkd, stock, sort_order)')
    .order('sort_order');
  if (error) throw error;

  const row = (p) => {
    const variants = p.product_variants;
    const prices = variants.map((v) => v.price_hkd);
    const low = variants.filter((v) => v.stock <= LOW_STOCK);
    return `
      <button type="button" data-edit="${p.id}" class="card flex w-full items-center gap-4 p-3 text-left hover:bg-sand/50">
        ${p.images?.[0] ? `<img src="${esc(p.images[0])}" alt="" class="h-16 w-16 shrink-0 rounded-lg object-cover">` : `<span class="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-cream text-2xl">${p.category === 'violin' ? '🎻' : '🎼'}</span>`}
        <span class="min-w-0 flex-1">
          <span class="block text-sm text-muted">${esc(p.brand)} · ${esc(CATEGORIES[p.category] || '')}</span>
          <span class="block truncate font-bold">${esc(p.name)}</span>
          <span class="block text-sm text-muted">${variants.length} 款 · ${prices.length ? `${formatHKD(Math.min(...prices))}–${formatHKD(Math.max(...prices))}` : '未有價錢'}
            ${low.length ? `<span class="ml-1 rounded bg-[#FFF5D6] px-1.5 text-[#6B5320]">存貨少：${low.map((v) => `${esc(v.label)}（${v.stock}）`).join('、')}</span>` : ''}</span>
        </span>
        <span class="tag shrink-0 ${p.status === 'published' ? 'bg-[#E3F0E3] text-[#2F5D3A]' : 'bg-[#EFE9DC] text-[#4A4136]'}">${p.status === 'published' ? '已上架' : '未上架'}</span>
      </button>`;
  };

  tab.innerHTML = `
    <div class="mb-5 flex justify-end"><button type="button" class="btn-primary px-6 py-2.5 text-[15px]" data-new>＋ 新增貨品</button></div>
    <div class="flex flex-col gap-3">${data.length ? data.map(row).join('') : '<div class="card p-8 text-center text-muted">未有貨品。</div>'}</div>`;
  tab.querySelector('[data-new]').addEventListener('click', () => editor(tab, null));
  tab.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    editor(tab, data.find((p) => p.id === b.dataset.edit));
  }));
}

const randomSlug = () => `item-${Math.random().toString(36).slice(2, 8)}`;

function variantRow(v = {}) {
  return `
    <tr data-variant="${v.id || ''}" class="border-t border-sand">
      <td class="py-2 pr-2"><input class="form-input py-2" data-v="label" value="${esc(v.label || '')}" placeholder="例如 1/4" required maxlength="40"></td>
      <td class="py-2 pr-2"><input class="form-input py-2" data-v="price" type="number" min="1" step="1" value="${v.price_hkd ?? ''}" required></td>
      <td class="py-2 pr-2"><input class="form-input py-2" data-v="stock" type="number" min="0" step="1" value="${v.stock ?? 0}" required></td>
      <td class="py-2 text-right"><button type="button" data-remove-variant class="px-2 text-sm text-[#8A2E1C]">刪除</button></td>
    </tr>`;
}

function editor(tab, product) {
  const p = product || {
    brand: '', name: '', slug: '', category: 'violin', summary: '', description: '',
    images: [], status: 'draft', sort_order: 100, product_variants: [],
  };
  let images = [...(p.images || [])];
  const removedVariants = [];

  tab.innerHTML = `
    <button type="button" data-back class="text-sm font-medium text-gold-deep">‹ 返回貨品列表</button>
    <form id="product-form" class="mt-4 flex flex-col gap-6" novalidate>
      <h2 class="font-serif text-2xl font-bold">${product ? '編輯貨品' : '新增貨品'}</h2>

      <div class="grid gap-4 sm:grid-cols-2">
        <div><label class="form-label" for="f-brand">品牌</label><input id="f-brand" name="brand" class="form-input" value="${esc(p.brand)}" maxlength="80"></div>
        <div><label class="form-label" for="f-name">型號／名稱 *</label><input id="f-name" name="name" class="form-input" value="${esc(p.name)}" required maxlength="120"></div>
        <div>
          <label class="form-label" for="f-category">分類</label>
          <select id="f-category" name="category" class="form-input">
            ${Object.entries(CATEGORIES).map(([v, l]) => `<option value="${v}" ${v === p.category ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="form-label" for="f-slug">網址代號</label>
          <input id="f-slug" name="slug" class="form-input" value="${esc(p.slug)}" placeholder="例如 yamaha-v3" pattern="[a-z0-9-]+" maxlength="60">
          <p class="form-hint">只可用細楷英文、數字及「-」，會成為網址的一部分；留空會自動產生。</p>
        </div>
      </div>

      <div><label class="form-label" for="f-summary">一句簡介（商店列表顯示）</label><input id="f-summary" name="summary" class="form-input" value="${esc(p.summary)}" maxlength="120"></div>
      <div><label class="form-label" for="f-description">貨品介紹</label><textarea id="f-description" name="description" rows="7" class="form-input leading-7">${esc(p.description)}</textarea></div>

      <section>
        <div class="form-label">相片（最多 ${MAX_IMAGES} 張，第一張為封面；JPG／PNG／WebP，每張 5MB 以內）</div>
        <div id="images" class="flex flex-wrap gap-3"></div>
        <label class="btn-outline mt-3 cursor-pointer">
          <input id="image-input" type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only">上載相片
        </label>
      </section>

      <section>
        <div class="form-label">${'尺寸／款式、價錢（HK$）及存貨'}</div>
        <div class="card overflow-x-auto px-4">
          <table class="w-full min-w-[28rem] text-left text-sm">
            <thead class="text-muted"><tr><th class="py-2 font-medium">尺寸／款式</th><th class="py-2 font-medium">價錢</th><th class="py-2 font-medium">存貨</th><th></th></tr></thead>
            <tbody id="variants">${p.product_variants.map(variantRow).join('')}</tbody>
          </table>
        </div>
        <button type="button" data-add-variant class="mt-3 text-sm font-medium text-gold-deep">＋ 加一款</button>
      </section>

      <div class="grid gap-4 sm:grid-cols-2">
        <label class="flex items-center gap-3 rounded-xl border border-line bg-white p-4">
          <input type="checkbox" name="published" class="h-5 w-5 accent-[#B8913A]" ${p.status === 'published' ? 'checked' : ''}>
          <span><span class="block font-medium">上架</span><span class="text-sm text-muted">剔選後客人才看到此貨品</span></span>
        </label>
        <div><label class="form-label" for="f-sort">排列次序（數字細排先）</label><input id="f-sort" name="sort_order" type="number" step="1" class="form-input" value="${p.sort_order ?? 100}"></div>
      </div>

      <div id="form-error" class="hidden alert alert-error"></div>
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-sand pt-5">
        <button type="submit" class="btn-primary">儲存</button>
        ${product ? '<button type="button" data-delete class="text-sm text-[#8A2E1C]">刪除此貨品</button>' : ''}
      </div>
    </form>`;

  const form = tab.querySelector('#product-form');
  const imagesBox = tab.querySelector('#images');
  const drawImages = () => {
    imagesBox.innerHTML = images.map((src, i) => `
      <div class="relative">
        <img src="${esc(src)}" alt="" class="h-24 w-24 rounded-lg object-cover ring-1 ring-line">
        <div class="mt-1 flex justify-between text-xs">
          ${i > 0 ? `<button type="button" data-left="${i}" class="text-gold-deep">‹ 前移</button>` : '<span class="text-muted">封面</span>'}
          <button type="button" data-drop="${i}" class="text-[#8A2E1C]">移除</button>
        </div>
      </div>`).join('') || '<p class="text-sm text-muted">未有相片。</p>';
    imagesBox.querySelectorAll('[data-left]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.left);
      [images[i - 1], images[i]] = [images[i], images[i - 1]];
      drawImages();
    }));
    imagesBox.querySelectorAll('[data-drop]').forEach((b) => b.addEventListener('click', () => {
      images.splice(Number(b.dataset.drop), 1);
      drawImages();
    }));
  };
  drawImages();

  tab.querySelector('#image-input').addEventListener('change', async (event) => {
    const input = event.currentTarget;
    const files = [...input.files].slice(0, MAX_IMAGES - images.length);
    if (!files.length) { toast(`最多 ${MAX_IMAGES} 張相片。`); return; }
    toast('上載中…', 10000);
    for (const file of files) {
      if (file.size > 5 * 1024 * 1024) { toast(`${file.name} 超過 5MB。`, 4000); continue; }
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `products/${crypto.randomUUID()}.${ext}`;
      const { error } = await sb.storage.from('product-images').upload(path, file, { contentType: file.type, cacheControl: '31536000' });
      if (error) { toast(`上載失敗：${error.message}`, 5000); continue; }
      images.push(sb.storage.from('product-images').getPublicUrl(path).data.publicUrl);
    }
    input.value = '';
    drawImages();
    toast('相片已加入，記得按「儲存」。', 3000);
  });

  const variantsBody = tab.querySelector('#variants');
  const bindRemove = () => variantsBody.querySelectorAll('[data-remove-variant]').forEach((b) => {
    b.onclick = () => {
      const tr = b.closest('tr');
      if (tr.dataset.variant) removedVariants.push(tr.dataset.variant);
      tr.remove();
    };
  });
  bindRemove();
  tab.querySelector('[data-add-variant]').addEventListener('click', () => {
    variantsBody.insertAdjacentHTML('beforeend', variantRow());
    bindRemove();
  });
  tab.querySelector('[data-back]').addEventListener('click', () => show());

  tab.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!confirm(`確定刪除「${p.name}」？此操作不能還原。\n（只想暫時隱藏，可取消「上架」。）`)) return;
    const { error } = await sb.from('products').delete().eq('id', product.id);
    if (error) { toast(`未能刪除：${error.message}`, 5000); return; }
    toast('已刪除');
    show();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = tab.querySelector('#form-error');
    const fail = (msg) => { errorBox.textContent = msg; errorBox.classList.remove('hidden'); };
    errorBox.classList.add('hidden');

    const name = form.name.value.trim();
    const slug = form.slug.value.trim().toLowerCase() || p.slug || randomSlug();
    if (!name) return fail('請填寫型號／名稱。');
    if (!/^[a-z0-9-]+$/.test(slug)) return fail('網址代號只可用細楷英文、數字及「-」。');

    const rows = [...variantsBody.querySelectorAll('tr')].map((tr, i) => ({
      id: tr.dataset.variant || null,
      label: tr.querySelector('[data-v="label"]').value.trim(),
      price_hkd: Number(tr.querySelector('[data-v="price"]').value),
      stock: Number(tr.querySelector('[data-v="stock"]').value),
      sort_order: i + 1,
    }));
    if (rows.some((r) => !r.label || !Number.isInteger(r.price_hkd) || r.price_hkd <= 0 || !Number.isInteger(r.stock) || r.stock < 0)) {
      return fail('每一款都要填名稱、價錢（正整數）及存貨（0 或以上整數）。');
    }

    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = '儲存中…';
    try {
      const record = {
        brand: form.brand.value.trim(),
        name,
        slug,
        category: form.category.value,
        summary: form.summary.value.trim(),
        description: form.description.value.trim(),
        images,
        status: form.published.checked ? 'published' : 'draft',
        sort_order: Number(form.sort_order.value) || 0,
      };
      let productId = product?.id;
      if (productId) {
        const { error } = await sb.from('products').update(record).eq('id', productId);
        if (error) throw error;
      } else {
        const { data, error } = await sb.from('products').insert(record).select('id').single();
        if (error) throw error;
        productId = data.id;
      }
      if (removedVariants.length) {
        const { error } = await sb.from('product_variants').delete().in('id', removedVariants);
        if (error) throw error;
      }
      for (const r of rows) {
        const values = { label: r.label, price_hkd: r.price_hkd, stock: r.stock, sort_order: r.sort_order };
        const { error } = r.id
          ? await sb.from('product_variants').update(values).eq('id', r.id)
          : await sb.from('product_variants').insert({ ...values, product_id: productId });
        if (error) throw error;
      }
      toast('已儲存');
      show();
    } catch (err) {
      console.error(err);
      fail(err.code === '23505' ? '網址代號已被使用，請改另一個。' : `未能儲存：${err.message}`);
      submit.disabled = false;
      submit.textContent = '儲存';
    }
  });
}

// ------------------------------------------------------------------
// Shop settings
// ------------------------------------------------------------------
async function settingsTab(tab) {
  const { data: s, error } = await sb.from('shop_settings').select('*').eq('id', 1).single();
  if (error) throw error;
  tab.innerHTML = `
    <form id="settings-form" class="flex max-w-2xl flex-col gap-6" novalidate>
      <fieldset class="card flex flex-col gap-4 p-5">
        <label class="flex items-center gap-3"><input type="checkbox" name="delivery_enabled" class="h-5 w-5 accent-[#B8913A]" ${s.delivery_enabled ? 'checked' : ''}><span class="font-bold">提供送貨（香港）<span class="ml-2 text-sm font-normal text-muted">取消剔選即暫停接受訂單</span></span></label>
        <div class="grid gap-4 sm:grid-cols-2">
          <div><label class="form-label" for="s-fee">運費（HK$）</label><input id="s-fee" name="delivery_fee_hkd" type="number" min="0" step="1" class="form-input" value="${s.delivery_fee_hkd}"></div>
          <div><label class="form-label" for="s-free">滿多少免運費（HK$，留空即不設）</label><input id="s-free" name="free_delivery_over_hkd" type="number" min="1" step="1" class="form-input" value="${s.free_delivery_over_hkd ?? ''}"></div>
        </div>
        <div><label class="form-label" for="s-note">送貨說明</label><input id="s-note" name="delivery_note" class="form-input" value="${esc(s.delivery_note)}" maxlength="200"></div>
      </fieldset>
      <div><button type="submit" class="btn-primary">儲存設定</button></div>
    </form>`;
  const form = tab.querySelector('#settings-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fee = Number(form.delivery_fee_hkd.value);
    const free = form.free_delivery_over_hkd.value ? Number(form.free_delivery_over_hkd.value) : null;
    if (!Number.isInteger(fee) || fee < 0 || (free !== null && (!Number.isInteger(free) || free <= 0))) {
      toast('運費須為 0 或以上的整數。', 4000);
      return;
    }
    const { error: saveError } = await sb.from('shop_settings').update({
      delivery_enabled: form.delivery_enabled.checked,
      delivery_fee_hkd: fee,
      free_delivery_over_hkd: free,
      delivery_note: form.delivery_note.value.trim(),
    }).eq('id', 1);
    toast(saveError ? `未能儲存：${saveError.message}` : '設定已儲存', 3500);
  });
}

// ------------------------------------------------------------------
async function init() {
  if (!supabaseConfigured()) {
    root.innerHTML = '<div class="alert alert-info">尚未設定。</div>';
    return;
  }
  const user = await requireUser();
  sb = await getClient();
  const { data: me } = await sb.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (!me) {
    root.innerHTML = `
      <div class="flex flex-col items-center gap-4 py-24 text-center">
        <h1 class="section-title">沒有權限</h1>
        <p class="text-muted">此頁只供管理員使用。</p>
        <a href="index.html" class="btn-primary">返回首頁</a>
      </div>`;
    return;
  }
  window.addEventListener('hashchange', show);
  show();
}

init();
