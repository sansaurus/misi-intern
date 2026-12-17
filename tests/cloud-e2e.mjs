// Cloud end-to-end test: real browsers + a real (local) Supabase stack.
//   npx supabase start
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<publishable key> npm run build
//   npm run preview   (other terminal)
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... npm run test:cloud
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:5173/') + '?today=2026-12-16';
const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
assert.ok(URL && KEY, 'SUPABASE_URL and SUPABASE_ANON_KEY required');

const stamp = Date.now();
const PW = 'Kasukabe#2026';
const U1 = `ahmad-${stamp}@example.com`;
const U2 = `siti-${stamp}@example.com`;
const U3 = `legacy-${stamp}@example.com`;

const browser = await chromium.launch();
const errors = [];
async function device(name, viewport = { width: 393, height: 852 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError|net::/i.test(t)) return; // expected while offline / 400 auth replies
    errors.push(`[${name}] ${t}`);
  });
  return { context, page };
}
const settle = (p, ms = 900) => p.waitForTimeout(ms);
const num = async (p, key) => { await settle(p); return parseFloat(await p.textContent(`[data-count="${key}"]`)); };
const synced = (p, timeout = 15000) => p.waitForSelector('#sync-pill.sync-synced', { timeout });
async function api(email) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PW });
  assert.ifError(error);
  return c;
}
async function login(p, email, pw = PW) {
  await p.click('[data-auth-mode="login"]').catch(() => {});
  await p.fill('#auth-email', email);
  await p.fill('#auth-password', pw);
  await p.click('[data-form="login"] [data-submit]');
}
const MAIL = process.env.MAILPIT_URL || 'http://127.0.0.1:54324';
/** Find the newest e-mail to `email` in the local mail catcher and return its first auth link. */
async function mailLink(email, kind = 'signup') {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).then((x) => x.json()).catch(() => null);
    for (const m of r?.messages || []) {
      const full = await fetch(`${MAIL}/api/v1/message/${m.ID}`).then((x) => x.json());
      const link = (full.Text || full.HTML || '').match(/https?:\/\/[^\s"'<>)]+verify\?[^\s"'<>)]+/);
      if (link && link[0].includes(`type=${kind}`)) return link[0].replace(/&amp;/g, '&');
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`no ${kind} e-mail for ${email}`);
}
/** Register; if the project requires e-mail confirmation, click the link from the e-mail. */
async function register(p, email, pw = PW, { confirm = true, student = 'Kasukabe', company = 'Tadika Futaba', type = '' } = {}) {
  await p.click('[data-auth-mode="register"]');
  if (type) await p.click(`[data-reg-type="${type}"]`);
  await p.fill('#auth-student', student);
  await p.fill('#auth-company', company);
  await p.fill('#auth-email', email);
  await p.fill('#auth-password', pw);
  await p.fill('#auth-password2', pw);
  await p.click('[data-form="register"] [data-submit]');
  if (!confirm || pw.length < 8 || !email.includes('@example.com')) return;
  const outcome = await Promise.race([
    p.waitForSelector('#tabs:not([hidden])', { timeout: 15000 }).then(() => 'in'),
    p.waitForSelector('[data-auth-msg]:not([hidden])', { timeout: 15000 }).then(() => 'confirm'),
    p.waitForSelector('[data-auth-error]:not([hidden])', { timeout: 15000 }).then(() => 'error'),
  ]);
  if (outcome === 'confirm' && /pengesahan/.test(await p.textContent('[data-auth-msg]'))) {
    await p.goto(await mailLink(email, 'signup'));
    // The e-mail link lands on the plain app address (no ?today=). Once the session
    // is stored, reopen the test address so "today" stays fixed for the counts.
    await p.waitForFunction(() => !!localStorage.getItem('internTracker.auth'), null, { timeout: 15000 });
    await p.waitForSelector('#tabs:not([hidden]), #setup-form', { timeout: 15000 }).catch(() => {});
    await p.goto(BASE);
  }
}

let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✔', name); };
console.log('Cloud E2E:', BASE, '→', URL);

const A = await device('phone-A');
const B = await device('laptop-B', { width: 1280, height: 900 });

await step('auth screen + validation + friendly errors', async () => {
  await A.page.goto(BASE);
  await A.page.waitForSelector('[data-form="login"]');
  assert.ok(await A.page.isHidden('#tabs'), 'app hidden until signed in');
  await register(A.page, 'bukan-emel', PW);
  assert.match(await A.page.textContent('[data-auth-error]'), /e-mel yang sah/);
  await A.page.fill('#auth-email', U1);
  await A.page.fill('#auth-password', '123');
  await A.page.fill('#auth-password2', '123');
  await A.page.click('[data-form="register"] [data-submit]');
  assert.match(await A.page.textContent('[data-auth-error]'), /8 aksara/);
  await A.page.fill('#auth-password', PW);
  await A.page.fill('#auth-password2', PW + 'x');
  await A.page.click('[data-form="register"] [data-submit]');
  assert.match(await A.page.textContent('[data-auth-error]'), /tidak sepadan/);
  await login(A.page, `nobody-${stamp}@example.com`, 'wrongpass1');
  await A.page.waitForFunction(() => !document.querySelector('[data-auth-error]').hidden);
  assert.match(await A.page.textContent('[data-auth-error]'), /tidak betul/);
});

await step('1. new user registration -> fresh tracker with default names', async () => {
  await register(A.page, U1);
  await A.page.waitForSelector('#setup-form', { timeout: 15000 });
  assert.equal(await A.page.textContent('#hero-title'), "Misi Intern Kasukabe!");
  assert.equal(await A.page.textContent('#hero-company'), 'Tadika Futaba');
  await synced(A.page);
  const c = await api(U1);
  const { data } = await c.from('profiles').select('student_name, company_name');
  assert.deepEqual(data, [{ student_name: 'Kasukabe', company_name: 'Tadika Futaba' }], 'exactly one profile row');
});

await step('register form: name + organisation required, used for the banner and saved to the cloud', async () => {
  const N = await device('names');
  await N.page.goto(BASE);
  await N.page.waitForSelector('[data-form="login"]');
  await N.page.click('[data-auth-mode="register"]');
  await N.page.fill('#auth-email', `nama-${stamp}@example.com`);
  await N.page.fill('#auth-password', PW);
  await N.page.fill('#auth-password2', PW);
  await N.page.click('[data-form="register"] [data-submit]');
  assert.match(await N.page.textContent('[data-auth-error]'), /nama pelajar/);
  await N.page.fill('#auth-student', 'Siti Aminah');
  await N.page.click('[data-form="register"] [data-submit]');
  assert.match(await N.page.textContent('[data-auth-error]'), /syarikat/);
  // typed values survive switching tabs
  await N.page.click('[data-auth-mode="login"]');
  await N.page.click('[data-auth-mode="register"]');
  assert.equal(await N.page.inputValue('#auth-student'), 'Siti Aminah');
  await N.page.selectOption('#auth-state', 'KDH');
  await N.page.click('[data-auth-mode="login"]');
  await N.page.click('[data-auth-mode="register"]');
  assert.equal(await N.page.inputValue('#auth-state'), 'KDH', 'state kept across tabs');
  await register(N.page, `nama-${stamp}@example.com`, PW, { student: 'Siti Aminah', company: 'XYZ Engineering Sdn. Bhd.' });
  await N.page.waitForSelector('#setup-form', { timeout: 15000 });
  assert.equal(await N.page.textContent('#hero-title'), "Misi Intern Siti Aminah!");
  assert.equal(await N.page.textContent('#hero-company'), 'XYZ Engineering Sdn. Bhd.');
  await synced(N.page);
  const c = await api(`nama-${stamp}@example.com`);
  assert.deepEqual((await c.from('profiles').select('student_name, company_name')).data, [{ student_name: 'Siti Aminah', company_name: 'XYZ Engineering Sdn. Bhd.' }]);
  const us = (await c.from('user_settings').select('state_code, weekend_days')).data;
  assert.deepEqual(us, [{ state_code: 'KDH', weekend_days: [5, 6] }], 'Kedah: state + Fri/Sat weekend saved');
  assert.match(await N.page.textContent('.hero-inner'), /Kedah/);
  // later edits in Tetapan win over the registration names, also after a reload
  await N.page.goto(BASE + '#tetapan');
  await N.page.fill('#student-input', 'Siti');
  await N.page.waitForTimeout(500); await synced(N.page);
  await N.page.reload(); await N.page.waitForSelector('#hero-title');
  assert.equal(await N.page.textContent('#hero-title'), "Misi Intern Siti!");
  await N.context.close();
});

await step('existing e-mail registration gives friendly error', async () => {
  const X = await device('x');
  await X.page.goto(BASE);
  await X.page.waitForSelector('[data-form="login"]');
  await register(X.page, U1);
  await X.page.waitForFunction(() => !document.querySelector('[data-auth-error]')?.hidden, null, { timeout: 10000 });
  assert.match(await X.page.textContent('[data-auth-error]'), /sudah didaftarkan/);
  await X.context.close();
});

await step('e-mail confirmation: unconfirmed login refused, link signs the user in', async () => {
  const E = await device('confirm');
  const email = `confirm-${stamp}@example.com`;
  await E.page.goto(BASE);
  await E.page.waitForSelector('[data-form="login"]');
  await register(E.page, email, PW, { confirm: false });
  await E.page.waitForSelector('[data-auth-msg]:not([hidden])', { timeout: 15000 });
  assert.match(await E.page.textContent('[data-auth-msg]'), /e-mel pengesahan/);
  assert.equal(await E.page.inputValue('#auth-email'), email, 'e-mail prefilled for login');
  await E.page.fill('#auth-password', PW);
  await E.page.click('[data-form="login"] [data-submit]');
  await E.page.waitForSelector('[data-auth-error]:not([hidden])');
  assert.match(await E.page.textContent('[data-auth-error]'), /belum disahkan/);
  await E.page.goto(await mailLink(email, 'signup'));
  await E.page.waitForSelector('#setup-form', { timeout: 15000 });
  assert.equal(await E.page.evaluate(() => location.hash.includes('access_token')), false, 'tokens removed from URL');
  await E.context.close();
});

await step('forgot password: reset e-mail -> set new password -> login with it', async () => {
  const F = await device('forgot');
  await F.page.goto(BASE);
  await F.page.waitForSelector('[data-form="login"]');
  await F.page.click('[data-auth-mode="forgot"]');
  await F.page.fill('#auth-email', U1);
  await F.page.click('[data-form="forgot"] [data-submit]');
  await F.page.waitForSelector('[data-auth-msg]:not([hidden])');
  await F.page.goto(await mailLink(U1, 'recovery'));
  await F.page.waitForSelector('#np1', { timeout: 15000 });
  await F.page.fill('#np1', PW + '!');
  await F.page.fill('#np2', PW + '!');
  await F.page.click('[data-new-pw] [data-submit]');
  await F.page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 15000 });
  await F.page.click('[data-tab="tetapan"]');
  await F.page.click('[data-action="logout"]');
  await F.page.waitForSelector('[data-form="login"]');
  await login(F.page, U1, PW + '!');
  await F.page.waitForSelector('#tabs:not([hidden])', { timeout: 15000 });
  // change it back for the rest of the test
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  assert.ifError((await c.auth.signInWithPassword({ email: U1, password: PW + '!' })).error);
  assert.ifError((await c.auth.updateUser({ password: PW })).error);
  await F.context.close();
});

