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
    ['user_settings', { state_code: 'JHR', weekend_days: [6, 0] }],
    ['daily_entries', { day: '2026-12-01', status: 'leave', note: 'rahsia Alice' }],
    ['custom_holidays', { id: 'h1', holiday_date: '2026-12-17', name: 'Cuti Syarikat' }],
    ['disabled_holidays', { holiday_key: '2026-12-25|Hari Krismas' }],
  ]) {
    const { error } = await A.c.from(table).insert({ ...row, user_id: B.id });
    assert.ifError(error);
    const { data } = await A.c.from(table).select('user_id');
    assert.equal(data.length, 1, `${table}: A sees own row`);
    assert.equal(data[0].user_id, A.id, `${table}: spoofed user_id was replaced by the real one`);
  }

  await t.test('B cannot read A', async () => {
    for (const table of ['profiles', 'internships', 'user_settings', 'daily_entries', 'custom_holidays', 'disabled_holidays', 'sync_cursor']) {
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
  });

  if (SERVICE) {
    await t.test('deleting an account removes all its rows (cascade)', async () => {
      const admin = createClient(URL, SERVICE, opts);
      for (const u of [A, B]) assert.ifError((await admin.auth.admin.deleteUser(u.id)).error);
      const left = await admin.from('daily_entries').select('user_id').in('user_id', [A.id, B.id]);
      assert.deepEqual(left.data, []);
    });
  }
});
