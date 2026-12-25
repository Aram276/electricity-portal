import { toLatinDigits } from './dateUtils.js';

/* ============================================================================
 * Runaki Ultra-Smart Search Engine (v2)
 * Unified across ALL Admin Portal & Citizen Search bars:
 *  - Bidirectional Sorani Kurdish <-> Arabic name bridge
 *    (e.g. "محەمەد" <-> "محمد", "ئەحمەد" <-> "احمد", "عەبدوڵا" <-> "عبدالله",
 *     "مستەفا" <-> "مصطفى", "عوسمان" <-> "عثمان", "عەبدولباقی" <-> "عبدالباقي")
 *  - Any-order multi-word name matching ("محمد ياسين" matches "محمد عبدالباقي ياسين")
 *  - Typo-tolerant Damerau-Levenshtein matching for names, phones & account IDs
 *  - Multi-phone extraction (phoneNumber + altPhone + receiverPhone + phones in notes)
 *  - Multi-account extraction (strips dashes/spaces/leading zeros, supports suffixes)
 *  - Mixed multi-field queries (e.g. "محمد 8698" = name + phone suffix!)
 *  - Smart query intent auto-detection + recent searches helper
 * ========================================================================== */

const RECENT_SEARCHES_KEY = 'runaki_admin_recent_searches_v1';

/** Strip WhatsApp/Office invisible bidi control characters & tatweel/diacritics */
export function stripInvisibleChars(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '');
}

/**
 * Primary Kurdish + Arabic normalizer (keeps meaningful structure, folds script variants).
 * CRITICAL FIX: Maps leading `ئ` -> `ا` so `ئەحمەد`/`ئیبراهیم` align cleanly with `احمد`/`ابراهيم`.
 */
export function normalizeKurdishArabic(str) {
  if (!str && str !== 0) return '';
  let s = toLatinDigits(stripInvisibleChars(str)).toLowerCase();

  // Merge common "عبد ال..." / "عەبدول..." spacing variants into one unified prefix
  s = s
    .replace(/عەبدول\s*/g, 'عبدال')
    .replace(/عبد\s+ال/g, 'عبدال')
    .replace(/عبد\s*الل[هە]/g, 'عبدالله')
    .replace(/عەبدوڵ+ا/g, 'عبدالله')
    .replace(/عەبدول+ا/g, 'عبدالله');

  // Leading hamza-on-yeh (`ئە` / `ئا` / `ئی` / `ئۆ` / `ئو`) -> `ا`
  s = s
    .replace(/(^|\s)ئ[ەا]/g, '$1ا')
    .replace(/(^|\s)ئ(?=[یێوۆ])/g, '$1ا')
    .replace(/(^|\s)ئ/g, '$1ا');

  // Fold Arabic/Kurdish letter variants
  s = s
    .replace(/[أإآٱء]/g, 'ا')
    .replace(/[ڕ]/g, 'ر')
    .replace(/[ڵ]/g, 'ل')
    .replace(/[يىئێی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[ةهەھ]/g, 'ه')
    .replace(/[ۆوؤ]/g, 'و');

  // Collapse punctuation/separators into spaces & collapse repeated characters (e.g. مم -> م)
  s = s
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/(.)\1{1,}/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/**
 * Phonetic Consonant Skeleton for Sorani Kurdish <-> Arabic spelling bridge.
 * Examples:
 *  - "محەمەد" & "محمد" & "موحەممەد" -> "محمد"
 *  - "ئەحمەد" & "احمد"              -> "احمد"
 *  - "عەبدوڵا" & "عبدالله"          -> "عبدل"
 *  - "مستەفا" & "مصطفى"             -> "مستف"
 *  - "ساڵح" & "صالح"                -> "سلح"
 *  - "عوسمان" & "عثمان"             -> "عسمن"
 *  - "ڕەشید" & "رشيد"               -> "رشد"
 */
export function toKurdishArabicSkeleton(wordOrText) {
  const norm = normalizeKurdishArabic(wordOrText);
  if (!norm) return '';

  return norm
    .split(' ')
    .map((w) => {
      if (!w) return '';
      // Map near-equivalent Kurdish <-> Arabic consonant sounds
      let p = w
        .replace(/[صث]/g, 'س')
        .replace(/[ط]/g, 'ت')
        .replace(/[ضظذژ]/g, 'ز')
        .replace(/[قگ]/g, 'ک')
        .replace(/[پ]/g, 'ب')
        .replace(/[چ]/g, 'ج')
        .replace(/[ڤ]/g, 'ف');

      // Keep the very first character (helps preserve "احمد" vs "حمد"), drop internal short vowels
      if (p.length > 2) {
        const head = p[0];
        const tail = p.slice(1).replace(/[اهوی]/g, '');
        p = head + tail;
      } else {
        p = p.replace(/ه$/g, '');
      }

      // Collapse any newly adjacent duplicate consonants (e.g. عبدالله -> عبدل)
      p = p.replace(/(.)\1+/gu, '$1');
      return p;
    })
    .filter(Boolean)
    .join(' ');
}

/** Bounded Damerau-Levenshtein edit distance (returns maxDist+1 early if exceeded, super fast!) */
export function boundedEditDistance(a, b, maxDist = 2) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev2 = null;
  let prev = new Int32Array(lb + 1);
  let curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);

    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);

      // Adjacent transposition counts as 1 edit (e.g. "محدم" -> "محمد")
      if (
        prev2 &&
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === cb
      ) {
        val = Math.min(val, prev2[j - 2] + 1);
      }

      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;
    prev2 = prev;
    prev = curr;
    curr = new Int32Array(lb + 1);
  }

  return prev[lb];
}

