import { playQueueChime } from './queueEngine';
import {
  ELEVENLABS_PRESET_VOICES,
  hasCustomHumanKurdishClipsForTicket,
  playAiNeuralSpeech,
  playNativeKurdishSentence,
  playStudioArabicTicket,
  playStudioKurdishTicket,
  prefetchNativeKurdishSentence,
  stopActiveStudioAudio,
} from './queueVoiceStudio';

const VOICE_PREFS_KEY = 'runaki_queue_voice_prefs_v1';
const DISPLAY_HOST_KEY = 'runaki_queue_display_audio_host_v1';

/* ============================================================================
 * 1. Exact Sorani Kurdish & Arabic Number-to-Words Converters
 * ========================================================================== */
const KU_ONES = [
  '',
  'یەک',
  'دوو',
  'سێ',
  'چوار',
  'پێنج',
  'شەش',
  'حەوت',
  'هەشت',
  'نۆ',
  'دە',
  'یازدە',
  'دوانزە',
  'سیانزە',
  'چواردە',
  'پازدە',
  'شانزە',
  'حەڤدە',
  'هەژدە',
  'نۆزدە',
];

const KU_TENS = {
  2: 'بیست',
  3: 'سی',
  4: 'چل',
  5: 'پەنجا',
  6: 'شەست',
  7: 'حەفتا',
  8: 'هەشتا',
  9: 'نەوەد',
};

function kuUnder1000(n) {
  const parts = [];
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h > 0) parts.push(h === 1 ? 'سەد' : `${KU_ONES[h]} سەد`);
  if (r > 0) {
    if (r < 20) parts.push(KU_ONES[r]);
    else {
      const t = Math.floor(r / 10);
      const o = r % 10;
      parts.push(o > 0 ? `${KU_TENS[t]} و ${KU_ONES[o]}` : KU_TENS[t]);
    }
  }
  return parts.join(' و ');
}

export function numberToKurdishWords(input) {
  let num = Math.round(Number(input) || 0);
  if (num <= 0) return 'سفر';
  const out = [];
  if (num >= 1000) {
    const th = Math.floor(num / 1000);
    num %= 1000;
    out.push(th === 1 ? 'هەزار' : `${kuUnder1000(th)} هەزار`);
  }
  if (num > 0) out.push(kuUnder1000(num));
  return out.join(' و ');
}

const AR_ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const AR_TENS = {
  2: 'عشرون',
  3: 'ثلاثون',
  4: 'أربعون',
  5: 'خمسون',
  6: 'ستون',
  7: 'سبعون',
  8: 'ثمانون',
  9: 'تسعون',
};

const AR_HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function arUnder1000(n) {
  const parts = [];
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h > 0) parts.push(AR_HUNDREDS[h]);
  if (r > 0) {
    if (r < 20) parts.push(AR_ONES[r]);
    else {
      const t = Math.floor(r / 10);
      const o = r % 10;
      parts.push(o > 0 ? `${AR_ONES[o]} و${AR_TENS[t]}` : AR_TENS[t]);
    }
  }
  return parts.join(' و');
}

export function numberToArabicWords(input) {
  let num = Math.round(Number(input) || 0);
  if (num <= 0) return 'صفر';
  const out = [];
  if (num >= 1000) {
    const th = Math.floor(num / 1000);
    num %= 1000;
    if (th === 1) out.push('ألف');
    else if (th === 2) out.push('ألفان');
    else out.push(`${arUnder1000(th)} آلاف`);
  }
  if (num > 0) out.push(arUnder1000(num));
  return out.join(' و');
}

const LETTER_KU = {
  A: 'ئەی',
  B: 'بی',
  C: 'سی',
  D: 'دی',
  E: 'ئی',
  F: 'ئێف',
  G: 'جی',
  H: 'ئێچ',
  I: 'ئای',
  J: 'جەی',
  K: 'کەی',
  L: 'ئێڵ',
  M: 'ئێم',
  N: 'ئێن',
  O: 'ئۆ',
  P: 'پی',
  Q: 'کیو',
  R: 'ئار',
  S: 'ئێس',
  T: 'تی',
  U: 'یو',
  V: 'ڤی',
  W: 'دەبڵیو',
  X: 'ئێکس',
  Y: 'وای',
  Z: 'زێد',
};

