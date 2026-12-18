import React, { useState, useMemo, useDeferredValue, useRef, useEffect } from 'react';
import {
  FileSpreadsheet,
  UploadCloud,
  Download,
  Search,
  CheckCircle2,
  Clock,
  Building2,
  ArrowUpRight,
  Trash2,
  AlertCircle,
  Sparkles,
  Phone,
  Hash,
  User,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Check,
  X,
  RefreshCw,
  ShieldCheck,
  Inbox
} from 'lucide-react';
import { toLatinDigits, getKurdistanDate } from '../utils/dateUtils';
import {
  translateExternalCase,
  extractAccountTokens,
  getExternalPhoneCore
} from '../utils/externalTrackingUtils';
import {
  parseExternalTrackingFile,
  exportExternalTrackingToExcel
} from '../utils/externalTrackingExcel';
import {
  buildExternalSearchIndex,
  parseSmartQuery,
  scoreExternalSearchIndex,
} from '../utils/smartSearchEngine';

function normalizeKurdishSimple(str) {
  if (!str) return '';
  return toLatinDigits(String(str))
    .toLowerCase()
    .replace(/[\u06BE]/g, 'ه')
    .replace(/[يىئێی]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ڕ]/g, 'ر')
    .replace(/[ڵ]/g, 'ل')
    .replace(/[ۆو]/g, 'و')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ة]/g, 'ه')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .trim();
}