await step('3-6. edit student + company name: banner updates instantly, saved to cloud, survives refresh', async () => {
  await A.page.fill('#setup-start', '2026-11-30');
  await A.page.fill('#setup-end', '2027-04-16');
  await A.page.click('#setup-form button[type=submit]');
  await A.page.waitForSelector('#card-baki-hari');
  await A.page.click('[data-tab="tetapan"]');
  assert.equal(await A.page.inputValue('#student-input'), 'Kasukabe');
  assert.equal(await A.page.inputValue('#company-input'), 'Tadika Futaba');
  await A.page.fill('#student-input', 'Ahmad');
  assert.equal(await A.page.textContent('#hero-title'), "Misi Intern Ahmad!", 'immediate update');
  assert.equal(await A.page.evaluate(() => getComputedStyle(document.querySelector('#hero-title')).textTransform), 'uppercase');
  await A.page.fill('#company-input', 'ABC Technology Sdn. Bhd.');
  assert.equal(await A.page.textContent('#hero-company'), 'ABC Technology Sdn. Bhd.');
  await A.page.waitForTimeout(500);
  await synced(A.page);
  const c = await api(U1);
  assert.deepEqual((await c.from('profiles').select('student_name, company_name')).data, [{ student_name: 'Ahmad', company_name: 'ABC Technology Sdn. Bhd.' }]);
  assert.deepEqual((await c.from('internships').select('start_date, end_date')).data, [{ start_date: '2026-11-30', end_date: '2027-04-16' }]);
  await A.page.reload();
  await A.page.waitForSelector('#student-input');
  assert.equal(await A.page.inputValue('#student-input'), 'Ahmad');
  assert.equal(await A.page.textContent('#hero-title'), "Misi Intern Ahmad!");
});

