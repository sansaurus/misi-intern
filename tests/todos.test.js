import test from 'node:test';
import assert from 'node:assert/strict';
import { todoSection, todoStats, groupTodos, sortTodos, FILTERS, SORTS, SECTION_ORDER } from '../js/todos.js';
import { sanitizeTodo, sanitize, defaultState, resetAll, resetProgress, hasUserData, newId } from '../js/store.js';

const TODAY = '2026-12-16';
let n = 0;
const td = (o) => sanitizeTodo({ id: `t${++n}`, createdAt: `2026-12-0${(n % 9) + 1}T08:00:00Z`, ...o });

function sample() {
  n = 0;
  return [
    td({ title: 'Laporan', due: '2026-12-16', priority: 'high', category: 'work' }), // today
    td({ title: 'assignment lama', due: '2026-12-10', priority: 'low' }), // overdue
    td({ title: 'Mesyuarat', due: '2026-12-19', priority: 'medium', category: 'meeting' }), // upcoming
    td({ title: 'Beli kopi', priority: 'high' }), // no due date
    td({ title: 'Siap', due: '2026-12-01', done: true, completedAt: '2026-12-02T10:00:00Z' }), // completed (past due)
    td({ title: 'Zumba', due: '2026-12-17', priority: 'high' }), // upcoming
  ];
}

test('sections: today / overdue / upcoming / no date / completed', () => {
  const [today, overdue, upcoming, nodate, done] = sample();
  assert.equal(todoSection(today, TODAY), 'today');
  assert.equal(todoSection(overdue, TODAY), 'overdue');
  assert.equal(todoSection(upcoming, TODAY), 'upcoming');
  assert.equal(todoSection(nodate, TODAY), 'nodate', 'no due date is never overdue');
  assert.equal(todoSection(done, TODAY), 'completed', 'completed is never overdue');
  // overdue is automatic: the same task becomes overdue the next day
  assert.equal(todoSection(today, '2026-12-17'), 'overdue');
  assert.equal(todoSection(nodate, '2099-01-01'), 'nodate');
});

test('stats update from the list', () => {
  const list = sample();
  assert.deepEqual(todoStats(list, TODAY), { total: 6, done: 1, pending: 5, overdue: 1, noDate: 1, pct: 17 });
  assert.deepEqual(todoStats([], TODAY), { total: 0, done: 0, pending: 0, overdue: 0, noDate: 0, pct: 0 });
  list[1].done = true;
  assert.equal(todoStats(list, TODAY).overdue, 0);
});

test('group: section order, filters, empty sections hidden', () => {
  const list = sample();
  const ids = (g) => g.map((x) => [x.id, x.items.map((i) => i.title)]);
  assert.deepEqual(ids(groupTodos(list, { today: TODAY })), [
    ['overdue', ['assignment lama']],
    ['today', ['Laporan']],
    ['upcoming', ['Zumba', 'Mesyuarat']],
    ['nodate', ['Beli kopi']],
    ['completed', ['Siap']],
  ]);
  assert.deepEqual(ids(groupTodos(list, { today: TODAY, filter: 'today' })), [['today', ['Laporan']]]);
  assert.deepEqual(ids(groupTodos(list, { today: TODAY, filter: 'upcoming' })), [['upcoming', ['Zumba', 'Mesyuarat']]]);
  assert.deepEqual(ids(groupTodos(list, { today: TODAY, filter: 'completed' })), [['completed', ['Siap']]]);
  assert.deepEqual(ids(groupTodos(list, { today: TODAY, filter: 'overdue' })), [['overdue', ['assignment lama']]]);
  assert.deepEqual(groupTodos(list, { today: TODAY, filter: 'pending' }).map((g) => g.id), ['overdue', 'today', 'upcoming', 'nodate']);
  assert.deepEqual(groupTodos([], { today: TODAY }), []);
  assert.deepEqual(FILTERS, ['all', 'today', 'upcoming', 'completed', 'pending', 'overdue']);
  assert.deepEqual(SECTION_ORDER, ['overdue', 'today', 'upcoming', 'nodate', 'completed']);
  assert.ok(groupTodos(list, { today: TODAY, filter: 'nonsense' }).length > 0, 'unknown filter falls back to all');
});

