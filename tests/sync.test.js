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

/* ---------- to-do list + language ---------- */
import { SyncEngine, isMissingTable, isMissingColumn } from '../js/sync.js';

function withTodos() {
  const st = sample();
  st.settings.language = 'en';
  st.todos = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Laporan', description: 'Baris 1\nBaris 2', due: '2026-12-18', priority: 'high', category: 'work', done: false, completedAt: '', createdAt: '2026-12-15T08:00:00.000Z' },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Beli kopi', description: '', due: '', priority: 'low', category: 'personal', done: true, completedAt: '2026-12-16T09:30:00.000Z', createdAt: '2026-12-16T08:00:00.000Z' },
  ];
  return st;
}

test('todos + language: state -> rows -> state round trip', () => {
  const st = withTodos();
  const rows = stateToRows(st);
  assert.equal(rows.user_settings.language, 'en');
  assert.deepEqual(rows.todos['22222222-2222-4222-8222-222222222222'], {
    id: '22222222-2222-4222-8222-222222222222', title: 'Beli kopi', description: '', due_date: null, priority: 'low', category: 'personal',
    is_completed: true, completed_at: '2026-12-16T09:30:00.000Z', created_at: '2026-12-16T08:00:00.000Z',
  });
  const back = rowsToState(rows);
  assert.deepEqual(back.todos, st.todos);
  assert.equal(back.settings.language, 'en');
  assert.ok(sameData(st, back));
  // database timestamps come back in another format: still the same data
  const fetched = normalizeFetched({ user_settings: [{ state_code: 'KDH', weekend_days: [0, 6], count_today: true, language: null }], todos: [{ ...rows.todos['22222222-2222-4222-8222-222222222222'], created_at: '2026-12-16 08:00:00+00', completed_at: '2026-12-16T09:30:00+00:00', user_id: 'u', updated_at: 'x' }] });
  assert.deepEqual(fetched.todos['22222222-2222-4222-8222-222222222222'], rows.todos['22222222-2222-4222-8222-222222222222']);
  assert.equal(fetched.user_settings.language, null);
  assert.equal(rowsToState(fetched).settings.language, '', 'never chosen in the account');
  // a task change is one upsert; deleting a task is one delete
  const st2 = withTodos();
  st2.todos[0].done = true;
  st2.todos[0].completedAt = '2026-12-16T10:00:00.000Z';
  st2.todos.pop();
  const ops = diffRows(rows, stateToRows(st2));
  assert.deepEqual(ops.map((o) => `${o.type}:${o.key}`).sort(), ['delete:todos:22222222-2222-4222-8222-222222222222', 'upsert:todos:11111111-1111-4111-8111-111111111111']);
  assert.ok(!isCloudEmpty({ ...normalizeFetched({}), todos: { a: {} } }), 'an account with only tasks is not empty');
});

