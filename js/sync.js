// Cloud sync engine (Supabase is the source of truth).
//
// How it works
//  * The app keeps mutating its plain `state` object exactly as before.
//  * After every change, track(state) converts the state into database rows,
//    compares them with the last known cloud rows and queues only the changed
//    rows (upsert) or removed rows (delete). The queue is kept in localStorage,
//    so edits made offline or just before closing the tab are not lost.
//  * flush() sends the queue in batches; failed network requests are retried
//    with back-off and when the browser comes back online.
//  * pull() downloads the user's rows, re-applies any still-pending local edits
//    on top and hands the merged state to the app. A Realtime subscription on
//    the user's `sync_cursor` row (plus focus/online/interval checks) triggers
//    pulls, so changes from other devices appear automatically.
//  * Newer tables/columns (todos, classes, user_settings.language,
//    user_settings.user_type) are optional: if the database has not been
//    updated yet, those changes stay queued / kept on this device (nothing is
//    lost) and are uploaded once the SQL update is run.
import { defaultState, sanitize } from './store.js';
import { t } from './i18n.js';

const SINGLE = ['profiles', 'internships', 'user_settings'];
const KEYED = {
  daily_entries: { pk: 'day', conflict: 'user_id,day' },
  custom_holidays: { pk: 'id', conflict: 'user_id,id' },
  disabled_holidays: { pk: 'holiday_key', conflict: 'user_id,holiday_key' },
  todos: { pk: 'id', conflict: 'user_id,id' },
  classes: { pk: 'id', conflict: 'user_id,id' },
};
// Tables / user_settings columns added by later SQL updates (may not exist yet).
const OPT_TABLES = ['todos', 'classes'];
const OPT_COLS = ['language', 'user_type'];
export const SYNC_TABLES = [...SINGLE, ...Object.keys(KEYED)];

/* ------------------------------------------------------------------ */
/* Pure conversion helpers (unit tested)                               */
/* ------------------------------------------------------------------ */

const sortNums = (a) => [...new Set(a.map(Number))].sort((x, y) => x - y);
const isoTs = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const LANGS = ['ms', 'en'];
const USER_TYPES = ['intern', 'student'];

// Row builders: one place that defines the exact column shape of each table.
const ROW = {
  profiles: (r) => ({ student_name: String(r.student_name ?? '').slice(0, 60), company_name: String(r.company_name ?? '').slice(0, 100) }),
  internships: (r) => ({ start_date: r.start_date || null, end_date: r.end_date || null }),
  user_settings: (r) => ({ state_code: r.state_code || 'JHR', weekend_days: sortNums(r.weekend_days || [6, 0]), count_today: !!r.count_today, language: LANGS.includes(r.language) ? r.language : null, user_type: USER_TYPES.includes(r.user_type) ? r.user_type : null }),
  daily_entries: (r) => ({ day: r.day, status: r.status || null, note: String(r.note || '').slice(0, 1000) }),
  custom_holidays: (r) => ({ id: String(r.id), holiday_date: r.holiday_date, name: String(r.name || 'Cuti').slice(0, 100) }),
  disabled_holidays: (r) => ({ holiday_key: String(r.holiday_key) }),
  todos: (r) => ({
    id: String(r.id),
    title: String(r.title || '').slice(0, 200),
    description: String(r.description || '').slice(0, 2000),
    due_date: r.due_date || null,
    priority: r.priority || 'medium',
    category: r.category || 'other',
    is_completed: !!r.is_completed,
    completed_at: r.is_completed ? isoTs(r.completed_at) : null,
    created_at: isoTs(r.created_at) || new Date(0).toISOString(),
  }),
  classes: (r) => ({
    id: String(r.id),
    subject: String(r.subject || '').slice(0, 100),
    code: String(r.code || '').slice(0, 30),
    kind: r.kind || 'lecture',
    day_of_week: Number(r.day_of_week) || 0,
    start_time: String(r.start_time || '').slice(0, 5),
    end_time: String(r.end_time || '').slice(0, 5),
    room: String(r.room || '').slice(0, 100),
    lecturer: String(r.lecturer || '').slice(0, 100),
    color: r.color || 'teal',
    created_at: isoTs(r.created_at) || new Date(0).toISOString(),
  }),
};

