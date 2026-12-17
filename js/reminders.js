// Class reminders on this device: preferences, notification permission,
// timers and showing the notification. The timing itself is planned by
// planReminders() (timetable.js, unit tested).
//
// Limits (web apps): a page can only run timers while it is open or was used
// recently, so these notifications are best-effort. For reminders that always
// ring, the timetable can be added to the phone calendar (.ics with alarms).
import { planReminders } from './timetable.js';

const PREF_KEY = 'internTracker.reminders';
const FIRED_KEY = 'internTracker.remindersFired';
const DEFAULTS = { on: false, before: 10 };

export function readPrefs(storage = globalThis.localStorage) {
  try {
    const p = { ...DEFAULTS, ...JSON.parse(storage.getItem(PREF_KEY) || '{}') };
    return { on: !!p.on, before: [5, 10, 15, 30, 60].includes(Number(p.before)) ? Number(p.before) : 10 };
  } catch { return { ...DEFAULTS }; }
}
export function writePrefs(p, storage = globalThis.localStorage) {
  try { storage.setItem(PREF_KEY, JSON.stringify({ on: !!p.on, before: Number(p.before) || 10 })); } catch { /* storage blocked */ }
}

export function permission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

export async function requestPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}

/** Show a system notification (through the service worker when there is one: required on Android). */
export async function notify(title, { body = '', tag = '' } = {}) {
  if (permission() !== 'granted') return false;
  const opts = { body, tag: tag || undefined, icon: './icons/icon-192.png', badge: './icons/favicon-32.png', data: { url: './#jadual' }, renotify: !!tag };
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg) { await reg.showNotification(title, opts); return true; }
  } catch { /* fall back below */ }
  try { new Notification(title, opts); return true; } catch { return false; }
}

/* ---- "already reminded" memory (shared by all tabs on this device) ---- */
function readFired() {
  try { return JSON.parse(localStorage.getItem(FIRED_KEY) || '[]'); } catch { return []; }
}
export function wasFired(key) { return readFired().includes(key); }
export function markFired(key) {
  const list = readFired().filter((k) => k !== key);
  list.push(key);
  try { localStorage.setItem(FIRED_KEY, JSON.stringify(list.slice(-200))); } catch { /* ignore */ }
}

let timers = [];
export function clearAll() { timers.forEach(clearTimeout); timers = []; }

/**
 * (Re)plan timers for the next 24 hours. Call after any change and every
 * minute; it is cheap. onFire(reminder) is called once per class occurrence.
 */
export function schedule({ classes, before, opts, onFire, now = new Date() }) {
  clearAll();
  for (const r of planReminders(classes, now, { before, ...opts })) {
    if (wasFired(r.key)) continue;
    const wait = Math.max(0, r.remindAt - now.getTime());
    timers.push(setTimeout(() => {
      if (wasFired(r.key)) return; // another tab got there first
      markFired(r.key);
      onFire(r);
    }, Math.min(wait, 2 ** 31 - 1)));
  }
}
