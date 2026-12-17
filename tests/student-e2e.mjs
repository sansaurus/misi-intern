// End-to-end test for student (semester) mode: intern / student choice, class
// timetable, today's classes, reminders, calendar export, semester break and
// the timetable photo (real Chromium, local mode, fake clock).
// Run: npm start (in another terminal) then npm run test:student
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const SHOTS = process.env.SHOTS_DIR || '';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
await context.grantPermissions(['notifications'], { origin: new URL(BASE).origin });
// Record notifications instead of showing them.
await context.addInitScript(() => {
  window.__notes = [];
  const rec = (title, o) => window.__notes.push({ title, body: o?.body || '', tag: o?.tag || '' });
  if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.showNotification = function (title, o) { rec(title, o); return Promise.resolve(); };
  if (window.Notification) {
    const N = function (title, o) { rec(title, o); };
    N.permission = 'granted';
    N.requestPermission = () => Promise.resolve('granted');
    window.Notification = N;
  }
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
// Wednesday 16 Dec 2026, 7:00 in the morning (phone's local time)
await page.clock.install({ time: new Date(2026, 11, 16, 7, 0, 0) });

let n = 0;
const go = async (hash = '#dashboard') => {
  await page.goto(`${BASE}?r=${++n}${hash}`);
  await page.waitForSelector('#hero h1');
};
const settle = (ms = 400) => page.waitForTimeout(ms);
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('internTracker.v1')));
const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const closed = async () => { await page.waitForSelector('#modal', { state: 'hidden' }); await settle(150); };
const tabs = () => page.$$eval('.tab', (els) => els.map((e) => e.dataset.tab));
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✔', name); };

async function addClass({ subject, code = '', kind = 'lecture', days = [], start, end, room = '', lecturer = '', keepDefaultDay = true }) {
  await page.click('[data-action="tt-add"]');
  await page.waitForSelector('[data-class-form]');
  await page.fill('#cl-subject', subject);
  await page.dispatchEvent('#cl-subject', 'change');
  if (code) await page.fill('#cl-code', code);
  await page.selectOption('#cl-kind', kind);
  if (!keepDefaultDay) await page.uncheck('[name="days"][value="3"]');
  for (const d of days) await page.check(`[name="days"][value="${d}"]`);
  await page.fill('#cl-start', start);
  await page.fill('#cl-end', end);
  if (room) await page.fill('#cl-room', room);
  if (lecturer) await page.fill('#cl-lecturer', lecturer);
  await page.click('[data-class-form] button[type=submit]');
  await closed();
}

if (SHOTS) await mkdir(SHOTS, { recursive: true });
console.log('Student mode E2E:', BASE);

await step('setup: intern by default; choosing student changes wording and adds the Timetable tab', async () => {
  await go();
  await page.evaluate(() => localStorage.clear());
  await go();
  await page.waitForSelector('#setup-form, [data-action="use-local"]');
  if (await page.isVisible('[data-action="use-local"]')) await page.click('[data-action="use-local"]');
  await page.waitForSelector('#setup-form');
  assert.equal(await page.getAttribute('[data-user-type="intern"]', 'aria-pressed'), 'true');
  assert.match(await page.textContent('#hero h1'), /Misi Intern/);
  assert.equal((await tabs()).length, 6);
  await page.click('[data-user-type="student"]');
  assert.match(await page.textContent('#hero h1'), /Misi Semester/);
  assert.match(await page.textContent('.setup .bubble'), /semester/);
  assert.deepEqual(await tabs(), ['dashboard', 'jadual', 'checklist', 'kalendar', 'cuti', 'tugasan', 'tetapan']);
  assert.match(await page.textContent('[data-tab="jadual"]'), /Jadual Kelas/);
  await page.fill('#setup-start', '2026-11-30');
  await page.fill('#setup-end', '2027-04-16');
  await page.click('#setup-form button[type=submit]');
  await page.waitForSelector('#tt-today');
  assert.match(await page.textContent('#tt-today'), /Masukkan jadual kelas/);
  assert.match(await page.textContent('#card-baki-minggu'), /minggu kuliah/);
  assert.equal((await saved()).settings.userType, 'student');
  assert.match(await page.title(), /MisiKu – Penjejak Semester/);
});

