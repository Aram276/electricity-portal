/**
 * Kurdistan / Iraq Timezone Utility (Asia/Baghdad, UTC+3)
 * Performance-optimized with cached Intl.DateTimeFormat instances & single-pass digit conversion.
 */

const KURDISTAN_TIMEZONE = 'Asia/Baghdad';
const UTC_OFFSET_MS = 3 * 60 * 60 * 1000; // UTC+3

// Cache expensive Intl.DateTimeFormat instances once at module load
let fmt24Min = null;
let fmt24Sec = null;
let fmt12Min = null;
let fmt12Sec = null;

try {
  fmt24Min = new Intl.DateTimeFormat('en-GB', {
    timeZone: KURDISTAN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  fmt24Sec = new Intl.DateTimeFormat('en-GB', {
    timeZone: KURDISTAN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  fmt12Min = new Intl.DateTimeFormat('en-US', {
    timeZone: KURDISTAN_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  fmt12Sec = new Intl.DateTimeFormat('en-US', {
    timeZone: KURDISTAN_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
} catch (e) {}

function toDate(input) {
  if (!input) return new Date();
  if (input instanceof Date) return isNaN(input.getTime()) ? new Date() : input;
  if (typeof input === 'number') return new Date(input);
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}

export function getKurdistanDateTime(includeSeconds = false, dateInput = null) {
  const d = dateInput ? toDate(dateInput) : new Date();
  const formatter = includeSeconds ? fmt24Sec : fmt24Min;
  if (formatter) {
    try {
      const parts = formatter.formatToParts(d);
      let year = '0000', month = '00', day = '00', hour = '00', minute = '00', second = '00';
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.type === 'year') year = p.value;
        else if (p.type === 'month') month = p.value;
        else if (p.type === 'day') day = p.value;
        else if (p.type === 'hour') hour = p.value;
        else if (p.type === 'minute') minute = p.value;
        else if (p.type === 'second') second = p.value;
      }
      return includeSeconds
        ? `${year}-${month}-${day} ${hour}:${minute}:${second}`
        : `${year}-${month}-${day} ${hour}:${minute}`;
    } catch (e) {}
  }
  const local = new Date(d.getTime() + UTC_OFFSET_MS);
  const iso = local.toISOString().replace('T', ' ');
  return includeSeconds ? iso.slice(0, 19) : iso.slice(0, 16);
}

export function getKurdistanDate(dateInput = null) {
  return getKurdistanDateTime(false, dateInput).slice(0, 10);
}

export function getKurdistanTime(includeSeconds = false, dateInput = null) {
  const full = getKurdistanDateTime(includeSeconds, dateInput);
  return includeSeconds ? full.slice(11, 19) : full.slice(11, 16);
}

export function getKurdistanTime12(includeSeconds = false, dateInput = null) {
  const d = dateInput ? toDate(dateInput) : new Date();
  const formatter = includeSeconds ? fmt12Sec : fmt12Min;
  if (formatter) {
    try {
      return formatter.format(d);
    } catch (e) {}
  }
  const full = getKurdistanTime(includeSeconds, dateInput);
  let hour = parseInt(full.slice(0, 2), 10);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  const padHour = String(hour).padStart(2, '0');
  return `${padHour}:${full.slice(3)} ${ampm}`;
}

export function formatKurdistanDateTime(dateInput, includeSeconds = false) {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (trimmed.includes('T') || trimmed.endsWith('Z')) {
      return getKurdistanDateTime(includeSeconds, trimmed);
    }
    if (trimmed.length === 16 && includeSeconds) {
      return `${trimmed}:00`;
    }
    if (trimmed.length > 16 && !includeSeconds) {
      return trimmed.slice(0, 16);
    }
    return trimmed;
  }
  return getKurdistanDateTime(includeSeconds, dateInput);
}

export function formatKurdistanDate(dateInput) {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (trimmed.length >= 10 && !trimmed.includes('T')) {
      return trimmed.slice(0, 10);
    }
  }
  return getKurdistanDate(dateInput);
}

export const getLocalTimestamp = getKurdistanDateTime;

// Single precompiled regex for Arabic-Indic (٠-٩) and Extended Arabic-Indic / Persian (۰-۹) digits
const NON_LATIN_DIGITS_RE = /[\u0660-\u0669\u06F0-\u06F9]/g;

export function toLatinDigits(str) {
  if (!str && str !== 0) return '';
  const s = String(str);
  // Fast-path: skip regex completely if no Arabic/Persian digit is present
  if (!NON_LATIN_DIGITS_RE.test(s)) return s;
  NON_LATIN_DIGITS_RE.lastIndex = 0;
  return s.replace(NON_LATIN_DIGITS_RE, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}
