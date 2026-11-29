import * as XLSX from 'xlsx';
import { STATUS_CONFIG } from '../constants/status';
import { toLatinDigits } from './dateUtils';

function normalizeHeader(header) {
  if (!header) return '';
  return String(header)
    .trim()
    .toLowerCase()
    .replace(/[\s\-_/\\:]+/g, '');
}

export function detectColumnMapping(headers) {
  const mapping = {
    accountNumber: null,
    phoneNumber: null,
    citizenName: null,
    fileNumber: null,
    status: null,
    department: null,
    transactionType: null,
    archiveLocation: null,
    submissionDate: null,
    completionDate: null,
    deliveredDate: null,
    receiverName: null,
    notes: null
  };

  headers.forEach(h => {
    const raw = String(h).trim();
    const clean = normalizeHeader(raw);

    // ID / Account Number
    if (clean === 'id' || clean === 'account' || clean === 'accountnumber' || clean.includes('ئەژمار') || clean.includes('حساب')) {
      if (!mapping.accountNumber) mapping.accountNumber = raw;
    }
    // Phone Number
    else if (clean === 'phonenumber' || clean === 'phone' || clean === 'mobile' || clean.includes('مۆبایل') || clean.includes('تەلەفۆن') || clean.includes('هاتف')) {
      if (!mapping.phoneNumber) mapping.phoneNumber = raw;
    }
    // File Number
    else if (clean === 'numberfile' || clean === 'filenumber' || clean === 'fileno' || clean === 'file' || clean.includes('ژمارەیفایل') || clean.includes('فایل') || clean.includes('ملف')) {
      if (!mapping.fileNumber) mapping.fileNumber = raw;
    }
    // Name
    else if (clean === 'name' || clean.includes('ناو') || clean.includes('اسم')) {
      if (!mapping.citizenName) mapping.citizenName = raw;
    }
    // Status
    else if (clean === 'status' || clean.includes('دۆخ') || clean.includes('حالة')) {
      if (!mapping.status) mapping.status = raw;
    }
    // Date / Delivery Date
    else if (clean === 'date' || clean.includes('بەروار') || clean.includes('تاريخ')) {
      if (!mapping.deliveredDate) mapping.deliveredDate = raw;
    }
    // Receiver Name
    else if (clean === 'nameofrecive' || clean === 'receiver' || clean.includes('وەرگر') || clean.includes('مستلم')) {
      if (!mapping.receiverName) mapping.receiverName = raw;
    }
    // Archive Location
    else if (clean.includes('شوێن') || clean.includes('ئەرشیف') || clean.includes('سندوق') || clean.includes('archive')) {
      if (!mapping.archiveLocation) mapping.archiveLocation = raw;
    }
    // Notes
    else if (clean.includes('تێبینی') || clean.includes('notes') || clean.includes('comment')) {
      if (!mapping.notes) mapping.notes = raw;
    }
  });

  return mapping;
}

export function normalizeStatus(val, dateVal, receiveVal) {
  const str = String(val || '').trim().toLowerCase();

  // 0. Explicit RETURNED (گەڕاوەتەوە / هاتۆتەوە)
  if (
    str === 'returned' ||
    str.includes('گەڕاوەتەوە') ||
    str.includes('گەراوەتەوە') ||
    str.includes('هاتۆتەوە') ||
    str.includes('هاتووەتەوە')
  ) {
    return 'RETURNED';
  }

  // 1. Explicit NOT DONE / IN PROGRESS / پێنەدراوە / وەرنەگیراوەتەوە / لە کاردایە
  if (
    str === 'not done' ||
    str === 'not_done' ||
    str.includes('پێنەدراو') ||
    str.includes('پینەدراو') ||
    str.includes('وەرنەگیراو') ||
    str.includes('لە کاردایە') ||
    str.includes('لە کاردایه') ||
    str.includes('چاوەڕێ') ||
    str.includes('چاوەروان') ||
    str.includes('progress') ||
    str.includes('قيد') ||
    str.includes('قید')
  ) {
    return 'IN_PROGRESS';
  }

  // 2. Explicit COMPLETED / تەواوبووە
  if (
    str === 'done' ||
    str.includes('تەواو') ||
    str.includes('complete') ||
    str.includes('ناجح') ||
    str.includes('جاهز')
  ) {
    return 'COMPLETED';
  }

  // 3. Explicit DELIVERED / تەسلیمکراوەتەوە / وەرگیراوەتەوە
  if (
    str.includes('تەسلیم') ||
    str.includes('تسلیم') ||
    str.includes('delivered') ||
    str.includes('مستلم') ||
    str.includes('وەرگیراوەتەوە') ||
    str.includes('وەرگیراوە')
  ) {
    return 'DELIVERED';
  }

  // 4. Missing phone / Not contacted
  if (str.includes('پەیوەندی نەکراو') || str.includes('تەلەفۆن نەکراو') || str.includes('لم يتم الاتصال')) {
    return 'NOT_CONTACTED';
  }

  // 5. Inferred from date or receiver name ONLY if status was empty
  if (!val && (receiveVal || dateVal)) {
    return 'DELIVERED';
  }

  return 'IN_PROGRESS';
}