const LETTER_AR = {
  A: 'إيه',
  B: 'بي',
  C: 'سي',
  D: 'دي',
  E: 'إي',
  F: 'إف',
  G: 'جي',
  H: 'إتش',
  I: 'آي',
  J: 'جيه',
  K: 'كيه',
  L: 'إل',
  M: 'إم',
  N: 'إن',
  O: 'أو',
  P: 'بي',
  Q: 'كيو',
  R: 'آر',
  S: 'إس',
  T: 'تي',
  U: 'يو',
  V: 'في',
  W: 'دبليو',
  X: 'إكس',
  Y: 'واي',
  Z: 'زيد',
};

function spellPrefix(prefix, map) {
  const clean = String(prefix || '').trim().toUpperCase();
  if (!clean) return '';
  return clean
    .split('')
    .map((ch) => map[ch] || ch)
    .join(' ');
}

/**
 * Adapts Sorani Kurdish script for Persian or Arabic TTS engines when no native `ckb` voice
 * is installed on the OS, preserving authentic Kurdish pronunciation of words & numbers.
 */
function adaptKurdishTextForVoice(soraniText, voiceLang) {
  const lang = String(voiceLang || '').toLowerCase();
  if (lang.startsWith('ckb') || lang.startsWith('ku')) {
    return soraniText;
  }
  if (lang.startsWith('fa')) {
    // Persian natively supports پ چ ژ گ; map Sorani-specific vowels/letters for crisp reading
    return soraniText
      .replace(/ڕ/g, 'ر')
      .replace(/ڵ/g, 'ل')
      .replace(/ۆ/g, 'و')
      .replace(/ێ/g, 'ی')
      .replace(/ە/g, 'ه')
      .replace(/ڤ/g, 'و')
      .replace(/ک/g, 'ک');
  }
  // Arabic TTS fallback: keep Kurdish words intelligible using Arabic phonetic letters & vowels
  return soraniText
    .replace(/ژووری/g, 'جوري')
    .replace(/بلیت/g, 'بِليت')
    .replace(/بفەرموو/g, 'بَفَرمو')
    .replace(/تکایە/g, 'تِكايَه')
    .replace(/پێنج/g, 'بينج')
    .replace(/چوار/g, 'تشوار')
    .replace(/ژمارەی/g, 'جْمارَي')
    .replace(/پازدە/g, 'بازدَه')
    .replace(/چواردە/g, 'تشواردَه')
    .replace(/چل/g, 'تشِل')
    .replace(/پەنجا/g, 'بَنجا')
    .replace(/هەژدە/g, 'هَجدَه')
    .replace(/حەڤدە/g, 'حَفدَه')
    .replace(/ڕ/g, 'ر')
    .replace(/ڵ/g, 'ل')
    .replace(/ۆ/g, 'و')
    .replace(/ێ/g, 'ي')
    .replace(/ە/g, 'َ')
    .replace(/گ/g, 'ق')
    .replace(/پ/g, 'ب')
    .replace(/چ/g, 'تش')
    .replace(/ژ/g, 'ج')
    .replace(/ڤ/g, 'ف')
    .replace(/ک/g, 'ك')
    .replace(/ی/g, 'ي');
}

export function buildKurdishAnnouncement(ticket) {
  const prefixKu = spellPrefix(ticket.prefix, LETTER_KU);
  const seqWords = numberToKurdishWords(ticket.seqNo);
  const roomNum = parseInt(String(ticket.roomNo || '').replace(/[^0-9]/g, ''), 10);
  const roomPart =
    !isNaN(roomNum) && roomNum > 0
      ? `تکایە بفەرموو بۆ ژووری ${numberToKurdishWords(roomNum)}`
      : ticket.serviceName
      ? `تکایە بفەرموو بۆ ${ticket.serviceName}`
      : '';
  return `بەڕێز، ژمارەی بلیت، ${prefixKu ? `${prefixKu}، ` : ''}${seqWords}، ${roomPart}`.trim();
}

export function buildArabicAnnouncement(ticket) {
  const prefixAr = spellPrefix(ticket.prefix, LETTER_AR);
  const seqWords = numberToArabicWords(ticket.seqNo);
  const roomNum = parseInt(String(ticket.roomNo || '').replace(/[^0-9]/g, ''), 10);
  const roomPart =
    !isNaN(roomNum) && roomNum > 0
      ? `يرجى التوجه إلى الغرفة رقم ${numberToArabicWords(roomNum)}`
      : 'يرجى التوجه إلى الشباك';
  return `تذكرة رقم، ${prefixAr ? `${prefixAr}، ` : ''}${seqWords}، ${roomPart}`.trim();
}

