// End-to-end test for the To-Do List page and the BM / EN language switch (real Chromium, local mode).
// Run: npm start (in another terminal) then npm run test:todo
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const SHOTS = process.env.SHOTS_DIR || '';
const TODAY = '2026-12-16';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const go = async (hash = '#tugasan') => {
  await page.goto(`${BASE}?today=${TODAY}${hash}`);
  await page.waitForSelector('#hero h1');
};
const settle = (ms = 900) => page.waitForTimeout(ms);
const statNum = async (key) => { await settle(); return parseFloat(await page.textContent(`[data-count="${key}"]`)); };
const stats = async () => ({ total: await statNum('todoTotal'), done: await statNum('todoDone'), pending: await statNum('todoPending'), overdue: await statNum('todoOverdue') });
const sections = () => page.$$eval('[data-todo-section]', (els) => els.map((e) => e.dataset.todoSection));
const titlesIn = (sec) => page.$$eval(`[data-todo-section="${sec}"] .todo-title`, (els) => els.map((e) => e.textContent));
const allTitles = () => page.$$eval('.todo-title', (els) => els.map((e) => e.textContent));
const cardId = (title) => page.$$eval('.todo-card', (els, t) => els.find((e) => e.querySelector('.todo-title').textContent === t)?.dataset.todoId, title);
const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
// the dialog's close event (and the re-render after it) fires a moment after it hides
const closed = async () => { await page.waitForSelector('#modal', { state: 'hidden' }); await settle(150); };
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log('  ✔', name); };

async function addTask({ title, desc = '', due = '', priority = 'medium', category = 'other' }) {
  await page.click('.todo-add-btn');
  await page.waitForSelector('[data-todo-form]');
  await page.fill('#td-title', title);
  if (desc) await page.fill('#td-desc', desc);
  if (due) await page.fill('#td-due', due);
  await page.selectOption('#td-priority', priority);
  await page.selectOption('#td-category', category);
  await page.click('[data-todo-form] button[type=submit]');
  await closed();
}

if (SHOTS) await mkdir(SHOTS, { recursive: true });
console.log('To-do + language E2E:', BASE);

await step('setup: local mode, dates set, Bahasa Melayu by default', async () => {
  await go('#dashboard');
  await page.evaluate(() => localStorage.clear());
  await go('#dashboard');
  await page.waitForSelector('#setup-form, [data-action="use-local"]');
  if (await page.isVisible('[data-action="use-local"]')) await page.click('[data-action="use-local"]');
  await page.fill('#setup-start', '2026-11-30');
  await page.fill('#setup-end', '2027-04-16');
  await page.click('#setup-form button[type=submit]');
  await page.waitForSelector('#card-baki-hari');
  assert.equal(await page.getAttribute('html', 'lang'), 'ms');
  assert.equal(await page.getAttribute('.lang-toggle [data-lang="ms"]', 'aria-pressed'), 'true');
  assert.equal(await page.$$eval('.tab', (els) => els.length), 6);
  assert.match(await page.textContent('[data-tab="tugasan"]'), /Senarai Tugasan/);
  assert.equal(await page.$('.site-title'), null, 'old top title bar is gone');
});

await step('to-do page: header, stats at zero, empty state', async () => {
  await page.click('[data-tab="tugasan"]');
  await page.waitForSelector('.todo-hero');
  assert.match(await page.textContent('.todo-hero h2'), /Senarai Tugasan Saya/);
  assert.deepEqual(await stats(), { total: 0, done: 0, pending: 0, overdue: 0 });
  assert.ok(await page.isVisible('.todo-empty'));
  assert.ok(await noHScroll());
});

await step('add: title is required, friendly error, cancel keeps nothing', async () => {
  await page.click('.todo-add-btn');
  await page.waitForSelector('[data-todo-form]');
  await page.click('[data-todo-form] button[type=submit]');
  assert.match(await page.textContent('[data-todo-form] [data-err]'), /Sila masukkan tajuk tugasan/);
  assert.ok(await page.$eval('#td-title', (e) => e.classList.contains('invalid')));
  await page.fill('#td-title', '   ');
  await page.click('[data-todo-form] button[type=submit]');
  assert.match(await page.textContent('[data-todo-form] [data-err]'), /tajuk/);
  await page.click('[data-todo-form] [data-close]');
  await closed();
  assert.equal((await allTitles()).length, 0);
});