/* ============================================================================
 * Multi-Phone Extraction & Iraqi Phone Matcher
 * ========================================================================== */
export function normalizeIraqiPhoneCore(rawDigits) {
  let d = toLatinDigits(stripInvisibleChars(rawDigits || '')).replace(/[^0-9]/g, '');
  if (!d) return '';
  if (d.startsWith('00964')) d = d.slice(5);
  else if (d.startsWith('964') && d.length >= 11) d = d.slice(3);
  d = d.replace(/^0+/, '');
  return d;
}

/**
 * Extracts ALL distinct phone tokens from one or more strings (phoneNumber, altPhone, receiverPhone, notes).
 * Handles grouped spaces like "0750 457 8698 / 0750 457 1998" cleanly into TWO separate tokens!
 */
export function extractPhoneTokens(...sources) {
  const out = new Set();

  for (const src of sources) {
    if (!src && src !== 0) continue;
    const latin = toLatinDigits(stripInvisibleChars(src)).replace(/\.0+$/, '').trim();
    if (!latin || latin === 'نیە' || latin === '-') continue;

    // Split multiple phones separated by slash, comma, pipe, semicolon, newline, or "و"
    const segments = latin.split(/[/,|;\n\r]+|\s+و\s+/);
    for (const seg of segments) {
      // Remove spaces/dashes/dots/parens inside a single phone number
      const compact = seg.replace(/[\s\-().+]+/g, '');
      // Pull out numeric runs >= 7 digits (in case notes contain text around a phone number)
      const runs = compact.match(/\d{7,15}/g);
      if (runs) {
        for (const r of runs) {
          const core = normalizeIraqiPhoneCore(r);
          if (core.length >= 7) out.add(core);
        }
      } else {
        const digits = compact.replace(/[^0-9]/g, '');
        if (digits.length >= 6) {
          const core = normalizeIraqiPhoneCore(digits);
          if (core.length >= 5) out.add(core);
        }
      }
    }
  }

  return Array.from(out);
}

/**
 * Scores how well a query digit string matches extracted phone core tokens.
 * Returns 0 (no match) up to 980 (exact match).
 */
