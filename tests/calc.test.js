import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/dates.js';
import { computeProgress, validateSettings, buildCSV, STATUS } from '../js/calc.js';
import { effectiveHolidays, holidayMap, parseHolidayImport, builtinForState } from '../js/holidays.js';

const johor = (extra = {}) => holidayMap(effectiveHolidays({ state: 'JHR', custom: [], disabled: [], ...extra }));
const base = { startDate: '2026-11-30', endDate: '2027-04-16', weekendDays: [6, 0] };

test('date helpers: weekday, leap years, month lengths, invalid dates', () => {
  assert.equal(D.weekday('2026-12-16'), 3); // Wednesday
  assert.equal(D.weekday('2027-01-01'), 5); // Friday
  assert.equal(D.weekday('1969-12-31'), 3);
  assert.ok(D.isValidISO('2028-02-29'));
  assert.ok(!D.isValidISO('2027-02-29'));
  assert.ok(!D.isValidISO('2026-04-31'));
  assert.ok(!D.isValidISO('2026-13-01'));
  assert.ok(!D.isValidISO('16/12/2026'));
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(D.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(D.addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(D.diffDays('2026-03-28', '2026-03-30'), 2); // across a DST weekend in many zones
  assert.equal(D.todayISO(new Date(2026, 11, 16, 23, 59)), '2026-12-16');
});

test('validation rejects empty, invalid and reversed dates', () => {
  assert.ok(validateSettings({ startDate: '', endDate: '' }).length >= 2);
  assert.ok(validateSettings({ startDate: '2026-02-30', endDate: '2026-03-01' }).length);
  assert.ok(validateSettings({ startDate: '2026-05-01', endDate: '2026-04-01' }).length);
  assert.equal(validateSettings({ startDate: '2026-05-01', endDate: '2026-05-01' }).length, 0);
  assert.ok(validateSettings({ startDate: '2026-05-01', endDate: '2026-05-08', weekendDays: [0, 1, 2, 3, 4, 5, 6] }).length);
  const r = computeProgress({ startDate: '2026-12-19', endDate: '2026-12-20', today: '2026-12-16' });
  assert.equal(r.valid, false); // only Sat/Sun
});

test('reference period (30 Nov 2026 - 16 Apr 2027, Johor) - ongoing', () => {
  const r = computeProgress({ ...base, holidays: johor(), today: '2026-12-16' });
  assert.equal(r.status, STATUS.IN_PROGRESS);
  assert.equal(r.calendarDays, 138);
  assert.equal(r.weekdaysCount, 100);
  assert.deepEqual(r.holidaysOnWorkdays, ['2026-12-25', '2027-01-22', '2027-02-08', '2027-02-09', '2027-03-10', '2027-03-11', '2027-03-23']);
  assert.equal(r.totalWorking, 93);
  assert.equal(r.completed, 12); // 30 Nov - 15 Dec, today not yet counted
  assert.equal(r.remaining, 81);
  assert.equal(r.completed + r.remaining + r.leave + r.missed, r.totalWorking);
  assert.equal(r.workingWeeksRemaining, 16.2);
  assert.equal(r.calendarWeeksTotal, 20);
  assert.equal(r.currentWeek, 3);
  assert.equal(r.calendarWeeksRemaining, 18);
  assert.equal(r.percent, 12.9);
  assert.equal(r.milestoneIndex, 0);
  // countToday option
  const r2 = computeProgress({ ...base, holidays: johor(), today: '2026-12-16', countToday: true });
  assert.equal(r2.completed, 13);
});

test('future start date -> not started, nothing completed', () => {
  const r = computeProgress({ ...base, holidays: johor(), today: '2026-11-01' });
  assert.equal(r.status, STATUS.NOT_STARTED);
  assert.equal(r.completed, 0);
  assert.equal(r.remaining, r.totalWorking);
  assert.equal(r.percent, 0);
  assert.equal(r.daysUntilStart, 29);
  assert.equal(r.currentWeek, 0);
  assert.equal(r.calendarWeeksRemaining, 20);
});

test('internship already ended -> completed 100%', () => {
  const r = computeProgress({ ...base, holidays: johor(), today: '2027-05-01' });
  assert.equal(r.status, STATUS.COMPLETED);
  assert.equal(r.completed, 93);
  assert.equal(r.remaining, 0);
  assert.equal(r.percent, 100);
  assert.equal(r.milestoneIndex, 4);
  assert.equal(r.calendarWeeksRemaining, 0);
});

test('last day / first day edges', () => {
  const first = computeProgress({ ...base, holidays: johor(), today: '2026-11-30' });
  assert.equal(first.status, STATUS.IN_PROGRESS);
  assert.equal(first.completed, 0);
  const last = computeProgress({ ...base, holidays: johor(), today: '2027-04-16' });
  assert.equal(last.completed, 92);
  assert.equal(last.remaining, 1);
  assert.equal(last.percent, 98.9); // floored, never shows 100 before it is
});

test('different months, weekends excluded', () => {
  // Wed 28 Jan 2026 -> Tue 3 Feb 2026 (Thaipusam Sun 1 Feb, replacement Mon 2 Feb in Johor)
  const r = computeProgress({ startDate: '2026-01-28', endDate: '2026-02-03', holidays: johor(), today: '2026-02-04' });
  assert.equal(r.calendarDays, 7);
  assert.equal(r.weekendCount, 2);
  assert.equal(r.weekdaysCount, 5);
  assert.deepEqual(r.holidaysOnWorkdays, ['2026-02-02']);
  assert.deepEqual(r.holidaysOnWeekends, ['2026-02-01']);
  assert.equal(r.totalWorking, 4);
});

test('spans years + leap day', () => {
  const r = computeProgress({ startDate: '2027-12-27', endDate: '2028-03-03', today: '2028-02-29' });
  // 27 Dec 2027 (Mon) .. 3 Mar 2028 (Fri) = 68 days, 10 weeks minus... computed independently:
  let wd = 0; for (const d of D.eachDay('2027-12-27', '2028-03-03')) if (![0, 6].includes(D.weekday(d))) wd++;
  assert.equal(r.calendarDays, 68);
  assert.equal(r.totalWorking, wd);
  assert.equal(r.totalWorking, 50);
  assert.equal(r.completed, 46); // up to Mon 28 Feb 2028
  assert.ok(r.days.some((d) => d.date === '2028-02-29' && d.isToday));
});

test('custom weekend (Fri-Sat) changes working days', () => {
  const r = computeProgress({ startDate: '2026-12-13', endDate: '2026-12-19', weekendDays: [5, 6], today: '2026-12-01' });
  assert.equal(r.totalWorking, 5); // Sun-Thu
  assert.equal(r.daysPerWeek, 5);
  const r6 = computeProgress({ startDate: '2026-12-13', endDate: '2026-12-19', weekendDays: [0], today: '2026-12-01' });
  assert.equal(r6.totalWorking, 6);
  assert.equal(r6.daysPerWeek, 6);
});

test('holidays: duplicates count once, disabled and custom holidays respected', () => {
  const dup = johor({ custom: [{ id: 'a', date: '2026-12-25', name: 'Hari Krismas' }, { id: 'b', date: '2026-12-25', name: 'Majlis Syarikat' }] });
  assert.deepEqual(dup.get('2026-12-25'), ['Hari Krismas', 'Majlis Syarikat']);
  const r = computeProgress({ ...base, holidays: dup, today: '2026-12-16' });
  assert.equal(r.totalWorking, 93);
  const withCustom = johor({ custom: [{ id: 'c', date: '2026-12-17', name: 'Cuti Syarikat' }] });
  assert.equal(computeProgress({ ...base, holidays: withCustom, today: '2026-12-16' }).totalWorking, 92);
  const noXmas = johor({ disabled: ['2026-12-25|Hari Krismas'] });
  assert.equal(computeProgress({ ...base, holidays: noXmas, today: '2026-12-16' }).totalWorking, 94);
});

test('state-specific holidays differ', () => {
  const kdh = holidayMap(effectiveHolidays({ state: 'KDH' }));
  const r = computeProgress({ ...base, holidays: kdh, today: '2026-12-16' });
  assert.deepEqual(r.holidaysOnWorkdays, ['2026-12-25', '2027-01-06', '2027-02-08', '2027-03-10', '2027-03-11']);
  assert.ok(builtinForState('JHR').some((h) => h.name === 'Hari Keputeraan Sultan Johor'));
  assert.ok(!builtinForState('SGR').some((h) => h.name === 'Hari Keputeraan Sultan Johor'));
});

test('manual overrides: undone, leave, today done', () => {
  const days = {
    '2026-12-01': { status: 'undone' },
    '2026-12-02': { status: 'leave', note: 'MC demam' },
    '2026-12-16': { status: 'done' },
    '2026-12-21': { status: 'leave' }, // planned future leave
  };
  const r = computeProgress({ ...base, holidays: johor(), days, today: '2026-12-16' });
  assert.equal(r.missed, 1);
  assert.equal(r.leave, 2);
  assert.equal(r.completed, 12 - 2 + 1);
  assert.equal(r.remaining, 81 - 1 - 1);
  assert.equal(r.completed + r.remaining + r.leave + r.missed, r.totalWorking);
  assert.equal(r.days.find((d) => d.date === '2026-12-02').note, 'MC demam');
});

test('editing dates recalculates everything', () => {
  const a = computeProgress({ ...base, holidays: johor(), today: '2026-12-16' });
  const b = computeProgress({ ...base, endDate: '2027-01-29', holidays: johor(), today: '2026-12-16' });
  assert.notEqual(a.totalWorking, b.totalWorking);
  assert.equal(b.totalWorking, 45 - 2); // 45 weekdays minus 25 Dec & 22 Jan
  assert.equal(b.remaining, b.totalWorking - 12);
});

test('CSV export contains summary + every date with notes escaped', () => {
  const r = computeProgress({ ...base, holidays: johor(), days: { '2026-12-02': { status: 'leave', note: 'MC, "demam"' } }, today: '2026-12-16' });
  const csv = buildCSV(r, { DAYS_MS: D.DAYS_MS, title: 'X' });
  const lines = csv.split('\r\n');
  assert.ok(lines.includes('Tarikh,Hari,Jenis,Cuti Umum,Status,Ditanda Manual,Nota'));
  assert.ok(csv.includes('2026-12-02,Rabu,Hari Bekerja,,Cuti Rehat / MC,Ya,"MC, ""demam"""'));
  assert.ok(csv.includes('2026-12-25,Jumaat,Cuti Umum,Hari Krismas,Cuti Umum,Tidak,'));
  const header = lines.indexOf('Tarikh,Hari,Jenis,Cuti Umum,Status,Ditanda Manual,Nota');
  assert.equal(lines.length - header - 1, 138);
});

test('holiday import parser', () => {
  const a = parseHolidayImport('Tarikh,Nama\n2028-01-01,Tahun Baharu\n2028-02-30,Salah\n2028-01-26;Tahun Baharu Cina');
  assert.equal(a.items.length, 2);
  assert.equal(a.errors.length, 1);
  const b = parseHolidayImport('[{"date":"2028-03-01","name":"A"},["2028-03-02","B"]]');
  assert.equal(b.items.length, 2);
});

test('approved leave / MC is excused: 100% is still reachable; absent days still count', () => {
  const days = { '2026-12-02': { status: 'leave' }, '2026-12-03': { status: 'leave' } };
  const end = computeProgress({ ...base, holidays: johor(), days, today: '2027-05-01' });
  assert.equal(end.leave, 2);
  assert.equal(end.countable, end.totalWorking - 2);
  assert.equal(end.completed, end.countable);
  assert.equal(end.percent, 100);
  assert.equal(end.milestoneIndex, 4);
  const absent = computeProgress({ ...base, holidays: johor(), days: { '2026-12-02': { status: 'undone' } }, today: '2027-05-01' });
  assert.ok(absent.percent < 100, 'an absent day keeps you below 100%');
  const mid = computeProgress({ ...base, holidays: johor(), days, today: '2026-12-16' });
  assert.equal(mid.percentExact, (mid.completed / (mid.totalWorking - 2)) * 100);
});

test('CSV cells that a spreadsheet would run as a formula are neutralised', async () => {
  const { csvCell } = await import('../js/calc.js');
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+60123'), "'+60123");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('MC demam'), 'MC demam');
  assert.equal(csvCell(5), '5');
  const r = computeProgress({ ...base, holidays: johor(), days: { '2026-12-02': { status: 'done', note: '=1+1' } }, today: '2026-12-16' });
  assert.ok(buildCSV(r, { DAYS_MS: D.DAYS_MS, title: 'X' }).includes(",'=1+1"));
  // Re-importing an exported holiday list gives the original name back.
  const { items } = parseHolidayImport(`2027-01-02,${csvCell('=Cuti')}\n2027-01-03,${csvCell('Hari "A"')}`);
  assert.deepEqual(items.map((i) => i.name), ['=Cuti', 'Hari "A"']);
});