/* ============================================================================
 * 2. Voice Preferences & Available OS Voice Discovery
 * ========================================================================== */
const DEFAULT_VOICE_PREFS = {
  mode: 'both', // 'both' (کوردی پاشان عەرەبی) | 'ku' | 'ar' | 'off'
  engine: 'auto', // 'auto' (Human Clips -> AI -> Browser) | 'studio' | 'ai' | 'browser'
  chimeEnabled: true,
  rate: 0.92,
  kuVoiceURI: 'auto',
  arVoiceURI: 'auto',
  aiProvider: 'elevenlabs', // 'elevenlabs' | 'openai'
  aiApiKey: '',
  aiForArabic: true,
  elevenVoiceId: ELEVENLABS_PRESET_VOICES[0].id,
  openaiVoice: 'coral',
};

function loadVoicePrefs() {
  try {
    const raw = localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_VOICE_PREFS };
    return { ...DEFAULT_VOICE_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

let voicePrefs = loadVoicePrefs();
const prefsListeners = new Set();

export function getVoicePrefs() {
  return voicePrefs;
}

export function setVoicePrefs(patch) {
  voicePrefs = { ...voicePrefs, ...patch };
  try {
    localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(voicePrefs));
  } catch {
    /* ignore */
  }
  for (const fn of prefsListeners) {
    try {
      fn(voicePrefs);
    } catch {
      /* ignore */
    }
  }
}

export function subscribeVoicePrefs(fn) {
  prefsListeners.add(fn);
  fn(voicePrefs);
  return () => prefsListeners.delete(fn);
}

export function listAvailableVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices() || [];
}

function pickBestKurdishVoice(voices) {
  if (voicePrefs.kuVoiceURI && voicePrefs.kuVoiceURI !== 'auto') {
    const chosen = voices.find((v) => v.voiceURI === voicePrefs.kuVoiceURI);
    if (chosen) return chosen;
  }
  // Prefer Online/Natural neural voices (e.g. Microsoft Edge Neural) before legacy robotic voices
  const isNeural = (v) => /natural|online|neural|google/i.test(v.name || '');
  return (
    voices.find((v) => /^(ckb|ku)/i.test(v.lang)) ||
    voices.find((v) => /^fa/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^fa/i.test(v.lang)) ||
    voices.find((v) => /^ar-iq/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar-iq/i.test(v.lang)) ||
    voices.find((v) => /^ar-sa/i.test(v.lang)) ||
    voices.find((v) => /^ar/i.test(v.lang)) ||
    null
  );
}

function pickBestArabicVoice(voices) {
  if (voicePrefs.arVoiceURI && voicePrefs.arVoiceURI !== 'auto') {
    const chosen = voices.find((v) => v.voiceURI === voicePrefs.arVoiceURI);
    if (chosen) return chosen;
  }
  const isNeural = (v) => /natural|online|neural|google/i.test(v.name || '');
  return (
    voices.find((v) => /^ar-iq/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar-sa/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar-ae/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar/i.test(v.lang) && isNeural(v)) ||
    voices.find((v) => /^ar-iq/i.test(v.lang)) ||
    voices.find((v) => /^ar-sa/i.test(v.lang)) ||
    voices.find((v) => /^ar-ae/i.test(v.lang)) ||
    voices.find((v) => /^ar-eg/i.test(v.lang)) ||
    voices.find((v) => /^ar/i.test(v.lang)) ||
    null
  );
}

/* ============================================================================
 * 3. Display Audio Host Heartbeat (prevents double echo when TV & Admin open)
 * ========================================================================== */
