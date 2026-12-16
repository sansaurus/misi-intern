import test from 'node:test';
import assert from 'node:assert/strict';
import { stateToRows, rowsToState, diffRows, applyOps, normalizeFetched, isCloudEmpty, sameData } from '../js/sync.js';
import { defaultState } from '../js/store.js';

function sample() {
  const st = defaultState();
  Object.assign(st.settings, { startDate: '2026-11-30', endDate: '2027-04-16', studentName: 'Ahmad', company: 'ABC Technology Sdn. Bhd.', state: 'KDH', weekendDays: [6, 0], countToday: true });
  st.days = { '2026-12-01': { status: 'undone' }, '2026-12-02': { status: 'leave', note: 'MC' }, '2026-12-03': { note: 'Belajar SQL' }, '2026-12-04': {} };
  st.holidays.custom = [{ id: 'abc', date: '2026-12-17', name: 'Cuti Syarikat' }];
  st.holidays.disabled = ['2026-12-25|Hari Krismas'];
  return st;
}

test('state -> rows -> state round trip keeps every field', () => {
  const st = sample();
  const rows = stateToRows(st);
  assert.deepEqual(rows.profiles, { student_name: 'Ahmad', company_name: 'ABC Technology Sdn. Bhd.' });
  assert.deepEqual(rows.user_settings.weekend_days, [0, 6]);
  assert.equal(Object.keys(rows.daily_entries).length, 3, 'empty day records are not uploaded');
  const back = rowsToState(rows);
  assert.equal(back.settings.studentName, 'Ahmad');
  assert.equal(back.settings.startDate, '2026-11-30');
  assert.equal(back.settings.state, 'KDH');
  assert.equal(back.settings.countToday, true);
  assert.deepEqual(back.days['2026-12-02'], { status: 'leave', note: 'MC' });
  assert.deepEqual(back.days['2026-12-03'], { note: 'Belajar SQL' });
  assert.deepEqual(back.holidays.custom, st.holidays.custom);
  assert.deepEqual(back.holidays.disabled, st.holidays.disabled);
  assert.ok(sameData(st, back));
});

test('diff: empty cloud uploads everything once; no change = no ops', () => {
  const rows = stateToRows(sample());
  const ops = diffRows(null, rows);
  assert.equal(ops.filter((o) => o.type === 'upsert').length, 3 + 3 + 1 + 1);
  assert.equal(diffRows(rows, stateToRows(sample())).length, 0);
});

test('diff: only changed rows, deletes for removed rows', () => {
  const a = sample();
  const b = sample();
  b.settings.studentName = 'Siti';
  b.days['2026-12-01'] = { status: 'done' };
  delete b.days['2026-12-03'];
  b.holidays.custom = [];
  b.holidays.disabled.push('2027-01-22|Hari Thaipusam');
  const ops = diffRows(stateToRows(a), stateToRows(b));
  const keys = ops.map((o) => `${o.type}:${o.key}`).sort();
  assert.deepEqual(keys, [
    'delete:custom_holidays:abc',
    'delete:daily_entries:2026-12-03',
    'upsert:daily_entries:2026-12-01',
    'upsert:disabled_holidays:2027-01-22|Hari Thaipusam',
    'upsert:profiles',
  ]);
});

test('pending local edits are re-applied on top of downloaded rows', () => {
  const cloud = stateToRows(sample());
  const local = sample();
  local.days['2026-12-05'] = { note: 'offline note' };
  delete local.days['2026-12-02'];
  const ops = diffRows(cloud, stateToRows(local));
  // meanwhile another device changed the company
  const cloud2 = JSON.parse(JSON.stringify(cloud));
  cloud2.profiles.company_name = 'XYZ';
  const merged = rowsToState(applyOps(cloud2, ops));
  assert.equal(merged.settings.company, 'XYZ');
  assert.deepEqual(merged.days['2026-12-05'], { note: 'offline note' });
  assert.equal(merged.days['2026-12-02'], undefined);
});

test('normalizeFetched matches stateToRows shape; empty detection', () => {
  const raw = {
    profiles: [{ user_id: 'u', student_name: 'Ahmad', company_name: 'ABC', created_at: 'x', updated_at: 'y' }],
    internships: [{ user_id: 'u', start_date: '2026-11-30', end_date: '2027-04-16' }],
    user_settings: [{ user_id: 'u', state_code: 'JHR', weekend_days: [6, 0], count_today: false }],
    daily_entries: [{ user_id: 'u', day: '2026-12-02', status: 'leave', note: '' }],
    custom_holidays: [],
    disabled_holidays: [],
  };
  const rows = normalizeFetched(raw);
  assert.deepEqual(rows.user_settings.weekend_days, [0, 6]);
  assert.deepEqual(rows.daily_entries['2026-12-02'], { day: '2026-12-02', status: 'leave', note: '' });
  assert.equal(isCloudEmpty(rows), false);
  assert.equal(isCloudEmpty(normalizeFetched({})), true);
  const st = rowsToState(rows);
  assert.equal(diffRows(rows, stateToRows(st)).length, 0, 'fresh download produces no upload');
});
