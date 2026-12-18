import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { fmtTicketDateTime } from '../utils/queueEngine';

export function buildTicketCheckUrl(ticketCode) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/?queue=check&ticket=${encodeURIComponent(ticketCode)}`;
}

/**
 * Exact 80mm thermal ticket replica matching Energy Directorate Room 18 photo:
 *   بەڕێوبەرایەتی فرۆشیاری وزە ٢
 *   بەرپرسی تەکنیک
 *   ژووری ١٨ - قسم التقنية
 *         A - 509
 *     31-08-2026 08:58
 *    لە چاوەڕوانی دان: 9
 *   © Runaki — Energy Sales 2
 */
export default function QueueTicketPaper({ ticket, showQr = true, compact = false }) {
  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    if (!showQr || !ticket?.ticketCode) {
      setQrUrl('');
      return;
    }
    QRCode.toDataURL(buildTicketCheckUrl(ticket.ticketCode), {
      width: 112,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [ticket?.ticketCode, showQr]);

  if (!ticket) return null;

  return (
    <div
      dir="rtl"
      className="mx-auto select-none text-center relative overflow-hidden"
      style={{
        width: compact ? 252 : 294,
        background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        color: '#0f172a',
        padding: compact ? '18px 16px 16px' : '24px 20px 20px',
        borderRadius: 6,
        boxShadow: '0 20px 50px rgba(2, 6, 23, 0.35), 0 1px 0 rgba(255,255,255,0.85) inset',
        border: '1px solid rgba(15, 23, 42, 0.12)',
        fontFamily: '"Vazirmatn", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 4,
          background:
            'repeating-linear-gradient(90deg, rgba(15,23,42,0.08) 0 6px, transparent 6px 12px)',
        }}
      />

      <div
        style={{
          fontSize: compact ? 13 : 15,
          fontWeight: 700,
          color: '#1e293b',
          lineHeight: 1.5,
          marginBottom: 4,
        }}
      >
        {ticket.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢'}
      </div>

      <div
        style={{
          fontSize: compact ? 19 : 22,
          fontWeight: 900,
          color: '#020617',
          lineHeight: 1.35,
        }}
      >
        {ticket.serviceName}
      </div>

      {ticket.serviceSubtitle && (
        <div
          style={{
            fontSize: compact ? 16 : 19,
            fontWeight: 700,
            color: '#0f172a',
            lineHeight: 1.45,
            marginTop: 2,
          }}
        >
          {ticket.serviceSubtitle}
        </div>
      )}

      <div
        dir="ltr"
        style={{
          fontSize: compact ? 36 : 44,
          fontWeight: 900,
          letterSpacing: '0.03em',
          color: '#020617',
          marginTop: compact ? 18 : 24,
          marginBottom: 4,
          lineHeight: 1.08,
          fontFamily: 'Arial, sans-serif',
        }}
      >
        {ticket.ticketCode}
      </div>

      <div
        dir="ltr"
        style={{
          fontSize: compact ? 14 : 15.5,
          fontWeight: 600,
          color: '#1e293b',
          fontFamily: 'Arial, sans-serif',
          letterSpacing: '0.02em',
        }}
      >
        {ticket.createdDisplay || fmtTicketDateTime(ticket.createdAtMs)}
      </div>

      <div
        style={{
          fontSize: compact ? 14 : 15.5,
          fontWeight: 700,
          color: '#0f172a',
          marginTop: 8,
        }}
      >
        لە چاوەڕوانی دان: <span dir="ltr">{ticket.waitingAheadAtPrint ?? 0}</span>
      </div>

      {showQr && qrUrl && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px dashed rgba(15, 23, 42, 0.18)',
          }}
        >
          <img
            src={qrUrl}
            alt={ticket.ticketCode}
            style={{ width: compact ? 76 : 90, height: compact ? 76 : 90, margin: '0 auto', display: 'block' }}
          />
          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', marginTop: 4 }}>
            سکان بکە بۆ بینینی سڕەکەت بە ڕاستەوخۆ
          </div>
        </div>
      )}

      <div
        dir="ltr"
        style={{
          fontSize: compact ? 12 : 13,
          fontWeight: 600,
          color: '#334155',
          marginTop: showQr && qrUrl ? 10 : 18,
          fontFamily: 'Arial, sans-serif',
        }}
      >
        {ticket.footerText || '© Runaki — Energy Sales 2'}
      </div>
    </div>
  );
}

export async function printBrowserQueueTicket(ticket, includeQr = true) {
  if (!ticket) return;
  let qrDataUrl = '';
  if (includeQr) {
    try {
      qrDataUrl = await QRCode.toDataURL(buildTicketCheckUrl(ticket.ticketCode), {
        width: 120,
        margin: 1,
      });
    } catch {
      qrDataUrl = '';
    }
  }

  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const html = `<!doctype html>
