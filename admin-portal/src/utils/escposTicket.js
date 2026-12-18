import { fmtTicketDateTime } from './queueEngine';

let usbDevice = null;
let usbInterfaceNum = 0;
let usbOutEndpoint = 1;
let printerState = {
  connected: false,
  name: '',
  paperWidthMm: 80,
  busy: false,
  lastError: null,
};

const listeners = new Set();

function emit(patch) {
  if (patch) printerState = { ...printerState, ...patch };
  for (const fn of listeners) {
    try {
      fn(printerState);
    } catch {
      /* ignore */
    }
  }
}

export function getTicketPrinterState() {
  return printerState;
}

export function subscribeTicketPrinterState(fn) {
  listeners.add(fn);
  fn(printerState);
  return () => listeners.delete(fn);
}

function findOutEndpoint(dev) {
  const cfg = dev.configuration || dev.configurations?.[0];
  if (!cfg) return null;
  let fallback = null;
  for (const iface of cfg.interfaces || []) {
    for (const alt of iface.alternates || []) {
      const out =
        alt.endpoints.find((ep) => ep.direction === 'out' && ep.type === 'bulk') ||
        alt.endpoints.find((ep) => ep.direction === 'out');
      if (out) {
        if (alt.interfaceClass === 7) {
          return { interfaceNumber: iface.interfaceNumber, endpointNumber: out.endpointNumber };
        }
        if (!fallback) {
          fallback = { interfaceNumber: iface.interfaceNumber, endpointNumber: out.endpointNumber };
        }
      }
    }
  }
  return fallback;
}

async function attachUsbDevice(dev) {
  if (!dev.opened) await dev.open();
  if (!dev.configuration && dev.configurations?.length) {
    await dev.selectConfiguration(dev.configurations[0].configurationValue);
  }
  const ep = findOutEndpoint(dev);
  if (!ep) {
    await dev.close().catch(() => {});
    return { ok: false, error: 'ئەم ئامێرە Endpoint ـی چاپی تێدا نییە' };
  }
  await dev.claimInterface(ep.interfaceNumber);
  usbDevice = dev;
  usbInterfaceNum = ep.interfaceNumber;
  usbOutEndpoint = ep.endpointNumber;
  const name = [dev.manufacturerName, dev.productName].filter(Boolean).join(' ') || 'USB Thermal Printer';
  emit({ connected: true, name, lastError: null });
  return { ok: true };
}

export async function autoReconnectUsbTicketPrinter() {
  if (printerState.connected && usbDevice) return { ok: true };
  if (typeof navigator === 'undefined' || !navigator.usb?.getDevices) return { ok: false };
  try {
    const devices = await navigator.usb.getDevices();
    for (const dev of devices) {
      try {
        const res = await attachUsbDevice(dev);
        if (res.ok) return res;
      } catch {
        /* try next paired device */
      }
    }
  } catch {
    /* ignore */
  }
  return { ok: false };
}

export async function connectUsbTicketPrinter() {
  if (typeof navigator === 'undefined' || !navigator.usb) {
    const msg = 'وێبگەڕەکەت پشتگیری WebUSB ناکات — Chrome یان Edge بەکاربهێنە';
    emit({ lastError: msg });
    return { ok: false, error: msg };
  }
  try {
    const dev = await navigator.usb.requestDevice({ filters: [] });
    return await attachUsbDevice(dev);
  } catch (err) {
    const msg = err?.message || 'گرێدانی پرینتەر سەرکەوتوو نەبوو';
    emit({ lastError: msg });
    return { ok: false, error: msg };
  }
}

export async function disconnectUsbTicketPrinter() {
  if (usbDevice) {
    const d = usbDevice;
    usbDevice = null;
    await d.releaseInterface(usbInterfaceNum).catch(() => {});
    await d.close().catch(() => {});
  }
  emit({ connected: false, name: '', busy: false });
}