await step('add 5 tasks (today / overdue / upcoming / no due date) -> sections + stats', async () => {
  await addTask({ title: 'Hantar laporan mingguan', desc: 'Kepada penyelia\nsebelum 5 petang', due: '2026-12-16', priority: 'high', category: 'work' });
  await page.waitForSelector('.toast.show', { timeout: 2000 });
  await addTask({ title: 'Assignment lama', due: '2026-12-10', priority: 'medium', category: 'assignment' });
  await addTask({ title: 'Mesyuarat projek', due: '2026-12-19', priority: 'low', category: 'meeting' });
  await addTask({ title: 'Beli kopi <b>pejabat</b>', category: 'personal' }); // no due date; HTML must stay plain text
  await addTask({ title: 'Zumba petang', due: '2026-12-17', priority: 'high', category: 'personal' });
  assert.deepEqual(await sections(), ['overdue', 'today', 'upcoming', 'nodate']);
  assert.deepEqual(await titlesIn('overdue'), ['Assignment lama']);
  assert.deepEqual(await titlesIn('today'), ['Hantar laporan mingguan']);
  assert.deepEqual(await titlesIn('upcoming'), ['Zumba petang', 'Mesyuarat projek']);
  assert.deepEqual(await titlesIn('nodate'), ['Beli kopi <b>pejabat</b>']);
  assert.equal(await page.$('.todo-title b'), null, 'user text is escaped');
  assert.deepEqual(await stats(), { total: 5, done: 0, pending: 5, overdue: 1 });
  const card = page.locator('.todo-card', { hasText: 'Assignment lama' });
  assert.match(await card.textContent(), /Lewat 6 hari/);
  assert.match(await page.locator('.todo-card', { hasText: 'Zumba' }).textContent(), /Esok/);
  assert.match(await page.locator('.todo-card', { hasText: 'Beli kopi' }).textContent(), /Tiada tarikh akhir/);
  assert.match(await page.locator('.todo-card', { hasText: 'Hantar laporan' }).textContent(), /Tinggi.*Kerja/s);
  assert.equal(await page.locator('.todo-card', { hasText: 'Hantar laporan' }).locator('.todo-desc').textContent(), 'Kepada penyelia\nsebelum 5 petang');
});

await step('complete / uncomplete: strikethrough, completed section, stats', async () => {
  const id = await cardId('Assignment lama');
  await page.click(`[data-todo-toggle="${id}"]`);
  assert.deepEqual(await titlesIn('completed'), ['Assignment lama']);
  assert.equal(await page.$eval(`[data-todo-id="${id}"] .todo-title`, (e) => getComputedStyle(e).textDecorationLine), 'line-through');
  assert.equal(await page.getAttribute(`[data-todo-toggle="${id}"]`, 'aria-checked'), 'true');
  assert.deepEqual(await stats(), { total: 5, done: 1, pending: 4, overdue: 0 });
  assert.ok(!(await sections()).includes('overdue'), 'completed tasks are never overdue');
  await page.click(`[data-todo-toggle="${id}"]`);
  assert.deepEqual(await titlesIn('overdue'), ['Assignment lama']);
  assert.deepEqual(await stats(), { total: 5, done: 0, pending: 5, overdue: 1 });
  await page.click(`[data-todo-toggle="${await cardId('Hantar laporan mingguan')}"]`);
  await page.click(`[data-todo-toggle="${await cardId('Mesyuarat projek')}"]`);
  assert.deepEqual(await stats(), { total: 5, done: 2, pending: 3, overdue: 1 });
});