await step('11-12. calculations, checklist and calendar work on cloud data', async () => {
  await A.page.click('[data-tab="dashboard"]');
  assert.equal(await num(A.page, 'completed'), 12);
  assert.equal(await num(A.page, 'remaining'), 81);
  assert.equal(await num(A.page, 'hols'), 7);
  await A.page.click('[data-tab="checklist"]');
  await A.page.click('[data-toggle="2026-12-01"]'); // missed
  await A.page.click('[data-open-day="2026-12-02"]');
  await A.page.click('.modal .opt[data-v="leave"]');
  await A.page.fill('#day-note', 'MC demam');
  await A.page.waitForTimeout(500);
  await A.page.click('.modal .modal-foot [data-close]');
  await A.page.click('[data-tab="kalendar"]');
  assert.equal(await A.page.locator('.cell.missed').count(), 1);
  assert.equal(await A.page.locator('.cell.leave').count(), 1);
  await synced(A.page);
  const c = await api(U1);
  const { data } = await c.from('daily_entries').select('day, status, note').order('day');
  assert.deepEqual(data, [{ day: '2026-12-01', status: 'undone', note: '' }, { day: '2026-12-02', status: 'leave', note: 'MC demam' }]);
});

await step('9. second device logs in and restores everything', async () => {
  await B.page.goto(BASE);
  await B.page.waitForSelector('[data-form="login"]');
  await login(B.page, U1);
  await B.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  assert.equal(await B.page.textContent('#hero-title'), "Misi Intern Ahmad!");
  assert.equal(await B.page.textContent('#hero-company'), 'ABC Technology Sdn. Bhd.');
  assert.equal(await num(B.page, 'completed'), 10);
  assert.match(await B.page.textContent('#card-hari-selesai'), /Cuti Rehat \/ MC: 1 hari/);
});

