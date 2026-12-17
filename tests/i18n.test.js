import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { t, setLang, getLang, normLang, hasKey, I18N_KEYS, holidayName, stateName, readLangPref, writeLangPref, LANG_PREF_KEY, setUserType, getUserType } from '../js/i18n.js';
import { CLASS_KINDS } from '../js/timetable.js';
import { BUILTIN_HOLIDAYS as BUILTIN } from '../js/holidays-data.js';
import { HOLIDAY_NAMES_EN } from '../js/holidays-names-en.js';
import { STATES } from '../js/holidays.js';
import { FILTERS, SORTS, SECTION_ORDER } from '../js/todos.js';
import { PRIORITIES, CATEGORIES } from '../js/store.js';
import { STATUS } from '../js/calc.js';

test('every key used in the source exists, in both languages, non-empty', async () => {
  const dir = new URL('../js/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js') && f !== 'i18n.js');
  const used = new Set();
  for (const f of files) {
    const src = await readFile(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/\bt\(\s*'([a-z][\w.]*[\w])'/gi)) used.add(m[1]);
  }
  // keys built from a prefix + value
  const families = {
    'tab.': ['dashboard', 'jadual', 'checklist', 'kalendar', 'cuti', 'tugasan', 'tetapan'],
    'tt.k.': CLASS_KINDS, 'type.': ['intern', 'student'],
    'todo.f.': FILTERS, 'todo.s.': SORTS, 'todo.sec.': SECTION_ORDER, 'todo.p.': PRIORITIES, 'todo.c.': CATEGORIES,
    'sync.': ['synced', 'syncing', 'offline', 'error', 'local'],
    'day.': ['done', 'missed', 'leave', 'today', 'upcoming', 'off'],
    'status.': Object.values(STATUS),
  };
  for (const [pre, vals] of Object.entries(families)) for (const v of vals) used.add(pre + v);
  assert.ok(used.size > 300, `found ${used.size} keys`);
  const missing = [...used].filter((k) => !hasKey(k));
  assert.deepEqual(missing, []);
  const vars = { n: 2, name: 'X', email: 'a@b.c', title: 'T', state: 'S', days: 'D', date: 'd', notes: 1, hols: 1, todos: 1, a: 1, b: 2, d: 5, ms: 'M', time: 't', msg: 'm', text: 'R', pct: 50, cal: 1, base: 1, net: 1, from: 2024, to: 2027, years: '2030', v: 'x', cloud: '', names: 'N', c: 3, e: 4, more: 1, added: 1, skipped: 0, label: 'L', lang: 'en' };
  for (const l of ['ms', 'en']) {
    setLang(l);
    for (const k of I18N_KEYS) {
      const s = t(k, vars);
      assert.equal(typeof s, 'string');
      assert.ok(s.trim().length > 0, `${l}: ${k} is empty`);
      assert.doesNotMatch(s, /\{\w+\}/, `${l}: ${k} has an unfilled {placeholder}: ${s}`);
    }
  }
  setLang('ms');
});

test('the two languages differ where they should (spec table)', () => {
  const both = (k, ms, en) => { setLang('ms'); assert.equal(t(k), ms, k); setLang('en'); assert.equal(t(k), en, k); };
  both('tab.tugasan', 'Senarai Tugasan', 'To-Do List');
  both('todo.newTitle', 'Tambah Tugasan', 'Add Task');
  both('todo.fTitle', 'Tajuk Tugasan', 'Task Title');
  both('todo.p.low', 'Rendah', 'Low');
  both('todo.p.medium', 'Sederhana', 'Medium');
  both('todo.p.high', 'Tinggi', 'High');
  both('todo.clearDone', 'Kosongkan Tugasan Selesai', 'Clear Completed Tasks');
  both('todo.subtitle', 'Rancang tugasan, selesaikan misi anda!', 'Plan your tasks, complete your missions!');
  both('lang.ms', '🇲🇾 Bahasa Melayu', '🇲🇾 Bahasa Melayu');
  both('lang.en', '🇬🇧 English', '🇬🇧 English');
  setLang('ms');
});

