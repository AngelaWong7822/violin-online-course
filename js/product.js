// Product page: product.html?p=<slug>
import { mountLayout, applyConfigLinks, esc, formatHKD, showError, toast } from './layout.js';
import {
  getProduct, getShopSettings, startShopCheckout, CATEGORIES, productBrand, productCover,
} from './shop-data.js';

mountLayout();
const root = document.getElementById('page-root');
const MAX_QUANTITY = 10;

// Arm length = neck to the middle of the palm, arm stretched out.
const SIZE_GUIDE = [
  ['1/16', '約 3–4 歲', '35–38 cm'],
  ['1/10', '約 4–5 歲', '38–42 cm'],
  ['1/8', '約 5–6 歲', '42–46 cm'],
  ['1/4', '約 6–8 歲', '46–51 cm'],
  ['1/2', '約 8–10 歲', '51–56 cm'],
  ['3/4', '約 10–12 歲', '56–60 cm'],
  ['4/4', '12 歲或以上／成人', '60 cm 或以上'],
];

function sizeGuide() {
  return `
    <details class="faq card">
      <summary><span>尺寸建議</span><svg class="h-5 w-5 shrink-0 text-gold-deep transition-transform" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>
      <div class="px-5 pb-5">
        <table class="w-full text-left text-sm">
          <thead class="text-muted"><tr><th class="py-2 font-medium">尺寸</th><th class="py-2 font-medium">參考年齡</th><th class="py-2 font-medium">手臂長度*</th></tr></thead>
          <tbody>${SIZE_GUIDE.map(([s, a, l]) => `<tr class="border-t border-sand"><td class="py-2 font-medium">${s}</td><td class="py-2">${a}</td><td class="py-2">${l}</td></tr>`).join('')}</tbody>
        </table>
        <p class="mt-3 text-xs leading-5 text-muted">* 手臂向前伸直，由頸側量至掌心中央。以上僅供參考，如介乎兩個尺寸之間，建議選較細的尺寸；如有疑問，歡迎 <a href="#" data-whatsapp>WhatsApp 查詢</a>。</p>
      </div>
    </details>`;
}

function gallery(p) {
  const images = p.images || [];
  if (images.length <= 1) return `<div class="card self-start overflow-hidden">${productCover(p, 'aspect-square h-auto')}</div>`;
  return `
    <div class="flex flex-col gap-3 self-start">
      <div class="card overflow-hidden"><img id="main-image" src="${esc(images[0])}" alt="${esc(p.name)}" class="aspect-square w-full object-cover"></div>
      <div class="grid grid-cols-5 gap-2">
        ${images.map((src, i) => `<button type="button" data-thumb="${esc(src)}" class="overflow-hidden rounded-lg ring-2 ${i === 0 ? 'ring-gold' : 'ring-transparent'}" aria-label="相片 ${i + 1}"><img src="${esc(src)}" alt="" class="aspect-square w-full object-cover"></button>`).join('')}
      </div>
    </div>`;
}

