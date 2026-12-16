// Internship calculation engine. Pure functions only: no DOM, no storage.
import { isValidISO, eachDay, weekday, diffDays, startOfWeek, compare } from './dates.js';

export const MILESTONES = [
  { pct: 0, label: 'Mula Lapor Diri' },
  { pct: 25, label: 'Shiro' },
  { pct: 50, label: 'Chocobi' },
  { pct: 75, label: 'Kapten' },
  { pct: 100, label: 'Action Kamen!' },
];

export const STATUS = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};

export const STATUS_LABEL = {
  not_started: 'Belum Mula',
  in_progress: 'Sedang Berjalan',
  completed: 'Tamat',
};

export const MAX_RANGE_DAYS = 1100; // ~3 years

/** Returns a list of human readable problems (empty list = valid). */
export function validateSettings({ startDate, endDate, weekendDays }) {
  const errors = [];
  if (!startDate) errors.push('Sila masukkan tarikh mula.');
  else if (!isValidISO(startDate)) errors.push('Tarikh mula tidak sah.');
  if (!endDate) errors.push('Sila masukkan tarikh tamat.');
  else if (!isValidISO(endDate)) errors.push('Tarikh tamat tidak sah.');
  if (errors.length) return errors;
  if (compare(endDate, startDate) < 0) errors.push('Tarikh tamat mestilah sama atau selepas tarikh mula.');
  else if (diffDays(startDate, endDate) > MAX_RANGE_DAYS) errors.push('Tempoh latihan terlalu panjang (maksimum 3 tahun).');
  if ((weekendDays || []).length >= 7) errors.push('Sekurang-kurangnya satu hari bekerja diperlukan dalam seminggu.');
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
    return { valid: false, errors: ['Tiada hari bekerja dalam tempoh ini (semua hujung minggu / cuti umum).'] };
  }

  const status = compare(today, startDate) < 0 ? STATUS.NOT_STARTED : compare(today, endDate) > 0 ? STATUS.COMPLETED : STATUS.IN_PROGRESS;
  const daysPerWeek = 7 - weekend.size;
  const percentExact = (completed / totalWorking) * 100;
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
    statusLabel: STATUS_LABEL[status],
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

export const DAY_STATE_LABEL = {
  done: 'Selesai',
  missed: 'Tidak Hadir',
  leave: 'Cuti Rehat / MC',
  today: 'Hari Ini',
  upcoming: 'Akan Datang',
  off: 'Cuti',
};

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Build the CSV export text (summary + one row per date). */
export function buildCSV(result, meta = {}) {
  const { DAYS_MS } = meta;
  const rows = [];
  rows.push(['Penjejak Latihan Industri']);
  if (meta.student) rows.push(['Nama Pelajar', meta.student]);
  if (meta.company) rows.push(['Syarikat', meta.company]);
  rows.push(['Tarikh Mula', result.startDate]);
  rows.push(['Tarikh Tamat', result.endDate]);
  if (meta.stateName) rows.push(['Negeri', meta.stateName]);
  rows.push(['Status', result.statusLabel]);
  rows.push(['Tempoh Kalendar (hari)', result.calendarDays]);
  rows.push(['Hari Bekerja Bersih', result.totalWorking]);
  rows.push(['Hari Selesai', result.completed]);
  rows.push(['Baki Hari Bekerja', result.remaining]);
  rows.push(['Cuti Rehat / MC', result.leave]);
  rows.push(['Tidak Hadir', result.missed]);
  rows.push(['Cuti Umum (hari bekerja)', result.holidaysOnWorkdays.length]);
  rows.push(['Progres (%)', result.percent]);
  rows.push(['Dieksport pada', result.today]);
  rows.push([]);
  rows.push(['Tarikh', 'Hari', 'Jenis', 'Cuti Umum', 'Status', 'Ditanda Manual', 'Nota']);
  for (const d of result.days) {
    const jenis = d.type === 'weekend' ? 'Hujung Minggu' : d.type === 'holiday' ? 'Cuti Umum' : 'Hari Bekerja';
    const status = d.type === 'work' ? DAY_STATE_LABEL[d.state] : d.type === 'weekend' ? 'Hujung Minggu' : 'Cuti Umum';
    rows.push([d.date, DAYS_MS ? DAYS_MS[d.weekday] : d.weekday, jenis, (d.holidayNames || []).join(' / '), status, d.manual ? 'Ya' : 'Tidak', d.note]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