export function scorePhoneMatch(phoneCores, qDigits, qCore) {
  if (!phoneCores || phoneCores.length === 0) return 0;
  if (!qDigits || qDigits.length < 3) return 0;

  let best = 0;
  const checkQ = qCore && qCore.length >= 3 ? qCore : qDigits;

  for (const core of phoneCores) {
    if (!core) continue;
    const withZero = `0${core}`;

    // 1. Exact phone match (regardless of 0 / +964 / 00964 / spaces)
    if (core === checkQ || withZero === qDigits) {
      return 980;
    }

    // 2. Clean suffix match (e.g. last 4, 5, 6, 7 digits like "8698" or "4578698")
    if (checkQ.length >= 4 && (core.endsWith(checkQ) || withZero.endsWith(qDigits))) {
      best = Math.max(best, checkQ.length >= 7 ? 930 : 860);
      continue;
    }

    // 3. Prefix match (e.g. "0750457" or "750457")
    if (checkQ.length >= 4 && (core.startsWith(checkQ) || withZero.startsWith(qDigits))) {
      best = Math.max(best, 760);
      continue;
    }

    // 4. Substring match (middle digits >= 4 or any >= 3)
    if (core.includes(checkQ) || withZero.includes(qDigits)) {
      best = Math.max(best, checkQ.length >= 4 ? 620 : 480);
      continue;
    }
    if (checkQ.length >= 9 && checkQ.includes(core) && core.length >= 7) {
      best = Math.max(best, 880);
      continue;
    }

    // 5. 1-digit typo tolerance for full 9-10 digit Iraqi phone queries!
    if (checkQ.length >= 9 && core.length >= 9 && boundedEditDistance(core, checkQ, 1) <= 1) {
      best = Math.max(best, 440);
    }
  }

  return best;
}

/** Drop-in flexible phone matcher boolean for legacy callers */
export function matchSmartPhone(recordPhone, searchQuery, ...extraPhoneSources) {
  const qDigits = toLatinDigits(stripInvisibleChars(searchQuery || '')).replace(/[^0-9]/g, '');
  if (qDigits.length < 2) return false;
  const cores = extractPhoneTokens(recordPhone, ...extraPhoneSources);
  if (cores.length === 0) return false;
  const qCore = normalizeIraqiPhoneCore(qDigits);
  if (qDigits.length === 2) {
    return cores.some((c) => c.includes(qDigits) || (`0${c}`).includes(qDigits));
  }
  return scorePhoneMatch(cores, qDigits, qCore) > 0;
}

/* ============================================================================
 * Multi-Account Number Extraction & Matcher
 * ========================================================================== */
export function extractSmartAccountTokens(rawAccount) {
  if (rawAccount === undefined || rawAccount === null) return [];
  const latin = toLatinDigits(stripInvisibleChars(rawAccount)).replace(/\.0+$/, '').trim();
  if (!latin) return [];

  const lower = latin.toLowerCase();
  if (
    lower === 'نیە' ||
    lower === '-' ||
    lower === 'n/a' ||
    lower === 'none' ||
    lower === 'm' ||
    lower.includes('accounty')
  ) {
    return [];
  }

  const out = new Set();
  // Split dual accounts like "70000493075 / 70000493083" or "20051203, 20051204"
  const parts = latin.split(/[/,|;\n\r+]+/);
  for (const part of parts) {
    // Strip internal spaces/dashes inside a single account ID ("2005-1203" -> "20051203")
    const digits = part.replace(/[^0-9]/g, '');
    if (digits.length >= 3) {
      out.add(digits);
    }
  }
  return Array.from(out);
}

