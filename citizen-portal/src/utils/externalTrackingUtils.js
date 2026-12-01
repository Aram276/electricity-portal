import { toLatinDigits } from './dateUtils';

export const EXTERNAL_TRACKING_STORAGE_KEY = 'roonaki_external_tracking_records_v1';
export const EXTERNAL_TRACKING_META_KEY = 'roonaki_external_tracking_meta_v1';

/**
 * Safely read cached external tracking records from localStorage (100% separate from Room 19 archive).
 */
export function getStoredExternalTracking() {
  try {
    const raw = localStorage.getItem(EXTERNAL_TRACKING_STORAGE_KEY);
    const rawMeta = localStorage.getItem(EXTERNAL_TRACKING_META_KEY);
    const records = raw ? JSON.parse(raw) : [];
    const meta = rawMeta ? JSON.parse(rawMeta) : null;
    return {
      records: Array.isArray(records) ? records : [],
      meta: meta && typeof meta === 'object' ? meta : null
    };
  } catch (e) {
    return { records: [], meta: null };
  }
}

/**
 * Safely cache external tracking records locally for instant offline/refresh render.
 */
export function saveExternalTrackingCache(records, meta = null) {
  try {
    if (Array.isArray(records)) {
      localStorage.setItem(EXTERNAL_TRACKING_STORAGE_KEY, JSON.stringify(records));
    }
    if (meta && typeof meta === 'object') {
      localStorage.setItem(EXTERNAL_TRACKING_META_KEY, JSON.stringify(meta));
    } else if (meta === null) {
      localStorage.removeItem(EXTERNAL_TRACKING_META_KEY);
    }
  } catch (e) {
    // Ignore storage quota errors cleanly; Firestore cloud remains authoritative
  }
}

/**
 * Normalize status values from the external Excel sheet.
 * MANDATORY USER RULE:
 * - 'done', 'called', 'call', 'to be called' -> 'DONE'
 * - 'pending' (or unknown/blank active row)  -> 'PENDING'
 */
export function normalizeExternalStatus(rawStatus, caseReason = '') {
  const s = String(rawStatus ?? '').trim().toLowerCase();
  const c = String(caseReason ?? '').trim().toLowerCase();

  if (
    s === 'done' ||
    s === 'completed' ||
    s === 'called' ||
    s === 'call' ||
    s === 'to be called' ||
    s.includes('call') ||
    s === 'تەواو' ||
    s === 'تەواوبووە'
  ) {
    return {
      status: 'DONE',
      wasCalledConverted: s.includes('call')
    };
  }

  if (
    s === 'pending' ||
    s === 'in progress' ||
    s === 'waiting' ||
    s === 'not done' ||
    s === 'پێندینگ'
  ) {
    return { status: 'PENDING', wasCalledConverted: false };
  }

  if (!s && c === 'done') {
    return { status: 'DONE', wasCalledConverted: false };
  }

  return { status: 'PENDING', wasCalledConverted: false };
}

/**
 * Extract all valid numeric account ID tokens from an account cell
 * (supports single IDs like '70000705767' and dual IDs like '70000493075 / 70000493083').
 */
export function extractAccountTokens(rawAccount) {
  if (rawAccount === undefined || rawAccount === null) return [];
  const str = toLatinDigits(String(rawAccount)).trim();
  if (!str) return [];

  const lower = str.toLowerCase();
  if (
    lower.includes('accounty') ||
    lower === 'm' ||
    lower === 'n/a' ||
    lower === 'none' ||
    lower === 'نیە' ||
    lower === '-'
  ) {
    return [];
  }

  const parts = str.split(/[/,|;\\+\s]+/).map(p => p.replace(/[^0-9]/g, '')).filter(p => p.length >= 6);
  return Array.from(new Set(parts));
}

/**
 * Normalize raw account string into clean canonical display format (or '' if missing/placeholder).
 */
export function normalizeExternalAccount(rawAccount) {
  const tokens = extractAccountTokens(rawAccount);
  if (tokens.length === 0) return '';
  return tokens.join(' / ');
}

/**
 * Normalize Iraqi phone numbers from Excel (e.g. 7503355209 -> 07503355209).
 */
export function normalizeExternalPhone(rawPhone) {
  if (rawPhone === undefined || rawPhone === null) return '';
  let str = toLatinDigits(String(rawPhone)).trim();
  if (!str || str === 'نیە' || str === '-') return '';

  // Remove trailing .0 from numeric Excel cells if present
  str = str.replace(/\.0+$/, '');
  let digits = str.replace(/[^0-9]/g, '');
  if (digits.length < 7) return '';

  if (digits.startsWith('00964')) digits = digits.slice(5);
  else if (digits.startsWith('964') && digits.length >= 12) digits = digits.slice(3);

  // Standard 10-digit Iraqi mobile missing leading 0 (e.g. 750xxxxxxx, 770xxxxxxx, 780xxxxxxx)
  if (digits.length === 10 && digits.startsWith('7')) {
    return '0' + digits;
  }
  // 9-digit Iraqi mobile typo missing leading 0 (keep searchable without dropping!)
  if (digits.length === 9 && digits.startsWith('7')) {
    return '0' + digits;
  }
  return digits;
}

