// E-mails sent by the Edge Functions through Resend (same sender as the
// Supabase Auth e-mails). Secret: RESEND_API_KEY (Resend → API Keys,
// "Sending access", domain tomlee-violin.com).
//
// Sending never throws: a failed e-mail is logged and reported as false, so
// a payment is never rejected because an e-mail could not go out.

export const SITE = 'https://academy.tomlee-violin.com';
const FROM = "Tom's Violin Studio <noreply@tomlee-violin.com>";
export const STUDIO_EMAIL = Deno.env.get('STUDIO_EMAIL') || 'tomleeviolin@gmail.com';

export async function sendEmail(opts: { to: string; subject: string; html: string; replyTo?: string }) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    console.error('email: RESEND_API_KEY is not set');
    return false;
  }
  if (!opts.to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: FROM,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        reply_to: opts.replyTo || STUDIO_EMAIL,
      }),
    });
    if (!res.ok) {
      console.error('email: Resend', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('email: send failed', err);
    return false;
  }
}

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------
export const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const hkd = (n: number) => `HK$${Number(n || 0).toLocaleString('en-HK')}`;

export const hkDate = (iso: string | Date) => {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000); // Hong Kong time
  return `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`;
};

const p = (html: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:#4A4136;">${html}</p>`;

const button = (href: string, label: string) => `
  <tr><td align="center" style="padding:8px 32px 8px;">
    <a href="${href}" style="display:inline-block;background:#C9A24B;color:#2E2820;text-decoration:none;font-weight:700;font-size:16px;padding:14px 36px;border-radius:999px;">${label}</a>
  </td></tr>`;

/** Rows of label / value in a light box. */
function details(rows: [string, string][], total?: [string, string]) {
  const line = ([k, v]: [string, string], strong = false) => `
    <tr>
      <td style="padding:6px 0;font-size:14px;color:#5A5045;vertical-align:top;white-space:nowrap;">${k}</td>
      <td style="padding:6px 0 6px 16px;font-size:${strong ? 16 : 14}px;color:#2E2820;text-align:right;${strong ? 'font-weight:700;' : ''}">${v}</td>
    </tr>`;
  return `
  <tr><td style="padding:4px 32px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F1E3;border-radius:12px;padding:10px 16px;">
      ${rows.map((r) => line(r)).join('')}
      ${total ? `<tr><td colspan="2" style="border-top:1px solid #E5D9BC;padding:0;"></td></tr>${line(total, true)}` : ''}
    </table>
  </td></tr>`;
}

function layout(title: string, body: string, footerNote = '如有任何查詢，可直接回覆此電郵。') {
  return `<!doctype html>
<html lang="zh-Hant-HK">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#FFFCF5;font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',Arial,sans-serif;color:#2E2820;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFCF5;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #EDE3CC;border-radius:16px;">
        <tr><td style="padding:28px 32px 8px;text-align:center;">
          <img src="${SITE}/img/logo.png" width="56" height="56" alt="" style="display:inline-block;border:0;">
          <div style="margin-top:8px;font-family:'Noto Serif TC',Georgia,serif;font-size:18px;font-weight:700;color:#2E2820;">Tom's Violin Studio</div>
        </td></tr>
        ${body}
        <tr><td style="padding:8px 32px 28px;">
          <p style="margin:0;font-size:13px;line-height:1.8;color:#5A5045;">${footerNote}</p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#8A7F6E;">© Tom's Violin Studio · <a href="${SITE}" style="color:#8A7F6E;">academy.tomlee-violin.com</a></p>
    </td></tr>
  </table>
</body>
</html>`;
}

const intro = (heading: string, paragraphs: string[]) => `
  <tr><td style="padding:16px 32px 4px;">
    <h1 style="margin:0 0 12px;font-size:20px;line-height:1.5;color:#2E2820;">${heading}</h1>
    ${paragraphs.map(p).join('')}
  </td></tr>`;

// ------------------------------------------------------------------
// Templates
// ------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
type Order = Record<string, any>;

function orderRows(o: Order): [string, string][] {
  return [
    ['訂單編號', `#${o.order_no}`],
    ['貨品', `${esc(o.product_name)}（${esc(o.variant_label)}）× ${o.quantity}`],
    ['貨品金額', hkd(o.amount_hkd - o.shipping_hkd)],
    ['運費', o.shipping_hkd ? hkd(o.shipping_hkd) : '免運費'],
  ];
}

function addressRows(o: Order): [string, string][] {
  return [
    ['收件人', esc([o.shipping_name, o.shipping_phone].filter(Boolean).join(' · ') || '—')],
    ['送貨地址', esc(o.shipping_address || '—')],
  ];
}

export function orderConfirmationEmail(o: Order) {
  const name = o.customer_name ? `${esc(o.customer_name)} 您好，` : '您好，';
  return {
    subject: `訂單確認 #${o.order_no} · Tom's Violin Studio`,
    html: layout('訂單確認', `
      ${intro('多謝閣下的訂購！', [
        name,
        '我們已收到閣下的付款，訂單資料如下。貨品一般於付款後約 3–5 個工作天送達，寄出時會再以電郵通知閣下。',
      ])}
      ${details(orderRows(o), ['合計', hkd(o.amount_hkd)])}
      ${details(addressRows(o))}
      ${button(`${SITE}/my-courses.html#orders`, '查看我的訂單')}`),
  };
}

export function orderShippedEmail(o: Order) {
  const name = o.customer_name ? `${esc(o.customer_name)} 您好，` : '您好，';
  const tracking = String(o.tracking_info || '').trim();
  return {
    subject: `訂單 #${o.order_no} 已寄出 · Tom's Violin Studio`,
    html: layout('訂單已寄出', `
      ${intro('閣下的訂單已寄出', [
        name,
        `訂單 #${o.order_no} 已經寄出，請留意收貨。`,
      ])}
      ${tracking ? details([['物流資料', esc(tracking).replace(/\n/g, '<br>')]]) : ''}
      ${details([['貨品', `${esc(o.product_name)}（${esc(o.variant_label)}）× ${o.quantity}`], ...addressRows(o)])}
      ${button(`${SITE}/my-courses.html#orders`, '查看我的訂單')}`),
  };
}

export function adminNewOrderEmail(o: Order) {
  return {
    subject: `新訂單 #${o.order_no}：${o.product_name}（${o.variant_label}）× ${o.quantity}`,
    html: layout('新訂單', `
      ${intro(`新訂單 #${o.order_no}`, [`${hkDate(o.paid_at)} 收到新訂單，已付款 ${hkd(o.amount_hkd)}。`])}
      ${details([
        ...orderRows(o),
        ['客人', esc(o.customer_name || '—')],
        ['WhatsApp', esc(o.customer_whatsapp || '—')],
        ['電郵', esc(o.customer_email || '—')],
        ...addressRows(o),
      ], ['合計', hkd(o.amount_hkd)])}
      ${button(`${SITE}/admin.html#orders`, '開啟管理頁')}`, '此電郵只發送給管理員。'),
  };
}

export function courseConfirmationEmail(c: { name?: string; title: string; slug: string; amount: number; expiresAt: string }) {
  const name = c.name ? `${esc(c.name)} 您好，` : '您好，';
  return {
    subject: `報讀確認：${c.title} · Tom's Violin Studio`,
    html: layout('報讀確認', `
      ${intro('多謝閣下報讀！', [
        name,
        `閣下已成功報讀「${esc(c.title)}」，課程現已開通，可即時開始上課。`,
      ])}
      ${details([
        ['課程', esc(c.title)],
        ['觀看期至', hkDate(c.expiresAt)],
      ], ['已付款', hkd(c.amount)])}
      ${button(`${SITE}/lesson.html?c=${encodeURIComponent(c.slug)}&l=1`, '開始上課')}
      <tr><td style="padding:4px 32px 4px;">${p(`觀看期內可無限次重溫所有課堂。隨時可於「<a href="${SITE}/my-courses.html" style="color:#7A5C1C;">我的課程</a>」繼續上次的進度。`)}</td></tr>`),
  };
}

export function refundEmail(r: {
  name?: string; item: string; reference: string; refundNow: number; refundTotal: number; paid: number; full: boolean;
}) {
  const name = r.name ? `${esc(r.name)} 您好，` : '您好，';
  return {
    subject: `退款確認：${r.reference} · Tom's Violin Studio`,
    html: layout('退款確認', `
      ${intro('退款已處理', [
        name,
        r.full
          ? `我們已為閣下辦理${esc(r.reference)}的全數退款。`
          : `我們已為閣下辦理${esc(r.reference)}的部分退款。`,
        '款項會退回原付款方式。視乎發卡銀行或支付平台，一般需 5–10 個工作天入帳。',
      ])}
      ${details([
        ['項目', esc(r.item)],
        ['原付款金額', hkd(r.paid)],
        ...(r.refundTotal !== r.refundNow ? [['累計已退款', hkd(r.refundTotal)] as [string, string]] : []),
      ], ['今次退款', hkd(r.refundNow)])}
      ${r.full && r.reference.startsWith('課程') ? `<tr><td style="padding:4px 32px 4px;">${p('退款後，此課程的觀看權限亦已停止。')}</td></tr>` : ''}`),
  };
}