/** App state -> { profiles: row, ..., daily_entries: { day: row } ... } */
export function stateToRows(state) {
  const s = state.settings;
  const rows = {
    profiles: ROW.profiles({ student_name: s.studentName, company_name: s.company }),
    internships: ROW.internships({ start_date: s.startDate, end_date: s.endDate }),
    user_settings: ROW.user_settings({ state_code: s.state, weekend_days: s.weekendDays, count_today: s.countToday, language: s.language, user_type: s.userType }),
    daily_entries: {},
    custom_holidays: {},
    disabled_holidays: {},
    todos: {},
    classes: {},
  };
  for (const [day, r] of Object.entries(state.days || {})) {
    if (r && (r.status || r.note)) rows.daily_entries[day] = ROW.daily_entries({ day, status: r.status, note: r.note });
  }
  for (const c of state.holidays.custom || []) rows.custom_holidays[c.id] = ROW.custom_holidays({ id: c.id, holiday_date: c.date, name: c.name });
  for (const k of state.holidays.disabled || []) rows.disabled_holidays[k] = ROW.disabled_holidays({ holiday_key: k });
  for (const td of state.todos || []) {
    rows.todos[td.id] = ROW.todos({
      id: td.id, title: td.title, description: td.description, due_date: td.due, priority: td.priority, category: td.category,
      is_completed: td.done, completed_at: td.completedAt, created_at: td.createdAt,
    });
  }
  for (const c of state.classes || []) {
    rows.classes[c.id] = ROW.classes({
      id: c.id, subject: c.subject, code: c.code, kind: c.kind, day_of_week: c.day, start_time: c.start, end_time: c.end,
      room: c.room, lecturer: c.lecturer, color: c.color, created_at: c.createdAt,
    });
  }
  return rows;
}

/** Raw query results -> the same shape as stateToRows (missing single rows = null). */
export function normalizeFetched(raw) {
  const rows = {};
  for (const t of SINGLE) rows[t] = raw[t] && raw[t][0] ? ROW[t](raw[t][0]) : null;
  for (const [t, { pk }] of Object.entries(KEYED)) {
    rows[t] = {};
    for (const r of raw[t] || []) rows[t][r[pk]] = ROW[t](r);
  }
  return rows;
}

export function isCloudEmpty(rows) {
  return !rows || (SINGLE.every((t) => !rows[t]) && Object.keys(KEYED).every((t) => !Object.keys(rows[t] || {}).length));
}

/** Rows -> app state (anything missing falls back to the defaults). */
export function rowsToState(rows) {
  const st = defaultState();
  const s = st.settings;
  if (rows.profiles) { s.studentName = rows.profiles.student_name; s.company = rows.profiles.company_name; }
  if (rows.internships) { s.startDate = rows.internships.start_date || ''; s.endDate = rows.internships.end_date || ''; }
  if (rows.user_settings) {
    s.state = rows.user_settings.state_code;
    s.weekendDays = [...rows.user_settings.weekend_days];
    s.countToday = rows.user_settings.count_today;
    s.language = rows.user_settings.language || '';
    s.userType = rows.user_settings.user_type || '';
  }
  for (const r of Object.values(rows.daily_entries)) {
    const rec = {};
    if (r.status) rec.status = r.status;
    if (r.note) rec.note = r.note;
    st.days[r.day] = rec;
  }
  st.holidays.custom = Object.values(rows.custom_holidays)
    .sort((a, b) => (a.holiday_date < b.holiday_date ? -1 : a.holiday_date > b.holiday_date ? 1 : 0))
    .map((r) => ({ id: r.id, date: r.holiday_date, name: r.name }));
  st.holidays.disabled = Object.keys(rows.disabled_holidays).sort();
  st.todos = Object.values(rows.todos || {})
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1))
    .map((r) => ({
      id: r.id, title: r.title, description: r.description, due: r.due_date || '', priority: r.priority, category: r.category,
      done: r.is_completed, completedAt: r.completed_at || '', createdAt: r.created_at,
    }));
  st.classes = Object.values(rows.classes || {})
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1))
    .map((r) => ({
      id: r.id, subject: r.subject, code: r.code, kind: r.kind, day: r.day_of_week, start: r.start_time, end: r.end_time,
      room: r.room, lecturer: r.lecturer, color: r.color, createdAt: r.created_at,
    }));
  return sanitize(st);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Operations that turn `prev` rows (null = empty cloud) into `cur` rows. */
export function diffRows(prev, cur) {
  const ops = [];
  for (const t of SINGLE) {
    if (!prev || !same(prev[t], cur[t])) ops.push({ key: t, table: t, type: 'upsert', row: cur[t] });
  }
  for (const t of Object.keys(KEYED)) {
    const p = (prev && prev[t]) || {};
    for (const [id, row] of Object.entries(cur[t])) if (!same(p[id], row)) ops.push({ key: `${t}:${id}`, table: t, type: 'upsert', id, row });
    for (const id of Object.keys(p)) if (!(id in cur[t])) ops.push({ key: `${t}:${id}`, table: t, type: 'delete', id });
  }
  return ops;
}