export async function parseExcelFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellStyles: true });
        
        // Pick 'Records' sheet if exists, otherwise first sheet
        const sheetName = workbook.SheetNames.includes('Records') ? 'Records' : workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        
        if (!worksheet) {
          throw new Error('هیچ پەڕەیەک لەناو فایلی ئێکسڵەکەدا نەدۆزرایەوە.');
        }

        const rawJson = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
        
        if (!rawJson || rawJson.length === 0) {
          throw new Error('فایلەکە بەتاڵە یان هیچ داتایەکی تێدا نەدۆزرایەوە.');
        }

        const headers = Object.keys(rawJson[0]);
        const mapping = detectColumnMapping(headers);

        const records = [];
        let index = 1;

        for (const row of rawJson) {
          const rawFileStr = String(row[mapping.fileNumber] || row['number file'] || row['Number File'] || row['ژمارەی فایل'] || row['File'] || '').trim();
          let fileVal = toLatinDigits(rawFileStr).replace(/[\s\-_]+/g, '').trim();
          if (fileVal.endsWith('.0')) fileVal = fileVal.slice(0, -2);

          const rawAccStr = String(row[mapping.accountNumber] || row['ID'] || row['id'] || row['ژمارەی ئەژمار'] || row['Account'] || '').trim();
          let accVal = toLatinDigits(rawAccStr).replace(/[\s\-_]+/g, '').trim();
          if (accVal.endsWith('.0')) accVal = accVal.slice(0, -2);
          if (accVal.includes('e+') || accVal.includes('E+')) {
            try { accVal = String(Number(accVal)); } catch(e) {}
          }

          const rawPhoneStr = String(row[mapping.phoneNumber] || row['Phone Number'] || row['phone number'] || row['ژمارەی مۆبایل'] || row['Phone'] || '').trim();
          let cleanPhone = toLatinDigits(rawPhoneStr).replace(/[\s\-_]+/g, '').trim();
          if (cleanPhone.includes('e+') || cleanPhone.includes('E+')) {
            try { cleanPhone = String(Number(cleanPhone)); } catch(e) {}
          }
          if (cleanPhone.endsWith('.0')) cleanPhone = cleanPhone.slice(0, -2);
          if (!cleanPhone || cleanPhone === '0' || cleanPhone === 'نه' || cleanPhone === 'نیە' || cleanPhone === '-' || cleanPhone === 'null') {
            cleanPhone = 'نیە';
          } else {
            if (cleanPhone.startsWith('00964')) cleanPhone = cleanPhone.slice(5);
            else if (cleanPhone.startsWith('964')) cleanPhone = cleanPhone.slice(3);
            if (cleanPhone.startsWith('0')) cleanPhone = cleanPhone.slice(1);
            if (/^7[5789]\d{8}$/.test(cleanPhone)) {
              cleanPhone = '0' + cleanPhone;
            }
          }

          const nameVal = String(row[mapping.citizenName] || row['Name'] || row['name'] || row['ناوی هاووڵاتی'] || row['ناو'] || '').trim();
          const statusRaw = String(row[mapping.status] || row['Status'] || row['status'] || row['دۆخ'] || '').trim();
          const dateVal = String(row[mapping.deliveredDate] || row['date'] || row['Date'] || row['بەروار'] || '').trim();
          const recNameVal = String(row[mapping.receiverName] || row['name of recive'] || row['Name Of Recive'] || row['ناوی وەرگرەوە'] || '').trim();

          // Skip empty or month separator rows (like "مانگی 8")
          if (!fileVal && !accVal && (!cleanPhone || cleanPhone === 'نیە')) continue;
          if ((!fileVal || !accVal) && (nameVal.startsWith('مانگی ') || (cleanPhone && cleanPhone.startsWith('مانگی ')) || fileVal.startsWith('مانگی '))) continue;

          const hasRealName = Boolean(
            nameVal && 
            nameVal.trim() !== '' && 
            nameVal !== 'هاوبەشی کارەبا' && 
            nameVal !== 'هاوبەش' &&
            !nameVal.startsWith('مانگی ')
          );

          function isYellowColor(c) {
            if (!c) return false;
            const s = String(c).toUpperCase();
            return s.includes('FFFF99') || s.includes('FFFF66') || s.includes('FFFF00') || s.includes('FFFFCC') || s.includes('E6B800') || s.includes('FFF2CC');
          }

          const rawType = String(row['جۆری دۆسیە'] || row['fileType'] || row['Type'] || row['جۆر'] || '').trim().toLowerCase();
          let fileType = 'PAPER';
          if (rawType.includes('زەرد') || rawType.includes('yellow') || rawType.includes('folder') || rawType === 'فایلی زەرد') {
            fileType = 'YELLOW_FOLDER';
          } else {
            // Check worksheet cell color if available
            try {
              const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1:H1000');
              for (let R = range.s.r; R <= Math.min(range.e.r, 2000); R++) {
                const cellE = worksheet[XLSX.utils.encode_cell({ r: R, c: 4 })];
                const cellB = worksheet[XLSX.utils.encode_cell({ r: R, c: 1 })];
                const matchFile = fileVal && cellE && String(cellE.v).trim() === fileVal;
                const matchAcc = accVal && cellB && String(cellB.v).trim() === accVal;
                if (matchFile || matchAcc) {
                  const cB = worksheet[XLSX.utils.encode_cell({ r: R, c: 1 })];
                  const cA = worksheet[XLSX.utils.encode_cell({ r: R, c: 0 })];
                  const cC = worksheet[XLSX.utils.encode_cell({ r: R, c: 2 })];

                  const isY = (cell) => {
                    if (!cell || !cell.s || cell.s.patternType === 'none') return false;
                    const fg = cell.s.fgColor?.rgb || '';
                    const bg = cell.s.bgColor?.rgb || '';
                    return isYellowColor(fg) || isYellowColor(bg);
                  };

                  if (isY(cB) || isY(cA) || isY(cC)) {
                    fileType = 'YELLOW_FOLDER';
                  }
                  break;
                }
              }
            } catch (err) {
              // Ignore color detection errors gracefully
            }
          }

          const finalStatus = normalizeStatus(statusRaw, dateVal, recNameVal);
          const isInProgress = finalStatus === 'IN_PROGRESS';
          const isCompleted = finalStatus === 'COMPLETED';
          const isDelivered = finalStatus === 'DELIVERED';

          records.push({
            id: 'imp-' + Date.now() + '-' + index,
            fileNumber: fileVal || String(index),
            accountNumber: accVal || 'نیە',
            citizenName: hasRealName ? nameVal : 'هاوبەشی کارەبا',
            hasRealName: hasRealName,
            phoneNumber: cleanPhone || 'نیە',
            fileType: fileType, // 'YELLOW_FOLDER' | 'PAPER'
            department: String(row['department'] || row['فەرمانگە'] || 'بەڕێوەبەرایەتی دابەشکردنی کارەبا (فرۆشیاری وزە ٢)').trim(),
            transactionType: String(row['transactionType'] || row['جۆری مامەڵە'] || 'پڕۆژەی ڕووناکی - پێوەری زیرەک').trim(),
            status: finalStatus,
            archiveLocation: String(row['archiveLocation'] || row['شوێنی فایل'] || `سندوقی ${fileVal || index}`).trim(),
            submissionDate: String(row['submissionDate'] || '2024-08-01').trim(),
            completionDate: isInProgress ? null : (isCompleted ? (dateVal || '2024-08-20') : null),
            deliveredDate: isDelivered ? (dateVal || null) : null,
            receiverName: isDelivered ? (recNameVal || '') : '',
            handledBy: 'ژووری ژمارە ١٩',
            updatedAt: Date.now(),
            notes: (cleanPhone === 'نیە' ? 'تەلەفۆنی نیە' : '') + (isDelivered && recNameVal ? ' | وەرگیراوەتەوە: ' + recNameVal : '')
          });

          index++;
        }

        resolve({ records, headers, detectedMapping: mapping, rawCount: records.length });
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = (error) => reject(error);
    reader.readAsArrayBuffer(file);
  });
}