await step('9. live sync: change on laptop appears on phone without reload', async () => {
  await A.page.click('[data-tab="dashboard"]');
  await B.page.click('[data-tab="tetapan"]');
  await B.page.fill('#company-input', 'XYZ Robotics');
  await B.page.click('[data-tab="checklist"]');
  await B.page.click('[data-toggle="2026-12-01"]'); // missed -> done
  await synced(B.page);
  await A.page.waitForFunction(() => document.querySelector('#hero-company')?.textContent === 'XYZ Robotics', null, { timeout: 15000 });
  assert.equal(await num(A.page, 'completed'), 11);
});

await step('offline edits are queued and uploaded when back online', async () => {
  await A.context.setOffline(true);
  await A.page.click('[data-tab="checklist"]');
  await A.page.click('[data-open-day="2026-12-03"]');
  await A.page.fill('#day-note', 'Ditulis tanpa internet');
  await A.page.waitForTimeout(500);
  await A.page.click('.modal .modal-foot [data-close]');
  await A.page.waitForSelector('#sync-pill.sync-offline', { timeout: 10000 });
  assert.match(await A.page.textContent('#sync-pill'), /menunggu/);
  await A.page.reload().catch(() => {}); // refresh while offline: data must not be lost
  await A.context.setOffline(false);
  await A.page.goto(BASE + '#checklist');
  await A.page.waitForSelector('[data-open-day="2026-12-03"] .d-note', { timeout: 15000 });
  await synced(A.page, 20000);
  await B.page.click('[data-tab="checklist"]');
  await B.page.waitForSelector('[data-open-day="2026-12-03"] .d-note', { timeout: 20000 });
  assert.equal(await B.page.textContent('[data-open-day="2026-12-03"] .d-note'), 'Ditulis tanpa internet');
});

