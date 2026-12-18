import { db } from '../firebase';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { getKurdistanDate, getKurdistanDateTime, toLatinDigits } from './dateUtils';
import { getSharedAudioContext } from './queueVoiceStudio';

export const QUEUE_STORAGE_KEY = 'runaki_queue_state_v1';
export const QUEUE_CHANNEL_NAME = 'runaki_queue_live_v1';
const QUEUE_DOC_REF = doc(db, 'portal_data', 'queue_state');

export const DEFAULT_QUEUE_SERVICES = [
  {
    id: 'svc-room-18',
    orgName: 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
    name: 'بەرپرسی تەکنیک',
    subtitle: 'ژووری ١٨ - قسم التقنية',
    roomNo: '18',
    prefix: 'A',
    startNumber: 501,
    color: '#f59e0b',
    footerText: '© Runaki — Energy Sales 2',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'svc-room-19',
    orgName: 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
    name: 'ئەرشیف و دۆسیەکان',
    subtitle: 'ژووری ١٩ - قسم الأرشيف',
    roomNo: '19',
    prefix: 'B',
    startNumber: 101,
    color: '#06b6d4',
    footerText: '© Runaki — Energy Sales 2',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'svc-accounts',
    orgName: 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
    name: 'بەشی پارەدان و ژمێریاری',
    subtitle: 'ژووری ١٢ - قسم الحسابات',
    roomNo: '12',
    prefix: 'C',
    startNumber: 1,
    color: '#10b981',
    footerText: '© Runaki — Energy Sales 2',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'svc-subscribers',
    orgName: 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
    name: 'هاوبەشبوون و مامەڵەکان',
    subtitle: 'ژووری ٥ - قسم المشتركين',
    roomNo: '5',
    prefix: 'D',
    startNumber: 1,
    color: '#8b5cf6',
    footerText: '© Runaki — Energy Sales 2',
    isActive: true,
    sortOrder: 4,
  },
];

function createDefaultState() {
  return {
    services: DEFAULT_QUEUE_SERVICES,
    tickets: [],
    updatedAt: Date.now(),
    lastEvent: null,
  };
}

export function getLocalQueueState() {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    return {
      services:
        Array.isArray(parsed.services) && parsed.services.length > 0
          ? parsed.services
          : DEFAULT_QUEUE_SERVICES,
      tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      lastEvent: parsed.lastEvent || null,
    };
  } catch {
    return createDefaultState();
  }
}

function saveLocalQueueState(state) {
  try {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage quota */
  }
}

export function broadcastQueueUpdate(state, eventMeta = null) {
  const payload = { ...state, lastEvent: eventMeta || state.lastEvent || null };
  saveLocalQueueState(payload);
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(QUEUE_CHANNEL_NAME);
      ch.postMessage({ type: 'state', state: payload, event: eventMeta, at: Date.now() });
      ch.close();
    }
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent('runaki_queue_updated', { detail: { state: payload, event: eventMeta } }));
  } catch {
    /* ignore */
  }
}

let writeQueue = Promise.resolve();

async function persistQueueState(nextState, eventMeta = null, opts = {}) {
  // Keep only last 600 tickets to keep Firestore doc super fast & light (< 200KB)
  const trimmed = {
    services:
      Array.isArray(nextState.services) && nextState.services.length > 0
        ? nextState.services
        : DEFAULT_QUEUE_SERVICES,
    tickets: (nextState.tickets || []).slice(-600),
    updatedAt: Date.now(),
    lastEvent: eventMeta || null,
  };

  broadcastQueueUpdate(trimmed, eventMeta);

  writeQueue = writeQueue
    .then(async () => {
      await setDoc(QUEUE_DOC_REF, trimmed, { merge: false });
    })
    .catch((err) => {
      console.warn('[QueueSync] Cloud write deferred (localStorage/Broadcast active):', err?.message || err);
    });

  if (!opts.backgroundCloud) {
    await writeQueue;
  }
  return trimmed;
}

/**
 * Subscribes to live Queue state from:
 * 1) Firebase Firestore `portal_data/queue_state` (real-time across PCs, Kiosk tablet, TV & Phones)
 * 2) Same-browser BroadcastChannel + localStorage events (<20ms local sync even offline)
 */
