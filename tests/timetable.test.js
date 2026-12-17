import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeClass, classesOn, shownDays, findOverlaps, suggestColor, gridRange, isClassDate,
  todaysClasses, planReminders, buildICS, foldLine, toMin, fromMin, isoLocal, CLASS_COLORS,
} from '../js/timetable.js';

const C = (id, day, start, end, extra = {}) => sanitizeClass({ id, subject: `S${id}`, day, start, end, ...extra });

test('sanitizeClass keeps good classes and rejects bad ones', () => {
  const c = sanitizeClass({ id: 'a', subject: '  Web  ', code: ' DFP ', kind: 'lab', day: 3, start: '08:00', end: '10:30', room: 'DK2', lecturer: 'X', color: 'pink', createdAt: '2026-12-01T00:00:00Z' });
  assert.deepEqual(c, { id: 'a', subject: 'Web', code: 'DFP', kind: 'lab', day: 3, start: '08:00', end: '10:30', room: 'DK2', lecturer: 'X', color: 'pink', createdAt: '2026-12-01T00:00:00.000Z' });
  assert.equal(sanitizeClass({ id: 'a', subject: '', day: 1, start: '08:00', end: '09:00' }), null, 'subject required');
  assert.equal(sanitizeClass({ id: 'a', subject: 'x', day: 7, start: '08:00', end: '09:00' }), null, 'day 0-6');
  assert.equal(sanitizeClass({ id: 'a', subject: 'x', day: 1, start: '9:00', end: '10:00' }), null, 'HH:MM only');
  assert.equal(sanitizeClass({ id: 'a', subject: 'x', day: 1, start: '10:00', end: '10:00' }), null, 'end after start');
  assert.equal(sanitizeClass({ subject: 'x', day: 1, start: '08:00', end: '09:00' }), null, 'id required');
  const d = sanitizeClass({ id: 'b', subject: 'x'.repeat(300), day: '2', start: '08:00', end: '09:00', kind: 'party', color: 'neon' });
  assert.equal(d.subject.length, 100);
  assert.equal(d.day, 2);
  assert.equal(d.kind, 'lecture');
  assert.equal(d.color, 'teal');
});

