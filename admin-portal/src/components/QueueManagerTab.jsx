import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BellRing,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Megaphone,
  Mic,
  Monitor,
  Plus,
  Printer,
  RotateCcw,
  SearchCheck,
  Settings2,
  Ticket,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import QueueTicketPaper, { printBrowserQueueTicket } from './QueueTicketPaper';
import QueueVoiceStudioModal from './QueueVoiceStudioModal';
import { listStudioClips, STUDIO_CLIP_DEFS } from '../utils/queueVoiceStudio';
import {
  callNextTicket,
  callSpecificTicket,
  deleteQueueService,
  deleteQueueTicket,
  fmtTicketDateTime,
  getLocalQueueState,
  getTodayDateKey,
  issueQueueTicket,
  recallTicket,
  resetTodayQueue,
  saveQueueService,
  subscribeQueueState,
  transferTicketToService,
  updateTicketStatus,
} from '../utils/queueEngine';
import {
  clearAnnouncementQueue,
  enqueueTicketAnnouncement,
  getVoicePrefs,
  getVoiceQueueState,
  listAvailableVoices,
  setVoicePrefs,
  subscribeVoicePrefs,
  subscribeVoiceQueueState,
  testBilingualAnnouncement,
} from '../utils/queueVoice';
import {
  autoReconnectUsbTicketPrinter,
  connectUsbTicketPrinter,
  getTicketPrinterState,
  printEscPosQueueTicket,
  subscribeTicketPrinterState,
} from '../utils/escposTicket';

const EMPTY_FORM = {
  id: '',
  orgName: 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
  name: '',
  subtitle: '',
  roomNo: '',
  prefix: 'E',
  startNumber: 1,
  color: '#C4A058',
  footerText: '© Runaki — Energy Sales 2',
  isActive: true,
};

function padRoom(roomNo) {
  const clean = String(roomNo || '').trim();
  if (!clean) return '—';
  return clean.length === 1 ? `0${clean}` : clean;
}