export default function ExternalTrackingTab({
  externalRecords = [],
  externalMeta = null,
  room19Records = [],
  initialSearch = '',
  initialSearchNonce = 0,
  allowImport = false,
  allowCreate = false,
  allowEdit = false,
  allowDelete = false,
  onSaveExternalTracking,
  onToggleExternalStatus,
  onClearExternalTracking,
  onPromoteToRoom19
}) {
  const fileInputRef = useRef(null);
  const tableTopRef = useRef(null);

  // Upload & preview state
  const [uploadMode, setUploadMode] = useState('replace'); // 'replace' | 'merge'
  const [isParsing, setIsParsing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pendingUpload, setPendingUpload] = useState(null); // { fileName, records, stats }
  const [isDragging, setIsDragging] = useState(false);

  // Filter & pagination state
  const [searchTerm, setSearchTerm] = useState(() => initialSearch || '');
  const [searchScope, setSearchScope] = useState('ALL'); // 'ALL' | 'NAME' | 'PHONE' | 'ACCOUNT'
  const deferredSearch = useDeferredValue(searchTerm);

  useEffect(() => {
    if (initialSearchNonce && initialSearch) {
      setSearchTerm(initialSearch);
      setCurrentPage(1);
    }
  }, [initialSearch, initialSearchNonce]);
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'DONE' | 'PENDING'
  const [room19Filter, setRoom19Filter] = useState('ALL'); // 'ALL' | 'READY_FOR_ROOM19' | 'IN_ROOM19' | 'NOT_IN_ROOM19'
  const [caseFilter, setCaseFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL'); // 'ALL' | 'HAS_DATE' | 'NO_DATE' | specific DD/MM/YYYY
  const [sortOrder, setSortOrder] = useState('newest'); // 'newest' (dated/latest rows first) | 'oldest' (Excel top-to-bottom)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);

  // Build O(1) lookup Map of Room 19 records by account token (NEVER modifies room19Records!)
  const room19AccountMap = useMemo(() => {
    const map = new Map();
    (room19Records || []).forEach(r => {
      if (!r || r.isDeleted) return;
      const tokens = extractAccountTokens(r.accountNumber);
      tokens.forEach(tok => {
        if (!map.has(tok)) {
          map.set(tok, r);
        }
      });
    });
    return map;
  }, [room19Records]);

  // Pre-index external records + annotate Room 19 match status in O(N)
  const indexedExternal = useMemo(() => {
    return (externalRecords || []).map((rec, idx) => {
      const tokens = extractAccountTokens(rec.accountNumber);
      let room19Match = null;
      for (const tok of tokens) {
        if (room19AccountMap.has(tok)) {
          room19Match = room19AccountMap.get(tok);
          break;
        }
      }
      const caseInfo = translateExternalCase(rec.caseReason, 'ku');
      const searchIdx = buildExternalSearchIndex(
        rec,
        caseInfo?.label || '',
        room19Match?.fileNumber || ''
      );

      return {
        rec,
        idx,
        tokens,
        searchIdx,
        dateStr: String(rec.date || ''),
        caseInfo,
        room19Match
      };
    });
  }, [externalRecords, room19AccountMap]);

  // Isolated KPI stats (100% separate from Room 19 KPIs)
  const stats = useMemo(() => {
    let total = indexedExternal.length;
    let done = 0;
    let pending = 0;
    let inRoom19 = 0;
    let readyForRoom19 = 0;
    let withDate = 0;
    const caseCounts = new Map();
    const dateCounts = new Map();

    indexedExternal.forEach(item => {
      const isDone = item.rec.status === 'DONE';
      if (isDone) done++;
      else pending++;

      if (item.room19Match) {
        inRoom19++;
      } else if (isDone) {
        readyForRoom19++;
      }

      const cs = String(item.rec.caseReason || '').trim();
      if (cs) {
        caseCounts.set(cs, (caseCounts.get(cs) || 0) + 1);
      }

      const dt = String(item.rec.date || '').trim();
      if (dt) {
        withDate++;
        const prev = dateCounts.get(dt);
        const rIdx = Number(item.rec.rowIndex) || item.idx;
        if (!prev) {
          dateCounts.set(dt, { date: dt, count: 1, maxRow: rIdx });
        } else {
          prev.count++;
          if (rIdx > prev.maxRow) prev.maxRow = rIdx;
        }
      }
    });

    const uniqueCases = Array.from(caseCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({
        name,
        count,
        label: translateExternalCase(name, 'ku')?.label || name
      }));

    // Order unique dates newest-first by latest row appearance in the sheet
    const uniqueDates = Array.from(dateCounts.values())
      .sort((a, b) => b.maxRow - a.maxRow);

    return { total, done, pending, inRoom19, readyForRoom19, withDate, withoutDate: total - withDate, uniqueCases, uniqueDates };
  }, [indexedExternal]);

  const parsedExternalQuery = useMemo(
    () => parseSmartQuery(deferredSearch),
    [deferredSearch]
  );

  // Filtered & sorted list (ranked by smart relevance when searching, newest/oldest otherwise)
  const filteredItems = useMemo(() => {
    const pq = parsedExternalQuery;
    const scored = [];

    for (let i = 0; i < indexedExternal.length; i++) {
      const item = indexedExternal[i];
      if (statusFilter === 'DONE' && item.rec.status !== 'DONE') continue;
      if (statusFilter === 'PENDING' && item.rec.status !== 'PENDING') continue;

      if (room19Filter === 'IN_ROOM19' && !item.room19Match) continue;
      if (room19Filter === 'NOT_IN_ROOM19' && item.room19Match) continue;
      if (room19Filter === 'READY_FOR_ROOM19' && (item.rec.status !== 'DONE' || item.room19Match)) continue;

      if (caseFilter !== 'ALL' && String(item.rec.caseReason || '').trim() !== caseFilter) continue;

      if (dateFilter === 'HAS_DATE' && !item.dateStr) continue;
      if (dateFilter === 'NO_DATE' && item.dateStr) continue;
      if (dateFilter !== 'ALL' && dateFilter !== 'HAS_DATE' && dateFilter !== 'NO_DATE' && item.dateStr !== dateFilter) continue;

      if (!pq.isEmpty) {
        const { score } = scoreExternalSearchIndex(item.searchIdx, pq, searchScope);
        if (score <= 0) continue;
        scored.push({ item, score });
      } else {
        scored.push({ item, score: 0 });
      }
    }

    if (!pq.isEmpty) {
      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const rA = Number(a.item.rec.rowIndex) || a.item.idx;
        const rB = Number(b.item.rec.rowIndex) || b.item.idx;
        return rB - rA;
      });
    } else if (sortOrder === 'newest') {
      scored.sort((a, b) => {
        const rA = Number(a.item.rec.rowIndex) || a.item.idx;
        const rB = Number(b.item.rec.rowIndex) || b.item.idx;
        return rB - rA;
      });
    } else {
      scored.sort((a, b) => {
        const rA = Number(a.item.rec.rowIndex) || a.item.idx;
        const rB = Number(b.item.rec.rowIndex) || b.item.idx;
        return rA - rB;
      });
    }

    return scored.map((s) => s.item);
  }, [indexedExternal, parsedExternalQuery, searchScope, statusFilter, room19Filter, caseFilter, dateFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const pageNumbers = useMemo(() => {
    const pages = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    let end = Math.min(totalPages, start + maxButtons - 1);
    if (end - start < maxButtons - 1) {
      start = Math.max(1, end - maxButtons + 1);
    }
    for (let p = start; p <= end; p++) {
      pages.push(p);
    }
    return pages;
  }, [safePage, totalPages]);

  const goToPage = (targetPage, shouldScroll = true) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    setCurrentPage(clamped);
    if (shouldScroll && tableTopRef.current) {
      try {
        tableTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {}
    }
  };

  const handleJumpPageSubmit = (e) => {
    e.preventDefault();
    const num = parseInt(toLatinDigits(jumpPageInput).replace(/[^0-9]/g, ''), 10);
    if (!isNaN(num) && num >= 1) {
      goToPage(num, true);
      setJumpPageInput('');
    }
  };

  const handleCopyText = (key, text) => {
    if (!text) return;
    try {
      navigator.clipboard?.writeText(String(text)).catch(() => {});
    } catch (e) {}
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleFileSelected = async (file) => {
    if (!file) return;
    setUploadError('');
    setPendingUpload(null);
    setIsParsing(true);
    try {
      const parsed = await parseExternalTrackingFile(file);
      if (!parsed.records || parsed.records.length === 0) {
        setUploadError('هیچ دێڕێکی گونجاو لەم فایلەدا نەدۆزرایەوە. تکایە دڵنیابە ستوونەکانی Account Number یان Phone Number هەن.');
      } else {
        setPendingUpload({
          fileName: file.name,
          records: parsed.records,
          stats: parsed.stats
        });
      }
    } catch (err) {
      setUploadError(err?.message || 'هەڵەیەک لە خوێندنەوەی فایلی ئێکسڵەکەدا ڕوویدا');
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmUpload = async () => {
    if (!pendingUpload || !onSaveExternalTracking) return;
    setIsUploading(true);
    setUploadError('');
    try {
      await onSaveExternalTracking(pendingUpload.records, {
        mode: uploadMode,
        sourceFileName: pendingUpload.fileName,
        convertedCalledCount: pendingUpload.stats?.convertedCalledCount || 0
      });
      setPendingUpload(null);
      setCurrentPage(1);
    } catch (err) {
      setUploadError('نەتوانرا داتاکە لە کڵاود پاشەکەوت بکرێت. تکایە پەیوەندی ئینتەرنێت بپشکنە و دووبارە هەوڵبدەرەوە.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleExport = (onlyFiltered = false) => {
    const list = onlyFiltered
      ? filteredItems.map(i => i.rec)
      : externalRecords;
    if (!list.length) return;
    exportExternalTrackingToExcel(
      list,
      `Roonaki_External_Tracking_${list.length}_rows_${getKurdistanDate()}.xlsx`
    );
  };

  const handleClearAll = async () => {
    if (!onClearExternalTracking) return;
    const confirmed = window.confirm(
      `ئایا دڵنیایت لە بەتاڵکردنەوەی تەنها لیستی داتای دەرەکی (${externalRecords.length} دۆسیە)؟\n\nتێبینی: ئەمە بە هیچ شێوەیەک دەستکاری فایلەکانی ژووری ١٩ ناکات.`
    );
    if (!confirmed) return;
    await onClearExternalTracking();
  };

  return (
    <div className="space-y-6 animate-fadeIn" dir="rtl">

      {/* Hero Banner emphasizing 100% Isolation */}
      <div className="relative overflow-hidden rounded-[26px] p-5 sm:p-6 bg-gradient-to-l from-cyan-500/15 via-sky-500/10 to-indigo-500/15 dark:from-cyan-950/60 dark:via-slate-900 dark:to-indigo-950/60 border-2 border-cyan-500/40 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 text-xs font-black border border-cyan-500/40">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>بەشی ١٠٠٪ سەربەخۆ — بە هیچ شێوەیەک تێکەڵی فایلەکانی ژووری ١٩ نابێت</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2.5 flex-wrap">
              <span>📋 داتای بەدواداچوونی دەرەکی (ئێکسڵی ڕۆژانە)</span>
              <span className="text-xs sm:text-sm font-mono font-black px-3 py-1 rounded-xl bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30">
                {stats.total.toLocaleString('en-US')} دۆسیە
              </span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              ڕۆژانە فایلی ئێکسڵی بەشەکانی تر لێرە ئەپڵۆد بکە. هاووڵاتیان دەتوانن ڕاستەوخۆ بزانن فایلەکەیان <strong className="text-amber-700 dark:text-amber-300">Pending (تەواو نەبووە)</strong> یان <strong className="text-emerald-700 dark:text-emerald-300">Done (تەواوبووە و بەم زووانە دێتە ژووری ١٩)</strong>.
              هەموو دێڕەکانی <code className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-bold">call / called</code> خۆکارانە دەبنە <strong>Done</strong>.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
            {externalMeta?.lastUpdatedFormatted ? (
              <div className="px-3.5 py-2 rounded-2xl bg-white/80 dark:bg-slate-900/90 border border-cyan-500/30 text-xs space-y-0.5 shadow-sm">
                <div className="font-black text-cyan-800 dark:text-cyan-300 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>دوایین نوێکردنەوە: {externalMeta.lastUpdatedFormatted}</span>
                </div>
                {externalMeta.sourceFileName && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[260px]">
                    📄 {externalMeta.sourceFileName} {externalMeta.uploadedBy ? `• ${externalMeta.uploadedBy}` : ''}
                  </div>
                )}
              </div>
            ) : (
              <div className="px-3.5 py-2 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold">
                هێشتا هیچ ئێکسڵێکی ڕۆژانە ئەپڵۆد نەکراوە
              </div>
            )}

            <div className="flex items-center gap-2 flex-wrap">
              {externalRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleExport(false)}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-500" />
                  <span>داگرتنی ئێکسڵ ({externalRecords.length})</span>
                </button>
              )}
              {allowDelete && externalRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>بەتاڵکردنی ئەم لیستە</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Daily Excel Upload Zone (Admin/Import Role Only) */}
      {allowImport && (
        <div className="rounded-[24px] p-4 sm:p-5 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-lg space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-2xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-black text-sm sm:text-base text-slate-900 dark:text-white">
                  ئەپڵۆدی فایلی ئێکسڵی ڕۆژانە (.xlsx / .xls / .csv)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تەنها لیستی ئەم بەشە نوێ دەکاتەوە — هیچ دۆسیەیەکی ژووری ١٩ ناگۆڕێت
                </p>
              </div>
            </div>

            {/* Replace vs Merge Selector */}
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-950 p-1 rounded-2xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setUploadMode('replace')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'replace'
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                🔄 نوێکردنەوەی ڕۆژانە (جێگرتنەوە - پێشنیارکراو)
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('merge')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'merge'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                ➕ تێکەڵکردن (Merge)
              </button>
            </div>
          </div>

          {/* Drag & Drop / File Picker */}
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer?.files?.[0];
              if (f) handleFileSelected(f);
            }}
            onClick={() => !isParsing && !isUploading && fileInputRef.current?.click()}
            className={`p-5 rounded-2xl border-2 border-dashed transition-all cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-4 ${
              isDragging
                ? 'border-cyan-500 bg-cyan-500/15'
                : 'border-cyan-500/40 hover:border-cyan-500 bg-cyan-50/40 dark:bg-cyan-950/20'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
            />
            <div className="flex items-center gap-3 text-center sm:text-right">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <div className="font-black text-sm text-slate-900 dark:text-white">
                  {isParsing ? 'خوێندنەوە و پاککردنەوەی فایلی ئێکسڵ...' : 'کلیک بکە یان فایلی ئێکسڵی ڕۆژانە ڕابکێشە ئێرە'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ستوونەکانی DATE, d, Account Number, Phone Number, Status (done/pending/called), Cases خۆکارانە دەناسرێنەوە
                </div>
              </div>
            </div>
            <span className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-sky-600 text-white font-black text-xs shadow-md shrink-0">
              📂 هەڵبژاردنی ئێکسڵ
            </span>
          </div>

          {uploadError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Parsed Preview & 1-Click Publish */}
          {pendingUpload && (
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-500/10 border-2 border-emerald-500/50 space-y-4 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-black text-sm">
                  <Sparkles className="w-5 h-5 text-emerald-500 shrink-0" />
                  <span>فایلەکە خوێندرایەوە و ئامادەی بڵاوکردنەوەیە: {pendingUpload.fileName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingUpload(null)}
                  className="text-xs font-bold text-slate-500 hover:text-rose-500 flex items-center gap-1 self-end sm:self-auto cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>لابردن</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 font-bold">کۆی دۆسیەی پوخت</div>
                  <div className="text-lg font-black font-mono text-slate-900 dark:text-white">
                    {pendingUpload.stats.uniqueCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-500/30">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-bold">✅ Done (تەواوبووە)</div>
                  <div className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300">
                    {pendingUpload.stats.doneCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-500/30">
                  <div className="text-[11px] text-amber-800 dark:text-amber-300 font-bold">⏳ Pending (تەواو نەبووە)</div>
                  <div className="text-lg font-black font-mono text-amber-800 dark:text-amber-300">
                    {pendingUpload.stats.pendingCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-500/30">
                  <div className="text-[11px] text-sky-800 dark:text-sky-300 font-bold">📅 بەرواردار</div>
                  <div className="text-lg font-black font-mono text-sky-800 dark:text-sky-300">
                    {(pendingUpload.stats.withDateCount || 0).toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-300 dark:border-cyan-500/30">
                  <div className="text-[11px] text-cyan-800 dark:text-cyan-300 font-bold">📞 Call ➔ Done</div>
                  <div className="text-lg font-black font-mono text-cyan-800 dark:text-cyan-300">
                    {pendingUpload.stats.convertedCalledCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-300 dark:border-purple-500/30">
                  <div className="text-[11px] text-purple-800 dark:text-purple-300 font-bold">♻️ دووبارە یەکخراو</div>
                  <div className="text-lg font-black font-mono text-purple-800 dark:text-purple-300">
                    {pendingUpload.stats.duplicatesMerged.toLocaleString('en-US')}
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {uploadMode === 'replace'
                    ? '🔄 دۆخی جێگرتنەوە: تەنها لیستی ئەم بەشە نوێ دەکرێتەوە (فایلەکانی ژووری ١٩ و کاک سالار دەستکاری ناکرێن).'
                    : '➕ دۆخی تێکەڵکردن: داتا نوێیەکان تێکەڵی لیستی ئێستای ئەم بەشە دەکرێن و تازەترین دۆخ هەڵدەبژێردرێت.'}
                </p>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={handleConfirmUpload}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>خەریکی پاشەکەوتکردنە لە کڵاود...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>💾 پاشەکەوتکردن و بڵاوکردنەوە ({pendingUpload.stats.uniqueCount})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5 Clickable KPI Cards (100% Isolated External Dataset) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => { setStatusFilter('ALL'); setRoom19Filter('ALL'); setCaseFilter('ALL'); setDateFilter('ALL'); setCurrentPage(1); }}
            className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
              statusFilter === 'ALL' && room19Filter === 'ALL' && caseFilter === 'ALL' && dateFilter === 'ALL'
                ? 'bg-cyan-500/15 border-cyan-500 ring-2 ring-cyan-500/30 shadow-md'
                : 'bg-white/90 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 hover:border-cyan-400'
            }`}
          >
          <div className="text-xs font-bold text-slate-500 dark:text-slate-400">کۆی داتای دەرەکی</div>
          <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1">
            {stats.total.toLocaleString('en-US')}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter(prev => prev === 'DONE' ? 'ALL' : 'DONE'); setRoom19Filter('ALL'); setCurrentPage(1); }}
          className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
            statusFilter === 'DONE' && room19Filter === 'ALL'
              ? 'bg-emerald-500/15 border-emerald-500 ring-2 ring-emerald-500/30 shadow-md'
              : 'bg-white/90 dark:bg-slate-900/90 border-emerald-200 dark:border-emerald-500/20 hover:border-emerald-400'
          }`}
        >
          <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
            <span>✅ تەواوبووە (Done)</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black font-mono text-emerald-700 dark:text-emerald-300 mt-1">
            {stats.done.toLocaleString('en-US')}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter(prev => prev === 'PENDING' ? 'ALL' : 'PENDING'); setRoom19Filter('ALL'); setCurrentPage(1); }}
          className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
            statusFilter === 'PENDING'
              ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/30 shadow-md'
              : 'bg-white/90 dark:bg-slate-900/90 border-amber-200 dark:border-amber-500/20 hover:border-amber-400'
          }`}
        >
          <div className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between">
            <span>⏳ تەواو نەبووە (Pending)</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black font-mono text-amber-700 dark:text-amber-300 mt-1">
            {stats.pending.toLocaleString('en-US')}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setRoom19Filter(prev => prev === 'READY_FOR_ROOM19' ? 'ALL' : 'READY_FOR_ROOM19'); setStatusFilter('ALL'); setCurrentPage(1); }}
          className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
            room19Filter === 'READY_FOR_ROOM19'
              ? 'bg-indigo-500/15 border-indigo-500 ring-2 ring-indigo-500/30 shadow-md'
              : 'bg-white/90 dark:bg-slate-900/90 border-indigo-200 dark:border-indigo-500/20 hover:border-indigo-400'
          }`}
        >
          <div className="text-xs font-bold text-indigo-700 dark:text-indigo-400 flex items-center justify-between">
            <span>📥 ئامادەی ژووری ١٩</span>
            <Inbox className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black font-mono text-indigo-700 dark:text-indigo-300 mt-1">
            {stats.readyForRoom19.toLocaleString('en-US')}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setRoom19Filter(prev => prev === 'IN_ROOM19' ? 'ALL' : 'IN_ROOM19'); setStatusFilter('ALL'); setCurrentPage(1); }}
          className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
            room19Filter === 'IN_ROOM19'
              ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500/30 shadow-md'
              : 'bg-white/90 dark:bg-slate-900/90 border-teal-200 dark:border-teal-500/20 hover:border-teal-400'
          }`}
        >
          <div className="text-xs font-bold text-teal-700 dark:text-teal-400 flex items-center justify-between">
            <span>🏢 لە ژووری ١٩ هەیە</span>
            <Building2 className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black font-mono text-teal-700 dark:text-teal-300 mt-1">
            {stats.inRoom19.toLocaleString('en-US')}
          </div>
        </button>
      </div>

      {/* Search & Filters Bar (2-Row Spacious Layout: Full-Width Search + Clean Filter Grid) */}
      <div className="p-4 sm:p-5 rounded-[24px] bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-800 shadow-lg space-y-3.5">
        {/* Row 1: Prominent Full-Width Search Input */}
        <div className="relative w-full">
          <div className="absolute right-4 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center pointer-events-none">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
            placeholder="گەڕانی زیرەک: ئەژمار (یان کۆتایی ئەژمار)، مۆبایل، ناوی کوردی/عەرەبی، بەروار، کۆد، یان «ناو + ژمارە»..."
            className="w-full pr-14 pl-44 py-3.5 rounded-2xl bg-slate-50/90 dark:bg-slate-950 border-2 border-cyan-500/35 hover:border-cyan-500/60 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/15 text-slate-900 dark:text-white placeholder-slate-400 text-sm sm:text-base font-bold focus:outline-none transition-all shadow-inner"
          />
          <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {!parsedExternalQuery.isEmpty && parsedExternalQuery.intent?.label && (
              <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap">
                {parsedExternalQuery.intent.label}
              </span>
            )}
            {searchTerm && (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                title="پاککردنەوەی گەڕان"
                className="p-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-500/20 hover:text-rose-600 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <span className="px-2.5 py-1 rounded-xl bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30 font-mono font-black text-xs whitespace-nowrap">
              {filteredItems.length.toLocaleString('en-US')} ئەنجام
            </span>
          </div>
        </div>

        {/* Smart Scope Pills */}
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          {[
            { id: 'ALL', label: '🔍 هەمووی' },
            { id: 'ACCOUNT', label: '🔢 تەنها ئەژمار (ID)' },
            { id: 'PHONE', label: '📱 تەنها مۆبایل' },
            { id: 'NAME', label: '👤 تەنها ناو' },
          ].map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => { setSearchScope(sc.id); setCurrentPage(1); }}
              className={`px-2.5 py-1 rounded-xl font-bold border transition cursor-pointer ${
                searchScope === sc.id
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-cyan-400'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        {/* Row 2: Clean Spacious Filter Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            <option value="ALL">هەموو دۆخەکان ({stats.total})</option>
            <option value="DONE">✅ تەواوبووە - Done ({stats.done})</option>
            <option value="PENDING">⏳ تەواو نەبووە - Pending ({stats.pending})</option>
          </select>

          <select
            value={dateFilter}
            onChange={(e) => { setDateFilter(e.target.value); setCurrentPage(1); }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            <option value="ALL">📅 هەموو بەروارەکان ({stats.withDate} بەرواردار)</option>
            <option value="HAS_DATE">📅 تەنها ئەوانەی بەرواریان هەیە ({stats.withDate})</option>
            <option value="NO_DATE">بێ بەروار لە ئێکسڵ ({stats.withoutDate})</option>
            {stats.uniqueDates.map(d => (
              <option key={d.date} value={d.date}>
                {d.date} ({d.count})
              </option>
            ))}
          </select>

          <select
            value={caseFilter}
            onChange={(e) => { setCaseFilter(e.target.value); setCurrentPage(1); }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            <option value="ALL">هەموو هۆکارەکان (Cases)</option>
            {stats.uniqueCases.map(c => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.count})
              </option>
            ))}
          </select>

          <select
            value={room19Filter}
            onChange={(e) => { setRoom19Filter(e.target.value); setCurrentPage(1); }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            <option value="ALL">دۆخی ژووری ١٩ (هەموو)</option>
            <option value="READY_FOR_ROOM19">📥 Done و هێشتا لە ژووری ١٩ نییە ({stats.readyForRoom19})</option>
            <option value="IN_ROOM19">🏢 تۆمارکراوە لە ژووری ١٩ ({stats.inRoom19})</option>
            <option value="NOT_IN_ROOM19">لە ژووری ١٩ تۆمار نەکراوە</option>
          </select>

          <button
            type="button"
            onClick={() => { setSortOrder(prev => prev === 'newest' ? 'oldest' : 'newest'); setCurrentPage(1); }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-cyan-500/20 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-black cursor-pointer whitespace-nowrap transition-colors"
            title="گۆڕینی ڕیزبەندی پیشاندان"
          >
            {sortOrder === 'newest' ? '⬇️ تازەترین یەکەم' : '⬆️ کۆنترین یەکەم'}
          </button>
        </div>

        {/* Active Filter Actions Strip */}
        {(searchTerm || statusFilter !== 'ALL' || dateFilter !== 'ALL' || caseFilter !== 'ALL' || room19Filter !== 'ALL') && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('ALL');
                setDateFilter('ALL');
                setCaseFilter('ALL');
                setRoom19Filter('ALL');
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>پاککردنەوەی هەموو فلتەرەکان</span>
            </button>

            {filteredItems.length > 0 && filteredItems.length < externalRecords.length && (
              <button
                type="button"
                onClick={() => handleExport(true)}
                className="px-3.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>داگرتنی ئێکسڵی فلتەرکراو ({filteredItems.length})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Results Table */}
      {filteredItems.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <FileSpreadsheet className="w-10 h-10 text-cyan-500 mx-auto opacity-70" />
          <div className="font-black text-slate-900 dark:text-white text-base">
            {externalRecords.length === 0 ? 'هێشتا هیچ داتایەکی دەرەکی ئەپڵۆد نەکراوە' : 'هیچ ئەنجامێک بۆ ئەم گەڕانە نەدۆزرایەوە'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {externalRecords.length === 0
              ? 'لە سەرەوە فایلی ئێکسڵی ڕۆژانە هەڵبژێرە بۆ ئەوەی هاووڵاتیان بتوانن سێرچی بۆ بکەن.'
              : 'فلتەرەکان بگۆڕە یان وشەی گەڕانەکە پاک بکەرەوە.'}
          </p>
        </div>
      ) : (
        <div ref={tableTopRef} className="rounded-[24px] bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden scroll-mt-4">
          {/* Compact Top Pagination & View Strip (browse easily without scrolling to bottom) */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-2 flex-wrap">
              <span>
                پیشاندانی{' '}
                <span className="font-mono font-black text-slate-900 dark:text-white">
                  {((safePage - 1) * pageSize + 1).toLocaleString('en-US')}
                </span>{' '}
                تا{' '}
                <span className="font-mono font-black text-slate-900 dark:text-white">
                  {Math.min(safePage * pageSize, filteredItems.length).toLocaleString('en-US')}
                </span>{' '}
                لە کۆی{' '}
                <span className="font-mono font-black text-cyan-600 dark:text-cyan-400">
                  {filteredItems.length.toLocaleString('en-US')}
                </span>{' '}
                دۆسیە
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <label className="inline-flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-400">
                <span>ژمارەی دێڕ:</span>
                <select
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-black text-xs focus:outline-none focus:border-cyan-500 cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </label>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => goToPage(safePage - 1, false)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-cyan-500 font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>پێشوو</span>
                </button>
                <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 font-mono font-black border border-cyan-500/30">
                  پەڕەی {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => goToPage(safePage + 1, false)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-cyan-500 font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <span>دواتر</span>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-100/90 dark:bg-slate-950/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-[11px] font-black">
                  <th className="py-3 px-3">#</th>
                  <th className="py-3 px-3">بەروار / کۆد</th>
                  <th className="py-3 px-3">ژمارەی ئەژمار (ID)</th>
                  <th className="py-3 px-3">ژمارەی مۆبایل</th>
                  <th className="py-3 px-3">ناو / تێبینی</th>
                  <th className="py-3 px-3">دۆخی دەرەکی</th>
                  <th className="py-3 px-3">هۆکار (Case)</th>
                  <th className="py-3 px-3 text-center">ژووری ١٩ / کردار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {paginatedItems.map((item, i) => {
                  const { rec, caseInfo, room19Match } = item;
                  const isDone = rec.status === 'DONE';
                  const rowNum = (safePage - 1) * pageSize + i + 1;

                  return (
                    <tr
                      key={rec.id || rowNum}
                      className="even:bg-slate-50/60 dark:even:bg-slate-950/35 hover:bg-cyan-50/50 dark:hover:bg-cyan-950/25 transition-colors"
                    >
                      <td className="py-3 px-3 font-mono text-xs text-slate-400 font-bold">
                        {rowNum}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            {rec.date || '—'}
                          </span>
                          {rec.code && (
                            <span className="inline-block w-fit px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-400">
                              d: {rec.code}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        {rec.accountNumber ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono font-black text-xs sm:text-sm text-slate-900 dark:text-amber-300 inline-flex items-center gap-1">
                              <Hash className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              {rec.accountNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(`acc-${rec.id}`, rec.accountNumber)}
                              title="کۆپیکردنی ئەژمار"
                              className="p-1 rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              {copiedKey === `acc-${rec.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-bold">
                            بێ ئەژمار
                          </span>
                        )}
                        {rec.occurrences > 1 && (
                          <div className="text-[10px] text-purple-600 dark:text-purple-400 font-bold mt-0.5">
                            ({rec.occurrences} جار لە ئێکسڵ هاتبوو)
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        {rec.phoneNumber ? (
                          <div className="flex flex-col gap-0.5">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono font-bold text-xs text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 text-cyan-500 shrink-0" />
                                {rec.phoneNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyText(`ph-${rec.id}`, rec.phoneNumber)}
                                title="کۆپیکردنی مۆبایل"
                                className="p-1 rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              >
                                {copiedKey === `ph-${rec.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            {rec.altPhone && (
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {rec.altPhone}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 max-w-[220px]">
                        {rec.citizenName ? (
                          <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{rec.citizenName}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                        {rec.note && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={rec.note}>
                            📝 {rec.note}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!allowEdit || !onToggleExternalStatus}
                          onClick={() => allowEdit && onToggleExternalStatus && onToggleExternalStatus(rec.id)}
                          title={allowEdit ? 'کلیک بکە بۆ گۆڕینی دۆخی ئەم دێڕە (Done ⇄ Pending)' : ''}
                          className={`px-3 py-1 rounded-full text-xs font-black border inline-flex items-center gap-1.5 transition-all ${
                            allowEdit ? 'cursor-pointer hover:scale-105 active:scale-95' : 'cursor-default'
                          } ${
                            isDone
                              ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                              : 'bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
                          }`}
                        >
                          {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                          <span>{isDone ? 'تەواوبووە (Done)' : 'تەواو نەبووە (Pending)'}</span>
                        </button>
                      </td>

                      <td className="py-3 px-3 max-w-[210px]">
                        {caseInfo ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug">
                              {caseInfo.label}
                            </div>
                            {caseInfo.raw !== caseInfo.label && (
                              <div className="text-[10px] font-mono text-slate-400">
                                {caseInfo.raw}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {room19Match ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-100 dark:bg-teal-500/20 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-500/40 text-xs font-black">
                            <Building2 className="w-3.5 h-3.5" />
                            <span>ژووری ١٩ (#{room19Match.fileNumber})</span>
                          </span>
                        ) : allowCreate && onPromoteToRoom19 ? (
                          <button
                            type="button"
                            onClick={() => onPromoteToRoom19(rec)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-sm ${
                              isDone
                                ? 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950'
                                : 'bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                            }`}
                            title="ئەم دۆسیەیە داخڵ بکە بۆ ناو ژووری ١٩ و ژمارەی فایلی بۆ دابنێ"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            <span>داخڵکردن بۆ ژووری ١٩</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-bold">هێشتا لە ژووری ١٩ نییە</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Full Rich Pagination Footer (Numbered Pages + First/Last + Direct Page Jump + Rows/Page) */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 flex flex-col lg:flex-row items-center justify-between gap-3.5 text-xs">
            {/* Left: Count + Rows per page */}
            <div className="flex items-center gap-3 flex-wrap justify-center lg:justify-start">
              <div className="font-bold text-slate-600 dark:text-slate-400">
                پیشاندانی{' '}
                <span className="font-mono font-black text-slate-900 dark:text-white">
                  {((safePage - 1) * pageSize + 1).toLocaleString('en-US')}
                </span>{' '}
                تا{' '}
                <span className="font-mono font-black text-slate-900 dark:text-white">
                  {Math.min(safePage * pageSize, filteredItems.length).toLocaleString('en-US')}
                </span>{' '}
                لە کۆی{' '}
                <span className="font-mono text-cyan-600 dark:text-cyan-400 font-black">
                  {filteredItems.length.toLocaleString('en-US')}
                </span>{' '}
                دۆسیە
              </div>

              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>

              <label className="inline-flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-400">
                <span>ژمارەی دێڕ:</span>
                <select
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); goToPage(1, true); }}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-black text-xs focus:outline-none focus:border-cyan-500 cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </label>
            </div>

            {/* Right: Numbered Pages + First/Last + Direct Jump */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <div className="flex items-center gap-1">
                  {/* First Page */}
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(1, true)}
                    title="یەکەم پەڕە"
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:border-cyan-500 text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>

                  {/* Previous Page */}
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(safePage - 1, true)}
                    title="پەڕەی پێشوو"
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:border-cyan-500 text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  {/* Numbered Page Buttons */}
                  {pageNumbers[0] > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => goToPage(1, true)}
                        className="min-w-[36px] h-9 px-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-cyan-500 font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        1
                      </button>
                      {pageNumbers[0] > 2 && <span className="px-1 text-slate-400 font-black">…</span>}
                    </>
                  )}

                  {pageNumbers.map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => goToPage(p, true)}
                      className={`min-w-[36px] h-9 px-2.5 rounded-xl font-mono font-black transition-all cursor-pointer ${
                        p === safePage
                          ? 'bg-gradient-to-r from-cyan-600 to-sky-600 text-white shadow-md shadow-cyan-500/30 ring-2 ring-cyan-400/40'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500'
                      }`}
                    >
                      {p}
                    </button>
                  ))}

                  {pageNumbers[pageNumbers.length - 1] < totalPages && (
                    <>
                      {pageNumbers[pageNumbers.length - 1] < totalPages - 1 && (
                        <span className="px-1 text-slate-400 font-black">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => goToPage(totalPages, true)}
                        className="min-w-[36px] h-9 px-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-cyan-500 font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {totalPages}
                      </button>
                    </>
                  )}

                  {/* Next Page */}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(safePage + 1, true)}
                    title="پەڕەی دواتر"
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:border-cyan-500 text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  {/* Last Page */}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(totalPages, true)}
                    title="کۆتا پەڕە"
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:border-cyan-500 text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                </div>

                {/* Direct Jump to Page Input */}
                <form onSubmit={handleJumpPageSubmit} className="flex items-center gap-1.5 mr-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={jumpPageInput}
                    onChange={(e) => setJumpPageInput(toLatinDigits(e.target.value).replace(/[^0-9]/g, ''))}
                    placeholder={`1-${totalPages}`}
                    className="w-16 px-2 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-center font-mono font-bold text-slate-900 dark:text-white text-xs focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30 font-black text-xs cursor-pointer"
                  >
                    بچۆ
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
