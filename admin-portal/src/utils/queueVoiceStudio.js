/* ============================================================================
 * Runaki Kurdish Voice Studio Engine
 * 1) IndexedDB permanent storage for Human Kurdish Voice Clips + AI TTS Cache
 * 2) Web Audio API automatic silence trimmer + gapless crossfade stitcher
 * 3) ElevenLabs (Multilingual v2) & OpenAI (gpt-4o-mini-tts) Neural Kurdish TTS
 * 4) Full Voice Pack Export / Import (.json) to share across PCs & TVs
 * ========================================================================== */

const DB_NAME = 'runaki_voice_studio_db_v1';
const DB_VERSION = 1;
const STORE_CLIPS = 'clips';
const STORE_AI_CACHE = 'ai_cache';

export const STUDIO_CLIP_DEFS = [
  // Phrases (group: phrases)
  { key: 'intro', group: 'phrases', label: 'بەڕێز، ژمارەی بلیت', hint: 'سەرەتای بانگهێشت' },
  { key: 'room', group: 'phrases', label: 'تکایە بفەرموو بۆ ژووری', hint: 'ناوەڕاستی ڕستە' },
  { key: 'and', group: 'phrases', label: 'و', hint: 'پەیوەندیی نێوان ژمارەکان (وەک: سەد «و» پێنج)' },

  // Letters (group: letters)
  { key: 'L_A', group: 'letters', label: 'ئەی', hint: 'پیتی A' },
  { key: 'L_B', group: 'letters', label: 'بی', hint: 'پیتی B' },
  { key: 'L_C', group: 'letters', label: 'سی', hint: 'پیتی C' },
  { key: 'L_D', group: 'letters', label: 'دی', hint: 'پیتی D' },
  { key: 'L_E', group: 'letters', label: 'ئی', hint: 'پیتی E' },
  { key: 'L_F', group: 'letters', label: 'ئێف', hint: 'پیتی F' },

  // 1 - 19 (group: ones)
  { key: 'N_1', group: 'ones', label: 'یەک', hint: '1' },
  { key: 'N_2', group: 'ones', label: 'دوو', hint: '2' },
  { key: 'N_3', group: 'ones', label: 'سێ', hint: '3' },
  { key: 'N_4', group: 'ones', label: 'چوار', hint: '4' },
  { key: 'N_5', group: 'ones', label: 'پێنج', hint: '5' },
  { key: 'N_6', group: 'ones', label: 'شەش', hint: '6' },
  { key: 'N_7', group: 'ones', label: 'حەوت', hint: '7' },
  { key: 'N_8', group: 'ones', label: 'هەشت', hint: '8' },
  { key: 'N_9', group: 'ones', label: 'نۆ', hint: '9' },
  { key: 'N_10', group: 'ones', label: 'دە', hint: '10' },
  { key: 'N_11', group: 'ones', label: 'یازدە', hint: '11' },
  { key: 'N_12', group: 'ones', label: 'دوانزە', hint: '12' },
  { key: 'N_13', group: 'ones', label: 'سیانزە', hint: '13' },
  { key: 'N_14', group: 'ones', label: 'چواردە', hint: '14' },
  { key: 'N_15', group: 'ones', label: 'پازدە', hint: '15' },
  { key: 'N_16', group: 'ones', label: 'شانزە', hint: '16' },
  { key: 'N_17', group: 'ones', label: 'حەڤدە', hint: '17' },
  { key: 'N_18', group: 'ones', label: 'هەژدە', hint: '18' },
  { key: 'N_19', group: 'ones', label: 'نۆزدە', hint: '19' },

  // 20 - 90 (group: tens)
  { key: 'N_20', group: 'tens', label: 'بیست', hint: '20' },
  { key: 'N_30', group: 'tens', label: 'سی', hint: '30' },
  { key: 'N_40', group: 'tens', label: 'چل', hint: '40' },
  { key: 'N_50', group: 'tens', label: 'پەنجا', hint: '50' },
  { key: 'N_60', group: 'tens', label: 'شەست', hint: '60' },
  { key: 'N_70', group: 'tens', label: 'حەفتا', hint: '70' },
  { key: 'N_80', group: 'tens', label: 'هەشتا', hint: '80' },
  { key: 'N_90', group: 'tens', label: 'نەوەد', hint: '90' },

  // 100 - 1000 (group: hundreds)
  { key: 'N_100', group: 'hundreds', label: 'سەد', hint: '100' },
  { key: 'N_200', group: 'hundreds', label: 'دوو سەد', hint: '200' },
  { key: 'N_300', group: 'hundreds', label: 'سێ سەد', hint: '300' },
  { key: 'N_400', group: 'hundreds', label: 'چوار سەد', hint: '400' },
  { key: 'N_500', group: 'hundreds', label: 'پێنج سەد', hint: '500' },
  { key: 'N_600', group: 'hundreds', label: 'شەش سەد', hint: '600' },
  { key: 'N_700', group: 'hundreds', label: 'حەوت سەد', hint: '700' },
  { key: 'N_800', group: 'hundreds', label: 'هەشت سەد', hint: '800' },
  { key: 'N_900', group: 'hundreds', label: 'نۆ سەد', hint: '900' },
  { key: 'N_1000', group: 'hundreds', label: 'هەزار', hint: '1000' },
];