export function subscribeQueueState(onUpdate) {
  let latest = getLocalQueueState();
  onUpdate(latest, null);

  let unsubFirestore = null;
  try {
    unsubFirestore = onSnapshot(
      QUEUE_DOC_REF,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (!data) return;
        const cloudTs = Number(data.updatedAt) || 0;
        const localTs = Number(latest.updatedAt) || 0;
        if (cloudTs >= localTs || (Array.isArray(data.tickets) && data.tickets.length !== latest.tickets.length)) {
          latest = {
            services:
              Array.isArray(data.services) && data.services.length > 0
                ? data.services
                : DEFAULT_QUEUE_SERVICES,
            tickets: Array.isArray(data.tickets) ? data.tickets : [],
            updatedAt: cloudTs || Date.now(),
            lastEvent: data.lastEvent || null,
          };
          saveLocalQueueState(latest);
          onUpdate(latest, data.lastEvent || null);
        }
      },
      (err) => {
        console.warn('[QueueSync] Snapshot fallback to local:', err?.message || err);
      }
    );
  } catch (err) {
    console.warn('[QueueSync] Firestore subscribe skipped:', err?.message || err);
  }

  let ch = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(QUEUE_CHANNEL_NAME);
      ch.onmessage = (e) => {
        if (e.data?.state) {
          latest = e.data.state;
          saveLocalQueueState(latest);
          onUpdate(latest, e.data.event || latest.lastEvent || null);
        }
      };
    }
  } catch {
    ch = null;
  }

  const onStorage = (e) => {
    if (e.key !== QUEUE_STORAGE_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue);
      latest = parsed;
      onUpdate(latest, parsed.lastEvent || null);
    } catch {
      /* ignore */
    }
  };

  const onLocalEvt = (e) => {
    if (e.detail?.state) {
      latest = e.detail.state;
      onUpdate(latest, e.detail.event || latest.lastEvent || null);
    }
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener('runaki_queue_updated', onLocalEvt);

  return () => {
    if (typeof unsubFirestore === 'function') unsubFirestore();
    try {
      ch?.close();
    } catch {
      /* ignore */
    }
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('runaki_queue_updated', onLocalEvt);
  };
}

async function readLatestStateForMutation() {
  const local = getLocalQueueState();
  try {
    const snap = await getDoc(QUEUE_DOC_REF);
    if (snap.exists()) {
      const data = snap.data();
      if (data && (Number(data.updatedAt) || 0) >= (Number(local.updatedAt) || 0)) {
        return {
          services:
            Array.isArray(data.services) && data.services.length > 0
              ? data.services
              : DEFAULT_QUEUE_SERVICES,
          tickets: Array.isArray(data.tickets) ? data.tickets : [],
          updatedAt: Number(data.updatedAt) || Date.now(),
          lastEvent: data.lastEvent || null,
        };
      }
    }
  } catch {
    /* offline or rules fallback — use local state */
  }
  return local;
}

/**
 * Formats timestamp in exact `DD-MM-YYYY HH:mm` format matching Energy Directorate Room 18 ticket
 * (e.g. `31-08-2026 08:58`) using Kurdistan timezone (Asia/Baghdad).
 */
export function fmtTicketDateTime(dateInput = null) {
  const full = getKurdistanDateTime(false, dateInput); // YYYY-MM-DD HH:mm
  const [datePart, timePart] = full.split(' ');
  const [y, m, d] = (datePart || '').split('-');
  if (!y || !m || !d) return full;
  return `${d}-${m}-${y} ${timePart || '00:00'}`;
}

export function getTodayDateKey() {
  return getKurdistanDate();
}