test('missing-table / missing-column detection', () => {
  assert.ok(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.todos' in the schema cache" }));
  assert.ok(isMissingTable({ code: '42P01', message: 'relation "public.todos" does not exist' }));
  assert.ok(!isMissingTable({ code: '23514', message: 'violates check constraint' }));
  assert.ok(isMissingColumn({ code: 'PGRST204', message: "Could not find the 'language' column of 'user_settings' in the schema cache" }, 'language'));
  assert.ok(!isMissingColumn({ code: 'PGRST204', message: "Could not find the 'note' column" }, 'language'));
});

/** In-memory stand-in for the Supabase client; `opts` simulates a database without the new SQL. */
function fakeClient(opts) {
  const db = {};
  const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.todos' in the schema cache" };
  const missingCol = { code: 'PGRST204', message: "Could not find the 'language' column of 'user_settings' in the schema cache" };
  const from = (table) => {
    const api = {
      select: () => api,
      eq: () => api,
      order: async () => {
        if (table === 'todos' && opts.noTodos) return { data: null, error: missingTable };
        if (table === 'classes' && opts.noClasses) return { data: null, error: { ...missingTable, message: "Could not find the table 'public.classes' in the schema cache" } };
        const rows = (db[table] || []).map((r) => ({ ...r }));
        if (table === 'user_settings') rows.forEach((r) => {
          if (opts.noLanguage) delete r.language; else if (!('language' in r)) r.language = null;
          if (opts.noUserType) delete r.user_type; else if (!('user_type' in r)) r.user_type = null;
        });
        return { data: rows, error: null };
      },
      upsert: async (rows, { onConflict }) => {
        if (table === 'todos' && opts.noTodos) return { error: missingTable };
        if (table === 'classes' && opts.noClasses) return { error: missingTable };
        if (table === 'user_settings' && opts.noLanguage && rows.some((r) => 'language' in r)) return { error: missingCol };
        if (table === 'user_settings' && opts.noUserType && rows.some((r) => 'user_type' in r)) return { error: { ...missingCol, message: "Could not find the 'user_type' column of 'user_settings' in the schema cache" } };
        const keys = onConflict.split(',');
        db[table] = db[table] || [];
        for (const r of rows) {
          const i = db[table].findIndex((x) => keys.every((k) => x[k] === r[k]));
          if (i >= 0) db[table][i] = { ...db[table][i], ...r }; else db[table].push({ ...r });
        }
        return { error: null };
      },
      delete: () => {
        const d = { eq: () => d, in: async (col, ids) => { db[table] = (db[table] || []).filter((x) => !ids.includes(x[col])); return { error: null }; } };
        return d;
      },
    };
    return api;
  };
  return { db, from, auth: { refreshSession: async () => ({ error: null }) } };
}
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('database not updated yet: tasks wait on the device, nothing is lost, then upload after the SQL is run', async () => {
  const opts = { noTodos: true, noLanguage: true };
  const client = fakeClient(opts);
  const statuses = [];
  let remote = null;
  const storage = memStorage();
  const eng = new SyncEngine({ client, userId: 'user-1', storage, onStatus: (s) => statuses.push(s), onRemoteState: (s) => { remote = s; } });
  try {
    const rows = await eng.fetchRows();
    assert.equal(eng.caps.todos, false);
    assert.deepEqual(rows.todos, {});
    eng.setBaseline(null);
    const st = withTodos();
    eng.track(st);
    await eng.flush();
    // everything else is saved; the language is stripped; tasks stay queued
    assert.equal(client.db.profiles.length, 1);
    assert.equal(client.db.user_settings[0].state_code, 'KDH');
    assert.ok(!('language' in client.db.user_settings[0]));
    assert.equal(client.db.todos, undefined);
    assert.equal(eng.caps.language, false);
    assert.deepEqual(eng.pendingOps().map((o) => o.table).sort(), ['todos', 'todos']);
    assert.equal(eng.status, 'error');
    assert.equal(statuses.at(-1).dbUpdate, true);
    assert.ok(JSON.parse(storage.getItem('internTracker.queue.user-1')).length === 2, 'queue is saved on the device');
    // a download does not wipe the local tasks or flip the language back
    await eng.pull();
    assert.equal(remote.todos.length, 2);
    assert.equal(remote.settings.language, 'en');
    // the user runs the SQL file: the next check uploads everything
    opts.noTodos = false;
    opts.noLanguage = false;
    await eng.pull();
    await wait(700);
    assert.equal(eng.caps.todos, true);
    assert.equal(eng.caps.language, true);
    assert.equal(client.db.todos.length, 2);
    assert.equal(client.db.todos.find((r) => r.title === 'Beli kopi').is_completed, true);
    assert.equal(client.db.user_settings[0].language, 'en');
    assert.equal(eng.pendingCount(), 0);
    assert.equal(eng.status, 'synced');
    assert.equal(statuses.at(-1).dbUpdate, false);
    // and another device now gets the same tasks + language
    const other = new SyncEngine({ client, userId: 'user-1', storage: memStorage(), onStatus: () => {}, onRemoteState: () => {} });
    const fresh = rowsToState(await other.fetchRows());
    await other.stop();
    assert.deepEqual(fresh.todos, st.todos);
    assert.equal(fresh.settings.language, 'en');
  } finally {
    await eng.stop();
  }
});

/* ---------- student mode: timetable + intern / student choice ---------- */
function withClasses() {
  const st = withTodos();
  st.settings.userType = 'student';
  st.classes = [
    { id: 'c1', subject: 'Web', code: 'DFP40203', kind: 'lab', day: 3, start: '08:00', end: '10:00', room: 'DK 2', lecturer: 'Puan A', color: 'pink', createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 'c2', subject: 'Matematik', code: '', kind: 'lecture', day: 1, start: '14:00', end: '15:30', room: '', lecturer: '', color: 'teal', createdAt: '2026-12-02T00:00:00.000Z' },
  ];
  return st;
}

test('classes + user_type: state -> rows -> state round trip', () => {
  const st = withClasses();
  const rows = stateToRows(st);
  assert.equal(rows.user_settings.user_type, 'student');
  assert.deepEqual(rows.classes.c1, { id: 'c1', subject: 'Web', code: 'DFP40203', kind: 'lab', day_of_week: 3, start_time: '08:00', end_time: '10:00', room: 'DK 2', lecturer: 'Puan A', color: 'pink', created_at: '2026-12-01T00:00:00.000Z' });
  const back = rowsToState(rows);
  assert.deepEqual(back.classes, st.classes);
  assert.equal(back.settings.userType, 'student');
  assert.ok(sameData(st, back));
  // never chosen: null in the account, '' in the app (works as intern), no upload
  const fresh = normalizeFetched({ user_settings: [{ state_code: 'JHR', weekend_days: [6, 0], count_today: false, language: 'ms', user_type: null }] });
  assert.equal(rowsToState(fresh).settings.userType, '');
  assert.deepEqual(stateToRows(rowsToState(fresh)).user_settings, fresh.user_settings, 'nothing to upload');
  // Postgres "time" columns may come back with seconds: still the same data
  const fetched = normalizeFetched({ classes: [{ ...rows.classes.c1, start_time: '08:00:00', end_time: '10:00:00', user_id: 'u', updated_at: 'x' }] });
  assert.deepEqual(fetched.classes.c1, rows.classes.c1);
  assert.ok(!isCloudEmpty({ ...normalizeFetched({}), classes: { a: {} } }), 'an account with only classes is not empty');
});

test('database without the timetable update: classes + student choice wait on the device, then upload', async () => {
  const opts = { noClasses: true, noUserType: true };
  const client = fakeClient(opts);
  const statuses = [];
  let remote = null;
  const eng = new SyncEngine({ client, userId: 'user-2', storage: memStorage(), onStatus: (s) => statuses.push(s), onRemoteState: (s) => { remote = s; } });
  try {
    await eng.fetchRows();
    assert.equal(eng.caps.classes, false);
    assert.equal(eng.caps.todos, true, 'tasks are not affected');
    eng.setBaseline(null);
    const st = withClasses();
    eng.track(st);
    await eng.flush();
    assert.equal(client.db.todos.length, 2, 'tasks uploaded');
    assert.equal(client.db.classes, undefined);
    assert.ok(!('user_type' in client.db.user_settings[0]));
    assert.equal(client.db.user_settings[0].language, 'en', 'language still saved');
    assert.equal(eng.caps.user_type, false);
    assert.deepEqual(eng.pendingOps().map((o) => o.table), ['classes', 'classes']);
    assert.equal(statuses.at(-1).dbUpdate, true);
    await eng.pull();
    assert.equal(remote.classes.length, 2, 'download keeps the local timetable');
    assert.equal(remote.settings.userType, 'student', 'and the student choice');
    // SQL update run
    opts.noClasses = false;
    opts.noUserType = false;
    await eng.pull();
    await wait(700);
    assert.equal(client.db.classes.length, 2);
    assert.equal(client.db.user_settings[0].user_type, 'student');
    assert.equal(eng.pendingCount(), 0);
    assert.equal(statuses.at(-1).dbUpdate, false);
    const other = new SyncEngine({ client, userId: 'user-2', storage: memStorage(), onStatus: () => {}, onRemoteState: () => {} });
    const fresh = rowsToState(await other.fetchRows());
    await other.stop();
    assert.deepEqual(fresh.classes, st.classes);
    assert.equal(fresh.settings.userType, 'student');
  } finally {
    await eng.stop();
  }
});
