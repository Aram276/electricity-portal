import { db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  getStoredRecords,
  saveRecords,
  deduplicateRecords,
  isValidRealFile,
  getCanonicalRecordKey
} from './storage';
import { getLocalTimestamp, toLatinDigits } from './dateUtils';
import { getStoredExternalTracking, saveExternalTrackingCache } from './externalTrackingUtils';

export { getLocalTimestamp };

// STRICTLY READ-ONLY CITIZEN CLOUD SYNC
// No admin credentials, no PINs, no Firestore write functions are bundled in the citizen portal.
const DOC_REF = doc(db, 'portal_data', 'electricity_records');
const META_DOC_REF = doc(db, 'portal_data', 'electricity_records_meta');
const getChunkDocRef = (index) => doc(db, 'portal_data', `electricity_records_chunk_${index}`);
const SPECIAL_DOC_REF = doc(db, 'portal_data', 'electricity_special_records');
const TRASH_DOC_REF = doc(db, 'portal_data', 'electricity_trash');
const TOMBSTONES_DOC_REF = doc(db, 'portal_data', 'electricity_tombstones');
const FOOTER_DOC_REF = doc(db, 'portal_data', 'footer_settings');
const EXT_META_DOC_REF = doc(db, 'portal_data', 'external_tracking_meta');
const getExtChunkDocRef = (index) => doc(db, 'portal_data', `external_tracking_chunk_${index}`);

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

function getRecordTimestamp(r) {
  if (!r) return 0;
  if (typeof r.updatedAt === 'number' && !isNaN(r.updatedAt)) return r.updatedAt;
  if (r.updatedAt) {
    const t = Date.parse(r.updatedAt);
    if (!isNaN(t) && t > 0) return t;
  }
  return 0;
}

function buildRecordKeys(r) {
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
  if (isValidRealFile(fStr)) {
    keys.push(prefix + 'file_' + fStr);
    keys.push(prefix + 'f_' + fStr);
  }
  return keys;
}

function isRecordExcluded(r, tombstoneMap, trashKeySet) {
  if (!r || r.isDeleted === true) return true;
  const recTs = getRecordTimestamp(r);
  const keys = buildRecordKeys(r);
  for (const k of keys) {
    if (trashKeySet.has(k)) return true;
    const deletedTs = tombstoneMap[k] || 0;
    if (deletedTs && deletedTs >= recTs) return true;
  }
  return false;
}

/**
 * Subscribe read-only to authoritative live cloud records (chunks + specials),
 * automatically filtering out records moved to trash or tombstoned by admins.
 */