await step('edit: change title, remove due date, priority (validation kept)', async () => {
  await page.click(`[data-todo-edit="${await cardId('Zumba petang')}"]`);
  await page.waitForSelector('[data-todo-form]');
  assert.equal(await page.inputValue('#td-title'), 'Zumba petang');
  assert.equal(await page.inputValue('#td-due'), '2026-12-17');
  await page.fill('#td-title', '');
  await page.click('[data-todo-form] button[type=submit]');
  assert.match(await page.textContent('[data-todo-form] [data-err]'), /tajuk/);
  await page.fill('#td-title', 'Zumba hujung minggu');
  await page.click('[data-clear-due]');
  await page.selectOption('#td-priority', 'low');
  await page.click('[data-todo-form] button[type=submit]');
  await closed();
  assert.deepEqual((await titlesIn('nodate')).sort(), ['Beli kopi <b>pejabat</b>', 'Zumba hujung minggu']);
  assert.ok(!(await allTitles()).includes('Zumba petang'));
  assert.match(await page.locator('.todo-card', { hasText: 'Zumba hujung' }).textContent(), /Rendah/);
});

await step('filters: all / today / upcoming / completed / pending / overdue', async () => {
  const f = async (id) => { await page.click(`[data-todo-filter="${id}"]`); return (await allTitles()).sort(); };
  assert.deepEqual(await f('today'), []); // today's task is done
  assert.match(await page.textContent('#main'), /Tiada tugasan yang sepadan/);
  assert.deepEqual(await f('completed'), ['Hantar laporan mingguan', 'Mesyuarat projek']);
  assert.deepEqual(await f('overdue'), ['Assignment lama']);
  assert.deepEqual(await f('pending'), ['Assignment lama', 'Beli kopi <b>pejabat</b>', 'Zumba hujung minggu']);
  assert.deepEqual(await f('upcoming'), []);
  assert.deepEqual(await f('all'), ['Assignment lama', 'Beli kopi <b>pejabat</b>', 'Hantar laporan mingguan', 'Mesyuarat projek', 'Zumba hujung minggu']);
});

await step('search by title (case-insensitive, keeps focus while typing) + show all', async () => {
  await page.click('#todo-search');
  await page.keyboard.type('KOPI', { delay: 30 });
  await settle(400);
  assert.deepEqual(await allTitles(), ['Beli kopi <b>pejabat</b>']);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'todo-search');
  await page.keyboard.type('zzz');
  await settle(400);
  assert.equal((await allTitles()).length, 0);
  await page.click('[data-action="todo-show-all"]');
  assert.equal((await allTitles()).length, 5);
  assert.equal(await page.inputValue('#todo-search'), '');
});

await step('sort: priority, alphabetical, recently created, due date', async () => {
  await page.selectOption('#todo-sort', 'alpha');
  assert.deepEqual(await page.$$eval('[data-todo-section="nodate"] .todo-title', (e) => e.map((x) => x.textContent)), ['Beli kopi <b>pejabat</b>', 'Zumba hujung minggu']);
  await page.selectOption('#todo-sort', 'recent');
  assert.deepEqual(await titlesIn('nodate'), ['Zumba hujung minggu', 'Beli kopi <b>pejabat</b>']);
  await page.selectOption('#todo-sort', 'priority');
  assert.deepEqual(await titlesIn('completed'), ['Hantar laporan mingguan', 'Mesyuarat projek']);
  await page.selectOption('#todo-sort', 'due');
  assert.deepEqual(await titlesIn('completed'), ['Hantar laporan mingguan', 'Mesyuarat projek']);
});

await step('delete asks first (cancel keeps it), clear completed asks first', async () => {
  const id = await cardId('Beli kopi <b>pejabat</b>');
  await page.click(`[data-todo-del="${id}"]`);
  await page.waitForSelector('#modal [data-ok]');
  assert.match(await page.textContent('#modal'), /Padam tugasan/);
  await page.click('#modal [data-close].btn');
  await closed();
  assert.equal((await allTitles()).length, 5);
  await page.click(`[data-todo-del="${id}"]`);
  await page.click('#modal [data-ok]');
  await closed();
  assert.ok(!(await allTitles()).includes('Beli kopi <b>pejabat</b>'));
  await page.click('[data-action="todo-clear-done"]');
  await page.waitForSelector('#modal [data-ok]');
  assert.match(await page.textContent('#modal'), /2 tugasan selesai akan dipadam/);
  await page.click('#modal [data-ok]');
  await closed();
  assert.deepEqual((await allTitles()).sort(), ['Assignment lama', 'Zumba hujung minggu']);
  assert.deepEqual(await stats(), { total: 2, done: 0, pending: 2, overdue: 1 });
});