export function scoreAccountMatch(accountTokens, qDigits) {
  if (!accountTokens || accountTokens.length === 0) return 0;
  if (!qDigits || qDigits.length < 2) return 0;

  const qNoZero = qDigits.replace(/^0+/, '');
  let best = 0;

  for (const tok of accountTokens) {
    const tokNoZero = tok.replace(/^0+/, '');

    // 1. Exact account match (with or without leading zeros)
    if (tok === qDigits || (qNoZero.length >= 4 && tokNoZero === qNoZero)) {
      return 960;
    }

    // 2. Suffix match (super common for long Runaki IDs like 70000705767 -> type "705767" or "5767")
    if (qDigits.length >= 4 && tok.endsWith(qDigits)) {
      best = Math.max(best, qDigits.length >= 6 ? 880 : 800);
      continue;
    }

    // 3. Prefix match
    if (qDigits.length >= 3 && (tok.startsWith(qDigits) || (qNoZero.length >= 3 && tokNoZero.startsWith(qNoZero)))) {
      best = Math.max(best, 720);
      continue;
    }

    // 4. Substring match
    if (qDigits.length >= 3 && (tok.includes(qDigits) || (qNoZero.length >= 3 && tokNoZero.includes(qNoZero)))) {
      best = Math.max(best, 560);
      continue;
    }

    // 5. 1-digit typo tolerance for long 7+ digit account numbers
    if (qDigits.length >= 7 && tok.length >= 7 && boundedEditDistance(tok, qDigits, 1) <= 1) {
      best = Math.max(best, 410);
    }
  }

  return best;
}

/* ============================================================================
 * Smart Multi-Word Kurdish/Arabic Name & Text Matcher
 * ========================================================================== */
function buildTextIndex(rawText) {
  const norm = normalizeKurdishArabic(rawText || '');
  const compact = norm.replace(/\s+/g, '');
  const words = norm ? norm.split(' ').filter(Boolean) : [];
  const skel = toKurdishArabicSkeleton(norm);
  const skelWords = skel ? skel.split(' ').filter(Boolean) : [];
  return { norm, compact, words, skel, skelWords };
}

/**
 * Matches a single query word against a pre-indexed text field.
 * Supports: exact word -> prefix -> substring -> Kurdish/Arabic skeleton -> 1-2 char typo tolerance!
 */
function matchSingleWordAgainstIndex(qWord, qSkel, idx) {
  if (!idx || !idx.norm) return 0;

  // 1. Exact word match
  if (idx.words.includes(qWord)) return 100;

  // 2. Word starts with query word (e.g. "ڕێب" -> "ڕێبین")
  if (idx.words.some((w) => w.startsWith(qWord))) return 88;

  // 3. Phonetic Kurdish <-> Arabic skeleton exact or prefix match
  if (qSkel && qSkel.length >= 2) {
    if (idx.skelWords.includes(qSkel)) return 94;
    if (qSkel.length >= 3 && idx.skelWords.some((sw) => sw.startsWith(qSkel))) return 82;
  }

  // 4. Substring anywhere inside normalized text (handles merged compounds like "عبدالباقي")
  if (qWord.length >= 2 && (idx.norm.includes(qWord) || idx.compact.includes(qWord))) {
    return 72;
  }
  if (qSkel && qSkel.length >= 3 && idx.skel.includes(qSkel)) {
    return 68;
  }

  // 5. Bounded typo tolerance (1 edit for >=4 chars, 2 edits for >=7 chars)
  if (qWord.length >= 4) {
    const maxD = qWord.length >= 7 ? 2 : 1;
    for (const w of idx.words) {
      if (w.length >= 3 && boundedEditDistance(w, qWord, maxD) <= maxD) {
        return 60;
      }
    }
    if (qSkel && qSkel.length >= 4) {
      for (const sw of idx.skelWords) {
        if (sw.length >= 3 && boundedEditDistance(sw, qSkel, 1) <= 1) {
          return 58;
        }
      }
    }
  }

  return 0;
}

/**
 * Scores a pre-indexed text field against a parsed text query (words + skeletons).
 * Any-order multi-word: "محمد ياسين" matches "محمد عبدالباقي ياسين" cleanly!
 */