function wrapText(ctx, text, maxW) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxW) line = test;
    else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function canvasToRaster(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width;
  const H = canvas.height;
  const wb = Math.ceil(W / 8);
  const data = ctx.getImageData(0, 0, W, H).data;
  const chunks = [new Uint8Array([0x1b, 0x40])];
  const BAND = 240;

  for (let sy = 0; sy < H; sy += BAND) {
    const bh = Math.min(BAND, H - sy);
    chunks.push(
      new Uint8Array([0x1d, 0x76, 0x30, 0x00, wb & 0xff, (wb >> 8) & 0xff, bh & 0xff, (bh >> 8) & 0xff])
    );
    const raster = new Uint8Array(wb * bh);
    for (let y = 0; y < bh; y++) {
      const py = sy + y;
      const ro = y * wb;
      for (let x = 0; x < W; x++) {
        const i = (py * W + x) * 4;
        if (data[i + 3] < 64) continue;
        const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
        if (lum < 168) raster[ro + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    chunks.push(raster);
  }
  chunks.push(new Uint8Array([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]));

  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export async function printEscPosQueueTicket(ticket, widthMm = 80) {
  if (!usbDevice || !printerState.connected) {
    return { ok: false, error: 'پرینتەری USB گرێنەدراوە' };
  }
  emit({ busy: true, lastError: null });
  try {
    const W = widthMm === 58 ? 384 : 576;
    const PAD = widthMm === 58 ? 14 : 24;
    const INNER = W - PAD * 2;
    const SCALE = widthMm === 58 ? 0.74 : 1;
    const FONT = '"Vazirmatn", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
    const fs = (px) => Math.max(14, Math.round(px * SCALE));

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.round(520 * SCALE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.direction = 'rtl';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, canvas.height);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';

    let y = Math.round(34 * SCALE);
    ctx.font = `700 ${fs(24)}px ${FONT}`;
    for (const l of wrapText(ctx, ticket.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢', INNER)) {
      ctx.fillText(l, W / 2, y);
      y += fs(34);
    }
    y += Math.round(6 * SCALE);

    ctx.font = `800 ${fs(34)}px ${FONT}`;
    for (const l of wrapText(ctx, ticket.serviceName, INNER)) {
      ctx.fillText(l, W / 2, y);
      y += fs(42);
    }

    if (ticket.serviceSubtitle) {
      ctx.font = `700 ${fs(30)}px ${FONT}`;
      for (const l of wrapText(ctx, ticket.serviceSubtitle, INNER)) {
        ctx.fillText(l, W / 2, y);
        y += fs(38);
      }
    }

    y += Math.round(28 * SCALE);
    ctx.direction = 'ltr';
    ctx.font = `900 ${fs(64)}px Arial, sans-serif`;
    ctx.fillText(ticket.ticketCode, W / 2, y + fs(20));
    y += fs(54);

    ctx.font = `600 ${fs(24)}px Arial, sans-serif`;
    ctx.fillText(ticket.createdDisplay || fmtTicketDateTime(ticket.createdAtMs), W / 2, y);
    y += fs(36);

    ctx.direction = 'rtl';
    ctx.font = `700 ${fs(24)}px ${FONT}`;
    ctx.fillText(`لە چاوەڕوانی دان: ${ticket.waitingAheadAtPrint ?? 0}`, W / 2, y);
    y += fs(44);

    ctx.direction = 'ltr';
    ctx.font = `600 ${fs(20)}px Arial, sans-serif`;
    ctx.fillText(ticket.footerText || '© Runaki — Energy Sales 2', W / 2, y);
    y += Math.round(30 * SCALE);

    const cropped = document.createElement('canvas');
    cropped.width = W;
    cropped.height = Math.min(canvas.height, Math.ceil(y + 12));
    cropped.getContext('2d').drawImage(canvas, 0, 0);

    const bytes = canvasToRaster(cropped);
    const chunk = 4096;
    for (let i = 0; i < bytes.length; i += chunk) {
      await usbDevice.transferOut(usbOutEndpoint, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    emit({ busy: false });
    return { ok: true };
  } catch (err) {
    const msg = err?.message || 'هەڵە لە چاپی تێرماڵ';
    emit({ busy: false, lastError: msg });
    return { ok: false, error: msg };
  }
}
