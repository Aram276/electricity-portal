import * as XLSX from 'xlsx';
import { toLatinDigits } from './dateUtils';
import {
  normalizeExternalStatus,
  normalizeExternalAccount,
  normalizeExternalPhone,
  mergeExternalTrackingLists
} from './externalTrackingUtils';

const ARABIC_KURDISH_LETTER_RE = /[\u0600-\u06FF]/;
const GROUP_OR_NOTE_PATTERNS = [
  /hawbash/i,
  /technic/i,
  /check/i,
  /report/i,
  /karabai/i,
  /hasarok/i,
  /barwari/i,
  /^\d+\s*(file|hawbash)/i,
  /^0+$/
];

function isLikelyNoteOrGroup(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  if (/^\d+$/.test(t)) return true;
  return GROUP_OR_NOTE_PATTERNS.some(re => re.test(t));
}

function normalizeDdMmYyyy(p1Raw, p2Raw, yrRaw) {
  let n1 = parseInt(p1Raw, 10);
  let n2 = parseInt(p2Raw, 10);
  const yr = String(yrRaw).length === 2 ? `20${yrRaw}` : String(yrRaw);
  // If Excel formatted US MM/DD/YY where day > 12 (e.g. '11/15/26'), flip to DD/MM/YYYY ('15/11/2026')
  if (n2 > 12 && n1 >= 1 && n1 <= 12) {
    const tmp = n1;
    n1 = n2;
    n2 = tmp;
  }
  return `${String(n1).padStart(2, '0')}/${String(n2).padStart(2, '0')}/${yr}`;
}

/**
 * Normalize an Excel date cell (handling both formatted DD/MM/YY strings and numeric serials).
 * Note: In Iraq/Kurdistan Excel sheets, employees type DD/MM/YYYY which Excel often parses with US locale
 * while preserving the employee's intended DD/MM/YY text in `cell.w`. Prefer `cell.w` for numeric date cells!
 */
function formatExcelDateCell(rawVal, worksheet, rowIdx, colIdx) {
  if (rawVal === undefined || rawVal === null || rawVal === '') return '';

  // Reject stray tiny numbers in the Date column (e.g. accidental '1' in row 700)
  if (typeof rawVal === 'number') {
    if (rawVal < 20000 || rawVal > 80000) return '';
    try {
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: colIdx });
      const cell = worksheet ? worksheet[addr] : null;
      if (cell && cell.w && String(cell.w).trim()) {
        const w = toLatinDigits(String(cell.w).trim());
        const m = w.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
        if (m) {
          return normalizeDdMmYyyy(m[1], m[2], m[3]);
        }
        return w;
      }
      const parsed = XLSX.SSF.parse_date_code(rawVal);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return `${String(parsed.d).padStart(2, '0')}/${String(parsed.m).padStart(2, '0')}/${parsed.y}`;
      }
    } catch (e) {}
    return '';
  }

  const str = toLatinDigits(String(rawVal)).trim();
  if (!str || /^\d{1,4}$/.test(str)) return '';

  // Handle YYYY-MM-DD
  const iso = str.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (iso) {
    return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
  }

  // Handle DD/MM/YYYY or MM/DD/YY
  const m = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    return normalizeDdMmYyyy(m[1], m[2], m[3]);
  }
  return str;
}

/**
 * Auto-detect column indices from header row (with exact positional fallback for the department sheet:
 * [0: DATE, 1: d, 2: Account Number, 3: Phone Number, 4: Status (unnamed), 5: Cases, 6: Name (unnamed), 7: Note (unnamed)])
 */
function detectColumns(rows) {
  let headerRowIdx = -1;
  const cols = {
    date: 0,
    code: 1,
    account: 2,
    phone: 3,
    status: 4,
    caseReason: 5,
    name: 6,
    note: 7
  };

  const scanLimit = Math.min(rows.length, 6);
  for (let r = 0; r < scanLimit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const lowered = row.slice(0, 8).map(c => String(c ?? '').trim().toLowerCase());
    const hasAccountHdr = lowered.some(h => h.includes('account') || h.includes('ئەژمار'));
    const hasPhoneHdr = lowered.some(h => h.includes('phone') || h.includes('مۆبایل') || h.includes('mobile'));
    const hasDateHdr = lowered.some(h => h === 'date' || h.includes('بەروار'));

    if (hasAccountHdr || (hasPhoneHdr && hasDateHdr)) {
      headerRowIdx = r;
      lowered.forEach((h, idx) => {
        if (!h) return;
        if (h === 'date' || h.includes('بەروار')) cols.date = idx;
        else if (h === 'd' || h === 'code' || h === 'desk') cols.code = idx;
        else if (h.includes('account') || h.includes('ئەژمار') || h === 'id') cols.account = idx;
        else if (h.includes('phone') || h.includes('mobile') || h.includes('مۆبایل')) cols.phone = idx;
        else if (h === 'status' || h.includes('دۆخ')) cols.status = idx;
        else if (h.includes('case') || h.includes('هۆکار')) cols.caseReason = idx;
        else if (h.includes('name') || h.includes('ناو')) cols.name = idx;
        else if (h.includes('note') || h.includes('تێبینی')) cols.note = idx;
      });
      break;
    }
  }

  return { headerRowIdx, cols };
}