export function scoreTextIndexMatch(idx, parsedTextQ, baseWeight = 850) {
  if (!idx || !idx.norm || !parsedTextQ || parsedTextQ.words.length === 0) return 0;

  const { norm: qNorm, compact: qCompact, words: qWords, skel: qSkel, skelWords: qSkelWords } = parsedTextQ;

  // Exact full phrase match
  if (idx.norm === qNorm || (qCompact.length >= 3 && idx.compact === qCompact)) {
    return baseWeight;
  }

  // Exact phonetic full-name match ("ئەحمەد محەمەد" === "احمد محمد")
  if (qSkel && qSkel.length >= 3 && idx.skel === qSkel) {
    return Math.round(baseWeight * 0.96);
  }

  // Starts with exact query
  if (idx.norm.startsWith(qNorm) || (qCompact.length >= 3 && idx.compact.startsWith(qCompact))) {
    return Math.round(baseWeight * 0.9);
  }

  // All query words must match (in ANY order!)
  let totalWordScore = 0;
  for (let i = 0; i < qWords.length; i++) {
    const ws = matchSingleWordAgainstIndex(qWords[i], qSkelWords[i] || '', idx);
    if (ws === 0) return 0;
    totalWordScore += ws;
  }

  const avg = totalWordScore / qWords.length; // 58..100
  // Slight bonus if all words appear in the same relative order
  let inOrderBonus = 0;
  if (qWords.length >= 2 && idx.norm.includes(qNorm)) {
    inOrderBonus = 45;
  }

  return Math.round((baseWeight * 0.85 * avg) / 100) + inOrderBonus;
}

/* ============================================================================
 * Query Parser & Smart Intent Auto-Detector
 * ========================================================================== */