await step('timetable: empty state, then add a class on two days at once', async () => {
  await page.click('#tt-today [data-tab="jadual"]');
  await page.waitForSelector('.tt-view .todo-empty');
  await addClass({ subject: 'Pengaturcaraan Web', code: 'DFP40203', days: [1], start: '08:00', end: '10:00', room: 'DK 2', lecturer: 'Puan Aminah' });
  const st = await saved();
  assert.equal(st.classes.length, 2);
  assert.deepEqual(st.classes.map((c) => c.day).sort(), [1, 3]);
  assert.ok(st.classes.every((c) => c.subject === 'Pengaturcaraan Web' && c.code === 'DFP40203' && c.start === '08:00' && c.end === '10:00'));
  assert.equal(st.classes[0].color, st.classes[1].color);
  // today (Wednesday) is selected and shows the class
  assert.equal(await page.getAttribute('[data-tt-day="3"]', 'aria-pressed'), 'true');
  assert.equal(await page.$$eval('.cls-card', (e) => e.length), 1);
  assert.match(await page.textContent('.cls-card'), /8:00 pg.*10:00 pg.*Pengaturcaraan Web.*DFP40203.*Kuliah.*DK 2.*Puan Aminah/s);
});

await step('form checks: subject required, end after start, overlap warning (still saveable)', async () => {
  await page.click('[data-action="tt-add"]');
  await page.waitForSelector('[data-class-form]');
  await page.click('[data-class-form] button[type=submit]');
  assert.match(await page.textContent('[data-class-form] [data-err]'), /nama subjek/);
  await page.fill('#cl-subject', 'Matematik Diskret');
  await page.fill('#cl-start', '11:00');
  await page.fill('#cl-end', '10:00');
  await page.click('[data-class-form] button[type=submit]');
  assert.match(await page.textContent('[data-class-form] [data-err]'), /selepas masa mula/);
  await page.fill('#cl-start', '09:00');
  await page.fill('#cl-end', '11:00');
  assert.ok(await page.isVisible('[data-overlap]'));
  assert.match(await page.textContent('[data-overlap]'), /Bertindih.*Pengaturcaraan Web/);
  await page.fill('#cl-code', 'DBM30033');
  await page.selectOption('#cl-kind', 'tutorial');
  await page.click('[data-class-form] button[type=submit]');
  await closed();
  assert.equal((await saved()).classes.length, 3);
  assert.equal(await page.$$eval('.cls-card', (e) => e.length), 2);
});

await step('same subject reuses code / lecturer / colour; edit and delete', async () => {
  await addClass({ subject: 'Pengaturcaraan Web', kind: 'lab', days: [5], keepDefaultDay: false, start: '14:00', end: '17:00', room: 'Makmal 2' });
  let st = await saved();
  const lab = st.classes.find((c) => c.kind === 'lab');
  assert.equal(lab.day, 5);
  assert.equal(lab.code, 'DFP40203');
  assert.equal(lab.lecturer, 'Puan Aminah');
  assert.equal(lab.color, st.classes[0].color);
  // edit: move the tutorial to Thursday 15:00
  const tut = st.classes.find((c) => c.kind === 'tutorial');
  await page.click(`[data-tt-edit="${tut.id}"]`);
  await page.waitForSelector('[data-class-form] #cl-day');
  await page.selectOption('#cl-day', '4');
  await page.fill('#cl-start', '15:00');
  await page.fill('#cl-end', '16:00');
  await page.fill('#cl-room', 'BK 5');
  await page.click('[data-class-form] button[type=submit]');
  await closed();
  st = await saved();
  const moved = st.classes.find((c) => c.id === tut.id);
  assert.deepEqual([moved.day, moved.start, moved.end, moved.room], [4, '15:00', '16:00', 'BK 5']);
  // add + delete a throwaway class
  await addClass({ subject: 'Padam Saya', start: '16:00', end: '17:00' });
  const gone = (await saved()).classes.find((c) => c.subject === 'Padam Saya');
  await page.click(`[data-tt-del="${gone.id}"]`);
  await page.click('#modal [data-ok]');
  await closed();
  assert.equal((await saved()).classes.length, 4);
});

