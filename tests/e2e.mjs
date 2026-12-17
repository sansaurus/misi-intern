// End-to-end test in real Chromium. Run: npm start (in another terminal) then npm run test:e2e
// Uses ?today=YYYY-MM-DD to simulate different dates.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 852 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const go = async (today, hash = '#dashboard') => {
  await page.goto(`${BASE}?today=${today}${hash}`);
  await page.waitForSelector('#hero h1');
};
const settle = () => page.waitForTimeout(900); // count-up animations
const num = async (key) => { await settle(); return parseFloat(await page.textContent(`[data-count="${key}"]`)); };
const stats = async () => ({ remaining: await num('remaining'), completed: await num('completed'), weeks: await num('weeks'), hols: await num('hols'), percent: await num('percent') });
// Net working days ("… → 93 hari bersih" on the holidays card).
const total = async () => (await page.textContent('#card-cuti-umum .stat-sub')).match(/→\s*(\d+)/)[1] * 1;
// Days that count for progress ("/ 92 hari"): net working days minus approved leave / MC.
const countable = async () => (await page.textContent('#card-hari-selesai .stat-unit')).match(/\d+/)[0] * 1;
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✔', name); };

console.log('E2E:', BASE);

await step('first visit shows setup with only start/end dates', async () => {
  await go('2026-12-16');
  await page.evaluate(() => localStorage.clear());
  await go('2026-12-16');
  // Cloud-enabled build: the login screen offers "continue without an account" (original local mode).
  await page.waitForSelector('#setup-form, [data-action="use-local"]');
  if (await page.isVisible('[data-action="use-local"]')) await page.click('[data-action="use-local"]');
  await page.waitForSelector('#setup-form');
  await page.click('#setup-form button[type=submit]');
  assert.match(await page.textContent('#setup-form [data-errors]'), /tarikh mula/i);
  await page.fill('#setup-start', '2027-04-16');
  await page.fill('#setup-end', '2026-11-30');
  await page.click('#setup-form button[type=submit]');
  assert.match(await page.textContent('#setup-form [data-errors]'), /selepas tarikh mula/);
  await page.fill('#setup-start', '2026-11-30');
  await page.fill('#setup-end', '2027-04-16');
  await page.click('#setup-form button[type=submit]');
  await page.waitForSelector('#card-baki-hari');
});

await step('2. ongoing internship (16 Dec 2026, Johor)', async () => {
  const s = await stats();
  assert.deepEqual(s, { remaining: 81, completed: 12, weeks: 16.2, hols: 7, percent: 12.9 });
  assert.equal(await total(), 93);
  assert.match(await page.textContent('#status-pill'), /Sedang Berjalan/);
  assert.match(await page.textContent('#card-baki-minggu'), /Minggu 3 daripada 20/);
  assert.match(await page.textContent('#card-cuti-umum'), /100 hari asal → 93 hari bersih/);
  assert.match(await page.textContent('#hero-meta'), /30 Nov 2026 – 16 Apr 2027 • Johor \(Cuti Sabtu & Ahad\)/);
  assert.equal(await page.getAttribute('.ms.current', 'data-ms'), '0');
});

await step('1. start date in the future -> Belum Mula', async () => {
  await go('2026-11-01');
  const s = await stats();
  assert.equal(s.completed, 0);
  assert.equal(s.remaining, 93);
  assert.equal(s.percent, 0);
  assert.match(await page.textContent('#status-pill'), /Belum Mula · 29 hari lagi/);
});

await step('3. internship already ended -> Tamat 100%', async () => {
  await go('2027-05-01');
  const s = await stats();
  assert.equal(s.completed, 93);
  assert.equal(s.remaining, 0);
  assert.equal(s.percent, 100);
  assert.match(await page.textContent('#status-pill'), /Tamat/);
  assert.equal(await page.getAttribute('.ms.current', 'data-ms'), '4');
  assert.equal(await page.locator('.ms.done').count(), 4);
});

await step('milestone advances mid-way (75% zone)', async () => {
  await go('2027-03-15');
  const s = await stats();
  assert.ok(s.percent >= 75 || s.percent >= 50);
  const cur = await page.getAttribute('.ms.current', 'data-ms');
  assert.equal(cur, s.percent >= 75 ? '3' : '2');
});