export async function issueQueueTicket(service, options = {}) {
  const state = options.fast ? getLocalQueueState() : await readLatestStateForMutation();
  const dateKey = getTodayDateKey();
  const svcTickets = state.tickets.filter((t) => t.dateKey === dateKey && t.serviceId === service.id);

  const maxSeq = svcTickets.reduce((m, t) => Math.max(m, Number(t.seqNo) || 0), 0);
  const seqNo = maxSeq > 0 ? maxSeq + 1 : Math.max(1, Number(service.startNumber) || 1);
  const waitingAhead = svcTickets.filter((t) => t.status === 'waiting').length;
  const prefix = String(service.prefix || 'A').trim().toUpperCase();
  const ticketCode = `${prefix} - ${seqNo}`;
  const nowMs = Date.now();

  const ticket = {
    id: `tkt-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    serviceId: service.id,
    serviceName: service.name,
    serviceSubtitle: service.subtitle || '',
    orgName: service.orgName || 'بەڕێوبەرایەتی فرۆشیاری وزە ٢',
    roomNo: service.roomNo || '',
    prefix,
    seqNo,
    ticketCode,
    dateKey,
    waitingAheadAtPrint: waitingAhead,
    status: 'waiting',
    note: options.note ? String(options.note).trim() : '',
    footerText: service.footerText || '© Runaki — Energy Sales 2',
    createdAtMs: nowMs,
    createdDisplay: fmtTicketDateTime(nowMs),
    calledAtMs: null,
    completedAtMs: null,
    recallCount: 0,
  };

  const nextState = {
    ...state,
    tickets: [...state.tickets, ticket],
  };
  await persistQueueState(
    nextState,
    { type: 'ticket_issued', ticketId: ticket.id, ticketCode, at: nowMs },
    { backgroundCloud: Boolean(options.fast) }
  );
  return ticket;
}

export async function callNextTicket(serviceId) {
  const state = await readLatestStateForMutation();
  const dateKey = getTodayDateKey();
  const nowMs = Date.now();

  const nextWaiting = state.tickets
    .filter((t) => t.dateKey === dateKey && t.serviceId === serviceId && t.status === 'waiting')
    .sort((a, b) => (a.seqNo || 0) - (b.seqNo || 0))[0];

  const updatedTickets = state.tickets.map((t) => {
    if (t.dateKey === dateKey && t.serviceId === serviceId && t.status === 'called') {
      return { ...t, status: 'completed', completedAtMs: nowMs };
    }
    if (nextWaiting && t.id === nextWaiting.id) {
      return { ...t, status: 'called', calledAtMs: nowMs, recallCount: 0 };
    }
    return t;
  });

  if (!nextWaiting) {
    await persistQueueState({ ...state, tickets: updatedTickets }, { type: 'ticket_updated', at: nowMs });
    return null;
  }

  const calledTicket = updatedTickets.find((t) => t.id === nextWaiting.id);
  await persistQueueState(
    { ...state, tickets: updatedTickets },
    { type: 'ticket_called', ticketId: calledTicket.id, ticketCode: calledTicket.ticketCode, at: nowMs }
  );
  return calledTicket;
}

export async function callSpecificTicket(ticketId) {
  const state = await readLatestStateForMutation();
  const target = state.tickets.find((t) => t.id === ticketId);
  if (!target) return null;
  const nowMs = Date.now();

  const updatedTickets = state.tickets.map((t) => {
    if (t.dateKey === target.dateKey && t.serviceId === target.serviceId && t.status === 'called' && t.id !== target.id) {
      return { ...t, status: 'completed', completedAtMs: nowMs };
    }
    if (t.id === target.id) {
      return { ...t, status: 'called', calledAtMs: nowMs };
    }
    return t;
  });

  const calledTicket = updatedTickets.find((t) => t.id === target.id);
  await persistQueueState(
    { ...state, tickets: updatedTickets },
    { type: 'ticket_called', ticketId: calledTicket.id, ticketCode: calledTicket.ticketCode, at: nowMs }
  );
  return calledTicket;
}

export async function recallTicket(ticketId) {
  const state = await readLatestStateForMutation();
  const target = state.tickets.find((t) => t.id === ticketId);
  if (!target) return null;
  const nowMs = Date.now();

  const updatedTickets = state.tickets.map((t) =>
    t.id === target.id
      ? { ...t, status: 'called', calledAtMs: nowMs, recallCount: (t.recallCount || 0) + 1 }
      : t
  );
  const recalled = updatedTickets.find((t) => t.id === target.id);
  await persistQueueState(
    { ...state, tickets: updatedTickets },
    { type: 'ticket_recalled', ticketId: recalled.id, ticketCode: recalled.ticketCode, at: nowMs }
  );
  return recalled;
}

export async function updateTicketStatus(ticketId, status) {
  const state = await readLatestStateForMutation();
  const nowMs = Date.now();
  const updatedTickets = state.tickets.map((t) =>
    t.id === ticketId
      ? { ...t, status, ...(status === 'completed' ? { completedAtMs: nowMs } : {}) }
      : t
  );
  await persistQueueState({ ...state, tickets: updatedTickets }, { type: 'ticket_updated', ticketId, at: nowMs });
}

export async function deleteQueueTicket(ticketId) {
  const state = await readLatestStateForMutation();
  const updatedTickets = state.tickets.filter((t) => t.id !== ticketId);
  await persistQueueState({ ...state, tickets: updatedTickets }, { type: 'ticket_updated', at: Date.now() });
}

export async function transferTicketToService(ticketId, targetService) {
  const state = await readLatestStateForMutation();
  const old = state.tickets.find((t) => t.id === ticketId);
  if (!old || !targetService) return null;
  await updateTicketStatus(ticketId, 'completed');
  return issueQueueTicket(targetService, {
    note: `گواستراوە لە ${old.ticketCode} (${old.serviceName})`,
  });
}

export async function resetTodayQueue(serviceId = null) {
  const state = await readLatestStateForMutation();
  const dateKey = getTodayDateKey();
  const before = state.tickets.length;
  const remaining = state.tickets.filter((t) => {
    if (t.dateKey !== dateKey) return true;
    if (serviceId && t.serviceId !== serviceId) return true;
    return false;
  });
  await persistQueueState({ ...state, tickets: remaining }, { type: 'queue_reset', at: Date.now() });
  return before - remaining.length;
}

export async function saveQueueService(serviceInput) {
  const state = await readLatestStateForMutation();
  const cleanPrefix = String(serviceInput.prefix || 'A').trim().toUpperCase().slice(0, 3);
  const startNumber = Math.max(1, Number(serviceInput.startNumber) || 1);

  let nextServices;
  if (serviceInput.id) {
    nextServices = state.services.map((s) =>
      s.id === serviceInput.id
        ? { ...s, ...serviceInput, prefix: cleanPrefix, startNumber }
        : s
    );
  } else {
    const newSvc = {
      ...serviceInput,
      id: `svc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      prefix: cleanPrefix,
      startNumber,
      sortOrder: state.services.length + 1,
    };
    nextServices = [...state.services, newSvc];
  }
  await persistQueueState({ ...state, services: nextServices }, { type: 'service_updated', at: Date.now() });
}

