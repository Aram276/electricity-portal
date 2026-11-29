import { getKurdistanDateTime, toLatinDigits } from './dateUtils';

const STORAGE_KEY = 'electricity_portal_records_v2_real';
const SPECIAL_STORAGE_KEY = 'electricity_portal_special_records_v1';
const ADMIN_KEY = 'electricity_portal_admin_session';
const TRASH_STORAGE_KEY = 'electricity_portal_trash_records_v1';

/**
 * Lazy-load bundled fallback records ONLY when explicitly requested (e.g. factory reset or offline cold start).
 * Avoids bundling 1.12 MB of static JSON into the initial JS payload.
 */
export async function loadInitialRecordsFallback() {
  try {
    const mod = await import('../data/initialData');
    return Array.isArray(mod.INITIAL_RECORDS) ? deduplicateRecords(mod.INITIAL_RECORDS) : [];
  } catch (e) {
    console.warn('Could not load initial fallback records:', e);
    return [];
  }
}

/**
 * Check if a file number is a real, assigned numeric/alphanumeric file number.
 * Returns false for placeholder strings like 'نیە', 'نادیار', '-', '0', empty strings, etc.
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
  if (!isNaN(parsed) && parsed === 0 && /^[0]+$/.test(latin)) return false;
  return true;
}

/**
 * Compute a stable canonical key for any record (separating regular vs special).
 */
export function getCanonicalRecordKey(r) {
  if (!r) return null;
  const isSpecial = Boolean(r.isSpecial);
  const prefix = isSpecial ? 'sp_' : 'reg_';
  const fileStr = toLatinDigits(String(r.fileNumber || '')).trim();
  if (isValidRealFile(fileStr)) return prefix + 'file_' + fileStr;
  const idStr = String(r.id || '').trim();
  if (idStr) return prefix + 'id_' + idStr;
  return null;
}

/**
 * Get stored special records from dedicated local storage key (NEVER resurrects deleted items from INITIAL_RECORDS).
 */
export function getStoredSpecialRecords() {
  try {
    const data = localStorage.getItem(SPECIAL_STORAGE_KEY);
    const parsed = data ? JSON.parse(data) : [];
    if (!Array.isArray(parsed)) return [];
    const trash = getStoredTrash();
    const trashIds = new Set(trash.map(t => String(t?.id || '').trim()).filter(Boolean));
    return parsed.filter(r => r && !r.isDeleted && !trashIds.has(String(r.id || '').trim()));
  } catch (e) {
    return [];
  }
}

/**
 * Save special records directly to dedicated local storage key.
 */
export function saveSpecialRecords(specialRecords) {
  try {
    const list = Array.isArray(specialRecords) ? specialRecords : [];
    localStorage.setItem(SPECIAL_STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    console.warn('Failed to save special records to storage:', e);
  }
}

/**
 * Deduplicate records array by id and fileNumber, ensuring both regular records and special records
 * coexist cleanly, never dropping active files and preserving the latest updates.
 */
export function deduplicateRecords(records) {
  if (!Array.isArray(records)) records = [];

  const regularMap = new Map();
  const specialMap = new Map();
  const seenIds = new Set();

  const getRecTime = (item) => {
    if (!item) return 0;
    if (typeof item.updatedAt === 'number') return item.updatedAt;
    if (item.updatedAt) {
      const parsed = Date.parse(item.updatedAt);
      if (!isNaN(parsed)) return parsed;
    }
    return 0;
  };

  for (const raw of records) {
    if (!raw || raw.isDeleted) continue;
    const rawFile = String(raw.fileNumber || '').trim();
    const fileStr = toLatinDigits(rawFile).trim();
    const isRealFile = isValidRealFile(fileStr);
    const r = { ...raw, fileNumber: fileStr || raw.fileNumber };
    const isSpecial = Boolean(r.isSpecial);

    const targetMap = isSpecial ? specialMap : regularMap;
    if (isSpecial) {
      if (!r.id || r.id.startsWith('rec-')) {
        r.id = 'sp-' + (r.id ? r.id : (Date.now() + '-' + Math.random().toString(36).slice(2, 7)));
      }
    } else if (!r.id) {
      r.id = 'rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    }

    const key = isRealFile ? ('f_' + fileStr) : ('id_' + (r.id || Math.random()));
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

  // Sort numerically: Regular files first (sorted by fileNumber), then Special files (sorted by fileNumber)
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
 * Read cached records from localStorage ONLY (NEVER re-injects INITIAL_RECORDS over deleted items).
 */
export function getStoredRecords() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    return deduplicateRecords(parsed);
  } catch (error) {
    console.error('Failed to load records from localStorage:', error);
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
    console.error('Failed to save to storage:', error);
  }
}

export async function resetToDemoRecords() {
  const initial = await loadInitialRecordsFallback();
  saveRecords(initial);
  return initial;
}

export function markAsDelivered(recordId, receiverName = '', customDate = null, kycStatusOrBool = 'DONE_BY_US', nationalId = '') {
  const records = getStoredRecords();
  const now = customDate || getKurdistanDateTime(false);
  const nowTs = Date.now();
  const resolvedKyc = typeof kycStatusOrBool === 'string'
    ? kycStatusOrBool
    : (kycStatusOrBool ? 'DONE_BY_US' : 'PENDING');
  const isKycDone = resolvedKyc === 'DONE_BY_US' || resolvedKyc === 'PRE_VERIFIED';

  const updated = records.map(r => {
    if (r.id === recordId) {
      return {
        ...r,
        status: 'DELIVERED',
        deliveredDate: now,
        receiverName: receiverName || (r.hasRealName ? r.citizenName : 'هاوبەشی کارەبا'),
        isKycDone,
        kycStatus: resolvedKyc,
        kycType: resolvedKyc,
        nationalId: nationalId || r.nationalId || '',
        updatedAt: nowTs,
        notes: (r.notes ? r.notes + ' | ' : '') + `تەسلیم کرایەوە لە [${now}]`
      };
    }
    return r;
  });

  const cleaned = deduplicateRecords(updated);
  saveRecords(cleaned);
  return cleaned;
}

export function getStoredTrash() {
  try {
    const data = localStorage.getItem(TRASH_STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Failed to load trash from storage:', error);
    return [];
  }
}

export function saveTrash(trashRecords) {
  try {
    localStorage.setItem(TRASH_STORAGE_KEY, JSON.stringify(Array.isArray(trashRecords) ? trashRecords : []));
  } catch (error) {
    console.error('Failed to save trash to storage:', error);
  }
}

export function isAdminAuthenticated() {
  try {
    const loggedOut = localStorage.getItem('electricity_portal_admin_logged_out') === 'true';
    if (loggedOut) return false;
    return (
      Boolean(localStorage.getItem('electricity_active_staff')) &&
      (sessionStorage.getItem(ADMIN_KEY) === 'true' || localStorage.getItem(ADMIN_KEY) === 'true')
    );
  } catch (e) {
    return false;
  }
}

export function setAdminAuthenticated(val) {
  try {
    if (val) {
      sessionStorage.setItem(ADMIN_KEY, 'true');
      localStorage.setItem(ADMIN_KEY, 'true');
    } else {
      sessionStorage.removeItem(ADMIN_KEY);
      localStorage.removeItem(ADMIN_KEY);
      localStorage.removeItem('electricity_active_staff');
    }
  } catch (e) {}
}
