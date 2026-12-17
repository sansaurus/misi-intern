// Security test for the Supabase schema (Row Level Security + owner trigger).
// Runs against a LOCAL Supabase stack:  npx supabase start && npm run test:rls
// Needs SUPABASE_URL + SUPABASE_ANON_KEY (public key) and, only for cleanup,
// SUPABASE_SERVICE_ROLE_KEY. These come from `npx supabase status -o env`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const skip = !URL || !KEY ? 'SUPABASE_URL / SUPABASE_ANON_KEY not set' : false;

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const stamp = Date.now();

async function newUser(tag) {
  const email = `${tag}-${stamp}@example.com`;
  const password = 'Kasukabe#2026';
  if (SERVICE) {
    // e-mail confirmation may be on: create an already-confirmed user (test only).
    const admin = createClient(URL, SERVICE, opts);
    assert.ifError((await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
  } else {
    assert.ifError((await createClient(URL, KEY, opts).auth.signUp({ email, password })).error);
  }
  const c = createClient(URL, KEY, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  return { c, id: data.user.id };
}

test('RLS: users can only see and change their own rows', { skip }, async (t) => {
  const A = await newUser('alice');
  const B = await newUser('bob');

  // A writes one row in every table, trying to spoof B's user_id.
  for (const [table, row] of [
    ['profiles', { student_name: 'Alice', company_name: 'ABC Sdn. Bhd.' }],
    ['internships', { start_date: '2026-11-30', end_date: '2027-04-16' }],
    ['user_settings', { state_code: 'JHR', weekend_days: [6, 0], language: 'en', user_type: 'student' }],
    ['daily_entries', { day: '2026-12-01', status: 'leave', note: 'rahsia Alice' }],
    ['custom_holidays', { id: 'h1', holiday_date: '2026-12-17', name: 'Cuti Syarikat' }],
    ['disabled_holidays', { holiday_key: '2026-12-25|Hari Krismas' }],
    ['todos', { id: 't1', title: 'Tugasan rahsia Alice', description: 'peribadi', due_date: '2026-12-18', priority: 'high', category: 'work' }],
    ['classes', { id: 'k1', subject: 'Kelas rahsia Alice', code: 'DFP40203', kind: 'lab', day_of_week: 3, start_time: '08:00', end_time: '10:00', room: 'DK 2', lecturer: 'Puan A', color: 'pink' }],
  ]) {
    const { error } = await A.c.from(table).insert({ ...row, user_id: B.id });
    assert.ifError(error);
    const { data } = await A.c.from(table).select('user_id');
    assert.equal(data.length, 1, `${table}: A sees own row`);
    assert.equal(data[0].user_id, A.id, `${table}: spoofed user_id was replaced by the real one`);
  }

  await t.test('B cannot read A', async () => {
    for (const table of ['profiles', 'internships', 'user_settings', 'daily_entries', 'custom_holidays', 'disabled_holidays', 'todos', 'classes', 'sync_cursor']) {
      const { data, error } = await B.c.from(table).select('*').eq('user_id', A.id);
      assert.ifError(error);
      assert.deepEqual(data, [], `${table} leaked`);
    }
  });

  await t.test('B cannot update or delete A', async () => {
    const up = await B.c.from('daily_entries').update({ note: 'hacked' }).eq('user_id', A.id).select();
    assert.deepEqual(up.data, []);
    const del = await B.c.from('daily_entries').delete().eq('user_id', A.id).select();
    assert.deepEqual(del.data, []);
    const del2 = await B.c.from('profiles').delete().eq('user_id', A.id).select();
    assert.deepEqual(del2.data, []);
    // upsert on A's primary key just creates B's own row
    await B.c.from('daily_entries').upsert({ user_id: A.id, day: '2026-12-01', note: 'bob' }, { onConflict: 'user_id,day' });
    const { data } = await A.c.from('daily_entries').select('note');
    assert.deepEqual(data, [{ note: 'rahsia Alice' }], 'A data unchanged');
    const mine = await B.c.from('daily_entries').select('user_id,note');
    assert.deepEqual(mine.data, [{ user_id: B.id, note: 'bob' }]);
  });

  await t.test('to-do list: B cannot read, edit, complete or delete A\'s tasks', async () => {
    assert.deepEqual((await B.c.from('todos').select('*')).data, [], 'B sees no tasks at all');
    assert.deepEqual((await B.c.from('todos').update({ title: 'hacked', is_completed: true }).eq('user_id', A.id).select()).data, []);
    assert.deepEqual((await B.c.from('todos').update({ is_completed: true }).eq('id', 't1').select()).data, []);
    assert.deepEqual((await B.c.from('todos').delete().eq('id', 't1').select()).data, []);
    // same task id, spoofed owner: becomes B's own separate task
    assert.ifError((await B.c.from('todos').upsert({ user_id: A.id, id: 't1', title: 'Bob punya' }, { onConflict: 'user_id,id' })).error);
    const a = await A.c.from('todos').select('id,title,is_completed,user_id');
    assert.deepEqual(a.data, [{ id: 't1', title: 'Tugasan rahsia Alice', is_completed: false, user_id: A.id }], 'A task unchanged');
    const b = await B.c.from('todos').select('id,title,user_id');
    assert.deepEqual(b.data, [{ id: 't1', title: 'Bob punya', user_id: B.id }]);
    // B cannot read A's language either
    assert.deepEqual((await B.c.from('user_settings').select('language').eq('user_id', A.id)).data, []);
    assert.equal((await A.c.from('user_settings').select('language').single()).data.language, 'en');
  });

  await t.test("timetable: B cannot read, edit or delete A's classes", async () => {
    assert.deepEqual((await B.c.from('classes').select('*')).data, [], 'B sees no classes at all');
    assert.deepEqual((await B.c.from('classes').update({ room: 'hacked' }).eq('user_id', A.id).select()).data, []);
    assert.deepEqual((await B.c.from('classes').update({ room: 'hacked' }).eq('id', 'k1').select()).data, []);
    assert.deepEqual((await B.c.from('classes').delete().eq('id', 'k1').select()).data, []);
    assert.ifError((await B.c.from('classes').upsert({ user_id: A.id, id: 'k1', subject: 'Bob punya', day_of_week: 1, start_time: '09:00', end_time: '10:00' }, { onConflict: 'user_id,id' })).error);
    const a = await A.c.from('classes').select('id,subject,room,user_id');
    assert.deepEqual(a.data, [{ id: 'k1', subject: 'Kelas rahsia Alice', room: 'DK 2', user_id: A.id }], 'A class unchanged');
    assert.deepEqual((await B.c.from('classes').select('id,subject,user_id')).data, [{ id: 'k1', subject: 'Bob punya', user_id: B.id }]);
    assert.deepEqual((await B.c.from('user_settings').select('user_type').eq('user_id', A.id)).data, []);
    assert.equal((await A.c.from('user_settings').select('user_type').single()).data.user_type, 'student');
  });

  await t.test('owner cannot be changed by update', async () => {
    const r = await A.c.from('profiles').update({ user_id: B.id }).eq('user_id', A.id).select('user_id');
    assert.ok(r.error || r.data?.[0]?.user_id === A.id);
  });

  await t.test('logged-out (anon) sees nothing and cannot write', async () => {
    const anon = createClient(URL, KEY, opts);
    for (const table of ['profiles', 'daily_entries']) {
      const { data, error } = await anon.from(table).select('*');
      assert.ok(error || data.length === 0, `anon read ${table}`);
    }
    const ins = await anon.from('daily_entries').insert({ day: '2026-12-02', note: 'x' });
    assert.ok(ins.error, 'anon insert must fail');
  });

  await t.test('sync_cursor is read-only for users and bumps on change', async () => {
    const before = (await A.c.from('sync_cursor').select('version').single()).data.version;
    await A.c.from('daily_entries').upsert({ day: '2026-12-03', status: 'done' }, { onConflict: 'user_id,day' });
    const after = (await A.c.from('sync_cursor').select('version').single()).data.version;
    assert.ok(after > before);
    const w = await A.c.from('sync_cursor').update({ version: 0 }).eq('user_id', A.id).select();
    assert.ok(w.error || w.data.length === 0, 'users cannot write the cursor');
  });

  await t.test('database validates data', async () => {
    assert.ok((await A.c.from('daily_entries').insert({ day: '2026-12-04', status: 'hacked' })).error);
    assert.ok((await A.c.from('internships').update({ start_date: '2027-05-01' }).eq('user_id', A.id)).error, 'end before start rejected');
    assert.ok((await A.c.from('user_settings').update({ weekend_days: [0, 1, 2, 3, 4, 5, 6] }).eq('user_id', A.id)).error);
    assert.ok((await A.c.from('user_settings').update({ state_code: 'XXX' }).eq('user_id', A.id)).error);
    assert.ok((await A.c.from('user_settings').update({ language: 'fr' }).eq('user_id', A.id)).error, 'only ms / en');
    assert.ok((await A.c.from('todos').insert({ id: 't2', title: '   ' })).error, 'empty title rejected');
    assert.ok((await A.c.from('todos').insert({ id: 't3', title: 'x', priority: 'urgent' })).error, 'bad priority rejected');
    assert.ok((await A.c.from('todos').insert({ id: 't4', title: 'x', category: 'party' })).error, 'bad category rejected');
    assert.ok((await A.c.from('todos').insert({ id: 't5', title: 'x'.repeat(201) })).error, 'title too long rejected');
    const ok = await A.c.from('todos').insert({ id: 't6', title: 'Tiada tarikh akhir' }).select('due_date,priority,category,is_completed').single();
    assert.ifError(ok.error);
    assert.deepEqual(ok.data, { due_date: null, priority: 'medium', category: 'other', is_completed: false }, 'no due date is allowed; defaults');
    const before = (await A.c.from('sync_cursor').select('version').single()).data.version;
    await A.c.from('todos').update({ is_completed: true }).eq('id', 't6');
    assert.ok((await A.c.from('sync_cursor').select('version').single()).data.version > before, 'task changes notify other devices');
    assert.ok((await A.c.from('user_settings').update({ user_type: 'teacher' }).eq('user_id', A.id)).error, 'only intern / student');
    const cls = (x) => ({ id: x, subject: 'Web', day_of_week: 1, start_time: '08:00', end_time: '09:00' });
    assert.ok((await A.c.from('classes').insert({ ...cls('k2'), subject: '  ' })).error, 'empty subject rejected');
    assert.ok((await A.c.from('classes').insert({ ...cls('k3'), day_of_week: 7 })).error, 'bad day rejected');
    assert.ok((await A.c.from('classes').insert({ ...cls('k4'), start_time: '8:00' })).error, 'bad time rejected');
    assert.ok((await A.c.from('classes').insert({ ...cls('k5'), end_time: '07:00' })).error, 'end before start rejected');
    assert.ok((await A.c.from('classes').insert({ ...cls('k6'), kind: 'party' })).error, 'bad type rejected');
    assert.ok((await A.c.from('classes').insert({ ...cls('k7'), color: 'neon' })).error, 'bad colour rejected');
    const k8 = await A.c.from('classes').insert(cls('k8')).select('kind,color,code,room').single();
    assert.ifError(k8.error);
    assert.deepEqual(k8.data, { kind: 'lecture', color: 'teal', code: '', room: '' });
    const v = (await A.c.from('sync_cursor').select('version').single()).data.version;
    await A.c.from('classes').update({ room: 'BK 1' }).eq('id', 'k8');
    assert.ok((await A.c.from('sync_cursor').select('version').single()).data.version > v, 'class changes notify other devices');
  });

  if (SERVICE) {
    await t.test('deleting an account removes all its rows (cascade)', async () => {
      const admin = createClient(URL, SERVICE, opts);
      for (const u of [A, B]) assert.ifError((await admin.auth.admin.deleteUser(u.id)).error);
      const left = await admin.from('daily_entries').select('user_id').in('user_id', [A.id, B.id]);
      assert.deepEqual(left.data, []);
      assert.deepEqual((await admin.from('todos').select('user_id').in('user_id', [A.id, B.id])).data, []);
      assert.deepEqual((await admin.from('classes').select('user_id').in('user_id', [A.id, B.id])).data, []);
    });
  }
});