await step('persistence: refresh keeps tasks, stays on the to-do tab', async () => {
  await addTask({ title: 'Kemas meja', due: '2026-12-16', category: 'other' });
  await page.click(`[data-todo-toggle="${await cardId('Kemas meja')}"]`);
  await page.reload();
  await page.waitForSelector('.todo-hero');
  assert.deepEqual((await allTitles()).sort(), ['Assignment lama', 'Kemas meja', 'Zumba hujung minggu']);
  assert.deepEqual(await stats(), { total: 3, done: 1, pending: 2, overdue: 1 });
  await shot('todo-ms-393');
});

const MALAY = /\b(Hari Ini|Selesai|Tarikh|Simpan|Padam|Minggu|Tetapan|Baki|daripada|Tugasan|Belum|Cuti Umum|Hujung|Kalendar|Sabtu|Ahad|Isnin|Januari|Disember)\b/;

await step('switch to English from the header: whole interface changes, user text does not', async () => {
  await page.click('.lang-toggle [data-lang="en"]');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  assert.match(await page.title(), /Internship Tracker/);
  assert.match(await page.textContent('.todo-hero h2'), /My To-Do List/);
  assert.match(await page.textContent('.todo-hero'), /Plan your tasks, complete your missions!/);
  assert.match(await page.textContent('#todo-stat-overdue'), /Overdue/);
  assert.match(await page.textContent('[data-tab="tugasan"]'), /To-Do List/);
  assert.deepEqual((await allTitles()).sort(), ['Assignment lama', 'Kemas meja', 'Zumba hujung minggu'], 'task titles untouched');
  assert.match(await page.locator('.todo-card', { hasText: 'Assignment lama' }).textContent(), /6 days overdue/);
  assert.deepEqual(await stats(), { total: 3, done: 1, pending: 2, overdue: 1 });
  const ui = await page.$$eval('#tabs, .todo-hero, .stats, .todo-tools, .todo-group h4, .todo-meta, .todo-group .btn', (els) => els.map((e) => e.innerText).join('\n'));
  assert.doesNotMatch(ui, MALAY);
  await shot('todo-en-393');
});

await step('every page is English; calculations identical; names stay as typed', async () => {
  await page.click('[data-tab="dashboard"]');
  await page.waitForSelector('#card-baki-hari');
  await settle();
  assert.equal(await page.textContent('[data-count="remaining"]'), '81');
  assert.equal(await page.textContent('[data-count="completed"]'), '12');
  assert.equal(await page.textContent('[data-count="hols"]'), '7');
  assert.match(await page.textContent('#status-pill'), /In Progress/);
  assert.match(await page.textContent('#card-baki-minggu'), /Week 3 of 20/);
  assert.match(await page.textContent('#hero-meta'), /30 Nov 2026 – 16 Apr 2027 • Johor \(Saturday & Sunday off\)/);
  for (const tab of ['dashboard', 'checklist', 'kalendar', 'cuti', 'tetapan']) {
    await page.click(`[data-tab="${tab}"]`);
    await settle(300);
    // ignore form values and user-typed text; holiday names are shown in English
    const txt = await page.evaluate(() => {
      const c = document.querySelector('#main').cloneNode(true);
      c.querySelectorAll('input, textarea, select option:not(:checked), .d-note').forEach((e) => e.remove());
      return c.innerText;
    });
    const leak = txt.match(MALAY);
    assert.equal(leak, null, `Malay text on ${tab}: "${leak?.[0]}" in …${txt.slice(Math.max(0, (leak?.index || 0) - 60), (leak?.index || 0) + 60)}…`);
    assert.ok(await noHScroll(), `no sideways scroll on ${tab}`);
  }
  await page.click('[data-tab="cuti"]');
  assert.match(await page.textContent('#main'), /Christmas Day/);
  await page.click('[data-tab="tetapan"]');
  assert.equal(await page.inputValue('#student-input'), '', 'no placeholder name pretending to be the user');
  assert.equal(await page.getAttribute('#student-input', 'placeholder'), 'e.g. Ahmad');
  assert.equal(await page.getAttribute('#language-card [data-lang="en"]', 'aria-pressed'), 'true');
  await shot('settings-en-393');
});

