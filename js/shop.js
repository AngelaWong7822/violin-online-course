// 樂器商店: shop.html?cat=violin|accessory
import { mountLayout, esc, showError } from './layout.js';
import { listProducts, CATEGORIES, priceFrom, productBrand, productCover } from './shop-data.js';

mountLayout();
const root = document.getElementById('page-root');

function card(p) {
  const variants = p.product_variants;
  const soldOut = variants.length > 0 && variants.every((v) => v.stock <= 0);
  const brand = productBrand(p);
  return `
    <a href="product.html?p=${encodeURIComponent(p.slug)}" class="card group flex flex-col overflow-hidden text-ink no-underline transition hover:shadow-md">
      ${productCover(p)}
      <div class="flex flex-1 flex-col gap-2 p-5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="tag bg-cream text-[#6B5320]">${esc(CATEGORIES[p.category] || '')}</span>
          ${soldOut ? '<span class="tag bg-[#EFE9DC] text-[#4A4136]">已售罄</span>' : ''}
        </div>
        ${brand ? `<div class="text-sm text-muted">${esc(brand)}</div>` : ''}
        <h2 class="font-serif text-xl font-bold group-hover:text-gold-deep">${esc(p.name)}</h2>
        ${p.summary ? `<p class="flex-1 text-[15px] leading-7 text-muted">${esc(p.summary)}</p>` : '<div class="flex-1"></div>'}
        <div class="mt-2 text-lg font-bold">${priceFrom(variants)}</div>
      </div>
    </a>`;
}

function render(products, cat) {
  const shown = cat ? products.filter((p) => p.category === cat) : products;
  const tab = (value, label) => {
    const active = (cat || '') === value;
    const href = value ? `shop.html?cat=${value}` : 'shop.html';
    return `<a href="${href}" class="rounded-full px-4 py-2 text-[15px] no-underline ${active ? 'bg-ink text-ivory' : 'bg-white text-ink ring-1 ring-line hover:bg-sand'}" ${active ? 'aria-current="page"' : ''}>${label}</a>`;
  };
  root.innerHTML = `
    <h1 class="font-serif text-3xl font-bold sm:text-4xl">樂器商店</h1>
    <p class="mt-3 max-w-[36em] text-base leading-8 text-muted">由 Tom sir 挑選，適合初學者的樂器及配件。送貨上門（只限香港）。</p>
    <nav class="mt-6 flex flex-wrap gap-2" aria-label="貨品分類">
      ${tab('', '全部')}
      ${Object.entries(CATEGORIES).map(([v, l]) => tab(v, l)).join('')}
    </nav>
    <div class="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      ${shown.length ? shown.map(card).join('') : '<div class="card p-8 text-center text-muted sm:col-span-2 lg:col-span-3">此分類暫時未有貨品，敬請期待。</div>'}
    </div>`;
}

async function init() {
  const cat = new URLSearchParams(location.search).get('cat');
  try {
    const products = await listProducts();
    render(products, CATEGORIES[cat] ? cat : '');
  } catch (err) {
    console.error(err);
    showError(root, '暫時未能載入貨品，請稍後再試。');
  }
}

init();
