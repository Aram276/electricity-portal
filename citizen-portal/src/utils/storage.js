import { toLatinDigits } from './dateUtils';

const STORAGE_KEY = 'electricity_portal_records_v2_real';
const SPECIAL_STORAGE_KEY = 'electricity_portal_special_records_v1';

/**
 * Check if a file number is a real, assigned file number.
 */
export function isValidRealFile(fileNum) {
  if (fileNum === null || fileNum === undefined) return false;
  const s = String(fileNum).trim();
  if (!s) return false;
  const latin = toLatinDigits(s).toLowerCase();
  if (['نیە', 'نادیار', 'نەزانراو', 'وەجبە', '-', '--', 'none', 'null', 'undefined', '0', '00', ''].includes(latin)) {
    return false;
  }
  const parsed = parseInt(latin, 10);
  if (!isNaN(parsed) && parsed === 0) return false;
  return true;
}

export function getCanonicalRecordKey(raw) {
  if (!raw) return null;
  const isSpecial = Boolean(raw.isSpecial);
  const prefix = isSpecial ? 'sp_' : 'reg_';
  const fileStr = toLatinDigits(String(raw.fileNumber || '')).trim();
  if (isValidRealFile(fileStr)) {
    return `${prefix}f_${fileStr}`;
  }
  const idStr = String(raw.id || '').trim();
  if (idStr) {
    return `${prefix}id_${idStr}`;
  }
  return null;
}

function getRecTime(item) {
  if (!item) return 0;
  if (typeof item.updatedAt === 'number' && !isNaN(item.updatedAt)) return item.updatedAt;
  if (item.updatedAt) {
    const parsed = Date.parse(item.updatedAt);
    if (!isNaN(parsed)) return parsed;
  }
  return 0;
}

/**
 * Deduplicate records cleanly without importing any bundled snapshot data.
 */
export function deduplicateRecords(records) {
  if (!Array.isArray(records)) records = [];

  const regularMap = new Map();
  const specialMap = new Map();
  const seenIds = new Set();

  for (const raw of records) {
    if (!raw || raw.isDeleted) continue;
    const rawFile = String(raw.fileNumber || '').trim();
    const fileStr = toLatinDigits(rawFile).trim();
    const isRealFile = isValidRealFile(fileStr);
    const r = { ...raw, fileNumber: fileStr || raw.fileNumber };
    const isSpecial = Boolean(r.isSpecial);
    const targetMap = isSpecial ? specialMap : regularMap;

    if (!r.id) {
      r.id = (isSpecial ? 'sp-' : 'rec-') + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    }

    const key = isRealFile ? ('f_' + fileStr) : ('id_' + r.id);
    if (!targetMap.has(key)) {
      targetMap.set(key, r);
    } else {
      const existing = targetMap.get(key);
      const tExist = getRecTime(existing);
      const tNew = getRecTime(r);
      const winner = tNew >= tExist ? r : existing;
      const loser = tNew >= tExist ? existing : r;
      const merged = { ...loser, ...winner };
      if (winner.status === 'IN_PROGRESS') {
        merged.deliveredDate = null;
        merged.completionDate = null;
        merged.receiverName = '';
        merged.deliveredBy = '';
      } else if (winner.status === 'RETURNED') {
        merged.deliveredDate = null;
        merged.receiverName = '';
        merged.deliveredBy = '';
      }
      targetMap.set(key, merged);
    }
  }

  const allRecords = [...regularMap.values(), ...specialMap.values()];
  const finalRecords = [];

  for (const r of allRecords) {
    let id = String(r.id || '').trim();
    if (!id || seenIds.has(id)) {
      id = (r.isSpecial ? 'sp-' : 'rec-') + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      r.id = id;
    }
    seenIds.add(id);
    finalRecords.push(r);
  }

  return finalRecords.sort((a, b) => {
    if (Boolean(a.isSpecial) !== Boolean(b.isSpecial)) {
      return a.isSpecial ? 1 : -1;
    }
    const numA = parseInt(a.fileNumber, 10) || 0;
    const numB = parseInt(b.fileNumber, 10) || 0;
    return numA - numB;
  });
}

/**
 * Offline read cache only: returns previously synced cloud records (or [] on first visit before Firestore loads).
 */
export function getStoredRecords() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    return deduplicateRecords(parsed);
  } catch (error) {
    console.error('Failed to load cached records from storage:', error);
    return [];
  }
}

export function saveRecords(records) {
  try {
    const cleaned = deduplicateRecords(records);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    const specials = cleaned.filter(r => r && r.isSpecial === true);
    localStorage.setItem(SPECIAL_STORAGE_KEY, JSON.stringify(specials));
  } catch (error) {
    console.error('Failed to cache records locally:', error);
  }
}