export function subscribeToCloudRecords(onUpdateCallback) {
  let latestCloudRegular = [];
  let latestCloudSpecial = [];
  let latestCloudTombstones = {};
  let latestCloudTrash = [];
  let hasLoadedRegular = false;

  let unsubMeta = () => {};
  let unsubChunks = [];
  let unsubSpecial = () => {};
  let unsubTrash = () => {};
  let unsubTombstones = () => {};
  let unsubLegacy = null;

  const chunkMap = new Map();
  let expectedTotalChunks = 0;
  let reassembleTimeout = null;

  const emitAuthoritative = () => {
    if (!hasLoadedRegular) return;

    const trashKeySet = new Set();
    latestCloudTrash.forEach(t => {
      buildRecordKeys(t).forEach(k => trashKeySet.add(k));
    });

    const map = new Map();

    latestCloudRegular.forEach(r => {
      if (!r || isRecordExcluded(r, latestCloudTombstones, trashKeySet)) return;
      const key = getCanonicalRecordKey(r);
      if (key) map.set(key, { ...r, isSpecial: Boolean(r.isSpecial) });
    });

    latestCloudSpecial.forEach(r => {
      const sp = r ? { ...r, isSpecial: true } : null;
      if (!sp || isRecordExcluded(sp, latestCloudTombstones, trashKeySet)) return;
      const key = getCanonicalRecordKey(sp);
      if (key) map.set(key, sp);
    });

    const cleaned = deduplicateRecords(Array.from(map.values())).filter(r => r && !r.isDeleted);
    saveRecords(cleaned);
    onUpdateCallback(cleaned);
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
      latestCloudRegular = allRegulars;
      hasLoadedRegular = true;
      emitAuthoritative();
    }, 80);
  };

  try {
    // 1. Subscribe to Cloud Tombstones
    unsubTombstones = onSnapshot(TOMBSTONES_DOC_REF, (snap) => {
      latestCloudTombstones = (snap.exists() && snap.data()?.keys) ? { ...snap.data().keys } : {};
      emitAuthoritative();
    }, () => {});

    // 2. Subscribe to Cloud Trash so soft-deleted files disappear immediately for citizens
    unsubTrash = onSnapshot(TRASH_DOC_REF, (snap) => {
      latestCloudTrash = (snap.exists() && Array.isArray(snap.data()?.trashRecords))
        ? snap.data().trashRecords
        : [];
      emitAuthoritative();
    }, () => {});

    // 3. Subscribe to Dedicated Special Records
    unsubSpecial = onSnapshot(SPECIAL_DOC_REF, (snap) => {
      if (snap.exists() && Array.isArray(snap.data()?.records)) {
        latestCloudSpecial = snap.data().records.map(r => ({ ...r, isSpecial: true }));
      } else {
        latestCloudSpecial = [];
      }
      emitAuthoritative();
    }, () => {});

    // 4. Subscribe to Meta Manifest & Chunks
    unsubMeta = onSnapshot(META_DOC_REF, (metaSnap) => {
      if (metaSnap.exists()) {
        if (unsubLegacy) {
          unsubLegacy();
          unsubLegacy = null;
        }
        const meta = metaSnap.data();
        const totalChunks = Number(meta?.totalChunks) || 0;
        expectedTotalChunks = totalChunks;

        if (totalChunks === 0) {
          unsubChunks.forEach(fn => fn && fn());
          unsubChunks = [];
          chunkMap.clear();
          latestCloudRegular = [];
          hasLoadedRegular = true;
          emitAuthoritative();
          return;
        }

        if (unsubChunks.length !== totalChunks) {
          unsubChunks.forEach(fn => fn && fn());
          unsubChunks = [];
          chunkMap.clear();

          for (let i = 0; i < totalChunks; i++) {
            const unsubChunk = onSnapshot(getChunkDocRef(i), (chunkSnap) => {
              if (chunkSnap.exists() && Array.isArray(chunkSnap.data()?.records)) {
                chunkMap.set(i, chunkSnap.data().records);
              } else {
                chunkMap.set(i, []);
              }
              rebuildChunksAndNotify();
            }, (err) => {
              console.warn(`Chunk ${i} subscription error:`, err);
            });
            unsubChunks.push(unsubChunk);
          }
        }
      } else {
        // Legacy single-document fallback
        if (!unsubLegacy) {
          unsubLegacy = onSnapshot(DOC_REF, (docSnap) => {
            if (docSnap.exists() && Array.isArray(docSnap.data()?.records)) {
              latestCloudRegular = docSnap.data().records;
            } else {
              latestCloudRegular = [];
            }
            hasLoadedRegular = true;
            emitAuthoritative();
          }, (error) => {
            console.warn('Firestore legacy subscription error, using cached storage:', error);
            if (!hasLoadedRegular) onUpdateCallback(getStoredRecords());
          });
        }
      }
    }, (error) => {
      console.warn('Firestore meta subscription error, using cached storage:', error);
      if (!hasLoadedRegular) onUpdateCallback(getStoredRecords());
    });

    return () => {
      if (reassembleTimeout) clearTimeout(reassembleTimeout);
      if (unsubMeta) unsubMeta();
      if (unsubSpecial) unsubSpecial();
      if (unsubTrash) unsubTrash();
      if (unsubTombstones) unsubTombstones();
      if (unsubLegacy) unsubLegacy();
      unsubChunks.forEach(fn => fn && fn());
    };
  } catch (err) {
    console.error('Failed to subscribe to cloud records:', err);
    onUpdateCallback(getStoredRecords());
    return () => {};
  }
}