export const ELEVENLABS_PRESET_VOICES = [
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (دەنگی ئافرەت — گەرم و ڕوون)' },
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (دەنگی ئافرەت — فەرمی و ئارام)' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (دەنگی پیاو — قووڵ و فەرمی)' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George (دەنگی پیاو — نەرم و ڕوون)' },
];

export const OPENAI_PRESET_VOICES = [
  { id: 'coral', name: 'Coral (ئافرەت — زۆر سروشتی)' },
  { id: 'nova', name: 'Nova (ئافرەت — ڕوون و چالاک)' },
  { id: 'sage', name: 'Sage (ئارام و فەرمی)' },
  { id: 'onyx', name: 'Onyx (پیاو — قووڵ و فەرمی)' },
  { id: 'alloy', name: 'Alloy (هاوسەنگ)' },
];

/* ============================================================================
 * IndexedDB Helpers
 * ========================================================================== */
function openStudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CLIPS)) {
        db.createObjectStore(STORE_CLIPS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_AI_CACHE)) {
        db.createObjectStore(STORE_AI_CACHE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAll(storeName) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbClear(storeName) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToArrayBuffer(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/* ============================================================================
 * Public Human Voice Pack API
 * ========================================================================== */
export async function listStudioClips() {
  try {
    return await idbGetAll(STORE_CLIPS);
  } catch {
    return [];
  }
}

export async function saveStudioClip(key, blob) {
  const dataUrl = await blobToDataUrl(blob);
  const entry = {
    key,
    dataUrl,
    mimeType: blob.type || 'audio/webm',
    updatedAt: Date.now(),
  };
  await idbPut(STORE_CLIPS, entry);
  return entry;
}

export async function deleteStudioClip(key) {
  await idbDelete(STORE_CLIPS, key);
}

export async function clearAllStudioClips() {
  await idbClear(STORE_CLIPS);
}

export async function clearAiAudioCache() {
  await idbClear(STORE_AI_CACHE);
}

export async function exportVoicePackJson() {
  const clips = await listStudioClips();
  const payload = {
    format: 'runaki-kurdish-voice-pack-v1',
    exportedAt: new Date().toISOString(),
    count: clips.length,
    clips,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `runaki-kurdish-voice-pack-${clips.length}-clips.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return clips.length;
}

export async function importVoicePackJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const list = Array.isArray(parsed?.clips) ? parsed.clips : [];
  let imported = 0;
  for (const c of list) {
    if (c && typeof c.key === 'string' && typeof c.dataUrl === 'string' && c.dataUrl.startsWith('data:')) {
      await idbPut(STORE_CLIPS, {
        key: c.key,
        dataUrl: c.dataUrl,
        mimeType: c.mimeType || 'audio/mpeg',
        updatedAt: Date.now(),
      });
      imported++;
    }
  }
  return imported;
}

/* ============================================================================
 * Exact Kurdish Number -> Modular Clip Sequence Decomposer
 * ========================================================================== */
export function decomposeKurdishNumberClips(input) {
  let n = Math.round(Number(input) || 0);
  if (n <= 0) return [];
  const keys = [];

  if (n >= 1000) {
    const th = Math.floor(n / 1000);
    n %= 1000;
    if (th > 1) keys.push(...decomposeKurdishNumberClips(th));
    keys.push('N_1000');
    if (n > 0) keys.push('and');
  }

  if (n >= 100) {
    const h = Math.floor(n / 100) * 100;
    n %= 100;
    keys.push(`N_${h}`);
    if (n > 0) keys.push('and');
  }

  if (n > 0) {
    if (n < 20) {
      keys.push(`N_${n}`);
    } else {
      const t = Math.floor(n / 10) * 10;
      const o = n % 10;
      keys.push(`N_${t}`);
      if (o > 0) {
        keys.push('and');
        keys.push(`N_${o}`);
      }
    }
  }
  return keys;
}

export function decomposeTicketToStudioClipKeys(ticket) {
  const keys = ['intro'];
  const prefix = String(ticket.prefix || '').trim().toUpperCase();
  if (prefix && /^[A-Z]$/.test(prefix)) {
    keys.push(`L_${prefix}`);
  }
  keys.push(...decomposeKurdishNumberClips(ticket.seqNo));

  const roomNum = parseInt(String(ticket.roomNo || '').replace(/[^0-9]/g, ''), 10);
  if (!isNaN(roomNum) && roomNum > 0) {
    keys.push('room');
    keys.push(...decomposeKurdishNumberClips(roomNum));
  }
  return keys;
}

/**
 * Exact Arabic grammatical number -> clip decomposition (e.g. 25 -> خمسة و عشرون = N_5, and, N_20).
 */
export function decomposeArabicNumberClips(input) {
  let n = Math.round(Number(input) || 0);
  if (n <= 0) return [];
  const keys = [];

  if (n >= 1000) {
    const th = Math.floor(n / 1000);
    n %= 1000;
    if (th > 1) keys.push(...decomposeArabicNumberClips(th));
    keys.push('N_1000');
    if (n > 0) keys.push('and');
  }

  if (n >= 100) {
    const h = Math.floor(n / 100) * 100;
    n %= 100;
    keys.push(`N_${h}`);
    if (n > 0) keys.push('and');
  }

  if (n > 0) {
    if (n < 20) {
      keys.push(`N_${n}`);
    } else {
      const t = Math.floor(n / 10) * 10;
      const o = n % 10;
      if (o > 0) {
        keys.push(`N_${o}`);
        keys.push('and');
        keys.push(`N_${t}`);
      } else {
        keys.push(`N_${t}`);
      }
    }
  }
  return keys;
}

export function decomposeTicketToArabicClipKeys(ticket) {
  const keys = ['intro'];
  const prefix = String(ticket.prefix || '').trim().toUpperCase();
  if (prefix && /^[A-F]$/.test(prefix)) {
    keys.push(`L_${prefix}`);
  }
  keys.push(...decomposeArabicNumberClips(ticket.seqNo));

  const roomNum = parseInt(String(ticket.roomNo || '').replace(/[^0-9]/g, ''), 10);
  if (!isNaN(roomNum) && roomNum > 0) {
    keys.push('room');
    keys.push(...decomposeArabicNumberClips(roomNum));
  }
  return keys;
}

// In-memory raw ArrayBuffer cache for bundled `/audio/ku/*.wav` & `/audio/ar/*.mp3`
const bundledArrayBufferCache = new Map();

async function fetchBundledClipBuffer(lang, key) {
  const ext = lang === 'ku' ? 'wav' : 'mp3';
  const url = `/audio/${lang}/${key}.${ext}`;
  if (bundledArrayBufferCache.has(url)) {
    return bundledArrayBufferCache.get(url).slice(0);
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/html')) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 600) return null;
    bundledArrayBufferCache.set(url, buf);
    return buf.slice(0);
  } catch {
    return null;
  }
}

/* ============================================================================
 * Shared Warm AudioContext + Studio DSP Single-Buffer Stitcher (Zero Glitches!)
 * ========================================================================== */
let sharedAudioCtx = null;
let activeSourceNode = null;
let activeFinishFn = null;

export async function getSharedAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    await sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function stopActiveStudioAudio() {
  try {
    if (activeSourceNode) {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
      activeSourceNode = null;
    }
  } catch {
    /* ignore */
  }
  if (activeFinishFn) {
    const fn = activeFinishFn;
    activeFinishFn = null;
    fn();
  }
}

/**
 * Adaptive noise-floor RMS trimmer (preserves soft Kurdish consonants like ت/پ/ک/س)
 * + soft peak normalization (-2.2dB ceiling = zero clipping)
 * + 20ms raised-cosine fade-in/out (zero clicks/pops).
 */
function processClipForStudio(ctx, buffer, targetPeak = 0.78) {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const len = ch0.length;

  let maxPeak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(ch0[i]);
    if (a > maxPeak) maxPeak = a;
  }
  if (maxPeak < 0.002) return buffer;

  // Estimate adaptive per-clip noise floor from first & last 120ms
  const edgeSamples = Math.min(Math.round(sr * 0.12), Math.floor(len / 4));
  let edgeSq = 0;
  for (let i = 0; i < edgeSamples; i++) {
    const a = ch0[i];
    const b = ch0[len - 1 - i];
    edgeSq += a * a + b * b;
  }
  const noiseFloor = edgeSamples > 0 ? Math.sqrt(edgeSq / (edgeSamples * 2)) : 0.002;
  const rmsThreshold = Math.min(0.026, Math.max(0.0085, noiseFloor * 3.8));

  const winSize = Math.max(64, Math.round(sr * 0.015));
  const step = Math.max(16, Math.round(winSize / 2));

  let start = 0;
  for (let i = 0; i + winSize <= len; i += step) {
    let sumSq = 0;
    for (let j = i; j < i + winSize; j++) {
      const s = ch0[j];
      sumSq += s * s;
    }
    if (Math.sqrt(sumSq / winSize) >= rmsThreshold) {
      start = i;
      break;
    }
  }

  let end = len - 1;
  for (let i = len - winSize; i >= start; i -= step) {
    let sumSq = 0;
    for (let j = i; j < i + winSize; j++) {
      const s = ch0[j];
      sumSq += s * s;
    }
    if (Math.sqrt(sumSq / winSize) >= rmsThreshold) {
      end = Math.min(len - 1, i + winSize);
      break;
    }
  }

  // Generous margins so soft Kurdish onset/offset consonants (ت / ب / پ) are never clipped
  const leadMargin = Math.round(sr * 0.055);
  const tailMargin = Math.round(sr * 0.075);
  start = Math.max(0, start - leadMargin);
  end = Math.min(len - 1, end + tailMargin);

  const outLen = Math.max(1, end - start + 1);
  const gainScale = maxPeak > 0 ? targetPeak / maxPeak : 1;
  const fadeSamples = Math.min(Math.round(sr * 0.02), Math.floor(outLen / 4));

  const out = ctx.createBuffer(1, outLen, sr);
  const dst = out.getChannelData(0);

  for (let i = 0; i < outLen; i++) {
    let sample = ch0[start + i] * gainScale;
    if (sample > 0.92) sample = 0.92;
    else if (sample < -0.92) sample = -0.92;
    dst[i] = sample;
  }

  // Smooth raised-cosine (Hann) fade-in & fade-out to guarantee zero boundary clicks
  for (let i = 0; i < fadeSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    dst[i] *= w;
    dst[outLen - 1 - i] *= w;
  }

  return out;
}

/**
 * Plays a single audio buffer cleanly through warm studio filtering (85Hz HPF + 6.8kHz LPF)
 * with a 45ms hardware lookahead so Windows WASAPI never stutters on start.
 */
async function playBufferWarm(ctx, buffer) {
  stopActiveStudioAudio();
  return new Promise((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 85;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 6800;

    src.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(ctx.destination);

    const lookahead = 0.045;
    const guardMs = Math.max(300, Math.round((buffer.duration + lookahead) * 1000) + 320);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (activeSourceNode === src) activeSourceNode = null;
      if (activeFinishFn === finish) activeFinishFn = null;
      try {
        src.disconnect();
        hpf.disconnect();
        lpf.disconnect();
      } catch {
        /* ignore */
      }
      resolve(true);
    };
    activeSourceNode = src;
    activeFinishFn = finish;
    const timer = setTimeout(finish, guardMs);
    src.onended = finish;
    src.start(ctx.currentTime + lookahead);
  });
}

export async function playDataUrlAudio(dataUrl) {
  const ctx = await getSharedAudioContext();
  if (!ctx) {
    return new Promise((resolve) => {
      const audio = new Audio(dataUrl);
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      audio.play().catch(() => resolve(false));
    });
  }

  try {
    const rawBuf = dataUrlToArrayBuffer(dataUrl);
    const decoded = await ctx.decodeAudioData(rawBuf);
    const clean = processClipForStudio(ctx, decoded, 0.8);
    // Add 60ms gentle pre-roll + 80ms tail pad
    const sr = clean.sampleRate;
    const pre = Math.round(sr * 0.06);
    const pad = Math.round(sr * 0.08);
    const wrapped = ctx.createBuffer(1, pre + clean.length + pad, sr);
    wrapped.getChannelData(0).set(clean.getChannelData(0), pre);
    return await playBufferWarm(ctx, wrapped);
  } catch {
    return false;
  }
}

/**
 * Offline-renders all clips into ONE SINGLE continuous AudioBuffer with positive natural spacing
 * and silent pre-roll/tail — completely eliminates Web Audio multi-source stutter & clipping!
 */
async function playStitchedAudioBuffers(requiredKeys, rawBufferMap, lang = 'ku') {
  const ctx = await getSharedAudioContext();
  if (!ctx) return false;

  try {
    const targetPeak = lang === 'ku' ? 0.78 : 0.78;
    const decodedMap = new Map();
    let sr = ctx.sampleRate;
    for (const [k, rawBuf] of rawBufferMap.entries()) {
      const buf = await ctx.decodeAudioData(rawBuf.slice(0));
      sr = buf.sampleRate;
      decodedMap.set(k, processClipForStudio(ctx, buf, targetPeak));
    }

    const preRoll = Math.round(sr * 0.08); // 80ms hardware wake-up silence
    const tailPad = Math.round(sr * 0.1);

    const segments = [];
    let totalSamples = preRoll;

    for (let i = 0; i < requiredKeys.length; i++) {
      const k = requiredKeys[i];
      const buf = decodedMap.get(k);
      if (!buf) continue;

      // Positive clean pauses only (ZERO negative overlap clipping!)
      const pauseSec =
        i === requiredKeys.length - 1
          ? 0
          : k === 'intro' || k === 'room'
          ? 0.1
          : k === 'and' || requiredKeys[i + 1] === 'and'
          ? 0.02
          : 0.055;
      const pauseSamples = Math.round(sr * pauseSec);
      segments.push({ data: buf.getChannelData(0), pauseSamples });
      totalSamples += buf.length + pauseSamples;
    }

    totalSamples += tailPad;
    if (segments.length === 0) return false;

    const merged = ctx.createBuffer(1, totalSamples, sr);
    const out = merged.getChannelData(0);
    let offset = preRoll;

    for (const seg of segments) {
      out.set(seg.data, offset);
      offset += seg.data.length + seg.pauseSamples;
    }

    return await playBufferWarm(ctx, merged);
  } catch (err) {
    console.warn('[VoiceStudio] Stitch playback failed:', err);
    return false;
  }
}

/**
 * Checks whether the user has recorded/uploaded custom human clips covering this ticket.
 */
export async function hasCustomHumanKurdishClipsForTicket(ticket) {
  const requiredKeys = decomposeTicketToStudioClipKeys(ticket);
  if (!requiredKeys.length) return false;
  const uniqueKeys = Array.from(new Set(requiredKeys));
  for (const k of uniqueKeys) {
    const rec = await idbGet(STORE_CLIPS, k).catch(() => null);
    if (!rec?.dataUrl) return false;
  }
  return true;
}

/**
 * Synthesizes ONE seamless, continuous native Sorani Kurdish broadcast sentence (ZERO stitching!)
 * via public Sorani Neural TTS, permanently cached in IndexedDB for instant 0ms replay.
 * Automatically aborts cleanly after `timeoutMs` so offline mode falls back immediately.
 */
const NATIVE_KU_TTS_URL = 'https://akam-ot-kurdish-tts.hf.space/gradio_api/call/synthesize';

export async function prefetchNativeKurdishSentence(soraniText, timeoutMs = 4500) {
  if (!soraniText) return null;
  const cacheKey = `native_ku_v1:${hashKey(soraniText)}`;

  try {
    const cached = await idbGet(STORE_AI_CACHE, cacheKey).catch(() => null);
    if (cached?.dataUrl) return cached.dataUrl;
  } catch {
    /* ignore */
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const postRes = await fetch(NATIVE_KU_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [soraniText, 'سۆرانی / Sorani'] }),
      signal: ctrl.signal,
    });
    if (!postRes.ok) return null;
    const { event_id: eventId } = await postRes.json();
    if (!eventId) return null;

    const sseRes = await fetch(`${NATIVE_KU_TTS_URL}/${encodeURIComponent(eventId)}`, {
      signal: ctrl.signal,
    });
    if (!sseRes.ok) return null;
    const sseText = await sseRes.text();
    const match = sseText.match(/"url":\s*"([^"]+)"/);
    if (!match) return null;

    const wavRes = await fetch(match[1], { signal: ctrl.signal });
    if (!wavRes.ok) return null;
    const blob = await wavRes.blob();
    if (!blob || blob.size < 2000) return null;

    const dataUrl = await blobToDataUrl(blob);
    idbPut(STORE_AI_CACHE, { key: cacheKey, dataUrl, createdAt: Date.now() }).catch(() => {});
    return dataUrl;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function playNativeKurdishSentence(soraniText, prefetchedPromise = null) {
  try {
    const dataUrl = prefetchedPromise
      ? await prefetchedPromise
      : await prefetchNativeKurdishSentence(soraniText, 4500);
    if (!dataUrl) return false;
    return await playDataUrlAudio(dataUrl);
  } catch {
    return false;
  }
}

/**
 * Plays authentic Sorani Kurdish announcement by stitching:
 * 1) User's custom mic-recorded/uploaded clip in IndexedDB (if present)
 * 2) Bundled native Sorani Kurdish Neural WAV pack (`/audio/ku/*.wav`) — 100% offline!
 */
export async function playStudioKurdishTicket(ticket) {
  const requiredKeys = decomposeTicketToStudioClipKeys(ticket);
  if (!requiredKeys.length) return false;

  const uniqueKeys = Array.from(new Set(requiredKeys));
  const rawBufferMap = new Map();

  for (const k of uniqueKeys) {
    const customRec = await idbGet(STORE_CLIPS, k).catch(() => null);
    if (customRec?.dataUrl) {
      rawBufferMap.set(k, dataUrlToArrayBuffer(customRec.dataUrl));
      continue;
    }
    const bundled = await fetchBundledClipBuffer('ku', k);
    if (bundled) {
      rawBufferMap.set(k, bundled);
      continue;
    }
    return false;
  }

  return playStitchedAudioBuffers(requiredKeys, rawBufferMap, 'ku');
}

/**
 * Plays authentic Iraqi Arabic Female Neural (`ar-IQ-RanaNeural`) announcement from
 * bundled `/audio/ar/*.mp3` — 100% offline & broadcast quality!
 */
export async function playStudioArabicTicket(ticket) {
  const requiredKeys = decomposeTicketToArabicClipKeys(ticket);
  if (!requiredKeys.length) return false;

  const uniqueKeys = Array.from(new Set(requiredKeys));
  const rawBufferMap = new Map();

  for (const k of uniqueKeys) {
    const bundled = await fetchBundledClipBuffer('ar', k);
    if (!bundled) return false;
    rawBufferMap.set(k, bundled);
  }

  return playStitchedAudioBuffers(requiredKeys, rawBufferMap, 'ar');
}

/* ============================================================================
 * Cloud AI Neural Kurdish & Arabic TTS (ElevenLabs v2 & OpenAI gpt-4o-mini-tts)
 * Permanently cached in IndexedDB so each phrase/ticket is paid ONCE only!
 * ========================================================================== */
function hashKey(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export async function synthesizeAiSpeechBlob(text, lang, prefs) {
  const apiKey = String(prefs.aiApiKey || '').trim();
  if (!apiKey) throw new Error('تکایە API Key بنووسە');
  const provider = prefs.aiProvider || 'elevenlabs';

  if (provider === 'openai') {
    const voice = prefs.openaiVoice || 'coral';
    const instructions =
      lang === 'ku'
        ? 'Speak in clear, warm, natural Sorani Central Kurdish (کوردی سۆرانی) like a calm, polite VIP reception announcer. Pronounce Kurdish words naturally and clearly.'
        : 'Speak in clear, formal Iraqi/Modern Standard Arabic like an official reception announcer.';

    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: text,
        instructions,
        response_format: 'mp3',
      }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`OpenAI TTS Error (${res.status}): ${errTxt.slice(0, 140)}`);
    }
    return await res.blob();
  }

  // ElevenLabs Multilingual v2 (super natural Sorani Kurdish & Arabic!)
  const voiceId = String(prefs.elevenVoiceId || ELEVENLABS_PRESET_VOICES[0].id).trim();
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.62,
          similarity_boost: 0.78,
          style: 0.15,
          use_speaker_boost: true,
        },
      }),
    }
  );
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`ElevenLabs Error (${res.status}): ${errTxt.slice(0, 140)}`);
  }
  return await res.blob();
}