/**
 * Normalize phone to core subscriber digits (without +964 or leading 0) for fast matching.
 */
export function getExternalPhoneCore(phoneStr) {
  if (!phoneStr && phoneStr !== 0) return '';
  let digits = toLatinDigits(String(phoneStr)).replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00964')) digits = digits.slice(5);
  else if (digits.startsWith('964') && digits.length >= 12) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

/**
 * Translate external department English case labels into clear Kurdish (ku) and Arabic (ar).
 */
export function translateExternalCase(caseStr, lang = 'ku') {
  const raw = String(caseStr ?? '').trim();
  if (!raw) return null;
  const key = raw.toLowerCase().replace(/\s+/g, ' ');
  const isAr = lang === 'ar';

  const map = {
    'to be checked with technic': {
      ku: 'پێویستە لەلایەن تیمی تەکنیکی بپشکنرێت',
      ar: 'قيد الفحص من قبل الفريق الفني',
      tone: 'amber'
    },
    'meter no reading': {
      ku: 'پێوەرەکە خوێندنەوەی نییە',
      ar: 'العداد لا يسجل قراءة حالياً',
      tone: 'orange'
    },
    'waiting for sm report': {
      ku: 'چاوەڕوانی ڕاپۆرتی پێوەری زیرەک (SM)',
      ar: 'بانتظار تقرير المقياس الذكي (SM)',
      tone: 'amber'
    },
    'sm report': {
      ku: 'ڕاپۆرتی پێوەری زیرەک (SM)',
      ar: 'تقرير المقياس الذكي (SM)',
      tone: 'sky'
    },
    'swap': {
      ku: 'جێگۆڕکێ / گۆڕینەوەی پێوەر (Swap)',
      ar: 'مناقلة / تبديل العداد (Swap)',
      tone: 'purple'
    },
    'maqtu3': {
      ku: 'بڕاو / مەقتوع (Maqtu3)',
      ar: 'مقطوع (Maqtu3)',
      tone: 'rose'
    },
    'replacement': {
      ku: 'گۆڕینی پێوەر (Replacement)',
      ar: 'استبدال العداد (Replacement)',
      tone: 'sky'
    },
    'installation': {
      ku: 'بەستنی پێوەر (Installation)',
      ar: 'نصب وربط العداد (Installation)',
      tone: 'indigo'
    },
    'fraud': {
      ku: 'سەرپێچی / پشکنینی تایبەت (Fraud)',
      ar: 'مخالفة / تدقيق خاص (Fraud)',
      tone: 'rose'
    },
    'reading': {
      ku: 'خوێندنەوەی پێوەر (Reading)',
      ar: 'قراءة العداد (Reading)',
      tone: 'sky'
    },
    'rebilling': {
      ku: 'دووبارە ئەژمارکردنەوەی پسوولە (Rebilling)',
      ar: 'إعادة احتساب القائمة (Rebilling)',
      tone: 'purple'
    },
    'meter request': {
      ku: 'داواکاری پێوەری نوێ (Meter Request)',
      ar: 'طلب مقياس جديد (Meter Request)',
      tone: 'indigo'
    },
    'done': {
      ku: 'تەواوبووە (Done)',
      ar: 'مكتمل (Done)',
      tone: 'emerald'
    }
  };

  const entry = map[key];
  if (entry) {
    return {
      raw,
      label: isAr ? entry.ar : entry.ku,
      tone: entry.tone
    };
  }

  // Substring fallbacks for slightly modified future labels
  if (key.includes('technic')) {
    return {
      raw,
      label: isAr ? 'قيد الفحص من قبل الفريق الفني' : 'پێویستە لەلایەن تیمی تەکنیکی بپشکنرێت',
      tone: 'amber'
    };
  }
  if (key.includes('sm report') || key.includes('report')) {
    return {
      raw,
      label: isAr ? 'بانتظار تقرير المقياس الذكي (SM)' : 'چاوەڕوانی ڕاپۆرتی پێوەری زیرەک (SM)',
      tone: 'amber'
    };
  }
  if (key.includes('no reading')) {
    return {
      raw,
      label: isAr ? 'العداد لا يسجل قراءة حالياً' : 'پێوەرەکە خوێندنەوەی نییە',
      tone: 'orange'
    };
  }

  return {
    raw,
    label: raw,
    tone: 'slate'
  };
}

/**
 * Build a stable deduplication key for an external record.
 * - If it has valid Account Number(s), deduplicate by canonical accountNumber.
 * - Otherwise keep uniquely keyed by phone + code + id/rowIndex so rows without account ID are never dropped.
 */
export function getExternalCanonicalKey(rec) {
  if (!rec) return null;
  const acc = normalizeExternalAccount(rec.accountNumber);
  if (acc) return 'acc:' + acc;
  const id = String(rec.id || '').trim();
  if (id) return 'id:' + id;
  const phoneCore = getExternalPhoneCore(rec.phoneNumber);
  if (phoneCore) return `ph:${phoneCore}:${rec.code || ''}:${rec.rowIndex || 0}`;
  return null;
}

/**
 * Deduplicate and merge external tracking records (later row wins for status/date/code,
 * while preserving earlier non-empty citizenName, phoneNumber, altPhone, and note).
 */
export function mergeExternalTrackingLists(baseList = [], incomingList = []) {
  const map = new Map();
  let duplicatesMerged = 0;

  const insertOne = (rawItem, idxOffset) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const normAcc = normalizeExternalAccount(rawItem.accountNumber);
    const normPhone = normalizeExternalPhone(rawItem.phoneNumber);
    const cleanName = String(rawItem.citizenName || '').trim();
    const cleanCode = toLatinDigits(String(rawItem.code || '')).replace(/`/g, '').trim();
    const cleanDate = String(rawItem.date || '').trim();
    const cleanCase = String(rawItem.caseReason || '').trim();
    const cleanNote = String(rawItem.note || '').trim();
    const { status } = normalizeExternalStatus(rawItem.status, cleanCase);

    if (!normAcc && !normPhone && !cleanName) return;

    const item = {
      id: rawItem.id || (normAcc ? `ext-acc-${normAcc.replace(/\s*\/\s*/g, '_')}` : `ext-row-${idxOffset}`),
      accountNumber: normAcc,
      phoneNumber: normPhone,
      altPhone: rawItem.altPhone ? normalizeExternalPhone(rawItem.altPhone) : '',
      citizenName: cleanName,
      status,
      caseReason: cleanCase,
      date: cleanDate,
      code: cleanCode,
      note: cleanNote,
      rowIndex: typeof rawItem.rowIndex === 'number' ? rawItem.rowIndex : idxOffset,
      occurrences: Number(rawItem.occurrences) || 1
    };

    const key = getExternalCanonicalKey(item);
    if (!key) return;

    if (!map.has(key)) {
      map.set(key, item);
    } else {
      duplicatesMerged++;
      const prev = map.get(key);
      // Latest row wins for status, date, code; preserve non-empty metadata from earlier rows!
      let altPhone = item.altPhone || prev.altPhone || '';
      const latestPhone = item.phoneNumber || prev.phoneNumber;
      if (item.phoneNumber && prev.phoneNumber && getExternalPhoneCore(item.phoneNumber) !== getExternalPhoneCore(prev.phoneNumber)) {
        altPhone = prev.phoneNumber;
      }

      const mergedNote = item.note
        ? (prev.note && prev.note !== item.note && !item.note.includes(prev.note) ? `${prev.note} | ${item.note}` : item.note)
        : prev.note;

      map.set(key, {
        ...prev,
        ...item,
        id: prev.id || item.id,
        citizenName: item.citizenName || prev.citizenName,
        phoneNumber: latestPhone,
        altPhone,
        date: item.date || prev.date,
        code: item.code || prev.code,
        // Don't carry over an old pending blocker onto a newly DONE record unless the DONE row specifies one
        caseReason: item.status === 'DONE' ? item.caseReason : (item.caseReason || prev.caseReason),
        note: mergedNote,
        occurrences: (prev.occurrences || 1) + 1
      });
    }
  };

  (baseList || []).forEach((item, i) => insertOne(item, i + 1));
  const offset = (baseList || []).length;
  (incomingList || []).forEach((item, i) => insertOne(item, offset + i + 1));

  return {
    records: Array.from(map.values()),
    duplicatesMerged
  };
}

/**
 * Compact external record before storing in Firestore chunks (omits empty strings & defaults).
 */
export function compactExternalRecordForCloud(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const out = {};
  const fields = [
    'id',
    'accountNumber',
    'phoneNumber',
    'altPhone',
    'citizenName',
    'status',
    'caseReason',
    'date',
    'code',
    'note',
    'rowIndex',
    'updatedAt'
  ];
  for (const f of fields) {
    const val = rec[f];
    if (val !== undefined && val !== null && val !== '') {
      out[f] = val;
    }
  }
  if (rec.occurrences && rec.occurrences > 1) {
    out.occurrences = rec.occurrences;
  }
  return out;
}
