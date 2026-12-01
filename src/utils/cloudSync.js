import { db } from '../firebase';
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  runTransaction
} from 'firebase/firestore';
import {
  getStoredRecords,
  saveRecords,
  deduplicateRecords,
  getStoredTrash,
  saveTrash,
  isValidRealFile,
  getCanonicalRecordKey,
  loadInitialRecordsFallback
} from './storage';
import { getKurdistanDateTime, getLocalTimestamp, toLatinDigits } from './dateUtils';
import { sanitizeStaffForCloud } from './authCrypto';
import {
  getStoredExternalTracking,
  saveExternalTrackingCache,
  mergeExternalTrackingLists,
  compactExternalRecordForCloud
} from './externalTrackingUtils';

export { getLocalTimestamp };

const CHUNK_SIZE = 350;
const EXT_CHUNK_SIZE = 400;
const MAX_TOMBSTONES = 2000;
const MAX_TRASH_ITEMS = 500;
const MAX_LOG_ITEMS = 500;

const DOC_REF = doc(db, 'portal_data', 'electricity_records');
const META_DOC_REF = doc(db, 'portal_data', 'electricity_records_meta');
const getChunkDocRef = (index) => doc(db, 'portal_data', `electricity_records_chunk_${index}`);
const SPECIAL_DOC_REF = doc(db, 'portal_data', 'electricity_special_records');
const TRASH_DOC_REF = doc(db, 'portal_data', 'electricity_trash');
const TOMBSTONES_DOC_REF = doc(db, 'portal_data', 'electricity_tombstones');
const FOOTER_DOC_REF = doc(db, 'portal_data', 'footer_settings');
const LOGS_DOC_REF = doc(db, 'portal_data', 'activity_logs');
const STAFF_DOC_REF = doc(db, 'portal_data', 'staff_accounts');
const WA_DOC_REF = doc(db, 'portal_data', 'whatsapp_template');
const BACKUP_DOC_REF = doc(db, 'portal_data', 'electricity_records_backup');
const BACKUP_META_REF = doc(db, 'portal_data', 'electricity_records_backup_meta');
const getBackupChunkRef = (index) => doc(db, 'portal_data', `electricity_records_backup_chunk_${index}`);

// 100% ISOLATED External Tracking (Daily Excel) Firestore Refs — NEVER touches Room 19 archive docs!
const EXT_META_DOC_REF = doc(db, 'portal_data', 'external_tracking_meta');
const getExtChunkDocRef = (index) => doc(db, 'portal_data', `external_tracking_chunk_${index}`);
let activeExtSavesCount = 0;
let extWriteQueue = Promise.resolve();

const DEFAULT_FOOTER = {
  description: 'پڕۆژەی نیشتمانیی ڕووناکی؛ پڕۆژەی حکومەتی هەرێمی کوردستان و وەزارەتی کارەبا بۆ دابینکردنی کارەبای ٢٤ کاتژمێری و مۆدێرنکردنی خزمەتگوزارییەکانی هاووڵاتیان.',
  hotline: '1992',
  phone: 'نیە',
  hours: 'یەکشەممە - پێنجشەممە (٨:٣٠ بەیانی - ١:٣٠ پاشنیوەڕۆ)',
  location: 'هەرێمی کوردستان - هەولێر - فرۆشیاری وزە ٢',
  websiteName: 'runaki.gov.krd',
  websiteUrl: 'https://runaki.gov.krd',
  copyright: `مافی ئەم سیستەمە پارێزراوە بۆ پڕۆژەی ڕووناکی - حکومەتی هەرێمی کوردستان © ${new Date().getFullYear()}`,
  bottomNote: 'سیستەمی ئەلیکترۆنی پشکنین و بەڕێوەبردنی دۆسیەکانی هاوبەشان'
};

// Precomputed SHA-256 hashes (no plaintext PINs in frontend bundle)
export const DEFAULT_STAFF = [
  {
    id: 'staff-1',
    username: 'aram',
    name: 'ئارام',
    role: 'ADMIN',
    pinHash: 'sha256:42a79f90011046e5aa329be9974c2d7b9e9a0051677b3a3a11a83053b3c82a83',
    title: 'بەڕێوەبەری سەرەکی'
  },
  {
    id: 'staff-2',
    username: 'raad',
    name: 'ڕەعد',
    role: 'ADMIN',
    pinHash: 'sha256:eb4f25ab1359bf1d983c0c9408ed9191394e1e608f09615f2eccdee7043348cd',
    title: 'بەڕێوەبەری سەرەکی'
  }
];

let latestCloudRegular = [];
let latestCloudSpecial = [];
let latestCloudTombstones = {}; // key -> deletedTimestampMs
let hasLoadedCloudRegular = false;
let activeSavesCount = 0;
let cloudWriteQueue = Promise.resolve();

const PERM_DELETED_STORAGE_KEY = 'electricity_portal_permanently_deleted_keys_v2';
const PENDING_OFFLINE_KEY = 'electricity_portal_pending_offline_keys_v1';

/**
 * Compact/Sanitize a record to dramatically reduce JSON size before storing in Firestore.
 * Omits undefined, null, and empty string keys.
 */
function sanitizeRecordForCloud(record) {
  if (!record || typeof record !== 'object') return null;
  const clean = {};
  for (const [key, val] of Object.entries(record)) {
    if (val !== undefined && val !== null && val !== '') {
      clean[key] = val;
    }
  }
  return clean;
}

function getRecordTimestamp(r) {
  if (!r) return 0;
  if (typeof r.updatedAt === 'number' && !isNaN(r.updatedAt)) return r.updatedAt;
  if (r.updatedAt) {
    const t = Date.parse(r.updatedAt);
    if (!isNaN(t) && t > 0) return t;
  }
  return 0;
}

/**
 * Collect all canonical keys identifying a record for tombstones.
 */
export function buildRecordKeys(r) {
  const keys = [];
  if (!r) return keys;
  const isSpecial = Boolean(r.isSpecial);
  const prefix = isSpecial ? 'sp_' : 'reg_';
  const idStr = String(r.id || '').trim();
  if (idStr) {
    keys.push(prefix + 'id_' + idStr);
    keys.push('id_' + idStr);
  }
  const fStr = toLatinDigits(String(r.fileNumber || '')).trim();
  if (fStr && isValidRealFile(fStr)) {
    keys.push(prefix + 'file_' + fStr);
  }
  return keys;
}

