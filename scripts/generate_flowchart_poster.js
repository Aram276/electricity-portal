import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer';
import xlsx from 'xlsx';

// 1. Read and convert logo to base64
const logoPath = 'C:/Prject/ubereats-clone-main/public/runaki-logo.png';
const logoBase64 = fs.existsSync(logoPath)
  ? `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`
  : '';

// Kurdish Numerals Converter
function toKurdishNum(n) {
  const kNums = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(n).replace(/[0-9]/g, d => kNums[d]);
}

// Unified Official Government Colors (Dignified Government Navy & Slate - NO RAINBOW)
const GOV_THEME = {
  primary: '#1e40af',      // Deep Official Royal Navy
  primaryLight: '#eff6ff', // Soft Blue Tint
  primaryBorder: '#bfdbfe',// Soft Border
  neutralBorder: '#cbd5e1',// Slate Border
  cardBg: '#ffffff',
  outcomeBg: '#f8fafc',
  outcomeBorder: '#cbd5e1',
  outcomeTitle: '#1e40af'
};

// 9 Official Workflows extracted directly from Excel (Book1(AutoRecovered).xlsx)
// Completely clean: No "بەڵگەنامە", No "مەرجی سەرەکی", No "پێویستی"
const WORKFLOWS = [
  {
    id: 1,
    title: 'هاوبەشی نوێ',
    categoryBadge: 'بەستنی پێوەری نوێ',
    steps: [
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٠', name: 'فایل کردنەوە' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٦', name: 'گرێبەست' },
      { room: 'ژووری ١٢', name: 'خەزنەی ڕسوومات' },
      { room: 'ژووری ١٦', name: 'پەسەندکردنی گرێبەست' },
      { room: 'ژووری ١٨', name: 'تەکنیک' }
    ],
    resultNote: 'بەستنی پێوەری زیرەک و کارابوونی کارەبای ٢٤ کاتژمێری'
  },
  {
    id: 2,
    title: 'ناو گۆڕین',
    categoryBadge: 'گواستنەوەی خاوەندارێتی',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ٤', name: 'خەزنەی مامەڵات' },
      { room: 'ژووری ١٢', name: 'ڕسوومات' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'نوێبوونەوەی فەرمی ناوی هاوبەش لە سەرجەم سیستەمەکان'
  },
  {
    id: 3,
    title: 'پێوەر گۆڕین',
    categoryBadge: 'چاکسازی و گۆڕینی پێوەر',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١٨', name: 'تەکنیک' }
    ],
    resultNote: 'بەستنی پێوەری نوێ لەلایەن تیمی تەکنیک و نوێکردنەوە لە سیستەم'
  },
  {
    id: 4,
    title: 'بڕینی کۆتایی',
    categoryBadge: 'هەڵوەشاندنەوەی هاوبەشی',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ٤', name: 'خەزنەی مامەڵات' },
      { room: 'ژووری ١٢', name: 'ڕسوومات' },
      { room: 'ژووری ٢٨', name: 'هاوبەشی ماڵان' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'داخستنی فەرمی ئەژمار لە سیستەم و لێکردنەوەی پێوەر'
  },
  {
    id: 5,
    title: 'جۆر گۆڕین (پۆل)',
    categoryBadge: 'گۆڕینی پۆلی بەکارهێنان',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ٤', name: 'خەزنەی مامەڵات' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'گۆڕینی پۆل بۆ (ماڵان / بازرگانی / پیشەسازی / کشتوکاڵی)'
  },
  {
    id: 6,
    title: 'ڕێکخستنەوەی پارە',
    categoryBadge: 'Rebilling - إلغاء مبلغ',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١٨', name: 'تەکنیک' }
    ],
    resultNote: 'ڕاستکردنەوەی بڕی پسووڵە و لێبڕینی بڕی پارەی زیادە'
  },
  {
    id: 7,
    title: 'گەڕانەوەی تەزوو',
    categoryBadge: 'بەستنەوە و چالاککردنەوە',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ٤', name: 'خەزنەی مامەڵات' },
      { room: 'ژووری ١٢', name: 'ڕسوومات' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'کردنەوەی کارەبا لە سیستەمی مەرکەزی و گەڕانەوەی ٢٤ کاتژمێری'
  },
  {
    id: 8,
    title: 'وزەی خۆر',
    categoryBadge: 'پێوەری دووسەرە (Net-Metering)',
    steps: [
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ٧', name: 'خوێندنەوە و دابەشکردن' },
      { room: 'ژووری ٢٤', name: 'ڕاپۆرتی زیرەک' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'دابەشکردن', name: 'بەڕێوەبەرایەتی دابەشکردن' },
      { room: 'گشتی', name: 'بەڕێوەبەرایەتی گشتی' },
      { room: 'ژووری ١٧', name: 'دووبارە پاکانە' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'بەستنی پێوەری Net-Metering و بەستنەوە بە تۆڕی نیشتمانی'
  },
  {
    id: 9,
    title: 'بڕینی کاتی',
    categoryBadge: 'ڕاگرتنی کاتی بەکارهێنان',
    steps: [
      { room: 'دەستپێک', name: 'نووسینی عەریزە' },
      { room: 'ژووری ٢٣', name: 'بەڕێوەبەر' },
      { room: 'ژووری ١١', name: 'هۆبەی خزمەتگوزاری' },
      { room: 'ژووری ١٧', name: 'پاکانە' },
      { room: 'ژووری ٤', name: 'خەزنەی مامەڵات' },
      { room: 'ژووری ١٢', name: 'ڕسوومات' },
      { room: 'ژووری ٢٨', name: 'هاوبەشی ماڵان' },
      { room: 'ژووری ٣', name: 'وردبینی' },
      { room: 'ژووری ٨', name: 'سکان' },
      { room: 'ژووری ١٥', name: 'بەڕێوەبردنی ئەژمار' }
    ],
    resultNote: 'ڕاگرتنی هەژمارکردنی پارە تا کاتی داواکاری گەڕاندنەوە'
  }
];

// Generate Light Luxury HTML
function buildLightPosterHTML() {
  return `<!DOCTYPE html>
<html lang="ku" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>نەخشەی پرۆسەی کاروباری هاوبەشان | پڕۆژەی نیشتمانیی ڕووناکی</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap');

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      font-feature-settings: "kern" 1, "liga" 1, "calt" 1;
    }

    @page {
      size: 420mm 297mm; /* Standard ISO A3 Landscape */
      margin: 0;
    }

    body {
      width: 420mm;
      height: 297mm;
      max-width: 420mm;
      max-height: 297mm;
      overflow: hidden;
      font-family: 'Vazirmatn', 'Segoe UI', Tahoma, Arial, sans-serif;
      background-color: #f8fafc;
      color: #0f172a;
      position: relative;
      direction: rtl;
      text-align: right;
    }

    .poster-container {
      width: 420mm;
      height: 297mm;
      padding: 6mm 8mm 7mm 8mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      background: 
        radial-gradient(ellipse at 50% 0%, rgba(245, 158, 11, 0.08) 0%, transparent 60%),
        radial-gradient(ellipse at 10% 100%, rgba(30, 64, 175, 0.04) 0%, transparent 50%),
        linear-gradient(180deg, #ffffff 0%, #f8fafc 40%, #f1f5f9 100%);
    }

    /* Elegant Subtle Border Frame */
    .outer-frame {
      position: absolute;
      inset: 3mm;
      border: 1.5px solid #cbd5e1;
      border-radius: 4mm;
      pointer-events: none;
      z-index: 2;
      box-shadow: 0 0 20px rgba(0, 0, 0, 0.04);
    }
    .outer-frame::before {
      content: '';
      position: absolute;
      inset: 1.5mm;
      border: 1px dashed rgba(245, 158, 11, 0.4);
      border-radius: 3mm;
      pointer-events: none;
    }

    .content-layer {
      position: relative;
      z-index: 10;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }

    /* ============================================================== */
    /* 1. HEADER SECTION (CLEAN & DIGNIFIED)                          */
    /* ============================================================== */
    .header-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 3mm 6mm;
      background: #ffffff;
      border: 1.5px solid #fbbf24;
      border-radius: 3.5mm;
      box-shadow: 0 4px 15px rgba(245, 158, 11, 0.12), 0 1px 3px rgba(0, 0, 0, 0.05);
      margin-bottom: 2.8mm;
    }

    .header-right {
      display: flex;
      align-items: center;
      gap: 3.5mm;
    }
    .logo-img {
      height: 18mm;
      width: auto;
      object-fit: contain;
      filter: drop-shadow(0 2px 8px rgba(245, 158, 11, 0.35));
    }

    .header-titles {
      display: flex;
      flex-direction: column;
      gap: 0.6mm;
    }
    .header-titles h1 {
      font-size: 7.2mm;
      font-weight: 900;
      line-height: 1.15;
      color: #0f172a;
    }
    .header-titles h1 .gold-highlight {
      color: #d97706;
    }
    .header-titles .sub-title {
      font-size: 3.1mm;
      font-weight: 600;
      color: #475569;
      display: flex;
      align-items: center;
      gap: 2.5mm;
    }
    .badge-gold {
      background: #fffbeb;
      color: #b45309;
      border: 1px solid #fde68a;
      padding: 0.5mm 2.2mm;
      border-radius: 1.8mm;
      font-size: 2.7mm;
      font-weight: 800;
    }

    .header-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1mm;
      text-align: center;
    }
    .gov-badge {
      display: inline-flex;
      align-items: center;
      gap: 1.8mm;
      font-size: 2.9mm;
      font-weight: 700;
      color: #334155;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      padding: 0.8mm 3.5mm;
      border-radius: 2.5mm;
    }
    .directorate-title {
      font-size: 4mm;
      font-weight: 900;
      color: #b45309;
    }

    .header-left {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 1mm;
    }
    .hours-pill {
      display: inline-flex;
      align-items: center;
      gap: 1.8mm;
      padding: 1mm 3.2mm;
      border-radius: 2.5mm;
      background: #ecfdf5;
      border: 1.2px solid #a7f3d0;
      color: #047857;
      font-size: 3mm;
      font-weight: 800;
      box-shadow: 0 1px 4px rgba(16, 185, 129, 0.15);
    }
    .official-seal {
      font-size: 2.6mm;
      color: #64748b;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 1.2mm;
    }

    /* ============================================================== */
    /* 2. NINE FLOW COLUMNS (BALANCED HEIGHT & ELEGANT BOTTOM MARGIN)  */
    /* ============================================================== */
    .columns-grid {
      display: grid;
      grid-template-columns: repeat(9, 1fr);
      gap: 2.5mm;
      height: 216mm;
      max-height: 216mm;
      margin-bottom: 2mm;
    }

    .flow-column {
      display: flex;
      flex-direction: column;
      background: #ffffff;
      border-radius: 3mm;
      border: 1.4px solid #cbd5e1;
      padding: 2mm 1.6mm 2.2mm 1.6mm;
      box-shadow: 0 2px 7px rgba(0, 0, 0, 0.04);
      position: relative;
      overflow: hidden;
      justify-content: space-between;
      height: 100%;
    }
    
    /* Unified official deep blue top bar across all columns */
    .flow-column::before {
      content: '';
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 4.5px;
      background: ${GOV_THEME.primary};
    }

    /* Column Header: Just Title & Unified Category Tag */
    .col-header {
      text-align: center;
      padding-top: 1mm;
      padding-bottom: 1.8mm;
      margin-bottom: 1.4mm;
      border-bottom: 1.2px solid #f1f5f9;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1mm;
      shrink: 0;
      width: 100%;
    }

    .col-title {
      font-size: 3.8mm;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.15;
      width: 100%;
      text-align: center;
    }

    .col-category-tag {
      font-size: 2.15mm;
      font-weight: 700;
      color: ${GOV_THEME.primary};
      background: ${GOV_THEME.primaryLight};
      border: 1px solid ${GOV_THEME.primaryBorder};
      padding: 0.5mm 1.8mm;
      border-radius: 1.6mm;
      width: 100%;
      text-align: center;
      line-height: 1.25;
      white-space: normal;
      word-break: break-word;
    }

    /* Steps List Container */
    .steps-list {
      display: flex;
      flex-direction: column;
      gap: 0.75mm;
      justify-content: flex-start;
      flex: 1;
    }

    /* Natural spacing adjustment for shorter workflows */
    .flow-column[data-steps-count="4"] .steps-list,
    .flow-column[data-steps-count="3"] .steps-list {
      gap: 2.5mm;
    }
    .flow-column[data-steps-count="4"] .step-card,
    .flow-column[data-steps-count="3"] .step-card {
      min-height: 14.5mm;
      padding: 1.8mm 1.8mm;
    }
    .flow-column[data-steps-count="4"] .step-arrow,
    .flow-column[data-steps-count="3"] .step-arrow {
      height: 3mm;
    }

    .flow-column[data-steps-count="6"] .steps-list {
      gap: 1.6mm;
    }
    .flow-column[data-steps-count="6"] .step-card {
      min-height: 13mm;
      padding: 1.4mm 1.6mm;
    }
    .flow-column[data-steps-count="6"] .step-arrow {
      height: 2.2mm;
    }

    /* Step Item & Card */
    .step-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: 100%;
    }

    .step-card {
      width: 100%;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 1.8mm;
      padding: 1.1mm 1.5mm;
      display: flex;
      align-items: center;
      gap: 1.5mm;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
      position: relative;
    }

    .step-num-badge {
      width: 4.4mm;
      height: 4.4mm;
      border-radius: 50%;
      background: #ffffff;
      color: ${GOV_THEME.primary};
      font-size: 2.2mm;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      shrink: 0;
      border: 1px solid #cbd5e1;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
    }

    .step-body {
      display: flex;
      flex-direction: column;
      overflow: hidden;
      flex: 1;
      min-width: 0;
    }

    .room-tag {
      font-size: 2.05mm;
      font-weight: 800;
      color: #b45309;
      line-height: 1;
    }
    .step-name {
      font-size: 2.4mm;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.25;
      margin-top: 0.25mm;
    }

    /* Downward Flow Arrow */
    .step-arrow {
      height: 1.8mm;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #94a3b8;
    }
    .step-arrow svg {
      width: 2.2mm;
      height: 2.2mm;
      stroke-width: 2.4;
    }

    /* Final Step Highlight (Clean & Official Green) */
    .step-card.final-step {
      background: #ecfdf5;
      border: 1.3px solid #10b981;
      box-shadow: 0 1px 5px rgba(16, 185, 129, 0.15);
    }
    .step-card.final-step .step-num-badge {
      background: #10b981;
      color: #ffffff;
      font-weight: 900;
      border: none;
    }
    .step-card.final-step .room-tag {
      color: #047857;
    }
    .step-card.final-step .step-name {
      color: #064e3b;
      font-weight: 800;
    }

    /* ============================================================== */
    /* 3. SIMPLE UNIFIED OUTCOME CARDS (ELEVATED & CLEAN)             */
    /* ============================================================== */
    .col-outcome-card {
      margin-top: auto;
      background: ${GOV_THEME.outcomeBg};
      border: 1.2px solid ${GOV_THEME.outcomeBorder};
      border-radius: 1.8mm;
      padding: 1.4mm 1.8mm;
      font-size: 1.95mm;
      line-height: 1.25;
      color: #334155;
      text-align: center;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
    }
    .col-outcome-card .outcome-title {
      font-weight: 800;
      color: ${GOV_THEME.outcomeTitle};
      font-size: 2.1mm;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 1mm;
      margin-bottom: 0.4mm;
    }

    /* ============================================================== */
    /* 4. FOOTER SECTION (SPACIOUS & ELEGANT BOTTOM)                  */
    /* ============================================================== */
    .footer-bar {
      margin-top: 4mm;
      padding: 2.4mm 5.5mm;
      background: #ffffff;
      border: 1.2px solid #e2e8f0;
      border-radius: 2.8mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.03);
    }

    .footer-item-pill {
      display: inline-flex;
      align-items: center;
      gap: 1.5mm;
      padding: 0.7mm 2.4mm;
      border-radius: 1.6mm;
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #b45309;
      font-size: 2.6mm;
      font-weight: 800;
    }

    .footer-text {
      font-size: 2.6mm;
      font-weight: 700;
      color: #475569;
    }

    .footer-sub {
      font-size: 2.3mm;
      color: #64748b;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 2mm;
    }

    .footer-link {
      font-size: 2.5mm;
      font-weight: 800;
      color: #0284c7;
      display: flex;
      align-items: center;
      gap: 1.6mm;
    }
  </style>
</head>
<body>
  <div class="poster-container">
    <div class="outer-frame"></div>

    <div class="content-layer">
      <!-- 1. HEADER -->
      <header class="header-banner">
        <div class="header-right">
          ${logoBase64 ? `
            <div class="logo-container">
              <img src="${logoBase64}" class="logo-img" alt="ڕووناکی">
            </div>
          ` : ''}
          <div class="header-titles">
            <h1>نەخشەی پرۆسەی ڕێڕەوی <span class="gold-highlight">کاروباری هاوبەشان</span></h1>
            <div class="sub-title">
              <span class="badge-gold">پڕۆژەی نیشتمانیی ڕووناکی</span>
              <span>Customer Account Process Flowchart • بەشی خزمەتگوزاری هاوبەشان</span>
            </div>
          </div>
        </div>

        <div class="header-center">
          <div class="gov-badge">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
            حکومەتی هەرێمی کوردستان • وەزارەتی کارەبا
          </div>
          <div class="directorate-title">
            بەڕێوەبەرایەتی دابەشکردنی کارەبای هەولێر / فرۆشیاری وزە ٢
          </div>
        </div>

        <div class="header-left">
          <div class="hours-pill">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            کارەبای ٢٤ کاتژمێری
          </div>
          <div class="official-seal">
            ڕێبەری فەرمی ڕێڕەوی کارگێڕی بۆ هاووڵاتیان
          </div>
        </div>
      </header>

      <!-- 2. NINE FLOW COLUMNS (RAISED BOTTOM & BALANCED MIDDLE SPACING) -->
      <main class="columns-grid">
        ${WORKFLOWS.map((wf) => `
          <div class="flow-column" data-steps-count="${wf.steps.length}">
            <!-- Clean Header: Just Title & Unified Category Badge -->
            <div class="col-header">
              <div class="col-title">${wf.title}</div>
              <div class="col-category-tag">${wf.categoryBadge}</div>
            </div>

            <!-- Steps List -->
            <div class="steps-list">
              ${wf.steps.map((st, sIdx) => {
                const isFinal = sIdx === wf.steps.length - 1;
                return `
                  <div class="step-item">
                    <div class="step-card ${isFinal ? 'final-step' : ''}">
                      <div class="step-num-badge">${toKurdishNum(sIdx + 1)}</div>
                      <div class="step-body">
                        <span class="room-tag">${st.room}</span>
                        <span class="step-name" title="${st.name}">${st.name}</span>
                      </div>
                    </div>
                    ${!isFinal ? `
                      <div class="step-arrow">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                          <line x1="12" y1="5" x2="12" y2="19"></line>
                          <polyline points="19 12 12 19 5 12"></polyline>
                        </svg>
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>

            <!-- Simple & Clean Outcome Card at bottom -->
            <div class="col-outcome-card">
              <div class="outcome-title">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                ئەنجامی کۆتایی
              </div>
              <div>${wf.resultNote}</div>
            </div>
          </div>
        `).join('')}
      </main>

      <!-- 3. FOOTER -->
      <footer class="footer-bar">
        <div style="display: flex; align-items: center; gap: 4mm;">
          <div class="footer-item-pill">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            هێڵی گەرم: ۱۹۹۲
          </div>
          <span class="footer-text">بەڕێوەبەرایەتی دابەشکردنی کارەبای هەولێر / فرۆشیاری وزە ٢</span>
        </div>

        <div class="footer-sub">
          مافی لەبەرگرتنەوە و دیزاین پارێزراوە بۆ پڕۆژەی نیشتمانیی ڕووناکی © ${new Date().getFullYear()}
        </div>

        <div class="footer-link">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
          runaki.gov.krd
        </div>
      </footer>
    </div>
  </div>
</body>
</html>`;
}

// 2. Export HTML, PDF, and PNG
async function run() {
  console.log('Generating Flowchart Poster HTML (Balanced Height & Bottom Spacing)...');
  const htmlContent = buildLightPosterHTML();
  const htmlOutPath = path.resolve('C:/Prject/ubereats-clone-main/runaki-account-process-flowchart.html');
  fs.writeFileSync(htmlOutPath, htmlContent, 'utf8');
  console.log('Saved HTML to:', htmlOutPath);

  console.log('Launching Puppeteer for PDF & PNG rendering...');
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
  });

  const page = await browser.newPage();
  
  // Set High-DPI A3 Viewport (420mm x 297mm @ 150 DPI ~ 2480 x 1754 px)
  await page.setViewport({
    width: 2480,
    height: 1754,
    deviceScaleFactor: 1.5
  });

  await page.setContent(htmlContent, {
    waitUntil: 'networkidle0'
  });

  // Export PDF (exact A3 landscape)
  const pdfPath = path.resolve('C:/Prject/ubereats-clone-main/runaki-account-process-flowchart.pdf');
  await page.pdf({
    path: pdfPath,
    format: 'A3',
    landscape: true,
    printBackground: true,
    margin: { top: 0, right: 0, bottom: 0, left: 0 }
  });
  console.log('Generated PDF at:', pdfPath);

  // Export High-Res PNG
  const pngPath = path.resolve('C:/Prject/ubereats-clone-main/runaki-account-process-flowchart.png');
  await page.screenshot({
    path: pngPath,
    fullPage: false
  });
  console.log('Generated PNG at:', pngPath);

  // Copy PNG to Artifact directory for instant visual preview
  const artifactDir = path.resolve('C:/Users/LEDS GAMING/.gemini/antigravity/brain/4ed3a3ca-1935-4789-bcdd-f4b3ffd52478');
  if (fs.existsSync(artifactDir)) {
    fs.copyFileSync(pngPath, path.join(artifactDir, 'runaki-account-process-flowchart.png'));
    console.log('Copied PNG to artifact directory');
  }

  await browser.close();
  console.log('SUCCESS: All files generated flawlessly!');
}

run().catch(err => {
  console.error('ERROR during generation:', err);
  process.exit(1);
});