export async function deleteQueueService(serviceId) {
  const state = await readLatestStateForMutation();
  const nextServices = state.services.filter((s) => s.id !== serviceId);
  await persistQueueState(
    { ...state, services: nextServices.length ? nextServices : DEFAULT_QUEUE_SERVICES },
    { type: 'service_updated', at: Date.now() }
  );
}

export function computeTicketLiveStatus(ticket, sameDayTickets) {
  const svcTickets = sameDayTickets.filter((t) => t.serviceId === ticket.serviceId);
  const currentlyServing =
    svcTickets
      .filter((t) => t.status === 'called')
      .sort((a, b) => (b.calledAtMs || 0) - (a.calledAtMs || 0))[0] || null;

  const aheadCount =
    ticket.status === 'waiting'
      ? svcTickets.filter((t) => t.status === 'waiting' && (t.seqNo || 0) < (ticket.seqNo || 0)).length
      : 0;

  const estimatedMinutes =
    ticket.status === 'waiting'
      ? Math.max(2, (aheadCount + (currentlyServing ? 1 : 0)) * 3)
      : 0;

  return {
    aheadCount,
    currentlyServing,
    estimatedMinutes,
    totalInServiceToday: svcTickets.length,
  };
}

export function normalizeTicketQuery(raw) {
  return toLatinDigits(String(raw || ''))
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/-/g, '');
}

export function playQueueChime() {
  getSharedAudioContext()
    .then((ctx) => {
      if (!ctx) return;
      const now = ctx.currentTime + 0.03;

      const playNote = (freq, start, duration, vol) => {
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(vol, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

        osc.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc2.start(start);
        osc.stop(start + duration + 0.05);
        osc2.stop(start + duration + 0.05);
        osc.onended = () => {
          try {
            osc.disconnect();
            osc2.disconnect();
            gain.disconnect();
          } catch {
            /* ignore */
          }
        };
      };

      // Warm hotel-lobby ding-dong on the persistent shared AudioContext (NEVER closes mid-speech!)
      playNote(783.99, now, 0.52, 0.16);
      playNote(659.25, now + 0.25, 0.72, 0.18);
    })
    .catch(() => {
      /* ignore */
    });
}

export function announceQueueTicket(ticket) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !ticket) return;
    window.speechSynthesis.cancel();
    const roomPart = ticket.roomNo ? `، غرفة ${ticket.roomNo}` : '';
    const text = `تذكرة رقم ${ticket.prefix} ${ticket.seqNo}${roomPart}`;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ar-IQ';
    utter.rate = 0.92;
    utter.pitch = 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    /* ignore */
  }
}