await step('to-do list syncs between devices (add, complete, delete) and is stored per user', async () => {
  await A.page.click('[data-tab="tugasan"]');
  await A.page.waitForSelector('.todo-empty');
  const add = async (p, title, due, priority) => {
    await p.click('.todo-add-btn');
    await p.fill('#td-title', title);
    if (due) await p.fill('#td-due', due);
    await p.selectOption('#td-priority', priority);
    await p.click('[data-todo-form] button[type=submit]');
    await p.waitForSelector('#modal', { state: 'hidden' });
  };
  await add(A.page, 'Hantar laporan', '2026-12-18', 'high');
  await add(A.page, 'Tugasan tanpa tarikh', '', 'low');
  await synced(A.page);
  const c = await api(U1);
  const rows = (await c.from('todos').select('title,due_date,priority,is_completed').order('title')).data;
  assert.deepEqual(rows, [
    { title: 'Hantar laporan', due_date: '2026-12-18', priority: 'high', is_completed: false },
    { title: 'Tugasan tanpa tarikh', due_date: null, priority: 'low', is_completed: false },
  ]);
  // laptop gets them live, completes one, deletes the other
  await B.page.click('[data-tab="tugasan"]');
  await B.page.waitForFunction(() => document.querySelectorAll('.todo-card').length === 2, null, { timeout: 15000 });
  const id = await B.page.$eval('.todo-card:has-text("Hantar laporan")', (e) => e.dataset.todoId);
  await B.page.click(`[data-todo-toggle="${id}"]`);
  const id2 = await B.page.$eval('.todo-card:has-text("tanpa tarikh")', (e) => e.dataset.todoId);
  await B.page.click(`[data-todo-del="${id2}"]`);
  await B.page.click('#modal [data-ok]');
  await synced(B.page);
  await A.page.waitForFunction(() => document.querySelectorAll('.todo-card').length === 1 && document.querySelector('.todo-card.is-done'), null, { timeout: 15000 });
  assert.equal(await num(A.page, 'todoDone'), 1);
  const after = (await c.from('todos').select('title,is_completed,completed_at')).data;
  assert.equal(after.length, 1);
  assert.equal(after[0].is_completed, true);
  assert.ok(after[0].completed_at);
});

await step('language syncs between devices and never touches the data', async () => {
  await B.page.click('.lang-toggle [data-lang="en"]');
  assert.equal(await B.page.getAttribute('html', 'lang'), 'en');
  await synced(B.page);
  const c = await api(U1);
  assert.equal((await c.from('user_settings').select('language').single()).data.language, 'en');
  await A.page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 15000 });
  assert.match(await A.page.textContent('.todo-hero h2'), /My To-Do List/);
  assert.equal(await A.page.textContent('#hero-company'), 'XYZ Robotics', 'user text unchanged');
  assert.equal(await A.page.$$eval('.todo-title', (e) => e.map((x) => x.textContent).join()), 'Hantar laporan', 'task title unchanged');
  await A.page.click('[data-tab="dashboard"]');
  assert.equal(await num(A.page, 'completed'), 11, 'calculations unchanged');
  // back to Bahasa Melayu from the phone's Settings
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('#language-card [data-lang="ms"]');
  await synced(A.page);
  await B.page.waitForFunction(() => document.documentElement.lang === 'ms', null, { timeout: 15000 });
  assert.equal((await c.from('user_settings').select('language').single()).data.language, 'ms');
});

await step('student mode + class timetable sync between devices (add, edit, delete)', async () => {
  const c = await api(U1);
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-user-type="student"]');
  await synced(A.page);
  assert.equal((await c.from('user_settings').select('user_type').single()).data.user_type, 'student');
  // the laptop switches to semester wording + gets the Timetable tab live
  await B.page.waitForSelector('[data-tab="jadual"]', { timeout: 15000 });
  assert.match(await B.page.textContent('#hero-title'), /Misi Semester/);
  await B.page.click('[data-tab="jadual"]');
  await B.page.click('[data-action="tt-add"]');
  await B.page.fill('#cl-subject', 'Pengaturcaraan Web');
  await B.page.fill('#cl-code', 'DFP40203');
  await B.page.fill('#cl-start', '08:00');
  await B.page.fill('#cl-end', '10:00');
  await B.page.fill('#cl-room', 'DK 2');
  await B.page.click('[data-class-form] button[type=submit]');
  await B.page.waitForSelector('#modal', { state: 'hidden' });
  await synced(B.page);
  const rows = (await c.from('classes').select('subject,code,day_of_week,start_time,end_time,room')).data;
  assert.deepEqual(rows, [{ subject: 'Pengaturcaraan Web', code: 'DFP40203', day_of_week: 3, start_time: '08:00', end_time: '10:00', room: 'DK 2' }]);
  // phone gets it live, edits the room
  await A.page.click('[data-tab="jadual"]');
  await A.page.waitForSelector('.cls-card', { timeout: 15000 });
  const id = await A.page.$eval('.cls-card', (e) => e.dataset.classId);
  await A.page.click(`[data-tt-edit="${id}"]`);
  await A.page.fill('#cl-room', 'Makmal 3');
  await A.page.click('[data-class-form] button[type=submit]');
  await A.page.waitForSelector('#modal', { state: 'hidden' });
  await synced(A.page);
  await B.page.waitForSelector('.cls-card:has-text("Makmal 3")', { timeout: 15000 });
  // laptop deletes it
  await B.page.click(`[data-tt-del="${id}"]`);
  await B.page.click('#modal [data-ok]');
  await synced(B.page);
  await A.page.waitForSelector('.tt-view .todo-empty', { timeout: 15000 });
  assert.deepEqual((await c.from('classes').select('id')).data, []);
  // back to intern for the rest of the run
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-user-type="intern"]');
  await synced(A.page);
  await B.page.waitForFunction(() => !document.querySelector('[data-tab="jadual"]'), null, { timeout: 15000 });
  assert.equal((await c.from('user_settings').select('user_type').single()).data.user_type, 'intern');
});

