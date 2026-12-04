const JALALI_EPOCH_UTC_MS = Date.UTC(1964, 2, 21); // 1343-01-01 AP === 1964-03-21 CE
const JALALI_EPOCH_YEAR = 1343;
const JALALI_LEAP_MOD_33 = new Set([1, 5, 9, 13, 17, 22, 26, 30]);

export type JalaliDatePreset =
  | 'today'
  | 'current_month'
  | 'last_30_days'
  | 'last_90_days'
  | 'current_year';

export interface JalaliDateParts {
  jy: number;
  jm: number;
  jd: number;
}

export function normalizeDigitsToAscii(input: string): string {
  return input
    .replace(/[\u06F0-\u06F9]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x06f0 + 48),
    )
    .replace(/[\u0660-\u0669]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x0660 + 48),
    );
}

export function isJalaliLeapYear(jy: number): boolean {
  if (!Number.isInteger(jy)) {
    return false;
  }
  const mod = ((jy % 33) + 33) % 33;
  return JALALI_LEAP_MOD_33.has(mod);
}

export function getJalaliMonthDays(jy: number, jm: number): number {
  if (jm < 1 || jm > 12 || !Number.isInteger(jm)) {
    return 0;
  }
  if (jm <= 6) {
    return 31;
  }
  if (jm <= 11) {
    return 30;
  }
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function isValidJalaliParts(jy: number, jm: number, jd: number): boolean {
  if (
    !Number.isInteger(jy) ||
    !Number.isInteger(jm) ||
    !Number.isInteger(jd) ||
    jy < 1300 ||
    jy > 1500
  ) {
    return false;
  }
  const maxDay = getJalaliMonthDays(jy, jm);
  return maxDay > 0 && jd >= 1 && jd <= maxDay;
}

export function parseJalaliDateString(input: string): JalaliDateParts | null {
  const normalized = normalizeDigitsToAscii(input.trim()).replace(/\//g, '-');
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
  if (!match) {
    return null;
  }
  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (!isValidJalaliParts(jy, jm, jd)) {
    return null;
  }
  return {jy, jm, jd};
}

export function formatJalaliParts(
  jy: number,
  jm: number,
  jd: number,
  separator: '-' | '/' = '-',
): string {
  return [
    String(jy).padStart(4, '0'),
    String(jm).padStart(2, '0'),
    String(jd).padStart(2, '0'),
  ].join(separator);
}

function jalaliDaysBeforeYear(jy: number): number {
  let days = 0;
  if (jy >= JALALI_EPOCH_YEAR) {
    for (let y = JALALI_EPOCH_YEAR; y < jy; y += 1) {
      days += isJalaliLeapYear(y) ? 366 : 365;
    }
  } else {
    for (let y = jy; y < JALALI_EPOCH_YEAR; y += 1) {
      days -= isJalaliLeapYear(y) ? 366 : 365;
    }
  }
  return days;
}

export function jalaliPartsToUtcMs(parts: JalaliDateParts): number {
  if (!isValidJalaliParts(parts.jy, parts.jm, parts.jd)) {
    throw new Error('INVALID_JALALI_DATE');
  }
  const dayInYear =
    (parts.jm <= 7
      ? (parts.jm - 1) * 31
      : 186 + (parts.jm - 7) * 30) +
    (parts.jd - 1);
  const totalOffsetDays = jalaliDaysBeforeYear(parts.jy) + dayInYear;
  return JALALI_EPOCH_UTC_MS + totalOffsetDays * 86_400_000;
}

export function jalaliToGregorianIso(jalaliInput: string): string {
  const parsed = parseJalaliDateString(jalaliInput);
  if (!parsed) {
    throw new Error(`Invalid Jalali date: ${jalaliInput}`);
  }
  const utcMs = jalaliPartsToUtcMs(parsed);
  return new Date(utcMs).toISOString().slice(0, 10);
}

export function gregorianIsoToJalaliParts(isoDate: string): JalaliDateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const utcMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  let remainingDays = Math.floor((utcMs - JALALI_EPOCH_UTC_MS) / 86_400_000);

  let jy = JALALI_EPOCH_YEAR;
  if (remainingDays >= 0) {
    while (true) {
      const yearLen = isJalaliLeapYear(jy) ? 366 : 365;
      if (remainingDays < yearLen) {
        break;
      }
      remainingDays -= yearLen;
      jy += 1;
    }
  } else {
    while (remainingDays < 0) {
      jy -= 1;
      remainingDays += isJalaliLeapYear(jy) ? 366 : 365;
    }
  }

  let jm = 1;
  while (jm <= 12) {
    const monthLen = getJalaliMonthDays(jy, jm);
    if (remainingDays < monthLen) {
      break;
    }
    remainingDays -= monthLen;
    jm += 1;
  }

  return {jy, jm, jd: remainingDays + 1};
}

export function gregorianIsoToJalali(
  isoDate: string,
  separator: '-' | '/' = '-',
): string {
  const parts = gregorianIsoToJalaliParts(isoDate);
  return formatJalaliParts(parts.jy, parts.jm, parts.jd, separator);
}

export function formatJalaliNumeric(isoOrDate: Date | string): string {
  const iso =
    isoOrDate instanceof Date
      ? toIsoDateString(isoOrDate)
      : isoOrDate.slice(0, 10);
  try {
    const {jy, jm, jd} = gregorianIsoToJalaliParts(iso);
    const ascii = formatJalaliParts(jy, jm, jd, '/');
    return ascii.replace(/[0-9]/g, (d) =>
      String.fromCharCode(0x06f0 + Number(d)),
    );
  } catch {
    return '';
  }
}

export function getJalaliDatePresetRange(
  preset: JalaliDatePreset,
  referenceDate: Date = new Date(),
): {
  jalaliFrom: string;
  jalaliTo: string;
  fromDate: string;
  toDate: string;
} {
  const todayIso = toIsoDateString(referenceDate);
  const todayJalali = gregorianIsoToJalaliParts(todayIso);
  const jalaliTo = formatJalaliParts(
    todayJalali.jy,
    todayJalali.jm,
    todayJalali.jd,
    '-',
  );

  if (preset === 'today') {
    return {
      jalaliFrom: jalaliTo,
      jalaliTo,
      fromDate: todayIso,
      toDate: todayIso,
    };
  }

  if (preset === 'current_month') {
    const jalaliFrom = formatJalaliParts(todayJalali.jy, todayJalali.jm, 1, '-');
    return {
      jalaliFrom,
      jalaliTo,
      fromDate: jalaliToGregorianIso(jalaliFrom),
      toDate: todayIso,
    };
  }

  if (preset === 'last_30_days') {
    const startIso = toIsoDateString(addDays(referenceDate, -29));
    return {
      jalaliFrom: gregorianIsoToJalali(startIso, '-'),
      jalaliTo,
      fromDate: startIso,
      toDate: todayIso,
    };
  }

  if (preset === 'last_90_days') {
    const startIso = toIsoDateString(addDays(referenceDate, -89));
    return {
      jalaliFrom: gregorianIsoToJalali(startIso, '-'),
      jalaliTo,
      fromDate: startIso,
      toDate: todayIso,
    };
  }

  // current_year
  const jalaliFrom = formatJalaliParts(todayJalali.jy, 1, 1, '-');
  return {
    jalaliFrom,
    jalaliTo,
    fromDate: jalaliToGregorianIso(jalaliFrom),
    toDate: todayIso,
  };
}

export function formatJalaliDate(
  input: Date | string | number,
  variant: 'long' | 'short' | 'weekday' = 'long',
): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const options: Intl.DateTimeFormatOptions =
    variant === 'short'
      ? {year: 'numeric', month: '2-digit', day: '2-digit'}
      : variant === 'weekday'
        ? {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'}
        : {year: 'numeric', month: 'long', day: 'numeric'};

  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', options).format(date);
  } catch {
    return new Intl.DateTimeFormat('fa-IR', options).format(date);
  }
}

export function addDays(baseDate: Date, offsetDays: number): Date {
  const next = new Date(baseDate);
  next.setDate(next.getDate() + offsetDays);
  return next;
}

export function toIsoDateString(input: Date = new Date()): string {
  const year = input.getFullYear();
  const month = String(input.getMonth() + 1).padStart(2, '0');
  const day = String(input.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultWeekRange(): {
  weekStartDate: string;
  weekEndDate: string;
} {
  const today = new Date();
  // Iran academic week starts Saturday (getDay() === 6)
  const day = today.getDay();
  const diffToSaturday = day === 6 ? 0 : -(day + 1);
  const start = addDays(today, diffToSaturday);
  const end = addDays(start, 6);
  return {
    weekStartDate: toIsoDateString(start),
    weekEndDate: toIsoDateString(end),
  };
}