// ── Pending Offline Ops Tracking (prevents resurrecting remotely deleted files) ──
function getPendingOfflineKeys() {
  try {
    const raw = localStorage.getItem(PENDING_OFFLINE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch (e) {
    return new Set();
  }
}

function savePendingOfflineKeys(set) {
  try {
    localStorage.setItem(PENDING_OFFLINE_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {}
}

// ── Cloud + Local Tombstone Management ──
function getLocalTombstoneMap() {
  try {
    const raw = localStorage.getItem(PERM_DELETED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveLocalTombstoneMap(map) {
  try {
    const pruned = pruneTombstones(map);
    localStorage.setItem(PERM_DELETED_STORAGE_KEY, JSON.stringify(pruned));
  } catch (e) {}
}

function pruneTombstones(map) {
  const entries = Object.entries(map || {}).filter(([, ts]) => typeof ts === 'number' && ts > 0);
  if (entries.length <= MAX_TOMBSTONES) {
    return Object.fromEntries(entries);
  }
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, MAX_TOMBSTONES));
}

function getMergedTombstoneMap() {
  const merged = { ...getLocalTombstoneMap() };
  for (const [k, ts] of Object.entries(latestCloudTombstones || {})) {
    if (typeof ts === 'number' && (!merged[k] || ts > merged[k])) {
      merged[k] = ts;
    }
  }
  return merged;
}

export function getPermanentlyDeletedKeys() {
  return new Set(Object.keys(getMergedTombstoneMap()));
}

export async function addPermanentlyDeletedRecords(records) {
  const now = Date.now();
  const list = Array.isArray(records) ? records : [records];
  const localMap = getLocalTombstoneMap();
  const addedKeys = [];

  list.forEach(r => {
    buildRecordKeys(r).forEach(k => {
      localMap[k] = now;
      latestCloudTombstones[k] = now;
      addedKeys.push(k);
    });
  });

  if (addedKeys.length === 0) return;
  saveLocalTombstoneMap(localMap);

  // Sync tombstones to Firestore so ALL laptops immediately drop these deleted records
  try {
    let cloudMap = {};
    const snap = await getDoc(TOMBSTONES_DOC_REF);
    if (snap.exists() && snap.data()?.keys) {
      cloudMap = { ...snap.data().keys };
    }
    addedKeys.forEach(k => {
      cloudMap[k] = now;
    });
    const pruned = pruneTombstones(cloudMap);
    latestCloudTombstones = pruned;
    saveLocalTombstoneMap(pruned);
    await setDoc(TOMBSTONES_DOC_REF, {
      keys: pruned,
      lastUpdated: new Date().toISOString()
    });
  } catch (e) {
    console.warn('Could not sync tombstones to cloud:', e);
  }
}

/**
 * Remove record tombstones from local + cloud tombstones and trash when a record is created, saved, or restored.
 */
export async function unmarkAsDeleted(fileNumber, id, isSpecial = false) {
  const keysToRemove = buildRecordKeys({ fileNumber, id, isSpecial });
  if (keysToRemove.length === 0) return;

  const localMap = getLocalTombstoneMap();
  let changed = false;
  keysToRemove.forEach(k => {
    if (k in localMap) {
      delete localMap[k];
      changed = true;
    }
    if (k in latestCloudTombstones) {
      delete latestCloudTombstones[k];
      changed = true;
    }
  });

  if (changed) {
    saveLocalTombstoneMap(localMap);
    try {
      const snap = await getDoc(TOMBSTONES_DOC_REF);
      if (snap.exists() && snap.data()?.keys) {
        const cloudMap = { ...snap.data().keys };
        let cloudChanged = false;
        keysToRemove.forEach(k => {
          if (k in cloudMap) {
            delete cloudMap[k];
            cloudChanged = true;
          }
        });
        if (cloudChanged) {
          latestCloudTombstones = cloudMap;
          await setDoc(TOMBSTONES_DOC_REF, {
            keys: cloudMap,
            lastUpdated: new Date().toISOString()
          });
        }
      }
    } catch (e) {}
  }

  // Also remove from local/cloud trash if present
  try {
    const fStr = toLatinDigits(String(fileNumber || '')).trim();
    const idStr = String(id || '').trim();
    const trash = getStoredTrash();
    const updatedTrash = trash.filter(t => {
      if (idStr && String(t.id || '').trim() === idStr) return false;
      if (fStr && isValidRealFile(fStr) && toLatinDigits(String(t.fileNumber || '')).trim() === fStr && Boolean(t.isSpecial) === Boolean(isSpecial)) return false;
      return true;
    });
    if (updatedTrash.length !== trash.length) {
      saveTrash(updatedTrash);
      saveTrashToCloud(updatedTrash);
    }
  } catch (e) {}
}

function isRecordTombstoned(r, tombstoneMap, trashKeySet) {
  if (!r || r.isDeleted === true) return true;
  const recTs = getRecordTimestamp(r);
  const keys = buildRecordKeys(r);

  for (const k of keys) {
    if (trashKeySet && trashKeySet.has(k)) {
      return true;
    }
    const deletedTs = tombstoneMap ? tombstoneMap[k] : 0;
    if (deletedTs && deletedTs >= recTs) {
      return true;
    }
  }
  return false;
}

function getTrashKeySet(trashList) {
  const set = new Set();
  (trashList || []).forEach(t => {
    buildRecordKeys(t).forEach(k => set.add(k));
  });
  return set;
}

/**
 * Cleanly combines cloud documents (regular + dedicated specials) with ONLY truly pending offline local edits.
 * Cloud is the Single Source of Truth: remotely deleted records are NEVER resurrected from stale localStorage!
 */
export function combineCloudAndLocal(cloudRegular, cloudSpecial, localFallback, options = {}) {
  const { cloudAuthoritative = hasLoadedCloudRegular } = options;
  const map = new Map();
  const tombstoneMap = getMergedTombstoneMap();
  const trashKeySet = getTrashKeySet(getStoredTrash());
  const pendingOffline = getPendingOfflineKeys();

  // 1. Add all cloud regular records
  (cloudRegular || []).forEach(r => {
    if (!r || isRecordTombstoned(r, tombstoneMap, trashKeySet)) return;
    const key = getCanonicalRecordKey(r);
    if (key) map.set(key, { ...r, isSpecial: Boolean(r.isSpecial) });
  });

  // 2. Add all cloud special records
  (cloudSpecial || []).forEach(r => {
    const sp = r ? { ...r, isSpecial: true } : null;
    if (!sp || isRecordTombstoned(sp, tombstoneMap, trashKeySet)) return;
    const key = getCanonicalRecordKey(sp);
    if (key) map.set(key, sp);
  });

  // 3. Reconcile with local records ONLY if offline/pending (never resurrect remotely deleted files!)
  (localFallback || []).forEach(localRec => {
    if (!localRec || isRecordTombstoned(localRec, tombstoneMap, trashKeySet)) return;
    const key = getCanonicalRecordKey(localRec);
    if (!key) return;

    const isPendingLocal = pendingOffline.has(key);

    if (!map.has(key)) {
      // Keep local record ONLY if cloud hasn't loaded yet OR it was explicitly created offline
      if (!cloudAuthoritative || isPendingLocal) {
        map.set(key, localRec);
      }
    } else if (isPendingLocal) {
      const cloudRec = map.get(key);
      if (getRecordTimestamp(localRec) > getRecordTimestamp(cloudRec)) {
        map.set(key, { ...cloudRec, ...localRec });
      }
    }
  });

  return deduplicateRecords(Array.from(map.values())).filter(r => r && !r.isDeleted);
}

/**
 * Fetch fresh authoritative state directly from Firestore before writing (eliminates multi-laptop overwrite races).
 */
async function fetchFreshCloudState() {
  let regulars = [];
  let specials = [];
  let prevTotalChunks = 0;
  let tombstones = {};

  const [metaSnap, specialSnap, tombSnap] = await Promise.all([
    getDoc(META_DOC_REF),
    getDoc(SPECIAL_DOC_REF),
    getDoc(TOMBSTONES_DOC_REF)
  ]);

  if (tombSnap.exists() && tombSnap.data()?.keys) {
    tombstones = { ...tombSnap.data().keys };
  }

  if (specialSnap.exists() && Array.isArray(specialSnap.data()?.records)) {
    specials = specialSnap.data().records.map(r => ({ ...r, isSpecial: true }));
  }

  if (metaSnap.exists()) {
    prevTotalChunks = Number(metaSnap.data()?.totalChunks) || 0;
    if (prevTotalChunks > 0) {
      const chunkSnaps = await Promise.all(
        Array.from({ length: prevTotalChunks }, (_, idx) => getDoc(getChunkDocRef(idx)))
      );
      chunkSnaps.forEach(cs => {
        if (cs.exists() && Array.isArray(cs.data()?.records)) {
          regulars.push(...cs.data().records);
        }
      });
    }
  } else {
    const legacySnap = await getDoc(DOC_REF);
    if (legacySnap.exists() && Array.isArray(legacySnap.data()?.records)) {
      regulars = legacySnap.data().records;
    }
  }

  return { regulars, specials, prevTotalChunks, tombstones };
}

/**
 * Listen to real-time changes for records, specials, and tombstones from Firestore Cloud.
 */
export function subscribeToCloudRecords(onUpdateCallback) {
  let unsubMeta = () => {};
  let unsubChunks = [];
  let unsubSpecial = () => {};
  let unsubTombstones = () => {};
  let unsubLegacy = null;

  const chunkMap = new Map();
  let expectedTotalChunks = 0;
  let reassembleTimeout = null;

  const notifyMerged = () => {
    // Do not let mid-flight chunk snapshots overwrite optimistic local state while a local save is writing
    if (activeSavesCount > 0) return;

    const localRecords = getStoredRecords();
    try {
      const cleaned = combineCloudAndLocal(latestCloudRegular, latestCloudSpecial, localRecords, {
        cloudAuthoritative: hasLoadedCloudRegular
      });
      saveRecords(cleaned);
      onUpdateCallback(cleaned);
    } catch (err) {
      console.error('Failed to combine cloud and local records:', err);
    }
  };

  const rebuildChunksAndNotify = () => {
    if (expectedTotalChunks > 0 && chunkMap.size < expectedTotalChunks) {
      return;
    }

    if (reassembleTimeout) clearTimeout(reassembleTimeout);
    reassembleTimeout = setTimeout(() => {
      const sortedIndices = Array.from(chunkMap.keys()).sort((a, b) => a - b);
      const allRegulars = [];
      for (const idx of sortedIndices) {
        const arr = chunkMap.get(idx);
        if (Array.isArray(arr)) {
          allRegulars.push(...arr);
        }
      }
      hasLoadedCloudRegular = true;
      latestCloudRegular = allRegulars;
      notifyMerged();
    }, 40);
  };

  try {
    // 0. Subscribe to cloud tombstones so deletions on Laptop A immediately remove records on Laptop B
    unsubTombstones = onSnapshot(TOMBSTONES_DOC_REF, (tSnap) => {
      if (tSnap.metadata?.hasPendingWrites) return;
      if (tSnap.exists() && tSnap.data()?.keys) {
        latestCloudTombstones = { ...tSnap.data().keys };
        saveLocalTombstoneMap(getMergedTombstoneMap());
        if (hasLoadedCloudRegular) notifyMerged();
      }
    }, (err) => {
      console.warn('Tombstones subscription note:', err);
    });

    // 1. Subscribe to Meta Document to know how many chunks exist
    unsubMeta = onSnapshot(META_DOC_REF, (metaSnap) => {
      if (metaSnap.metadata?.hasPendingWrites) return;

      if (metaSnap.exists()) {
        const meta = metaSnap.data();
        const totalChunks = Number(meta.totalChunks) || 0;
        expectedTotalChunks = totalChunks;

        if (totalChunks > 0) {
          if (typeof unsubLegacy === 'function') {
            unsubLegacy();
            unsubLegacy = null;
          }
          if (unsubChunks.length !== totalChunks) {
            unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
            unsubChunks = [];
            chunkMap.clear();

            for (let i = 0; i < totalChunks; i++) {
              const chunkIdx = i;
              const u = onSnapshot(getChunkDocRef(chunkIdx), (chunkSnap) => {
                if (chunkSnap.metadata?.hasPendingWrites) return;
                if (chunkSnap.exists()) {
                  const cData = chunkSnap.data();
                  chunkMap.set(chunkIdx, Array.isArray(cData.records) ? cData.records : []);
                } else {
                  chunkMap.set(chunkIdx, []);
                }
                rebuildChunksAndNotify();
              }, (cErr) => {
                console.warn(`Error subscribing to chunk ${chunkIdx}:`, cErr);
              });
              unsubChunks.push(u);
            }
          }
          return;
        } else {
          // Database intentionally has 0 regular chunks
          hasLoadedCloudRegular = true;
          latestCloudRegular = [];
          notifyMerged();
          return;
        }
      }

      // Fallback to legacy single DOC_REF if META does not exist
      if (!unsubLegacy) {
        unsubLegacy = onSnapshot(DOC_REF, async (snapshot) => {
          if (snapshot.metadata?.hasPendingWrites) return;
          if (snapshot.exists()) {
            const data = snapshot.data();
            if (data && Array.isArray(data.records)) {
              hasLoadedCloudRegular = true;
              latestCloudRegular = data.records;
              notifyMerged();
              return;
            }
          }
          const current = getStoredRecords();
          if (current.length > 0) {
            onUpdateCallback(current);
          } else {
            const fallback = await loadInitialRecordsFallback();
            if (fallback.length > 0) onUpdateCallback(fallback);
          }
        }, async (error) => {
          console.warn('Firestore fallback subscription error, using local cache:', error);
          const current = getStoredRecords();
          onUpdateCallback(current.length > 0 ? current : await loadInitialRecordsFallback());
        });
      }
    }, (error) => {
      console.warn('Meta subscription error:', error);
    });

    // 2. Subscribe to dedicated special records document
    unsubSpecial = onSnapshot(SPECIAL_DOC_REF, (snapshot) => {
      if (snapshot.metadata?.hasPendingWrites) return;
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && Array.isArray(data.records)) {
          latestCloudSpecial = data.records;
          notifyMerged();
        }
      }
    }, (error) => {
      console.warn('Special records subscription note:', error);
    });

    return () => {
      if (reassembleTimeout) clearTimeout(reassembleTimeout);
      if (typeof unsubMeta === 'function') unsubMeta();
      unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
      if (typeof unsubSpecial === 'function') unsubSpecial();
      if (typeof unsubTombstones === 'function') unsubTombstones();
      if (typeof unsubLegacy === 'function') unsubLegacy();
    };
  } catch (err) {
    console.error('Failed to subscribe to cloud records:', err);
    onUpdateCallback(getStoredRecords());
    return () => {};
  }
}

/**
 * Pure merge engine for cloud writes:
 * - Preserves concurrent edits made on other laptops
 * - Replaces old cloud copies cleanly when a record's fileNumber or isSpecial flag was edited (no duplicates!)
 * - Respects tombstones & explicit deletes so deleted records never resurrect
 */
export function mergeRecordsForCloudWrite({
  freshAll = [],
  localCleaned = [],
  tombstones = {},
  touchedKeys = [],
  deletedKeys = [],
  unmarkKeys = [],
  replacedKeys = [],
  pendingOfflineKeys = []
}) {
  const touchedSet = new Set(touchedKeys || []);
  const deletedSet = new Set(deletedKeys || []);
  const unmarkSet = new Set(unmarkKeys || []);
  const replacedSet = new Set(replacedKeys || []);
  const pendingSet = new Set(pendingOfflineKeys || []);

  // Track IDs of records explicitly modified in this save so renamed/moved records don't duplicate
  const touchedLocalById = new Map();
  localCleaned.forEach(localRec => {
    if (!localRec || localRec.isDeleted) return;
    const key = getCanonicalRecordKey(localRec);
    const recKeys = buildRecordKeys(localRec);
    const isTouched = (key && touchedSet.has(key)) || recKeys.some(k => touchedSet.has(k));
    const idStr = String(localRec.id || '').trim();
    if (isTouched && idStr) {
      touchedLocalById.set(idStr, localRec);
    }
  });

  const mergedMap = new Map();
  const hasCloudBaseline = freshAll.length > 0;

  freshAll.forEach(cloudRec => {
    if (!cloudRec || cloudRec.isDeleted) return;
    const key = getCanonicalRecordKey(cloudRec);
    if (!key) return;
    const recKeys = buildRecordKeys(cloudRec);
    const recTs = getRecordTimestamp(cloudRec);

    // Drop if explicitly deleted or replaced (e.g. fileNumber renamed or isSpecial toggled)
    if (deletedSet.has(key) || recKeys.some(k => deletedSet.has(k))) return;
    if (replacedSet.has(key) || recKeys.some(k => replacedSet.has(k))) return;

    // Drop stale cloud copy if the exact same record ID was edited locally (even if canonical key changed!)
    const cloudId = String(cloudRec.id || '').trim();
    if (cloudId && touchedLocalById.has(cloudId)) {
      const localEdited = touchedLocalById.get(cloudId);
      const newKey = getCanonicalRecordKey(localEdited);
      if (newKey && newKey !== key) return;
    }

    if (recKeys.some(k => !unmarkSet.has(k) && tombstones[k] && tombstones[k] >= recTs)) return;
    mergedMap.set(key, cloudRec);
  });

  localCleaned.forEach(localRec => {
    if (!localRec || localRec.isDeleted) return;
    const key = getCanonicalRecordKey(localRec);
    if (!key) return;
    const recKeys = buildRecordKeys(localRec);
    const localTs = getRecordTimestamp(localRec);

    if (deletedSet.has(key) || recKeys.some(k => deletedSet.has(k))) return;
    if (recKeys.some(k => !unmarkSet.has(k) && tombstones[k] && tombstones[k] >= localTs)) return;

    const isExplicitlyTouched = touchedSet.has(key) || recKeys.some(k => touchedSet.has(k));
    const isPendingOffline = pendingSet.has(key) || recKeys.some(k => pendingSet.has(k));

    if (!mergedMap.has(key)) {
      // Only add local records absent from cloud if newly created/touched, pending offline, or cloud was empty
      if (!hasCloudBaseline || isExplicitlyTouched || isPendingOffline || touchedSet.size === 0) {
        mergedMap.set(key, localRec);
      }
    } else {
      const cloudRec = mergedMap.get(key);
      const cloudTs = getRecordTimestamp(cloudRec);
      if (isExplicitlyTouched || localTs >= cloudTs) {
        mergedMap.set(key, localRec);
      }
    }
  });

  return deduplicateRecords(Array.from(mergedMap.values())).filter(r => r && !r.isDeleted);
}

/**
 * Save updated records to Firestore Cloud safely across multiple laptops.
 * Serialized through cloudWriteQueue so rapid back-to-back saves NEVER race, while optimistic UI stays instant!
 */
export function saveRecordsToCloud(records, options = {}) {
  const {
    isFullReplace = false,
    touchedKeys = null,
    deletedKeys = null,
    unmarkKeys = null,
    replacedKeys = null
  } = options || {};

  activeSavesCount++;
  const now = Date.now();
  const touchedList = touchedKeys ? Array.from(touchedKeys) : [];
  const deletedList = deletedKeys ? Array.from(deletedKeys) : [];
  const unmarkList = unmarkKeys ? Array.from(unmarkKeys) : [];
  const replacedList = replacedKeys ? Array.from(replacedKeys) : [];

  const localCleaned = deduplicateRecords(records)
    .filter(r => r && !r.isDeleted)
    .map(r => r.updatedAt ? r : { ...r, updatedAt: now });

  // Optimistically persist locally for instant UI responsiveness
  saveRecords(localCleaned);
  try {
    window.dispatchEvent(new CustomEvent('electricity_records_updated', { detail: localCleaned }));
  } catch (e) {}

  const runSerializedWrite = async () => {
    const touchedSet = new Set(touchedList);
    const deletedSet = new Set(deletedList);
    const unmarkSet = new Set(unmarkList);

    try {
      // 1. Fetch latest live cloud state BEFORE writing to prevent multi-laptop race overwrites
      let prevTotalChunks = 0;
      let finalToWrite = localCleaned;
      let mergedTombstones = getMergedTombstoneMap();

      try {
        const fresh = await fetchFreshCloudState();
        prevTotalChunks = fresh.prevTotalChunks;

        // Merge cloud tombstones
        for (const [k, ts] of Object.entries(fresh.tombstones || {})) {
          if (!mergedTombstones[k] || ts > mergedTombstones[k]) {
            mergedTombstones[k] = ts;
          }
        }
        // Apply explicit deletes & unmarks from this operation
        deletedSet.forEach(k => { mergedTombstones[k] = now; });
        unmarkSet.forEach(k => { delete mergedTombstones[k]; });
        latestCloudTombstones = pruneTombstones(mergedTombstones);
        saveLocalTombstoneMap(latestCloudTombstones);

        if (!isFullReplace) {
          finalToWrite = mergeRecordsForCloudWrite({
            freshAll: [...fresh.regulars, ...fresh.specials],
            localCleaned,
            tombstones: latestCloudTombstones,
            touchedKeys: touchedList,
            deletedKeys: deletedList,
            unmarkKeys: unmarkList,
            replacedKeys: replacedList,
            pendingOfflineKeys: Array.from(getPendingOfflineKeys())
          });
        }
      } catch (fetchErr) {
        console.warn('Could not fetch fresh cloud state before merge, proceeding with local state:', fetchErr);
      }

      const safeSpecials = finalToWrite.filter(r => r && r.isSpecial === true);
      const safeRegulars = finalToWrite.filter(r => !r.isSpecial);

      // Update in-memory and local cache with merged result
      latestCloudRegular = safeRegulars;
      latestCloudSpecial = safeSpecials;
      hasLoadedCloudRegular = true;
      saveRecords(finalToWrite);

      // 2. Write tombstones if modified
      if (deletedSet.size > 0 || unmarkSet.size > 0) {
        await setDoc(TOMBSTONES_DOC_REF, {
          keys: latestCloudTombstones,
          lastUpdated: new Date().toISOString()
        });
      }

      // 3. Save special records to dedicated special document
      const sanitizedSpecials = safeSpecials.map(sanitizeRecordForCloud).filter(Boolean);
      await setDoc(SPECIAL_DOC_REF, {
        records: sanitizedSpecials,
        lastUpdated: new Date().toISOString(),
        updatedBy: 'Admin',
        count: sanitizedSpecials.length
      });

      // 4. Chunk regular records into safe 350-item blocks
      const sanitizedRegulars = safeRegulars.map(sanitizeRecordForCloud).filter(Boolean);
      const chunks = [];
      for (let i = 0; i < sanitizedRegulars.length; i += CHUNK_SIZE) {
        chunks.push(sanitizedRegulars.slice(i, i + CHUNK_SIZE));
      }

      await Promise.all(
        chunks.map((chunk, idx) =>
          setDoc(getChunkDocRef(idx), {
            chunkIndex: idx,
            records: chunk,
            count: chunk.length,
            lastUpdated: new Date().toISOString(),
            updatedBy: 'Admin'
          })
        )
      );

      // 5. Update meta manifest document AFTER chunks are written
      await setDoc(META_DOC_REF, {
        totalChunks: chunks.length,
        totalRecords: sanitizedRegulars.length,
        lastUpdated: new Date().toISOString(),
        updatedBy: 'Admin'
      });

      // 6. Clear orphaned chunks using prevTotalChunks read BEFORE overwriting META_DOC_REF!
      if (prevTotalChunks > chunks.length) {
        const cleanupPromises = [];
        for (let c = chunks.length; c < prevTotalChunks; c++) {
          cleanupPromises.push(setDoc(getChunkDocRef(c), { chunkIndex: c, records: [], count: 0 }));
        }
        await Promise.all(cleanupPromises);
      }

      // Backwards compatibility for legacy single-doc listeners if small enough
      if (sanitizedRegulars.length <= 400) {
        try {
          await setDoc(DOC_REF, {
            records: sanitizedRegulars,
            lastUpdated: new Date().toISOString(),
            updatedBy: 'Admin',
            count: sanitizedRegulars.length
          });
        } catch (e) {}
      }

      // Clear pending offline queue for successfully uploaded records
      const pending = getPendingOfflineKeys();
      if (pending.size > 0) {
        finalToWrite.forEach(r => {
          const k = getCanonicalRecordKey(r);
          if (k) pending.delete(k);
        });
        deletedSet.forEach(k => pending.delete(k));
        savePendingOfflineKeys(pending);
      }

      // Broadcast merged final result to React UI only if no newer local save is queued
      if (activeSavesCount <= 1) {
        try {
          window.dispatchEvent(new CustomEvent('electricity_records_updated', { detail: finalToWrite }));
        } catch (e) {}
      }
    } catch (error) {
      console.error('Failed to save records to Firestore Cloud (queued offline):', error);
      // Mark touched keys as pending offline so they survive until connectivity returns
      const pending = getPendingOfflineKeys();
      touchedSet.forEach(k => pending.add(k));
      savePendingOfflineKeys(pending);
    } finally {
      setTimeout(() => {
        activeSavesCount = Math.max(0, activeSavesCount - 1);
      }, 600);
    }
  };

  cloudWriteQueue = cloudWriteQueue.then(runSerializedWrite, runSerializedWrite);
  return cloudWriteQueue;
}

/**
 * Listen to real-time changes for Trash (Recycle Bin) from Firestore Cloud.
 */
export function subscribeToCloudTrash(onUpdateCallback) {
  try {
    const unsubscribe = onSnapshot(TRASH_DOC_REF, (snapshot) => {
      if (snapshot.metadata?.hasPendingWrites) return;
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && Array.isArray(data.trashRecords)) {
          saveTrash(data.trashRecords);
          onUpdateCallback(data.trashRecords);
          return;
        }
      }
      onUpdateCallback(getStoredTrash());
    }, (error) => {
      console.warn('Firestore real-time trash subscription error, using local storage:', error);
      onUpdateCallback(getStoredTrash());
    });

    return unsubscribe;
  } catch (err) {
    console.error('Failed to subscribe to cloud trash:', err);
    onUpdateCallback(getStoredTrash());
    return () => {};
  }
}

/**
 * Save updated Trash records to Firestore Cloud (sanitized & capped under 1MB limit).
 */
export async function saveTrashToCloud(trashRecords) {
  try {
    const list = (Array.isArray(trashRecords) ? trashRecords : [])
      .slice(0, MAX_TRASH_ITEMS)
      .map(sanitizeRecordForCloud)
      .filter(Boolean);
    saveTrash(list);
    await setDoc(TRASH_DOC_REF, {
      trashRecords: list,
      lastUpdated: new Date().toISOString(),
      count: list.length
    });
  } catch (error) {
    console.error('Failed to save trash records to Firestore Cloud:', error);
  }
}

/**
 * Subscribe to Live Footer Settings from Cloud Firestore.
 */
export function subscribeToFooterSettings(onUpdateCallback) {
  try {
    const unsubscribe = onSnapshot(FOOTER_DOC_REF, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data) {
          const merged = { ...DEFAULT_FOOTER, ...data };
          localStorage.setItem('footer_description', merged.description || '');
          localStorage.setItem('footer_hotline', merged.hotline || '');
          localStorage.setItem('footer_phone', merged.phone || '');
          localStorage.setItem('footer_hours', merged.hours || '');
          localStorage.setItem('footer_location', merged.location || '');
          localStorage.setItem('footer_website_name', merged.websiteName || '');
          localStorage.setItem('footer_website_url', merged.websiteUrl || '');
          localStorage.setItem('footer_copyright', merged.copyright || '');
          localStorage.setItem('footer_bottom_note', merged.bottomNote || '');
          onUpdateCallback(merged);
          return;
        }
      }
      onUpdateCallback(DEFAULT_FOOTER);
    }, (err) => {
      console.warn('Footer cloud sync error:', err);
      onUpdateCallback(DEFAULT_FOOTER);
    });

    return unsubscribe;
  } catch (err) {
    console.error('Failed to subscribe to footer settings:', err);
    onUpdateCallback(DEFAULT_FOOTER);
    return () => {};
  }
}