/**
 * Parse an external tracking Excel/CSV buffer (ArrayBuffer or Uint8Array) cleanly into normalized records.
 * - Strictly ignores summary columns beyond index 7 (e.g. Pending 557 / Done 3689 / Called 50)
 * - Automatically converts all 'called' / 'call' / 'to be called' rows to 'DONE'
 * - Deduplicates repeated Account Numbers (latest row wins while preserving name & phone)
 */
export function parseExternalTrackingBuffer(arrayBuffer) {
  const data = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const workbook = XLSX.read(data, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];

  if (!worksheet) {
    throw new Error('فایلەکە هیچ شیتێکی کارای تێدا نییە');
  }

  // Raw 2D array mode is REQUIRED because Columns 4, 6, 7 have blank headers in the user's Excel sheet
  const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: true });
  if (!rows || rows.length === 0) {
    throw new Error('فایلەکە بەتاڵە و هیچ داتایەکی تێدا نییە');
  }

  const { headerRowIdx, cols } = detectColumns(rows);
  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  const parsedRows = [];
  let rawValidRows = 0;
  let skippedEmptyRows = 0;
  let convertedCalledCount = 0;

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) {
      skippedEmptyRows++;
      continue;
    }

    const rawDate = row[cols.date];
    const rawCode = row[cols.code];
    const rawAccount = row[cols.account];
    const rawPhone = row[cols.phone];
    const rawStatus = row[cols.status];
    const rawCase = row[cols.caseReason];
    const rawCol6 = row[cols.name];
    const rawCol7 = row[cols.note];

    const accountNumber = normalizeExternalAccount(rawAccount);
    const phoneNumber = normalizeExternalPhone(rawPhone);

    // Smart separation of Citizen Name vs Note/Group marker across Col 6 and Col 7
    const col6Str = String(rawCol6 ?? '').trim();
    const col7Str = String(rawCol7 ?? '').trim();

    let citizenName = '';
    const noteParts = [];

    if (col6Str) {
      if (!isLikelyNoteOrGroup(col6Str) && (ARABIC_KURDISH_LETTER_RE.test(col6Str) || /[a-zA-Z]{3,}/.test(col6Str))) {
        citizenName = col6Str;
      } else if (col6Str !== '0') {
        noteParts.push(col6Str);
      }
    }

    if (col7Str) {
      if (!citizenName && !isLikelyNoteOrGroup(col7Str) && ARABIC_KURDISH_LETTER_RE.test(col7Str)) {
        citizenName = col7Str;
      } else if (col7Str !== '0') {
        noteParts.push(col7Str);
      }
    }

    // Skip trailing blank rows or stray code-only rows with zero citizen identifiers
    if (!accountNumber && !phoneNumber && !citizenName) {
      skippedEmptyRows++;
      continue;
    }

    const caseReason = String(rawCase ?? '').trim();
    const { status, wasCalledConverted } = normalizeExternalStatus(rawStatus, caseReason);
    if (wasCalledConverted) {
      convertedCalledCount++;
    }

    const date = formatExcelDateCell(rawDate, worksheet, r, cols.date);
    const code = toLatinDigits(String(rawCode ?? '')).replace(/`/g, '').trim();

    rawValidRows++;
    parsedRows.push({
      id: accountNumber
        ? `ext-acc-${accountNumber.replace(/\s*\/\s*/g, '_')}`
        : `ext-ph-${phoneNumber || 'none'}-r${r + 1}`,
      accountNumber,
      phoneNumber,
      citizenName,
      status,
      caseReason,
      date,
      code,
      note: noteParts.join(' | '),
      rowIndex: r + 1
    });
  }

  const { records, duplicatesMerged } = mergeExternalTrackingLists([], parsedRows);
  const doneCount = records.filter(x => x.status === 'DONE').length;
  const pendingCount = records.filter(x => x.status === 'PENDING').length;
  const withDateCount = records.filter(x => Boolean(x.date)).length;

  return {
    records,
    stats: {
      sheetName: firstSheetName,
      rawValidRows,
      uniqueCount: records.length,
      duplicatesMerged,
      doneCount,
      pendingCount,
      withDateCount,
      convertedCalledCount,
      skippedEmptyRows
    }
  };
}

/**
 * Browser File wrapper around parseExternalTrackingBuffer.
 */
export async function parseExternalTrackingFile(file) {
  if (!file) throw new Error('تکایە فایلێک هەڵبژێرە');
  const buffer = await file.arrayBuffer();
  return parseExternalTrackingBuffer(buffer);
}

/**
 * Export cleaned External Tracking records to a well-formatted Excel file.
 */
export function exportExternalTrackingToExcel(records, fileName = 'Roonaki_External_Tracking.xlsx') {
  const rows = (records || []).map((r, idx) => ({
    '#': idx + 1,
    'DATE': r.date || '',
    'Code (d)': r.code || '',
    'Account Number': r.accountNumber || '',
    'Phone Number': r.phoneNumber || '',
    'Alt Phone': r.altPhone || '',
    'Status': r.status === 'DONE' ? 'done' : 'pending',
    'Cases': r.caseReason || '',
    'Citizen Name': r.citizenName || '',
    'Notes': r.note || ''
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 10 },
    { wch: 24 },
    { wch: 15 },
    { wch: 15 },
    { wch: 10 },
    { wch: 26 },
    { wch: 24 },
    { wch: 24 }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'External Tracking');
  XLSX.writeFile(wb, fileName);
}