export function parseSmartQuery(rawQuery) {
  const raw = stripInvisibleChars(rawQuery || '').trim();
  if (!raw) {
    return {
      raw: '',
      isEmpty: true,
      latin: '',
      digits: '',
      phoneCore: '',
      fileToken: '',
      textTokens: [],
      digitTokens: [],
      textQuery: { norm: '', compact: '', words: [], skel: '', skelWords: [] },
      intent: { type: 'EMPTY', label: '' },
    };
  }

  const latin = toLatinDigits(raw);
  const digits = latin.replace(/[^0-9]/g, '');
  const phoneCore = normalizeIraqiPhoneCore(digits);
  const fileToken = latin.toLowerCase().replace(/\s+/g, '');

  // Split mixed queries like "محمد 8698" or "احمد 20051203" into text tokens vs numeric tokens!
  const rawParts = latin.split(/[\s,;|/]+/).filter(Boolean);
  const textParts = [];
  const digitParts = [];

  for (const p of rawParts) {
    const cleanP = p.replace(/^#/, '');
    const onlyDigits = cleanP.replace(/[^0-9]/g, '');
    const hasLetters = /[\p{L}]/u.test(cleanP);

    if (onlyDigits.length > 0 && !hasLetters) {
      digitParts.push(onlyDigits);
    } else if (hasLetters) {
      textParts.push(cleanP);
    }
  }

  // Detect if user typed a phone number with spaces like "0750 457 8698"
  // (All parts are digits -> treat combined `digits` as the numeric query!)
  const isPureNumeric = textParts.length === 0 && digits.length > 0;
  const textQuery = buildTextIndex(textParts.join(' '));

  // Detect smart intent for UI chip feedback
  let intent = { type: 'ALL', label: 'گەڕانی گشتی' };
  const isIraqiMobileLike =
    /^(00964|964|\+?964)?0?7[3-9]\d{4,9}$/.test(digits) ||
    (isPureNumeric && digits.startsWith('07') && digits.length >= 4);

  if (textParts.length > 0 && digitParts.length > 0) {
    intent = { type: 'MIXED', label: '⚡ تێکەڵ (ناو + ژمارە)' };
  } else if (isIraqiMobileLike) {
    intent = { type: 'PHONE', label: '📱 ژمارەی مۆبایل' };
  } else if (isPureNumeric && digits.length >= 6) {
    intent = { type: 'ACCOUNT', label: '🔢 ئەژمار (ID) / مۆبایل' };
  } else if (isPureNumeric && digits.length >= 1) {
    intent = { type: 'FILE', label: '📁 ژمارەی فایل / کۆتایی ژمارە' };
  } else if (textParts.length > 0) {
    intent = { type: 'NAME', label: '👤 ناو / وەرگرەوە / تێبینی' };
  }

  return {
    raw,
    isEmpty: false,
    latin,
    digits,
    phoneCore,
    fileToken,
    isPureNumeric,
    isMixed: textParts.length > 0 && digitParts.length > 0,
    textTokens: textParts,
    digitTokens: digitParts,
    textQuery,
    intent,
  };
}

/* ============================================================================
 * Pre-Indexer & Scorer for Room 19 / Special / Trash / Archive Records
 * ========================================================================== */
export function buildArchiveSearchIndex(record) {
  if (!record || typeof record !== 'object') return null;

  const fileStr = toLatinDigits(stripInvisibleChars(record.fileNumber || '')).trim();
  const fileLower = fileStr.toLowerCase();
  const fileDigits = fileStr.replace(/[^0-9]/g, '');

  const accountTokens = extractSmartAccountTokens(record.accountNumber);
  const phoneCores = extractPhoneTokens(
    record.phoneNumber,
    record.altPhone,
    record.receiverPhone,
    record.notes,
    record.specialNote
  );

  const nameIdx = buildTextIndex(record.citizenName || '');
  const receiverIdx = buildTextIndex(record.receiverName || '');
  const noteIdx = buildTextIndex(
    [
      record.notes,
      record.specialNote,
      record.handledBy,
      record.deliveredBy,
      record.archiveLocation,
      record.deletedBy,
    ]
      .filter(Boolean)
      .join(' ')
  );

  return {
    fileStr,
    fileLower,
    fileDigits,
    accountTokens,
    phoneCores,
    nameIdx,
    receiverIdx,
    noteIdx,
  };
}

/**
 * Scores a pre-indexed archive record against a parsed smart query.
 * @param {object} idx - Result of buildArchiveSearchIndex(record)
 * @param {object} pq - Result of parseSmartQuery(rawSearch)
 * @param {'ALL'|'NAME'|'PHONE'|'ACCOUNT'|'FILE'} scope
 * @returns {{ score: number, matchedBy: string[] }}
 */
export function scoreArchiveSearchIndex(idx, pq, scope = 'ALL') {
  if (!idx || !pq || pq.isEmpty) return { score: 0, matchedBy: [] };

  const allowFile = scope === 'ALL' || scope === 'FILE';
  const allowPhone = scope === 'ALL' || scope === 'PHONE';
  const allowAcc = scope === 'ALL' || scope === 'ACCOUNT';
  const allowName = scope === 'ALL' || scope === 'NAME';

  const matchedBy = [];
  let bestScore = 0;

  // Helper to score a numeric token against file / phone / account
  const scoreNumericChunk = (numDigits) => {
    let numBest = 0;
    const numCore = normalizeIraqiPhoneCore(numDigits);

    if (allowFile && numDigits && idx.fileLower) {
      if (idx.fileLower === numDigits || idx.fileDigits === numDigits) {
        numBest = Math.max(numBest, 1000);
        if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
      } else if (idx.fileLower.startsWith(numDigits) || idx.fileDigits.startsWith(numDigits)) {
        numBest = Math.max(numBest, numDigits.length >= 3 ? 650 : 420);
        if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
      } else if (idx.fileLower.includes(numDigits)) {
        numBest = Math.max(numBest, 320);
        if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
      }
    }

    if (allowPhone && numDigits.length >= 3) {
      const ps = scorePhoneMatch(idx.phoneCores, numDigits, numCore);
      if (ps > 0) {
        numBest = Math.max(numBest, ps);
        if (!matchedBy.includes('PHONE')) matchedBy.push('PHONE');
      }
    }

    if (allowAcc && numDigits.length >= 2) {
      const as = scoreAccountMatch(idx.accountTokens, numDigits);
      if (as > 0) {
        numBest = Math.max(numBest, as);
        if (!matchedBy.includes('ACCOUNT')) matchedBy.push('ACCOUNT');
      }
    }

    return numBest;
  };

  // CASE A: Mixed query (e.g. "محمد 8698" or "ئەحمەد 2005") -> BOTH text AND numeric parts must match!
  if (pq.isMixed && scope === 'ALL') {
    const nameS = Math.max(
      scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 880),
      scoreTextIndexMatch(idx.receiverIdx, pq.textQuery, 740),
      scoreTextIndexMatch(idx.noteIdx, pq.textQuery, 580)
    );
    if (nameS === 0) return { score: 0, matchedBy: [] };

    if (scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 880) > 0) matchedBy.push('NAME');
    else if (scoreTextIndexMatch(idx.receiverIdx, pq.textQuery, 740) > 0) matchedBy.push('RECEIVER');
    else matchedBy.push('NOTE');

    let combinedNumScore = 0;
    for (const dTok of pq.digitTokens) {
      const ns = scoreNumericChunk(dTok);
      if (ns === 0) return { score: 0, matchedBy: [] };
      combinedNumScore = Math.max(combinedNumScore, ns);
    }

    return { score: Math.round((nameS + combinedNumScore) * 0.75) + 200, matchedBy };
  }

  // CASE B: Numeric matching (full combined digits, e.g. "0750 457 8698" -> "07504578698")
  if (pq.digits) {
    bestScore = Math.max(bestScore, scoreNumericChunk(pq.digits));
  }

  // Also check alphanumeric file codes (e.g. "A-12" or "VIP-5")
  if (allowFile && pq.fileToken && !pq.isPureNumeric && idx.fileLower) {
    if (idx.fileLower === pq.fileToken) {
      bestScore = Math.max(bestScore, 1000);
      if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
    } else if (idx.fileLower.includes(pq.fileToken)) {
      bestScore = Math.max(bestScore, 500);
      if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
    }
  }

  // CASE C: Text matching (citizen name -> receiver name -> notes/staff/location)
  if (allowName && pq.textQuery.words.length > 0) {
    const nameS = scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 900);
    if (nameS > 0) {
      bestScore = Math.max(bestScore, nameS);
      matchedBy.push('NAME');
    }

    const recvS = scoreTextIndexMatch(idx.receiverIdx, pq.textQuery, 760);
    if (recvS > 0) {
      bestScore = Math.max(bestScore, recvS);
      if (!matchedBy.includes('RECEIVER')) matchedBy.push('RECEIVER');
    }

    if (scope === 'ALL') {
      const noteS = scoreTextIndexMatch(idx.noteIdx, pq.textQuery, 520);
      if (noteS > 0) {
        bestScore = Math.max(bestScore, noteS);
        if (!matchedBy.includes('NOTE')) matchedBy.push('NOTE');
      }
    }
  }

  return { score: bestScore, matchedBy };
}