/**
 * Save updated footer settings to Firestore Cloud for all users.
 */
export async function saveFooterSettingsToCloud(settings) {
  try {
    localStorage.setItem('footer_description', settings.description || '');
    localStorage.setItem('footer_hotline', settings.hotline || '');
    localStorage.setItem('footer_phone', settings.phone || '');
    localStorage.setItem('footer_hours', settings.hours || '');
    localStorage.setItem('footer_location', settings.location || '');
    localStorage.setItem('footer_website_name', settings.websiteName || '');
    localStorage.setItem('footer_website_url', settings.websiteUrl || '');
    localStorage.setItem('footer_copyright', settings.copyright || '');
    localStorage.setItem('footer_bottom_note', settings.bottomNote || '');
    window.dispatchEvent(new Event('footer_settings_updated'));

    await setDoc(FOOTER_DOC_REF, {
      ...settings,
      lastUpdated: new Date().toISOString()
    });
  } catch (error) {
    console.error('Failed to save footer settings to cloud:', error);
  }
}

/**
 * Subscribe to Live Activity Logs from Firestore Cloud and local updates.
 */
export function subscribeToActivityLogs(onUpdateCallback) {
  try {
    try {
      const cached = JSON.parse(localStorage.getItem('electricity_activity_logs') || '[]');
      if (Array.isArray(cached) && cached.length > 0) {
        onUpdateCallback(cached);
      }
    } catch (e) {}

    const handleLocalUpdate = (e) => {
      if (e?.detail && Array.isArray(e.detail)) {
        onUpdateCallback(e.detail);
      }
    };
    window.addEventListener('activity_log_updated', handleLocalUpdate);

    const unsubscribe = onSnapshot(LOGS_DOC_REF, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && Array.isArray(data.logs)) {
          localStorage.setItem('electricity_activity_logs', JSON.stringify(data.logs));
          onUpdateCallback(data.logs);
          return;
        }
      }
      try {
        const cached = JSON.parse(localStorage.getItem('electricity_activity_logs') || '[]');
        onUpdateCallback(cached);
      } catch (e) {
        onUpdateCallback([]);
      }
    }, (err) => {
      console.warn('Activity logs subscription error:', err);
      try {
        const cached = JSON.parse(localStorage.getItem('electricity_activity_logs') || '[]');
        onUpdateCallback(cached);
      } catch (e) {
        onUpdateCallback([]);
      }
    });

    return () => {
      window.removeEventListener('activity_log_updated', handleLocalUpdate);
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  } catch (err) {
    console.error('Failed to subscribe to activity logs:', err);
    return () => {};
  }
}