export async function playAiNeuralSpeech(text, lang, prefs) {
  const apiKey = String(prefs?.aiApiKey || '').trim();
  if (!apiKey || !text) return false;

  const provider = prefs.aiProvider || 'elevenlabs';
  const voiceId = provider === 'openai' ? prefs.openaiVoice || 'coral' : prefs.elevenVoiceId || 'default';
  const cacheKey = `${provider}:${voiceId}:${lang}:${hashKey(text)}`;

  try {
    const cached = await idbGet(STORE_AI_CACHE, cacheKey);
    if (cached?.dataUrl) {
      return await playDataUrlAudio(cached.dataUrl);
    }

    const blob = await synthesizeAiSpeechBlob(text, lang, prefs);
    const dataUrl = await blobToDataUrl(blob);
    await idbPut(STORE_AI_CACHE, { key: cacheKey, dataUrl, createdAt: Date.now() });
    return await playDataUrlAudio(dataUrl);
  } catch (err) {
    console.warn('[AI-TTS] Fallback to browser TTS:', err?.message || err);
    return false;
  }
}

/**
 * Generates ALL missing modular Sorani Kurdish clips via AI (ElevenLabs/OpenAI) into IndexedDB
 * so the system can run 100% OFFLINE forever afterward!
 */
export async function generateFullKurdishPackWithAi(prefs, onProgress) {
  const existing = await listStudioClips();
  const existingKeys = new Set(existing.map((c) => c.key));
  const targets = STUDIO_CLIP_DEFS.filter((d) => !existingKeys.has(d.key));

  let done = 0;
  for (const def of targets) {
    if (onProgress) onProgress({ current: done + 1, total: targets.length, label: def.label });
    const blob = await synthesizeAiSpeechBlob(def.label, 'ku', prefs);
    await saveStudioClip(def.key, blob);
    done++;
  }
  return done;
}