await step('13. CSV export still works when signed in', async () => {
  await A.page.click('[data-tab="tetapan"]');
  const [dl] = await Promise.all([A.page.waitForEvent('download'), A.page.click('[data-action="export-csv"]')]);
  const csv = await readFile(await dl.path(), 'utf8');
  assert.ok(csv.includes('Nama Pelajar,Ahmad'));
  assert.ok(csv.includes('Syarikat,XYZ Robotics'));
  assert.ok(csv.includes('2026-12-03,Khamis,Hari Bekerja,,Selesai,Tidak,Ditulis tanpa internet'));
});

await step('14. reset progress clears cloud days but keeps names + dates', async () => {
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-action="reset-progress"]');
  await A.page.click('.modal [data-ok]');
  await A.page.waitForTimeout(300);
  await synced(A.page);
  const c = await api(U1);
  assert.deepEqual((await c.from('daily_entries').select('day')).data, []);
  assert.equal((await c.from('profiles').select('student_name').single()).data.student_name, 'Ahmad');
  assert.equal((await c.from('internships').select('start_date').single()).data.start_date, '2026-11-30');
  await B.page.click('[data-tab="dashboard"]');
  await B.page.waitForFunction(() => document.querySelector('[data-count="completed"]')?.textContent === '12', null, { timeout: 15000 });
});

await step('2. logout clears this device; login again restores', async () => {
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-action="logout"]');
  await A.page.waitForSelector('[data-form="login"]');
  const keys = await A.page.evaluate(() => Object.keys(localStorage));
  assert.ok(!keys.some((k) => k.startsWith('internTracker.v1.user.')), 'cached cloud copy removed on logout');
  assert.ok(!keys.includes('internTracker.auth'), 'session removed');
  await A.page.reload();
  await A.page.waitForSelector('[data-form="login"]');
});

await step('language + tasks come back after logout / login (account setting wins over the device)', async () => {
  // account language -> English (from the laptop); this phone's login page is in BM
  await B.page.click('.lang-toggle [data-lang="en"]');
  await synced(B.page);
  assert.equal(await A.page.getAttribute('html', 'lang'), 'ms');
  await login(A.page, U1);
  await A.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  assert.equal(await A.page.getAttribute('html', 'lang'), 'en');
  await A.page.click('[data-tab="tugasan"]');
  assert.equal(await A.page.$$eval('.todo-title', (e) => e.map((x) => x.textContent).join()), 'Hantar laporan');
  await A.page.click('.lang-toggle [data-lang="ms"]');
  await synced(A.page);
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-action="logout"]');
  await A.page.waitForSelector('[data-form="login"]');
});

await step('7-8. second account is completely separate', async () => {
  await register(A.page, U2, PW, { type: 'student' });
  await A.page.waitForSelector('#setup-form', { timeout: 15000 });
  assert.equal(await A.page.textContent('#hero-title'), 'Misi Semester Kasukabe!', 'no data from the other account; registered as a student');
  assert.ok(await A.page.$('[data-tab="jadual"]'), 'student chosen on the register form');
  await synced(A.page);
  assert.equal((await (await api(U2)).from('user_settings').select('user_type').single()).data.user_type, 'student');
  const c2 = await api(U2);
  const c1 = await api(U1);
  const uid1 = (await c1.auth.getUser()).data.user.id;
  for (const t of ['profiles', 'internships', 'user_settings', 'daily_entries', 'custom_holidays', 'disabled_holidays', 'todos', 'classes']) {
    assert.deepEqual((await c2.from(t).select('*').eq('user_id', uid1)).data, [], `${t} leaked to other user`);
  }
  // the new account sees an empty to-do list, not Ahmad's tasks
  await A.page.click('[data-tab="tugasan"]');
  await A.page.waitForSelector('.todo-empty');
  assert.equal((await c1.from('todos').select('id')).data.length, 1, 'user 1 tasks intact');
  const del = await c2.from('profiles').delete().eq('user_id', uid1).select();
  assert.deepEqual(del.data, []);
  assert.equal((await c1.from('profiles').select('student_name').single()).data.student_name, 'Ahmad', 'user 1 data intact');
  await A.page.click('[data-tab="tetapan"]');
  await A.page.click('[data-action="logout"]');
  await A.page.waitForSelector('[data-form="login"]');
});