export default function QueueManagerTab({ onShowToast }) {
  const [queueState, setQueueState] = useState(() => getLocalQueueState());
  const [printer, setPrinter] = useState(() => getTicketPrinterState());
  const [voicePrefs, setVoicePrefsState] = useState(() => getVoicePrefs());
  const [voiceQueue, setVoiceQueue] = useState(() => getVoiceQueueState());
  const [osVoices, setOsVoices] = useState(() => listAvailableVoices());
  const [subTab, setSubTab] = useState('desk');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [transferTargetId, setTransferTargetId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [confirmReset, setConfirmReset] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioClipCount, setStudioClipCount] = useState(0);

  useEffect(() => {
    listStudioClips().then((all) => setStudioClipCount(all.length));
  }, [studioOpen]);

  useEffect(() => subscribeQueueState((st) => setQueueState(st)), []);
  useEffect(() => subscribeTicketPrinterState(setPrinter), []);
  useEffect(() => {
    void autoReconnectUsbTicketPrinter();
  }, []);
  useEffect(() => subscribeVoicePrefs(setVoicePrefsState), []);
  useEffect(() => subscribeVoiceQueueState(setVoiceQueue), []);
  useEffect(() => {
    const syncVoices = () => setOsVoices(listAvailableVoices());
    syncVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
      return () => window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    }
  }, []);

  const notify = (msg, type = 'success') => {
    if (onShowToast) onShowToast(msg, type);
  };

  const dateKey = getTodayDateKey();
  const services = useMemo(
    () => [...(queueState.services || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [queueState.services]
  );
  const activeServices = useMemo(() => services.filter((s) => s.isActive !== false), [services]);
  const todayTickets = useMemo(
    () => (queueState.tickets || []).filter((t) => t.dateKey === dateKey),
    [queueState.tickets, dateKey]
  );

  useEffect(() => {
    if (!selectedServiceId && activeServices.length > 0) {
      setSelectedServiceId(activeServices[0].id);
    }
  }, [activeServices, selectedServiceId]);

  const currentService = useMemo(
    () => activeServices.find((s) => s.id === selectedServiceId) || activeServices[0] || null,
    [activeServices, selectedServiceId]
  );

  const svcTickets = useMemo(() => {
    if (!currentService) return [];
    return todayTickets
      .filter((t) => t.serviceId === currentService.id)
      .sort((a, b) => (a.seqNo || 0) - (b.seqNo || 0));
  }, [todayTickets, currentService]);

  const currentServing = useMemo(
    () =>
      svcTickets
        .filter((t) => t.status === 'called')
        .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0))[0] || null,
    [svcTickets]
  );

  const waitingList = useMemo(() => svcTickets.filter((t) => t.status === 'waiting'), [svcTickets]);

  const summary = useMemo(
    () => ({
      total: todayTickets.length,
      waiting: todayTickets.filter((t) => t.status === 'waiting').length,
      called: todayTickets.filter((t) => t.status === 'called').length,
      completed: todayTickets.filter((t) => t.status === 'completed').length,
    }),
    [todayTickets]
  );

  async function printTicketSmart(ticket) {
    if (printer.connected) {
      const res = await printEscPosQueueTicket(ticket);
      if (res.ok) {
        notify(`بلیت ${ticket.ticketCode} ڕاستەوخۆ لەسەر تێرماڵ چاپ کرا`, 'success');
        return;
      }
    }
    await printBrowserQueueTicket(ticket, true);
    notify(`پەنجەرەی چاپی بلیت ${ticket.ticketCode} کرایەوە`, 'info');
  }

  async function handleCallNext() {
    if (!currentService) return;
    const next = await callNextTicket(currentService.id);
    if (!next) {
      notify('هیچ بلیتێکی چاوەڕوان لەم ژوورەدا نەماوە', 'info');
      return;
    }
    enqueueTicketAnnouncement(next, { skipIfDisplayOpen: true });
    notify(`بانگهێشت کرا: ${next.ticketCode} — ژووری ${padRoom(next.roomNo)}`, 'success');
  }

  async function handleQuickIssue() {
    if (!currentService) return;
    const t = await issueQueueTicket(currentService, { fast: true });
    notify(`بلیت ${t.ticketCode} دەرچوو (لە چاوەڕوانی دان: ${t.waitingAheadAtPrint})`, 'success');
    void printTicketSmart(t);
  }

  async function handleSaveService(e) {
    e.preventDefault();
    if (!form.name.trim()) return notify('تکایە ناوی بەش بنووسە', 'error');
    await saveQueueService({
      ...form,
      id: form.id || undefined,
      startNumber: Math.max(1, Number(form.startNumber) || 1),
    });
    notify(form.id ? 'زانیاری ژوور/بەش نوێکرایەوە' : 'ژوور/بەشی نوێ زیادکرا', 'success');
    setForm({ ...EMPTY_FORM, orgName: form.orgName, footerText: form.footerText });
  }

  const openWindow = (qs) => window.open(`/${qs}`, '_blank', 'noopener');

  async function copyPublicLink(qs, label) {
    const full = `${window.location.origin}/${qs}`;
    try {
      await navigator.clipboard.writeText(full);
      notify(`لینکی ${label} کۆپی کرا`, 'success');
    } catch {
      notify(full, 'info');
    }
  }

  const previewSample = useMemo(
    () => ({
      orgName: form.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
      serviceName: form.name || 'بەرپرسی تەکنیک',
      serviceSubtitle: form.subtitle || 'ژووری ١٨ - قسم التقنية',
      roomNo: form.roomNo || '18',
      prefix: (form.prefix || 'A').toUpperCase(),
      seqNo: Math.max(1, Number(form.startNumber) || 509),
      ticketCode: `${(form.prefix || 'A').toUpperCase()} - ${Math.max(1, Number(form.startNumber) || 509)}`,
      waitingAheadAtPrint: 9,
      footerText: form.footerText || '© Runaki — Energy Sales 2',
      createdAtMs: Date.now(),
      createdDisplay: fmtTicketDateTime(),
    }),
    [form]
  );

  return (
    <div className="space-y-5 animate-fadeIn text-right">
      {/* Top Architectural Command Strip */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#0E1014] border border-slate-200 dark:border-[#C4A058]/30 shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: '#0E1014', border: '1px solid #C4A058', color: '#C4A058' }}
          >
            <Ticket className="w-6 h-6" />
          </div>
          <div>
            <div className="text-[11px] font-bold" style={{ color: '#A37B2C' }}>
              بەڕێوبەرایەتی فرۆشیاری وزە ٢ • سیستەمی بلیت و سڕەگرتن
            </div>
            <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-0.5">
              کۆنتڕۆڵی ژوورەکان، بانگهێشتکردن و چاپی بلیت
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openWindow('?queue=kiosk')}
            className="px-4 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 cursor-pointer transition hover:brightness-105"
            style={{ background: '#C4A058', color: '#0E1014' }}
          >
            <ExternalLink className="w-4 h-4" /> شاشەی ڕاکێشانی بلیت (Kiosk)
          </button>
          <button
            type="button"
            onClick={() => openWindow('?queue=display')}
            className="px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5 border border-slate-700 cursor-pointer"
          >
            <Monitor className="w-4 h-4" style={{ color: '#C4A058' }} /> شاشەی TV
          </button>
          <button
            type="button"
            onClick={() => openWindow('?queue=check')}
            className="px-3.5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <SearchCheck className="w-4 h-4" /> پشکنینی بلیت بە کلیک
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await connectUsbTicketPrinter();
              if (res.ok) notify('پرینتەری تێرماڵی USB گرێدرا', 'success');
              else notify(res.error || 'گرێدان سەرکەوتوو نەبوو', 'error');
            }}
            className={`px-3 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 border cursor-pointer ${
              printer.connected
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
            }`}
          >
            <Printer className="w-4 h-4" />
            <span>{printer.connected ? 'تێرماڵ ئامادەیە' : 'گرێدانی پرینتەر'}</span>
          </button>
          <button
            type="button"
            onClick={() => copyPublicLink('?queue=check', 'پشکنینی بلیت')}
            className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> کۆپی لینک
          </button>
        </div>
      </div>

      {/* 4 Clean KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { lbl: 'کۆی بلیتەکانی ئەمڕۆ', val: summary.total, accent: '#C4A058' },
          { lbl: 'لە چاوەڕوانیدا', val: summary.waiting, accent: '#D97706' },
          { lbl: 'ئێستا لە خزمەتدا', val: summary.called, accent: '#059669' },
          { lbl: 'تەواوکراو', val: summary.completed, accent: '#64748B' },
        ].map((k) => (
          <div
            key={k.lbl}
            className="p-4 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10"
          >
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400">{k.lbl}</div>
            <div
              dir="ltr"
              className="text-2xl font-black mt-1 text-right"
              style={{ color: k.accent, fontFamily: 'Inter, sans-serif' }}
            >
              {k.val}
            </div>
          </div>
        ))}
      </div>

      {/* Bilingual Voice & FIFO Anti-Overlap Control Strip */}
      <div className="p-4 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
            {voicePrefs.mode === 'off' ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4" style={{ color: '#C4A058' }} />
            )}
            <span>دەنگی بانگهێشت:</span>
          </div>

          <select
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-xs font-bold"
            value={voicePrefs.mode}
            onChange={(e) => setVoicePrefs({ mode: e.target.value })}
          >
            <option value="both">کوردی پاشان عەرەبی (دوو-زمانە)</option>
            <option value="ku">تەنها کوردی</option>
            <option value="ar">تەنها عەرەبی</option>
            <option value="off">بێدەنگ</option>
          </select>

          {osVoices.length > 0 && (
            <>
              <select
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-[11px] font-bold max-w-[165px]"
                value={voicePrefs.kuVoiceURI}
                onChange={(e) => setVoicePrefs({ kuVoiceURI: e.target.value })}
                title="هەڵبژاردنی دەنگی کوردی"
              >
                <option value="auto">دەنگی کوردی: خۆکار</option>
                {osVoices
                  .filter((v) => /^(ckb|ku|fa|ar)/i.test(v.lang))
                  .map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      کوردی: {v.name} ({v.lang})
                    </option>
                  ))}
              </select>

              <select
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-[11px] font-bold max-w-[165px]"
                value={voicePrefs.arVoiceURI}
                onChange={(e) => setVoicePrefs({ arVoiceURI: e.target.value })}
                title="هەڵبژاردنی دەنگی عەرەبی"
              >
                <option value="auto">دەنگی عەرەبی: خۆکار</option>
                {osVoices
                  .filter((v) => /^ar/i.test(v.lang))
                  .map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      عەرەبی: {v.name} ({v.lang})
                    </option>
                  ))}
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {voiceQueue.speaking && (
            <span
              className="px-3 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1.5"
              style={{ background: '#0E1014', color: '#E7CFA0', border: '1px solid #C4A058' }}
            >
              <span>🔊 {voiceQueue.currentTicketCode} ({voiceQueue.currentLangLabel})</span>
              {voiceQueue.pendingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px]">
                  +{voiceQueue.pendingCount} لە ڕیزدا
                </span>
              )}
            </span>
          )}

          <button
            type="button"
            onClick={() => setStudioOpen(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
            style={{ background: '#0E1014', color: '#FFFFFF', border: '1px solid #C4A058' }}
          >
            <Mic className="w-3.5 h-3.5" style={{ color: '#C4A058' }} />
            <span>ستۆدیۆی دەنگی کوردی ({studioClipCount}/{STUDIO_CLIP_DEFS.length})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              testBilingualAnnouncement(
                currentServing ||
                  (currentService
                    ? {
                        id: `test-${Date.now()}`,
                        prefix: currentService.prefix,
                        seqNo: currentService.startNumber || 509,
                        ticketCode: `${currentService.prefix} - ${currentService.startNumber || 509}`,
                        roomNo: currentService.roomNo || '18',
                        serviceName: currentService.name,
                        calledAtMs: Date.now(),
                        recallCount: 0,
                      }
                    : null)
              )
            }
            className="px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
            style={{ background: '#C4A058', color: '#0E1014' }}
          >
            تاقیکردنەوەی دەنگ 🔊
          </button>

          {voiceQueue.speaking && (
            <button
              type="button"
              onClick={clearAnnouncementQueue}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
            >
              وەستاندن
            </button>
          )}
        </div>
      </div>

      {/* Sub-Tabs & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('desk')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition ${
              subTab === 'desk'
                ? 'bg-[#0E1014] text-white border border-[#C4A058]'
                : 'bg-white dark:bg-[#12151C] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10'
            }`}
          >
            <Megaphone className="w-4 h-4" style={{ color: subTab === 'desk' ? '#C4A058' : undefined }} />
            کاونتەر و بانگهێشتکردن
          </button>
          <button
            type="button"
            onClick={() => setSubTab('services')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition ${
              subTab === 'services'
                ? 'bg-[#0E1014] text-white border border-[#C4A058]'
                : 'bg-white dark:bg-[#12151C] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10'
            }`}
          >
            <Settings2 className="w-4 h-4" style={{ color: subTab === 'services' ? '#C4A058' : undefined }} />
            ژوورەکان و دیزاینی بلیت ({services.length})
          </button>
        </div>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> سفرکردنەوەی سڕەی ئەمڕۆ
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs font-black text-rose-500">دڵنیایت؟</span>
            <button
              type="button"
              onClick={async () => {
                const n = await resetTodayQueue();
                setConfirmReset(false);
                notify(`${n} بلیت پاککرانەوە — سڕەی ئەمڕۆ سفر کرایەوە`, 'info');
              }}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black cursor-pointer"
            >
              بەڵێ، سفری بکە
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              نەخێر
            </button>
          </div>
        )}
      </div>

      {/* SUB-TAB 1: COUNTER DESK */}
      {subTab === 'desk' && (
        <div className="space-y-4">
          {/* Room Number Selector Pills (Hero = Room Number, Tiny Prefix) */}
          <div className="flex flex-wrap gap-2">
            {activeServices.map((s) => {
              const waitCnt = todayTickets.filter((t) => t.serviceId === s.id && t.status === 'waiting').length;
              const isSel = currentService?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedServiceId(s.id)}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2.5 cursor-pointer transition"
                  style={{
                    background: isSel ? '#0E1014' : undefined,
                    color: isSel ? '#FFFFFF' : undefined,
                    border: isSel ? '1.5px solid #C4A058' : '1px solid rgba(148,163,184,0.28)',
                  }}
                >
                  <span
                    dir="ltr"
                    className="px-2 py-0.5 rounded-lg font-black text-xs"
                    style={{
                      background: isSel ? '#C4A058' : 'rgba(196,160,88,0.18)',
                      color: isSel ? '#0E1014' : '#B48836',
                    }}
                  >
                    {padRoom(s.roomNo)}
                  </span>
                  <span>{s.name}</span>
                  <span dir="ltr" className="text-[10px] opacity-65 font-mono">
                    ({s.prefix})
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-black/15 dark:bg-white/10 font-mono" dir="ltr">
                    {waitCnt}
                  </span>
                </button>
              );
            })}
          </div>

          {currentService && (
            <div className="grid lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8 space-y-4">
                <div className="p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/10">
                    <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2.5">
                      <span
                        dir="ltr"
                        className="px-2.5 py-1 rounded-lg text-xs font-black"
                        style={{ background: '#0E1014', color: '#C4A058' }}
                      >
                        ژووری {padRoom(currentService.roomNo)}
                      </span>
                      <span>
                        {currentService.name} — {currentService.subtitle}
                      </span>
                      <span dir="ltr" className="text-[10px] font-mono opacity-60">
                        ({currentService.prefix})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleQuickIssue}
                      className="px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1 cursor-pointer"
                      style={{ background: '#C4A058', color: '#0E1014' }}
                    >
                      <Plus className="w-3.5 h-3.5" /> دەرکردنی بلیتی خێرا + چاپ
                    </button>
                  </div>

                  {/* Serving Panel */}
                  <div
                    className="p-5 rounded-xl flex flex-wrap items-center justify-between gap-4"
                    style={{
                      background: currentServing ? 'rgba(16,185,129,0.09)' : 'rgba(148,163,184,0.06)',
                      border: currentServing
                        ? '1.5px solid rgba(16,185,129,0.45)'
                        : '1px dashed rgba(148,163,184,0.35)',
                    }}
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        بلیت کە ئێستا بانگهێشت کراوە:
                      </div>
                      <div
                        dir="ltr"
                        className="text-4xl sm:text-5xl font-black mt-1"
                        style={{ color: currentServing ? '#10B981' : '#94A3B8', fontFamily: 'Inter, sans-serif' }}
                      >
                        {currentServing ? currentServing.ticketCode : '—'}
                      </div>
                      {currentServing && (
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">
                          دەرچوون: <span dir="ltr">{currentServing.createdDisplay || fmtTicketDateTime(currentServing.createdAtMs)}</span>
                          {currentServing.note ? ` · ${currentServing.note}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-2 min-w-[220px]">
                      <button
                        type="button"
                        onClick={handleCallNext}
                        className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer"
                      >
                        <Megaphone className="w-5 h-5" /> بانگهێشتی دواتر ({waitingList.length})
                      </button>

                      {currentServing && (
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await recallTicket(currentServing.id);
                              if (r) {
                                enqueueTicketAnnouncement(r, { skipIfDisplayOpen: true });
                                notify(`دووبارە بانگهێشت کرا: ${r.ticketCode}`, 'info');
                              }
                            }}
                            className="py-1.5 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <BellRing className="w-3.5 h-3.5" /> دووبارە
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateTicketStatus(currentServing.id, 'completed');
                              notify(`بلیت ${currentServing.ticketCode} تەواو کرا`, 'success');
                            }}
                            className="py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> تەواو
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateTicketStatus(currentServing.id, 'missed');
                              notify(`بلیت ${currentServing.ticketCode} وەک ئامادە نەبوو تۆمار کرا`, 'info');
                            }}
                            className="py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> نەبوو
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Transfer */}
                  {currentServing && activeServices.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <ArrowLeftRight className="w-3.5 h-3.5" /> گواستنەوە بۆ ژوورێکی تر:
                      </span>
                      <select
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                        value={transferTargetId}
                        onChange={(e) => setTransferTargetId(e.target.value)}
                      >
                        <option value="">ژوور هەڵبژێرە...</option>
                        {activeServices
                          .filter((s) => s.id !== currentService.id)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              ژووری {padRoom(s.roomNo)} — {s.name} ({s.prefix})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!transferTargetId}
                        onClick={async () => {
                          const target = activeServices.find((s) => s.id === transferTargetId);
                          if (!target) return;
                          const nt = await transferTicketToService(currentServing.id, target);
                          if (nt) {
                            notify(`گواسترایەوە بۆ ژووری ${padRoom(target.roomNo)} بە ژمارەی ${nt.ticketCode}`, 'success');
                            setTransferTargetId('');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-[#C4A058] text-white dark:text-[#0E1014] disabled:opacity-40 font-black text-xs cursor-pointer"
                      >
                        گواستنەوە
                      </button>
                    </div>
                  )}
                </div>

                {/* Tickets Table */}
                <div className="p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm flex items-center gap-2">
                      <Users className="w-4 h-4" style={{ color: '#C4A058' }} /> بلیتەکانی ئەمڕۆی ژووری {padRoom(currentService.roomNo)} ({svcTickets.length})
                    </span>
                    <span className="text-xs font-black" style={{ color: '#C4A058' }}>
                      لە چاوەڕوانی دان: {waitingList.length}
                    </span>
                  </div>

                  {svcTickets.length === 0 ? (
                    <div className="py-8 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                      هێشتا هیچ بلیتێک بۆ ئەم ژوورە ڕانەکێشراوە.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-center">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                            <th className="py-2.5 px-2">ژمارەی بلیت</th>
                            <th className="py-2.5 px-2">دۆخ</th>
                            <th className="py-2.5 px-2">کاتی دەرچوون</th>
                            <th className="py-2.5 px-2">کردار</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60 dark:divide-white/5">
                          {svcTickets.map((t) => (
                            <tr key={t.id}>
                              <td dir="ltr" className="py-2.5 px-2 font-black text-sm font-mono">
                                {t.ticketCode}
                              </td>
                              <td className="py-2.5 px-2">
                                <span
                                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-black ${
                                    t.status === 'called'
                                      ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                                      : t.status === 'waiting'
                                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                      : t.status === 'completed'
                                      ? 'bg-slate-500/20 text-slate-600 dark:text-slate-300'
                                      : 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                  }`}
                                >
                                  {t.status === 'called'
                                    ? 'لە خزمەتدایە'
                                    : t.status === 'waiting'
                                    ? 'چاوەڕوان'
                                    : t.status === 'completed'
                                    ? 'تەواوبوو'
                                    : 'ئامادە نەبوو'}
                                </span>
                              </td>
                              <td dir="ltr" className="py-2.5 px-2 font-mono">
                                {t.createdDisplay || fmtTicketDateTime(t.createdAtMs)}
                              </td>
                              <td className="py-2.5 px-2">
                                <div className="flex justify-center gap-1">
                                  {t.status !== 'called' && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const c = await callSpecificTicket(t.id);
                                        if (c) {
                                          enqueueTicketAnnouncement(c, { skipIfDisplayOpen: true });
                                          notify(`بانگهێشت کرا: ${c.ticketCode}`, 'success');
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] cursor-pointer"
                                    >
                                      بانگهێشت
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => printTicketSmart(t)}
                                    title="چاپی بلیت"
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openWindow(`?queue=check&ticket=${encodeURIComponent(t.ticketCode)}`)}
                                    title="بینینی پەڕەی سڕە"
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <SearchCheck className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteQueueTicket(t.id)}
                                    title="سڕینەوە"
                                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Ticket Preview */}
              <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 flex flex-col items-center gap-4">
                <div className="w-full text-sm font-black pb-2 border-b border-slate-200 dark:border-white/10">
                  نمونەی چاپی بلیتی ژووری {padRoom(currentService.roomNo)}
                </div>
                <QueueTicketPaper
                  ticket={
                    currentServing ||
                    waitingList[0] || {
                      orgName: currentService.orgName,
                      serviceName: currentService.name,
                      serviceSubtitle: currentService.subtitle,
                      roomNo: currentService.roomNo,
                      prefix: currentService.prefix,
                      seqNo: currentService.startNumber,
                      ticketCode: `${currentService.prefix} - ${currentService.startNumber}`,
                      waitingAheadAtPrint: waitingList.length,
                      footerText: currentService.footerText,
                      createdAtMs: Date.now(),
                      createdDisplay: fmtTicketDateTime(),
                    }
                  }
                  showQr
                  compact
                />
                <button
                  type="button"
                  onClick={handleQuickIssue}
                  className="w-full py-2.5 px-4 rounded-xl font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                  style={{ background: '#0E1014', color: '#FFFFFF', border: '1px solid #C4A058' }}
                >
                  <Printer className="w-4 h-4" style={{ color: '#C4A058' }} /> ڕاکێشان و چاپی بلیتێکی نوێ
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ROOMS & TICKET DESIGN MANAGER */}
      {subTab === 'services' && (
        <div className="grid lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSaveService}
            className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
              <span className="font-black text-sm">
                {form.id ? 'دەستکاری ژوور / بەش' : '+ زیادکردنی ژوور / بەشی نوێ'}
              </span>
              {form.id && (
                <button
                  type="button"
                  onClick={() => setForm(EMPTY_FORM)}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                >
                  پاشگەزبوونەوە
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">ناوی بەڕێوەبەرایەتی (دێڕی یەکەمی بلیت)</label>
              <input
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-bold"
                value={form.orgName}
                onChange={(e) => setForm({ ...form, orgName: e.target.value })}
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">ناوی بەش / خزمەتگوزاری *</label>
                <input
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-bold"
                  placeholder="بەرپرسی تەکنیک"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">ژوور و ژێرناونیشانی عەرەبی/کوردی</label>
                <input
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-bold"
                  placeholder="ژووری ١٨ - قسم التقنية"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">ژمارەی ژوور *</label>
                <input
                  dir="ltr"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-black"
                  placeholder="18"
                  value={form.roomNo}
                  onChange={(e) => setForm({ ...form, roomNo: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">پیتی بچووک (A/B/C)</label>
                <input
                  dir="ltr"
                  maxLength={3}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-bold uppercase"
                  value={form.prefix}
                  onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase() })}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">ژمارەی دەستپێک</label>
                <input
                  type="number"
                  min={1}
                  dir="ltr"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-sm font-bold"
                  value={form.startNumber}
                  onChange={(e) => setForm({ ...form, startNumber: Number(e.target.value) || 1 })}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">تێکستی خوارەوەی بلیت (Footer)</label>
              <input
                dir="ltr"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0D11] border border-slate-300 dark:border-slate-700 text-xs font-bold"
                value={form.footerText}
                onChange={(e) => setForm({ ...form, footerText: e.target.value })}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              چالاکە لە شاشەی ڕاکێشانی بلیت (Kiosk)
            </label>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl font-black text-sm cursor-pointer"
              style={{ background: '#C4A058', color: '#0E1014' }}
            >
              {form.id ? 'تۆمارکردنی گۆڕانکارییەکان' : '+ زیادکردنی ژوور / بەش'}
            </button>
          </form>

          <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10 flex flex-col items-center gap-3">
            <div className="w-full text-sm font-black pb-2 border-b border-slate-200 dark:border-white/10">
              پێشبینینی ڕاستەوخۆی بلیتەکە (وەک چاپ)
            </div>
            <QueueTicketPaper ticket={previewSample} showQr compact />
          </div>

          <div className="lg:col-span-12 p-5 rounded-2xl bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/10">
            <div className="font-black text-sm mb-3">هەموو ژوور و بەشەکان ({services.length})</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-center">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                    <th className="py-2">ژمارەی ژوور</th>
                    <th className="py-2 text-right">بەڕێوبەرایەتی / بەش</th>
                    <th className="py-2">پیت</th>
                    <th className="py-2">دەستپێک</th>
                    <th className="py-2">کردار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/5">
                  {services.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5">
                        <span
                          dir="ltr"
                          className="inline-flex items-center justify-center w-10 h-9 rounded-lg font-black text-sm"
                          style={{ background: '#0E1014', color: '#C4A058' }}
                        >
                          {padRoom(s.roomNo)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="font-black">{s.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {s.orgName} · {s.subtitle}
                        </div>
                      </td>
                      <td dir="ltr" className="font-mono text-[11px] opacity-75">
                        {s.prefix}
                      </td>
                      <td dir="ltr" className="font-bold">
                        {s.startNumber}
                      </td>
                      <td className="py-2.5">
                        <div className="flex justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setForm({ ...EMPTY_FORM, ...s })}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteQueueService(s.id)}
                            className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <QueueVoiceStudioModal
        isOpen={studioOpen}
        onClose={() => setStudioOpen(false)}
        onShowToast={notify}
      />
    </div>
  );
}
