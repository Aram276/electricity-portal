import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import { 
  Search, 
  Zap, 
  CheckCircle2, 
  Clock, 
  PhoneMissed, 
  PackageCheck, 
  AlertCircle, 
  Printer, 
  Copy, 
  Check, 
  Building2, 
  User, 
  Phone, 
  Hash, 
  Calendar, 
  FileText, 
  Archive, 
  Sparkles, 
  Info,
  ShieldCheck,
  Layers,
  CheckCheck,
  HelpCircle,
  Folder,
  PhoneOff,
  LogIn,
  LogOut,
  RotateCcw,
  X
} from 'lucide-react';
import { formatKurdistanDateTime, toLatinDigits } from '../utils/dateUtils';
import { getTranslation } from '../utils/translations';
import {
  translateExternalCase,
  extractAccountTokens,
  getExternalPhoneCore
} from '../utils/externalTrackingUtils';
import RoonakiLogo from './RoonakiLogo';
import confetti from 'canvas-confetti';
import HolographicTiltCard from './HolographicTiltCard';

// Royal Sparkle Confetti Micro-interaction
function triggerSparkleConfetti(event) {
  try {
    let x = 0.5;
    let y = 0.5;
    if (event && event.clientX && event.clientY) {
      x = event.clientX / window.innerWidth;
      y = event.clientY / window.innerHeight;
    }
    // High-energy golden & neon sparkles
    confetti({
      particleCount: 32,
      spread: 70,
      origin: { x, y },
      colors: ['#f59e0b', '#fbbf24', '#10b981', '#06b6d4', '#ffffff'],
      ticks: 140,
      gravity: 1.1,
      scalar: 0.85,
      shapes: ['circle', 'square']
    });
  } catch (err) {
    // Graceful fallback
  }
}

// Instant Zero-Jank Counter (eliminates 60FPS React setState loops during search & updates)
function AnimatedCounter({ value }) {
  const num = typeof value === 'number' ? value : parseInt(value, 10) || 0;
  return <span>{num.toLocaleString('en-US')}</span>;
}

// Check if phone number is missing
function isPhoneMissing(record) {
  if (!record) return true;
  const p = record.phoneNumber;
  if (!p && p !== 0) return true;
  const str = String(p).trim();
  return !str || str === 'نیە' || str === '-';
}

// Check if account number / ID is missing
function isIdMissing(record) {
  if (!record) return true;
  const a = record.accountNumber;
  if (!a && a !== 0) return true;
  const str = String(a).trim();
  return !str || str === 'نیە' || str === '-';
}

// Ultra-Smart Kurdish & Arabic text normalizer (Fuzzy-tolerant, preserves H vs E)
function normalizeKurdishFuzzy(str) {
  if (!str) return '';
  return toLatinDigits(str)
    .toLowerCase()
    // Unify all Kurdish/Arabic variants of Heh: ھ (U+06BE) -> ه (U+0647)
    .replace(/[\u06BE]/g, 'ه')
    // Unify Kurdish/Arabic Yeh variants: ي, ى, ئ, ێ -> ی
    .replace(/[يىئێی]/g, 'ی')
    // Unify Kaf variants: ك -> ک
    .replace(/[ك]/g, 'ک')
    // Unify R / L variants: ڕ -> ر, ڵ -> ل
    .replace(/[ڕ]/g, 'ر')
    .replace(/[ڵ]/g, 'ل')
    // Unify O / Waw variants: ۆ -> و
    .replace(/[ۆو]/g, 'و')
    // Unify Alef variants: أ, إ, آ, ٱ -> ا
    .replace(/[أإآٱ]/g, 'ا')
    // Arabic Taa Marbuta: ة -> ه
    .replace(/[ة]/g, 'ه')
    // Remove Tashkeel, Tatweel, and Harakat
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Remove Zero-Width Non-Joiner (ZWNJ), ZWJ, and invisible formatting chars
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
    // Normalize multiple spaces into single space
    .replace(/\s+/g, ' ')
    .trim();
}