export function registerDisplayAudioHost() {
  const beat = () => {
    try {
      localStorage.setItem(DISPLAY_HOST_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
  };
  beat();
  const id = setInterval(beat, 3000);
  const cleanup = () => {
    clearInterval(id);
    try {
      localStorage.removeItem(DISPLAY_HOST_KEY);
    } catch {
      /* ignore */
    }
  };
  window.addEventListener('beforeunload', cleanup);
  return () => {
    window.removeEventListener('beforeunload', cleanup);
    cleanup();
  };
}

export function isDisplayAudioHostActive() {
  try {
    const ts = Number(localStorage.getItem(DISPLAY_HOST_KEY) || 0);
    return ts > 0 && Date.now() - ts < 7000;
  } catch {
    return false;
  }
}

/* ============================================================================
 * 4. Strict Serialized FIFO Anti-Overlap Audio Queue
 * ========================================================================== */
const audioQueue = [];
let processing = false;
let queueState = {
  speaking: false,
  currentTicketCode: '',
  currentLangLabel: '',
  pendingCount: 0,
};
const queueStateListeners = new Set();

function emitQueueState(patch) {
  queueState = { ...queueState, ...patch, pendingCount: audioQueue.length };
  for (const fn of queueStateListeners) {
    try {
      fn(queueState);
    } catch {
      /* ignore */
    }
  }
}

export function getVoiceQueueState() {
  return queueState;
}

export function subscribeVoiceQueueState(fn) {
  queueStateListeners.add(fn);
  fn(queueState);
  return () => queueStateListeners.delete(fn);
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function speakUtteranceAsync(text, voice, fallbackLang, rate) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      clearInterval(keepAlive);
      resolve();
    };

    const utter = new SpeechSynthesisUtterance(text);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = fallbackLang;
    }
    utter.rate = Math.max(0.7, Math.min(1.2, Number(rate) || 0.92));
    utter.pitch = 1.0;
    utter.volume = 1.0;
    utter.onend = finish;
    utter.onerror = finish;

    // Chrome bug guard: resume speechSynthesis periodically + hard timeout so queue NEVER freezes
    const keepAlive = setInterval(() => {
      try {
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch {
        /* ignore */
      }
    }, 3500);

    const watchdog = setTimeout(() => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
      finish();
    }, 14000);

    try {
      window.speechSynthesis.speak(utter);
    } catch {
      finish();
    }
  });
}

async function processAudioQueue() {
  if (processing) return;
  processing = true;

  try {
    while (audioQueue.length > 0) {
      const item = audioQueue.shift();
      if (!item || !item.ticket) continue;

      const prefs = getVoicePrefs();
      const mode = item.forceMode || prefs.mode;
      const playChime = item.chime !== undefined ? item.chime : prefs.chimeEnabled;
      const ticket = item.ticket;

      const voices = listAvailableVoices();
      const engine = prefs.engine || 'auto';
      const hasAiKey = Boolean(String(prefs.aiApiKey || '').trim());
      const rawKu = mode === 'both' || mode === 'ku' ? buildKurdishAnnouncement(ticket) : '';

      // Prefetch seamless full-sentence native Sorani Kurdish IN PARALLEL while the ding-dong chime rings!
      let hasCustomHumanKu = false;
      let nativeKuPrefetchPromise = null;
      if (rawKu && (engine === 'auto' || engine === 'studio')) {
        hasCustomHumanKu = await hasCustomHumanKurdishClipsForTicket(ticket).catch(() => false);
        if (!hasCustomHumanKu) {
          nativeKuPrefetchPromise = prefetchNativeKurdishSentence(rawKu, 4500);
        }
      }

      // 1. Play Ding-Dong Chime and WAIT until it finishes completely (1080ms > 1.01s tail = zero overlap!)
      if (playChime) {
        emitQueueState({
          speaking: true,
          currentTicketCode: ticket.ticketCode,
          currentLangLabel: 'زەنگ',
        });
        playQueueChime();
        await waitMs(1080);
      }

      if (mode === 'off') {
        await waitMs(250);
        continue;
      }

      // 2. FIRST: Sorani Kurdish announcement
      //    Priority 1: User's own Custom Human Mic Clips (if recorded in Voice Studio)
      //    Priority 2: Seamless Full-Sentence Native Sorani Kurdish Neural (zero stitch seams, cached in IndexedDB!)
      //    Priority 3: Offline Bundled Sorani Studio Pack (/audio/ku/*.wav — adaptive DSP, zero glitch!)
      //    Priority 4: Cloud AI (ElevenLabs/OpenAI) -> Browser TTS
      if (mode === 'both' || mode === 'ku') {
        let playedKu = false;

        if (engine === 'auto' || engine === 'studio') {
          if (hasCustomHumanKu) {
            emitQueueState({
              speaking: true,
              currentTicketCode: ticket.ticketCode,
              currentLangLabel: 'کوردی · دەنگی خۆت',
            });
            playedKu = await playStudioKurdishTicket(ticket);
          }

          if (!playedKu) {
            emitQueueState({
              speaking: true,
              currentTicketCode: ticket.ticketCode,
              currentLangLabel: 'کوردی · سروشتی',
            });
            playedKu = await playNativeKurdishSentence(rawKu, nativeKuPrefetchPromise);
          }

          if (!playedKu) {
            emitQueueState({
              speaking: true,
              currentTicketCode: ticket.ticketCode,
              currentLangLabel: 'کوردی · ئۆفلاین',
            });
            playedKu = await playStudioKurdishTicket(ticket);
          }
        }

        if (!playedKu && hasAiKey && engine !== 'browser') {
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'کوردی · AI',
          });
          playedKu = await playAiNeuralSpeech(rawKu, 'ku', prefs);
        }

        if (!playedKu) {
          const kuVoice = pickBestKurdishVoice(voices);
          const spokenKu = adaptKurdishTextForVoice(rawKu, kuVoice?.lang || 'ar-IQ');
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'کوردی',
          });
          await speakUtteranceAsync(spokenKu, kuVoice, kuVoice?.lang || 'fa-IR', prefs.rate);
        }
      }

      // Clean natural breath pause between Kurdish & Arabic
      if (mode === 'both') {
        await waitMs(380);
      }

      // 3. SECOND: Arabic announcement (Bundled Iraqi Neural Pack -> AI Neural -> Browser TTS)
      if (mode === 'both' || mode === 'ar') {
        const arText = buildArabicAnnouncement(ticket);
        let playedAr = false;

        if (engine === 'ai' && hasAiKey && prefs.aiForArabic !== false) {
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'عەرەبی · AI',
          });
          playedAr = await playAiNeuralSpeech(arText, 'ar', prefs);
        }

        if (!playedAr && (engine === 'auto' || engine === 'studio')) {
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'عەرەبی · ستۆدیۆ',
          });
          playedAr = await playStudioArabicTicket(ticket);
        }

        if (!playedAr && hasAiKey && prefs.aiForArabic !== false && engine !== 'browser') {
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'عەرەبی · AI',
          });
          playedAr = await playAiNeuralSpeech(arText, 'ar', prefs);
        }

        if (!playedAr) {
          const arVoice = pickBestArabicVoice(voices);
          emitQueueState({
            speaking: true,
            currentTicketCode: ticket.ticketCode,
            currentLangLabel: 'عەرەبی',
          });
          await speakUtteranceAsync(arText, arVoice, arVoice?.lang || 'ar-IQ', prefs.rate);
        }
      }

      // 4. Clean separation pause before next room/ticket in queue
      if (audioQueue.length > 0) {
        await waitMs(550);
      }
    }
  } finally {
    processing = false;
    emitQueueState({
      speaking: false,
      currentTicketCode: '',
      currentLangLabel: '',
    });
  }
}

