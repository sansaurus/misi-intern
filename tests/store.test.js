import test from 'node:test';
import assert from 'node:assert/strict';
import { load, save, resetProgress, resetAll, STORAGE_KEY, sanitize, hasUserData, defaultState } from '../js/store.js';

function mem() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; }

test('save/load roundtrip and defaults', () => {
  const s = mem();
  const st = load(s);
  assert.equal(st.settings.state, 'JHR');
  assert.deepEqual(st.settings.weekendDays, [6, 0]);
  st.settings.startDate = '2026-11-30';
  st.days['2026-12-01'] = { status: 'leave', note: 'x' };
  save(st, s);
  const again = load(s);
  assert.equal(again.settings.startDate, '2026-11-30');
  assert.equal(again.days['2026-12-01'].note, 'x');
});

test('corrupted storage falls back to defaults', () => {
  const s = mem(); s.setItem(STORAGE_KEY, '{oops');
  assert.equal(load(s).settings.state, 'JHR');
});

test('reset progress keeps dates; full reset wipes them', () => {
  const st = load(mem());
  st.settings.startDate = '2026-11-30'; st.settings.endDate = '2027-04-16';
  st.days['2026-12-01'] = { status: 'done' };
  st.holidays.custom.push({ id: '1', date: '2026-12-17', name: 'X' });
  const p = resetProgress(st);
  assert.deepEqual(p.days, {});
  assert.equal(p.settings.startDate, '2026-11-30');
  assert.equal(p.holidays.custom.length, 1);
  const f = resetAll();
  assert.equal(f.settings.startDate, '');
});

test('v1 data (title/company) migrates to studentName without losing anything', () => {
  const s = mem();
  s.setItem(STORAGE_KEY, JSON.stringify({ version: 1, settings: { startDate: '2026-11-30', endDate: '2027-04-16', title: 'MISI INTERN AHMAD ALI!', company: 'ABC Technology Sdn. Bhd.' }, days: { '2026-12-01': { status: 'leave' } } }));
  const st = load(s);
  assert.equal(st.settings.studentName, 'Ahmad Ali');
  assert.equal(st.settings.company, 'ABC Technology Sdn. Bhd.');
  assert.equal(st.settings.title, undefined);
  assert.equal(st.settings.startDate, '2026-11-30');
  assert.equal(st.days['2026-12-01'].status, 'leave');
  // The old placeholder names count as "not filled in".
  s.setItem(STORAGE_KEY, JSON.stringify({ settings: { title: 'MISI INTERN KASUKABE!', company: 'TADIKA FUTABA' } }));
  assert.equal(load(s).settings.studentName, '');
  assert.equal(load(s).settings.company, '');
  s.setItem(STORAGE_KEY, JSON.stringify({ version: 2, settings: { studentName: 'Kasukabe', company: 'Tadika Futaba' } }));
  assert.equal(load(s).settings.studentName, '');
  assert.equal(load(s).settings.company, '');
  assert.equal(hasUserData(load(s)), false);
  s.setItem(STORAGE_KEY, JSON.stringify({ settings: { title: 'Something else' } }));
  assert.equal(load(s).settings.studentName, '');
});

test('names survive reset progress, full reset restores defaults; hasUserData', async () => {
  const { hasUserData, DEFAULT_STUDENT, DEFAULT_COMPANY } = await import('../js/store.js');
  const st = load(mem());
  assert.equal(hasUserData(st), false);
  st.settings.studentName = 'Ahmad';
  st.settings.company = 'ABC';
  assert.equal(hasUserData(st), true);
  const p = resetProgress(st);
  assert.equal(p.settings.studentName, 'Ahmad');
  assert.equal(p.settings.company, 'ABC');
  const f = resetAll();
  assert.equal(f.settings.studentName, DEFAULT_STUDENT);
  assert.equal(f.settings.company, DEFAULT_COMPANY);
});

test('per-user cache keys are independent', async () => {
  const { userCacheKey } = await import('../js/store.js');
  const s = mem();
  const a = load(s); a.settings.studentName = 'A'; save(a, s, userCacheKey('u1'));
  const b = load(s); b.settings.studentName = 'B'; save(b, s, userCacheKey('u2'));
  assert.equal(load(s, userCacheKey('u1')).settings.studentName, 'A');
  assert.equal(load(s, userCacheKey('u2')).settings.studentName, 'B');
  assert.equal(load(s).settings.studentName, '');
});

test('build refuses secret / service_role keys', async () => {
  const { checkPublicKey } = await import('../scripts/build.js');
  const jwt = (role) => ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'sig'].join('.');
  assert.throws(() => checkPublicKey('sb_secret_abc'), /SECRET/);
  assert.throws(() => checkPublicKey(jwt('service_role')), /service_role/);
  assert.doesNotThrow(() => checkPublicKey(jwt('anon')));
  assert.doesNotThrow(() => checkPublicKey('sb_publishable_abc'));
});

test('student mode: userType and timetable are sanitised, kept by reset progress, wiped by full reset', () => {
  const old = sanitize({ settings: { startDate: '2026-11-30' } });
  assert.equal(old.settings.userType, '', 'older data: never chosen (works as intern)');
  assert.deepEqual(old.classes, []);
  const st = sanitize({
    settings: { userType: 'student' },
    classes: [
      { id: 'a', subject: 'Web', day: 3, start: '08:00', end: '10:00', color: 'pink' },
      { id: 'b', subject: '', day: 3, start: '08:00', end: '10:00' }, // invalid: dropped
      'junk',
    ],
  });
  assert.equal(st.settings.userType, 'student');
  assert.deepEqual(st.classes.map((c) => c.id), ['a']);
  assert.equal(sanitize({ settings: { userType: 'teacher' } }).settings.userType, '');
  assert.ok(hasUserData({ ...defaultState(), classes: st.classes }), 'a timetable alone is worth keeping');
  assert.equal(resetProgress(st).classes.length, 1);
  const wiped = resetAll(st);
  assert.deepEqual(wiped.classes, []);
  assert.equal(wiped.settings.userType, 'student', 'the intern / student choice is a preference: kept');
});