await step('10. existing localStorage (v1) data migrates into a new account', async () => {
  const L = await device('old-browser');
  await L.page.goto(BASE + '&nosw');
  await L.page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('internTracker.v1', JSON.stringify({
      version: 1,
      settings: { startDate: '2026-11-30', endDate: '2027-04-16', state: 'KDH', weekendDays: [6, 0], countToday: false, title: 'MISI INTERN NURUL!', company: 'Syarikat Lama Sdn Bhd' },
      holidays: { custom: [{ id: 'old1', date: '2026-12-18', name: 'Hari Keluarga' }], disabled: [] },
      days: { '2026-12-04': { status: 'leave', note: 'Kenduri' } },
      ui: { tab: 'dashboard' },
    }));
  });
  await L.page.reload();
  await L.page.waitForSelector('[data-form="login"]');
  assert.match(await L.page.textContent('[data-auth-msg]'), /selamat/);
  await L.page.click('[data-auth-mode="register"]');
  assert.equal(await L.page.inputValue('#auth-student'), 'Nurul', 'register form pre-filled from browser data');
  assert.equal(await L.page.inputValue('#auth-company'), 'Syarikat Lama Sdn Bhd');
  assert.equal(await L.page.inputValue('#auth-state'), 'KDH');
  await register(L.page, U3, PW, { student: 'Nurul Lain', company: 'Lain' });
  await L.page.waitForSelector('.modal [data-pick="migrate"]', { timeout: 15000 });
  assert.match(await L.page.textContent('.modal'), /Nurul/);
  await L.page.click('.modal [data-pick="migrate"]');
  await L.page.waitForSelector('#card-baki-hari');
  assert.equal(await L.page.textContent('#hero-title'), "Misi Intern Nurul!");
  assert.match(await L.page.textContent('#hero-meta'), /Kedah/);
  await synced(L.page);
  const c = await api(U3);
  assert.equal((await c.from('profiles').select('student_name').single()).data.student_name, 'Nurul');
  assert.equal((await c.from('user_settings').select('state_code').single()).data.state_code, 'KDH');
  assert.deepEqual((await c.from('daily_entries').select('day,status,note')).data, [{ day: '2026-12-04', status: 'leave', note: 'Kenduri' }]);
  assert.deepEqual((await c.from('custom_holidays').select('id,holiday_date,name')).data, [{ id: 'old1', holiday_date: '2026-12-18', name: 'Hari Keluarga' }]);
  assert.ok(await L.page.evaluate(() => !!localStorage.getItem('internTracker.v1')), 'original browser data kept');
  // logging in again does not ask again / does not duplicate
  await L.page.reload();
  await L.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  assert.equal(await L.page.locator('.modal[open]').count(), 0);
  assert.equal((await c.from('daily_entries').select('day')).data.length, 1);
  await L.context.close();
});

await step('10. migration never overwrites existing cloud data without confirmation', async () => {
  const L = await device('conflict-browser');
  await L.page.goto(BASE + '&nosw');
  await L.page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('internTracker.v1', JSON.stringify({ settings: { startDate: '2027-01-04', endDate: '2027-02-26', title: 'MISI INTERN LOCAL!', company: 'Local Co' }, days: {} }));
  });
  await L.page.reload();
  await L.page.waitForSelector('[data-form="login"]');
  await login(L.page, U1);
  await L.page.waitForSelector('.modal [data-pick="cloud"]', { timeout: 15000 });
  // Replace: cancelling the typed confirmation keeps the cloud
  await L.page.click('.modal [data-pick="replace"]');
  await L.page.waitForSelector('#confirm-text');
  assert.ok(await L.page.isDisabled('.modal [data-ok]'));
  await L.page.click('.modal .modal-foot [data-close]');
  await L.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  assert.equal(await L.page.textContent('#hero-title'), "Misi Intern Ahmad!", 'cloud data kept');
  await L.page.waitForTimeout(1500);
  const c = await api(U1);
  assert.equal((await c.from('internships').select('start_date').single()).data.start_date, '2026-11-30', 'cloud untouched');
  assert.ok((await L.page.evaluate(() => localStorage.getItem('internTracker.v1'))).includes('Local Co'), 'browser data untouched');
  await L.context.close();
});