test('user text is inserted as-is, never translated or re-scanned', () => {
  setLang('en');
  assert.equal(t('hero.mission', { name: 'Ali {name} Hari' }), "Ali {name} Hari's Internship Mission!");
  assert.equal(t('todo.delMsg', { title: 'Siap {n} laporan' }), 'Delete <b>Siap {n} laporan</b>? This cannot be undone.');
  setLang('ms');
  assert.equal(t('hero.mission', { name: 'Kasukabe' }), 'Misi Intern Kasukabe!');
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('language helpers: normalise, device preference, default BM', () => {
  assert.equal(normLang('en'), 'en');
  assert.equal(normLang('ms'), 'ms');
  assert.equal(normLang('EN'), '', 'only the stored codes are accepted');
  assert.equal(normLang('fr'), '');
  assert.equal(normLang(null), '');
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(readLangPref(storage), '');
  writeLangPref('en', storage);
  assert.equal(mem.get(LANG_PREF_KEY), 'en');
  assert.equal(readLangPref(storage), 'en');
  setLang('xx');
  assert.equal(getLang(), 'ms', 'unknown language falls back to Bahasa Melayu');
});

test('every official holiday and every state has an English name', () => {
  setLang('en');
  const names = new Set();
  for (const list of Object.values(BUILTIN)) for (const [, n] of list) for (const part of String(n).split('; ')) names.add(part);
  const untranslated = [...names].filter((n) => !(n in HOLIDAY_NAMES_EN)); // a few are the same in English (Good Friday, Pesta Kaamatan)
  assert.deepEqual(untranslated, []);
  assert.equal(holidayName('Hari Malaysia'), 'Malaysia Day');
  assert.equal(holidayName('Cuti Saya Sendiri'), 'Cuti Saya Sendiri', 'custom names stay as typed');
  for (const st of STATES) assert.ok(stateName(st).length > 0);
  assert.equal(stateName(STATES.find((s) => s.code === 'PNG')), 'Penang');
  setLang('ms');
  assert.equal(holidayName('Hari Malaysia'), 'Hari Malaysia');
  assert.equal(stateName(STATES.find((s) => s.code === 'PNG')), 'Pulau Pinang');
});

test('student mode: semester wording replaces internship wording, everything else unchanged', () => {
  const students = I18N_KEYS.filter((k) => k.endsWith('@s'));
  assert.ok(students.length > 40, `${students.length} student variants`);
  for (const k of students) assert.ok(hasKey(k.slice(0, -2)), `${k} has a base key`);
  const both = (k, ms, en, vars) => { setLang('ms'); assert.equal(t(k, vars), ms, k); setLang('en'); assert.equal(t(k, vars), en, k); };
  setUserType('student');
  assert.equal(getUserType(), 'student');
  both('hero.mission', 'Misi Semester Aisyah!', "Aisyah's Semester Mission!", { name: 'Aisyah' });
  both('set.dates', 'Tarikh Semester', 'Semester Dates');
  both('auth.company', 'Nama Kolej / Universiti', 'College / University Name');
  both('dash.workWeeks', 'minggu kuliah', 'class weeks');
  both('tab.tugasan', 'Senarai Tugasan', 'To-Do List'); // no variant: shared text
  // no student text mentions the internship any more
  for (const l of ['ms', 'en']) {
    setLang(l);
    for (const k of students) assert.doesNotMatch(t(k.slice(0, -2), { n: 1, name: 'X', d: 5, cal: 1, base: 1, net: 1, hols: 1, date: 'd', cloud: '' }), /latihan industri|intern(ship)?\b|syarikat|company/i, `${l}: ${k}`);
  }
  setUserType('intern');
  both('hero.mission', 'Misi Intern Aisyah!', "Aisyah's Internship Mission!", { name: 'Aisyah' });
  both('set.dates', 'Tarikh Latihan Industri', 'Internship Dates');
  setUserType('');
  assert.equal(getUserType(), 'intern', 'never chosen = intern');
  setLang('ms');
});
