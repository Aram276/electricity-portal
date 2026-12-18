import React, { useState, useEffect, Suspense, lazy } from 'react';
import Navbar from './components/Navbar';
import CitizenSearch from './components/CitizenSearch';
import Footer from './components/Footer';
import ScrollNavigator from './components/ScrollNavigator';
import CustomElectricCursor from './components/CustomElectricCursor';
import AntigravityBackground from './components/AntigravityBackground';
import ErrorBoundary from './components/ErrorBoundary';
import {
  getStoredRecords,
  resetToDemoRecords,
  setAdminAuthenticated,
  deduplicateRecords,
  getStoredTrash,
  isValidRealFile,
  getCanonicalRecordKey
} from './utils/storage';
import {
  subscribeToCloudRecords,
  saveRecordsToCloud,
  subscribeToCloudTrash,
  saveTrashToCloud,
  logActivity,
  addPermanentlyDeletedRecords,
  unmarkAsDeleted,
  takeCloudBackup,
  buildRecordKeys,
  subscribeToExternalTracking,
  saveExternalTrackingToCloud,
  clearExternalTrackingCloud
} from './utils/cloudSync';
import { getStoredExternalTracking } from './utils/externalTrackingUtils';
import {
  canCreate,
  canEdit,
  canDeliver,
  canDelete,
  canImportExcel,
  canManageSettings
} from './utils/permissions';
import { sanitizeStaffForSession } from './utils/authCrypto';
import { getKurdistanDateTime, getKurdistanDate, toLatinDigits } from './utils/dateUtils';
import { CheckCircle2, Info, AlertTriangle } from 'lucide-react';

// Lazy-load admin dashboard and heavy modals so citizen visitors download a minimal bundle
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const AdminLoginModal = lazy(() => import('./components/AdminLoginModal'));
const AdminLoginView = lazy(() => import('./components/AdminLoginView'));
const ExcelModal = lazy(() => import('./components/ExcelModal'));
const RecordModal = lazy(() => import('./components/RecordModal'));
const DeliveryModal = lazy(() => import('./components/DeliveryModal'));
const PrintReceiptModal = lazy(() => import('./components/PrintReceiptModal'));
const RunakiSmartScanner = lazy(() => import('./components/RunakiSmartScanner'));
const QueueKioskView = lazy(() => import('./components/QueueKioskView'));
const QueueCheckView = lazy(() => import('./components/QueueCheckView'));
const QueueDisplayView = lazy(() => import('./components/QueueDisplayView'));

function detectQueueRoute() {
  try {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('queue') || '').toLowerCase();
    const ticket = params.get('ticket') || '';

    if (q === 'kiosk' || path.includes('queue-kiosk') || hash.includes('queue-kiosk')) {
      return { mode: 'kiosk', ticket: '' };
    }
    if (q === 'display' || path.includes('queue-display') || hash.includes('queue-display')) {
      return { mode: 'display', ticket: '' };
    }
    if (q === 'check' || path.includes('queue-check') || hash.includes('queue-check')) {
      return { mode: 'check', ticket };
    }
  } catch (e) {}
  return { mode: null, ticket: '' };
}

function LoadingFallback() {
  return (
    <div className="min-h-[45vh] flex items-center justify-center">
      <div className="flex flex-col items-center gap-3 p-6 rounded-3xl ios-glass border border-amber-500/30">
        <div className="w-8 h-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">بارکردنی بەش...</span>
      </div>
    </div>
  );
}

function collectKeysForRecords(list) {
  const keys = [];
  (list || []).forEach(r => {
    if (r) keys.push(...buildRecordKeys(r));
  });
  return keys;
}