await step('10. "replace cloud data" works only after typing GANTI, and removes stale rows', async () => {
  const L = await device('replace-browser');
  await L.page.goto(BASE + '&nosw');
  await L.page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('internTracker.v1', JSON.stringify({ settings: { startDate: '2027-01-04', endDate: '2027-02-26', studentName: 'Nurul Baru', company: 'Syarikat Baru' }, days: { '2027-01-05': { note: 'hari kedua' } } }));
  });
  await L.page.reload();
  await L.page.waitForSelector('[data-form="login"]');
  await login(L.page, U3); // U3 already has cloud data (Nurul, Kedah, a custom holiday)
  await L.page.waitForSelector('.modal [data-pick="replace"]', { timeout: 15000 });
  await L.page.click('.modal [data-pick="replace"]');
  await L.page.fill('#confirm-text', 'GANTI');
  await L.page.click('.modal [data-ok]');
  await L.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  assert.equal(await L.page.textContent('#hero-title'), "Misi Intern Nurul Baru!");
  await synced(L.page);
  const c = await api(U3);
  assert.equal((await c.from('internships').select('start_date').single()).data.start_date, '2027-01-04');
  assert.deepEqual((await c.from('daily_entries').select('day,note')).data, [{ day: '2027-01-05', note: 'hari kedua' }]);
  assert.deepEqual((await c.from('custom_holidays').select('id')).data, [], 'old cloud-only rows removed');
  assert.equal((await c.from('profiles').select('user_id')).data.length, 1, 'no duplicate profile');
  await L.context.close();
});

await step('15. responsive: auth + app, no horizontal scroll (320px, tablet, desktop)', async () => {
  const R = await device('small', { width: 320, height: 640 });
  await R.page.goto(BASE);
  await R.page.waitForSelector('[data-form="login"]');
  assert.ok((await R.page.evaluate(() => document.documentElement.scrollWidth)) <= 320);
  await login(R.page, U1);
  await R.page.waitForSelector('#card-baki-hari', { timeout: 15000 });
  for (const vp of [{ width: 320, height: 640 }, { width: 820, height: 1180 }, { width: 1440, height: 900 }]) {
    await R.page.setViewportSize(vp);
    for (const t of ['dashboard', 'checklist', 'kalendar', 'cuti', 'tetapan']) {
      await R.page.click(`[data-tab="${t}"]`);
      const sw = await R.page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(sw <= vp.width, `${t} @${vp.width}: ${sw}`);
    }
  }
  await R.context.close();
});

await step('14. full reset (typed confirmation) resets names in the cloud too', async () => {
  await B.page.click('[data-tab="tetapan"]');
  await B.page.click('[data-action="reset-all"]');
  await B.page.fill('#confirm-text', 'RESET');
  await B.page.click('.modal [data-ok]');
  await B.page.waitForSelector('#setup-form');
  await synced(B.page);
  const c = await api(U1);
  assert.deepEqual((await c.from('profiles').select('student_name, company_name')).data, [{ student_name: 'Kasukabe', company_name: 'Tadika Futaba' }]);
  assert.deepEqual((await c.from('internships').select('start_date')).data, [{ start_date: null }]);
  assert.deepEqual((await c.from('todos').select('id')).data, [], 'tasks wiped in the cloud');
  assert.ok(['ms', 'en'].includes((await c.from('user_settings').select('language').single()).data.language), 'language kept');
});

await step('PWA: manifest, icons and service worker', async () => {
  const P = await device('pwa');
  await P.page.goto(BASE);
  const manifest = await P.page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of manifest.icons) assert.equal((await P.page.request.get(new globalThis.URL(i.src, BASE).href)).status(), 200);
  await P.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true), null, { timeout: 10000 });
  const scope = await P.page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  assert.ok(scope.startsWith('http://localhost:5173/'));
  await P.page.reload();
  assert.ok(await P.page.evaluate(() => !!navigator.serviceWorker.controller), 'page controlled by service worker');
  await P.context.setOffline(true);
  await P.page.reload();
  await P.page.waitForSelector('#hero', { timeout: 10000 });
  assert.ok((await P.page.textContent('#hero-title')).length > 0, 'app shell loads offline');
  await P.context.close();
});

assert.deepEqual(errors, [], 'browser errors');
console.log(`\nCloud E2E passed: ${passed} steps, 0 browser errors`);
await browser.close();