await step('checklist: manual override (missed / leave + note / today done)', async () => {
  await go('2026-12-16', '#checklist');
  await page.click('[data-toggle="2026-12-01"]'); // done -> missed
  await page.click('[data-toggle="2026-12-16"]'); // today -> done
  await page.click('[data-open-day="2026-12-02"]');
  await page.click('.modal .opt[data-v="leave"]');
  await page.fill('#day-note', 'MC demam, "klinik"');
  await page.waitForTimeout(500);
  await page.click('.modal [data-close].btn');
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('[data-open-day="2026-12-02"] .d-note'), 'MC demam, "klinik"');
  // future days cannot be ticked
  assert.ok(await page.isDisabled('[data-toggle="2026-12-21"]'));
  await go('2026-12-16');
  const s = await stats();
  assert.equal(s.completed, 12 - 2 + 1);
  assert.equal(s.remaining, 80);
  assert.match(await page.textContent('#card-hari-selesai'), /Cuti Rehat \/ MC: 1 hari \(tidak dikira\)/);
  assert.equal(await countable(), (await total()) - 1, 'approved leave comes off the total');
  assert.match(await page.textContent('#card-hari-selesai'), /Tidak hadir: 1 hari/);
});

await step('9. refresh keeps everything (dates, ticks, notes, tab)', async () => {
  await page.click('[data-tab="kalendar"]');
  await page.reload();
  await page.waitForSelector('#cal-title');
  assert.equal(await page.getAttribute('[data-tab="kalendar"]', 'aria-current'), 'page');
  assert.match(await page.textContent('#cal-title'), /Disember 2026/);
  assert.ok(await page.locator('.cell.missed').count() === 1);
  assert.ok(await page.locator('.cell.leave').count() === 1);
  assert.ok(await page.locator('.cell.today').count() === 1);
  await page.click('[data-tab="dashboard"]');
  assert.equal(await num('completed'), 11);
});

await step('10. CSV export downloads summary + daily rows with notes', async () => {
  await page.click('[data-tab="tetapan"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export-csv"]')]);
  assert.match(dl.suggestedFilename(), /^progres-latihan-industri-2026-12-16\.csv$/);
  const csv = await readFile(await dl.path(), 'utf8');
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes('Hari Selesai,11'));
  assert.ok(csv.includes('2026-12-01,Selasa,Hari Bekerja,,Tidak Hadir,Ya,'));
  assert.ok(csv.includes('2026-12-02,Rabu,Hari Bekerja,,Cuti Rehat / MC,Ya,"MC demam, ""klinik"""'));
  assert.ok(csv.includes('2026-12-25,Jumaat,Cuti Umum,Hari Krismas,Cuti Umum,Tidak,'));
  assert.ok(csv.includes('2027-04-16,Jumaat,Hari Bekerja,,Akan Datang,Tidak,'));
});

await step('7. public holidays: state switch, add custom, dedupe, delete/restore, edit', async () => {
  await page.click('[data-tab="cuti"]');
  await page.selectOption('#state-select', 'KDH');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await num('hols'), 5);
  assert.equal(await total(), 95);
  await page.click('[data-tab="cuti"]');
  await page.selectOption('#state-select', 'JHR');
  // add a company holiday
  await page.fill('#hol-date', '2026-12-17');
  await page.fill('#hol-name', 'Cuti Syarikat');
  await page.click('[data-form="add-holiday"] button[type=submit]');
  // duplicate date (same as Christmas) must not count twice
  await page.fill('#hol-date', '2026-12-25');
  await page.fill('#hol-name', 'Majlis Akhir Tahun');
  await page.click('[data-form="add-holiday"] button[type=submit]');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await num('hols'), 8);
  assert.equal(await total(), 92);
  // delete built-in Christmas -> still 1 holiday on 25 Dec (custom one)
  await page.click('[data-tab="cuti"]');
  await page.click('[data-hol-del="2026-12-25|Hari Krismas"]');
  await page.click('.modal [data-ok]');
  await page.waitForSelector('[data-hol-restore="2026-12-25|Hari Krismas"]', { timeout: 3000 });
  await page.click('[data-tab="dashboard"]');
  assert.equal(await total(), 92);
  // edit the custom company holiday to a weekend -> working days +1
  await page.click('[data-tab="cuti"]');
  const key = await page.getAttribute('.hol:has-text("Cuti Syarikat") [data-hol-edit]', 'data-hol-edit');
  await page.click(`[data-hol-edit="${key}"]`);
  await page.fill('#eh-date', '2026-12-19');
  await page.click('.modal button[type=submit]');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await total(), 93);
  // restore
  await page.click('[data-tab="cuti"]');
  await page.click('[data-hol-restore="2026-12-25|Hari Krismas"]');
  // import a list for another year
  await page.fill('#import-text', '2028-01-01,Tahun Baharu\n2028-01-01,Tahun Baharu\nbad line');
  await page.click('[data-action="import-holidays"]');
  assert.match(await page.textContent('[data-import-result]'), /1 cuti diimport, 1 pendua diabaikan/);
});