await step('English survives a refresh; dialogs and errors are English too', async () => {
  await page.reload();
  await page.waitForSelector('#hero h1');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  await page.click('[data-tab="tugasan"]');
  await page.click('.todo-add-btn');
  await page.click('[data-todo-form] button[type=submit]');
  assert.match(await page.textContent('[data-todo-form] [data-err]'), /Please enter a task title/);
  assert.match(await page.textContent('#modal'), /Add Task.*Task Title.*Description.*Due Date.*Priority.*Category/s);
  await page.click('[data-todo-form] [data-close]');
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="reset-all"]');
  assert.match(await page.textContent('#modal'), /Full Reset|RESET/i);
  await page.keyboard.press('Escape');
  await closed();
});

await step('switch back to Bahasa Melayu from Settings; data untouched', async () => {
  await page.click('[data-tab="tetapan"]');
  await page.click('#language-card [data-lang="ms"]');
  assert.equal(await page.getAttribute('html', 'lang'), 'ms');
  assert.match(await page.textContent('[data-tab="tetapan"]'), /Tetapan/);
  assert.match(await page.textContent('#language-card'), /Bahasa Melayu/);
  await page.click('[data-tab="tugasan"]');
  assert.deepEqual(await stats(), { total: 3, done: 1, pending: 2, overdue: 1 });
  await page.reload();
  await page.waitForSelector('.todo-hero');
  assert.equal(await page.getAttribute('html', 'lang'), 'ms');
});

await step('full reset keeps the language and clears the tasks', async () => {
  await page.click('.lang-toggle [data-lang="en"]');
  await page.click('[data-tab="tetapan"]');
  await page.click('[data-action="reset-all"]');
  await page.fill('#confirm-text', 'reset');
  await page.click('#modal [data-ok]');
  await page.waitForSelector('#setup-form');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('internTracker.v1')));
  assert.equal(st.todos.length, 0);
  assert.equal(st.settings.language, 'en');
  await page.click('.lang-toggle [data-lang="ms"]');
});

await step('responsive: no sideways scroll + modal fits (320 / 768 / 1440)', async () => {
  // a few long tasks to stress the layout
  await page.fill('#setup-start', '2026-11-30');
  await page.fill('#setup-end', '2027-04-16');
  await page.click('#setup-form button[type=submit]');
  await page.click('[data-tab="tugasan"]');
  await addTask({ title: 'Tajuk yang sangat panjang '.repeat(6).trim(), desc: 'Supercalifragilisticexpialidocious'.repeat(4), due: '2026-12-01', priority: 'high', category: 'assignment' });
  await addTask({ title: 'Pendek', due: '2026-12-20' });
  for (const [w, h] of [[320, 640], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const lang of ['ms', 'en']) {
      await page.click(`.lang-toggle [data-lang="${lang}"]`);
      await settle(300);
      assert.ok(await noHScroll(), `no sideways scroll at ${w}px (${lang})`);
      await shot(`todo-${lang}-${w}`);
      await page.click('.todo-add-btn');
      await page.waitForSelector('[data-todo-form]');
      const box = await page.$eval('#modal', (d) => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, w: window.innerWidth }; });
      assert.ok(box.l >= 0 && box.r <= box.w + 0.5, `modal fits at ${w}px`);
      if (w === 320) await shot(`todo-modal-${lang}-320`);
      await page.keyboard.press('Escape');
      await closed();
    }
  }
});

assert.deepEqual(errors, [], 'no console errors');
await browser.close();
console.log(`\nTo-do + language E2E passed: ${passed} steps, 0 console errors`);
