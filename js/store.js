// Persistence layer. Without an account everything lives in one localStorage
// key (STORAGE_KEY). With a cloud account, Supabase is the source of truth and
// localStorage only keeps a per-user offline cache (userCacheKey).
export const STORAGE_KEY = 'internTracker.v1';
export const userCacheKey = (userId) => `internTracker.v1.user.${userId}`;

export const DEFAULT_STUDENT = 'Kasukabe';
export const DEFAULT_COMPANY = 'Tadika Futaba';

export function defaultState() {
  return {
    version: 2,
    settings: {
      startDate: '',
      endDate: '',
      state: 'JHR',
      weekendDays: [6, 0],
      countToday: false,
      studentName: DEFAULT_STUDENT,
      company: DEFAULT_COMPANY,
    },
    holidays: {
      custom: [], // [{ id, date, name }]
      disabled: [], // built-in keys "date|name" the user removed
    },
    days: {}, // date -> { status?: 'done'|'undone'|'leave', note?: string }
    ui: { tab: 'dashboard' },
  };
}

function merge(base, saved) {
  const out = { ...base };
  for (const k of Object.keys(saved || {})) {
    const b = base[k], s = saved[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && s && typeof s === 'object' && !Array.isArray(s) ? merge(b, s) : s;
  }
  return out;
}

/** Version 1 stored a free "title" ("MISI INTERN KASUKABE!"); pull the name out of it. */
function studentFromTitle(title) {
  const m = /^\s*MISI\s+INTERN\s+(.+?)\s*!*\s*$/i.exec(title || '');
  if (!m) return DEFAULT_STUDENT;
  return m[1].toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase());
}

/** Normalise any (possibly old or hand-edited) object into a valid state. */
export function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const st = merge(defaultState(), src);
  if (src.settings && src.settings.studentName === undefined && 'title' in src.settings) {
    st.settings.studentName = studentFromTitle(src.settings.title);
  }
  delete st.settings.title;
  if (typeof st.settings.studentName !== 'string') st.settings.studentName = DEFAULT_STUDENT;
  if (typeof st.settings.company !== 'string') st.settings.company = DEFAULT_COMPANY;
  st.version = 2;
  if (!Array.isArray(st.settings.weekendDays)) st.settings.weekendDays = [6, 0];
  st.settings.weekendDays = [...new Set(st.settings.weekendDays.map(Number).filter((n) => n >= 0 && n <= 6))];
  if (!Array.isArray(st.holidays.custom)) st.holidays.custom = [];
  if (!Array.isArray(st.holidays.disabled)) st.holidays.disabled = [];
  if (!st.days || typeof st.days !== 'object' || Array.isArray(st.days)) st.days = {};
  return st;
}

export function load(storage = globalThis.localStorage, key = STORAGE_KEY) {
  try {
    const txt = storage && storage.getItem(key);
    return sanitize(txt ? JSON.parse(txt) : null);
  } catch (e) {
    console.warn('Data simpanan rosak, guna lalai.', e);
    return defaultState();
  }
}

export function save(state, storage = globalThis.localStorage, key = STORAGE_KEY) {
  try {
    storage.setItem(key, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error('Gagal simpan', e);
    return false;
  }
}

/** True when the user has entered anything worth keeping (used by the cloud migration). */
export function hasUserData(state) {
  const s = state.settings;
  return !!(s.startDate || s.endDate || Object.keys(state.days).length || state.holidays.custom.length || state.holidays.disabled.length
    || (s.studentName && s.studentName !== DEFAULT_STUDENT) || (s.company && s.company.toLowerCase() !== DEFAULT_COMPANY.toLowerCase()));
}

/** Clear daily ticks/notes only; dates, names, holidays and preferences stay. */
export function resetProgress(state) {
  return { ...state, days: {} };
}

/** Wipe everything, including the internship dates and the student/company names. */
export function resetAll() {
  return defaultState();
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