await step('6. weekend settings change working days', async () => {
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="weekend-state"]'); // Johor = Sat & Sun (no change)
  await page.click('.day-pill:has-text("Jumaat")'); // Fri+Sat+Sun off
  await page.click('[data-tab="dashboard"]');
  assert.match(await page.textContent('#hero-meta'), /Cuti Jumaat & Sabtu & Ahad/);
  assert.ok((await total()) < 93);
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="weekend-default"]');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await total(), 93);
});

await step('8. edit dates (different months + years) recalculates', async () => {
  await page.click('[data-tab="tetapan"]');
  await page.fill('#settings-start', '2026-12-28');
  await page.fill('#settings-end', '2027-01-08');
  assert.match(await page.textContent('#settings-form [data-preview]'), /12 hari kalendar → 10 hari asal → 10 hari bekerja/);
  await page.click('#settings-form button[type=submit]');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await total(), 10);
  assert.match(await page.textContent('#status-pill'), /Belum Mula · 12 hari lagi/);
  // invalid end date is rejected and old dates kept
  await page.click('[data-tab="tetapan"]');
  await page.fill('#settings-end', '2026-12-01');
  await page.click('#settings-form button[type=submit]');
  assert.match(await page.textContent('#settings-form [data-errors]'), /selepas tarikh mula/);
  await page.reload();
  await page.waitForSelector('#settings-form');
  assert.equal(await page.inputValue('#settings-end'), '2027-01-08');
  // back to the reference period
  await page.fill('#settings-start', '2026-11-30');
  await page.fill('#settings-end', '2027-04-16');
  await page.click('#settings-form button[type=submit]');
});

await step('11. reset progress keeps dates; full reset needs typed confirmation', async () => {
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="reset-progress"]');
  await page.click('.modal [data-ok]');
  await page.click('[data-tab="dashboard"]');
  assert.equal(await num('completed'), 12); // back to automatic
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('internTracker.v1')));
  assert.deepEqual(saved.days, {});
  assert.equal(saved.settings.startDate, '2026-11-30');
  assert.equal(saved.holidays.custom.length, 3); // custom holidays kept
  // cancel full reset
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="reset-all"]');
  assert.ok(await page.isDisabled('.modal [data-ok]'));
  await page.click('.modal .modal-foot [data-close]');
  await page.click('[data-tab="dashboard"]');
  assert.ok(await page.isVisible('#card-baki-hari'));
  // confirm full reset
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="reset-all"]');
  await page.fill('#confirm-text', 'reset');
  await page.click('.modal [data-ok]');
  await page.waitForSelector('#setup-form', { timeout: 3000 });
});

await step('no horizontal scroll on small phone + desktop', async () => {
  await page.fill('#setup-start', '2026-11-30');
  await page.fill('#setup-end', '2027-04-16');
  await page.click('#setup-form button[type=submit]');
  for (const vp of [{ width: 320, height: 640 }, { width: 393, height: 852 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(vp);
    for (const t of ['dashboard', 'checklist', 'kalendar', 'cuti', 'tetapan']) {
      await page.click(`[data-tab="${t}"]`);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(sw <= vp.width, `${t} @${vp.width}: scrollWidth ${sw}`);
    }
  }
});

assert.deepEqual(errors, [], 'browser console errors');
console.log(`\nE2E passed: ${passed} steps, 0 console errors`);
await browser.close();