// Normalize Iraqi mobile phone number to core subscriber digits (stripping +964, 00964, 0)
function normalizeIraqiPhone(str) {
  if (!str && str !== 0) return '';
  const s = String(str).trim();
  if (!s || s === 'نیە' || s === '-') return '';
  let digits = toLatinDigits(s).replace(/[^0-9]/g, '');
  if (digits.startsWith('00964')) digits = digits.slice(5);
  else if (digits.startsWith('964')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

function getSpecialCategoryLabel(categoryKey, isAr) {
  switch (categoryKey) {
    case 'METER_REQUEST':
      return isAr ? '🔌 طلب مقياس جديد (پێوەر داواکردن)' : '🔌 پێوەر داواکردن (داواکاری نوێ)';
    case 'METER_REPAIR':
      return isAr ? '🛠️ تصليح وصيانة المقياس (پێوەر چاککردنەوە)' : '🛠️ پێوەر چاککردنەوە / چاکسازی';
    case 'INSPECTION':
      return isAr ? '🔍 كشف وتدقيق موقعي (کەشف)' : '🔍 کەشف / پشکنینی شوێن و پێوەر';
    case 'METER_TRANSFER':
      return isAr ? '🔄 نقل المقياس وتحويل الموقع' : '🔄 گواستنەوەی پێوەر / جێگۆڕکێ';
    case 'NAME_CHANGE':
      return isAr ? '📝 تغيير وتنازل اسم المشترك' : '📝 گۆڕینی ناوی هاوبەش';
    case 'VIP':
      return isAr ? '👑 أولوية خاصة (VIP)' : '👑 دۆسیەی تایبەت (VIP)';
    case 'DIRECTOR':
      return isAr ? '🏛️ أمر وتوجيه المدير' : '🏛️ فەرمانی بەڕێوەبەر';
    case 'URGENT':
      return isAr ? '⚡ عاجل جداً وفوري' : '⚡ زۆر بەپەلە';
    case 'COURT':
      return isAr ? '⚖️ القضاء والشؤون القانونية' : '⚖️ دادگا و یاسایی';
    case 'METER_ISSUE':
      return isAr ? '📟 فحص العداد والمنظومة' : '📟 کێشەی پێوەر و ڕووناکی';
    case 'OTHER':
    default:
      return isAr ? '⭐ معاملة ذات متابعة خاصة' : '⭐ دۆسیەی تایبەت و بەدواداچوون';
  }
}

export default function CitizenSearch({ records, externalRecords = [], onOpenPrintModal, language = 'ku' }) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [searchMode, setSearchMode] = useState('ALL'); // 'ALL' | 'NAME' | 'FILE' | 'PHONE' | 'ID' | 'MISSING_PHONE' | 'MISSING_ID' | 'MISSING_ANY'
  const [searchResults, setSearchResults] = useState([]);
  const [externalSearchResults, setExternalSearchResults] = useState([]);
  const [displayLimit, setDisplayLimit] = useState(25);
  const [extDisplayLimit, setExtDisplayLimit] = useState(15);
  const [hasSearched, setHasSearched] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const inputRef = useRef(null);
  const resultsRef = useRef(null);


  const t = getTranslation(language);
  const isAr = language === 'ar';

  // Overall system counts for live animated counters
  const totalRecordsAll = (records || []).length;
  const totalCompletedAll = useMemo(() => (records || []).filter(r => r.status === 'COMPLETED' || r.status === 'DELIVERED').length, [records]);
  const totalInProgressAll = useMemo(() => (records || []).filter(r => r.status === 'IN_PROGRESS' || r.status === 'RETURNED' || r.status === 'NOT_CONTACTED').length, [records]);

  // Pre-index records for blazing fast 60FPS search without repeated regex calculations
  const indexedRecords = useMemo(() => {
    const list = Array.isArray(records) ? records : [];
    return list.map(r => {
      if (!r || typeof r !== 'object') return null;
      const fileStr = toLatinDigits(String(r.fileNumber || '')).trim().toLowerCase();
      const accStr = toLatinDigits(String(r.accountNumber || '')).trim();
      const recPhone = normalizeIraqiPhone(r.phoneNumber);
      const citizenName = String(r.citizenName || '').trim();
      const receiverName = String(r.receiverName || '').trim();
      const fuzzyName = normalizeKurdishFuzzy(citizenName);
      const compactFuzzyName = fuzzyName.replace(/\s+/g, '');
      const fuzzyReceiver = normalizeKurdishFuzzy(receiverName);
      const compactReceiver = fuzzyReceiver.replace(/\s+/g, '');
      const isPNull = isPhoneMissing(r);
      const isINull = isIdMissing(r);

      return {
        record: r,
        isDeleted: Boolean(r.isDeleted),
        fileStr,
        accStr,
        recPhone,
        citizenName,
        receiverName,
        fuzzyName,
        compactFuzzyName,
        fuzzyReceiver,
        compactReceiver,
        isPhoneMissing: isPNull,
        isIdMissing: isINull
      };
    }).filter(Boolean);
  }, [records]);

  const missingPhoneCount = useMemo(() => indexedRecords.filter(r => !r.isDeleted && r.isPhoneMissing).length, [indexedRecords]);
  const missingIdCount = useMemo(() => indexedRecords.filter(r => !r.isDeleted && r.isIdMissing).length, [indexedRecords]);
  const missingAnyCount = useMemo(() => indexedRecords.filter(r => !r.isDeleted && (r.isPhoneMissing || r.isIdMissing)).length, [indexedRecords]);

  // Pre-index isolated External Tracking records (100% separate from Room 19 counts and missing lists)
  const indexedExternalRecords = useMemo(() => {
    const list = Array.isArray(externalRecords) ? externalRecords : [];
    return list.map(r => {
      if (!r || typeof r !== 'object') return null;
      const tokens = extractAccountTokens(r.accountNumber);
      const phoneCore = getExternalPhoneCore(r.phoneNumber);
      const altPhoneCore = getExternalPhoneCore(r.altPhone);
      const citizenName = String(r.citizenName || '').trim();
      const fuzzyName = normalizeKurdishFuzzy(citizenName);
      const compactFuzzyName = fuzzyName.replace(/\s+/g, '');

      return {
        record: r,
        tokens,
        accSearch: tokens.join(' '),
        phoneCore,
        altPhoneCore,
        fuzzyName,
        compactFuzzyName
      };
    }).filter(Boolean);
  }, [externalRecords]);

  // Perform Smart Ranked Search (Super-optimized in-memory scan, <1ms)
  const executeSearch = (searchQuery, currentMode) => {
    try {
      const rawQuery = (searchQuery || '').trim();
      
      // If no text query: in missing modes, display all records in that category
      if (!rawQuery) {
        setExternalSearchResults([]);
        if (currentMode === 'MISSING_PHONE') {
          setSearchResults(indexedRecords.filter(r => !r.isDeleted && r.isPhoneMissing).map(r => r.record));
          setHasSearched(true);
          return;
        }
        if (currentMode === 'MISSING_ID') {
          setSearchResults(indexedRecords.filter(r => !r.isDeleted && r.isIdMissing).map(r => r.record));
          setHasSearched(true);
          return;
        }
        if (currentMode === 'MISSING_ANY') {
          setSearchResults(indexedRecords.filter(r => !r.isDeleted && (r.isPhoneMissing || r.isIdMissing)).map(r => r.record));
          setHasSearched(true);
          return;
        }
        setSearchResults([]);
        setHasSearched(false);
        return;
      }

      setHasSearched(true);

      const latinQuery = toLatinDigits(rawQuery);
      const fuzzyQ = normalizeKurdishFuzzy(rawQuery);
      const compactFuzzyQ = fuzzyQ.replace(/\s+/g, '');
      const cleanDigitsQ = latinQuery.replace(/[^0-9]/g, '');
      const queryPhone = normalizeIraqiPhone(rawQuery);
      const queryWords = fuzzyQ.split(' ').filter(Boolean);

      const scoredMatches = [];

      for (let i = 0; i < indexedRecords.length; i++) {
        const r = indexedRecords[i];
        if (!r || r.isDeleted) continue;

        // Check missing constraints if mode is missing
        if (currentMode === 'MISSING_PHONE' && !r.isPhoneMissing) continue;
        if (currentMode === 'MISSING_ID' && !r.isIdMissing) continue;
        if (currentMode === 'MISSING_ANY' && (!r.isPhoneMissing && !r.isIdMissing)) continue;

        let score = 0;

        // ── 1. EXACT FILE NUMBER (Highest Priority: 1000 points) ──
        if (cleanDigitsQ && (r.fileStr === cleanDigitsQ || r.fileStr === compactFuzzyQ)) {
          score = Math.max(score, 1000);
        }

        // ── 2. EXACT PHONE NUMBER OR EXACT SUBSCRIBER NUMBER (950 / 930 points) ──
        if (queryPhone && queryPhone.length >= 7) {
          if (r.recPhone === queryPhone) {
            score = Math.max(score, 950);
          } else if (r.recPhone.endsWith(queryPhone)) {
            score = Math.max(score, 930);
          }
        }

        // ── 3. EXACT ACCOUNT NUMBER (900 points) ──
        if (cleanDigitsQ && cleanDigitsQ.length >= 6 && r.accStr === cleanDigitsQ) {
          score = Math.max(score, 900);
        }

        // ── 4. EXACT CITIZEN NAME (850 points) ──
        if (fuzzyQ && (r.fuzzyName === fuzzyQ || r.compactFuzzyName === compactFuzzyQ)) {
          score = Math.max(score, 850);
        }

        // ── 5. NAME ALL WORDS MATCH (750 points) ──
        if (queryWords.length > 0 && queryWords.every(w => r.fuzzyName.includes(w))) {
          score = Math.max(score, 750);
        }

        // ── 6. RECEIVER NAME MATCH (700 points) ──
        if (queryWords.length > 0 && queryWords.every(w => r.fuzzyReceiver.includes(w))) {
          score = Math.max(score, 700);
        }

        // ── 7. NAME STARTS WITH QUERY (650 points) ──
        if (fuzzyQ && (r.fuzzyName.startsWith(fuzzyQ) || r.compactFuzzyName.startsWith(compactFuzzyQ))) {
          score = Math.max(score, 650);
        }

        // ── 8. NAME SUBSTRING MATCH (500 points) ──
        if (fuzzyQ && (r.fuzzyName.includes(fuzzyQ) || r.compactFuzzyName.includes(compactFuzzyQ))) {
          score = Math.max(score, 500);
        }

        // ── 9. PARTIAL PHONE MATCH (only if queryPhone has at least 3 digits, 450 points) ──
        if (queryPhone && queryPhone.length >= 3 && (r.recPhone.includes(queryPhone) || r.recPhone.endsWith(queryPhone))) {
          score = Math.max(score, 450);
        }

        // ── 10. PARTIAL ACCOUNT NUMBER (only if digits >= 4, 350 points) ──
        if (cleanDigitsQ && cleanDigitsQ.length >= 4 && r.accStr.includes(cleanDigitsQ)) {
          score = Math.max(score, 350);
        }

        // ── 11. FILE NUMBER STARTS WITH (only if digits >= 1, 300 points) ──
        if (cleanDigitsQ && r.fileStr.startsWith(cleanDigitsQ)) {
          score = Math.max(score, 300);
        }

        // ── 12. MODE-SPECIFIC ENFORCEMENT ──
        if (currentMode === 'NAME' && !(r.fuzzyName.includes(fuzzyQ) || r.compactFuzzyName.includes(compactFuzzyQ) || (queryWords.length > 0 && queryWords.every(w => r.fuzzyName.includes(w))))) {
          continue;
        }
        if (currentMode === 'FILE' && !(r.fileStr === cleanDigitsQ || r.fileStr.includes(cleanDigitsQ))) {
          continue;
        }
        if (currentMode === 'PHONE' && !(queryPhone && queryPhone.length >= 3 && (r.recPhone.includes(queryPhone) || r.recPhone.endsWith(queryPhone)))) {
          continue;
        }
        if (currentMode === 'ID' && !(cleanDigitsQ && cleanDigitsQ.length >= 3 && r.accStr.includes(cleanDigitsQ))) {
          continue;
        }

        if (score > 0) {
          scoredMatches.push({ record: r.record, score });
        }
      }

      // Sort by highest score first, then by numerical fileNumber
      scoredMatches.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        const numA = parseInt(a.record?.fileNumber, 10) || 0;
        const numB = parseInt(b.record?.fileNumber, 10) || 0;
        return numA - numB;
      });

      const finalRoom19 = scoredMatches.map(m => m.record);
      setSearchResults(finalRoom19);

      // ── ALSO SEARCH ISOLATED EXTERNAL TRACKING (only in ALL, ID, PHONE, NAME modes) ──
      // Priority rule: If an Account Number already appeared in Room 19 results, hide the duplicate external entry!
      const canSearchExternal =
        indexedExternalRecords.length > 0 &&
        (currentMode === 'ALL' || currentMode === 'ID' || currentMode === 'PHONE' || currentMode === 'NAME');

      if (!canSearchExternal) {
        setExternalSearchResults([]);
      } else {
        const room19MatchedTokens = new Set();
        finalRoom19.forEach(rec => {
          extractAccountTokens(rec?.accountNumber).forEach(tok => room19MatchedTokens.add(tok));
        });

        const extScored = [];
        for (let i = 0; i < indexedExternalRecords.length; i++) {
          const item = indexedExternalRecords[i];
          if (!item) continue;

          // Skip if already officially registered in Room 19 results
          if (item.tokens.length > 0 && item.tokens.some(tok => room19MatchedTokens.has(tok))) {
            continue;
          }

          let score = 0;
          const allowAcc = currentMode === 'ALL' || currentMode === 'ID';
          const allowPhone = currentMode === 'ALL' || currentMode === 'PHONE';
          const allowName = currentMode === 'ALL' || currentMode === 'NAME';

          if (allowAcc && cleanDigitsQ) {
            if (cleanDigitsQ.length >= 6 && item.tokens.includes(cleanDigitsQ)) {
              score = Math.max(score, 950);
            } else if (cleanDigitsQ.length >= 5 && item.accSearch.includes(cleanDigitsQ)) {
              score = Math.max(score, 450);
            }
          }

          if (allowPhone && queryPhone) {
            if (queryPhone.length >= 7) {
              if (item.phoneCore === queryPhone || item.altPhoneCore === queryPhone) {
                score = Math.max(score, 920);
              } else if (
                (item.phoneCore && item.phoneCore.endsWith(queryPhone)) ||
                (item.altPhoneCore && item.altPhoneCore.endsWith(queryPhone))
              ) {
                score = Math.max(score, 880);
              }
            } else if (queryPhone.length >= 4) {
              if (
                (item.phoneCore && item.phoneCore.includes(queryPhone)) ||
                (item.altPhoneCore && item.altPhoneCore.includes(queryPhone))
              ) {
                score = Math.max(score, 420);
              }
            }
          }

          if (allowName && fuzzyQ && fuzzyQ.length >= 2 && item.fuzzyName) {
            if (item.fuzzyName === fuzzyQ || item.compactFuzzyName === compactFuzzyQ) {
              score = Math.max(score, 850);
            } else if (queryWords.length > 0 && queryWords.every(w => item.fuzzyName.includes(w))) {
              score = Math.max(score, 720);
            } else if (item.fuzzyName.includes(fuzzyQ) || item.compactFuzzyName.includes(compactFuzzyQ)) {
              score = Math.max(score, 480);
            }
          }

          if (score > 0) {
            extScored.push({ record: item.record, score });
          }
        }

        extScored.sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (a.record.status !== b.record.status) {
            return a.record.status === 'DONE' ? -1 : 1;
          }
          return (b.record.rowIndex || 0) - (a.record.rowIndex || 0);
        });

        setExternalSearchResults(extScored.map(m => m.record));
        setExtDisplayLimit(15);
      }
    } catch (err) {
      console.error('Search execution error:', err);
      setSearchResults([]);
      setExternalSearchResults([]);
    }
  };

  // Dedicated Search Submit Handler (Mobile & iPhone optimized, fast and lag-free)
  const handleSearchSubmit = (e) => {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }
    try {
      // Dismiss iOS / Android on-screen keyboard cleanly
      if (inputRef.current) {
        inputRef.current.blur();
      }
      executeSearch(query, searchMode);

      // Smoothly scroll down to results on mobile if a search was performed
      if (query.trim().length > 0) {
        setTimeout(() => {
          try {
            const target = resultsRef.current || document.getElementById('search-results-section');
            if (target) {
              const rect = target.getBoundingClientRect();
              const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
              window.scrollTo({
                top: Math.max(0, rect.top + scrollTop - 70),
                behavior: 'smooth'
              });
            }
          } catch (scrollErr) {
            // Safe fallback
          }
        }, 120);
      }
    } catch (err) {
      console.error('Submit error:', err);
    }
  };


  // Run instant search whenever deferredQuery or searchMode changes (smooth 60fps, zero typing lag)
  useEffect(() => {
    executeSearch(deferredQuery, searchMode);
  }, [deferredQuery, searchMode, indexedRecords, indexedExternalRecords]);

  const handleCopyFileNumber = (recordId, text, e) => {
    if (!text || text === 'نیە' || text === '-') return;
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(String(text)).catch(() => {});
      }
    } catch (err) {
      // Ignore clipboard write errors on insecure mobile contexts
    }
    setCopiedId(recordId);
    triggerSparkleConfetti(e);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const getStatusDetails = (statusKey) => {
    if (isAr) {
      if (statusKey === 'COMPLETED') {
        return {
          label: 'مكتملة وجاهزة للاستلام',
          shortLabel: 'مكتملة',
          citizenStatusTitle: 'معاملتك منجزة بنجاح وجاهزة للاستلام',
          citizenStatusDesc: 'يمكنك مراجعة شعبة المشتركين لاستلام إضبارتك مع جلب المستمسكات الثبوتية',
          citizenAction: 'يرجى مراجعة الدائرة مع جلب الهوية الأصلية للاستلام',
          badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/30',
          bgLight: 'bg-emerald-50/50 dark:bg-emerald-950/20',
          borderClass: 'border-emerald-200 dark:border-emerald-800'
        };
      }
      if (statusKey === 'DELIVERED') {
        return {
          label: 'تم التسليم للمشترك',
          shortLabel: 'تم التسليم',
          citizenStatusTitle: 'تم تسليم الإضبارة رسمياً لصاحبها',
          citizenStatusDesc: 'هذه المعاملة تم تسليمها وتوثيقها في النظام الإلكتروني',
          citizenAction: 'تم التسليم رسمياً - لا حاجة للمراجعة',
          badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-400 border-blue-300 dark:border-blue-500/30',
          bgLight: 'bg-blue-50/50 dark:bg-blue-950/20',
          borderClass: 'border-blue-200 dark:border-blue-800'
        };
      }
      if (statusKey === 'RETURNED') {
        return {
          label: 'معادة للدائرة (محفوظة لدينا)',
          shortLabel: 'معادة للدائرة',
          citizenStatusTitle: 'تمت إعادة إضبارتك إلى الغرفة ١٩ وهي محفوظة لدينا',
          citizenStatusDesc: 'تم تسليم الإضبارة سابقاً وأُعيدت مجدداً إلى الغرفة ١٩ للمتابعة والتدقيق',
          citizenAction: 'إضبارتك محفوظة لدينا في الغرفة ١٩ حالياً',
          badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300 border-purple-300 dark:border-purple-500/40',
          bgLight: 'bg-purple-50/50 dark:bg-purple-950/20',
          borderClass: 'border-purple-200 dark:border-purple-800'
        };
      }
      return {
        label: 'قيد الإنجاز والمتابعة الفنية',
        shortLabel: 'قيد الإنجاز',
        citizenStatusTitle: 'معاملتك قيد التدقيق والمتابعة الفنية بالدائرة',
        citizenStatusDesc: 'يرجى الانتظار لحين اكتمال المعاملة وسنقوم بالاتصال بك أو تحديث الحالة هنا',
        citizenAction: 'المعاملة قيد المتابعة والتدقيق الفني في الدائرة',
        badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-400 border-amber-300 dark:border-amber-500/30',
        bgLight: 'bg-amber-50/50 dark:bg-amber-950/20',
        borderClass: 'border-amber-200 dark:border-amber-800'
      };
    }

    // Kurdish
    if (statusKey === 'COMPLETED') {
      return {
        label: 'وەرگیراوەتەوە (Done)',
        shortLabel: 'وەرگیراوەتەوە',
        citizenStatusTitle: 'دۆسیەکەت تەواوبووە و ئامادەی وەرگرتنەوەیە',
        citizenStatusDesc: 'دەتوانیت سەردانی بەڕێوەبەرایەتی بکەیت بۆ وەرگرتنەوەی دۆسیەکەت',
        citizenAction: 'سەردانی بەشی هاوبەشان بکە لەگەڵ ناسنامەی فەرمی بۆ وەرگرتنەوە',
        badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/30',
        bgLight: 'bg-emerald-50/50 dark:bg-emerald-950/20',
        borderClass: 'border-emerald-200 dark:border-emerald-800'
      };
    }
    if (statusKey === 'DELIVERED') {
      return {
        label: 'تەسلیم کرا (Delivered)',
        shortLabel: 'تەسلیم کرا',
        citizenStatusTitle: 'دۆسیەکەت بە فەرمی تەسلیم کراوەتەوە',
        citizenStatusDesc: 'دۆسیەکە وەرگیراوەتەوە و لە سیستەم بە تەسلیمکراو تۆمار کراوە',
        citizenAction: 'ڕادەستکراوەتەوە - پێویست بە سەردانیکردن ناکات',
        badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-400 border-blue-300 dark:border-blue-500/30',
        bgLight: 'bg-blue-50/50 dark:bg-blue-950/20',
        borderClass: 'border-blue-200 dark:border-blue-800'
      };
    }
    if (statusKey === 'RETURNED') {
      return {
        label: 'گەڕاوەتەوە - لەلای ئێمەیە (Returned)',
        shortLabel: 'گەڕاوەتەوە (لای ئێمەیە)',
        citizenStatusTitle: 'دۆسیەکەت گەڕاوەتەوە بۆ ژووری ١٩ و لەلای ئێمە پارێزراوە',
        citizenStatusDesc: 'ئەم فایلە پێشتر تەسلیم کرابوو، بەڵام دووبارە هاتۆتەوە بۆ ژووری ١٩ و ئێستا لەلای ئێمەیە',
        citizenAction: 'دۆسیەکەت پارێزراوە لە ژووری ١٩ لەلای ئێمە',
        badgeClass: 'bg-purple-100 text-purple-900 dark:bg-purple-500/20 dark:text-purple-300 border-purple-300 dark:border-purple-500/40',
        bgLight: 'bg-purple-50/50 dark:bg-purple-950/20',
        borderClass: 'border-purple-200 dark:border-purple-800'
      };
    }
    return {
      label: 'پێنەدراوەتەوە - لەلای ئێمەیە (Not Done)',
      shortLabel: 'پێنەدراوەتەوە',
      citizenStatusTitle: 'دۆسیەکەت لە قۆناغی کارکردندایە و لەلای ئێمەیە',
      citizenStatusDesc: 'تکایە چاوەڕوان بە تاوەکو پەیوەندیت پێوە دەکرێت',
      citizenAction: 'دۆسیەکەت لە قۆناغی پشکنین و کارکردندایە',
      badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-400 border-amber-300 dark:border-amber-500/30',
      bgLight: 'bg-amber-50/50 dark:bg-amber-950/20',
      borderClass: 'border-amber-200 dark:border-amber-800'
    };
  };

  // Summary counts for multiple results
  const completedCount = searchResults.filter(r => r.status === 'COMPLETED' || r.status === 'DELIVERED').length;
  const inProgressCount = searchResults.filter(r => r.status === 'IN_PROGRESS' || r.status === 'NOT_CONTACTED').length;

  const getPlaceholder = () => {
    if (isAr) {
      switch (searchMode) {
        case 'NAME':
          return 'اكتب الاسم الأول أو الثلاثي (مثال: محمد، علي، كارزان)...';
        case 'FILE':
          return 'اكتب رقم الإضبارة / الفايل (مثال: 197 أو 246)...';
        case 'PHONE':
          return 'اكتب جزءاً من رقم الهاتف (مثال: 0750494 أو ٠٧٥٠٤٩٤)...';
        case 'ID':
          return 'اكتب رقم الحساب / القائمة (ID)...';
        case 'MISSING_PHONE':
          return 'ابحث باسمك في المعاملات غير المزودة برقم هاتف...';
        case 'MISSING_ID':
          return 'ابحث باسمك في المعاملات غير المزودة برقم حساب (ID)...';
        case 'MISSING_ANY':
          return 'ابحث بالاسم أو رقم الفايل في المعاملات ذات البيانات غير المكتملة...';
        default:
          return 'الاسم (مثل محمد)، رقم الهاتف (مثل 0750494)، رقم الحساب أو الفايل...';
      }
    }

    switch (searchMode) {
      case 'NAME':
        return 'تەنها ناو یان ناوی یەکەم بنووسە (بۆ نموونە: ڕێبین، محمد، کارزان)...';
      case 'FILE':
        return 'ژمارەی فایلی فەرمانگە بنووسە (بۆ نموونە: 197 یان 246)...';
      case 'PHONE':
        return 'کەمێک لە ژمارەی مۆبایل بنووسە (بۆ نموونە: 0750494 یان ٠٧٥٠٤٩٤)...';
      case 'ID':
        return 'ژمارەی ئەژماری کارەبا بنووسە (ID)...';
      case 'MISSING_PHONE':
        return 'گەڕان بە ناوی خۆت لەناو دۆسیە بێ مۆبایلەکاندا...';
      case 'MISSING_ID':
        return 'گەڕان بە ناوی خۆت لەناو دۆسیە بێ ئەژمارەکاندا (ID)...';
      case 'MISSING_ANY':
        return 'گەڕان بە ناو یان ژمارەی فایل لەناو دۆسیە ناتەواوەکاندا...';
      default:
        return 'ناو (وەک ڕێبین)، بەشێک لە مۆبایل (وەک ٠٧٥٠٤٩٤)، فایل، یان ID...';
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 sm:space-y-8 py-2 sm:py-6 px-2 sm:px-0" dir="rtl">
      
      {/* Official Roonaki Hero Section */}
      <div className="relative overflow-hidden rounded-2xl sm:rounded-[32px] roonaki-card p-4 sm:p-8 md:p-10 text-center transition-all">
        
        {/* Ambient Light Aura */}
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-64 sm:w-[500px] h-64 sm:h-[500px] bg-gradient-to-b from-amber-500/20 via-yellow-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 space-y-3.5 sm:space-y-5">
          
          {/* Logo Showcase */}
          <div className="flex justify-center">
            <RoonakiLogo className="h-12 sm:h-20 w-auto" showText={false} />
          </div>

          {/* Top Pill Tag */}
          <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full roonaki-badge-gold text-[10px] sm:text-xs font-bold shadow-sm max-w-full truncate">
            <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">
              {isAr ? 'مشروع روناهي الوطني لتوفير الكهرباء على مدار 24 ساعة' : 'پڕۆژەی نیشتمانیی ڕووناکی بۆ کارەبای ٢٤ کاتژمێری'}
            </span>
          </div>

          {/* Headline */}
          <div className="space-y-1 sm:space-y-2">
            <h2 className="text-xl sm:text-3xl md:text-4xl font-black text-slate-900 dark:text-white leading-tight tracking-tight">
              {isAr ? (
                <>البوابة الإلكترونية لمتابعة <span className="text-amber-600 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-amber-300 dark:via-yellow-400 dark:to-amber-500">معاملات المشتركين</span></>
              ) : (
                <>پۆرتاڵی زیرەکی بەدواداچوونی <span className="text-amber-600 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-amber-300 dark:via-yellow-400 dark:to-amber-500">مامەڵەکانی کارەبا</span></>
              )}
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-[11px] sm:text-sm max-w-2xl mx-auto leading-relaxed font-medium">
              {isAr ? (
                <>نظام البحث الذكي: اكتب <strong className="text-amber-700 dark:text-amber-300 font-bold">اسمك</strong> أو <strong className="text-amber-700 dark:text-amber-300 font-bold">رقم هاتفك أو رقم الحساب</strong> للاستعلام الفوري.</>
              ) : (
                <>سیستەمی گەڕانی زیرەک: تەنها <strong className="text-amber-700 dark:text-amber-300 font-bold">ناوی یەکەم</strong> یان <strong className="text-amber-700 dark:text-amber-300 font-bold">بەشێک لە مۆبایلەکەت</strong> بنووسە بۆ دۆزینەوەی دۆسیەکەت.</>
              )}
            </p>
          </div>

          {/* Animated Live Counters Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-3 max-w-3xl mx-auto pt-1 sm:pt-2 pb-0.5">
            <div className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-amber-500/20 shadow-sm backdrop-blur-md transition-all hover:scale-102">
              <div className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isAr ? '⚡ إجمالي الإضبارات' : '⚡ کۆی گشتی فایلەکان'}
              </div>
              <div className="text-base sm:text-2xl font-black font-mono text-slate-900 dark:text-amber-400 mt-0.5">
                <AnimatedCounter value={totalRecordsAll} duration={1400} />
              </div>
            </div>

            <div className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-emerald-500/20 shadow-sm backdrop-blur-md transition-all hover:scale-102">
              <div className="text-[10px] sm:text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {isAr ? '✅ جاهزة للاستلام' : '✅ وەرگیراوەتەوە (Done)'}
              </div>
              <div className="text-base sm:text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                <AnimatedCounter value={totalCompletedAll} duration={1400} />
              </div>
            </div>

            <div className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-amber-500/20 shadow-sm backdrop-blur-md transition-all hover:scale-102">
              <div className="text-[10px] sm:text-xs font-semibold text-amber-600 dark:text-amber-400">
                {isAr ? '⏳ قيد المتابعة' : '⏳ پێنەدراوەتەوە (لەلای ئێمەیە)'}
              </div>
              <div className="text-base sm:text-2xl font-black font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                <AnimatedCounter value={totalInProgressAll} duration={1400} />
              </div>
            </div>

            <div className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-purple-500/20 shadow-sm backdrop-blur-md transition-all hover:scale-102">
              <div className="text-[10px] sm:text-xs font-semibold text-purple-600 dark:text-purple-400">
                {isAr ? '📋 بحاجة لمعلومات' : '📋 دۆسیە ناتەواوەکان'}
              </div>
              <div className="text-base sm:text-2xl font-black font-mono text-purple-600 dark:text-purple-400 mt-0.5">
                <AnimatedCounter value={missingAnyCount} duration={1400} />
              </div>
            </div>
          </div>

          {/* Search Criteria Mode Buttons (Horizontally scrollable on mobile) */}
          <div className="flex items-center gap-1.5 sm:gap-2 pt-1 pb-1 overflow-x-auto no-scrollbar sm:flex-wrap sm:justify-center px-0.5 select-none">
            <button
              type="button"
              onClick={() => setSearchMode('ALL')}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                searchMode === 'ALL'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 font-black'
                  : 'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-amber-400'
              }`}
            >
              {isAr ? '🔍 كافة الحالات' : '🔍 گشت شێوازەکان'}
            </button>

            <button
              type="button"
              onClick={() => setSearchMode('NAME')}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'NAME'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 font-black'
                  : 'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-amber-400'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>{isAr ? 'اسم المواطن' : 'ناوی هاووڵاتی'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchMode('PHONE')}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'PHONE'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 font-black'
                  : 'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-amber-400'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{isAr ? 'رقم الهاتف' : 'مۆبایل'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchMode('FILE')}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'FILE'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 font-black'
                  : 'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-amber-400'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{isAr ? 'رقم الفايل' : 'ژمارەی فایل'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchMode('ID')}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'ID'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 font-black'
                  : 'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-amber-400'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              <span>{isAr ? 'رقم الحساب (ID)' : 'ژمارەی ئەژمار (ID)'}</span>
            </button>

            <button
              type="button"
              onClick={() => { setSearchMode('MISSING_PHONE'); setDisplayLimit(25); }}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'MISSING_PHONE'
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30 font-black ring-2 ring-rose-500/50'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-900/50 hover:border-rose-400'
              }`}
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>📵 {isAr ? 'بدون هاتف' : 'بێ مۆبایل'} ({missingPhoneCount})</span>
            </button>

            <button
              type="button"
              onClick={() => { setSearchMode('MISSING_ID'); setDisplayLimit(25); }}
              className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                searchMode === 'MISSING_ID'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30 font-black ring-2 ring-purple-500/50'
                  : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-900/50 hover:border-purple-400'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              <span>🆔 {isAr ? 'بدون حساب' : 'بێ ئەژمار'} ({missingIdCount})</span>
            </button>
          </div>

          {/* Search Form with Inline Layout & Mobile Touch Optimization */}
          <form onSubmit={handleSearchSubmit} className="max-w-2xl mx-auto pt-1">
            <div className="relative flex items-center bg-white/95 dark:bg-[#090e1a]/95 p-1 sm:p-2 rounded-2xl border-2 border-amber-500/40 hover:border-amber-500/70 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/30 focus-within:shadow-[0_0_22px_rgba(245,158,11,0.25)] transition-all duration-200 shadow-xl backdrop-blur-md">
              <div className="relative flex-1 flex items-center min-w-0">
                {query.trim().length > 0 ? (
                  <div className="absolute right-3 sm:right-4 flex items-center justify-center pointer-events-none">
                    <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500 fill-amber-400 drop-shadow-[0_0_4px_rgba(245,158,11,0.5)]" />
                  </div>
                ) : (
                  <Search className="absolute right-3 sm:right-4 w-4 h-4 sm:w-5 sm:h-5 text-amber-500 pointer-events-none" />
                )}

                <input
                  ref={inputRef}
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={getPlaceholder()}
                  style={{ fontSize: '16px', touchAction: 'manipulation' }}
                  className="w-full pr-9 sm:pr-12 pl-8 sm:pl-10 py-2.5 sm:py-3.5 bg-transparent text-slate-900 dark:text-white placeholder-slate-400 text-base font-semibold focus:outline-none"
                  dir="rtl"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck="false"
                />

                {query && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    style={{ touchAction: 'manipulation' }}
                    className="absolute left-2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg transition-colors cursor-pointer select-none"
                    aria-label="Clear query"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                onClick={handleSearchSubmit}
                onPointerDown={(e) => {
                  // Prevents input blur from cancelling the touch/click event on mobile browsers!
                  e.preventDefault();
                }}
                style={{ touchAction: 'manipulation' }}
                className="min-h-[44px] sm:min-h-[48px] px-4 sm:px-8 py-2 sm:py-3.5 rounded-xl roonaki-btn-primary text-slate-950 font-black text-xs sm:text-base flex items-center justify-center gap-1.5 sm:gap-2 active:scale-95 shrink-0 shadow-md shadow-amber-500/25 cursor-pointer select-none touch-manipulation"
              >
                <Zap className="w-4 h-4 sm:w-5 sm:h-5 fill-slate-950" />
                <span>{t.searchBtn}</span>
              </button>
            </div>


            {/* Non-intrusive Active Search Badge */}
            {query.trim().length > 0 && (
              <div className="flex items-center justify-center gap-1.5 pt-1.5 text-amber-600 dark:text-amber-400 text-xs font-black animate-fadeIn">
                <Sparkles className="w-3.5 h-3.5 text-amber-500 animate-spin" />
                <span>{isAr ? 'البحث الذكي الفوري نشط ⚡' : 'گەڕانی زیرەکی بروسکەیی چالاکە ⚡'}</span>
              </div>
            )}
          </form>

          {/* Quick Examples & Guidance */}
          <div className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-slate-100/90 dark:bg-[#0c1322] border border-slate-200 dark:border-amber-500/30 max-w-2xl mx-auto text-[11px] sm:text-xs text-slate-800 dark:text-slate-200 flex items-center gap-2.5 text-right shadow-sm">
            <div className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
              <HelpCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <p className="leading-snug flex-1">
              <span className="font-black text-amber-700 dark:text-amber-400">
                {isAr ? '💡 ميزة البحث: ' : '💡 شێوازی گەڕان: '}
              </span>
              {isAr ? (
                <>اكتب جزءاً من الاسم أو الهاتف مثل <span className="font-bold font-mono text-slate-950 dark:text-white bg-amber-500/20 px-1 py-0.5 rounded">0750494</span>.</>
              ) : (
                <>تەنها بەشێکی ناو وەک <span className="font-bold text-slate-950 dark:text-white bg-amber-500/20 px-1 py-0.5 rounded">ڕێبین</span> یان مۆبایل وەک <span className="font-bold font-mono text-slate-950 dark:text-white bg-amber-500/20 px-1 py-0.5 rounded">0750494</span> بنووسە.</>
              )}
            </p>
          </div>

          {/* Missing Phone & Missing ID Special Quick Action Box */}
          <div className="max-w-2xl mx-auto rounded-xl sm:rounded-2xl bg-amber-500/10 dark:bg-[#080d1a]/95 border border-amber-500/40 p-2.5 sm:p-3.5 text-right space-y-2 sm:space-y-2.5 shadow-sm">
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-[11px] sm:text-xs font-black text-slate-900 dark:text-white">
                  {isAr ? 'قسم المعاملات غير المزودة برقم هاتف أو حساب (ID):' : 'بەشی دۆسیە بێ ژمارە مۆبایل و بێ ئەژمارەکان (ID):'}
                </span>
              </div>
              {(searchMode === 'MISSING_PHONE' || searchMode === 'MISSING_ID' || searchMode === 'MISSING_ANY') && (
                <button
                  type="button"
                  onClick={() => { setSearchMode('ALL'); setQuery(''); }}
                  className="px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                  <span>{isAr ? 'إلغاء الفلتر' : 'لابردنی فلتەر'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => { setSearchMode('MISSING_PHONE'); setDisplayLimit(25); }}
                className={`p-2 sm:p-2.5 rounded-lg sm:rounded-xl border transition-all text-right flex flex-col sm:flex-row items-center justify-between gap-1 cursor-pointer ${
                  searchMode === 'MISSING_PHONE'
                    ? 'bg-rose-500 text-white border-rose-500 shadow-md font-bold'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-rose-300 dark:border-rose-900/50 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                }`}
              >
                <div className="flex items-center gap-1 text-[11px] sm:text-xs font-bold truncate">
                  <PhoneOff className="w-3 h-3 shrink-0 text-rose-500" />
                  <span className="truncate">{isAr ? 'بدون هاتف' : 'بێ مۆبایل'}</span>
                </div>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-black ${
                  searchMode === 'MISSING_PHONE' ? 'bg-white/20 text-white' : 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                }`}>
                  {missingPhoneCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => { setSearchMode('MISSING_ID'); setDisplayLimit(25); }}
                className={`p-2 sm:p-2.5 rounded-lg sm:rounded-xl border transition-all text-right flex flex-col sm:flex-row items-center justify-between gap-1 cursor-pointer ${
                  searchMode === 'MISSING_ID'
                    ? 'bg-purple-600 text-white border-purple-600 shadow-md font-bold'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-purple-300 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/30'
                }`}
              >
                <div className="flex items-center gap-1 text-[11px] sm:text-xs font-bold truncate">
                  <Hash className="w-3 h-3 shrink-0 text-purple-500" />
                  <span className="truncate">{isAr ? 'بدون حساب' : 'بێ ئەژمار'}</span>
                </div>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-black ${
                  searchMode === 'MISSING_ID' ? 'bg-white/20 text-white' : 'bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300'
                }`}>
                  {missingIdCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => { setSearchMode('MISSING_ANY'); setDisplayLimit(25); }}
                className={`p-2 sm:p-2.5 rounded-lg sm:rounded-xl border transition-all text-right flex flex-col sm:flex-row items-center justify-between gap-1 cursor-pointer ${
                  searchMode === 'MISSING_ANY'
                    ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-md font-bold'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-amber-300 dark:border-amber-900/50 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                }`}
              >
                <div className="flex items-center gap-1 text-[11px] sm:text-xs font-bold truncate">
                  <AlertCircle className="w-3 h-3 shrink-0 text-amber-500" />
                  <span className="truncate">{isAr ? 'غير مكتملة' : 'هەردووکیان'}</span>
                </div>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-black ${
                  searchMode === 'MISSING_ANY' ? 'bg-slate-950/20 text-slate-950' : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                }`}>
                  {missingAnyCount}
                </span>
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* Results Header Banner (when 1 or more files are found) */}
      {hasSearched && searchResults.length > 0 && (
        <div ref={resultsRef} id="search-results-section" className="p-4 sm:p-5 rounded-2xl border-2 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3 animate-fadeIn bg-white dark:bg-slate-900 border-amber-500/40 text-slate-900 dark:text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                <span>{isAr ? 'نتائج الاستعلام:' : 'ئەنجامی گەڕان:'}</span>
                <span className="font-mono text-amber-600 dark:text-amber-400 font-black">
                  <AnimatedCounter value={searchResults.length} duration={700} /> {isAr ? 'معاملة مطابقة' : 'فایل دۆزرایەوە'}
                </span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {isAr ? `نتائج البحث عن (${query})` : `لەسەر گەڕان بە دوای (${query}) ئەم دۆسیانە دۆزرانەوە`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {completedCount > 0 && (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span><AnimatedCounter value={completedCount} duration={700} /> {isAr ? 'منجزة (Done)' : 'وەرگیراوەتەوە (Done)'}</span>
              </span>
            )}
            {inProgressCount > 0 && (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span><AnimatedCounter value={inProgressCount} duration={700} /> {isAr ? 'قيد الإنجاز (Not Done)' : 'پێنەدراوەتەوە (Not Done)'}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Render Each Matching File Result with Staggered Cascade Animation & 3D Lift */}
      {hasSearched && searchResults.length > 0 && (
        <div className="space-y-8 animate-fadeIn">
          {searchResults.slice(0, displayLimit).map((result, index) => {
            const status = getStatusDetails(result.status);
            const isCopied = copiedId === result.id;
            const isCopiedPhone = copiedId === `phone-${result.id}`;
            const isCopiedAcc = copiedId === `acc-${result.id}`;
            const staggerDelay = `${Math.min(index, 20) * 45}ms`;

            return (
              <div
                key={result.id || index}
                style={{ animationDelay: staggerDelay }}
                className="animate-cascade"
              >
                <HolographicTiltCard 
                  className="rounded-2xl sm:rounded-[32px] roonaki-card overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 cursor-default"
                >
                
                {/* Status Header Banner */}
                <div className={`p-5 sm:p-8 border-b ${status.bgLight} ${status.borderClass}`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3 sm:gap-4">
                      <div className={`p-3 rounded-2xl ${status.badgeClass} border shadow-md shrink-0`}>
                        {result.status === 'COMPLETED' && <CheckCircle2 className="w-7 h-7 sm:w-9 sm:h-9 text-emerald-600 dark:text-emerald-400" />}
                        {result.status === 'IN_PROGRESS' && <Clock className="w-7 h-7 sm:w-9 sm:h-9 text-amber-600 dark:text-amber-400" />}
                        {result.status === 'NOT_CONTACTED' && <PhoneMissed className="w-7 h-7 sm:w-9 sm:h-9 text-orange-600 dark:text-orange-400" />}
                        {result.status === 'DELIVERED' && <PackageCheck className="w-7 h-7 sm:w-9 sm:h-9 text-blue-600 dark:text-blue-400" />}
                        {result.status === 'RETURNED' && <RotateCcw className="w-7 h-7 sm:w-9 sm:h-9 text-purple-600 dark:text-purple-400" />}
                        {result.status === 'NEEDS_DOCS' && <AlertCircle className="w-7 h-7 sm:w-9 sm:h-9 text-rose-600 dark:text-rose-400" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <span className={`inline-block px-3 py-1 rounded-full text-xs font-black ${status.badgeClass} border shadow-sm`}>
                            {isAr ? `الحالة: ${status.shortLabel}` : `دۆخی ئێستا: ${status.shortLabel}`}
                          </span>
                          
                          {/* Special File VIP Badge */}
                          {result.isSpecial && (
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-gradient-to-r from-amber-500/25 to-yellow-500/25 text-amber-900 dark:text-amber-200 border-2 border-amber-500/50 shadow-sm animate-pulse">
                              <span>{getSpecialCategoryLabel(result.specialCategory, isAr)}</span>
                            </span>
                          )}

                          {/* File Type Badge (Yellow Folder vs Papers) */}
                          <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black border shadow-sm ${
                            (result.isFolder === true || result.fileType === 'YELLOW_FOLDER')
                              ? 'bg-amber-200/80 dark:bg-amber-500/25 text-amber-950 dark:text-amber-200 border-amber-400 dark:border-amber-500/50'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                          }`}>
                            <span>{(result.isFolder === true || result.fileType === 'YELLOW_FOLDER') ? (isAr ? '📁 فايل أصفر' : '📁 فایلی زەرد') : (isAr ? '📄 أوراق ومستندات' : '📄 ئەوراق')}</span>
                          </span>

                          {/* KYC Badge in Citizen Search */}
                          <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black border shadow-sm ${
                            (result.isKycDone || result.kycStatus === 'DONE' || result.status === 'COMPLETED' || result.status === 'DELIVERED')
                              ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                              : 'bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
                          }`}>
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              {isAr ? (
                                (result.isKycDone || result.kycStatus === 'DONE' || result.status === 'COMPLETED' || result.status === 'DELIVERED')
                                  ? 'الهوية مؤكدة رسمياً (KYC ✅)'
                                  : 'مطلوب إبراز الهوية عند الاستلام (KYC ℹ️)'
                              ) : (
                                (result.isKycDone || result.kycStatus === 'DONE' || result.status === 'COMPLETED' || result.status === 'DELIVERED')
                                  ? 'ناسنامە پشتڕاستکراوەتەوە (KYC ✅)'
                                  : 'پێویست بە KYC لە کاتی وەرگرتنەوە ℹ️'
                              )}
                            </span>
                          </span>

                          {searchResults.length > 1 && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {isAr ? `معاملة #${index + 1}` : `فایلی #${index + 1}`}
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white">
                          {status.label}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 mt-2 leading-relaxed max-w-2xl font-medium">
                          {status.citizenStatusDesc}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => onOpenPrintModal(result)}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-amber-800 dark:text-amber-300 font-bold text-xs sm:text-sm border border-amber-400 dark:border-amber-500/40 transition-all shadow-md active:scale-95 shrink-0"
                    >
                      <Printer className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>{isAr ? 'طباعة بطاقة المراجعة' : 'پرێنتکردنی کارتی سەردان'}</span>
                    </button>
                  </div>
                </div>

                {/* KEY HIGHLIGHT BOX: THE FILE NUMBER TO SHOW TO THE EMPLOYEE */}
                <div className="p-4 sm:p-8 bg-amber-50/70 dark:bg-gradient-to-r dark:from-amber-500/15 dark:via-yellow-500/5 dark:to-amber-500/15 border-b border-amber-300/40 dark:border-amber-500/20">
                  <div className="rounded-2xl roonaki-glow-box p-4 sm:p-6 shadow-inner flex flex-col md:flex-row items-center justify-between gap-5 sm:gap-6">
                    <div className="space-y-2 text-center md:text-right w-full md:w-auto">
                      <div className="flex items-center justify-center md:justify-start gap-2 text-amber-800 dark:text-amber-400 font-black text-xs sm:text-sm">
                        <Archive className="w-4 h-4" />
                        <span>{isAr ? 'رقم الإضبارة في الدائرة (أعطِ هذا الرقم للموظف):' : 'ژمارەی فایلی تۆ لە دائیرەی کارەبا (ئەم ژمارەیە بە فەرمانبەری بڵێ):'}</span>
                      </div>
                      <div className="flex items-center justify-center md:justify-start gap-3">
                        <span className="text-3xl sm:text-5xl font-black font-mono text-amber-700 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-amber-300 dark:to-yellow-400 tracking-wider">
                          {result.fileNumber}
                        </span>
                        <button
                          onClick={(e) => handleCopyFileNumber(result.id, result.fileNumber, e)}
                          className="p-2 sm:p-2.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900/90 dark:hover:bg-slate-800 text-amber-700 dark:text-amber-400 border border-amber-400 dark:border-amber-500/30 transition-all shadow-sm hover:scale-105 active:scale-95 cursor-pointer"
                          title={isAr ? 'نسخ رقم الإضبارة' : 'کۆپیکردنی ژمارەی فایل'}
                        >
                          {copiedId === result.id ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        </button>

                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 flex items-center justify-center md:justify-start gap-1.5 pt-1">
                        <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>
                          {isAr ? 'موقع الحفظ في الأرشيف: ' : 'شوێنی پاراستن لە ئەرشیف: '}
                          <strong className="text-amber-800 dark:text-amber-300 font-bold">{result.archiveLocation || (isAr ? `صندوق ${result.fileNumber}` : `سندوقی ${result.fileNumber}`)}</strong>
                        </span>
                      </p>
                    </div>

                    <div className="w-full md:w-auto p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-950/90 border border-amber-300 dark:border-amber-500/30 text-center space-y-1.5 shadow-md">
                      <div className="text-xs text-slate-500 dark:text-slate-400">{isAr ? 'إرشادات الاستلام:' : 'ڕێنمایی وەرگرتنەوە:'}</div>
                      <div className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400">{status.citizenAction}</div>
                      {result.deliveredDate && (
                        <div className="text-xs text-blue-700 dark:text-cyan-300 pt-1 font-mono font-bold">
                          {isAr ? 'تاريخ التسليم: ' : 'بەرواری تەسلیم: '}
                          {formatKurdistanDateTime(result.deliveredDate)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* ── VISUAL FILE LIFECYCLE TIMELINE ── */}
                <div className="p-4 sm:p-6 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-black text-slate-800 dark:text-slate-200 mb-3 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-500" />
                      {isAr ? 'مسار وتواريخ مراحل الإضبارة' : 'قۆناغ و بەروارەکانی مێژووی فایل'}
                    </span>
                    {result.status === 'DELIVERED' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-500/30">
                        {isAr ? 'مكتمل ومسلّم ✅' : 'تەواوبوو و تەسلیمکراوە ✅'}
                      </span>
                    ) : result.status === 'COMPLETED' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30">
                        {isAr ? 'منجز بانتظار الاستلام' : 'تەواوبووە - ئامادەیە بۆ وەرگرتنەوە'}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30">
                        {isAr ? 'قيد المتابعة والإجراء' : 'لە قۆناغی کارکردندایە'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {/* 1. Intake */}
                    <div className={`p-2.5 rounded-xl border transition-all ${
                      (result.submissionDate || result.createdAt) 
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/30' 
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 opacity-60'
                    }`}>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-emerald-800 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? '١. تاريخ الإدخال' : '١. داخیلکردن'}</span>
                      </div>
                      <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 mt-1">
                        {result.submissionDate || (result.createdAt ? new Date(result.createdAt).toISOString().slice(0, 10) : 'تۆمارکراو')}
                      </div>
                    </div>

                    {/* 2. Temporary Checkout */}
                    <div className={`p-2.5 rounded-xl border transition-all ${
                      result.temporaryCheckoutDate 
                        ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/30' 
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 opacity-60'
                    }`}>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-800 dark:text-amber-400">
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? '٢. خروج مؤقت' : '٢. بردنەدەرەوە'}</span>
                      </div>
                      <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 mt-1">
                        {result.temporaryCheckoutDate || (isAr ? 'لم يخرج' : 'نەبراوەتە دەرەوە')}
                      </div>
                    </div>

                    {/* 3. Return to Room 19 */}
                    <div className={`p-2.5 rounded-xl border transition-all ${
                      result.returnDate 
                        ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-300 dark:border-sky-500/30' 
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 opacity-60'
                    }`}>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-sky-800 dark:text-sky-400">
                        <LogIn className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? '٣. إعادة للغرفة 19' : '٣. هێنانەوە بۆ ١٩'}</span>
                      </div>
                      <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 mt-1">
                        {result.returnDate || (result.temporaryCheckoutDate ? (isAr ? 'بانتظار الإعادة' : 'چاوەڕوانی هێنانەوە') : (isAr ? 'بالدائرة' : 'لە فەرمانگەیە'))}
                      </div>
                    </div>

                    {/* 4. Complete / Final Delivery */}
                    <div className={`p-2.5 rounded-xl border transition-all ${
                      (result.status === 'COMPLETED' || result.status === 'DELIVERED')
                        ? 'bg-blue-50 dark:bg-blue-500/10 border-blue-300 dark:border-blue-500/30' 
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 opacity-60'
                    }`}>
                      <div className="flex items-center gap-1.5 text-[11px] font-black text-blue-800 dark:text-blue-400">
                        <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{result.status === 'DELIVERED' ? (isAr ? '٤. التسليم النهائي' : '٤. تەسلیمکردنەوە') : (isAr ? '٤. إنجاز المعاملة' : '٤. تەواوبوون')}</span>
                      </div>
                      <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 mt-1">
                        {result.status === 'DELIVERED' 
                          ? (result.deliveredDate ? result.deliveredDate.slice(0, 10) : (isAr ? 'تم التسليم' : 'تەسلیمکراوە'))
                          : (result.status === 'COMPLETED'
                              ? (result.completionDate || (isAr ? 'منجز' : 'تەواوبووە'))
                              : (isAr ? 'قيد العمل' : 'هێشتا نەگەیشتووە'))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Detailed Information Grid */}
                <div className="p-4 sm:p-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 text-xs sm:text-sm">
                  
                  {/* Citizen Name */}
                  <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t.citizenName}</span>
                    </div>
                    <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      {(result.citizenName && result.citizenName !== 'هاوبەشی کارەبا' && result.citizenName.trim() !== '') ? result.citizenName : (isAr ? 'مشترك كهرباء' : 'هاوبەشی کارەبا')}
                    </div>
                  </div>

                  {/* ID / Account */}
                  <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t.accountNumber} (ID)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-sm sm:text-base font-mono font-bold text-amber-700 dark:text-amber-300">
                        {isIdMissing(result) ? (
                          <span className="text-xs px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30 font-bold inline-block">
                            🆔 {isAr ? 'بدون رقم حساب (ID)' : 'ئەژمار (ID) نیە'}
                          </span>
                        ) : (
                          result.accountNumber
                        )}
                      </div>
                      {!isIdMissing(result) && (
                        <button
                          type="button"
                          onClick={(e) => handleCopyFileNumber(`acc-${result.id}`, result.accountNumber, e)}
                          className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-500 transition-colors"
                          title={isAr ? 'نسخ رقم الحساب' : 'کۆپیکردنی ئەژمار'}
                        >
                          {copiedId === `acc-${result.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Phone */}
                  <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t.phoneNumber}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-sm sm:text-base font-mono text-slate-800 dark:text-slate-200 font-semibold">
                        {isPhoneMissing(result) ? (
                          <span className="text-xs px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/30 font-bold inline-block">
                            📵 {isAr ? 'بدون رقم هاتف' : 'ژمارەی مۆبایل نیە'}
                          </span>
                        ) : (
                          result.phoneNumber
                        )}
                      </div>
                      {!isPhoneMissing(result) && (
                        <button
                          type="button"
                          onClick={(e) => handleCopyFileNumber(`phone-${result.id}`, result.phoneNumber, e)}
                          className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-500 transition-colors"
                          title={isAr ? 'نسخ رقم الهاتف' : 'کۆپیکردنی مۆبایل'}
                        >
                          {copiedId === `phone-${result.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}

                    </div>
                  </div>

                  {/* Department */}
                  <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{isAr ? 'المديرية / الشعبة' : 'بەڕێوەبەرایەتی / فەرمانگە'}</span>
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">{result.department || (isAr ? 'مبيعات الطاقة ٢' : 'فرۆشیاری وزە ٢')}</div>
                  </div>

                  {/* File Type (Yellow Folder vs Papers) */}
                  <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{isAr ? 'نوع الإضبارة والأرشيف' : 'جۆری دۆسیە (شێوازی پاراستن)'}</span>
                    </div>
                    <div>
                      {(result.isFolder === true || result.fileType === 'YELLOW_FOLDER') ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 text-xs font-black">
                          📁 {isAr ? 'فايل أصفر رسمي' : 'فایلی زەرد (دۆسیەی زەرد)'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold">
                          📄 {isAr ? 'أوراق ومستندات' : 'ئەوراق (کاغەز/پەڕەی سپی)'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Receiver Name if delivered */}
                  {result.receiverName && (
                    <div className="space-y-1 p-3 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-transparent">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>{isAr ? 'اسم المستلم' : 'ناوی وەرگرەوە'}</span>
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-blue-700 dark:text-blue-400">{result.receiverName}</div>
                    </div>
                  )}

                  {(result.specialNote || result.notes) && (
                    <div className="sm:col-span-2 lg:col-span-3 p-3.5 sm:p-4 rounded-xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-300 font-medium space-y-1">
                      <div className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>{isAr ? 'ملاحظات وتوجيهات الدائرة:' : 'تێبینی و ڕێنمایی فەرمانگە:'}</span>
                      </div>
                      <p className="leading-relaxed">
                        {result.specialNote || result.notes}
                      </p>
                    </div>
                  )}
                </div>

              </HolographicTiltCard>
            </div>
          );
          })}

          {searchResults.length > displayLimit && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setDisplayLimit(prev => prev + 50)}
                className="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-sm shadow-xl shadow-amber-500/25 transition-all duration-200 active:scale-95"
              >
                {isAr ? `عرض (${searchResults.length - displayLimit}) معاملة إضافية...` : `پیشاندانی (${searchResults.length - displayLimit}) فایلی تری دۆزراوە...`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Isolated External Tracking Results Section (Before Reaching Room 19) */}
      {hasSearched && externalSearchResults.length > 0 && (
        <div
          ref={searchResults.length === 0 ? resultsRef : null}
          id={searchResults.length === 0 ? 'search-results-section' : 'external-results-section'}
          className="space-y-4 sm:space-y-5 animate-fadeIn"
        >
          {/* Distinct Cyan Section Header Banner */}
          <div className="p-4 sm:p-5 rounded-2xl border-2 border-cyan-500/40 bg-gradient-to-l from-cyan-50/90 via-white to-sky-50/90 dark:from-cyan-950/50 dark:via-slate-900 dark:to-sky-950/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>{isAr ? '📋 مرحلة المعالجة والمتابعة (قبل الوصول إلى الغرفة ١٩)' : '📋 قۆناغی کارکردن و بەدواداچوون (پێش گەیشتن بە ژووری ١٩)'}</span>
                  <span className="font-mono text-cyan-700 dark:text-cyan-300 font-black">
                    ({externalSearchResults.length})
                  </span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {isAr
                    ? 'بيانات متابعة الإنجاز اليومية لمعرفة ما إذا كانت معاملتك مكتملة أم قيد الانتظار'
                    : 'زانیاریی ڕۆژانەی تەواوبوون و پێندینگ (ئەگەر تەواوبووبێت بەم زووانە دێتە ژووری ١٩ و ژمارەی فایلی بۆ دادەنرێت)'}
                </p>
              </div>
            </div>

            <span className="px-3 py-1 rounded-full text-[11px] font-black bg-cyan-100 dark:bg-cyan-500/20 text-cyan-900 dark:text-cyan-200 border border-cyan-300 dark:border-cyan-500/40 self-start sm:self-center shrink-0">
              {isAr ? 'متابعة منفصلة' : 'بەدواداچوونی سەربەخۆ'}
            </span>
          </div>

          {/* Render Each External Tracking Card */}
          <div className="space-y-4">
            {externalSearchResults.slice(0, extDisplayLimit).map((ext, idx) => {
              const isDone = ext.status === 'DONE';
              const caseInfo = translateExternalCase(ext.caseReason, language);

              return (
                <div
                  key={ext.id || idx}
                  className={`rounded-2xl sm:rounded-[28px] overflow-hidden shadow-xl border-2 transition-all bg-white dark:bg-slate-900 ${
                    isDone
                      ? 'border-emerald-400/70 dark:border-emerald-500/50'
                      : 'border-amber-400/70 dark:border-amber-500/50'
                  }`}
                >
                  {/* External Status Top Banner */}
                  <div className={`p-4 sm:p-6 border-b ${
                    isDone
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                  }`}>
                    <div className="flex items-start gap-3 sm:gap-4">
                      <div className={`p-3 rounded-2xl border shadow-sm shrink-0 ${
                        isDone
                          ? 'bg-emerald-100 dark:bg-emerald-500/20 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/40 text-amber-700 dark:text-amber-300'
                      }`}>
                        {isDone ? <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8" /> : <Clock className="w-7 h-7 sm:w-8 sm:h-8" />}
                      </div>

                      <div className="space-y-1.5 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-3 py-1 rounded-full text-xs font-black border ${
                            isDone
                              ? 'bg-emerald-100 dark:bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 border-emerald-400 dark:border-emerald-500/40'
                              : 'bg-amber-100 dark:bg-amber-500/25 text-amber-950 dark:text-amber-200 border-amber-400 dark:border-amber-500/40'
                          }`}>
                            {isDone
                              ? (isAr ? '✅ مكتملة (Done)' : '✅ تەواو بووە (Done)')
                              : (isAr ? '⏳ لم تكتمل بعد (Pending)' : '⏳ تەواو نەبووە (Pending)')}
                          </span>
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-cyan-100 dark:bg-cyan-500/20 text-cyan-900 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-500/30">
                            {isAr ? 'بانتظار الأرشفة في الغرفة ١٩' : 'پێش ژمارەدانان لە ژووری ١٩'}
                          </span>
                        </div>

                        <h4 className="text-base sm:text-xl font-black text-slate-900 dark:text-white">
                          {isDone
                            ? (isAr
                                ? 'معاملتك مكتملة وستصل قريباً إلى الغرفة ١٩ لتخصيص رقم فايل'
                                : 'مامەڵەکەت تەواو بووە — بەم زووانە دێتە ژووری ١٩ بۆ تۆمارکردن و پێدانی ژمارەی فایل')
                            : (isAr
                                ? 'معاملتك لم تكتمل بعد (Pending) وهي قيد المتابعة الفنية'
                                : 'مامەڵەکەت هێشتا تەواو نەبووە (Pending) و لە قۆناغی کارکردندایە')}
                        </h4>

                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {isDone
                            ? (isAr
                                ? 'تم إنجاز المرحلة الفنية في الشعبة المختصة. سيتم تسجيل الإضبارة وتخصيص رقم لها في الغرفة ١٩ قريباً.'
                                : 'قۆناغی کارکردن لە بەشی پەیوەندیدار تەواو بووە؛ چاوەڕوان بە تا دەگاتە ژووری ١٩ و ژمارەی فایلی بۆ دادەنرێت.')
                            : (isAr
                                ? 'يرجى الانتظار لحين اكتمال الإجراءات في القسم المختص وتحويل المعاملة إلى الغرفة ١٩.'
                                : 'تکایە چاوەڕوان بە تا مامەڵەکەت تەواو دەبێت و دەگاتە ژووری ١٩.')}
                        </p>

                        {/* Translated Case Reason Pill */}
                        {caseInfo && (
                          <div className="pt-1">
                            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-black border ${
                              isDone
                                ? 'bg-white/90 dark:bg-slate-900/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                                : 'bg-white/90 dark:bg-slate-900/80 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
                            }`}>
                              <Info className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {isAr ? 'سبب / حالة المعاملة: ' : 'هۆکار / قۆناغ: '}
                                {caseInfo.label}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* External Record Details Grid */}
                  <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 text-xs sm:text-sm">
                    {/* Account Number */}
                    <div className="space-y-1 p-2.5 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-slate-950/40 sm:dark:bg-transparent">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        <span>{t.accountNumber} (ID)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-slate-900 dark:text-amber-300 text-sm">
                          {ext.accountNumber || (isAr ? 'غير مسجل' : 'تۆمار نەکراوە')}
                        </span>
                        {ext.accountNumber && (
                          <button
                            type="button"
                            onClick={(e) => handleCopyFileNumber(`ext-acc-${ext.id}`, ext.accountNumber, e)}
                            className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-cyan-500 transition-colors cursor-pointer"
                            title={isAr ? 'نسخ رقم الحساب' : 'کۆپیکردنی ئەژمار'}
                          >
                            {copiedId === `ext-acc-${ext.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Phone Number */}
                    <div className="space-y-1 p-2.5 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-slate-950/40 sm:dark:bg-transparent">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        <span>{t.phoneNumber}</span>
                      </div>
                      <div className="font-mono font-bold text-slate-800 dark:text-slate-200 text-sm">
                        {ext.phoneNumber || (isAr ? 'غير مسجل' : 'تۆمار نەکراوە')}
                      </div>
                    </div>

                    {/* Citizen Name */}
                    <div className="space-y-1 p-2.5 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-slate-950/40 sm:dark:bg-transparent">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        <span>{t.citizenName}</span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white text-sm">
                        {ext.citizenName || (isAr ? 'مشترك كهرباء' : 'هاوبەشی کارەبا')}
                      </div>
                    </div>

                    {/* Date */}
                    <div className="space-y-1 p-2.5 sm:p-0 rounded-xl bg-slate-50 sm:bg-transparent dark:bg-slate-950/40 sm:dark:bg-transparent">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        <span>{isAr ? 'تاريخ التحديث' : 'بەروار'}</span>
                      </div>
                      <div className="font-mono font-bold text-slate-700 dark:text-slate-300 text-sm">
                        {ext.date || (isAr ? 'محدّث' : 'نوێکراوە')}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {externalSearchResults.length > extDisplayLimit && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => setExtDisplayLimit(prev => prev + 30)}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500 text-white font-black text-xs sm:text-sm shadow-lg transition-all active:scale-95 cursor-pointer"
              >
                {isAr
                  ? `عرض (${externalSearchResults.length - extDisplayLimit}) نتيجة متابعة إضافية...`
                  : `پیشاندانی (${externalSearchResults.length - extDisplayLimit}) ئەنجامی تری بەدواداچوون...`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Not Found State */}
      {hasSearched && searchResults.length === 0 && externalSearchResults.length === 0 && (
        <div ref={resultsRef} id="search-results-section" className="rounded-2xl sm:rounded-[32px] roonaki-card border-amber-400 dark:border-amber-500/40 p-6 sm:p-10 text-center space-y-4 shadow-xl animate-fadeIn">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-amber-100 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
            {isAr ? 'لم يتم العثور على أي معاملة!' : 'هیچ دۆسیەیەک نەدۆزرایەوە!'}
          </h3>
          <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm max-w-md mx-auto leading-relaxed">
            {isAr ? (
              <>لا توجد إضبارة بهذه البيانات (<strong className="text-amber-600 dark:text-amber-400 font-mono">{query}</strong>) مسجلة في النظام حالياً.</>
            ) : (
              <>هیچ فایلێک بەم زانیارییە (<strong className="text-amber-600 dark:text-amber-400 font-mono">{query}</strong>) لە سیستەمدا تۆمار نەکراوە.</>
            )}
          </p>

          {/* Official Citizen Reassurance Notice */}
          <div className="p-4 sm:p-5 rounded-2xl bg-amber-500/15 border-2 border-amber-500/50 text-amber-950 dark:text-amber-200 text-xs sm:text-sm max-w-lg mx-auto text-right space-y-1.5 shadow-sm">
            <div className="font-black text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{isAr ? 'تنبيه وإرشاد للمواطن الكريم:' : 'تێبینی گرنگ بۆ هاووڵاتیی بەڕێز:'}</span>
            </div>
            <p className="leading-relaxed">
              {isAr ? (
                <>إذا لم يظهر اسمك أو رقمك في النظام، فهذا يعني أن معاملتك لا تزال <strong>قيد المتابعة والإجراءات الفنية بالدائرة</strong>، يرجى الانتظار لحين اكتمالها والاتصال بك أو مراجعة شعبة المشتركين.</>
              ) : (
                <>ئەگەر ناوت یان ژمارەکەت لە سیستەمەکەدا نەبوو، مانای ئەوەیە هێشتا مامەڵەکەت لە قۆناغی کارپێکردندایە و <strong>تەلەفۆنت بۆ نەکراوە، با چاوەڕێ بکات</strong> تا لەلایەن بەڕێوەبەرایەتی کارەباوە پەیوەندیت پێوە دەکرێت.</>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Roonaki Project Highlights Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-5 pt-2">
        <div className="p-5 sm:p-6 rounded-2xl sm:rounded-3xl roonaki-card space-y-2 sm:space-y-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-amber-100 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <Zap className="w-5 h-5 fill-amber-500" />
          </div>
          <h4 className="font-black text-slate-900 dark:text-white text-sm sm:text-base">
            {isAr ? 'كهرباء ٢٤ ساعة مستمرة' : 'کارەبای ٢٤ کاتژمێری'}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr ? 'مشروع روناهي الوطني يهدف لتوفير كهرباء مستمرة وموثوقة لكافة المشتركين والمواطنين.' : 'پڕۆژەی ڕووناکی دابینکردنی کارەبای بەردەوام و بێ پچڕانە بۆ سەرجەم هاوبەشانی هەرێمی کوردستان.'}
          </p>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl sm:rounded-3xl roonaki-card space-y-2 sm:space-y-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-cyan-100 dark:bg-cyan-500/10 border border-cyan-300 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h4 className="font-black text-slate-900 dark:text-white text-sm sm:text-base">
            {isAr ? 'أرشيف إلكتروني متطور' : 'ئەرشیفی ئەلیکترۆنی'}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr ? 'حفظ وأرشفة وتوثيق معاملات المشتركين بدقة وأمان ضمن أحدث الأنظمة السحابية.' : 'بەدواداچوونی دۆسیە و پاراستنی زانیاری بەشداربووان لە سیستەمی ئەلیکترۆنی پێشکەوتوودا.'}
          </p>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl sm:rounded-3xl roonaki-card space-y-2 sm:space-y-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-emerald-100 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <h4 className="font-black text-slate-900 dark:text-white text-sm sm:text-base">
            {isAr ? 'استلام سريع وسهل' : 'وەرگرتنەوەی خێرا'}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr ? 'عند اكتمال الإضبارة، أعطِ رقم الفايل للموظف المختص لاستلام معاملتك بكل سهولة.' : 'لە کاتی تەواوبووندا، ژمارەی فایلەکەت پیشانی فەرمانبەری ئەرشیف بدە و دۆسیەکەت وەربگرەوە.'}
          </p>
        </div>
      </div>

    </div>
  );
}
