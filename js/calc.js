// Internship calculation engine. Pure functions only: no DOM, no storage.
import { isValidISO, eachDay, weekday, diffDays, startOfWeek, compare, dayName } from './dates.js';
import { t } from './i18n.js';

export const MILESTONES = [
  { pct: 0, get label() { return t('ms.start'); } },
  { pct: 25, get label() { return t('ms.25'); } },
  { pct: 50, get label() { return t('ms.50'); } },
  { pct: 75, get label() { return t('ms.75'); } },
  { pct: 100, get label() { return t('ms.100'); } },
];

export const STATUS = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};

export const statusLabel = (status) => t(`status.${status}`);

export const MAX_RANGE_DAYS = 1100; // ~3 years

/** Returns a list of human readable problems (empty list = valid). */
export function validateSettings({ startDate, endDate, weekendDays }) {
  const errors = [];
  if (!startDate) errors.push(t('val.startMissing'));
  else if (!isValidISO(startDate)) errors.push(t('val.startInvalid'));
  if (!endDate) errors.push(t('val.endMissing'));
  else if (!isValidISO(endDate)) errors.push(t('val.endInvalid'));
  if (errors.length) return errors;
  if (compare(endDate, startDate) < 0) errors.push(t('val.endBeforeStart'));
  else if (diffDays(startDate, endDate) > MAX_RANGE_DAYS) errors.push(t('val.tooLong'));
  if ((weekendDays || []).length >= 7) errors.push(t('val.noWorkday'));
  return errors;
}

/**
 * Classify every date of the internship and work out all statistics.
 *
 * @param {object} p
 * @param {string} p.startDate  ISO
 * @param {string} p.endDate    ISO
 * @param {number[]} p.weekendDays  JS weekdays that are rest days
 * @param {Map<string,string[]>} p.holidays  date -> holiday names
 * @param {object} p.days  date -> { status?: 'done'|'undone'|'leave', note?: string }
 * @param {string} p.today  ISO (local)
 * @param {boolean} [p.countToday=false]  treat today as already completed
 */
export function computeProgress({ startDate, endDate, weekendDays = [6, 0], holidays = new Map(), days = {}, today, countToday = false }) {
  const errors = validateSettings({ startDate, endDate, weekendDays });
  if (errors.length) return { valid: false, errors };

  const weekend = new Set(weekendDays);
  const list = [];
  let weekdaysCount = 0; // non-weekend days ("hari asal")
  let totalWorking = 0;
  let completed = 0;
  let leave = 0;
  let missed = 0;
  let remaining = 0;
  let manualCount = 0;
  const holidaysOnWorkdays = [];
  const holidaysOnWeekends = [];

  for (const date of eachDay(startDate, endDate)) {
    const wd = weekday(date);
    const isWeekend = weekend.has(wd);
    const names = holidays.get(date) || null;
    const rec = days[date] || {};
    const isToday = date === today;
    const isPast = compare(date, today) < 0 || (isToday && countToday);
    const entry = { date, weekday: wd, isToday, holidayNames: names, note: rec.note || '', manual: false, type: 'work', state: '' };

    if (isWeekend) {
      entry.type = 'weekend';
      entry.state = 'off';
      if (names) holidaysOnWeekends.push(date);
    } else {
      weekdaysCount++;
      if (names) {
        entry.type = 'holiday';
        entry.state = 'off';
        holidaysOnWorkdays.push(date);
      } else {
        totalWorking++;
        const o = rec.status;
        if (o === 'leave') {
          entry.state = 'leave';
          leave++;
        } else if (isPast) {
          // Automatic: elapsed working days are completed unless overridden.
          if (o === 'undone') { entry.state = 'missed'; missed++; }
          else { entry.state = 'done'; completed++; }
        } else if (isToday && o === 'done') {
          entry.state = 'done';
          completed++;
        } else {
          entry.state = isToday ? 'today' : 'upcoming';
          remaining++;
        }
        entry.manual = !!o && entry.state !== 'today' && entry.state !== 'upcoming';
        if (entry.manual) manualCount++;
      }
    }
    list.push(entry);
  }

  if (totalWorking === 0) {
    return { valid: false, errors: [t('val.noWorkingDays')] };
  }

  const status = compare(today, startDate) < 0 ? STATUS.NOT_STARTED : compare(today, endDate) > 0 ? STATUS.COMPLETED : STATUS.IN_PROGRESS;
  const daysPerWeek = 7 - weekend.size;
  // Approved leave / MC is excused: it comes off the total, so 100% stays reachable.
  // Absent ("undone") days still count against you.
  const countable = totalWorking - leave;
  const percentExact = countable > 0 ? (completed / countable) * 100 : 100;
  const percent = Math.floor(percentExact * 10) / 10; // never round up to 100 early

  // Calendar weeks (Monday-based) for comparison with working weeks.
  const firstWeek = startOfWeek(startDate);
  const calendarWeeksTotal = diffDays(firstWeek, startOfWeek(endDate)) / 7 + 1;
  let currentWeek;
  if (status === STATUS.NOT_STARTED) currentWeek = 0;
  else if (status === STATUS.COMPLETED) currentWeek = calendarWeeksTotal + 1;
  else currentWeek = diffDays(firstWeek, startOfWeek(today)) / 7 + 1;
  const calendarWeeksRemaining = Math.max(0, Math.min(calendarWeeksTotal, calendarWeeksTotal - currentWeek + 1));

  let milestoneIndex = 0;
  MILESTONES.forEach((m, i) => { if (percentExact >= m.pct) milestoneIndex = i; });

  return {
    valid: true,
    errors: [],
    status,
    get statusLabel() { return statusLabel(status); },
    startDate,
    endDate,
    today,
    calendarDays: diffDays(startDate, endDate) + 1,
    calendarDaysLeft: status === STATUS.NOT_STARTED ? diffDays(startDate, endDate) + 1 : status === STATUS.COMPLETED ? 0 : diffDays(today, endDate) + 1,
    daysUntilStart: status === STATUS.NOT_STARTED ? diffDays(today, startDate) : 0,
    weekdaysCount,
    weekendCount: list.filter((d) => d.type === 'weekend').length,
    holidaysOnWorkdays,
    holidaysOnWeekends,
    totalWorking,
    countable,
    completed,
    leave,
    missed,
    remaining,
    manualCount,
    percent,
    percentExact,
    daysPerWeek,
    workingWeeksRemaining: Math.round((remaining / daysPerWeek) * 10) / 10,
    workingWeeksTotal: Math.round((totalWorking / daysPerWeek) * 10) / 10,
    calendarWeeksTotal,
    currentWeek,
    calendarWeeksRemaining,
    milestoneIndex,
    days: list,
  };
}

