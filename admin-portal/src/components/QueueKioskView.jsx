import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Maximize2,
  Monitor,
  Printer,
  SearchCheck,
  X,
} from 'lucide-react';
import RoonakiLogo from './RoonakiLogo';
import { printBrowserQueueTicket } from './QueueTicketPaper';
import {
  getLocalQueueState,
  getTodayDateKey,
  issueQueueTicket,
  playQueueChime,
  subscribeQueueState,
} from '../utils/queueEngine';
import {
  autoReconnectUsbTicketPrinter,
  connectUsbTicketPrinter,
  getTicketPrinterState,
  printEscPosQueueTicket,
  subscribeTicketPrinterState,
} from '../utils/escposTicket';

const KU_DAYS = ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'];
const KU_MONTHS = [
  'کانوونی دووەم',
  'شوبات',
  'ئادار',
  'نیسان',
  'ئایار',
  'حوزەیران',
  'تەممووز',
  'ئاب',
  'ئەیلوول',
  'تشرینی یەکەم',
  'تشرینی دووەم',
  'کانوونی یەکەم',
];

function padRoom(roomNo) {
  const clean = String(roomNo || '').trim();
  if (!clean) return '—';
  return clean.length === 1 ? `0${clean}` : clean;
}

export default function QueueKioskView({ onNavigateMode }) {
  const [queueState, setQueueState] = useState(() => getLocalQueueState());
  const [printer, setPrinter] = useState(() => getTicketPrinterState());
  const [clock, setClock] = useState(() => new Date());
  const [issuingId, setIssuingId] = useState(null);
  const [flashServiceId, setFlashServiceId] = useState(null);
  const [lastToast, setLastToast] = useState(null); // { ticket, statusText, isError }
  const [autoPrint, setAutoPrint] = useState(() => {
    try {
      const saved = localStorage.getItem('runaki_kiosk_autoprint_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toastTimerRef = useRef(null);
  const flashTimerRef = useRef(null);

  useEffect(() => subscribeQueueState((st) => setQueueState(st)), []);
  useEffect(() => subscribeTicketPrinterState(setPrinter), []);
  useEffect(() => {
    void autoReconnectUsbTicketPrinter();
  }, []);

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  function showBriefToast(payload, durationMs = 2800) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setLastToast(payload);
    toastTimerRef.current = setTimeout(() => {
      setLastToast(null);
    }, durationMs);
  }

  function toggleAutoPrint(checked) {
    setAutoPrint(checked);
    try {
      localStorage.setItem('runaki_kiosk_autoprint_v1', checked ? '1' : '0');
    } catch {
      /* ignore */
    }
  }

  const dateKey = getTodayDateKey();
  const activeServices = useMemo(
    () =>
      (queueState.services || [])
        .filter((s) => s.isActive !== false)
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [queueState.services]
  );

  const todayTickets = useMemo(
    () => (queueState.tickets || []).filter((t) => t.dateKey === dateKey),
    [queueState.tickets, dateKey]
  );

  const orgTitle = activeServices[0]?.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢';
  const totalWaitingAll = todayTickets.filter((t) => t.status === 'waiting').length;

  const serviceStats = useMemo(() => {
    const map = new Map();
    for (const s of activeServices) {
      const list = todayTickets.filter((t) => t.serviceId === s.id);
      const waiting = list.filter((t) => t.status === 'waiting').length;
      const serving =
        list
          .filter((t) => t.status === 'called')
          .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0))[0]?.ticketCode || null;
      const maxSeq = list.reduce((m, t) => Math.max(m, Number(t.seqNo) || 0), 0);
      const nextNo = maxSeq > 0 ? maxSeq + 1 : Math.max(1, Number(s.startNumber) || 1);
      map.set(s.id, { waiting, serving, nextNo });
    }
    return map;
  }, [activeServices, todayTickets]);

  async function handleTakeTicket(svc) {
    if (issuingId) return;
    setIssuingId(svc.id);

    try {
      // Instant optimistic ticket issue (< 5ms) with background ordered Firestore sync
      const ticket = await issueQueueTicket(svc, { fast: true });
      playQueueChime();

      // Subtle card confirmation pulse (non-blocking)
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      setFlashServiceId(svc.id);
      flashTimerRef.current = setTimeout(() => setFlashServiceId(null), 500);

      // Show sleek non-blocking pill immediately while auto-printing runs
      showBriefToast({
        ticket,
        statusText: autoPrint
          ? printer.connected
            ? 'ڕاستەوخۆ لەسەر تێرماڵ چاپ دەکرێت...'
            : 'ئاوتۆ چاپ دەکرێت...'
          : 'بلیتەکە تۆمارکرا',
        isError: false,
      });

      if (autoPrint) {
        if (printer.connected) {
          printEscPosQueueTicket(ticket).then((res) => {
            showBriefToast({
              ticket,
              statusText: res.ok
                ? 'ڕاستەوخۆ لەسەر تێرماڵ چاپ کرا'
                : res.error || 'هەڵە لە چاپی ڕاستەوخۆ',
              isError: !res.ok,
            });
          });
        } else {
          void printBrowserQueueTicket(ticket, true);
        }
      }
    } finally {
      // Tiny 220ms anti-double-bounce guard — keeps kiosk super fast for rapid ticket pulling!
      setTimeout(() => setIssuingId(null), 220);
    }
  }

  const hhmm = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`;
  const secs = String(clock.getSeconds()).padStart(2, '0');
  const kuDateLabel = `${KU_DAYS[clock.getDay()]}، ${clock.getDate()} ${KU_MONTHS[clock.getMonth()]} ${clock.getFullYear()}`;

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full flex flex-col lg:flex-row font-kurdish select-none"
      style={{ background: '#F5F2EB', color: '#111318' }}
    >
      {/* RIGHT EDITORIAL MONOLITH SIDEBAR (Matte Obsidian + Brushed Brass) */}
      <aside
        className="lg:w-[360px] xl:w-[400px] shrink-0 flex flex-col justify-between p-6 sm:p-8 lg:p-10 relative overflow-hidden"
        style={{
          background: '#0E1014',
          color: '#F5F2EB',
          borderLeft: '1px solid rgba(196, 160, 88, 0.24)',
        }}
      >
        {/* Subtle Architectural Hairline Grid Pattern (No blurry AI blobs!) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #C4A058 1px, transparent 1px), linear-gradient(to bottom, #C4A058 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Top Official Identity */}
        <div className="relative z-10 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  background: '#171A21',
                  border: '1px solid rgba(196, 160, 88, 0.38)',
                }}
              >
                <RoonakiLogo className="h-8 w-auto" showText={false} />
              </div>
              <div>
                <div className="text-[11px] font-bold tracking-wide" style={{ color: '#C4A058' }}>
                  حکومەتی هەرێمی کوردستان • وەزارەتی کارەبا
                </div>
                <div className="text-lg font-black text-white leading-snug mt-0.5">
                  {orgTitle}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen?.().catch(() => {})
                  : document.documentElement.requestFullscreen?.().catch(() => {})
              }
              className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer transition hover:bg-white/10"
              style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#D4CFC5' }}
              title="شاشەی تەواو"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>

          <div style={{ height: 1, background: 'rgba(196, 160, 88, 0.22)' }} />

          {/* Oversized Swiss Typographic Live Clock */}
          <div className="py-2">
            <div className="flex items-baseline gap-2" dir="ltr">
              <span
                className="text-5xl sm:text-6xl font-light tracking-tight text-white"
                style={{ fontVariantNumeric: 'tabular-nums', fontFamily: 'Inter, system-ui, sans-serif' }}
              >
                {hhmm}
              </span>
              <span
                className="text-lg font-medium"
                style={{ color: '#C4A058', fontVariantNumeric: 'tabular-nums', fontFamily: 'Inter, system-ui, sans-serif' }}
              >
                :{secs}
              </span>
            </div>
            <div className="text-xs font-semibold mt-2" style={{ color: '#9CA3AF' }}>
              {kuDateLabel}
            </div>
          </div>

          {/* Hall Telemetry Summary */}
          <div
            className="grid grid-cols-2 gap-3 pt-4"
            style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}
          >
            <div className="p-3.5 rounded-xl" style={{ background: '#151820', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>
                کۆی چاوەڕوانان
              </div>
              <div
                dir="ltr"
                className="text-2xl font-black mt-1 text-right"
                style={{ color: '#F5F2EB', fontVariantNumeric: 'tabular-nums' }}
              >
                {totalWaitingAll}
              </div>
            </div>
            <div className="p-3.5 rounded-xl" style={{ background: '#151820', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>
                ژوورە چالاکەکان
              </div>
              <div
                dir="ltr"
                className="text-2xl font-black mt-1 text-right"
                style={{ color: '#C4A058', fontVariantNumeric: 'tabular-nums' }}
              >
                {activeServices.length}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Refined Action Rail */}
        <div className="relative z-10 space-y-2.5 pt-8">
          <button
            type="button"
            onClick={() => onNavigateMode('check')}
            className="w-full px-4 py-3.5 rounded-xl text-xs font-black flex items-center justify-between cursor-pointer transition-all hover:brightness-105 active:scale-[0.99]"
            style={{
              background: '#C4A058',
              color: '#0E1014',
            }}
          >
            <span className="flex items-center gap-2.5">
              <SearchCheck className="w-4 h-4" />
              پشکنینی بلیت بە کلیک (زانینی سڕە)
            </span>
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await connectUsbTicketPrinter();
                showBriefToast(
                  {
                    ticket: null,
                    statusText: res.ok
                      ? 'پرینتەری USB گرێدرا — ئێستا چاپ بێ پەنجەرە و ڕاستەوخۆیە'
                      : res.error || 'گرێدانی پرینتەر سەرکەوتوو نەبوو',
                    isError: !res.ok,
                  },
                  3400
                );
              }}
              className="px-3 py-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition hover:bg-white/10"
              style={{
                background: printer.connected ? 'rgba(16,185,129,0.14)' : '#151820',
                border: `1px solid ${printer.connected ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.1)'}`,
                color: printer.connected ? '#6EE7B7' : '#D4CFC5',
              }}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{printer.connected ? 'تێرماڵ ئامادەیە' : 'گرێدانی پرینتەر'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.open('/?queue=display', '_blank', 'noopener')}
              className="px-3 py-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition hover:bg-white/10"
              style={{
                background: '#151820',
                border: '1px solid rgba(255,255,255,0.1)',
                color: '#D4CFC5',
              }}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>شاشەی تەلەفزیۆن</span>
            </button>
          </div>

          <div
            className="pt-4 mt-2 flex items-center justify-between text-[11px]"
            style={{ borderTop: '1px solid rgba(255,255,255,0.08)', color: '#8A8F99' }}
          >
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => toggleAutoPrint(e.target.checked)}
                className="accent-amber-500"
              />
              چاپی خۆکاری خێرا
            </label>
            <button
              type="button"
              onClick={() => onNavigateMode('admin')}
              className="bg-transparent border-0 cursor-pointer font-bold hover:text-white transition"
              style={{ color: '#C4A058' }}
            >
              ئادمین پۆرتاڵ ←
            </button>
          </div>
        </div>
      </aside>

      {/* LEFT ARCHITECTURAL ALABASTER WORKSPACE */}
      <main className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-12 xl:p-16">
        {/* Clean Editorial Heading */}
        <div className="max-w-4xl">
          <div className="flex items-center gap-3 text-xs font-extrabold tracking-wide mb-3" style={{ color: '#8C6D2F' }}>
            <span className="w-7 h-[2px]" style={{ background: '#C4A058' }} />
            <span>خزمەتگوزاری خۆکاری هاووڵاتیان</span>
          </div>
          <h1 className="text-3xl sm:text-4xl xl:text-5xl font-black tracking-tight" style={{ color: '#0E1014' }}>
            ژووری مەبەستت هەڵبژێرە
          </h1>
          <p className="text-sm sm:text-base font-medium mt-2.5" style={{ color: '#5A5E66' }}>
            تەنها یەک جار لەسەر ژمارەی ژوورەکەت کلیک بکە تا بلیتی سڕەکەت بە شێوەی خۆکار دەربچێت.
          </p>
        </div>

        {/* Bespoke Architectural Room Slabs (Hero = Giant Room Number, Tiny Prefix Letter) */}
        <div className="my-8 grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5 max-w-5xl">
          {activeServices.map((svc) => {
            const st = serviceStats.get(svc.id) || {
              waiting: 0,
              serving: null,
              nextNo: svc.startNumber || 1,
            };
            const busy = issuingId === svc.id;
            const flashed = flashServiceId === svc.id;
            const roomNum = padRoom(svc.roomNo);

            return (
              <button
                key={svc.id}
                type="button"
                disabled={Boolean(issuingId)}
                onClick={() => handleTakeTicket(svc)}
                className="group text-right rounded-2xl p-5 sm:p-6 transition-all duration-150 cursor-pointer relative overflow-hidden active:scale-[0.985] flex items-stretch gap-5"
                style={{
                  background: flashed ? '#FCF9F0' : '#FFFFFF',
                  border: flashed ? '1.5px solid #C4A058' : '1px solid #E4DFD4',
                  boxShadow: flashed
                    ? '0 0 0 3px rgba(196, 160, 88, 0.22), 0 14px 30px -18px rgba(14, 16, 20, 0.2)'
                    : '0 2px 6px rgba(14, 16, 20, 0.04), 0 14px 30px -18px rgba(14, 16, 20, 0.14)',
                }}
              >
                {/* Subtle left/right vertical architectural hairline marker on hover */}
                <span
                  aria-hidden="true"
                  className="absolute top-0 right-0 bottom-0 w-1 transition-all duration-200 group-hover:w-1.5"
                  style={{ background: '#C4A058' }}
                />

                {/* HERO ARCHITECTURAL ROOM NUMBER BLOCK (replaces big letter!) */}
                <div
                  className="w-24 sm:w-28 shrink-0 rounded-xl flex flex-col items-center justify-center relative py-3 transition-colors duration-200 group-hover:bg-[#191D24]"
                  style={{
                    background: '#0E1014',
                    color: '#FFFFFF',
                  }}
                >
                  <span
                    className="text-[10px] font-bold tracking-wider uppercase"
                    style={{ color: '#C4A058' }}
                  >
                    ژووری
                  </span>
                  <span
                    dir="ltr"
                    className="text-4xl sm:text-5xl font-black leading-none mt-1"
                    style={{
                      fontVariantNumeric: 'tabular-nums',
                      fontFamily: 'Inter, system-ui, sans-serif',
                    }}
                  >
                    {roomNum}
                  </span>
                  {/* Discreet Small Letter Prefix */}
                  <span
                    dir="ltr"
                    className="mt-2 px-2 py-0.5 rounded text-[10px] font-bold tracking-widest"
                    style={{
                      background: 'rgba(196, 160, 88, 0.16)',
                      color: '#DFC07D',
                      fontFamily: 'Inter, monospace',
                    }}
                  >
                    {svc.prefix}
                  </span>
                </div>

                {/* Department Editorial Details */}
                <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-[11px] font-bold"
                        style={{ color: '#8C6D2F', fontFamily: 'Inter, monospace' }}
                      >
                        {svc.prefix} - {st.nextNo}
                      </span>
                      {st.serving && (
                        <span
                          className="text-[11px] font-bold px-2 py-0.5 rounded-md"
                          style={{ background: '#ECFDF5', color: '#047857' }}
                        >
                          ئێستا: <span dir="ltr">{st.serving}</span>
                        </span>
                      )}
                    </div>

                    <h2
                      className="text-xl sm:text-2xl font-black mt-1.5 leading-snug truncate"
                      style={{ color: '#0E1014' }}
                    >
                      {svc.name}
                    </h2>

                    {svc.subtitle && (
                      <div className="text-xs sm:text-sm font-semibold mt-0.5 truncate" style={{ color: '#646872' }}>
                        {svc.subtitle}
                      </div>
                    )}
                  </div>

                  {/* Clean Bottom Metadata Line */}
                  <div
                    className="mt-4 pt-3 flex items-center justify-between gap-2"
                    style={{ borderTop: '1px solid #EFECE5' }}
                  >
                    <div className="text-xs font-bold" style={{ color: '#5A5E66' }}>
                      لە چاوەڕوانیدا:{' '}
                      <strong dir="ltr" style={{ color: '#0E1014' }}>
                        {st.waiting}
                      </strong>
                    </div>

                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-black transition-all duration-200 group-hover:-translate-x-1"
                      style={{ color: '#0E1014' }}
                    >
                      <span>{busy ? 'دەردەچێت...' : 'ڕاکێشانی بلیت'}</span>
                      <ArrowLeft className="w-3.5 h-3.5" style={{ color: '#A37B2C' }} />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Minimalist Architectural Footer Strip */}
        <div
          className="pt-5 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold max-w-5xl"
          style={{ borderTop: '1px solid #E4DFD4', color: '#787C85' }}
        >
          <span>تکایە دوای وەرگرتنی بلیت چاودێری شاشەی هۆڵ یان کۆدی QR بکە</span>
          <span dir="ltr" style={{ fontFamily: 'Inter, sans-serif' }}>
            RUNAKI QUEUE • ENERGY SALES 2
          </span>
        </div>
      </main>

      {/* ULTRA-FAST NON-BLOCKING FLOATING CONFIRMATION PILL (ZERO SCREEN BLOCKING!) */}
      {lastToast && (
        <div
          className="fixed bottom-5 left-5 z-50 max-w-md rounded-2xl px-4 py-3 flex items-center gap-3.5 transition-all"
          style={{
            background: '#0E1014',
            color: '#F5F2EB',
            border: `1px solid ${lastToast.isError ? 'rgba(248, 113, 113, 0.45)' : 'rgba(196, 160, 88, 0.5)'}`,
            boxShadow: '0 18px 45px rgba(0, 0, 0, 0.35)',
          }}
        >
          <span
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: lastToast.isError ? 'rgba(239,68,68,0.18)' : 'rgba(196, 160, 88, 0.18)',
              color: lastToast.isError ? '#FCA5A5' : '#DFC07D',
            }}
          >
            <Check className="w-4 h-4" />
          </span>

          <div className="min-w-0 flex-1">
            {lastToast.ticket ? (
              <>
                <div className="flex items-center gap-2 text-xs font-black text-white">
                  <span>ژووری {padRoom(lastToast.ticket.roomNo)}</span>
                  <span style={{ color: '#C4A058' }}>•</span>
                  <span dir="ltr" style={{ fontFamily: 'Inter, monospace', color: '#DFC07D' }}>
                    {lastToast.ticket.ticketCode}
                  </span>
                </div>
                <div className="text-[11px] font-semibold mt-0.5 truncate" style={{ color: '#B4B8C2' }}>
                  {lastToast.statusText}
                </div>
              </>
            ) : (
              <div className="text-xs font-bold text-white">{lastToast.statusText}</div>
            )}
          </div>

          {lastToast.ticket && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const t = lastToast.ticket;
                  if (printer.connected) {
                    void printEscPosQueueTicket(t);
                  } else {
                    void printBrowserQueueTicket(t, true);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer hover:bg-white/15 transition"
                style={{ background: 'rgba(255,255,255,0.08)', color: '#F5F2EB' }}
                title="چاپکردنەوە"
              >
                <Printer className="w-3.5 h-3.5" style={{ color: '#C4A058' }} />
              </button>
              <button
                type="button"
                onClick={() => onNavigateMode('check', lastToast.ticket.ticketCode)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer hover:brightness-105 transition"
                style={{ background: '#C4A058', color: '#0E1014' }}
                title="بینینی سڕە"
              >
                <SearchCheck className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setLastToast(null)}
            className="w-6 h-6 rounded-md flex items-center justify-center cursor-pointer hover:bg-white/10 transition shrink-0"
            style={{ color: '#8A8F99' }}
            aria-label="داخستن"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