export default function App() {
  const [records, setRecords] = useState(() => deduplicateRecords(getStoredRecords()));
  const [trashRecords, setTrashRecords] = useState(() => getStoredTrash());
  const [externalRecords, setExternalRecords] = useState(() => getStoredExternalTracking().records);
  const [externalMeta, setExternalMeta] = useState(() => getStoredExternalTracking().meta);
  const [currentView, setCurrentView] = useState(() => {
    try {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const search = window.location.search.toLowerCase();

      if (path.includes('citizen') || hash.includes('citizen') || search.includes('citizen')) {
        return 'citizen';
      }
    } catch (e) {}
    // Dedicated Admin Portal defaults directly to Admin view
    return 'admin';
  });

  const [activeStaff, setActiveStaff] = useState(() => {
    try {
      const loggedOut = localStorage.getItem('electricity_portal_admin_logged_out') === 'true';
      if (loggedOut) return null;
      const saved = JSON.parse(localStorage.getItem('electricity_active_staff') || 'null');
      if (saved && (saved.id || saved.username)) {
        const sanitized = sanitizeStaffForSession(saved);
        // Strip legacy plaintext pin/pinHash from existing sessions transparently
        if ('pin' in saved || 'pinHash' in saved) {
          localStorage.setItem('electricity_active_staff', JSON.stringify(sanitized));
        }
        return sanitized;
      }
    } catch (e) {}
    return null;
  });

  const [isAdmin, setIsAdmin] = useState(() => {
    try {
      const loggedOut = localStorage.getItem('electricity_portal_admin_logged_out') === 'true';
      if (loggedOut) return false;
      const saved = JSON.parse(localStorage.getItem('electricity_active_staff') || 'null');
      const hasSession =
        sessionStorage.getItem('electricity_portal_admin_session') === 'true' ||
        localStorage.getItem('electricity_portal_admin_session') === 'true';
      return Boolean(saved && (saved.id || saved.username) && hasSession);
    } catch (e) {
      return false;
    }
  });

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('electricity_portal_theme');
    return saved !== 'light'; // default dark
  });

  // Modals state
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [isExcelOpen, setIsExcelOpen] = useState(false);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [prefillRecordData, setPrefillRecordData] = useState(null);
  const [deliveryModalRecord, setDeliveryModalRecord] = useState(null);
  const [printModalRecord, setPrintModalRecord] = useState(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Toast notification
  const [toast, setToast] = useState(null);
  const [queueRoute, setQueueRoute] = useState(() => detectQueueRoute());
  const [isAdminPath, setIsAdminPath] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [language, setLanguage] = useState(() => {
    return localStorage.getItem('electricity_portal_lang') || 'ku';
  });

  const handleLanguageChange = (newLang) => {
    setLanguage(newLang);
    localStorage.setItem('electricity_portal_lang', newLang);
  };

  // Check URL path on mount & hashchange
  useEffect(() => {
    const checkUrlRoute = () => {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const search = window.location.search.toLowerCase();

      const isCitizenExplicit =
        path.includes('citizen') ||
        hash.includes('citizen') ||
        search.includes('citizen');

      setQueueRoute(detectQueueRoute());

      if (isCitizenExplicit) {
        setCurrentView('citizen');
        setIsAdminPath(false);
      } else {
        setCurrentView('admin');
        setIsAdminPath(true);
      }
    };

    checkUrlRoute();
    window.addEventListener('hashchange', checkUrlRoute);
    window.addEventListener('popstate', checkUrlRoute);

    // Secret Key Combination: Ctrl + Shift + A
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setCurrentView(prev => (prev === 'admin' ? 'citizen' : 'admin'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // Live Cloud Subscription to Firebase Firestore (allow empty arrays cleanly!)
    const unsubscribe = subscribeToCloudRecords((cloudRecords) => {
      if (Array.isArray(cloudRecords)) {
        setRecords(deduplicateRecords(cloudRecords));
      }
    });

    // Live Cloud Subscription to Trash
    const unsubTrash = subscribeToCloudTrash((cloudTrash) => {
      if (Array.isArray(cloudTrash)) {
        setTrashRecords(cloudTrash);
      }
    });

    // Live Cloud Subscription to 100% Isolated External Tracking (Daily Excel)
    const unsubExternal = subscribeToExternalTracking((payload) => {
      if (payload && Array.isArray(payload.records)) {
        setExternalRecords(payload.records);
        setExternalMeta(payload.meta || null);
      }
    });

    // Immediate local update listener
    const handleRecordsSync = (e) => {
      if (e?.detail && Array.isArray(e.detail)) {
        setRecords(deduplicateRecords(e.detail));
      }
    };
    window.addEventListener('electricity_records_updated', handleRecordsSync);

    return () => {
      window.removeEventListener('hashchange', checkUrlRoute);
      window.removeEventListener('popstate', checkUrlRoute);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('electricity_records_updated', handleRecordsSync);
      if (typeof unsubscribe === 'function') unsubscribe();
      if (typeof unsubTrash === 'function') unsubTrash();
      if (typeof unsubExternal === 'function') unsubExternal();
    };
  }, []);

  // Sync theme with DOM
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
      document.body.classList.add('dark-mode');
      localStorage.setItem('electricity_portal_theme', 'dark');
    } else {
      root.classList.remove('dark');
      document.body.classList.remove('dark-mode');
      localStorage.setItem('electricity_portal_theme', 'light');
    }
  }, [isDarkMode]);

  const toggleTheme = () => {
    setIsDarkMode(prev => !prev);
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  const requirePermission = (allowed, actionLabel = 'ئەم کردارە') => {
    if (!isAdmin || !activeStaff || !allowed) {
      showToast(`مۆڵەتت نییە بۆ ${actionLabel} (تەنها بۆ ڕۆڵی پەیوەندیدارە)`, 'error');
      return false;
    }
    return true;
  };

  const getActiveStaffName = () => {
    if (activeStaff?.name) return activeStaff.name;
    try {
      const active = JSON.parse(localStorage.getItem('electricity_active_staff') || 'null');
      return active?.name || 'فەرمانبەر';
    } catch (e) {
      return 'فەرمانبەر';
    }
  };

  // Handle Staff login success
  const handleLoginSuccess = (staffUser) => {
    const safeStaff = sanitizeStaffForSession(staffUser);
    setIsAdmin(true);
    setAdminAuthenticated(true);
    try {
      localStorage.removeItem('electricity_portal_admin_logged_out');
    } catch (e) {}
    if (safeStaff) {
      setActiveStaff(safeStaff);
      localStorage.setItem('electricity_active_staff', JSON.stringify(safeStaff));
    }
    setCurrentView('admin');
    showToast(`بەخێربێیت ${safeStaff?.name || 'فەرمانبەر'}! چوونەژوورەوەت سەرکەوتوویی بوو`, 'success');
  };

  // Handle Staff logout
  const handleAdminLogout = () => {
    setIsAdmin(false);
    setActiveStaff(null);
    setAdminAuthenticated(false);
    try {
      localStorage.setItem('electricity_portal_admin_logged_out', 'true');
      localStorage.removeItem('electricity_active_staff');
      sessionStorage.removeItem('electricity_portal_admin_session');
      localStorage.removeItem('electricity_portal_admin_session');
    } catch (e) {}
    setCurrentView('admin');
    showToast('دەرچوون لە ئەژمێری فەرمانبەر بە سەرکەوتوویی ئەنجامدرا', 'info');
  };

  // Smart Excel Import handler
  const handleImportSuccess = async (newRecords, mode) => {
    if (!requirePermission(canImportExcel(activeStaff), 'هاوردەکردنی فایلی ئێکسڵ')) return;
    const nowTs = Date.now();
    const staffName = getActiveStaffName();

    if (mode === 'replace') {
      // Safety backup before full replacement so live data is never lost accidentally
      if (records.length > 0) {
        await takeCloudBackup(records, `باکئەپی خۆکار پێش جێگرتنەوەی ئێکسڵ (${staffName})`);
      }

      const stampedImport = (newRecords || []).map(r => ({ ...r, updatedAt: nowTs }));
      // Preserve existing Special/VIP records if the Excel sheet contains only regular records
      const importHasSpecials = stampedImport.some(r => r.isSpecial === true);
      const preservedSpecials = importHasSpecials ? [] : records.filter(r => r.isSpecial === true);
      const updated = deduplicateRecords([...stampedImport, ...preservedSpecials]);

      setRecords(updated);
      await saveRecordsToCloud(updated, { isFullReplace: true });
      showToast(`${newRecords.length} دۆسیە بە سەرکەوتوویی لە جێگەی داتاکان دانران (باکئەپی پارێزراو وەرگیرا)`, 'success');
      logActivity('EXCEL_IMPORT', `جێگرتنەوەی تەواوی ئێکسڵ: ${newRecords.length} دۆسیە دانران (لەلایەن: ${staffName})`, {
        count: newRecords.length,
        mode: 'replace'
      });
      return;
    }

    // Smart Merge: Deduplicate strictly by fileNumber and ID, NEVER drop files just because phone number is identical!
    const existingFileMap = new Map();
    records.forEach(r => {
      if (r.fileNumber && !r.isSpecial) {
        existingFileMap.set(String(r.fileNumber).trim(), r);
      }
    });

    let addedCount = 0;
    let updatedCount = 0;
    const combined = [...records];
    const touchedRecords = [];

    (newRecords || []).forEach(newRec => {
      const fileKey = String(newRec.fileNumber || '').trim();
      const existing = fileKey && !newRec.isSpecial ? existingFileMap.get(fileKey) : null;

      if (existing) {
        const idx = combined.findIndex(r => r.id === existing.id);
        if (idx !== -1) {
          const mergedRec = {
            ...combined[idx],
            citizenName: (newRec.hasRealName && newRec.citizenName !== 'هاوبەشی کارەبا') ? newRec.citizenName : combined[idx].citizenName,
            hasRealName: (newRec.hasRealName || combined[idx].hasRealName),
            accountNumber: newRec.accountNumber || combined[idx].accountNumber || '',
            phoneNumber: (newRec.phoneNumber && newRec.phoneNumber !== 'نیە') ? newRec.phoneNumber : (combined[idx].phoneNumber || 'نیە'),
            status: (newRec.status !== 'IN_PROGRESS' || combined[idx].status === 'IN_PROGRESS') ? newRec.status : combined[idx].status,
            kycStatus: (newRec.kycStatus && newRec.kycStatus !== 'PENDING') ? newRec.kycStatus : (combined[idx].kycStatus || 'PENDING'),
            deliveredDate: newRec.deliveredDate || combined[idx].deliveredDate,
            receiverName: newRec.receiverName || combined[idx].receiverName,
            fileType: newRec.fileType || combined[idx].fileType,
            updatedAt: nowTs
          };
          combined[idx] = mergedRec;
          touchedRecords.push(mergedRec);
          updatedCount++;
        }
      } else {
        const stamped = { ...newRec, updatedAt: nowTs };
        combined.push(stamped);
        touchedRecords.push(stamped);
        if (fileKey && !stamped.isSpecial) existingFileMap.set(fileKey, stamped);
        addedCount++;
      }
    });

    const updated = deduplicateRecords(combined);
    const touchedKeys = collectKeysForRecords(touchedRecords);
    setRecords(updated);
    await saveRecordsToCloud(updated, { touchedKeys, unmarkKeys: touchedKeys });
    showToast(`${addedCount} فایلی نوێ زیادکران، ${updatedCount} فایل زانیارییەکانیان نوێکرانەوە بەبێ دووبارەبوونەوە`, 'success');
    logActivity('EXCEL_IMPORT', `هاوردەکردنی ئێکسڵ: ${newRecords.length} دۆسیە هاوردە کران (لەلایەن: ${staffName})`, {
      count: newRecords.length,
      addedCount,
      updatedCount
    });
  };

  // Add / Edit record with Smart-Merge and Guaranteed Unique IDs
  const handleSaveRecord = (formData, recordId) => {
    const allowed = recordId
      ? (canEdit(activeStaff) || canDeliver(activeStaff))
      : canCreate(activeStaff);
    if (!requirePermission(allowed, recordId ? 'دەستکاریکردنی دۆسیە' : 'زیادکردنی دۆسیەی نوێ')) return;

    const staffName = getActiveStaffName();
    let updated;
    const rawName = (formData.citizenName || '').trim();
    const hasRealName = Boolean(rawName && rawName !== 'هاوبەشی کارەبا' && !rawName.startsWith('مانگی '));
    const isDelivered = formData.status === 'DELIVERED';
    const nowTs = Date.now();
    const cleanFileNum = toLatinDigits(formData.fileNumber || '').trim();
    const cleanAccount = toLatinDigits(formData.accountNumber || '').trim();
    const cleanPhone = toLatinDigits(formData.phoneNumber || '').trim();

    const processedData = {
      ...formData,
      fileNumber: cleanFileNum || String(Date.now()).slice(-4),
      accountNumber: cleanAccount || 'نیە',
      phoneNumber: cleanPhone || 'نیە',
      citizenName: hasRealName ? rawName : 'هاوبەشی کارەبا',
      hasRealName: hasRealName,
      handledBy: formData.handledBy || staffName,
      updatedAt: nowTs,
      ...(formData.status === 'IN_PROGRESS' ? {
        deliveredDate: null,
        completionDate: null,
        receiverName: '',
        deliveredBy: ''
      } : {}),
      ...(formData.status === 'COMPLETED' ? {
        deliveredDate: null,
        receiverName: '',
        deliveredBy: '',
        completionDate: formData.completionDate || getKurdistanDate()
      } : {}),
      ...(formData.status === 'RETURNED' ? {
        deliveredDate: null,
        receiverName: '',
        deliveredBy: '',
        returnDate: formData.returnDate || getKurdistanDateTime(false),
        returnStaff: formData.returnStaff || staffName
      } : {}),
      ...(isDelivered ? {
        deliveredBy: formData.deliveredBy || formData.handledBy || staffName,
        deliveredDate: formData.deliveredDate || getKurdistanDateTime(false)
      } : {})
    };

    const targetFileNum = processedData.fileNumber;
    const targetId = recordId || processedData.id;
    const isSpecial = Boolean(processedData.isSpecial);

    // Unmark from tombstones & remove from trash if re-added/edited
    unmarkAsDeleted(targetFileNum, targetId, isSpecial);
    setTrashRecords(prevTrash => {
      const filtered = prevTrash.filter(t => {
        if (targetId && String(t.id || '').trim() === String(targetId).trim()) return false;
        if (targetFileNum && String(t.fileNumber || '').trim() === targetFileNum && Boolean(t.isSpecial) === isSpecial) return false;
        return true;
      });
      if (filtered.length !== prevTrash.length) {
        saveTrashToCloud(filtered);
      }
      return filtered;
    });

    let savedRecordRef = processedData;
    const replacedKeys = [];

    if (recordId) {
      updated = records.map(r => {
        if (r.id === recordId) {
          const oldKey = getCanonicalRecordKey(r);
          const merged = { ...r, ...processedData };
          if (processedData.status === 'IN_PROGRESS') {
            merged.deliveredDate = null;
            merged.completionDate = null;
            merged.receiverName = '';
            merged.deliveredBy = '';
          } else if (processedData.status === 'COMPLETED') {
            merged.deliveredDate = null;
            merged.receiverName = '';
            merged.deliveredBy = '';
          } else if (processedData.status === 'RETURNED') {
            merged.previousDeliveredDate = r.deliveredDate || r.previousDeliveredDate || null;
            merged.previousReceiverName = r.receiverName || r.previousReceiverName || '';
            merged.deliveredDate = null;
            merged.receiverName = '';
            merged.deliveredBy = '';
            merged.returnDate = processedData.returnDate || getKurdistanDateTime(false);
            merged.returnStaff = staffName;
          }
          const newKey = getCanonicalRecordKey(merged);
          if (oldKey && newKey && oldKey !== newKey) {
            replacedKeys.push(oldKey);
          }
          savedRecordRef = merged;
          return merged;
        }
        return r;
      });
      showToast('زانیارییەکانی دۆسیەکە بە سەرکەوتوویی نوێکرایەوە', 'success');
      logActivity(
        isDelivered ? 'DELIVERY' : 'STATUS_CHANGE',
        `دەستکاریکردنی فایلی (${processedData.fileNumber}) [${processedData.citizenName}] (لەلایەن: ${staffName})`,
        { fileNumber: processedData.fileNumber, citizenName: processedData.citizenName, status: processedData.status }
      );
    } else {
      const isRealFile = isValidRealFile(targetFileNum);
      const existingIdx = (isRealFile && targetFileNum)
        ? records.findIndex(r => isValidRealFile(r.fileNumber) && String(r.fileNumber || '').trim() === targetFileNum && Boolean(r.isSpecial) === isSpecial)
        : -1;

      if (existingIdx !== -1) {
        updated = [...records];
        const mergedRec = {
          ...updated[existingIdx],
          ...processedData,
          id: updated[existingIdx].id
        };
        updated[existingIdx] = mergedRec;
        savedRecordRef = mergedRec;
        showToast(`فایلی (${targetFileNum}) لەم بەشەدا پێشتر هەبوو، زانیارییەکانی نوێکرانەوە`, 'success');
      } else {
        const uniqueId = formData.id && !records.some(r => r.id === formData.id)
          ? formData.id
          : ((isSpecial ? 'sp-' : 'rec-') + Date.now() + '-' + Math.random().toString(36).slice(2, 7));

        const newRec = {
          id: uniqueId,
          ...processedData
        };
        savedRecordRef = newRec;
        updated = [newRec, ...records];
        showToast(isSpecial ? 'فایلی کاک سالار بە سەرکەوتوویی تۆمار کرا ⭐' : 'مامەڵەی نوێ لە سێرڤەری گشتی بە سەرکەوتوویی تۆمار کرا', 'success');
      }

      logActivity(
        'CREATE',
        `تۆمارکردنی فایلی نوێی (${processedData.fileNumber}) بە ناوی [${processedData.citizenName}] (لەلایەن: ${staffName})`,
        { fileNumber: processedData.fileNumber, citizenName: processedData.citizenName, status: processedData.status }
      );
    }

    const cleaned = deduplicateRecords(updated);
    const touchedKeys = buildRecordKeys(savedRecordRef);
    setRecords(cleaned);
    saveRecordsToCloud(cleaned, { touchedKeys, unmarkKeys: touchedKeys, replacedKeys });
  };

  // Bulk Edit custom fields on multiple records
  const handleBatchEditRecords = (ids, updates) => {
    if (!requirePermission(canEdit(activeStaff), 'دەستکاریکردنی بەکۆمەڵ')) return;
    const staffName = getActiveStaffName();
    const idSet = new Set(ids);
    const nowTs = Date.now();
    const touched = [];
    const replacedKeys = [];

    const updated = records.map(r => {
      if (idSet.has(r.id)) {
        const oldKey = getCanonicalRecordKey(r);
        const nextRec = {
          ...r,
          ...updates,
          handledBy: updates.handledBy || r.handledBy || staffName,
          updatedAt: nowTs
        };
        const newKey = getCanonicalRecordKey(nextRec);
        if (oldKey && newKey && oldKey !== newKey) {
          replacedKeys.push(oldKey);
        }
        touched.push(nextRec);
        return nextRec;
      }
      return r;
    });

    const cleaned = deduplicateRecords(updated);
    const touchedKeys = collectKeysForRecords(touched);
    setRecords(cleaned);
    saveRecordsToCloud(cleaned, { touchedKeys, unmarkKeys: touchedKeys, replacedKeys });
    showToast(`دەستکاریکردنی بەکۆمەڵ بۆ ${ids.length} فایل بە سەرکەوتوویی ئەنجامدرا`, 'success');
    logActivity('STATUS_CHANGE', `دەستکاریکردنی بەکۆمەڵی (${ids.length}) فایل (لەلایەن: ${staffName})`, { count: ids.length });
  };

  // Move record to Trash (Soft Delete)
  const handleDeleteRecord = (id) => {
    if (!requirePermission(canDelete(activeStaff), 'سڕینەوەی دۆسیە')) return;
    const staffName = getActiveStaffName();
    const target = records.find(r => r.id === id);
    if (!target) return;

    const targetFileNum = isValidRealFile(target.fileNumber) ? String(target.fileNumber).trim() : null;
    const targetId = String(target.id || id).trim();
    const isTargetSpecial = Boolean(target.isSpecial);

    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();
    const deletedItem = {
      ...target,
      isDeleted: true,
      deletedAt: nowTime,
      deletedBy: staffName,
      updatedAt: nowTs
    };

    const updatedRecords = records.filter(r => {
      if (String(r.id) === targetId) return false;
      if (targetFileNum && isValidRealFile(r.fileNumber) && String(r.fileNumber || '').trim() === targetFileNum && Boolean(r.isSpecial) === isTargetSpecial) {
        return false;
      }
      return true;
    });

    const updatedTrash = [
      deletedItem,
      ...trashRecords.filter(t => {
        if (String(t.id) === targetId) return false;
        if (targetFileNum && isValidRealFile(t.fileNumber) && String(t.fileNumber || '').trim() === targetFileNum && Boolean(t.isSpecial) === isTargetSpecial) {
          return false;
        }
        return true;
      })
    ];

    const deletedKeys = buildRecordKeys(target);

    setRecords(updatedRecords);
    setTrashRecords(updatedTrash);

    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { deletedKeys });

    showToast(`فایلی (${target.fileNumber}) گوێزرایەوە بۆ سەلەی خۆڵ 🗑️`, 'info');
    logActivity('TRASH_MOVE', `گواستنەوەی فایلی (${target?.fileNumber || id}) [${target?.citizenName || ''}] بۆ سەلەی خۆڵ (لەلایەن: ${staffName})`, { fileNumber: target?.fileNumber });
  };

  // Bulk / Batch Move to Trash
  const handleBatchDelete = (ids) => {
    if (!requirePermission(canDelete(activeStaff), 'سڕینەوەی بەکۆمەڵ')) return;
    const staffName = getActiveStaffName();
    const idSet = new Set(ids.map(x => String(x)));
    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();

    const targets = records.filter(r => idSet.has(String(r.id)));
    if (targets.length === 0) return;

    const targetFileMap = new Set(targets.map(r => {
      const f = isValidRealFile(r.fileNumber) ? String(r.fileNumber).trim() : null;
      return f ? `${r.isSpecial ? 'sp_' : 'reg_'}${f}` : null;
    }).filter(Boolean));

    const deletedItems = targets.map(r => ({
      ...r,
      isDeleted: true,
      deletedAt: nowTime,
      deletedBy: staffName,
      updatedAt: nowTs
    }));

    const updatedRecords = records.filter(r => {
      if (idSet.has(String(r.id))) return false;
      const f = isValidRealFile(r.fileNumber) ? String(r.fileNumber).trim() : null;
      if (f && targetFileMap.has(`${r.isSpecial ? 'sp_' : 'reg_'}${f}`)) return false;
      return true;
    });

    const updatedTrash = [
      ...deletedItems,
      ...trashRecords.filter(t => {
        if (idSet.has(String(t.id))) return false;
        const f = isValidRealFile(t.fileNumber) ? String(t.fileNumber).trim() : null;
        if (f && targetFileMap.has(`${t.isSpecial ? 'sp_' : 'reg_'}${f}`)) return false;
        return true;
      })
    ];

    const deletedKeys = collectKeysForRecords(targets);

    setRecords(updatedRecords);
    setTrashRecords(updatedTrash);

    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { deletedKeys });

    showToast(`${targets.length} فایل گوێزرانەوە بۆ سەلەی خۆڵ 🗑️`, 'info');
    logActivity('TRASH_MOVE', `گواستنەوەی بەکۆمەڵ: (${targets.length}) فایل بە یەکەوە گوێزرانەوە بۆ سەلەی خۆڵ (لەلایەن: ${staffName})`, { count: targets.length });
  };

  // Restore record from Trash
  const handleRestoreRecord = (id) => {
    if (!requirePermission(canDelete(activeStaff), 'گەڕاندنەوەی دۆسیە لە سەلەی خۆڵ')) return;
    const staffName = getActiveStaffName();
    const target = trashRecords.find(t => t.id === id);
    if (!target) return;

    const targetFileNum = isValidRealFile(target.fileNumber) ? String(target.fileNumber).trim() : null;
    const targetId = String(target.id || id).trim();
    const isTargetSpecial = Boolean(target.isSpecial);

    const nowTs = Date.now();
    const restoredItem = { ...target, updatedAt: nowTs };
    delete restoredItem.isDeleted;
    delete restoredItem.deletedAt;
    delete restoredItem.deletedBy;

    const updatedTrash = trashRecords.filter(t => {
      if (String(t.id) === targetId) return false;
      if (targetFileNum && isValidRealFile(t.fileNumber) && String(t.fileNumber || '').trim() === targetFileNum && Boolean(t.isSpecial) === isTargetSpecial) {
        return false;
      }
      return true;
    });

    const updatedRecords = deduplicateRecords([...records, restoredItem]);
    const restoredKeys = buildRecordKeys(restoredItem);

    setRecords(updatedRecords);
    setTrashRecords(updatedTrash);

    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { touchedKeys: restoredKeys, unmarkKeys: restoredKeys });

    showToast(`فایلی (#${restoredItem.fileNumber}) بە سەرکەوتوویی گەڕێندرایەوە 🔄`, 'success');
    logActivity('RESTORE', `گەڕاندنەوەی فایلی (${restoredItem.fileNumber}) لە سەلەی خۆڵەوە (لەلایەن: ${staffName})`, { fileNumber: restoredItem.fileNumber });
  };

  // Bulk Restore from Trash
  const handleBatchRestore = (ids) => {
    if (!requirePermission(canDelete(activeStaff), 'گەڕاندنەوەی بەکۆمەڵ لە سەلەی خۆڵ')) return;
    const staffName = getActiveStaffName();
    const idSet = new Set(ids.map(x => String(x)));
    const nowTs = Date.now();

    const targets = trashRecords.filter(t => idSet.has(String(t.id)));
    if (targets.length === 0) return;

    const targetFileMap = new Set(targets.map(t => {
      const f = isValidRealFile(t.fileNumber) ? String(t.fileNumber).trim() : null;
      return f ? `${t.isSpecial ? 'sp_' : 'reg_'}${f}` : null;
    }).filter(Boolean));

    const restoredItems = targets.map(item => {
      const copy = { ...item, updatedAt: nowTs };
      delete copy.isDeleted;
      delete copy.deletedAt;
      delete copy.deletedBy;
      return copy;
    });

    const updatedTrash = trashRecords.filter(t => {
      if (idSet.has(String(t.id))) return false;
      const f = isValidRealFile(t.fileNumber) ? String(t.fileNumber).trim() : null;
      if (f && targetFileMap.has(`${t.isSpecial ? 'sp_' : 'reg_'}${f}`)) return false;
      return true;
    });

    const updatedRecords = deduplicateRecords([...records, ...restoredItems]);
    const restoredKeys = collectKeysForRecords(restoredItems);

    setRecords(updatedRecords);
    setTrashRecords(updatedTrash);

    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { touchedKeys: restoredKeys, unmarkKeys: restoredKeys });

    showToast(`${restoredItems.length} فایل بە سەرکەوتوویی گەڕێندرانەوە 🔄`, 'success');
    logActivity('RESTORE', `گەڕاندنەوەی بەکۆمەڵ: (${restoredItems.length}) فایل لە سەلەی خۆڵەوە گەڕێندرانەوە (لەلایەن: ${staffName})`, { count: restoredItems.length });
  };

  // Permanent Delete single item
  const handlePermanentDelete = (id) => {
    if (!requirePermission(canDelete(activeStaff), 'سڕینەوەی یەکجارەکی')) return;
    const staffName = getActiveStaffName();
    const target = trashRecords.find(t => t.id === id);
    const targetFileNum = isValidRealFile(target?.fileNumber) ? String(target.fileNumber).trim() : null;
    const targetId = String(target?.id || id).trim();
    const isTargetSpecial = Boolean(target?.isSpecial);

    const targetObj = target || { id, fileNumber: targetFileNum };
    addPermanentlyDeletedRecords(targetObj);
    const deletedKeys = buildRecordKeys(targetObj);

    const updatedTrash = trashRecords.filter(t => {
      if (String(t.id) === targetId) return false;
      if (targetFileNum && isValidRealFile(t.fileNumber) && String(t.fileNumber || '').trim() === targetFileNum && Boolean(t.isSpecial) === isTargetSpecial) {
        return false;
      }
      return true;
    });

    const updatedRecords = records.filter(r => {
      if (String(r.id) === targetId) return false;
      if (targetFileNum && isValidRealFile(r.fileNumber) && String(r.fileNumber || '').trim() === targetFileNum && Boolean(r.isSpecial) === isTargetSpecial) {
        return false;
      }
      return true;
    });

    setTrashRecords(updatedTrash);
    setRecords(updatedRecords);
    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { deletedKeys });

    showToast(`فایلی (${target?.fileNumber || id}) بە تەواوی لە سەلەی خۆڵ سڕایەوە`, 'info');
    logActivity('PERMANENT_DELETE', `سڕینەوەی یەکجارەکی: فایلی (${target?.fileNumber || id}) بە تەواوی لە سیستەم سڕایەوە (لەلایەن: ${staffName})`, { fileNumber: target?.fileNumber });
  };

  // Permanent Delete batch items
  const handleBatchPermanentDelete = (ids) => {
    if (!requirePermission(canDelete(activeStaff), 'سڕینەوەی یەکجارەکی بەکۆمەڵ')) return;
    const staffName = getActiveStaffName();
    const idSet = new Set(ids.map(x => String(x)));
    const targets = trashRecords.filter(t => idSet.has(String(t.id)));
    if (targets.length === 0) return;

    const targetFileMap = new Set(targets.map(t => {
      const f = isValidRealFile(t.fileNumber) ? String(t.fileNumber).trim() : null;
      return f ? `${t.isSpecial ? 'sp_' : 'reg_'}${f}` : null;
    }).filter(Boolean));

    addPermanentlyDeletedRecords(targets);
    const deletedKeys = collectKeysForRecords(targets);

    const updatedTrash = trashRecords.filter(t => {
      if (idSet.has(String(t.id))) return false;
      const f = isValidRealFile(t.fileNumber) ? String(t.fileNumber).trim() : null;
      if (f && targetFileMap.has(`${t.isSpecial ? 'sp_' : 'reg_'}${f}`)) return false;
      return true;
    });

    const updatedRecords = records.filter(r => {
      if (idSet.has(String(r.id))) return false;
      const f = isValidRealFile(r.fileNumber) ? String(r.fileNumber).trim() : null;
      if (f && targetFileMap.has(`${r.isSpecial ? 'sp_' : 'reg_'}${f}`)) return false;
      return true;
    });

    setTrashRecords(updatedTrash);
    setRecords(updatedRecords);
    saveTrashToCloud(updatedTrash);
    saveRecordsToCloud(updatedRecords, { deletedKeys });

    showToast(`${targets.length} فایل بە یەکجاری لە سەلەی خۆڵ سڕانەوە`, 'info');
    logActivity('PERMANENT_DELETE', `سڕینەوەی یەکجارەکی بەکۆمەڵ: (${targets.length}) فایل بە تەواوی سڕانەوە (لەلایەن: ${staffName})`, { count: targets.length });
  };

  // Empty entire Trash
  const handleEmptyTrash = () => {
    if (!requirePermission(canDelete(activeStaff), 'بەتاڵکردنی سەلەی خۆڵ')) return;
    const staffName = getActiveStaffName();
    const count = trashRecords.length;
    if (count === 0) return;

    const deletedKeys = collectKeysForRecords(trashRecords);
    addPermanentlyDeletedRecords(trashRecords);

    setTrashRecords([]);
    saveTrashToCloud([]);
    saveRecordsToCloud(records, { deletedKeys });

    showToast('سەلەی خۆڵ بە تەواوی بەتاڵ کرایەوە 🧹', 'info');
    logActivity('EMPTY_TRASH', `بەتاڵکردنی تەواوی سەلەی خۆڵ (${count} فایل) (لەلایەن: ${staffName})`, { count });
  };

  // Bulk Status update
  const handleBatchUpdateStatus = (ids, newStatus) => {
    const allowed = newStatus === 'DELIVERED' ? (canDeliver(activeStaff) || canEdit(activeStaff)) : canEdit(activeStaff);
    if (!requirePermission(allowed, 'گۆڕینی دۆخی دۆسیەکان')) return;

    const staffName = getActiveStaffName();
    const idSet = new Set(ids);
    const today = getKurdistanDate();
    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();
    const touched = [];

    const updated = records.map(r => {
      if (idSet.has(r.id)) {
        const changes = {
          status: newStatus,
          handledBy: staffName,
          updatedAt: nowTs
        };
        if (newStatus === 'DELIVERED') {
          const resolvedKyc = r.kycStatus === 'PRE_VERIFIED' ? 'PRE_VERIFIED' : 'DONE_BY_US';
          changes.deliveredDate = r.deliveredDate || nowTime;
          changes.deliveredBy = staffName;
          changes.receiverName = r.receiverName || (r.hasRealName ? r.citizenName : 'هاوبەشی کارەبا');
          changes.isKycDone = true;
          changes.kycStatus = resolvedKyc;
          changes.kycType = resolvedKyc;
        } else if (newStatus === 'COMPLETED') {
          const resolvedKyc = r.kycStatus === 'PRE_VERIFIED' ? 'PRE_VERIFIED' : 'DONE_BY_US';
          changes.completionDate = r.completionDate || today;
          changes.isKycDone = true;
          changes.kycStatus = resolvedKyc;
          changes.kycType = resolvedKyc;
        } else if (newStatus === 'RETURNED') {
          changes.previousDeliveredDate = r.deliveredDate || r.previousDeliveredDate || null;
          changes.previousReceiverName = r.receiverName || r.previousReceiverName || '';
          changes.deliveredDate = null;
          changes.deliveredBy = '';
          changes.receiverName = '';
          changes.returnDate = nowTime;
          changes.returnStaff = staffName;
          const prevTimeline = Array.isArray(r.timeline) ? r.timeline : [];
          changes.timeline = [
            ...prevTimeline,
            {
              id: 'ret-' + nowTs,
              timestamp: nowTs,
              type: 'RETURN',
              title: 'گەڕانەوەی فایل بۆ ژووری ١٩ (دوای تەسلیمکردن)',
              date: today,
              time: nowTime.slice(11, 16),
              staff: staffName,
              badge: 'گەڕاوەتەوە 🟣',
              description: r.deliveredDate
                ? `فایلەکە پێشتر لە (${r.deliveredDate}) تەسلیمی (${r.receiverName || 'هاووڵاتی'}) کرابوو، و دووبارە هاتەوە لای ${staffName}.`
                : `فایلەکە دووبارە گەڕاوەتەوە بۆ ژووری ١٩ و لەلای (${staffName}) تۆمار کرا.`
            }
          ];
        } else if (newStatus === 'IN_PROGRESS') {
          changes.deliveredDate = null;
          changes.deliveredBy = '';
          changes.receiverName = '';
          changes.completionDate = null;
        }
        const nextRec = { ...r, ...changes };
        touched.push(nextRec);
        return nextRec;
      }
      return r;
    });

    const touchedKeys = collectKeysForRecords(touched);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    showToast(
      newStatus === 'RETURNED'
        ? `${ids.length} فایل وەک «🟣 گەڕاوەتەوە لای ئێمە» تۆمار کران — لە کارتی «گەڕاوەتەوە» هەموو کات دەیدۆزیتەوە`
        : `دۆخی ${ids.length} فایل بە سەرکەوتوویی لە کڵاود گۆڕدرا`,
      'success'
    );
    logActivity('STATUS_CHANGE', `گۆڕینی بەکۆمەڵی دۆخی (${ids.length}) فایل بۆ (${newStatus}) (لەلایەن: ${staffName})`, { count: ids.length, status: newStatus });
  };

  // Inline Status update from table
  const handleUpdateStatus = (id, newStatus) => {
    const allowed = newStatus === 'DELIVERED' ? (canDeliver(activeStaff) || canEdit(activeStaff)) : canEdit(activeStaff);
    if (!requirePermission(allowed, 'گۆڕینی دۆخی دۆسیە')) return;

    const staffName = getActiveStaffName();
    const target = records.find(r => r.id === id);
    if (!target) return;
    const today = getKurdistanDate();
    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();
    let updatedRec = target;

    const updated = records.map(r => {
      if (r.id === id) {
        const changes = {
          status: newStatus,
          handledBy: staffName,
          updatedAt: nowTs
        };
        if (newStatus === 'DELIVERED') {
          const resolvedKyc = r.kycStatus === 'PRE_VERIFIED' ? 'PRE_VERIFIED' : 'DONE_BY_US';
          changes.deliveredDate = r.deliveredDate || nowTime;
          changes.deliveredBy = staffName;
          changes.receiverName = r.receiverName || (r.hasRealName ? r.citizenName : 'هاوبەشی کارەبا');
          changes.isKycDone = true;
          changes.kycStatus = resolvedKyc;
          changes.kycType = resolvedKyc;
        } else if (newStatus === 'COMPLETED') {
          const resolvedKyc = r.kycStatus === 'PRE_VERIFIED' ? 'PRE_VERIFIED' : 'DONE_BY_US';
          changes.completionDate = r.completionDate || today;
          changes.isKycDone = true;
          changes.kycStatus = resolvedKyc;
          changes.kycType = resolvedKyc;
        } else if (newStatus === 'RETURNED') {
          changes.previousDeliveredDate = r.deliveredDate || r.previousDeliveredDate || null;
          changes.previousReceiverName = r.receiverName || r.previousReceiverName || '';
          changes.deliveredDate = null;
          changes.deliveredBy = '';
          changes.receiverName = '';
          changes.returnDate = nowTime;
          changes.returnStaff = staffName;
          const prevTimeline = Array.isArray(r.timeline) ? r.timeline : [];
          changes.timeline = [
            ...prevTimeline,
            {
              id: 'ret-' + nowTs,
              timestamp: nowTs,
              type: 'RETURN',
              title: 'گەڕانەوەی فایل بۆ ژووری ١٩ (دوای تەسلیمکردن)',
              date: today,
              time: nowTime.slice(11, 16),
              staff: staffName,
              badge: 'گەڕاوەتەوە 🟣',
              description: r.deliveredDate
                ? `فایلەکە پێشتر لە (${r.deliveredDate}) تەسلیمی (${r.receiverName || 'هاووڵاتی'}) کرابوو، و دووبارە هاتەوە لای ${staffName}.`
                : `فایلەکە دووبارە گەڕاوەتەوە بۆ ژووری ١٩ و لەلای (${staffName}) تۆمار کرا.`
            }
          ];
        } else if (newStatus === 'IN_PROGRESS') {
          changes.deliveredDate = null;
          changes.deliveredBy = '';
          changes.receiverName = '';
          changes.completionDate = null;
        }
        updatedRec = { ...r, ...changes };
        return updatedRec;
      }
      return r;
    });

    const touchedKeys = buildRecordKeys(updatedRec);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    showToast(
      newStatus === 'RETURNED'
        ? `فایلی (#${target?.fileNumber || id}) وەک «🟣 گەڕاوەتەوە لای ئێمە» تۆمار کرا — لە کارتی «گەڕاوەتەوە» دەتوانیت خێرا بیدۆزیتەوە`
        : 'دۆخی مامەڵە لە سێرڤەر بە سەرکەوتوویی نوێکرایەوە',
      'success'
    );
    logActivity('STATUS_CHANGE', `گۆڕینی دۆخی فایلی (${target?.fileNumber || id}) بۆ (${newStatus}) (لەلایەن: ${staffName})`, {
      fileNumber: target?.fileNumber,
      citizenName: target?.citizenName,
      status: newStatus
    });
  };

  // Update KYC status for a single record with 3 choices
  const handleUpdateKYC = (id, newKycStatus) => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی دۆخی KYC')) return;
    const staffName = getActiveStaffName();
    const target = records.find(r => r.id === id);
    if (!target) return;
    const isDone = newKycStatus === 'DONE_BY_US' || newKycStatus === 'PRE_VERIFIED';
    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();
    let updatedRec = target;

    const updated = records.map(r => {
      if (r.id === id) {
        updatedRec = {
          ...r,
          kycStatus: newKycStatus,
          kycType: newKycStatus,
          isKycDone: isDone,
          kycVerifiedAt: isDone ? (r.kycVerifiedAt || nowTime) : null,
          kycVerifiedBy: isDone ? (r.kycVerifiedBy || staffName) : null,
          updatedAt: nowTs
        };
        return updatedRec;
      }
      return r;
    });

    const touchedKeys = buildRecordKeys(updatedRec);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    const label = newKycStatus === 'DONE_BY_US' ? '🟢 ئێمە کردمان' : (newKycStatus === 'PRE_VERIFIED' ? '🔵 پێشتر کراوە (دەرەکی)' : '🟡 نەکراوە (پێنەدراوەتەوە)');
    showToast(`دۆخی KYC فایلی (${target?.fileNumber || id}) گۆڕدرا بۆ: ${label}`, 'info');
    logActivity('STATUS_CHANGE', `گۆڕینی دۆخی KYC فایلی (${target?.fileNumber || id}) بۆ (${label}) (لەلایەن: ${staffName})`, {
      fileNumber: target?.fileNumber,
      kycStatus: newKycStatus
    });
  };

  // Toggle KYC status for a single record
  const handleToggleKYC = (id) => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی دۆخی KYC')) return;
    const target = records.find(r => r.id === id);
    if (!target) return;
    let currentKyc = 'PENDING';
    if (target?.kycStatus === 'PRE_VERIFIED' || target?.kycType === 'PRE_VERIFIED') currentKyc = 'PRE_VERIFIED';
    else if (target?.isKycDone || target?.kycStatus === 'DONE' || target?.kycStatus === 'DONE_BY_US') currentKyc = 'DONE_BY_US';

    let nextKyc = 'DONE_BY_US';
    if (currentKyc === 'DONE_BY_US') nextKyc = 'PRE_VERIFIED';
    else if (currentKyc === 'PRE_VERIFIED') nextKyc = 'PENDING';
    else nextKyc = 'DONE_BY_US';

    handleUpdateKYC(id, nextKyc);
  };

  // Bulk KYC update
  const handleBatchUpdateKYC = (ids, kycValue = 'DONE_BY_US') => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی بەکۆمەڵی KYC')) return;
    const staffName = getActiveStaffName();
    const idSet = new Set(ids);
    const nowTime = getKurdistanDateTime(false);
    const nowTs = Date.now();
    const touched = [];

    let kycStatus = kycValue;
    if (kycValue === true) kycStatus = 'DONE_BY_US';
    else if (kycValue === false) kycStatus = 'PENDING';

    const isDone = kycStatus === 'DONE_BY_US' || kycStatus === 'PRE_VERIFIED';

    const updated = records.map(r => {
      if (idSet.has(r.id)) {
        const nextRec = {
          ...r,
          kycStatus: kycStatus,
          kycType: kycStatus,
          isKycDone: isDone,
          kycVerifiedAt: isDone ? (r.kycVerifiedAt || nowTime) : null,
          kycVerifiedBy: isDone ? (r.kycVerifiedBy || staffName) : null,
          updatedAt: nowTs
        };
        touched.push(nextRec);
        return nextRec;
      }
      return r;
    });

    const touchedKeys = collectKeysForRecords(touched);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    const label = kycStatus === 'DONE_BY_US' ? '🟢 ئێمە کردمان' : (kycStatus === 'PRE_VERIFIED' ? '🔵 پێشتر کراوە (دەرەکی)' : '🟡 نەکراوە (پێنەدراوەتەوە)');
    showToast(`دۆخی KYC بۆ ${ids.length} فایل گۆڕدرا بۆ: ${label}`, 'success');
  };

  // Toggle single record file type (Yellow Folder vs Paper)
  const handleToggleFileType = (id) => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی جۆری دۆسیە')) return;
    const staffName = getActiveStaffName();
    const target = records.find(r => r.id === id);
    if (!target) return;
    const nowTs = Date.now();
    let updatedRec = target;

    const updated = records.map(r => {
      if (r.id === id) {
        const nextType = r.fileType === 'YELLOW_FOLDER' ? 'PAPER' : 'YELLOW_FOLDER';
        updatedRec = { ...r, fileType: nextType, handledBy: staffName, updatedAt: nowTs };
        return updatedRec;
      }
      return r;
    });

    const touchedKeys = buildRecordKeys(updatedRec);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    showToast('جۆری دۆسیەکە لە کڵاود گۆڕدرا', 'info');
    logActivity('STATUS_CHANGE', `گۆڕینی جۆری فایلی (${target?.fileNumber || id}) (لەلایەن: ${staffName})`, { fileNumber: target?.fileNumber });
  };

  // Bulk File Type update
  const handleBatchUpdateFileType = (ids, newFileType) => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی بەکۆمەڵی جۆری دۆسیە')) return;
    const idSet = new Set(ids);
    const nowTs = Date.now();
    const touched = [];

    const updated = records.map(r => {
      if (idSet.has(r.id)) {
        const nextRec = { ...r, fileType: newFileType, updatedAt: nowTs };
        touched.push(nextRec);
        return nextRec;
      }
      return r;
    });

    const touchedKeys = collectKeysForRecords(touched);
    setRecords(updated);
    saveRecordsToCloud(updated, { touchedKeys });
    showToast(`جۆری ${ids.length} فایل گۆڕدرا بۆ ${newFileType === 'YELLOW_FOLDER' ? 'فایلی زەرد' : 'ئەوراق'}`, 'success');
  };

  // Delivery Modal confirm (preserves 3-state KYC: DONE_BY_US | PRE_VERIFIED | PENDING)
  const handleConfirmDelivery = (id, receiverName, customDate, note, kycStatusOrBool = 'DONE_BY_US', nationalId = '') => {
    if (!requirePermission(canDeliver(activeStaff), 'تەسلیمکردنەوەی دۆسیە')) return;
    const now = customDate || getKurdistanDateTime(false);
    const nowTs = Date.now();
    const staffName = getActiveStaffName();

    const target = records.find(r => r.id === id || (isValidRealFile(r.fileNumber) && String(r.fileNumber).trim() === String(id).trim()));
    const targetId = target?.id || id;
    const targetFile = target ? String(target.fileNumber).trim() : null;
    const isTargetSpecial = target ? Boolean(target.isSpecial) : false;

    let resolvedKyc = 'DONE_BY_US';
    if (kycStatusOrBool === 'DONE_BY_US' || kycStatusOrBool === 'PRE_VERIFIED' || kycStatusOrBool === 'PENDING') {
      resolvedKyc = kycStatusOrBool;
    } else if (kycStatusOrBool === false) {
      resolvedKyc = 'PENDING';
    } else if (target?.kycStatus === 'PRE_VERIFIED' || target?.kycType === 'PRE_VERIFIED') {
      resolvedKyc = 'PRE_VERIFIED';
    }
    const resolvedIsKycDone = resolvedKyc === 'DONE_BY_US' || resolvedKyc === 'PRE_VERIFIED';
    const touched = [];

    const updated = records.map(r => {
      const matchId = String(r.id) === String(targetId);
      const matchFile = targetFile && isValidRealFile(r.fileNumber) && String(r.fileNumber).trim() === targetFile && Boolean(r.isSpecial) === isTargetSpecial;
      if (matchId || matchFile) {
        const nextRec = {
          ...r,
          status: 'DELIVERED',
          deliveredDate: now,
          receiverName: receiverName || (r.hasRealName ? r.citizenName : 'هاوبەشی کارەبا'),
          deliveredBy: staffName,
          isKycDone: resolvedIsKycDone,
          kycStatus: resolvedKyc,
          kycType: resolvedKyc,
          kycVerifiedAt: resolvedIsKycDone ? (r.kycVerifiedAt || now) : null,
          kycVerifiedBy: resolvedIsKycDone ? (r.kycVerifiedBy || staffName) : null,
          nationalId: nationalId || r.nationalId || '',
          updatedAt: nowTs,
          notes: (r.notes ? r.notes + ' | ' : '') + (note ? note : `تەسلیم کرایەوە لە [${now}]`)
        };
        touched.push(nextRec);
        return nextRec;
      }
      return r;
    });

    const cleaned = deduplicateRecords(updated);
    const touchedKeys = collectKeysForRecords(touched);
    setRecords(cleaned);
    saveRecordsToCloud(cleaned, { touchedKeys });
    setDeliveryModalRecord(null);
    showToast(`فایل بە فەرمی تەسلیمی (${receiverName || 'هاووڵاتی'}) کرا لە [${customDate || now}] ✅`, 'success');
    logActivity('DELIVERY', `تەسلیمکردنەوەی فایلی (${target?.fileNumber || id}) بە [${receiverName || target?.citizenName || 'هاووڵاتی'}] (لەلایەن: ${staffName})`, {
      fileNumber: target?.fileNumber,
      kycStatus: resolvedKyc
    });
  };

  // ── 100% ISOLATED EXTERNAL TRACKING (DAILY EXCEL) HANDLERS ──
  const handleSaveExternalTracking = async (incomingRecords, options = {}) => {
    if (!requirePermission(canImportExcel(activeStaff) || canEdit(activeStaff), 'ئەپڵۆدکردنی داتای دەرەکی')) return;
    const staffName = getActiveStaffName();
    const res = await saveExternalTrackingToCloud(incomingRecords, {
      ...options,
      uploadedBy: staffName
    });
    if (res && Array.isArray(res.records)) {
      setExternalRecords(res.records);
      setExternalMeta(res.meta || null);
      const calledNote = options.convertedCalledCount > 0
        ? ` (${options.convertedCalledCount} دانەی call بوونە Done)`
        : '';
      showToast(
        `${res.records.length} دۆسیەی داتای دەرەکی بە سەربەخۆیی بڵاوکرایەوە${calledNote} ✅`,
        'success'
      );
      logActivity(
        'EXTERNAL_EXCEL_IMPORT',
        `نوێکردنەوەی داتای دەرەکی سەربەخۆ: ${res.records.length} دۆسیە (${options.mode === 'merge' ? 'تێکەڵکردن' : 'جێگرتنەوەی ڕۆژانە'}) — فایل: ${options.sourceFileName || 'Excel'} (لەلایەن: ${staffName})`,
        { count: res.records.length }
      );
    }
  };

  const handleToggleExternalStatus = async (extId) => {
    if (!requirePermission(canEdit(activeStaff), 'گۆڕینی دۆخی داتای دەرەکی')) return;
    const staffName = getActiveStaffName();
    const updated = externalRecords.map(r => {
      if (r.id === extId) {
        return {
          ...r,
          status: r.status === 'DONE' ? 'PENDING' : 'DONE',
          updatedAt: Date.now()
        };
      }
      return r;
    });
    setExternalRecords(updated);
    const res = await saveExternalTrackingToCloud(updated, {
      mode: 'replace',
      sourceFileName: externalMeta?.sourceFileName || 'Manual Update',
      uploadedBy: staffName,
      convertedCalledCount: externalMeta?.convertedCalledCount || 0
    });
    if (res?.meta) setExternalMeta(res.meta);
    showToast('دۆخی دۆسیەی دەرەکی نوێکرایەوە ✅', 'info');
  };

  const handleClearExternalTracking = async () => {
    if (!requirePermission(canDelete(activeStaff), 'بەتاڵکردنی داتای دەرەکی')) return;
    const staffName = getActiveStaffName();
    await clearExternalTrackingCloud(staffName);
    setExternalRecords([]);
    setExternalMeta(null);
    showToast('تەنها لیستی داتای دەرەکی بەتاڵ کرایەوە (ژووری ١٩ پارێزراوە)', 'info');
    logActivity('EXTERNAL_EXCEL_IMPORT', `بەتاڵکردنی لیستی داتای دەرەکی سەربەخۆ (لەلایەن: ${staffName})`, { count: 0 });
  };

  const handlePromoteExternalToRoom19 = (extRec) => {
    if (!requirePermission(canCreate(activeStaff), 'داخڵکردنی دۆسیە بۆ ژووری ١٩')) return;
    const noteParts = [];
    if (extRec?.code) noteParts.push(`کۆدی دەرەکی: ${extRec.code}`);
    if (extRec?.caseReason) noteParts.push(`Case: ${extRec.caseReason}`);
    if (extRec?.note) noteParts.push(extRec.note);
    if (extRec?.date) noteParts.push(`بەرواری دەرەکی: ${extRec.date}`);

    setEditingRecord(null);
    setPrefillRecordData({
      accountNumber: extRec?.accountNumber || '',
      phoneNumber: extRec?.phoneNumber || '',
      citizenName: extRec?.citizenName || '',
      notes: noteParts.join(' | ')
    });
    setIsRecordModalOpen(true);
  };

  // Restore from Cloud/JSON Backup OR Reset to Demo
  const handleResetData = async (recordsToRestore) => {
    if (!requirePermission(canManageSettings(activeStaff), 'گەڕاندنەوەی باکئەپ یان فۆرماتکردنی داتا')) return;
    const staffName = getActiveStaffName();

    if (Array.isArray(recordsToRestore)) {
      if (records.length > 0) {
        await takeCloudBackup(records, `باکئەپی خۆکار پێش گەڕاندنەوەی باکئەپ (${staffName})`);
      }
      const nowTs = Date.now();
      const restored = deduplicateRecords(recordsToRestore).map(r => (r.updatedAt ? r : { ...r, updatedAt: nowTs }));
      setRecords(restored);
      await saveRecordsToCloud(restored, { isFullReplace: true });
      showToast(`${restored.length} دۆسیە لە باکئەپەوە بە سەرکەوتوویی گەڕێندرانەوە ✅`, 'success');
      logActivity('RESTORE', `گەڕاندنەوەی باکئەپ: ${restored.length} دۆسیە گەڕێندرانەوە (لەلایەن: ${staffName})`, { count: restored.length });
      return;
    }

    if (window.confirm('ئایا دڵنیایت لە گەڕاندنەوەی داتاکان بۆ داتای سەرەتایی نموونەیی؟ باکئەپێکی پارێزراوی داتاکانی ئێستا خۆکارانە هەڵدەگیرێت.')) {
      if (records.length > 0) {
        await takeCloudBackup(records, `باکئەپی خۆکار پێش فۆرماتکردن (${staffName})`);
      }
      const reset = await resetToDemoRecords();
      setRecords(reset);
      await saveRecordsToCloud(reset, { isFullReplace: true });
      showToast('داتاکان لە سێرڤەر گەڕێندرانەوە بۆ دۆخی سەرەتایی', 'info');
      logActivity('RESTORE', `فۆرماتکردن و گەڕاندنەوە بۆ داتای سەرەتایی (${reset.length} دۆسیە) (لەلایەن: ${staffName})`, { count: reset.length });
    }
  };

  const handleQueueNavigate = (mode, ticketCode = '') => {
    if (mode === 'admin') {
      window.history.pushState({}, '', '/');
      setQueueRoute({ mode: null, ticket: '' });
      return;
    }
    const nextUrl =
      mode === 'check' && ticketCode
        ? `/?queue=check&ticket=${encodeURIComponent(ticketCode)}`
        : `/?queue=${mode}`;
    window.history.pushState({}, '', nextUrl);
    setQueueRoute({ mode, ticket: ticketCode || '' });
  };

  if (queueRoute.mode === 'kiosk') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <QueueKioskView onNavigateMode={handleQueueNavigate} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (queueRoute.mode === 'display') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <QueueDisplayView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (queueRoute.mode === 'check') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <QueueCheckView initialTicket={queueRoute.ticket} onNavigateMode={handleQueueNavigate} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <div className="relative min-h-screen flex flex-col font-kurdish antialiased bg-[#f4f7fb] dark:bg-[#060a15] text-slate-900 dark:text-slate-100 transition-colors duration-300 overflow-x-hidden w-full max-w-[100vw]">

      {/* Ambient Energy Aura Orbs (Pure radial-gradient: identical glow at 0% GPU blur cost) */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div
          className="absolute -top-40 -right-40 w-96 sm:w-[560px] h-96 sm:h-[560px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(245, 158, 11, 0.14) 0%, rgba(234, 179, 8, 0.06) 45%, transparent 72%)' }}
        />
        <div
          className="absolute top-1/2 -left-40 w-96 sm:w-[580px] h-96 sm:h-[580px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(6, 182, 212, 0.1) 0%, rgba(14, 165, 233, 0.04) 45%, transparent 72%)' }}
        />
        <div
          className="absolute -bottom-40 right-1/4 w-96 sm:w-[500px] h-96 sm:h-[500px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(245, 158, 11, 0.09) 0%, rgba(249, 115, 22, 0.04) 45%, transparent 72%)' }}
        />
      </div>

      {/* 3D Antigravity Floating Particle Field */}
      <AntigravityBackground isDarkMode={isDarkMode} />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 animate-bounce">
          <div className={`px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 border text-sm font-bold ${
            toast.type === 'success'
              ? 'bg-emerald-900/95 dark:bg-emerald-950/90 border-emerald-500 text-white dark:text-emerald-200 shadow-emerald-500/20'
              : toast.type === 'error'
                ? 'bg-rose-900/95 dark:bg-rose-950/90 border-rose-500 text-white dark:text-rose-200 shadow-rose-500/20'
                : 'bg-blue-900/95 dark:bg-blue-950/90 border-blue-500 text-white dark:text-blue-200 shadow-blue-500/20'
          }`}>
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            ) : toast.type === 'error' ? (
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            ) : (
              <Info className="w-5 h-5 text-blue-400" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Navigation */}
      <Navbar
        currentView={currentView}
        setCurrentView={setCurrentView}
        isAdmin={isAdmin}
        isAdminPath={isAdminPath}
        activeStaff={activeStaff}
        onOpenAdminLogin={() => setIsLoginOpen(true)}
        onAdminLogout={handleAdminLogout}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
        isSidebarOpen={isSidebarOpen}
        language={language}
        onLanguageChange={handleLanguageChange}
      />

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {currentView === 'citizen' ? (
          <ErrorBoundary>
            <CitizenSearch
              records={records}
              externalRecords={externalRecords}
              language={language}
              onOpenPrintModal={(rec) => setPrintModalRecord(rec)}
            />
          </ErrorBoundary>
        ) : !isAdmin ? (
          <Suspense fallback={<LoadingFallback />}>
            <AdminLoginView
              onLoginSuccess={handleLoginSuccess}
              onGoToCitizen={() => setCurrentView('citizen')}
              onOpenScanner={() => setIsScannerOpen(true)}
            />
          </Suspense>
        ) : (
          <ErrorBoundary>
            <Suspense fallback={<LoadingFallback />}>
              <AdminDashboard
                records={records}
                trashRecords={trashRecords}
                externalRecords={externalRecords}
                externalMeta={externalMeta}
                activeStaff={activeStaff}
                isSidebarOpen={isSidebarOpen}
                setIsSidebarOpen={setIsSidebarOpen}
                onOpenExcelImport={() => setIsExcelOpen(true)}
                onOpenAddModal={() => { setEditingRecord(null); setPrefillRecordData(null); setIsRecordModalOpen(true); }}
                onOpenEditModal={(rec) => { setPrefillRecordData(null); setEditingRecord(rec); setIsRecordModalOpen(true); }}
                onOpenDeliveryModal={(rec) => setDeliveryModalRecord(rec)}
                onOpenPrintModal={(rec) => setPrintModalRecord(rec)}
                onOpenScanner={() => setIsScannerOpen(true)}
                onDeleteRecord={handleDeleteRecord}
                onBatchDelete={handleBatchDelete}
                onRestoreRecord={handleRestoreRecord}
                onBatchRestore={handleBatchRestore}
                onPermanentDelete={handlePermanentDelete}
                onBatchPermanentDelete={handleBatchPermanentDelete}
                onEmptyTrash={handleEmptyTrash}
                onBatchUpdateStatus={handleBatchUpdateStatus}
                onBatchUpdateFileType={handleBatchUpdateFileType}
                onToggleFileType={handleToggleFileType}
                onToggleKYC={handleToggleKYC}
                onUpdateKYC={handleUpdateKYC}
                onBatchUpdateKYC={handleBatchUpdateKYC}
                onBatchEditRecords={handleBatchEditRecords}
                onUpdateStatus={handleUpdateStatus}
                onSaveRecord={handleSaveRecord}
                onResetData={handleResetData}
                onSaveExternalTracking={handleSaveExternalTracking}
                onToggleExternalStatus={handleToggleExternalStatus}
                onClearExternalTracking={handleClearExternalTracking}
                onPromoteExternalToRoom19={handlePromoteExternalToRoom19}
                onShowToast={showToast}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </main>

      {/* Footer */}
      <Footer language={language} />

      {/* Lazy-mounted heavy modals (downloaded only when opened) */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <RunakiSmartScanner
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            records={records}
            onSelectRecord={(rec) => {
              setPrefillRecordData(null);
              setEditingRecord(rec);
              setIsRecordModalOpen(true);
              setIsScannerOpen(false);
            }}
            onSearchInSystem={(term) => {
              setIsScannerOpen(false);
              window.dispatchEvent(new CustomEvent('smart_scanner_search', { detail: term }));
            }}
          />
        </Suspense>
      )}

      {isLoginOpen && (
        <Suspense fallback={null}>
          <AdminLoginModal
            isOpen={isLoginOpen}
            onClose={() => setIsLoginOpen(false)}
            onLoginSuccess={handleLoginSuccess}
          />
        </Suspense>
      )}

      {isRecordModalOpen && (
        <Suspense fallback={null}>
          <RecordModal
            isOpen={isRecordModalOpen}
            onClose={() => { setIsRecordModalOpen(false); setEditingRecord(null); setPrefillRecordData(null); }}
            onSave={handleSaveRecord}
            editingRecord={editingRecord}
            prefillData={prefillRecordData}
            records={records}
          />
        </Suspense>
      )}

      {isExcelOpen && (
        <Suspense fallback={null}>
          <ExcelModal
            isOpen={isExcelOpen}
            onClose={() => setIsExcelOpen(false)}
            onImportSuccess={handleImportSuccess}
          />
        </Suspense>
      )}

      {Boolean(deliveryModalRecord) && (
        <Suspense fallback={null}>
          <DeliveryModal
            isOpen={Boolean(deliveryModalRecord)}
            onClose={() => setDeliveryModalRecord(null)}
            record={deliveryModalRecord}
            onConfirm={handleConfirmDelivery}
          />
        </Suspense>
      )}

      {Boolean(printModalRecord) && (
        <Suspense fallback={null}>
          <PrintReceiptModal
            isOpen={Boolean(printModalRecord)}
            onClose={() => setPrintModalRecord(null)}
            record={printModalRecord}
            language={language}
          />
        </Suspense>
      )}

      {/* Floating Scroll Navigator (Top / Bottom) */}
      <ScrollNavigator />

      {/* Luxury Custom Electric Cursor & Click Shockwave */}
      <CustomElectricCursor />

    </div>
  );
}