function render(p, settings) {
  const brand = productBrand(p);
  const variants = p.product_variants;
  const firstInStock = variants.find((v) => v.stock > 0);
  const delivery = settings.delivery_enabled;
  const deliveryText = [
    settings.delivery_fee_hkd ? `運費 ${formatHKD(settings.delivery_fee_hkd)}` : '免運費',
    settings.free_delivery_over_hkd && settings.delivery_fee_hkd ? `，滿 ${formatHKD(settings.free_delivery_over_hkd)} 免運費` : '',
    '。',
  ].join('');

  document.title = `${brand ? `${brand} ` : ''}${p.name} | 樂器商店`;
  root.innerHTML = `
    <a href="shop.html" class="text-sm font-medium no-underline">‹ 樂器商店</a>
    <div class="mt-5 grid gap-10 lg:grid-cols-2">
      ${gallery(p)}
      <div class="flex min-w-0 flex-col gap-6">
        <div>
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span class="tag bg-cream text-[#6B5320]">${esc(CATEGORIES[p.category] || '')}</span>${brand ? `<span>${esc(brand)}</span>` : ''}
          </div>
          <h1 class="mt-2 font-serif text-3xl font-bold">${esc(p.name)}</h1>
          <div id="price" class="mt-3 text-2xl font-bold"></div>
        </div>

        <form id="buy-form" class="flex flex-col gap-6" novalidate>
          ${variants.length ? `
          <fieldset>
            <legend class="form-label">${p.category === 'violin' ? '尺寸' : '款式'}</legend>
            <div class="flex flex-wrap gap-2">
              ${variants.map((v) => `
                <label class="relative">
                  <input type="radio" name="variant" value="${v.id}" class="peer sr-only" ${v.stock <= 0 ? 'disabled' : ''} ${v === firstInStock ? 'checked' : ''}>
                  <span class="flex min-w-[4.5rem] cursor-pointer flex-col items-center rounded-xl border border-[#D9CBA8] bg-white px-4 py-2.5 text-center peer-checked:border-gold-dark peer-checked:bg-cream peer-checked:ring-2 peer-checked:ring-gold/40 peer-disabled:cursor-not-allowed peer-disabled:opacity-45 peer-focus-visible:ring-2 peer-focus-visible:ring-gold">
                    <span class="font-bold">${esc(v.label)}</span>
                    <span class="text-xs text-muted">${v.stock <= 0 ? '已售罄' : formatHKD(v.price_hkd)}</span>
                  </span>
                </label>`).join('')}
            </div>
            <p id="stock-note" class="form-hint"></p>
          </fieldset>` : '<div class="alert alert-info">此貨品暫時未有供應。</div>'}

          <div>
            <label for="quantity" class="form-label">數量</label>
            <select id="quantity" name="quantity" class="form-input w-28"></select>
          </div>

          <div class="rounded-xl border border-line bg-white p-4">
            ${delivery
              ? `<div class="font-medium">🚚 送貨上門（只限香港）</div>
                 <div class="mt-1 text-sm leading-6 text-muted">${deliveryText}${esc(settings.delivery_note)}</div>`
              : '<div class="text-sm text-muted">暫時未能提供送貨，請稍後再試。</div>'}
          </div>

          <div class="flex flex-col gap-3 border-t border-sand pt-5">
            <dl class="flex flex-col gap-1.5 text-[15px]">
              <div class="flex justify-between"><dt class="text-muted">貨品</dt><dd id="subtotal"></dd></div>
              <div class="flex justify-between"><dt class="text-muted">運費</dt><dd id="shipping"></dd></div>
              <div class="mt-1 flex items-baseline justify-between"><dt class="font-medium">合計</dt><dd id="total" class="text-xl font-bold"></dd></div>
            </dl>
            <button type="submit" id="buy-btn" class="btn-primary" ${firstInStock && delivery ? '' : 'disabled'}>${firstInStock ? '立即購買' : '已售罄'}</button>
            <p class="text-center text-[13px] text-muted">信用卡 · Apple Pay · Google Pay · Alipay · WeChat Pay</p>
          </div>
        </form>

        ${p.description ? `<section><h2 class="mb-2 font-serif text-xl font-bold">貨品介紹</h2><p class="whitespace-pre-line text-[15px] leading-8 text-[#4A4136]">${esc(p.description)}</p></section>` : ''}
        ${p.category === 'violin' ? sizeGuide() : ''}
        <p class="text-sm text-muted">購買前請先閱讀<a href="refund.html">退款政策</a>。</p>
      </div>
    </div>`;
  applyConfigLinks(root);

  const form = document.getElementById('buy-form');
  const selected = () => variants.find((v) => v.id === form.variant?.value);
  const update = () => {
    const v = selected();
    const qtySelect = form.quantity;
    const max = v ? Math.min(v.stock, MAX_QUANTITY) : 1;
    const keep = Math.min(Number(qtySelect.value || 1), max);
    qtySelect.innerHTML = Array.from({ length: Math.max(max, 1) }, (_, i) => `<option value="${i + 1}" ${i + 1 === keep ? 'selected' : ''}>${i + 1}</option>`).join('');
    qtySelect.disabled = !v;
    const prices = variants.map((x) => x.price_hkd);
    document.getElementById('price').textContent = v ? formatHKD(v.price_hkd)
      : prices.length ? formatHKD(Math.min(...prices)) : '';
    // Same rule as create-shop-checkout: free delivery from a set amount.
    const subtotal = v ? v.price_hkd * keep : 0;
    const free = settings.free_delivery_over_hkd != null && subtotal >= settings.free_delivery_over_hkd;
    const shipping = free ? 0 : settings.delivery_fee_hkd;
    document.getElementById('subtotal').textContent = v ? formatHKD(subtotal) : '—';
    document.getElementById('shipping').textContent = v ? (shipping ? formatHKD(shipping) : '免運費') : '—';
    document.getElementById('total').textContent = v ? formatHKD(subtotal + shipping) : '—';
    const note = document.getElementById('stock-note');
    if (note) note.textContent = v && v.stock <= 3 ? `只剩 ${v.stock} 件` : '';
  };
  form.addEventListener('change', update);
  update();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const v = selected();
    if (!v) return;
    const button = document.getElementById('buy-btn');
    button.disabled = true;
    button.textContent = '正在前往付款頁面…';
    const message = await startShopCheckout({
      slug: p.slug,
      variantId: v.id,
      quantity: Number(form.quantity.value),
    });
    if (message) {
      toast(message, 4000);
      button.disabled = false;
      button.textContent = '立即購買';
    }
  });

  root.querySelectorAll('[data-thumb]').forEach((btn) => btn.addEventListener('click', () => {
    document.getElementById('main-image').src = btn.dataset.thumb;
    root.querySelectorAll('[data-thumb]').forEach((b) => b.classList.toggle('ring-gold', b === btn));
    root.querySelectorAll('[data-thumb]').forEach((b) => b.classList.toggle('ring-transparent', b !== btn));
  }));
}

async function init() {
  const slug = new URLSearchParams(location.search).get('p');
  try {
    const [product, settings] = await Promise.all([slug ? getProduct(slug) : null, getShopSettings()]);
    if (!product) {
      document.title = "找不到貨品 | Tom's Violin Studio";
      root.innerHTML = `
        <div class="flex flex-col items-center gap-4 py-24 text-center">
          <h1 class="section-title">找不到此貨品</h1>
          <p class="text-muted">貨品可能已下架或連結有誤。</p>
          <a href="shop.html" class="btn-primary">返回樂器商店</a>
        </div>`;
      return;
    }
    render(product, settings);
  } catch (err) {
    console.error(err);
    showError(root, '暫時未能載入貨品，請稍後再試。');
  }
}

init();