await step('week view: grid with one block per class, columns Mon–Fri', async () => {
  await page.click('[data-tt-day="week"]');
  await page.waitForSelector('.tt-grid');
  assert.equal(await page.$$eval('.tt-block', (e) => e.length), 4);
  assert.deepEqual(await page.$$eval('.tt-dayhead', (e) => e.map((x) => x.textContent)), ['Isn', 'Sel', 'Rab', 'Kha', 'Jum']);
  assert.ok(await noHScroll(), 'the page itself does not scroll sideways (only the grid does)');
  await shot('week-phone');
  await page.click('.tt-block >> nth=0');
  await page.waitForSelector('[data-class-form]');
  await page.keyboard.press('Escape');
  await closed();
});

await step("dashboard: today's classes follow the clock (next → now → done)", async () => {
  await page.click('[data-tab="dashboard"]');
  await page.waitForSelector('#tt-today .tt-today-row');
  assert.match(await page.textContent('#tt-today h3'), /Kelas Hari Ini · Rabu/);
  assert.match(await page.textContent('#tt-today .tt-today-row'), /Seterusnya · dalam 1 jam/);
  await page.clock.runFor('01:05:00'); // 8:05
  await settle(300);
  assert.match(await page.textContent('#tt-today .tt-today-row'), /Sedang berlangsung/);
  await page.clock.runFor('02:00:00'); // 10:05
  await settle(300);
  assert.match(await page.textContent('#tt-today'), /Selesai/);
  assert.match(await page.textContent('#tt-today'), /Semua kelas hari ini sudah selesai/);
});

await step('reminders: switch on, a notification 10 min before class, only once', async () => {
  await page.click('[data-tab="jadual"]');
  await page.click('[data-action="rem-toggle"]');
  await settle(300);
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('internTracker.reminders')))).on, true);
  assert.match(await page.textContent('[data-rem-status]'), /dibenarkan/);
  await page.selectOption('#rem-before', '15');
  // next class: Thursday 15:00 → reminder Thursday 14:45. Now Wednesday 10:05.
  await page.clock.runFor('28:30:00'); // Thursday 14:35
  assert.equal(await page.evaluate(() => window.__notes.length), 0);
  await page.clock.runFor('00:11:00'); // 14:46
  const notes = await page.evaluate(() => window.__notes);
  assert.equal(notes.length, 1);
  assert.match(notes[0].title, /Matematik Diskret \(DBM30033\) dalam 1[45] minit/);
  assert.match(notes[0].body, /3:00 ptg – 4:00 ptg · 📍 BK 5/);
  await page.clock.runFor('00:30:00');
  await page.reload();
  await page.waitForSelector('#hero h1');
  await page.clock.runFor('00:05:00');
  assert.equal(await page.evaluate(() => window.__notes.length), 0, 'no repeat after reload (new page, nothing due)');
  await page.click('[data-action="rem-test"]');
  await settle(200);
  assert.match((await page.evaluate(() => window.__notes))[0].title, /Notifikasi berfungsi/);
});

await step('semester break: one holiday entry per weekday in a date range', async () => {
  await page.click('[data-tab="cuti"]');
  await page.fill('#hol-date', '2027-01-25');
  await page.fill('#hol-until', '2027-01-31');
  await page.fill('#hol-name', 'Cuti Pertengahan Semester');
  await page.click('[data-form="add-holiday"] button[type=submit]');
  await settle(300);
  const custom = (await saved()).holidays.custom.filter((h) => h.name === 'Cuti Pertengahan Semester').map((h) => h.date).sort();
  assert.deepEqual(custom, ['2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-29']);
  // a backwards range is rejected
  await page.fill('#hol-date', '2027-02-10');
  await page.fill('#hol-until', '2027-02-01');
  await page.fill('#hol-name', 'Salah');
  await page.click('[data-form="add-holiday"] button[type=submit]');
  assert.match(await page.textContent('[data-hol-error]'), /Hingga/);
});

