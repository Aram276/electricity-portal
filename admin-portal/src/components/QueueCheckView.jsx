import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Printer,
  Search,
  Ticket,
  XCircle,
} from 'lucide-react';
import RoonakiLogo from './RoonakiLogo';
import QueueTicketPaper, { printBrowserQueueTicket } from './QueueTicketPaper';
import {
  computeTicketLiveStatus,
  getLocalQueueState,
  getTodayDateKey,
  normalizeTicketQuery,
  playQueueChime,
  subscribeQueueState,
} from '../utils/queueEngine';

function padRoom(roomNo) {
  const clean = String(roomNo || '').trim();
  if (!clean) return '—';
  return clean.length === 1 ? `0${clean}` : clean;
}

export default function QueueCheckView({ initialTicket = '', onNavigateMode }) {
  const [queueState, setQueueState] = useState(() => getLocalQueueState());
  const [searchText, setSearchText] = useState(initialTicket);
  const [selectedId, setSelectedId] = useState(null);
  const [serviceFilter, setServiceFilter] = useState('all');
  const [soundAlert, setSoundAlert] = useState(true);
  const prevStatusRef = useRef('');

  useEffect(() => {
    return subscribeQueueState((st, ev) => {
      setQueueState(st);
      if (
        soundAlert &&
        ev &&
        (ev.type === 'ticket_called' || ev.type === 'ticket_recalled') &&
        selectedId &&
        ev.ticketId === selectedId
      ) {
        playQueueChime();
      }
    });
  }, [soundAlert, selectedId]);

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

  useEffect(() => {
    if (!todayTickets.length || !initialTicket || selectedId) return;
    const norm = normalizeTicketQuery(initialTicket);
    const match = todayTickets.find(
      (t) => normalizeTicketQuery(t.ticketCode) === norm || String(t.seqNo) === norm
    );
    if (match) setSelectedId(match.id);
  }, [initialTicket, todayTickets, selectedId]);

  const filteredTickets = useMemo(() => {
    const norm = normalizeTicketQuery(searchText);
    const lowerRaw = searchText.trim().toLowerCase();
    return todayTickets
      .filter((t) => {
        if (serviceFilter !== 'all' && t.serviceId !== serviceFilter) return false;
        if (!norm) return true;
        return (
          normalizeTicketQuery(t.ticketCode).includes(norm) ||
          String(t.seqNo).includes(norm) ||
          (t.serviceName || '').toLowerCase().includes(lowerRaw) ||
          (t.roomNo || '').includes(norm)
        );
      })
      .sort((a, b) => {
        const rank = (s) => (s === 'called' ? 0 : s === 'waiting' ? 1 : 2);
        const rd = rank(a.status) - rank(b.status);
        if (rd !== 0) return rd;
        return (a.seqNo || 0) - (b.seqNo || 0);
      });
  }, [todayTickets, serviceFilter, searchText]);

  const selectedTicket = useMemo(() => {
    if (selectedId) {
      const exact = todayTickets.find((t) => t.id === selectedId);
      if (exact) return exact;
    }
    if (searchText.trim()) {
      const norm = normalizeTicketQuery(searchText);
      const match = todayTickets.find(
        (t) => normalizeTicketQuery(t.ticketCode) === norm || String(t.seqNo) === norm
      );
      if (match) return match;
    }
    return filteredTickets[0] || null;
  }, [selectedId, todayTickets, searchText, filteredTickets]);

  useEffect(() => {
    if (!selectedTicket) return;
    const key = `${selectedTicket.id}:${selectedTicket.status}:${selectedTicket.recallCount || 0}`;
    if (
      prevStatusRef.current &&
      prevStatusRef.current !== key &&
      selectedTicket.status === 'called' &&
      soundAlert
    ) {
      playQueueChime();
    }
    prevStatusRef.current = key;
  }, [selectedTicket, soundAlert]);

  const liveInfo = useMemo(() => {
    if (!selectedTicket) return null;
    return computeTicketLiveStatus(selectedTicket, todayTickets);
  }, [selectedTicket, todayTickets]);

  const progressPct = useMemo(() => {
    if (!selectedTicket || !liveInfo) return 0;
    if (selectedTicket.status === 'called' || selectedTicket.status === 'completed') return 100;
    const init = Math.max(selectedTicket.waitingAheadAtPrint || 1, liveInfo.aheadCount + 1);
    return Math.max(12, Math.min(96, Math.round(((init - liveInfo.aheadCount) / init) * 100)));
  }, [selectedTicket, liveInfo]);

  return (
    <div
      dir="rtl"
      className="min-h-screen flex flex-col font-kurdish"
      style={{ background: '#F5F2EB', color: '#0E1014' }}
    >
      {/* Clean Matte Obsidian Top Strip */}
      <header
        className="px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3"
        style={{ background: '#0E1014', color: '#F5F2EB', borderBottom: '2px solid #C4A058' }}
      >
        <div className="flex items-center gap-3.5">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: '#171A21', border: '1px solid rgba(196,160,88,0.4)' }}
          >
            <RoonakiLogo className="h-7 w-auto" showText={false} />
          </div>
          <div>
            <div className="text-[11px] font-bold" style={{ color: '#C4A058' }}>
              پشکنینی ڕاستەوخۆی بلیت بە کلیک
            </div>
            <div className="text-base sm:text-lg font-black text-white">{orgTitle}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !soundAlert;
              setSoundAlert(next);
              if (next) playQueueChime();
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            style={{
              background: soundAlert ? 'rgba(196,160,88,0.18)' : '#171A21',
              border: `1px solid ${soundAlert ? 'rgba(196,160,88,0.55)' : 'rgba(255,255,255,0.12)'}`,
              color: soundAlert ? '#E7CFA0' : '#9CA3AF',
            }}
          >
            {soundAlert ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            <span>{soundAlert ? 'زەنگی ئاگادارکردنەوە چالاکە' : 'زەنگ بێدەنگە'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateMode('kiosk')}
            className="px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
            style={{ background: '#C4A058', color: '#0E1014' }}
          >
            <Ticket className="w-4 h-4" />
            <span>ڕاکێشانی بلیتی نوێ</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        {/* Search + Room Filter + 1-Click Ticket Tokens */}
        <section
          className="p-5 sm:p-6 rounded-2xl space-y-4"
          style={{
            background: '#FFFFFF',
            border: '1px solid #E4DFD4',
            boxShadow: '0 4px 20px -10px rgba(14,16,20,0.08)',
          }}
        >
          <div className="flex flex-wrap gap-3 items-center">
            <div className="relative flex-1 min-w-[230px]">
              <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2" style={{ color: '#8C6D2F' }} />
              <input
                className="w-full py-3 pr-11 pl-4 rounded-xl text-sm font-bold outline-none transition"
                style={{
                  background: '#F5F2EB',
                  border: '1px solid #DDD7C9',
                  color: '#0E1014',
                }}
                placeholder="ژمارەی بلیتەکەت بنووسە (بۆ نموونە: 509 یان A-509)..."
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setSelectedId(null);
                }}
              />
            </div>

            {/* Room Number Filter Tabs */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setServiceFilter('all')}
                className="px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition"
                style={{
                  background: serviceFilter === 'all' ? '#0E1014' : '#F5F2EB',
                  color: serviceFilter === 'all' ? '#FFFFFF' : '#4B5563',
                  border: '1px solid #DDD7C9',
                }}
              >
                هەموو ژوورەکان ({todayTickets.length})
              </button>
              {activeServices.map((s) => {
                const active = serviceFilter === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setServiceFilter(s.id)}
                    className="px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition flex items-center gap-1.5"
                    style={{
                      background: active ? '#0E1014' : '#F5F2EB',
                      color: active ? '#FFFFFF' : '#262930',
                      border: active ? '1px solid #C4A058' : '1px solid #DDD7C9',
                    }}
                  >
                    <span>ژووری {padRoom(s.roomNo)}</span>
                    <span
                      dir="ltr"
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                      style={{
                        background: active ? 'rgba(196,160,88,0.22)' : 'rgba(14,16,20,0.08)',
                        color: active ? '#E7CFA0' : '#646872',
                      }}
                    >
                      {s.prefix}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredTickets.length > 0 && (
            <div className="pt-3" style={{ borderTop: '1px solid #EFECE5' }}>
              <div className="text-xs font-bold mb-2.5" style={{ color: '#646872' }}>
                کلیک لە بلیتەکەت بکە بۆ زانینی ئەوەی سڕەت هاتووە یان نا:
              </div>
              <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pb-1">
                {filteredTickets.map((t) => {
                  const isSel = selectedTicket?.id === t.id;
                  const isCalled = t.status === 'called';
                  const isWaiting = t.status === 'waiting';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className="px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition"
                      style={{
                        background: isSel
                          ? '#0E1014'
                          : isCalled
                          ? '#ECFDF5'
                          : '#F5F2EB',
                        color: isSel ? '#FFFFFF' : isCalled ? '#065F46' : '#0E1014',
                        border: isSel
                          ? '1.5px solid #C4A058'
                          : isCalled
                          ? '1px solid #6EE7B7'
                          : '1px solid #DDD7C9',
                      }}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          background: isCalled
                            ? '#10B981'
                            : isWaiting
                            ? '#C4A058'
                            : t.status === 'missed'
                            ? '#DC2626'
                            : '#9CA3AF',
                        }}
                      />
                      <span dir="ltr">{t.ticketCode}</span>
                      <span className="text-[10px] opacity-75">
                        (ژووری {padRoom(t.roomNo)})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Selected Ticket Architectural Result */}
        {selectedTicket && liveInfo ? (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div
              className="lg:col-span-7 p-6 sm:p-8 rounded-2xl space-y-6"
              style={{
                background: selectedTicket.status === 'called' ? '#0E1014' : '#FFFFFF',
                color: selectedTicket.status === 'called' ? '#FFFFFF' : '#0E1014',
                border:
                  selectedTicket.status === 'called'
                    ? '2px solid #10B981'
                    : '1px solid #E4DFD4',
                boxShadow: '0 10px 34px -14px rgba(14,16,20,0.16)',
              }}
            >
              {/* Header Strip with Giant Room Number */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className="w-16 h-16 rounded-xl flex flex-col items-center justify-center shrink-0"
                    style={{
                      background: selectedTicket.status === 'called' ? '#10B981' : '#0E1014',
                      color: '#FFFFFF',
                    }}
                  >
                    <span className="text-[9px] font-bold opacity-85">ژووری</span>
                    <span dir="ltr" className="text-2xl font-black leading-none mt-0.5">
                      {padRoom(selectedTicket.roomNo)}
                    </span>
                  </div>

                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-black">
                      {selectedTicket.status === 'called' && (
                        <span className="px-3 py-1 rounded-md bg-emerald-500 text-white">
                          سڕەکەت هات! ئێستا کاتی تۆیە
                        </span>
                      )}
                      {selectedTicket.status === 'waiting' && (
                        <span
                          className="px-3 py-1 rounded-md flex items-center gap-1.5"
                          style={{ background: '#FEF3C7', color: '#92400E' }}
                        >
                          <Clock className="w-3.5 h-3.5" /> لە چاوەڕوانیدایت
                        </span>
                      )}
                      {selectedTicket.status === 'completed' && (
                        <span
                          className="px-3 py-1 rounded-md flex items-center gap-1.5"
                          style={{ background: '#F1F5F9', color: '#475569' }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> خزمەتگوزاری تەواوبوو
                        </span>
                      )}
                      {selectedTicket.status === 'missed' && (
                        <span
                          className="px-3 py-1 rounded-md flex items-center gap-1.5"
                          style={{ background: '#FEE2E2', color: '#991B1B' }}
                        >
                          <XCircle className="w-3.5 h-3.5" /> ئامادە نەبوویت
                        </span>
                      )}
                    </div>
                    <div
                      className="text-sm font-bold mt-1.5"
                      style={{ color: selectedTicket.status === 'called' ? '#D1D5DB' : '#5A5E66' }}
                    >
                      {selectedTicket.serviceName} {selectedTicket.serviceSubtitle ? `• ${selectedTicket.serviceSubtitle}` : ''}
                    </div>
                  </div>
                </div>

                <div dir="ltr" className="text-right">
                  <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#C4A058' }}>
                    TICKET
                  </div>
                  <div className="text-3xl sm:text-4xl font-black" style={{ fontFamily: 'Inter, sans-serif' }}>
                    {selectedTicket.ticketCode}
                  </div>
                </div>
              </div>

              {/* Clear Human Message */}
              <div
                className="p-4 rounded-xl text-base sm:text-lg font-black"
                style={{
                  background: selectedTicket.status === 'called' ? 'rgba(16,185,129,0.16)' : '#F5F2EB',
                  border:
                    selectedTicket.status === 'called'
                      ? '1px solid rgba(16,185,129,0.4)'
                      : '1px solid #E4DFD4',
                }}
              >
                {selectedTicket.status === 'called'
                  ? `تکایە ڕاستەوخۆ بڕۆ بۆ ژووری ${padRoom(selectedTicket.roomNo)} — ${selectedTicket.serviceName}`
                  : selectedTicket.status === 'waiting'
                  ? liveInfo.aheadCount === 0
                    ? `تۆ کەسی داهاتوویت بۆ ژووری ${padRoom(selectedTicket.roomNo)}! تکایە لە نزیک ژوورەکە ئامادە بە`
                    : `${liveInfo.aheadCount} کەس لە پێشتەوەن لە ژووری ${padRoom(selectedTicket.roomNo)}`
                  : selectedTicket.status === 'completed'
                  ? `بلیتی ${selectedTicket.ticketCode} بە سەرکەوتوویی تەواو کرا`
                  : 'تکایە پەیوەندی بە فەرمانبەر بکە یان بلیتێکی نوێ ڕابکێشە'}
              </div>

              {/* 3 Architectural Metrics */}
              <div className="grid grid-cols-3 gap-3">
                {[
                  {
                    lbl: 'ئێستا لە ژوورەوەیە',
                    val: liveInfo.currentlyServing?.ticketCode || '—',
                    ltr: true,
                    accent: '#059669',
                  },
                  {
                    lbl: 'لە پێشتەوەن',
                    val: String(liveInfo.aheadCount),
                    ltr: true,
                    accent: '#B45309',
                  },
                  {
                    lbl: 'کاتی خەمڵێنراو',
                    val: selectedTicket.status === 'waiting' ? `~${liveInfo.estimatedMinutes} خولەک` : '٠ خولەک',
                    ltr: false,
                    accent: selectedTicket.status === 'called' ? '#E7CFA0' : '#0E1014',
                  },
                ].map((m) => (
                  <div
                    key={m.lbl}
                    className="p-3.5 rounded-xl text-center"
                    style={{
                      background: selectedTicket.status === 'called' ? '#171A21' : '#F8F6F1',
                      border:
                        selectedTicket.status === 'called'
                          ? '1px solid rgba(255,255,255,0.08)'
                          : '1px solid #E8E3D8',
                    }}
                  >
                    <div
                      className="text-[11px] font-bold"
                      style={{ color: selectedTicket.status === 'called' ? '#9CA3AF' : '#646872' }}
                    >
                      {m.lbl}
                    </div>
                    <div
                      dir={m.ltr ? 'ltr' : 'rtl'}
                      className="text-lg sm:text-2xl font-black mt-1"
                      style={{ color: m.accent }}
                    >
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Minimal Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold opacity-75">
                  <span>پێشکەوتنی سڕە</span>
                  <span dir="ltr">{progressPct}%</span>
                </div>
                <div
                  className="h-2.5 rounded-full overflow-hidden"
                  style={{ background: selectedTicket.status === 'called' ? '#1E2430' : '#E8E3D8' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${progressPct}%`,
                      background: selectedTicket.status === 'called' ? '#10B981' : '#C4A058',
                    }}
                  />
                </div>
              </div>
            </div>

            <div
              className="lg:col-span-5 p-6 rounded-2xl flex flex-col items-center gap-4"
              style={{ background: '#FFFFFF', border: '1px solid #E4DFD4' }}
            >
              <QueueTicketPaper ticket={selectedTicket} showQr compact />
              <button
                type="button"
                onClick={() => printBrowserQueueTicket(selectedTicket, true)}
                className="w-full py-3 px-4 rounded-xl font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition hover:opacity-90"
                style={{ background: '#0E1014', color: '#FFFFFF' }}
              >
                <Printer className="w-4 h-4" style={{ color: '#C4A058' }} /> چاپکردنی کۆپی بلیت
              </button>
            </div>
          </div>
        ) : (
          <div
            className="p-12 rounded-2xl text-center space-y-3"
            style={{ background: '#FFFFFF', border: '1px solid #E4DFD4' }}
          >
            <AlertCircle className="w-10 h-10 mx-auto" style={{ color: '#C4A058' }} />
            <div className="text-lg font-black">هیچ بلیتێکی چالاک بۆ ئەمڕۆ نەدۆزرایەوە</div>
            <div className="text-xs font-semibold" style={{ color: '#646872' }}>
              سەرەتا لە شاشەی ڕاکێشانی بلیت بلیتێک دەربکە تا لێرە چاودێری بکەیت
            </div>
            <button
              type="button"
              onClick={() => onNavigateMode('kiosk')}
              className="px-5 py-2.5 rounded-xl font-black text-xs inline-flex items-center gap-2 cursor-pointer"
              style={{ background: '#0E1014', color: '#FFFFFF' }}
            >
              <Ticket className="w-4 h-4" style={{ color: '#C4A058' }} /> کردنەوەی شاشەی ڕاکێشانی بلیت
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