export function exportToExcel(records, filename = 'co2_file_records.xlsx') {
  if (!Array.isArray(records) || records.length === 0) {
    alert('هیچ دۆسیەیەک بەردەست نیە بۆ هەناردەکردن!');
    return;
  }

  const exportData = records.map((r, idx) => {
    const rawName = (r.citizenName || '').trim();
    const cleanName = (rawName && rawName !== 'هاوبەشی کارەبا') ? rawName : (rawName || 'هاوبەشی کارەبا');
    const cleanAccount = (r.accountNumber && r.accountNumber !== 'نیە') ? r.accountNumber : '';
    const cleanPhone = (r.phoneNumber && r.phoneNumber !== 'نیە') ? r.phoneNumber : '';
    
    let statusEng = 'Not Done';
    let statusKurdish = 'لە کاردایە (Not Done)';
    if (r.status === 'COMPLETED') {
      statusEng = 'Done';
      statusKurdish = 'تەواوبووە (Done)';
    } else if (r.status === 'DELIVERED') {
      statusEng = 'Delivered';
      statusKurdish = 'تەسلیمکراوەتەوە (Delivered)';
    } else if (r.status === 'RETURNED') {
      statusEng = 'Returned';
      statusKurdish = 'گەڕاوەتەوە - لای ئێمەیە (Returned)';
    }

    const kycText = r.kycStatus === 'DONE_BY_US' ? 'ئێمە کردمان' : (r.kycStatus === 'PRE_VERIFIED' ? 'پێشتر کراوە (دەرەکی)' : 'نەکراوە');

    return {
      'ڕیزبەندی': idx + 1,
      'Name': cleanName,
      'ID': cleanAccount,
      'Phone Number': cleanPhone,
      'Status': statusEng,
      'دۆخی مامەڵە': statusKurdish,
      'number file': r.fileNumber || '',
      'جۆری دۆسیە': r.fileType === 'YELLOW_FOLDER' ? 'فایلی زەرد' : 'ئەوراق',
      'دۆخی KYC': kycText,
      'date': r.deliveredDate || '',
      'name of recive': r.receiverName || '',
      'بەرواری تۆمارکردن': r.submissionDate || '',
      'بەرواری تەواوبوون': r.completionDate || '',
      'فەرمانبەری پەیوەندیدار': r.deliveredBy || r.handledBy || 'ژووری ١٩',
      'تێبینییەکان': r.notes || '',
      'شوێنی سندوق لە ئەرشیف': r.archiveLocation || ''
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(exportData);

  // Auto-calculate column widths
  const colKeys = Object.keys(exportData[0] || {});
  worksheet['!cols'] = colKeys.map(key => {
    let maxLen = key.length;
    for (let i = 0; i < exportData.length; i++) {
      const val = exportData[i][key];
      const strLen = val ? String(val).length : 0;
      if (strLen > maxLen) maxLen = strLen;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'دۆسیەکانی کارەبا');

  // Trigger universal download using Blob
  try {
    const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 300);
  } catch (e) {
    // Fallback
    XLSX.writeFile(workbook, filename);
  }
}

export function downloadStarterTemplate() {
  const sampleData = [
    {
      'Name': 'ئارام مەحمود عەلی',
      'ID': '63450291130',
      'Phone Number': '07507965008',
      'Status': 'Not Done',
      'number file': '2',
      'date': '',
      'name of recive': '',
      'جۆری دۆسیە': 'فایلی زەرد'
    },
    {
      'Name': 'کاروان عەزیز',
      'ID': '63451337444',
      'Phone Number': '07504721818',
      'Status': 'Done',
      'number file': '7',
      'date': '2024-08-22',
      'name of recive': 'کاروان عەزیز',
      'جۆری دۆسیە': 'ئەوراق'
    }
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template');

  XLSX.writeFile(workbook, 'co2_file_19_template.xlsx');
}
