// 樂器商店: products, settings and checkout (Supabase + create-shop-checkout).
import { getClient, supabaseConfigured } from './supabase.js';
import { getSession, getProfile, siteBase } from './auth.js';
import { esc, formatHKD } from './layout.js';

export const CATEGORIES = { violin: '小提琴', accessory: '配件' };
export const STATUS_LABELS = {
  paid: '已付款 · 處理中',
  ready: '可取貨',
  shipped: '已寄出',
  completed: '已完成',
  refunded: '已退款',
  cancelled: '已取消',
};

const bySort = (a, b) => a.sort_order - b.sort_order;

/** Published products with their variants (sorted). */
export async function listProducts() {
  if (!supabaseConfigured()) return [];
  const sb = await getClient();
  const { data, error } = await sb
    .from('products')
    .select('*, product_variants(id, label, price_hkd, stock, sort_order)')
    .eq('status', 'published')
    .order('sort_order');
  if (error) throw error;
  for (const p of data) p.product_variants.sort(bySort);
  return data;
}

export async function getProduct(slug) {
  if (!supabaseConfigured()) return null;
  const sb = await getClient();
  const { data, error } = await sb
    .from('products')
    .select('*, product_variants(id, label, price_hkd, stock, sort_order)')
    .eq('slug', slug)
    .eq('status', 'published')
    .maybeSingle();
  if (error) throw error;
  if (data) data.product_variants.sort(bySort);
  return data;
}

export async function getShopSettings() {
  const sb = await getClient();
  const { data, error } = await sb.from('shop_settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  return data;
}

/** "HK$1,200" or "HK$1,200 起" when sizes have different prices. */
export function priceFrom(variants) {
  if (!variants.length) return '';
  const prices = variants.map((v) => v.price_hkd);
  const min = Math.min(...prices);
  return min === Math.max(...prices) ? formatHKD(min) : `${formatHKD(min)} 起`;
}

/** Brand + name without placeholder brands like "[品牌待定]". */
export const productBrand = (p) => (p.brand && !p.brand.startsWith('[') ? p.brand : '');

/** Cover image or a plain tile with the name. */
export function productCover(p, cls = 'h-56') {
  const img = (p.images || [])[0];
  if (img) return `<img src="${esc(img)}" alt="${esc(p.name)}" class="${cls} w-full object-cover" loading="lazy">`;
  return `
    <div class="${cls} flex items-center justify-center bg-cream" aria-hidden="true">
      <span class="text-5xl">${p.category === 'violin' ? '🎻' : '🎼'}</span>
    </div>`;
}

/**
 * Pay for one shop item through Stripe. Not logged in → login first,
 * no profile → finish it first. Resolves with an error message (string)
 * when it could not start.
 */
export async function startShopCheckout({ slug, variantId, quantity }) {
  if (!supabaseConfigured()) return '付款功能尚未設定。';
  const resume = `product.html?p=${encodeURIComponent(slug)}`;
  const session = await getSession();
  if (!session) {
    location.href = `login.html?next=${encodeURIComponent(resume)}`;
    return null;
  }
  const sb = await getClient();
  const { data, error } = await sb.functions.invoke('create-shop-checkout', {
    body: { variant_id: variantId, quantity, return_base: siteBase() },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!error && data?.url) {
    location.href = data.url;
    return null;
  }
  let body = data;
  if (error?.context && typeof error.context.json === 'function') {
    try { body = await error.context.json(); } catch { /* keep generic */ }
  }
  switch (body?.error) {
    case 'not_logged_in':
      return '登入狀態已失效，請登出後重新登入，再試一次。';
    case 'no_profile': {
      const profile = await getProfile(session.user.id).catch(() => null);
      if (profile) return '暫時未能前往付款頁面，請稍後再試。';
      location.href = `account.html?setup=1&next=${encodeURIComponent(resume)}`;
      return null;
    }
    case 'out_of_stock':
      return body.stock > 0 ? `此款式只剩 ${body.stock} 件，請減少數量。` : '此款式已售罄。';
    case 'not_available':
      return '此貨品暫時未能購買。';
    case 'fulfilment_unavailable':
      return '暫時未能提供送貨，請稍後再試。';
    default:
      return '暫時未能前往付款頁面，請稍後再試。';
  }
}
