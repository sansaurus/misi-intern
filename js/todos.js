// To-Do List logic: pure functions (no DOM, no storage), unit tested.
//
// A task is { id, title, description, due ('' or YYYY-MM-DD), priority
// ('low'|'medium'|'high'), category, done, completedAt, createdAt }.

/** Section a task belongs to. Tasks without a due date are never overdue. */
export function todoSection(todo, today) {
  if (todo.done) return 'completed';
  if (!todo.due) return 'nodate';
  if (todo.due < today) return 'overdue';
  if (todo.due === today) return 'today';
  return 'upcoming';
}

export const SECTION_ORDER = ['overdue', 'today', 'upcoming', 'nodate', 'completed'];

/** Which sections each filter shows. */
export const FILTER_SECTIONS = {
  all: SECTION_ORDER,
  today: ['today'],
  upcoming: ['upcoming'],
  completed: ['completed'],
  pending: ['overdue', 'today', 'upcoming', 'nodate'],
  overdue: ['overdue'],
};
export const FILTERS = Object.keys(FILTER_SECTIONS);
export const SORTS = ['due', 'priority', 'recent', 'alpha'];

const PRIO_RANK = { high: 0, medium: 1, low: 2 };
const byDue = (a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0;
const byPrio = (a, b) => PRIO_RANK[a.priority] - PRIO_RANK[b.priority];
const byRecent = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

export function sortTodos(list, sort = 'due', locale = 'ms') {
  const alpha = (a, b) => a.title.localeCompare(b.title, locale, { sensitivity: 'base', numeric: true });
  const chain = {
    due: [byDue, byPrio, byRecent],
    priority: [byPrio, byDue, byRecent],
    recent: [byRecent],
    alpha: [alpha, byRecent],
  }[sort] || [byDue, byPrio, byRecent];
  return [...list].sort((a, b) => {
    for (const f of chain) { const r = f(a, b); if (r) return r; }
    return a.id < b.id ? -1 : 1;
  });
}

export function todoStats(todos, today) {
  let done = 0, overdue = 0, noDate = 0;
  for (const t of todos) {
    if (t.done) done++;
    else {
      if (!t.due) noDate++;
      else if (t.due < today) overdue++;
    }
  }
  const total = todos.length;
  return { total, done, pending: total - done, overdue, noDate, pct: total ? Math.round((done / total) * 100) : 0 };
}

/**
 * Group tasks into sections for a filter + title search, each section sorted.
 * Returns [{ id, items }] in display order (empty sections removed).
 */
export function groupTodos(todos, { today, filter = 'all', search = '', sort = 'due', locale = 'ms' }) {
  const q = search.trim().toLocaleLowerCase();
  const wanted = FILTER_SECTIONS[filter] || SECTION_ORDER;
  const buckets = Object.fromEntries(SECTION_ORDER.map((s) => [s, []]));
  for (const t of todos) {
    if (q && !t.title.toLocaleLowerCase().includes(q)) continue;
    buckets[todoSection(t, today)].push(t);
  }
  return wanted.map((id) => ({ id, items: sortTodos(buckets[id], sort, locale) })).filter((g) => g.items.length);
}
