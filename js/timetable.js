// Class timetable logic: pure functions (no DOM, no storage), unit tested.
//
// A class is { id, subject, code, kind, day (0 = Sunday … 6 = Saturday),
// start ('HH:MM'), end ('HH:MM'), room, lecturer, color, createdAt }.
// Times are the phone's local time (Malaysia), dates are 'YYYY-MM-DD'.

export const CLASS_KINDS = ['lecture', 'tutorial', 'lab', 'other'];
// Only colours from the app palette (and their soft tints).
export const CLASS_COLORS = ['teal', 'yellow', 'pink', 'mint', 'cream', 'blush'];
export const REMINDER_CHOICES = [5, 10, 15, 30, 60];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isTime = (v) => typeof v === 'string' && TIME_RE.test(v);
export const toMin = (hhmm) => (isTime(hhmm) ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : NaN);
export const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const isIsoTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** One class in a known-good shape (or null when unusable). */
export function sanitizeClass(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const subject = clip(raw.subject, 100);
  const day = Number(raw.day);
  if (!subject || !Number.isInteger(day) || day < 0 || day > 6) return null;
  if (!isTime(raw.start) || !isTime(raw.end) || toMin(raw.end) <= toMin(raw.start)) return null;
  return {
    id: String(raw.id).slice(0, 40),
    subject,
    code: clip(raw.code, 30),
    kind: CLASS_KINDS.includes(raw.kind) ? raw.kind : 'lecture',
    day,
    start: raw.start,
    end: raw.end,
    room: clip(raw.room, 100),
    lecturer: clip(raw.lecturer, 100),
    color: CLASS_COLORS.includes(raw.color) ? raw.color : 'teal',
    createdAt: isIsoTime(raw.createdAt) ? new Date(raw.createdAt).toISOString() : new Date(0).toISOString(),
  };
}

const byTime = (a, b) => toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end) || a.subject.localeCompare(b.subject);

/** Classes on a weekday, earliest first. */
export function classesOn(classes, weekday) {
  return (classes || []).filter((c) => c.day === weekday).sort(byTime);
}

/** Weekdays to show: Monday–Friday always, plus Saturday / Sunday when they have classes. */
export function shownDays(classes) {
  return WEEK_ORDER.filter((d) => (d >= 1 && d <= 5) || (classes || []).some((c) => c.day === d));
}

/** Other classes on the same day whose time overlaps [start, end). */
export function findOverlaps(classes, { id, day, start, end }) {
  const s = toMin(start), e = toMin(end);
  return (classes || []).filter((c) => c.id !== id && c.day === day && toMin(c.start) < e && s < toMin(c.end)).sort(byTime);
}

/** Colour for a new class: the colour already used for the same subject, else the least used one. */
export function suggestColor(classes, subject = '') {
  const same = (classes || []).find((c) => subject && c.subject.toLowerCase() === subject.trim().toLowerCase());
  if (same) return same.color;
  const used = new Map(CLASS_COLORS.map((c) => [c, 0]));
  for (const c of classes || []) used.set(c.color, (used.get(c.color) || 0) + 1);
  return [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
}

/** First and last hour shown on the week grid (whole hours, 08:00–17:00 when empty). */
export function gridRange(classes) {
  if (!classes || !classes.length) return { from: 8 * 60, to: 17 * 60 };
  const from = Math.floor(Math.min(...classes.map((c) => toMin(c.start))) / 60) * 60;
  const to = Math.ceil(Math.max(...classes.map((c) => toMin(c.end))) / 60) * 60;
  return { from: Math.min(from, 8 * 60), to: Math.max(to, from + 4 * 60) };
}

/* ---------------- dates ---------------- */
const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date of a Date object. */
export const isoLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateAt = (iso, hhmm) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)), 0, 0);
};
const addDaysIso = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
};
const weekdayOf = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/**
 * Is there class on this date? Outside the semester dates (when set) and on
 * public holidays / semester breaks (isOff) there is none.
 */
export function isClassDate(date, { startDate = '', endDate = '', isOff = () => false } = {}) {
  if (startDate && date < startDate) return false;
  if (endDate && date > endDate) return false;
  return !isOff(date);
}