/**
 * Subscribe read-only to live Footer Settings from Firestore Cloud.
 */
export function subscribeToFooterSettings(onUpdateCallback) {
  try {
    return onSnapshot(FOOTER_DOC_REF, (snapshot) => {
      if (snapshot.exists() && snapshot.data()?.settings) {
        const merged = { ...DEFAULT_FOOTER, ...snapshot.data().settings };
        try {
          localStorage.setItem('electricity_portal_footer', JSON.stringify(merged));
        } catch (e) {}
        onUpdateCallback(merged);
        return;
      }
      try {
        const local = JSON.parse(localStorage.getItem('electricity_portal_footer') || 'null');
        onUpdateCallback(local ? { ...DEFAULT_FOOTER, ...local } : DEFAULT_FOOTER);
      } catch (e) {
        onUpdateCallback(DEFAULT_FOOTER);
      }
    }, () => {
      try {
        const local = JSON.parse(localStorage.getItem('electricity_portal_footer') || 'null');
        onUpdateCallback(local ? { ...DEFAULT_FOOTER, ...local } : DEFAULT_FOOTER);
      } catch (e) {
        onUpdateCallback(DEFAULT_FOOTER);
      }
    });
  } catch (err) {
    onUpdateCallback(DEFAULT_FOOTER);
    return () => {};
  }
}

/**
 * Subscribe strictly READ-ONLY to the isolated External Tracking dataset from Firestore Cloud.
 */
export function subscribeToExternalTracking(onUpdateCallback) {
  let unsubMeta = () => {};
  let unsubChunks = [];
  const chunkMap = new Map();
  let expectedTotalChunks = 0;
  let latestMeta = null;
  let reassembleTimeout = null;

  try {
    const cached = getStoredExternalTracking();
    if (cached.records.length > 0 || cached.meta) {
      onUpdateCallback(cached);
    }
  } catch (e) {}

  const rebuildAndNotify = () => {
    if (expectedTotalChunks > 0 && chunkMap.size < expectedTotalChunks) return;
    if (reassembleTimeout) clearTimeout(reassembleTimeout);
    reassembleTimeout = setTimeout(() => {
      const sorted = Array.from(chunkMap.keys()).sort((a, b) => a - b);
      const all = [];
      for (const idx of sorted) {
        const arr = chunkMap.get(idx);
        if (Array.isArray(arr)) all.push(...arr);
      }
      saveExternalTrackingCache(all, latestMeta);
      onUpdateCallback({ records: all, meta: latestMeta });
    }, 80);
  };

  try {
    unsubMeta = onSnapshot(EXT_META_DOC_REF, (metaSnap) => {
      if (!metaSnap.exists()) {
        unsubChunks.forEach(fn => fn && fn());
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
        unsubChunks.forEach(fn => fn && fn());
        unsubChunks = [];
        chunkMap.clear();
        saveExternalTrackingCache([], meta);
        onUpdateCallback({ records: [], meta });
        return;
      }

      if (unsubChunks.length !== totalChunks) {
        unsubChunks.forEach(fn => fn && fn());
        unsubChunks = [];
        chunkMap.clear();

        for (let i = 0; i < totalChunks; i++) {
          const idx = i;
          const u = onSnapshot(getExtChunkDocRef(idx), (chunkSnap) => {
            if (chunkSnap.exists() && Array.isArray(chunkSnap.data()?.records)) {
              chunkMap.set(idx, chunkSnap.data().records);
            } else {
              chunkMap.set(idx, []);
            }
            rebuildAndNotify();
          }, () => {});
          unsubChunks.push(u);
        }
      } else {
        rebuildAndNotify();
      }
    }, () => {
      const cached = getStoredExternalTracking();
      onUpdateCallback(cached);
    });

    return () => {
      if (reassembleTimeout) clearTimeout(reassembleTimeout);
      if (unsubMeta) unsubMeta();
      unsubChunks.forEach(fn => fn && fn());
    };
  } catch (err) {
    const cached = getStoredExternalTracking();
    onUpdateCallback(cached);
    return () => {};
  }
}
