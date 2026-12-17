// Persistence layer. Without an account everything lives in one localStorage
// key (STORAGE_KEY). With a cloud account, Supabase is the source of truth and
// localStorage only keeps a per-user offline cache (userCacheKey).
import { sanitizeClass } from './timetable.js';
export const STORAGE_KEY = 'internTracker.v1';
export const userCacheKey = (userId) => `internTracker.v1.user.${userId}`;

export const DEFAULT_STUDENT = '';
export const DEFAULT_COMPANY = '';
/** Placeholder names used by earlier versions; treated as "not filled in". */
const OLD_PLACEHOLDERS = { studentName: 'kasukabe', company: 'tadika futaba' };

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
      language: '', // '' = not chosen yet (device preference / Bahasa Melayu is used)
      userType: '', // 'intern' (internship) | 'student' (college / university semester); '' = never chosen (works as intern)
    },
    holidays: {
      custom: [], // [{ id, date, name }]
      disabled: [], // built-in keys "date|name" the user removed
    },
    days: {}, // date -> { status?: 'done'|'undone'|'leave', note?: string }
    todos: [], // [{ id, title, description, due, priority, category, done, completedAt, createdAt }]
    classes: [], // timetable: [{ id, subject, code, kind, day, start, end, room, lecturer, color, createdAt }]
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
  for (const k of ['studentName', 'company']) if (st.settings[k].trim().toLowerCase() === OLD_PLACEHOLDERS[k]) st.settings[k] = '';
  st.version = 2;
  if (!Array.isArray(st.settings.weekendDays)) st.settings.weekendDays = [6, 0];
  st.settings.weekendDays = [...new Set(st.settings.weekendDays.map(Number).filter((n) => n >= 0 && n <= 6))];
  if (!Array.isArray(st.holidays.custom)) st.holidays.custom = [];
  if (!Array.isArray(st.holidays.disabled)) st.holidays.disabled = [];
  if (!st.days || typeof st.days !== 'object' || Array.isArray(st.days)) st.days = {};
  st.settings.language = st.settings.language === 'en' || st.settings.language === 'ms' ? st.settings.language : '';
  st.todos = Array.isArray(st.todos) ? st.todos.map(sanitizeTodo).filter(Boolean) : [];
  st.settings.userType = ['intern', 'student'].includes(st.settings.userType) ? st.settings.userType : '';
  st.classes = Array.isArray(st.classes) ? st.classes.map(sanitizeClass).filter(Boolean) : [];
  return st;
}

export const PRIORITIES = ['low', 'medium', 'high'];
export const CATEGORIES = ['work', 'personal', 'assignment', 'meeting', 'other'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
// Real calendar date only (2026-02-31 is rejected).
const isDate = (v) => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;

/** One to-do task in a known-good shape (or null when unusable). */
export function sanitizeTodo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title ?? '').trim().slice(0, 200);
  if (!title || !raw.id) return null;
  return {
    id: String(raw.id).slice(0, 40),
    title,
    description: String(raw.description ?? '').slice(0, 2000),
    due: isDate(raw.due) ? raw.due : '',
    priority: PRIORITIES.includes(raw.priority) ? raw.priority : 'medium',
    category: CATEGORIES.includes(raw.category) ? raw.category : 'other',
    done: !!raw.done,
    completedAt: raw.done && isTime(raw.completedAt) ? new Date(raw.completedAt).toISOString() : '',
    createdAt: isTime(raw.createdAt) ? new Date(raw.createdAt).toISOString() : new Date(0).toISOString(),
  };
}

/** Random UUID v4 for new tasks. */
export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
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
  return !!(s.startDate || s.endDate || Object.keys(state.days).length || state.holidays.custom.length || state.holidays.disabled.length || (state.todos || []).length || (state.classes || []).length
    || !!s.studentName.trim() || !!s.company.trim());
}

/** Clear daily ticks/notes only; dates, names, holidays, tasks and preferences stay. */
export function resetProgress(state) {
  return { ...state, days: {} };
}

/** Wipe everything (dates, names, tasks, timetable...). The interface language and intern / student choice are kept. */
export function resetAll(state) {
  const fresh = defaultState();
  if (state?.settings?.language) fresh.settings.language = state.settings.language;
  if (state?.settings?.userType) fresh.settings.userType = state.settings.userType;
  return fresh;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