await step('calendar export (.ics): weekly events to semester end, holidays skipped, alarm', async () => {
  await page.click('[data-tab="jadual"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="tt-ics"]')]);
  assert.equal(dl.suggestedFilename(), 'jadual-kelas.ics');
  const ics = (await readFile(await dl.path(), 'utf8')).replace(/\r\n /g, '');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 4);
  assert.match(ics, /SUMMARY:Pengaturcaraan Web \(DFP40203\)/);
  assert.match(ics, /DTSTART:20261130T080000\r\nDTEND:20261130T100000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270416T235959/);
  assert.match(ics, /EXDATE:[^\r]*20270125T080000/, 'Monday class skips the semester break');
  assert.match(ics, /TRIGGER:-PT15M/);
  assert.match(ics, /LOCATION:Makmal 2/);
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75 || l.startsWith('EXDATE')), 'lines folded');
});

await step('timetable photo: saved on this device, survives reload, removable', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('[data-action="photo-file"]', { name: 'jadual.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('[data-tt-photo]');
  await go('#jadual');
  await page.waitForSelector('[data-tt-photo]', { timeout: 3000 });
  await page.click('[data-action="photo-view"]');
  await page.waitForSelector('.tt-photo-full img');
  await page.keyboard.press('Escape');
  await closed();
  await page.click('[data-action="photo-remove"]');
  await page.click('#modal [data-ok]');
  await closed();
  assert.equal(await page.$('[data-tt-photo]'), null);
  assert.equal(JSON.stringify(await saved()).includes('data:image'), false, 'photo is not in the synced data');
});

await step('English wording; switching back to intern keeps the timetable', async () => {
  await page.click('.lang-toggle [data-lang="en"]');
  assert.match(await page.textContent('#hero h1'), /Semester Mission!/);
  assert.match(await page.textContent('[data-tab="jadual"]'), /Timetable/);
  assert.match(await page.textContent('.tt-view'), /My Class Timetable/);
  await page.click('[data-tab="tetapan"]');
  assert.match(await page.textContent('main'), /Semester Dates/);
  await page.click('[data-user-type="intern"]');
  assert.match(await page.textContent('#hero h1'), /Internship Mission!/);
  assert.equal((await tabs()).length, 6);
  assert.match(await page.textContent('main'), /Internship Dates/);
  assert.equal((await saved()).classes.length, 4, 'classes are kept');
  await go('#jadual'); // the timetable tab is not available to interns
  assert.equal(await page.getAttribute('[data-tab="dashboard"]', 'aria-current'), 'page');
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-user-type="student"]');
  assert.equal((await tabs()).length, 7);
});

await step('responsive: no sideways scroll at 320 / 768 / 1440 (BM + EN)', async () => {
  for (const [w, h] of [[320, 640], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const lang of ['ms', 'en']) {
      await page.click(`.lang-toggle [data-lang="${lang}"]`);
      for (const tab of ['dashboard', 'jadual', 'tetapan']) {
        await page.click(`[data-tab="${tab}"]`);
        await settle(150);
        assert.ok(await noHScroll(), `no sideways scroll on ${tab} at ${w}px (${lang})`);
      }
      await page.click('[data-tab="jadual"]');
      await page.click('[data-tt-day="week"]');
      assert.ok(await noHScroll(), `week grid scrolls inside its box at ${w}px`);
      await shot(`jadual-week-${lang}-${w}`);
      await page.click('[data-action="tt-add"]');
      await page.waitForSelector('[data-class-form]');
      const box = await page.$eval('#modal', (d) => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, w: window.innerWidth }; });
      assert.ok(box.l >= 0 && box.r <= box.w + 0.5, `class form fits at ${w}px`);
      await page.keyboard.press('Escape');
      await closed();
    }
  }
});

assert.deepEqual(errors, [], 'no console errors');
await browser.close();
console.log(`\nStudent mode E2E passed: ${passed} steps, 0 console errors`);