/**
 * Enqueues a ticket call into the strict FIFO voice queue.
 * Multiple rapid calls across rooms NEVER overlap or interrupt each other!
 */
export function enqueueTicketAnnouncement(ticket, options = {}) {
  if (!ticket) return;
  const prefs = getVoicePrefs();
  if (!options.forceMode && prefs.mode === 'off' && !prefs.chimeEnabled) return;

  // Prevent double-echo if the dedicated TV Display tab is already speaking on this same PC
  if (options.skipIfDisplayOpen && isDisplayAudioHostActive()) {
    return;
  }

  const dedupeKey = `${ticket.id || ticket.ticketCode}:${ticket.calledAtMs || 0}:${ticket.recallCount || 0}`;
  if (audioQueue.some((q) => q.dedupeKey === dedupeKey)) {
    return;
  }

  // Cap queue at 12 pending calls so runaway testing doesn't build a 10-minute backlog
  if (audioQueue.length >= 12) {
    audioQueue.shift();
  }

  audioQueue.push({
    ticket,
    dedupeKey,
    chime: options.chime,
    forceMode: options.forceMode,
  });
  emitQueueState({});
  void processAudioQueue();
}

export function clearAnnouncementQueue() {
  audioQueue.length = 0;
  stopActiveStudioAudio();
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    /* ignore */
  }
  emitQueueState({
    speaking: false,
    currentTicketCode: '',
    currentLangLabel: '',
  });
}

export function testBilingualAnnouncement(sampleTicket = null) {
  const t = sampleTicket || {
    id: `test-${Date.now()}`,
    prefix: 'A',
    seqNo: 509,
    ticketCode: 'A - 509',
    roomNo: '18',
    serviceName: 'بەرپرسی تەکنیک',
    calledAtMs: Date.now(),
    recallCount: 0,
  };
  enqueueTicketAnnouncement(t, { chime: true });
}