/** Label of a day state (done / missed / leave / today / upcoming / off). */
export const dayStateLabel = (state) => t(`day.${state}`);

/** Text that a spreadsheet would run as a formula (=, +, -, @, tab, CR) gets a leading '. */
export function csvSafe(v) {
  return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function csvCell(v) {
  const s = String(csvSafe(v) ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Build the CSV export text (summary + one row per date). */
export function buildCSV(result, meta = {}) {
  const day = meta.DAYS_MS ? (wd) => meta.DAYS_MS[wd] : dayName;
  const rows = [];
  rows.push([t('csv.title')]);
  if (meta.student) rows.push([t('csv.student'), meta.student]);
  if (meta.company) rows.push([t('csv.company'), meta.company]);
  rows.push([t('csv.start'), result.startDate]);
  rows.push([t('csv.end'), result.endDate]);
  if (meta.stateName) rows.push([t('csv.state'), meta.stateName]);
  rows.push([t('csv.status'), result.statusLabel]);
  rows.push([t('csv.calendarDays'), result.calendarDays]);
  rows.push([t('csv.net'), result.totalWorking]);
  rows.push([t('csv.done'), result.completed]);
  rows.push([t('csv.remaining'), result.remaining]);
  rows.push([t('csv.leave'), result.leave]);
  rows.push([t('csv.missed'), result.missed]);
  rows.push([t('csv.hols'), result.holidaysOnWorkdays.length]);
  rows.push([t('csv.pct'), result.percent]);
  rows.push([t('csv.exported'), result.today]);
  rows.push([]);
  rows.push([t('csv.date'), t('csv.day'), t('csv.type'), t('csv.holiday'), t('csv.status'), t('csv.manual'), t('csv.note')]);
  const hname = meta.holidayName || ((n) => n);
  for (const d of result.days) {
    const type = d.type === 'weekend' ? t('csv.weekend') : d.type === 'holiday' ? t('csv.holiday') : t('csv.workday');
    const status = d.type === 'work' ? dayStateLabel(d.state) : d.type === 'weekend' ? t('csv.weekend') : t('csv.holiday');
    rows.push([d.date, day(d.weekday), type, (d.holidayNames || []).map(hname).join(' / '), status, d.manual ? t('csv.yes') : t('csv.no'), d.note]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