<html dir="rtl" lang="ckb">
<head>
<meta charset="utf-8" />
<title>${esc(ticket.ticketCode)}</title>
<style>
  @page { size: 80mm auto; margin: 2mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 4mm 3mm;
    width: 74mm;
    background: #fff;
    color: #000;
    text-align: center;
    font-family: "Vazirmatn", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif;
  }
  .org { font-size: 13px; font-weight: 700; margin-bottom: 4px; }
  .svc { font-size: 20px; font-weight: 900; line-height: 1.3; }
  .sub { font-size: 17px; font-weight: 700; line-height: 1.35; margin-top: 2px; }
  .code {
    direction: ltr;
    font-size: 40px;
    font-weight: 900;
    margin: 18px 0 4px;
    line-height: 1.05;
    font-family: Arial, sans-serif;
  }
  .dt { direction: ltr; font-size: 14px; font-weight: 600; font-family: Arial, sans-serif; }
  .wait { font-size: 14px; font-weight: 700; margin-top: 6px; }
  .qr { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #333; }
  .qr img { width: 84px; height: 84px; }
  .qr-cap { font-size: 10px; font-weight: 700; margin-top: 2px; }
  .foot { direction: ltr; font-size: 12px; font-weight: 600; margin-top: 14px; font-family: Arial, sans-serif; }
</style>
</head>
<body>
  <div class="org">${esc(ticket.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢')}</div>
  <div class="svc">${esc(ticket.serviceName)}</div>
  ${ticket.serviceSubtitle ? `<div class="sub">${esc(ticket.serviceSubtitle)}</div>` : ''}
  <div class="code">${esc(ticket.ticketCode)}</div>
  <div class="dt">${esc(ticket.createdDisplay || fmtTicketDateTime(ticket.createdAtMs))}</div>
  <div class="wait">لە چاوەڕوانی دان: ${ticket.waitingAheadAtPrint ?? 0}</div>
  ${qrDataUrl ? `<div class="qr"><img src="${qrDataUrl}" /><div class="qr-cap">سکان بکە بۆ بینینی سڕەکەت</div></div>` : ''}
  <div class="foot">${esc(ticket.footerText || '© Runaki — Energy Sales 2')}</div>
</body>
</html>`;

  // Remove any previous hidden print iframe immediately so rapid consecutive prints stay clean
  document.querySelectorAll('iframe[data-runaki-print-frame="1"]').forEach((el) => el.remove());

  const iframe = document.createElement('iframe');
  iframe.setAttribute('data-runaki-print-frame', '1');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    try {
      iframe.remove();
    } catch {
      /* ignore */
    }
  };

  // Trigger print immediately on next paint (~40ms instead of 220ms) for ultra-fast ticket pulling
  await new Promise((resolve) => {
    setTimeout(() => {
      try {
        const win = iframe.contentWindow;
        if (win) {
          win.onafterprint = cleanup;
          win.focus();
          win.print();
        }
      } finally {
        setTimeout(cleanup, 1500);
        resolve();
      }
    }, 45);
  });
}