/** Overlay pending operations on top of downloaded rows. */
export function applyOps(rows, ops) {
  const out = JSON.parse(JSON.stringify(rows));
  for (const t of SINGLE) if (!out[t]) out[t] = ROW[t]({});
  for (const t of Object.keys(KEYED)) if (!out[t]) out[t] = {};
  for (const op of ops) {
    if (SINGLE.includes(op.table)) out[op.table] = op.row;
    else if (op.type === 'upsert') out[op.table][op.id] = op.row;
    else delete out[op.table][op.id];
  }
  return out;
}

export function sameData(stateA, stateB) {
  return same(stateToRows(stateA), stateToRows(stateB));
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

export function isNetworkError(err) {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String(err.message || err.details || err);
  return err.name === 'TypeError' || err.name === 'AuthRetryableFetchError' || /fetch|network|load failed|timeout|ECONN|offline/i.test(msg) || err.status === 0 || err.code === '' && !err.status;
}

/** The table does not exist yet (database not updated with the newer SQL file). */
export const isMissingTable = (err) => !!err && (err.code === 'PGRST205' || err.code === '42P01' || /Could not find the table|relation .* does not exist/i.test(err.message || ''));
/** A column does not exist yet (e.g. user_settings.language). */
export const isMissingColumn = (err, col) => !!err && (err.code === 'PGRST204' || err.code === '42703') && new RegExp(`\\b${col}\\b`).test(err.message || '');

const isAuthError = (err) => err && (err.status === 401 || err.code === 'PGRST301' || err.code === 'PGRST303' || /JWT/i.test(err.message || ''));

export class SyncEngine {
  /**
   * @param {object} o
   * @param {import('@supabase/supabase-js').SupabaseClient} o.client
   * @param {string} o.userId
   * @param {Storage} o.storage
   * @param {(info: object) => void} o.onStatus
   * @param {(state: object) => void} o.onRemoteState
   */
  constructor({ client, userId, storage, onStatus, onRemoteState }) {
    Object.assign(this, { client, userId, storage, onStatus, onRemoteState });
    this.queueKey = `internTracker.queue.${userId}`;
    this.queue = new Map();
    this.baseline = null; // rows as we believe the cloud has them (+ queue)
    this.version = 0; // bumps on every local change / successful push
    this.status = 'syncing';
    this.lastSyncedAt = null;
    this.error = '';
    this.retryMs = 2000;
    this.timers = {};
    this.stopped = false;
    // Optional features: false while the database has not been updated yet.
    this.caps = { todos: true, classes: true, language: true, user_type: true };
    this.loadQueue();
    this._online = () => { this.retryMs = 2000; this.flush().then(() => this.schedulePull(100)); };
    this._offline = () => this.setStatus('offline');
    this._visible = () => { if (!document.hidden) this.schedulePull(300); };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this._online);
      window.addEventListener('offline', this._offline);
      document.addEventListener('visibilitychange', this._visible);
    }
  }

  /* ---- queue persistence ---- */
  loadQueue() {
    try {
      const arr = JSON.parse(this.storage.getItem(this.queueKey) || '[]');
      for (const op of arr) this.queue.set(op.key, op);
    } catch { this.queue.clear(); }
  }
  saveQueue() {
    try { this.storage.setItem(this.queueKey, JSON.stringify([...this.queue.values()])); } catch { /* storage full: still in memory */ }
  }
  pendingCount() { return this.queue.size; }
  pendingOps() { return [...this.queue.values()]; }

  /** Ops that cannot be sent until the database is updated. */
  isBlocked(op) {
    return OPT_TABLES.includes(op.table) && !this.caps[op.table];
  }
  needsDbUpdate() { return [...OPT_TABLES, ...OPT_COLS].some((k) => !this.caps[k]); }

  setStatus(status, error = '') {
    // Everything that could be sent was sent, but some changes wait for a database update.
    if (status === 'synced' && this.queue.size && this.pendingOps().every((op) => this.isBlocked(op))) {
      status = 'error';
      error = t('sync.dbUpdate');
    }
    this.status = status;
    this.error = error;
    if (status === 'synced') this.lastSyncedAt = new Date();
    this.emit();
  }
  emit() {
    this.onStatus?.({ status: this.status, error: this.error, pending: this.queue.size, lastSyncedAt: this.lastSyncedAt, realtime: this.realtimeOk, dbUpdate: this.needsDbUpdate() });
  }

  /* ---- download ---- */
  async fetchRows() {
    const c = this.client;
    const q = (t, order) => c.from(t).select('*').eq('user_id', this.userId).order(order);
    const [res, optRes] = await Promise.all([
      Promise.all([
        q('profiles', 'user_id'), q('internships', 'user_id'), q('user_settings', 'user_id'),
        q('daily_entries', 'day'), q('custom_holidays', 'holiday_date'), q('disabled_holidays', 'holiday_key'),
      ]),
      Promise.all(OPT_TABLES.map((tb) => q(tb, 'created_at'))),
    ]);
    const err = res.find((r) => r.error)?.error;
    if (err) throw err;
    const [profiles, internships, user_settings, daily_entries, custom_holidays, disabled_holidays] = res.map((r) => r.data);
    const before = JSON.stringify(this.caps);
    const opt = {};
    let unblocked = false;
    OPT_TABLES.forEach((tb, i) => {
      const r = optRes[i];
      const had = this.caps[tb];
      if (r.error) {
        if (!isMissingTable(r.error)) throw r.error;
        this.caps[tb] = false; // keep local rows queued until the table exists
        opt[tb] = [];
      } else {
        this.caps[tb] = true;
        opt[tb] = r.data;
        if (!had) unblocked = true;
      }
    });
    if (user_settings && user_settings[0]) for (const col of OPT_COLS) this.caps[col] = col in user_settings[0];
    if (unblocked && this.queue.size) setTimeout(() => this.flush(), 0); // database was updated: upload what was waiting
    if (before !== JSON.stringify(this.caps)) this.emit();
    return normalizeFetched({ profiles, internships, user_settings, daily_entries, custom_holidays, disabled_holidays, ...opt });
  }

  /**
   * A language / intern-or-student choice made on this device but not (yet)
   * stored in the account (new column, or the database was not updated) is
   * kept instead of being reset by a download, and queued so the account gets it.
   */
  keepLanguage(rows) {
    if (!rows.user_settings) return rows;
    const keep = OPT_COLS.filter((col) => this.baseline?.user_settings?.[col] && !rows.user_settings[col]);
    if (!keep.length) return rows;
    rows.user_settings = { ...rows.user_settings };
    for (const col of keep) rows.user_settings[col] = this.baseline.user_settings[col];
    if (keep.some((col) => this.caps[col]) && !this.queue.has('user_settings')) {
      this.queue.set('user_settings', { key: 'user_settings', table: 'user_settings', type: 'upsert', row: rows.user_settings, seq: ++this.version });
      this.saveQueue();
      clearTimeout(this.timers.flush);
      this.timers.flush = setTimeout(() => this.flush(), 400);
    }
    return rows;
  }

  /** Set what we believe the cloud holds (null = empty account). */
  setBaseline(rows) { this.baseline = rows; }

  /** Merge cloud rows with pending local edits. */
  merged(rows) { return applyOps(rows, this.pendingOps()); }

  async pull() {
    if (this.stopped) return;
    const v = this.version;
    try {
      const rows = await this.fetchRows();
      if (this.stopped) return;
      if (v !== this.version || this.flushing) { this.schedulePull(500); return; } // local edits raced the download
      const merged = this.merged(this.keepLanguage(rows));
      this.baseline = merged;
      this.onRemoteState?.(rowsToState(merged));
      if (!this.queue.size || this.pendingOps().every((op) => this.isBlocked(op))) this.setStatus('synced');
    } catch (e) {
      this.handleError(e, 'pull');
    }
  }

  schedulePull(ms = 800) {
    if (this.stopped) return;
    clearTimeout(this.timers.pull);
    this.timers.pull = setTimeout(() => this.pull(), ms);
  }

  /* ---- upload ---- */
  /** Call after every local change. */
  track(state) {
    if (this.stopped) return;
    const cur = stateToRows(state);
    const ops = diffRows(this.baseline, cur);
    this.baseline = cur;
    if (!ops.length) return;
    for (const op of ops) this.queue.set(op.key, { ...op, seq: ++this.version });
    this.saveQueue();
    this.setStatus(navigator.onLine === false ? 'offline' : 'syncing');
    clearTimeout(this.timers.flush);
    this.timers.flush = setTimeout(() => this.flush(), 400);
  }

  async flush() {
    if (this.stopped) return;
    if (this.flushing) { this.flushAgain = true; return; }
    const batch = this.pendingOps().filter((op) => !this.isBlocked(op));
    if (!batch.length) { this.setStatus('synced'); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.setStatus('offline'); return; }
    this.flushing = true;
    this.setStatus('syncing');
    let failed = false;
    try {
      const groups = new Map();
      for (const op of batch) {
        const g = `${op.table}|${op.type}`;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(op);
      }
      // Deletes first, then upserts (keys are unique per op, so order is safe).
      const ordered = [...groups.entries()].sort(([a], [b]) => (a.endsWith('delete') ? -1 : 0) - (b.endsWith('delete') ? -1 : 0));
      for (const [g, ops] of ordered) {
        const [table, type] = g.split('|');
        let res;
        if (type === 'upsert') {
          const conflict = KEYED[table]?.conflict || 'user_id';
          const body = ops.map((o) => {
            const row = { ...o.row, user_id: this.userId };
            if (table === 'user_settings') for (const col of OPT_COLS) if (!this.caps[col]) delete row[col];
            return row;
          });
          res = await this.client.from(table).upsert(body, { onConflict: conflict });
          for (let i = 0; i < OPT_COLS.length && res.error && table === 'user_settings'; i++) {
            const col = OPT_COLS.find((c) => this.caps[c] && isMissingColumn(res.error, c));
            if (!col) break;
            // Database not updated yet: save the other settings now, this value stays on this device.
            this.caps[col] = false;
            body.forEach((r) => delete r[col]);
            res = await this.client.from(table).upsert(body, { onConflict: conflict });
          }
        } else {
          res = await this.client.from(table).delete().eq('user_id', this.userId).in(KEYED[table].pk, ops.map((o) => o.id));
        }
        if (res.error) {
          if (isNetworkError(res.error) || isAuthError(res.error)) throw res.error;
          if (OPT_TABLES.includes(table) && isMissingTable(res.error)) {
            this.caps[table] = false; // keep them queued; uploaded after the database update
            continue;
          }
          // Data rejected by the database (validation / policy): drop it so it cannot block the queue.
          console.error('Sync rejected', table, res.error);
          this.dropOps(ops);
          this.setStatus('error', res.error.message);
          failed = true;
          continue;
        }
        this.dropOps(ops);
        this.version++;
      }
      this.retryMs = 2000;
      if (!failed) this.setStatus(this.pendingOps().some((op) => !this.isBlocked(op)) ? 'syncing' : 'synced');
    } catch (e) {
      this.handleError(e, 'flush');
    } finally {
      this.flushing = false;
    }
    if (this.flushAgain || (this.queue.size && this.status === 'syncing')) {
      this.flushAgain = false;
      clearTimeout(this.timers.flush);
      this.timers.flush = setTimeout(() => this.flush(), 300);
    }
  }

  dropOps(ops) {
    for (const op of ops) if (this.queue.get(op.key) === op || this.queue.get(op.key)?.seq === op.seq) this.queue.delete(op.key);
    this.saveQueue();
  }

  async handleError(e, where) {
    if (this.stopped) return;
    if (isAuthError(e)) {
      const { error } = await this.client.auth.refreshSession();
      if (error) { this.setStatus('error', t('sync.sessionEnded')); return; }
      this.retry(where, 500);
      return;
    }
    if (isNetworkError(e)) {
      this.setStatus('offline');
      this.retry(where, this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 60000);
      return;
    }
    console.error('Sync error', where, e);
    this.setStatus('error', e.message || String(e));
    this.retry(where, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 60000);
  }

  retry(where, ms) {
    clearTimeout(this.timers.retry);
    this.timers.retry = setTimeout(() => (where === 'pull' ? this.pull() : this.flush()), ms);
  }

  /* ---- live updates from other devices ---- */
  startRealtime() {
    this.channel = this.client
      .channel(`sync-${this.userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_cursor', filter: `user_id=eq.${this.userId}` }, () => this.schedulePull(700))
      .subscribe((st) => {
        this.realtimeOk = st === 'SUBSCRIBED';
        this.emit();
      });
    // Fallback when Realtime is unavailable (or a network drops events): check every 60 s.
    this.timers.poll = setInterval(() => { if (!document.hidden) this.schedulePull(0); }, 60000);
  }

  async stop() {
    this.stopped = true;
    Object.values(this.timers).forEach((t) => { clearTimeout(t); clearInterval(t); });
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this._online);
      window.removeEventListener('offline', this._offline);
      document.removeEventListener('visibilitychange', this._visible);
    }
    if (this.channel) await this.client.removeChannel(this.channel);
  }

  clearLocal() {
    this.queue.clear();
    try { this.storage.removeItem(this.queueKey); } catch { /* ignore */ }
  }
}