test('search: title only, case-insensitive, trimmed', () => {
  const list = sample();
  const found = (q) => groupTodos(list, { today: TODAY, search: q }).flatMap((g) => g.items.map((i) => i.title));
  assert.deepEqual(found('KOPI'), ['Beli kopi']);
  assert.deepEqual(found('  lap '), ['Laporan']);
  assert.deepEqual(found('xyz'), []);
  assert.equal(found('').length, 6);
});

test('sort: due date, priority, recently created, alphabetical', () => {
  const list = sample();
  const titles = (s) => sortTodos(list, s).map((x) => x.title);
  assert.deepEqual(SORTS, ['due', 'priority', 'recent', 'alpha']);
  assert.deepEqual(titles('due'), ['Siap', 'assignment lama', 'Laporan', 'Zumba', 'Mesyuarat', 'Beli kopi'], 'no due date last');
  assert.deepEqual(titles('priority').slice(0, 3), ['Laporan', 'Zumba', 'Beli kopi'], 'high first, then by due date');
  assert.deepEqual(titles('recent'), ['Zumba', 'Siap', 'Beli kopi', 'Mesyuarat', 'assignment lama', 'Laporan']);
  assert.deepEqual(titles('alpha'), ['assignment lama', 'Beli kopi', 'Laporan', 'Mesyuarat', 'Siap', 'Zumba'], 'case-insensitive');
  assert.notEqual(sortTodos(list, 'alpha'), list, 'does not mutate the input');
});

test('sanitizeTodo: required title, safe defaults, real dates only', () => {
  assert.equal(sanitizeTodo({ id: 'a', title: '   ' }), null);
  assert.equal(sanitizeTodo({ title: 'x' }), null, 'id required');
  assert.equal(sanitizeTodo(null), null);
  const t = sanitizeTodo({ id: 'a', title: '  Hai  ', priority: 'urgent', category: 'party', due: '2026-02-31', done: 'yes', completedAt: 'bad', createdAt: 'bad' });
  assert.deepEqual(t, { id: 'a', title: 'Hai', description: '', due: '', priority: 'medium', category: 'other', done: true, completedAt: '', createdAt: '1970-01-01T00:00:00.000Z' });
  assert.equal(sanitizeTodo({ id: 'a', title: 'x'.repeat(500), description: 'y'.repeat(5000) }).title.length, 200);
  assert.equal(sanitizeTodo({ id: 'a', title: 'x', description: 'y'.repeat(5000) }).description.length, 2000);
  assert.equal(sanitizeTodo({ id: 'a', title: 'x', due: '2028-02-29' }).due, '2028-02-29');
  assert.equal(sanitizeTodo({ id: 'a', title: 'x', done: false, completedAt: '2026-01-01T00:00:00Z' }).completedAt, '', 'not done = no completion time');
  assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(newId(), newId());
});

test('store: todos + language survive sanitize, resets behave', () => {
  const st = defaultState();
  assert.equal(st.settings.language, '');
  assert.deepEqual(st.todos, []);
  st.settings.startDate = '2026-11-30';
  st.settings.language = 'en';
  st.todos = sample();
  const back = sanitize(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(back.todos, st.todos);
  assert.equal(back.settings.language, 'en');
  assert.equal(sanitize({ settings: { language: 'fr' } }).settings.language, '');
  assert.deepEqual(sanitize({ todos: 'nope' }).todos, []);
  assert.ok(hasUserData({ ...defaultState(), todos: [sample()[0]] }), 'a task alone counts as user data');
  // reset progress keeps tasks; full reset wipes them but keeps the language
  assert.equal(resetProgress(st).todos.length, 6);
  const wiped = resetAll(st);
  assert.deepEqual(wiped.todos, []);
  assert.equal(wiped.settings.startDate, '');
  assert.equal(wiped.settings.language, 'en');
});
