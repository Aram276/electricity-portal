import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Maximize2, Megaphone, Volume2, VolumeX } from 'lucide-react';
import RoonakiLogo from './RoonakiLogo';
import {
  getLocalQueueState,
  getTodayDateKey,
  playQueueChime,
  subscribeQueueState,
} from '../utils/queueEngine';
import {
  enqueueTicketAnnouncement,
  getVoicePrefs,
  getVoiceQueueState,
  registerDisplayAudioHost,
  setVoicePrefs,
  subscribeVoicePrefs,
  subscribeVoiceQueueState,
  testBilingualAnnouncement,
} from '../utils/queueVoice';

function padRoom(roomNo) {
  const clean = String(roomNo || '').trim();
  if (!clean) return '—';
  return clean.length === 1 ? `0${clean}` : clean;
}

export default function QueueDisplayView() {
  const [queueState, setQueueState] = useState(() => getLocalQueueState());
  const [clock, setClock] = useState(() => new Date());
  const [soundOn, setSoundOn] = useState(true);
  const [voiceOn, setVoiceOn] = useState(true);
  const [voicePrefs, setVoicePrefsState] = useState(() => getVoicePrefs());
  const [voiceQueue, setVoiceQueue] = useState(() => getVoiceQueueState());
  const [flashKey, setFlashKey] = useState(0);
  const [qrUrl, setQrUrl] = useState('');
  const seenCallsRef = useRef(null);

  useEffect(() => registerDisplayAudioHost(), []);
  useEffect(() => subscribeVoicePrefs(setVoicePrefsState), []);
  useEffect(() => subscribeVoiceQueueState(setVoiceQueue), []);

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    QRCode.toDataURL(`${origin}/?queue=check`, {
      width: 136,
      margin: 1,
      color: { dark: '#0E1014', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, []);

  useEffect(() => subscribeQueueState((st) => setQueueState(st)), []);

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

  const recentCalled = useMemo(
    () =>
      todayTickets
        .filter((t) => t.calledAtMs && (t.status === 'called' || t.status === 'completed'))
        .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0))
        .slice(0, 7),
    [todayTickets]
  );

  const spotlightTicket = useMemo(() => {
    const active = todayTickets
      .filter((t) => t.status === 'called')
      .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0));
    return active[0] || recentCalled[0] || null;
  }, [todayTickets, recentCalled]);

  // Diff ALL called tickets across ALL rooms so simultaneous rapid calls are queued in strict FIFO order without ever overlapping or dropping a room!
  useEffect(() => {
    const calledNow = todayTickets
      .filter((t) => t.status === 'called' && t.calledAtMs)
      .sort((a, b) => (a.calledAtMs || 0) - (b.calledAtMs || 0));

    if (seenCallsRef.current === null) {
      // Seed initial map on first mount so old morning calls don't replay on refresh
      const initMap = new Map();
      for (const t of calledNow) {
        initMap.set(t.id, `${t.calledAtMs}:${t.recallCount || 0}`);
      }
      seenCallsRef.current = initMap;
      return;
    }

    const seen = seenCallsRef.current;
    const newlyCalled = [];
    for (const t of calledNow) {
      const stamp = `${t.calledAtMs}:${t.recallCount || 0}`;
      if (seen.get(t.id) !== stamp) {
        seen.set(t.id, stamp);
        newlyCalled.push(t);
      }
    }

    if (newlyCalled.length > 0) {
      setFlashKey((k) => k + 1);
      for (const t of newlyCalled) {
        enqueueTicketAnnouncement(t, {
          chime: soundOn,
          forceMode: voiceOn ? (voicePrefs.mode === 'off' ? 'both' : voicePrefs.mode) : 'off',
        });
      }
    }
  }, [todayTickets, soundOn, voiceOn, voicePrefs.mode]);

  const timeStr = clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateStr = `${String(clock.getDate()).padStart(2, '0')}-${String(clock.getMonth() + 1).padStart(2, '0')}-${clock.getFullYear()}`;
  const totalWaiting = todayTickets.filter((t) => t.status === 'waiting').length;

  return (
    <div
      dir="rtl"
      className="min-h-screen flex flex-col justify-between p-5 sm:p-7 gap-5 font-kurdish overflow-hidden"
      style={{ background: '#0B0D11', color: '#F5F2EB' }}
    >
      {/* Top Architectural Header Bar */}
      <header
        className="px-6 py-4 rounded-2xl flex flex-wrap items-center justify-between gap-4"
        style={{ background: '#12151C', border: '1px solid rgba(196, 160, 88, 0.25)' }}
      >
        <div className="flex items-center gap-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: '#0B0D11', border: '1px solid rgba(196, 160, 88, 0.4)' }}
          >
            <RoonakiLogo className="h-8 w-auto" showText={false} />
          </div>
          <div>
            <div className="text-[11px] font-bold" style={{ color: '#C4A058' }}>
              شاشەی پیشاندانی ڕاستەوخۆی هۆڵ • کۆی چاوەڕوانان: <span dir="ltr">{totalWaiting}</span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-white">{orgTitle}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            dir="ltr"
            className="px-4 py-2 rounded-xl text-lg font-bold flex items-center gap-3"
            style={{
              background: '#0B0D11',
              border: '1px solid rgba(255,255,255,0.1)',
              fontVariantNumeric: 'tabular-nums',
              fontFamily: 'Inter, sans-serif',
            }}
          >
            <span className="text-white">{timeStr}</span>
            <span style={{ color: '#C4A058' }}>•</span>
            <span className="text-sm text-slate-400">{dateStr}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              if (next) playQueueChime();
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            style={{
              background: soundOn ? 'rgba(196,160,88,0.18)' : '#171B24',
              border: `1px solid ${soundOn ? 'rgba(196,160,88,0.55)' : 'rgba(255,255,255,0.1)'}`,
              color: soundOn ? '#E7CFA0' : '#9CA3AF',
            }}
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundOn ? 'زەنگ چالاکە' : 'بێدەنگ'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const order = ['both', 'ku', 'ar'];
              const idx = order.indexOf(voicePrefs.mode);
              const nextMode = order[(idx + 1) % order.length];
              setVoicePrefs({ mode: nextMode });
              setVoiceOn(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            style={{
              background: voiceOn ? 'rgba(196,160,88,0.18)' : '#171B24',
              border: `1px solid ${voiceOn ? 'rgba(196,160,88,0.55)' : 'rgba(255,255,255,0.1)'}`,
              color: voiceOn ? '#E7CFA0' : '#9CA3AF',
            }}
            title="گۆڕینی زمانی بانگهێشت (کوردی + عەرەبی / تەنها کوردی / تەنها عەرەبی)"
          >
            <Megaphone className="w-4 h-4" />
            <span>
              {!voiceOn
                ? 'بێ دەنگ'
                : voicePrefs.mode === 'ku'
                ? 'تەنها کوردی'
                : voicePrefs.mode === 'ar'
                ? 'تەنها عەرەبی'
                : 'کوردی پاشان عەرەبی'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => testBilingualAnnouncement(spotlightTicket || null)}
            className="px-3 py-2 rounded-xl text-xs font-bold cursor-pointer hover:bg-white/10"
            style={{ background: '#171B24', border: '1px solid rgba(255,255,255,0.12)', color: '#F5F2EB' }}
            title="تاقیکردنەوەی دەنگی بانگهێشتی کوردی و عەرەبی"
          >
            تاقیکردنەوە 🔊
          </button>

          <button
            type="button"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen?.().catch(() => {})
                : document.documentElement.requestFullscreen?.().catch(() => {})
            }
            className="p-2.5 rounded-xl cursor-pointer hover:bg-white/10"
            style={{ background: '#171B24', border: '1px solid rgba(255,255,255,0.1)', color: '#F5F2EB' }}
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Board */}
      <div className="flex-1 grid lg:grid-cols-12 gap-5 items-stretch">
        {/* Main Column */}
        <div className="lg:col-span-8 flex flex-col gap-5">
          {/* Warm Alabaster Spotlight Slab (Museum-grade contrast!) */}
          <div
            key={flashKey}
            className="p-7 sm:p-9 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-6 relative overflow-hidden"
            style={{
              background: '#F5F2EB',
              color: '#0E1014',
              border: '2px solid #C4A058',
            }}
          >
            <div className="text-right space-y-2">
              <div className="inline-flex flex-wrap items-center gap-2 text-xs font-black tracking-wide" style={{ color: '#8C6D2F' }}>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse" />
                <span>ئێستا بانگهێشت کراوە • NOW SERVING</span>
                {voiceQueue.speaking && (
                  <span
                    className="px-2.5 py-0.5 rounded-md text-[11px] font-bold"
                    style={{ background: '#0E1014', color: '#E7CFA0' }}
                  >
                    🔊 {voiceQueue.currentTicketCode} ({voiceQueue.currentLangLabel})
                    {voiceQueue.pendingCount > 0 ? ` • +${voiceQueue.pendingCount} لە ڕیزدا` : ''}
                  </span>
                )}
              </div>

              {spotlightTicket ? (
                <>
                  <div className="text-3xl sm:text-4xl font-black" style={{ color: '#0E1014' }}>
                    ژووری {padRoom(spotlightTicket.roomNo)} — {spotlightTicket.serviceName}
                  </div>
                  {spotlightTicket.serviceSubtitle && (
                    <div className="text-base sm:text-xl font-bold" style={{ color: '#5A5E66' }}>
                      {spotlightTicket.serviceSubtitle}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-2xl sm:text-3xl font-black" style={{ color: '#5A5E66' }}>
                  چاوەڕوانی بانگهێشتکردنی بلیتی دواتر...
                </div>
              )}
            </div>

            {spotlightTicket && (
              <div
                dir="ltr"
                className="px-8 py-5 rounded-2xl text-center shrink-0 min-w-[230px]"
                style={{ background: '#0E1014', color: '#FFFFFF' }}
              >
                <div className="text-[11px] font-bold tracking-widest uppercase" style={{ color: '#C4A058' }}>
                  TICKET NO.
                </div>
                <div
                  className="text-5xl sm:text-6xl font-black mt-1 tracking-tight"
                  style={{ fontFamily: 'Inter, Arial, sans-serif', fontVariantNumeric: 'tabular-nums' }}
                >
                  {spotlightTicket.ticketCode}
                </div>
              </div>
            )}
          </div>

          {/* All Rooms Board — Giant Room Numbers First, Tiny Prefix Letter */}
          <div className="grid sm:grid-cols-2 gap-4 flex-1">
            {activeServices.map((svc) => {
              const svcTickets = todayTickets.filter((t) => t.serviceId === svc.id);
              const active =
                svcTickets
                  .filter((t) => t.status === 'called')
                  .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0))[0] || null;
              const waiting = svcTickets.filter((t) => t.status === 'waiting').length;

              return (
                <div
                  key={svc.id}
                  className="p-5 rounded-2xl flex items-center justify-between gap-4"
                  style={{
                    background: '#12151C',
                    border: active ? '1.5px solid #C4A058' : '1px solid rgba(255,255,255,0.09)',
                  }}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    {/* Giant Room Number Block */}
                    <div
                      className="w-16 h-16 rounded-xl flex flex-col items-center justify-center shrink-0"
                      style={{
                        background: active ? '#C4A058' : '#1A1E27',
                        color: active ? '#0E1014' : '#F5F2EB',
                      }}
                    >
                      <span className="text-[9px] font-extrabold opacity-80">ژوور</span>
                      <span
                        dir="ltr"
                        className="text-2xl font-black leading-none mt-0.5"
                        style={{ fontFamily: 'Inter, sans-serif' }}
                      >
                        {padRoom(svc.roomNo)}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-black text-white truncate">{svc.name}</span>
                        <span
                          dir="ltr"
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0"
                          style={{ background: 'rgba(196,160,88,0.16)', color: '#DFC07D' }}
                        >
                          {svc.prefix}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-400 truncate mt-0.5">
                        {svc.subtitle}
                      </div>
                      <div className="text-xs font-bold mt-2" style={{ color: '#C4A058' }}>
                        لە چاوەڕوانیدا: <span dir="ltr">{waiting}</span>
                      </div>
                    </div>
                  </div>

                  <div
                    dir="ltr"
                    className="px-4 py-3 rounded-xl text-2xl font-black shrink-0 text-center min-w-[116px]"
                    style={{
                      background: '#0B0D11',
                      border: `1px solid ${active ? 'rgba(196,160,88,0.55)' : 'rgba(255,255,255,0.08)'}`,
                      color: active ? '#FFFFFF' : '#4B5563',
                      fontFamily: 'Inter, sans-serif',
                    }}
                  >
                    {active ? active.ticketCode : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Side History + QR */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          <div
            className="flex-1 p-5 rounded-2xl flex flex-col"
            style={{ background: '#12151C', border: '1px solid rgba(255,255,255,0.09)' }}
          >
            <div
              className="text-sm font-black pb-3 mb-3 flex items-center justify-between"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', color: '#C4A058' }}
            >
              <span>دوایین بانگهێشتکراوەکان</span>
              <span dir="ltr" className="text-[11px] font-semibold opacity-75">RECENT</span>
            </div>

            <div className="space-y-2.5 flex-1 overflow-y-auto">
              {recentCalled.length === 0 ? (
                <div className="text-center text-sm text-slate-500 py-10 font-bold">
                  هێشتا هیچ بلیتێک بانگهێشت نەکراوە
                </div>
              ) : (
                recentCalled.map((t, idx) => (
                  <div
                    key={t.id}
                    className="px-4 py-3 rounded-xl flex items-center justify-between gap-3"
                    style={{
                      background: idx === 0 && t.status === 'called' ? 'rgba(196,160,88,0.14)' : '#171B24',
                      border:
                        idx === 0 && t.status === 'called'
                          ? '1px solid rgba(196,160,88,0.5)'
                          : '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-black text-white truncate">
                        ژووری {padRoom(t.roomNo)} • {t.serviceName}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-400 truncate">
                        {t.serviceSubtitle}
                      </div>
                    </div>
                    <div
                      dir="ltr"
                      className="text-lg font-black shrink-0"
                      style={{
                        color: idx === 0 && t.status === 'called' ? '#E7CFA0' : '#D1D5DB',
                        fontFamily: 'Inter, sans-serif',
                      }}
                    >
                      {t.ticketCode}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {qrUrl && (
            <div
              className="p-4 rounded-2xl flex items-center gap-4"
              style={{ background: '#F5F2EB', color: '#0E1014', border: '1px solid #C4A058' }}
            >
              <img src={qrUrl} alt="QR" className="w-20 h-20 rounded-lg bg-white p-1 shrink-0 border border-black/10" />
              <div>
                <div className="text-sm font-black">سڕەکەت لە مۆبایلەوە ببینە</div>
                <div className="text-xs font-semibold mt-1" style={{ color: '#5A5E66' }}>
                  کۆدەکە سکان بکە تا بزانیت سڕەت هاتووە یان چەند کەست لە پێشە.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <footer
        className="px-5 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"
        style={{ background: '#12151C', border: '1px solid rgba(255,255,255,0.07)', color: '#9CA3AF' }}
      >
        <span>تکایە لە کاتی بانگهێشتکردنی ژمارەی بلیتەکەت ڕاستەوخۆ سەردانی ژووری دیاریکراو بکە</span>
        <span style={{ color: '#C4A058' }}>پڕۆژەی ڕووناکی — بەڕێوبەرایەتی فرۆشیاری وزە ٢</span>
      </footer>
    </div>
  );
}
