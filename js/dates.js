// Pure date helpers. Every date in the app is an ISO "YYYY-MM-DD" string.
// Arithmetic is done on UTC midnights so daylight-saving and timezone offsets
// can never shift a day; "today" is read from the user's LOCAL calendar.

import { getLang } from './i18n.js';

const DAY_MS = 86400000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const MONTHS_MS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
export const MONTHS_MS_LONG = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
// Index = JS weekday (0 = Sunday).
export const DAYS_MS = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
export const DAYS_MS_SHORT = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
export const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_EN_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAYS_EN_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Names in the current interface language (m = 1-12, wd = JS weekday).
const en = () => getLang() === 'en';
export const monthShort = (m) => (en() ? MONTHS_EN : MONTHS_MS)[m - 1];
export const monthLong = (m) => (en() ? MONTHS_EN_LONG : MONTHS_MS_LONG)[m - 1];
export const dayName = (wd) => (en() ? DAYS_EN : DAYS_MS)[wd];
export const dayShort = (wd) => (en() ? DAYS_EN_SHORT : DAYS_MS_SHORT)[wd];

/** True when s is a real calendar date (rejects 2026-02-30, 2027-02-29, etc.). */
export function isValidISO(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** month is 1-12 */
export function daysInMonth(y, month) {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function parts(iso) {
  const m = ISO_RE.exec(iso);
  return { y: +m[1], m: +m[2], d: +m[3] };
}

/** Day number since epoch (integer), timezone-proof. */
export function toDayNum(iso) {
  const { y, m, d } = parts(iso);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromDayNum(n) {
  const dt = new Date(n * DAY_MS);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function pad(n) {
  return String(n).padStart(2, '0');
}

export function addDays(iso, n) {
  return fromDayNum(toDayNum(iso) + n);
}

/** Whole days from a to b (b - a). */
export function diffDays(a, b) {
  return toDayNum(b) - toDayNum(a);
}

/** 0 = Sunday ... 6 = Saturday (1970-01-01 was a Thursday). */
export function weekday(iso) {
  return (((toDayNum(iso) + 4) % 7) + 7) % 7;
}

export function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0; // ISO strings sort lexically
}

/** Local "today" as ISO; accepts an override for tests. */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Iterate every date from start to end inclusive. */
export function* eachDay(start, end) {
  const a = toDayNum(start), b = toDayNum(end);
  for (let n = a; n <= b; n++) yield fromDayNum(n);
}

/** Monday-based start of the week containing iso. */
export function startOfWeek(iso, weekStartsOn = 1) {
  const wd = weekday(iso);
  return addDays(iso, -((wd - weekStartsOn + 7) % 7));
}

export function formatShort(iso) {
  // "30 Nov 2026"
  const { y, m, d } = parts(iso);
  return `${d} ${monthShort(m)} ${y}`;
}

export function formatDayMonth(iso) {
  const { m, d } = parts(iso);
  return `${d} ${monthShort(m)}`;
}

export function formatLong(iso) {
  const { y, m, d } = parts(iso);
  return `${dayName(weekday(iso))}, ${d} ${monthLong(m)} ${y}`;
}

export function monthKey(iso) {
  return iso.slice(0, 7);
}