function compactLogDetails(details) {
  if (!details || typeof details !== 'object') return {};
  const allowed = ['fileNumber', 'citizenName', 'status', 'kycStatus', 'count', 'length'];
  const compact = {};
  for (const k of allowed) {
    if (details[k] !== undefined && details[k] !== null && details[k] !== '') {
      compact[k] = details[k];
    }
  }
  return compact;
}

/**
 * Log an activity atomically to Firestore Cloud (compact payload + 500-entry cap so it never hits 1MB).
 */
export async function logActivity(type, title, details = {}) {
  try {
    const activeStaff = JSON.parse(localStorage.getItem('electricity_active_staff') || 'null');
    const userName = activeStaff?.name ? `${activeStaff.name} (${activeStaff.title || 'ژووری ١٩'})` : 'کارمەندی ژووری ١٩';

    const newLog = {
      id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      type,
      title,
      details: compactLogDetails(details),
      timestamp: getLocalTimestamp(true),
      user: userName
    };

    let localLogs = [];
    try {
      localLogs = JSON.parse(localStorage.getItem('electricity_activity_logs') || '[]');
    } catch (e) {}

    const optimistic = [newLog, ...(Array.isArray(localLogs) ? localLogs : [])].slice(0, MAX_LOG_ITEMS);
    localStorage.setItem('electricity_activity_logs', JSON.stringify(optimistic));
    window.dispatchEvent(new CustomEvent('activity_log_updated', { detail: optimistic }));

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(LOGS_DOC_REF);
        const existing = (snap.exists() && Array.isArray(snap.data()?.logs)) ? snap.data().logs : [];
        const combined = [newLog, ...existing.filter(l => l?.id !== newLog.id)].slice(0, MAX_LOG_ITEMS);
        tx.set(LOGS_DOC_REF, {
          logs: combined,
          lastUpdated: getLocalTimestamp(true)
        }, { merge: true });
      });
    } catch (txErr) {
      // Fallback non-transactional write if offline/contention
      await setDoc(LOGS_DOC_REF, {
        logs: optimistic,
        lastUpdated: getLocalTimestamp(true)
      }, { merge: true });
    }
  } catch (err) {
    console.error('Failed to log activity to cloud:', err);
  }
}