/* ============================================================================
 * Pre-Indexer & Scorer for External Daily Excel Records (4000+ rows)
 * ========================================================================== */
export function buildExternalSearchIndex(rec, caseLabel = '', room19FileNumber = '') {
  if (!rec || typeof rec !== 'object') return null;

  const accountTokens = extractSmartAccountTokens(rec.accountNumber);
  const phoneCores = extractPhoneTokens(rec.phoneNumber, rec.altPhone, rec.note);
  const nameIdx = buildTextIndex(rec.citizenName || '');
  const metaIdx = buildTextIndex(
    [rec.caseReason, caseLabel, rec.note, rec.code].filter(Boolean).join(' ')
  );
  const codeLower = toLatinDigits(stripInvisibleChars(rec.code || '')).toLowerCase().trim();
  const dateStr = toLatinDigits(stripInvisibleChars(rec.date || '')).trim();
  const r19File = toLatinDigits(stripInvisibleChars(room19FileNumber || '')).trim();

  return {
    accountTokens,
    phoneCores,
    nameIdx,
    metaIdx,
    codeLower,
    dateStr,
    r19File,
  };
}

export function scoreExternalSearchIndex(idx, pq, scope = 'ALL') {
  if (!idx || !pq || pq.isEmpty) return { score: 0, matchedBy: [] };

  const allowPhone = scope === 'ALL' || scope === 'PHONE';
  const allowAcc = scope === 'ALL' || scope === 'ACCOUNT';
  const allowName = scope === 'ALL' || scope === 'NAME';
  const matchedBy = [];
  let bestScore = 0;

  const scoreNum = (numDigits) => {
    let b = 0;
    const numCore = normalizeIraqiPhoneCore(numDigits);
    if (allowAcc && numDigits.length >= 3) {
      const as = scoreAccountMatch(idx.accountTokens, numDigits);
      if (as > 0) {
        b = Math.max(b, as);
        if (!matchedBy.includes('ACCOUNT')) matchedBy.push('ACCOUNT');
      }
    }
    if (allowPhone && numDigits.length >= 3) {
      const ps = scorePhoneMatch(idx.phoneCores, numDigits, numCore);
      if (ps > 0) {
        b = Math.max(b, ps);
        if (!matchedBy.includes('PHONE')) matchedBy.push('PHONE');
      }
    }
    if (scope === 'ALL' && idx.r19File && numDigits) {
      if (idx.r19File === numDigits) {
        b = Math.max(b, 850);
        if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
      } else if (idx.r19File.includes(numDigits)) {
        b = Math.max(b, 420);
        if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
      }
    }
    if (scope === 'ALL' && idx.dateStr && numDigits.length >= 2 && idx.dateStr.includes(pq.latin)) {
      b = Math.max(b, 460);
    }
    return b;
  };

  if (pq.isMixed && scope === 'ALL') {
    const ns = Math.max(
      scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 900),
      scoreTextIndexMatch(idx.metaIdx, pq.textQuery, 580)
    );
    if (ns === 0) return { score: 0, matchedBy: [] };
    matchedBy.push(scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 900) > 0 ? 'NAME' : 'NOTE');

    let numS = 0;
    for (const dTok of pq.digitTokens) {
      const s = scoreNum(dTok);
      if (s === 0) return { score: 0, matchedBy: [] };
      numS = Math.max(numS, s);
    }
    return { score: Math.round((ns + numS) * 0.75) + 180, matchedBy };
  }

  if (pq.digits) {
    bestScore = Math.max(bestScore, scoreNum(pq.digits));
  }

  if (scope === 'ALL' && pq.fileToken && idx.codeLower && idx.codeLower.includes(pq.fileToken)) {
    bestScore = Math.max(bestScore, idx.codeLower === pq.fileToken ? 920 : 620);
    if (!matchedBy.includes('FILE')) matchedBy.push('FILE');
  }

  if (scope === 'ALL' && pq.latin && idx.dateStr && idx.dateStr.includes(pq.latin)) {
    bestScore = Math.max(bestScore, 500);
  }

  if (allowName && pq.textQuery.words.length > 0) {
    const nameS = scoreTextIndexMatch(idx.nameIdx, pq.textQuery, 900);
    if (nameS > 0) {
      bestScore = Math.max(bestScore, nameS);
      matchedBy.push('NAME');
    }
    if (scope === 'ALL') {
      const metaS = scoreTextIndexMatch(idx.metaIdx, pq.textQuery, 560);
      if (metaS > 0) {
        bestScore = Math.max(bestScore, metaS);
        if (!matchedBy.includes('NOTE')) matchedBy.push('NOTE');
      }
    }
  }

  return { score: bestScore, matchedBy };
}

/* ============================================================================
 * Match-Reason Labels & Recent Search History
 * ========================================================================== */
export const MATCH_REASON_LABELS = {
  FILE: { label: 'فایل', icon: '📁', cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30' },
  PHONE: { label: 'مۆبایل', icon: '📱', cls: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30' },
  ACCOUNT: { label: 'ئەژمار', icon: '🔢', cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30' },
  NAME: { label: 'ناو', icon: '👤', cls: 'bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/30' },
  RECEIVER: { label: 'وەرگرەوە', icon: '✍️', cls: 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/30' },
  NOTE: { label: 'تێبینی', icon: '📝', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30' },
};

export function getRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(term) {
  const clean = stripInvisibleChars(term || '').trim();
  if (!clean || clean.length < 2) return getRecentSearches();
  try {
    const prev = getRecentSearches().filter((t) => t !== clean);
    const next = [clean, ...prev].slice(0, 6);
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export function clearRecentSearches() {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    /* ignore */
  }
  return [];
}