test('time helpers', () => {
  assert.equal(toMin('08:30'), 510);
  assert.ok(Number.isNaN(toMin('8:30')));
  assert.equal(fromMin(510), '08:30');
  assert.equal(isoLocal(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('classes per day, shown days, overlaps, colours, grid range', () => {
  const list = [C('1', 3, '10:00', '12:00'), C('2', 3, '08:00', '10:00'), C('3', 6, '09:00', '11:00'), C('4', 1, '14:00', '15:00')];
  assert.deepEqual(classesOn(list, 3).map((c) => c.id), ['2', '1']);
  assert.deepEqual(shownDays(list), [1, 2, 3, 4, 5, 6], 'Saturday shown because it has a class');
  assert.deepEqual(shownDays([]), [1, 2, 3, 4, 5]);
  assert.deepEqual(findOverlaps(list, { day: 3, start: '09:00', end: '10:30' }).map((c) => c.id), ['2', '1']);
  assert.deepEqual(findOverlaps(list, { day: 3, start: '12:00', end: '13:00' }), [], 'touching is not overlapping');
  assert.deepEqual(findOverlaps(list, { id: '2', day: 3, start: '08:00', end: '09:00' }), [], 'ignores itself');
  assert.equal(suggestColor([{ ...list[0], subject: 'Web', color: 'pink' }], 'web'), 'pink', 'same subject, same colour');
  assert.equal(suggestColor([], ''), CLASS_COLORS[0]);
  assert.notEqual(suggestColor([{ ...list[0], color: 'teal' }], 'Other'), 'teal', 'least used colour');
  assert.deepEqual(gridRange([]), { from: 480, to: 1020 });
  assert.deepEqual(gridRange([C('x', 1, '07:30', '09:15'), C('y', 2, '16:00', '18:10')]), { from: 420, to: 1140 });
});

test('class dates: semester range and holidays', () => {
  const opts = { startDate: '2026-11-30', endDate: '2027-04-16', isOff: (d) => d === '2026-12-25' };
  assert.equal(isClassDate('2026-12-16', opts), true);
  assert.equal(isClassDate('2026-11-29', opts), false);
  assert.equal(isClassDate('2027-04-17', opts), false);
  assert.equal(isClassDate('2026-12-25', opts), false);
  assert.equal(isClassDate('2020-01-01'), true, 'no dates set: every day');
});

test("today's classes: done / now / next / later", () => {
  const list = [C('a', 3, '08:00', '10:00'), C('b', 3, '11:00', '12:00'), C('c', 3, '14:00', '16:00'), C('d', 3, '16:00', '17:00'), C('e', 4, '08:00', '09:00')];
  const wed = (h, m) => new Date(2026, 11, 16, h, m); // Wednesday
  const st = todaysClasses(list, wed(11, 15)).map((x) => [x.cls.id, x.status]);
  assert.deepEqual(st, [['a', 'done'], ['b', 'now'], ['c', 'next'], ['d', 'later']]);
  assert.equal(todaysClasses(list, wed(11, 15)).find((x) => x.cls.id === 'c').minsToStart, 165);
  assert.deepEqual(todaysClasses(list, wed(7, 0)).map((x) => x.status), ['next', 'later', 'later', 'later']);
  assert.deepEqual(todaysClasses(list, wed(7, 0), { isOff: () => true }), [], 'holiday: no classes');
});

test('reminders: before each class, catch-up while not started, next day included', () => {
  const list = [C('a', 3, '08:00', '10:00'), C('b', 3, '14:00', '15:00'), C('c', 4, '08:00', '09:00')];
  const at = (d, h, m) => new Date(2026, 11, d, h, m);
  let r = planReminders(list, at(16, 7, 0), { before: 10 });
  assert.deepEqual(r.map((x) => x.key), ['2026-12-16|a|08:00', '2026-12-16|b|14:00'], "tomorrow's 07:50 reminder is more than 24 h away");
  assert.equal(r[0].remindAt, at(16, 7, 50).getTime());
  assert.deepEqual(planReminders(list, at(16, 9, 0), { before: 10 }).map((x) => x.key), ['2026-12-16|b|14:00', '2026-12-17|c|08:00']);
  assert.equal(r[0].startAt, at(16, 8, 0).getTime());
  r = planReminders(list, at(16, 7, 55), { before: 10 });
  assert.equal(r[0].key, '2026-12-16|a|08:00', 'reminder time passed but class not started: still due');
  r = planReminders(list, at(16, 8, 0), { before: 10 });
  assert.equal(r[0].key, '2026-12-16|b|14:00', 'started classes are skipped');
  r = planReminders(list, at(16, 7, 0), { before: 10, horizonMs: 3600e3 });
  assert.deepEqual(r.map((x) => x.key), ['2026-12-16|a|08:00'], 'horizon');
  r = planReminders(list, at(16, 9, 0), { before: 10, isOff: (d) => d === '2026-12-16' });
  assert.deepEqual(r.map((x) => x.key), ['2026-12-17|c|08:00'], 'holiday skipped');
  r = planReminders(list, at(16, 7, 0), { before: 10, endDate: '2026-12-16' });
  assert.equal(r.length, 2, 'after the semester: nothing');
});

test('ICS export: weekly rule, holidays excluded, alarm, escaping, folding', () => {
  const list = [sanitizeClass({ id: 'w1', subject: 'Web; Mobile, Apps', code: 'DFP40203', kind: 'lab', day: 1, start: '08:00', end: '10:00', room: 'Lab\\2', lecturer: 'Puan A' })];
  const { ics, events } = buildICS(list, {
    startDate: '2026-11-25', endDate: '2027-01-31', before: 15, isOff: (d) => ['2026-12-28', '2027-01-11'].includes(d),
    kindLabel: (k) => k.toUpperCase(), calName: 'Jadual', now: new Date(Date.UTC(2026, 11, 16, 1, 2, 3)),
  });
  assert.equal(events, 1);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(ics, /DTSTART:20261130T080000\r\n/, 'first Monday on/after the start date');
  assert.match(ics, /DTEND:20261130T100000\r\n/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;UNTIL=20270131T235959\r\n/);
  assert.match(ics, /EXDATE:20261228T080000,20270111T080000\r\n/);
  assert.match(ics, /SUMMARY:Web\\; Mobile\\, Apps \(DFP40203\)\r\n/);
  assert.match(ics, /LOCATION:Lab\\\\2\r\n/);
  assert.match(ics, /DESCRIPTION:LAB · Puan A\r\n/);
  assert.match(ics, /DTSTAMP:20261216T010203Z\r\n/);
  assert.match(ics, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:[^\r]+\r\nTRIGGER:-PT15M\r\nEND:VALARM/);
  // a class whose weekday never occurs in the range is left out
  assert.equal(buildICS([C('z', 0, '08:00', '09:00')], { startDate: '2026-12-01', endDate: '2026-12-05' }).events, 0);
  // no alarm when before = 0
  assert.doesNotMatch(buildICS(list, { startDate: '2026-11-25', endDate: '2026-12-31', before: 0 }).ics, /VALARM/);
});

test('ICS line folding: 75 bytes, never splits a character', () => {
  const enc = new TextEncoder();
  const line = 'SUMMARY:' + 'Pengaturcaraan 🎓 é '.repeat(10);
  const folded = foldLine(line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  parts.forEach((p) => assert.ok(enc.encode(p).length <= 75, p));
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), line, 'unfolds to the original');
  assert.equal(foldLine('SHORT'), 'SHORT');
});