/**
 * Subscribe to Staff accounts list from Firestore Cloud.
 */
export function subscribeToStaffAccounts(onUpdateCallback) {
  try {
    const unsubscribe = onSnapshot(STAFF_DOC_REF, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && Array.isArray(data.staff) && data.staff.length > 0) {
          localStorage.setItem('electricity_staff_list', JSON.stringify(data.staff));
          onUpdateCallback(data.staff);
          return;
        }
      }
      try {
        const cached = JSON.parse(localStorage.getItem('electricity_staff_list') || 'null');
        onUpdateCallback(cached || DEFAULT_STAFF);
      } catch (e) {
        onUpdateCallback(DEFAULT_STAFF);
      }
    }, (err) => {
      console.warn('Staff accounts subscription error:', err);
      try {
        const cached = JSON.parse(localStorage.getItem('electricity_staff_list') || 'null');
        onUpdateCallback(cached || DEFAULT_STAFF);
      } catch (e) {
        onUpdateCallback(DEFAULT_STAFF);
      }
    });

    return unsubscribe;
  } catch (err) {
    console.error('Failed to subscribe to staff accounts:', err);
    return () => {};
  }
}

/**
 * Save staff accounts to Firestore Cloud (always strips plaintext PINs and stores SHA-256 pinHash).
 */