/**
 * Status of each class today: done | now | next | later. Returns [] on days without class.
 */
export function todaysClasses(classes, now, opts = {}) {
  const date = isoLocal(now);
  if (!isClassDate(date, opts)) return [];
  const mins = now.getHours() * 60 + now.getMinutes();
  let nextGiven = false;
  return classesOn(classes, now.getDay()).map((c) => {
    let status = 'later';
    if (toMin(c.end) <= mins) status = 'done';
    else if (toMin(c.start) <= mins) status = 'now';
    else if (!nextGiven) { status = 'next'; nextGiven = true; }
    return { cls: c, status, minsToStart: toMin(c.start) - mins };
  });
}

/**
 * Reminders due within `horizonMs`: one per class that has not started yet,
 * at `before` minutes before it starts. A reminder whose time has already
 * passed is still returned while its class has not started (late catch-up).
 */
export function planReminders(classes, now, { before = 10, startDate = '', endDate = '', isOff = () => false, horizonMs = 24 * 3600e3 } = {}) {
  const out = [];
  const today = isoLocal(now);
  for (let i = 0; i <= 1; i++) {
    const date = addDaysIso(today, i);
    if (!isClassDate(date, { startDate, endDate, isOff })) continue;
    for (const c of classesOn(classes, weekdayOf(date))) {
      const startAt = dateAt(date, c.start).getTime();
      const remindAt = startAt - before * 60e3;
      if (startAt <= now.getTime() || remindAt > now.getTime() + horizonMs) continue;
      out.push({ key: `${date}|${c.id}|${c.start}`, date, cls: c, startAt, remindAt });
    }
  }
  return out.sort((a, b) => a.remindAt - b.remindAt);
}

/* ---------------- calendar file (.ics) ---------------- */
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (iso) => iso.replace(/-/g, '');
const icsLocal = (iso, hhmm) => `${icsDate(iso)}T${hhmm.replace(':', '')}00`;
const icsStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Fold long lines at 75 bytes (RFC 5545), never inside a UTF-8 character. */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { parts.push(cur); cur = ''; bytes = 0; limit = 74; } // continuation lines start with a space
    cur += ch;
    bytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/**
 * A calendar file with one weekly repeating event per class from the first
 * class date to the end of the semester. Holidays / breaks are left out
 * (EXDATE) and each event has an alarm `before` minutes earlier, so the
 * phone's own calendar app reminds the user even when this app is closed.
 * Times are "floating" (the phone's local time).
 */
export function buildICS(classes, { startDate, endDate, isOff = () => false, before = 10, calName = 'Timetable', kindLabel = (k) => k, now = new Date() }) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Misi Intern//Timetable//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(calName)}`];
  let events = 0;
  for (const c of [...(classes || [])].sort((a, b) => a.day - b.day || byTime(a, b))) {
    let first = startDate;
    while (weekdayOf(first) !== c.day) first = addDaysIso(first, 1);
    if (first > endDate) continue;
    const skipped = [];
    for (let d = first; d <= endDate; d = addDaysIso(d, 7)) if (isOff(d)) skipped.push(icsLocal(d, c.start));
    const title = c.code ? `${c.subject} (${c.code})` : c.subject;
    lines.push('BEGIN:VEVENT', `UID:${c.id}-${icsDate(startDate)}@misi-intern`, `DTSTAMP:${icsStamp(now)}`,
      `DTSTART:${icsLocal(first, c.start)}`, `DTEND:${icsLocal(first, c.end)}`, `RRULE:FREQ=WEEKLY;UNTIL=${icsDate(endDate)}T235959`);
    if (skipped.length) lines.push(`EXDATE:${skipped.join(',')}`);
    lines.push(`SUMMARY:${icsText(title)}`);
    if (c.room) lines.push(`LOCATION:${icsText(c.room)}`);
    lines.push(`DESCRIPTION:${icsText([kindLabel(c.kind), c.lecturer].filter(Boolean).join(' · '))}`);
    if (before > 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:-PT${before}M`, 'END:VALARM');
    lines.push('END:VEVENT');
    events++;
  }
  lines.push('END:VCALENDAR');
  return { ics: lines.map(foldLine).join('\r\n') + '\r\n', events };
}