export async function saveStaffAccountsToCloud(staffList) {
  try {
    const safeList = (Array.isArray(staffList) ? staffList : [])
      .map(sanitizeStaffForCloud)
      .filter(Boolean);
    localStorage.setItem('electricity_staff_list', JSON.stringify(safeList));
    await setDoc(STAFF_DOC_REF, {
      staff: safeList,
      lastUpdated: new Date().toISOString()
    });
  } catch (err) {
    console.error('Failed to save staff accounts to cloud:', err);
  }
}

/**
 * Subscribe to WhatsApp Message Template from Firestore Cloud.
 */
export function subscribeToWhatsAppTemplate(onUpdateCallback) {
  try {
    const initialLocal = localStorage.getItem('electricity_whatsapp_template');
    if (initialLocal) {
      onUpdateCallback(initialLocal);
    }

    const unsubscribe = onSnapshot(WA_DOC_REF, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && data.template && typeof data.template === 'string') {
          localStorage.setItem('electricity_whatsapp_template', data.template);
          onUpdateCallback(data.template);
          return;
        }
      }
      const local = localStorage.getItem('electricity_whatsapp_template');
      if (local) onUpdateCallback(local);
    }, (err) => {
      console.warn('WhatsApp template cloud sync error, using local:', err);
      const local = localStorage.getItem('electricity_whatsapp_template');
      if (local) onUpdateCallback(local);
    });

    return unsubscribe;
  } catch (err) {
    console.error('Failed to subscribe to whatsapp template:', err);
    return () => {};
  }
}

/**
 * Save WhatsApp template to Firestore Cloud and local cache.
 */
export async function saveWhatsAppTemplateToCloud(template) {
  try {
    if (template && typeof template === 'string') {
      localStorage.setItem('electricity_whatsapp_template', template);
      window.dispatchEvent(new CustomEvent('whatsapp_template_updated', { detail: template }));
      await setDoc(WA_DOC_REF, {
        template,
        lastUpdated: new Date().toISOString()
      });
    }
  } catch (err) {
    console.error('Failed to save whatsapp template to cloud:', err);
  }
}

/**
 * Chunked Cloud Backup & Restore (handles any number of records without hitting Firestore's 1MB limit!).
 */
export async function takeCloudBackup(records, reason = 'باکئەپی دەستی لەلایەن بەڕێوەبەر') {
  try {
    if (!Array.isArray(records) || !records.length) return false;
    const sanitized = deduplicateRecords(records).map(sanitizeRecordForCloud).filter(Boolean);
    const chunks = [];
    for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
      chunks.push(sanitized.slice(i, i + CHUNK_SIZE));
    }

    // Read previous backup chunk count before overwriting meta
    let prevChunks = 0;
    try {
      const prevMeta = await getDoc(BACKUP_META_REF);
      if (prevMeta.exists()) prevChunks = Number(prevMeta.data()?.totalChunks) || 0;
    } catch (e) {}

    const timestampIso = new Date().toISOString();
    const timestampFormatted = getLocalTimestamp(true);

    await Promise.all(
      chunks.map((chunk, idx) =>
        setDoc(getBackupChunkRef(idx), {
          chunkIndex: idx,
          records: chunk,
          count: chunk.length,
          backupTimestamp: timestampIso
        })
      )
    );

    const metaPayload = {
      totalChunks: chunks.length,
      count: sanitized.length,
      backupTimestamp: timestampIso,
      timestampFormatted,
      reason
    };
    await setDoc(BACKUP_META_REF, metaPayload);

    // Clean up orphaned backup chunks if backup shrunk
    if (prevChunks > chunks.length) {
      for (let c = chunks.length; c < prevChunks; c++) {
        await setDoc(getBackupChunkRef(c), { chunkIndex: c, records: [], count: 0 });
      }
    }

    try {
      localStorage.setItem('electricity_portal_records_safety_backup', JSON.stringify(sanitized));
      localStorage.setItem('electricity_portal_backup_time', timestampIso);
    } catch (e) {}

    return metaPayload;
  } catch (err) {
    console.error('Failed to save chunked cloud backup:', err);
    return false;
  }
}

export async function getLatestCloudBackup() {
  try {
    const metaSnap = await getDoc(BACKUP_META_REF);
    if (metaSnap.exists()) {
      const meta = metaSnap.data();
      const totalChunks = Number(meta.totalChunks) || 0;
      if (totalChunks > 0) {
        const chunkSnaps = await Promise.all(
          Array.from({ length: totalChunks }, (_, idx) => getDoc(getBackupChunkRef(idx)))
        );
        const allRecords = [];
        chunkSnaps.forEach(cs => {
          if (cs.exists() && Array.isArray(cs.data()?.records)) {
            allRecords.push(...cs.data().records);
          }
        });
        return { ...meta, records: allRecords };
      }
    }

    // Fallback to legacy single-doc backup if chunked backup doesn't exist yet
    const legacySnap = await getDoc(BACKUP_DOC_REF);
    if (legacySnap.exists()) {
      return legacySnap.data();
    }
    return null;
  } catch (err) {
    console.error('Failed to get cloud backup:', err);
    return null;
  }
}

// ════════════════════════════════════════════════════════════════════════════
// 100% ISOLATED EXTERNAL TRACKING (DAILY EXCEL) CLOUD SYNC
// Stored strictly under portal_data/external_tracking_meta + chunk_0..N.
// Zero interaction with electricity_records_* / specials / trash / tombstones.
// ════════════════════════════════════════════════════════════════════════════

/**
 * Subscribe to the isolated External Tracking dataset in real time from Firestore Cloud.
 */
export function subscribeToExternalTracking(onUpdateCallback) {
  let unsubMeta = () => {};
  let unsubChunks = [];
  const chunkMap = new Map();
  let expectedTotalChunks = 0;
  let latestMeta = null;
  let reassembleTimeout = null;

  // Emit cached data immediately for instant UI load
  try {
    const cached = getStoredExternalTracking();
    if (cached.records.length > 0 || cached.meta) {
      onUpdateCallback(cached);
    }
  } catch (e) {}

  const handleLocalExtUpdate = (e) => {
    if (e?.detail && Array.isArray(e.detail.records)) {
      onUpdateCallback(e.detail);
    }
  };
  try {
    window.addEventListener('external_tracking_updated', handleLocalExtUpdate);
  } catch (e) {}

  const rebuildAndNotify = () => {
    if (activeExtSavesCount > 0) return;
    if (expectedTotalChunks > 0 && chunkMap.size < expectedTotalChunks) return;

    if (reassembleTimeout) clearTimeout(reassembleTimeout);
    reassembleTimeout = setTimeout(() => {
      if (activeExtSavesCount > 0) return;
      const sorted = Array.from(chunkMap.keys()).sort((a, b) => a - b);
      const all = [];
      for (const idx of sorted) {
        const arr = chunkMap.get(idx);
        if (Array.isArray(arr)) all.push(...arr);
      }
      saveExternalTrackingCache(all, latestMeta);
      onUpdateCallback({ records: all, meta: latestMeta });
    }, 50);
  };

  try {
    unsubMeta = onSnapshot(EXT_META_DOC_REF, (metaSnap) => {
      if (metaSnap.metadata?.hasPendingWrites) return;
      if (!metaSnap.exists()) {
        unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
        unsubChunks = [];
        chunkMap.clear();
        expectedTotalChunks = 0;
        latestMeta = null;
        saveExternalTrackingCache([], null);
        onUpdateCallback({ records: [], meta: null });
        return;
      }

      const meta = metaSnap.data() || {};
      latestMeta = meta;
      const totalChunks = Number(meta.totalChunks) || 0;
      expectedTotalChunks = totalChunks;

      if (totalChunks === 0) {
        unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
        unsubChunks = [];
        chunkMap.clear();
        saveExternalTrackingCache([], meta);
        onUpdateCallback({ records: [], meta });
        return;
      }

      if (unsubChunks.length !== totalChunks) {
        unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
        unsubChunks = [];
        chunkMap.clear();

        for (let i = 0; i < totalChunks; i++) {
          const idx = i;
          const u = onSnapshot(getExtChunkDocRef(idx), (chunkSnap) => {
            if (chunkSnap.metadata?.hasPendingWrites) return;
            if (chunkSnap.exists() && Array.isArray(chunkSnap.data()?.records)) {
              chunkMap.set(idx, chunkSnap.data().records);
            } else {
              chunkMap.set(idx, []);
            }
            rebuildAndNotify();
          }, (cErr) => {
            console.warn(`External tracking chunk ${idx} subscription error:`, cErr);
          });
          unsubChunks.push(u);
        }
      } else {
        // Metadata updated with same chunk count — re-emit with updated meta
        rebuildAndNotify();
      }
    }, (err) => {
      console.warn('External tracking meta subscription error, using local cache:', err);
      const cached = getStoredExternalTracking();
      onUpdateCallback(cached);
    });

    return () => {
      if (reassembleTimeout) clearTimeout(reassembleTimeout);
      try {
        window.removeEventListener('external_tracking_updated', handleLocalExtUpdate);
      } catch (e) {}
      if (typeof unsubMeta === 'function') unsubMeta();
      unsubChunks.forEach(fn => { try { fn(); } catch (e) {} });
    };
  } catch (err) {
    console.error('Failed to subscribe to external tracking:', err);
    return () => {};
  }
}

/**
 * Save isolated External Tracking records to Firestore Cloud (chunked 400/doc).
 * Supports mode: 'replace' (default for daily fresh Excel) or 'merge'.
 */
export function saveExternalTrackingToCloud(incomingRecords, options = {}) {
  const {
    mode = 'replace',
    sourceFileName = '',
    uploadedBy = 'Admin',
    convertedCalledCount = 0
  } = options || {};

  activeExtSavesCount++;

  const runSave = async () => {
    try {
      let prevTotalChunks = 0;
      let existingCloudRecords = [];

      try {
        const metaSnap = await getDoc(EXT_META_DOC_REF);
        if (metaSnap.exists()) {
          prevTotalChunks = Number(metaSnap.data()?.totalChunks) || 0;
          if (mode === 'merge' && prevTotalChunks > 0) {
            const snaps = await Promise.all(
              Array.from({ length: prevTotalChunks }, (_, idx) => getDoc(getExtChunkDocRef(idx)))
            );
            snaps.forEach(s => {
              if (s.exists() && Array.isArray(s.data()?.records)) {
                existingCloudRecords.push(...s.data().records);
              }
            });
          }
        }
      } catch (e) {
        console.warn('Could not read existing external tracking metadata before save:', e);
      }

      const finalRecords = mode === 'merge'
        ? mergeExternalTrackingLists(existingCloudRecords, incomingRecords).records
        : mergeExternalTrackingLists([], incomingRecords).records;

      const compacted = finalRecords.map(compactExternalRecordForCloud).filter(Boolean);
      const doneCount = compacted.filter(r => r.status === 'DONE').length;
      const pendingCount = compacted.filter(r => r.status === 'PENDING').length;

      const chunks = [];
      for (let i = 0; i < compacted.length; i += EXT_CHUNK_SIZE) {
        chunks.push(compacted.slice(i, i + EXT_CHUNK_SIZE));
      }

      const timestampIso = new Date().toISOString();
      const timestampFormatted = getLocalTimestamp(true);
      const metaPayload = {
        totalChunks: chunks.length,
        totalRecords: compacted.length,
        doneCount,
        pendingCount,
        convertedCalledCount: Number(convertedCalledCount) || 0,
        sourceFileName: sourceFileName || '',
        uploadedBy: uploadedBy || 'Admin',
        lastUpdated: timestampIso,
        lastUpdatedFormatted: timestampFormatted
      };

      // Optimistic local cache & same-tab update
      saveExternalTrackingCache(compacted, metaPayload);
      try {
        window.dispatchEvent(new CustomEvent('external_tracking_updated', {
          detail: { records: compacted, meta: metaPayload }
        }));
      } catch (e) {}

      // Write all chunks first, then meta manifest, then clear any orphaned chunks
      await Promise.all(
        chunks.map((chunk, idx) =>
          setDoc(getExtChunkDocRef(idx), {
            chunkIndex: idx,
            records: chunk,
            count: chunk.length,
            lastUpdated: timestampIso
          })
        )
      );

      await setDoc(EXT_META_DOC_REF, metaPayload);

      if (prevTotalChunks > chunks.length) {
        const cleanups = [];
        for (let c = chunks.length; c < prevTotalChunks; c++) {
          cleanups.push(setDoc(getExtChunkDocRef(c), { chunkIndex: c, records: [], count: 0 }));
        }
        await Promise.all(cleanups);
      }

      return { records: compacted, meta: metaPayload };
    } catch (err) {
      console.error('Failed to save external tracking to Firestore Cloud:', err);
      throw err;
    } finally {
      setTimeout(() => {
        activeExtSavesCount = Math.max(0, activeExtSavesCount - 1);
      }, 600);
    }
  };

  extWriteQueue = extWriteQueue.then(runSave, runSave);
  return extWriteQueue;
}

/**
 * Clear ONLY the isolated External Tracking dataset (never affects Room 19 files).
 */
export function clearExternalTrackingCloud(uploadedBy = 'Admin') {
  return saveExternalTrackingToCloud([], {
    mode: 'replace',
    sourceFileName: '',
    uploadedBy,
    convertedCalledCount: 0
  });
}
