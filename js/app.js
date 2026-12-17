// App controller: owns the state, recalculates, renders and handles events.
import * as D from './dates.js';
import { computeProgress, validateSettings, buildCSV, csvCell, dayStateLabel } from './calc.js';
import { STATES, effectiveHolidays, holidayMap, builtinForState, stateByCode, parseHolidayImport } from './holidays.js';
import * as store from './store.js';
import { toast, openModal, confirmDialog, downloadFile, copyText, countUp, esc } from './ui.js';
import { t, setLang, getLang, normLang, readLangPref, writeLangPref, holidayName, stateName, setUserType } from './i18n.js';
import { sanitizeClass, findOverlaps, suggestColor, buildICS, todaysClasses, isTime, toMin, CLASS_COLORS } from './timetable.js';
import * as rem from './reminders.js';
import * as photo from './photo.js';
import * as V from './views.js';
import * as cloud from './cloud.js';
import { SyncEngine, isCloudEmpty, rowsToState, stateToRows, sameData } from './sync.js';

const $ = (sel, root = document) => root.querySelector(sel);

let state = store.defaultState();
// Session: 'local' = this browser only (original behaviour), 'cloud' = Supabase account.
let mode = 'local';
let screen = 'loading'; // 'app' | 'auth' | 'loading'
let authMode = 'login';
let authOpts = {};
let user = null; // { id, email }
let sync = null; // SyncEngine while signed in
let syncInfo = null; // last status from the engine
let installEvt = null; // beforeinstallprompt event (PWA)
const LOCAL_MODE_KEY = 'internTracker.mode';
const MIGRATION_KEY = 'internTracker.v1.migration';
// Optional ?today=YYYY-MM-DD override for demos/testing.
const urlToday = new URLSearchParams(location.search).get('today');
const getToday = () => (urlToday && D.isValidISO(urlToday) ? urlToday : D.todayISO());

const ui = {
  tab: 'dashboard',
  filter: 'all',
  showWeekends: false,
  calMonth: '',
  holYear: 'range',
  todoFilter: 'all',
  todoSearch: '',
  todoSort: 'due',
  ttDay: null, // timetable: weekday number, 'week', or null = today
};
const isStudent = () => state.settings.userType === 'student';
// Timetable photo (this device only): object URL of the loaded picture.
let photoInfo = { key: '', url: '', loading: false };
let ctx = null;
let prevNums = {};
let lastToday = getToday();

/* ---------- state + calculation ---------- */
const cacheKey = () => (mode === 'cloud' && user ? store.userCacheKey(user.id) : store.STORAGE_KEY);

/** Save locally (cache) and, when signed in, queue the change for the cloud. */
function persist() {
  if (screen !== 'app') return;
  if (!store.save(state, localStorage, cacheKey())) toast(t('common.saveFailed'));
  if (mode === 'cloud' && sync) sync.track(state);
}

/** "Now" for the timetable: real time, or the ?today= date at the current time of day. */
function getNow() {
  const n = new Date();
  if (!urlToday || !D.isValidISO(urlToday)) return n;
  const [y, m, d] = urlToday.split('-').map(Number);
  return new Date(y, m - 1, d, n.getHours(), n.getMinutes(), n.getSeconds());
}

function buildCtx() {
  const today = getToday();
  const s = state.settings;
  const holidayList = effectiveHolidays({ state: s.state, custom: state.holidays.custom, disabled: state.holidays.disabled });
  const hmap = holidayMap(holidayList);
  const result = computeProgress({
    startDate: s.startDate,
    endDate: s.endDate,
    weekendDays: s.weekendDays,
    holidays: hmap,
    days: state.days,
    today,
    countToday: s.countToday,
  });
  return {
    state,
    today,
    result,
    holidayList,
    hmap,
    ui,
    stateInfo: stateByCode(s.state),
    builtinAll: builtinForState(s.state),
    mode,
    screen,
    email: user?.email || '',
    sync: mode === 'cloud' ? syncInfo || { status: sync?.status || 'syncing', pending: sync?.pendingCount() || 0 } : cloud.cloudEnabled ? { status: 'local' } : null,
    cloudEnabled: cloud.cloudEnabled,
    canInstall: !!installEvt,
    standalone: window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
    now: getNow(),
    reminders: { ...rem.readPrefs(), perm: rem.permission() },
    photoUrl: photoInfo.key === currentPhotoKey() ? photoInfo.url : '',
  };
}

/* ---------- rendering ---------- */
function render({ focusMain = false } = {}) {
  setUserType(screen === 'app' ? state.settings.userType : authOpts.userType); // intern / semester wording
  ctx = buildCtx();
  $('#tabs').hidden = screen !== 'app';
  $('#tabs').setAttribute('aria-label', t('tab.nav'));
  if (screen !== 'app') {
    $('#hero').innerHTML = V.heroView(ctx);
    $('#main').innerHTML = screen === 'auth' ? V.authView(authMode, authOpts) : V.loadingView();
    return;
  }
  if (!ui.calMonth) ui.calMonth = defaultCalMonth();
  if (ui.holYear === 'range' && !ctx.result.valid) ui.holYear = String(D.parts(ctx.today).y);
  $('#hero').innerHTML = V.heroView(ctx);
  if (ui.tab === 'jadual' && !isStudent()) ui.tab = 'dashboard';
  $('#tabs').innerHTML = V.tabsView(ui.tab, isStudent());
  const view = { dashboard: V.dashboardView, jadual: V.timetableView, checklist: V.checklistView, kalendar: V.calendarView, cuti: V.holidaysView, tugasan: V.todoView, tetapan: V.settingsView }[ui.tab] || V.dashboardView;
  const main = $('#main');
  main.innerHTML = view(ctx);
  afterRender();
  if (focusMain) main.focus({ preventScroll: true });
  scheduleReminders();
  if (isStudent() && photoInfo.key !== currentPhotoKey() && !photoInfo.loading) refreshPhoto();
}

function defaultCalMonth() {
  const r = ctx.result;
  if (!r.valid) return D.monthKey(ctx.today);
  if (ctx.today < r.startDate) return D.monthKey(r.startDate);
  if (ctx.today > r.endDate) return D.monthKey(r.endDate);
  return D.monthKey(ctx.today);
}

function afterRender() {
  const r = ctx.result;
  // Animated progress fill + numbers.
  const fill = $('#fill');
  if (fill) {
    const pct = +fill.dataset.pct;
    const from = prevNums.percent ?? 0;
    fill.style.width = `${from}%`;
    void fill.offsetWidth; // restart transition from previous value
    requestAnimationFrame(() => { fill.style.width = `${pct}%`; });
  }
  document.querySelectorAll('[data-count]').forEach((el) => {
    const key = el.dataset.count;
    const to = parseFloat(el.textContent);
    const from = prevNums[key] ?? (key === 'percent' ? 0 : to);
    countUp(el, from, to, +(el.dataset.dec || 0));
    prevNums[key] = to;
  });
  if (r.valid) prevNums.percent = r.percent;
  // Live preview in date forms.
  document.querySelectorAll('[data-form="dates"]').forEach(updateDatePreview);
}

function updateDatePreview(form) {
  const start = form.startDate.value;
  const end = form.endDate.value;
  const prev = form.querySelector('[data-preview]');
  if (!start || !end) { prev.textContent = ''; return; }
  const r = computeProgress({ startDate: start, endDate: end, weekendDays: state.settings.weekendDays, holidays: ctx.hmap, days: state.days, today: ctx.today, countToday: state.settings.countToday });
  prev.textContent = r.valid
    ? t('dates.preview', { cal: r.calendarDays, base: r.weekdaysCount, net: r.totalWorking, hols: r.holidaysOnWorkdays.length })
    : '';
}

function setTab(tab, push = true) {
  if (!V.TABS.some((tb) => tb.id === tab) || (tab === 'jadual' && !isStudent())) tab = 'dashboard';
  ui.tab = tab;
  state.ui.tab = tab;
  persist();
  if (push && location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  render({ focusMain: true });
  // The checklist can be very long: open it at the current week.
  const week = tab === 'checklist' && ui.filter === 'all' && document.getElementById('week-' + D.startOfWeek(ctx.today));
  if (week && week.previousElementSibling) scrollToWeek(week);
  else window.scrollTo({ top: Math.min(window.scrollY, $('#tabs').offsetTop), behavior: 'smooth' });
}

/** Scroll so a week card sits just below the sticky tab bar. */
function scrollToWeek(el, behavior = 'auto') {
  const tabs = $('#tabs');
  const offset = (getComputedStyle(tabs).position === 'sticky' ? tabs.offsetHeight : 0) + 12;
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior });
}

/* ---------- actions ---------- */
function saveDates(form) {
  const startDate = form.startDate.value;
  const endDate = form.endDate.value;
  const errors = validateSettings({ startDate, endDate, weekendDays: state.settings.weekendDays });
  const box = form.querySelector('[data-errors]');
  form.startDate.classList.toggle('invalid', !D.isValidISO(startDate));
  form.endDate.classList.toggle('invalid', !D.isValidISO(endDate) || (D.isValidISO(startDate) && endDate < startDate));
  if (errors.length) { box.innerHTML = errors.join('<br>'); return; }
  const test = computeProgress({ startDate, endDate, weekendDays: state.settings.weekendDays, holidays: ctx.hmap, today: ctx.today });
  if (!test.valid) { box.innerHTML = test.errors.join('<br>'); return; }
  const changed = startDate !== state.settings.startDate || endDate !== state.settings.endDate;
  state.settings.startDate = startDate;
  state.settings.endDate = endDate;
  persist();
  ui.calMonth = '';
  ui.holYear = 'range';
  toast(changed ? t('dates.savedRecalc') : t('dates.saved'));
  if (ui.tab === 'tetapan' || ui.tab === 'dashboard') render();
}

function exportCSV() {
  const r = ctx.result;
  if (!r.valid) return toast(t('csv.needDates'));
  const csv = '\uFEFF' + buildCSV(r, csvMeta());
  downloadFile(`${getLang() === 'en' ? 'internship-progress' : 'progres-latihan-industri'}-${ctx.today}.csv`, csv, 'text/csv');
  toast(t('csv.downloaded'));
}

function csvMeta() {
  return { student: state.settings.studentName, company: state.settings.company, stateName: stateName(ctx.stateInfo), holidayName };
}

async function resetProgress() {
  const n = Object.keys(state.days).length;
  const ok = await confirmDialog({
    title: t('reset.progressTitle'),
    message: t('reset.progressMsg', { n }),
    confirmText: t('reset.progressOk'),
    danger: true,
  });
  if (!ok) return;
  state = store.resetProgress(state);
  persist();
  prevNums = {};
  render();
  toast(t('reset.progressDone'));
}

async function resetAll() {
  const ok = await confirmDialog({
    title: t('reset.allTitle'),
    message: t('reset.allMsg', { cloud: mode === 'cloud' ? t('reset.allCloud') : '' }),
    confirmText: t('reset.allOk'),
    danger: true,
    requireText: 'RESET',
  });
  if (!ok) return;
  state = store.resetAll(state); // keeps the chosen language
  persist();
  if (mode === 'cloud' && sync) sync.flush();
  prevNums = {};
  ui.tab = 'dashboard';
  ui.calMonth = '';
  history.replaceState(null, '', '#dashboard');
  render();
  toast(t('reset.allDone'));
}

function setDay(date, patch) {
  const rec = { ...(state.days[date] || {}), ...patch };
  if (!rec.status) delete rec.status;
  if (!rec.note) delete rec.note;
  if (Object.keys(rec).length) state.days[date] = rec;
  else delete state.days[date];
  persist();
}

function toggleDay(date) {
  const e = ctx.result.days.find((d) => d.date === date);
  if (!e || e.type !== 'work') return;
  const elapsed = date < ctx.today || (e.isToday && state.settings.countToday);
  let next;
  if (e.state === 'done') next = elapsed ? 'undone' : undefined; // today: back to auto/pending
  else if (e.state === 'upcoming') return toast(t('chk.notArrived'));
  else next = 'done'; // today/missed/leave -> done
  setDay(date, { status: next });
  const label = next === 'undone' ? t('chk.toastUndone') : next === 'done' ? t('chk.toastDone') : t('chk.toastAuto');
  toast(`${D.formatShort(date)}: ${label}`);
  render();
}

function openDay(date) {
  const entry = ctx.result.valid ? ctx.result.days.find((d) => d.date === date) : null;
  if (!entry) return;
  let timer;
  openModal({
    title: D.formatLong(date),
    tone: entry.type === 'holiday' ? 'pink' : entry.type === 'work' ? 'turq' : '',
    html: V.dayDialogHTML(entry, state.days[date] || {}, ctx),
    onMount(dlg) {
      const note = dlg.querySelector('#day-note');
      const hint = dlg.querySelector('[data-save-hint]');
      note.addEventListener('input', () => {
        hint.textContent = t('dd.saving');
        clearTimeout(timer);
        timer = setTimeout(() => { setDay(date, { note: note.value.trim() }); hint.textContent = t('dd.saved'); }, 350);
      });
      dlg.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
        const v = b.dataset.v;
        setDay(date, { status: v === 'auto' ? undefined : v });
        dlg.querySelectorAll('.opt').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        const fresh = buildCtx().result.days.find((d) => d.date === date);
        const cur = dlg.querySelector('[data-cur-state]');
        if (cur && fresh) cur.textContent = dayStateLabel(fresh.state);
        hint.textContent = t('dd.statusSaved');
      }));
    },
  }).then(() => {
    clearTimeout(timer);
    const note = document.getElementById('day-note');
    if (note) setDay(date, { note: note.value.trim() });
    render();
  });
}

/* ---------- holidays ---------- */
function findHoliday(key) {
  if (key.startsWith('custom:')) {
    const id = key.slice(7);
    const c = state.holidays.custom.find((x) => x.id === id);
    return c ? { ...c, key, source: 'custom' } : null;
  }
  return ctx.builtinAll.find((h) => h.key === key) || null;
}

async function deleteHoliday(key) {
  const h = findHoliday(key);
  if (!h) return;
  const ok = await confirmDialog({
    title: t('hol.delTitle'),
    message: t('hol.delMsg', { name: escapeHtml(h.source === 'builtin' ? holidayName(h.name) : h.name), date: D.formatShort(h.date) }) + (h.source === 'builtin' ? t('hol.delOfficial') : ''),
    confirmText: t('common.delete'),
    danger: true,
  });
  if (!ok) return;
  if (h.source === 'custom') state.holidays.custom = state.holidays.custom.filter((c) => c.id !== h.id);
  else state.holidays.disabled = [...new Set([...state.holidays.disabled, h.key])];
  persist();
  render();
  toast(t('hol.deleted'));
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function editHoliday(key) {
  const h = findHoliday(key);
  if (!h) return;
  openModal({
    title: t('hol.editTitle'),
    tone: 'pink',
    html: `<form class="modal-body" data-edit-hol novalidate>
      ${h.source === 'builtin' ? `<div class="notice">${t('hol.editOfficial')}</div>` : ''}
      <div class="field"><label for="eh-date">${t('hol.date')}</label><input class="input" type="date" id="eh-date" name="date" value="${h.date}" required></div>
      <div class="field"><label for="eh-name">${t('hol.nameLabel')}</label><input class="input" id="eh-name" name="name" maxlength="80" value="${escapeHtml(h.source === 'builtin' ? holidayName(h.name) : h.name)}" required></div>
      <div class="err-text" data-err></div>
      <div class="modal-foot" style="padding:8px 0 0"><button type="button" class="btn btn-sm" data-close>${t('common.cancel')}</button><button type="submit" class="btn btn-sm btn-yellow">${t('common.save')}</button></div>
    </form>`,
    onMount(dlg, close) {
      const form = dlg.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const date = form.date.value;
        const name = form.name.value.trim();
        if (!D.isValidISO(date)) { form.querySelector('[data-err]').textContent = t('hol.errDate'); return; }
        if (!name) { form.querySelector('[data-err]').textContent = t('hol.errName'); return; }
        if (h.source === 'custom') {
          const c = state.holidays.custom.find((x) => x.id === h.id);
          c.date = date; c.name = name;
        } else {
          state.holidays.disabled = [...new Set([...state.holidays.disabled, h.key])];
          state.holidays.custom.push({ id: store.uid(), date, name });
        }
        persist();
        close(true);
      });
    },
  }).then((saved) => { if (saved) { render(); toast(t('hol.updated')); } });
}

function addHoliday(form) {
  const date = form.date.value;
  const until = form.until?.value || '';
  const name = form.name.value.trim();
  const err = $('[data-hol-error]');
  if (!D.isValidISO(date)) { err.textContent = t('hol.errPickDate'); form.date.classList.add('invalid'); return; }
  if (!name) { err.textContent = t('hol.errName'); form.name.classList.add('invalid'); return; }
  if (until && until !== date) return addHolidayRange(form, date, until, name);
  const exists = ctx.holidayList.some((h) => h.date === date && h.name.toLowerCase() === name.toLowerCase());
  if (exists) { err.textContent = t('hol.errExists'); return; }
  state.holidays.custom.push({ id: store.uid(), date, name });
  persist();
  const already = ctx.hmap.has(date);
  render();
  toast(already ? t('hol.addedSameDate') : t('hol.added', { name }));
}

/** Several days with one name (e.g. a mid-semester break). Weekend days are skipped. */
function addHolidayRange(form, from, until, name) {
  const err = $('[data-hol-error]');
  if (!D.isValidISO(until) || until < from || D.diffDays(from, until) > 60) { err.textContent = t('hol.errRange'); form.until.classList.add('invalid'); return; }
  let n = 0;
  for (const date of D.eachDay(from, until)) {
    if (state.settings.weekendDays.includes(D.weekday(date))) continue;
    if (ctx.holidayList.some((h) => h.date === date && h.name.toLowerCase() === name.toLowerCase())) continue;
    state.holidays.custom.push({ id: store.uid(), date, name });
    n++;
  }
  if (!n) { err.textContent = t('hol.errExists'); return; }
  persist();
  render();
  toast(t('hol.addedRange', { name, n }));
}

function importHolidays(text) {
  const { items, errors } = parseHolidayImport(text);
  let added = 0, skipped = 0;
  for (const it of items) {
    const dup = ctx.holidayList.some((h) => h.date === it.date && h.name.toLowerCase() === it.name.toLowerCase())
      || state.holidays.custom.some((h) => h.date === it.date && h.name.toLowerCase() === it.name.toLowerCase());
    if (dup) { skipped++; continue; }
    state.holidays.custom.push({ id: store.uid(), date: it.date, name: it.name });
    added++;
  }
  persist();
  render();
  const box = $('[data-import-result]');
  if (box) box.innerHTML = `${t('hol.imported', { n: added })}${skipped ? t('hol.importedDup', { n: skipped }) : ''}.${errors.length ? `<div class="err-text">${errors.slice(0, 5).map(escapeHtml).join('<br>')}${errors.length > 5 ? `<br>${t('hol.importMore', { n: errors.length - 5 })}` : ''}</div>` : ''}`;
  toast(t('hol.importToast', { n: added }));
}

/* ---------- backup ---------- */
function backup() {
  downloadFile(`${getLang() === 'en' ? 'backup' : 'sandaran'}-misi-intern-${ctx.today}.json`, JSON.stringify(state, null, 2), 'application/json');
  toast(t('bk.downloaded'));
}

async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || !data.settings) throw new Error(t('bk.notBackup'));
    const ok = await confirmDialog({ title: t('bk.restoreTitle'), message: t('bk.restoreMsg'), confirmText: t('bk.restoreOk'), danger: true });
    if (!ok) return;
    state = store.sanitize(data);
    adoptLanguage(); // older backups have no language: keep the current one
    persist();
    ui.calMonth = '';
    render();
    toast(t('bk.restored'));
  } catch (e) {
    // JSON parser messages ("Bad control character…") mean nothing to users.
    toast(e instanceof SyntaxError ? t('bk.damaged') : t('bk.invalid', { msg: e.message }), 4000);
  }
}

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const el = e.target;
  const lang = el.closest('[data-lang]');
  if (lang) return setLanguage(lang.dataset.lang);
  const tab = el.closest('[data-tab]');
  if (tab) return setTab(tab.dataset.tab);

  const toggle = el.closest('[data-toggle]');
  if (toggle) { e.stopPropagation(); return toggleDay(toggle.dataset.toggle); }

  const tt = el.closest('[data-todo-toggle]');
  if (tt) return toggleTodo(tt.dataset.todoToggle);
  const te = el.closest('[data-todo-edit]');
  if (te) return openTodoForm(te.dataset.todoEdit);
  const tdl = el.closest('[data-todo-del]');
  if (tdl) return deleteTodo(tdl.dataset.todoDel);
  const tf = el.closest('[data-todo-filter]');
  if (tf) { ui.todoFilter = tf.dataset.todoFilter; return render(); }

  const ut = el.closest('[data-user-type]');
  if (ut) return chooseUserType(ut.dataset.userType);
  const rt = el.closest('[data-reg-type]');
  if (rt) return showAuth('register', { ...keepAuthFields(), userType: rt.dataset.regType });
  const tday = el.closest('[data-tt-day]');
  if (tday) { ui.ttDay = tday.dataset.ttDay === 'week' ? 'week' : Number(tday.dataset.ttDay); return render(); }
  const tte = el.closest('[data-tt-edit]');
  if (tte) return openClassForm(tte.dataset.ttEdit);
  const ttd = el.closest('[data-tt-del]');
  if (ttd) return deleteClass(ttd.dataset.ttDel);

  const act = el.closest('[data-action]');
  if (act && act.tagName === 'BUTTON') {
    switch (act.dataset.action) {
      case 'export-csv': return exportCSV();
      case 'copy-csv': return copyText(buildCSV(ctx.result, csvMeta())).then((ok) => toast(ok ? t('csv.copied') : t('csv.copyFailed')));
      case 'reset-progress': return resetProgress();
      case 'reset-all': return resetAll();
      case 'backup': return backup();
      case 'jump-week': {
        const el = document.getElementById('week-' + D.startOfWeek(ctx.today));
        if (el) scrollToWeek(el, 'smooth');
        return;
      }
      case 'weekend-default': state.settings.weekendDays = [6, 0]; persist(); render(); return toast(t('set.weekendToast'));
      case 'weekend-state': state.settings.weekendDays = [...ctx.stateInfo.weekend]; persist(); render(); return toast(t('set.weekendStateToast', { state: stateName(ctx.stateInfo) }));
      case 'import-holidays': return importHolidays($('#import-text').value);
      case 'export-holidays': {
        const rows = ctx.holidayList.map((h) => {
          const name = h.source === 'builtin' ? holidayName(h.name) : h.name;
          return `${h.date},${csvCell(name)}`;
        });
        downloadFile(`${getLang() === 'en' ? 'public-holidays' : 'cuti-umum'}-${ctx.stateInfo.code}.csv`, `\uFEFF${t('csv.date')},${t('csv.name')}\r\n` + rows.join('\r\n'), 'text/csv');
        return toast(t('hol.exported'));
      }
      case 'restore-all-hol': state.holidays.disabled = []; persist(); render(); return toast(t('hol.restoredAll'));
      case 'sync-info': {
        setTab('tetapan');
        setTimeout(() => $('#account-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
        return;
      }
      case 'sync-now':
        if (!sync) return;
        toast(t('acc.syncing'));
        return sync.flush().then(() => sync.pull()).then(() => toast(sync?.status === 'synced' ? t('acc.allSynced') : t('acc.notYet')));
      case 'logout': return logout();
      case 'go-login': return showAuth('login');
      case 'use-local': return startLocal();
      case 'retry-load': return user ? startCloud(user, true) : boot();
      case 'install': return installApp();
      case 'todo-add': return openTodoForm(null);
      case 'todo-clear-done': return clearDoneTodos();
      case 'todo-show-all': ui.todoFilter = 'all'; ui.todoSearch = ''; return render();
      case 'tt-add': return openClassForm(null);
      case 'tt-ics': return exportICS();
      case 'rem-test': return testReminder();
      case 'photo-view': return viewPhoto();
      case 'photo-remove': return removePhoto();
    }
  }

  const am = el.closest('[data-auth-mode]');
  if (am) {
    return showAuth(am.dataset.authMode, keepAuthFields());
  }

  const f = el.closest('[data-filter]');
  if (f) { ui.filter = f.dataset.filter; return render(); }
  const hy = el.closest('[data-hol-year]');
  if (hy) { ui.holYear = hy.dataset.holYear; return render(); }
  const cal = el.closest('[data-cal]');
  if (cal) {
    if (cal.dataset.cal === 'today') ui.calMonth = D.monthKey(ctx.today);
    else {
      const [y, m] = ui.calMonth.split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 1 + Number(cal.dataset.cal), 1));
      ui.calMonth = `${d.getUTCFullYear()}-${D.pad(d.getUTCMonth() + 1)}`;
    }
    return render();
  }
  const cg = el.closest('[data-cal-go]');
  if (cg) { ui.calMonth = cg.dataset.calGo; return render(); }

  const hd = el.closest('[data-hol-del]');
  if (hd) return deleteHoliday(hd.dataset.holDel);
  const he = el.closest('[data-hol-edit]');
  if (he) return editHoliday(he.dataset.holEdit);
  const hr = el.closest('[data-hol-restore]');
  if (hr) {
    state.holidays.disabled = state.holidays.disabled.filter((k) => k !== hr.dataset.holRestore);
    persist(); render(); return toast(t('hol.restored'));
  }

  const day = el.closest('[data-open-day]');
  if (day && !$('#modal').contains(day)) return openDay(day.dataset.openDay);
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.dataset.form === 'dates') { e.preventDefault(); saveDates(form); }
  if (form.dataset.form === 'add-holiday') { e.preventDefault(); addHoliday(form); }
  if (form.dataset.form === 'labels') e.preventDefault();
  if (['login', 'register', 'forgot'].includes(form.dataset.form)) { e.preventDefault(); handleAuthSubmit(form); }
});

let labelTimer;
let searchTimer;
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.matches('[data-todo-search]')) {
    ui.todoSearch = el.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(rerenderKeepingFocus, 120);
    return;
  }
  const df = el.closest('[data-form="dates"]');
  if (df) { el.classList.remove('invalid'); df.querySelector('[data-errors]').textContent = ''; updateDatePreview(df); }
  if (el.closest('[data-form="add-holiday"]')) { el.classList.remove('invalid'); $('[data-hol-error]').textContent = ''; }
  if (el.closest('[data-form="labels"]')) {
    state.settings[el.name] = el.value;
    // Update the banner immediately, save shortly after typing stops.
    $('#hero-title').textContent = V.missionTitle(state.settings.studentName);
    const pill = $('#hero-company');
    pill.textContent = state.settings.company;
    pill.hidden = !state.settings.company.trim();
    clearTimeout(labelTimer);
    labelTimer = setTimeout(persist, 300);
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('[data-action="state"]')) {
    state.settings.state = el.value;
    persist();
    render();
    toast(t('hol.stateChanged', { name: stateName(stateByCode(el.value)) }));
  } else if (el.matches('[data-form="weekend"] input')) {
    const days = [...document.querySelectorAll('[data-form="weekend"] input:checked')].map((i) => +i.value);
    if (days.length >= 7) { el.checked = false; return toast(t('val.noWorkday')); }
    state.settings.weekendDays = days;
    persist();
    render();
    toast(t('set.weekendUpdated'));
  } else if (el.matches('[data-action="count-today"]')) {
    state.settings.countToday = el.checked;
    persist();
    render();
  } else if (el.matches('[data-action="toggle-weekends"]')) {
    ui.showWeekends = el.checked;
    render();
  } else if (el.matches('[data-todo-sort]')) {
    ui.todoSort = el.value;
    render();
  } else if (el.matches('[data-action="import-file"]') && el.files[0]) {
    el.files[0].text().then((txt) => { $('#import-text').value = txt; importHolidays(txt); });
  } else if (el.matches('[data-action="restore"]') && el.files[0]) {
    restore(el.files[0]);
  } else if (el.matches('[data-action="rem-toggle"]')) {
    toggleReminders(el.checked);
  } else if (el.matches('[data-action="rem-before"]')) {
    rem.writePrefs({ ...rem.readPrefs(), before: Number(el.value) });
    render();
  } else if (el.matches('[data-action="photo-file"]') && el.files[0]) {
    uploadPhoto(el.files[0]);
  }
});

/* ---------- to-do list ---------- */
function findTodo(id) { return state.todos.find((x) => x.id === id) || null; }

/** Re-render the to-do page without losing the cursor in the search box. */
function rerenderKeepingFocus() {
  if (screen !== 'app' || ui.tab !== 'tugasan') return;
  const a = document.activeElement;
  const search = a && a.matches('[data-todo-search]');
  const pos = search ? [a.selectionStart, a.selectionEnd] : null;
  render();
  if (search) {
    const s = $('[data-todo-search]');
    if (s) { s.focus({ preventScroll: true }); try { s.setSelectionRange(pos[0], pos[1]); } catch { /* type=search */ } }
  }
}

function openTodoForm(id) {
  const existing = id ? findTodo(id) : null;
  if (id && !existing) return;
  openModal({
    title: existing ? t('todo.editTitle') : t('todo.newTitle'),
    tone: '',
    html: V.todoFormHTML(existing),
    onMount(dlg, close) {
      const form = dlg.querySelector('[data-todo-form]');
      const err = form.querySelector('[data-err]');
      form.querySelector('[data-clear-due]').addEventListener('click', () => { form.due.value = ''; form.due.classList.remove('invalid'); });
      form.addEventListener('input', (e) => { e.target.classList.remove('invalid'); err.textContent = ''; });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = form.title.value.trim();
        const due = form.due.value;
        if (!title) { err.textContent = t('todo.errTitle'); form.title.classList.add('invalid'); form.title.focus(); return; }
        // A half-typed date (badInput) or an impossible one is rejected; empty means "no due date".
        if (form.due.validity.badInput || (due && !D.isValidISO(due))) { err.textContent = t('todo.errDate'); form.due.classList.add('invalid'); form.due.focus(); return; }
        const fields = {
          title: title.slice(0, 200),
          description: form.description.value.trim().slice(0, 2000),
          due,
          priority: store.PRIORITIES.includes(form.priority.value) ? form.priority.value : 'medium',
          category: store.CATEGORIES.includes(form.category.value) ? form.category.value : 'other',
        };
        if (existing) {
          const cur = findTodo(existing.id);
          if (cur) Object.assign(cur, fields);
          else state.todos.push(store.sanitizeTodo({ ...existing, ...fields })); // deleted on another device meanwhile
        } else {
          state.todos.push(store.sanitizeTodo({ id: store.newId(), ...fields, done: false, createdAt: new Date().toISOString() }));
        }
        persist();
        close(true);
      });
    },
  }).then((saved) => {
    if (!saved) return;
    render();
    toast(existing ? t('todo.updated') : t('todo.added'));
  });
}

function toggleTodo(id) {
  const td = findTodo(id);
  if (!td) return;
  td.done = !td.done;
  td.completedAt = td.done ? new Date().toISOString() : '';
  persist();
  render();
  toast(td.done ? t('todo.completedToast') : t('todo.reopened'));
  // keep keyboard users on the same task after the list re-orders
  const btn = document.querySelector(`[data-todo-toggle="${CSS.escape(id)}"]`);
  if (btn) btn.focus({ preventScroll: true });
}

async function deleteTodo(id) {
  const td = findTodo(id);
  if (!td) return;
  const ok = await confirmDialog({ title: t('todo.delTitle'), message: t('todo.delMsg', { title: esc(td.title) }), confirmText: t('common.delete'), danger: true });
  if (!ok) return;
  state.todos = state.todos.filter((x) => x.id !== id);
  persist();
  render();
  toast(t('todo.deleted'));
}

async function clearDoneTodos() {
  const n = state.todos.filter((x) => x.done).length;
  if (!n) return;
  const ok = await confirmDialog({ title: t('todo.clearTitle'), message: t('todo.clearMsg', { n }), confirmText: t('todo.clearOk'), danger: true });
  if (!ok) return;
  state.todos = state.todos.filter((x) => !x.done);
  persist();
  render();
  toast(t('todo.cleared', { n }));
}

/* ---------- intern / student ---------- */
function chooseUserType(type) {
  const next = type === 'student' ? 'student' : 'intern';
  if (state.settings.userType === next) return;
  state.settings.userType = next;
  persist();
  if (next === 'intern' && ui.tab === 'jadual') ui.tab = 'dashboard';
  render();
  toast(next === 'student' ? t('type.toStudent') : t('type.toIntern'));
}

/* ---------- timetable ---------- */
function findClass(id) { return state.classes.find((c) => c.id === id) || null; }

function openClassForm(id) {
  const existing = id ? findClass(id) : null;
  if (id && !existing) return;
  openModal({
    title: existing ? t('tt.editTitle') : t('tt.newTitle'),
    tone: 'turq',
    html: V.classFormHTML(existing, ctx),
    onMount(dlg, close) {
      const form = dlg.querySelector('[data-class-form]');
      const err = form.querySelector('[data-err]');
      const overlapBox = form.querySelector('[data-overlap]');
      let colorPicked = !!existing;
      const days = () => (existing ? [Number(form.day.value)] : [...form.querySelectorAll('[name="days"]:checked')].map((i) => Number(i.value)));
      const pickColor = (c) => { const r = form.querySelector(`[name="color"][value="${c}"]`); if (r) r.checked = true; };
      if (!existing) pickColor(suggestColor(state.classes, ''));
      const checkOverlap = () => {
        const start = form.start.value, end = form.end.value;
        if (!isTime(start) || !isTime(end) || toMin(end) <= toMin(start)) { overlapBox.hidden = true; return; }
        const hits = days().flatMap((day) => findOverlaps(state.classes, { id: existing?.id, day, start, end }));
        overlapBox.hidden = !hits.length;
        overlapBox.innerHTML = hits.length ? t('tt.overlap', { title: [...new Set(hits.map((c) => `${esc(V.classTitle(c))} (${D.dayShort(c.day)} ${V.fmtRange(c)})`))].join(', ') }) : '';
      };
      form.addEventListener('input', (e) => {
        e.target.classList.remove('invalid');
        err.textContent = '';
        if (e.target.name === 'color') colorPicked = true;
        checkOverlap();
      });
      form.addEventListener('change', (e) => {
        if (e.target.name !== 'subject') return;
        // Same subject as an existing class: reuse its code, lecturer and colour.
        const same = state.classes.find((c) => c.subject.toLowerCase() === e.target.value.trim().toLowerCase() && c.id !== existing?.id);
        if (!same) return;
        if (!form.code.value) form.code.value = same.code;
        if (!form.lecturer.value) form.lecturer.value = same.lecturer;
        if (!colorPicked) pickColor(same.color);
      });
      checkOverlap();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const subject = form.subject.value.trim();
        const start = form.start.value, end = form.end.value;
        const chosen = days();
        if (!subject) { err.textContent = t('tt.errSubject'); form.subject.classList.add('invalid'); form.subject.focus(); return; }
        if (!chosen.length) { err.textContent = t('tt.fDay') + ' *'; return; }
        if (!isTime(start) || !isTime(end)) { err.textContent = t('tt.errTime'); (isTime(start) ? form.end : form.start).classList.add('invalid'); return; }
        if (toMin(end) <= toMin(start)) { err.textContent = t('tt.errOrder'); form.end.classList.add('invalid'); form.end.focus(); return; }
        const color = form.querySelector('[name="color"]:checked')?.value;
        const fields = {
          subject, start, end,
          code: form.code.value.trim(),
          kind: form.kind.value,
          room: form.room.value.trim(),
          lecturer: form.lecturer.value.trim(),
          color: CLASS_COLORS.includes(color) ? color : suggestColor(state.classes, subject),
        };
        if (existing) {
          const next = sanitizeClass({ ...existing, ...fields, day: chosen[0] });
          const i = state.classes.findIndex((c) => c.id === existing.id);
          if (i >= 0) state.classes[i] = next; else state.classes.push(next); // deleted on another device meanwhile
        } else {
          const createdAt = new Date().toISOString();
          for (const day of chosen) state.classes.push(sanitizeClass({ id: store.newId(), ...fields, day, createdAt }));
        }
        persist();
        close(existing ? 'updated' : chosen.length);
      });
    },
  }).then((res) => {
    if (!res) return;
    if (!existing && ui.ttDay !== 'week') {
      const wd = D.weekday(ctx.today);
      const added = state.classes[state.classes.length - 1];
      if (added && added.day !== wd && !state.classes.some((c) => c.day === wd)) ui.ttDay = added.day; // show where it went
    }
    render();
    toast(res === 'updated' ? t('tt.updated') : t('tt.added', { n: res }));
  });
}

async function deleteClass(id) {
  const c = findClass(id);
  if (!c) return;
  const ok = await confirmDialog({ title: t('tt.delTitle'), message: t('tt.delMsg', { title: esc(V.classTitle(c)), label: `${D.dayName(c.day)} ${V.fmtRange(c)}` }), confirmText: t('common.delete'), danger: true });
  if (!ok) return;
  state.classes = state.classes.filter((x) => x.id !== id);
  persist();
  render();
  toast(t('tt.deleted'));
}

function exportICS() {
  const r = ctx.result;
  if (!r.valid) return toast(t('rem.icsNeedDates'));
  const { before } = rem.readPrefs();
  const { ics, events } = buildICS(state.classes, {
    startDate: state.settings.startDate,
    endDate: state.settings.endDate,
    isOff: (d) => ctx.hmap.has(d),
    before,
    calName: `${t('rem.calName')} – ${state.settings.studentName || ''}`.replace(/ – $/, ''),
    kindLabel: (k) => t('tt.k.' + k),
  });
  downloadFile(`${getLang() === 'en' ? 'class-timetable' : 'jadual-kelas'}.ics`, ics, 'text/calendar');
  toast(t('rem.icsDone', { n: events }));
}

/* ---------- class reminders (this device) ---------- */
function scheduleReminders() {
  const prefs = rem.readPrefs();
  if (screen !== 'app' || !isStudent() || !prefs.on || !state.classes.length || !ctx) { rem.clearAll(); return; }
  rem.schedule({ classes: state.classes, before: prefs.before, opts: V.classDayOpts(ctx), onFire: fireReminder, now: getNow() });
}

function reminderText(c, minsLeft) {
  const where = [c.room && `📍 ${c.room}`, c.lecturer && `👤 ${c.lecturer}`].filter(Boolean).join(' · ');
  return {
    title: t('rem.notifTitle', { title: V.classTitle(c), n: minsLeft }),
    body: t('rem.notifBody', { time: V.fmtRange(c), label: where ? ` · ${where}` : '' }),
  };
}

function fireReminder(r) {
  const mins = Math.max(0, Math.round((r.startAt - getNow().getTime()) / 60000));
  const { title, body } = reminderText(r.cls, mins);
  rem.notify(title, { body, tag: r.key });
  if (!document.hidden) toast(`${title} · ${body}`, 8000);
}

async function toggleReminders(on) {
  rem.writePrefs({ ...rem.readPrefs(), on });
  if (on) {
    const perm = await rem.requestPermission();
    toast(perm === 'denied' ? t('rem.blockedToast') : t('rem.on'));
  } else toast(t('rem.off'));
  render();
}

async function testReminder() {
  const perm = await rem.requestPermission();
  if (perm === 'granted') rem.notify(t('rem.testTitle'), { body: t('rem.testBody'), tag: 'test' });
  toast(perm === 'granted' ? t('rem.testTitle') : perm === 'unsupported' ? t('rem.unsupported') : t('rem.blockedToast'), 5000);
  render();
}

/* ---------- timetable photo (this device only) ---------- */
const currentPhotoKey = () => photo.photoKey(mode === 'cloud' ? user?.id : '');

function setPhotoUrl(key, url) {
  if (photoInfo.url) URL.revokeObjectURL(photoInfo.url);
  photoInfo = { key, url, loading: false };
}

async function refreshPhoto() {
  const key = currentPhotoKey();
  photoInfo.loading = true;
  let blob = null;
  try { blob = await photo.loadPhoto(key); } catch { /* no IndexedDB: no photo */ }
  setPhotoUrl(key, blob ? URL.createObjectURL(blob) : '');
  if (screen === 'app' && ui.tab === 'jadual' && blob) renderSoon();
}

async function uploadPhoto(file) {
  // iPhone files can arrive with no type (e.g. HEIC from the Files app): check the name too.
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file.name || '')) return toast(t('ph.notImage'));
  try {
    const blob = await photo.shrinkImage(file);
    const key = currentPhotoKey();
    await photo.savePhoto(key, blob);
    const saved = await photo.loadPhoto(key); // show what was really stored
    setPhotoUrl(key, URL.createObjectURL(saved || blob));
    render();
    toast(t('ph.saved'));
  } catch (e) {
    console.warn('Timetable photo not saved:', e);
    toast(t('ph.failed'), 6000);
  }
}

async function removePhoto() {
  const ok = await confirmDialog({ title: t('ph.removeTitle'), message: t('ph.removeMsg'), confirmText: t('ph.remove'), danger: true });
  if (!ok) return;
  try { await photo.deletePhoto(currentPhotoKey()); } catch { /* ignore */ }
  setPhotoUrl(currentPhotoKey(), '');
  render();
  toast(t('ph.removed'));
}

function viewPhoto() {
  if (!photoInfo.url) return;
  openModal({
    title: t('ph.title'),
    tone: 'turq',
    html: `<div class="modal-body tt-photo-full"><img src="${photoInfo.url}" alt="${t('ph.title')}">
      <div class="modal-foot" style="padding:12px 0 0"><a class="btn btn-sm" href="${photoInfo.url}" target="_blank" rel="noopener">${t('ph.openFull')}</a></div></div>`,
  });
}

/* ---------- language ---------- */
/** Apply a language to the interface only (no saving). */
function applyLanguage(l) {
  const lang = normLang(l) || readLangPref() || 'ms';
  if (lang === getLang() && document.documentElement.lang === lang) return false;
  setLang(lang);
  return true;
}

/** User picked a language: remember it on this device and (when signed in) in the account. */
function setLanguage(l) {
  const lang = normLang(l);
  if (!lang) return;
  writeLangPref(lang);
  const changed = applyLanguage(lang);
  if (screen === 'app' && state.settings.language !== lang) {
    state.settings.language = lang;
    persist();
  }
  if (!changed) return;
  if (screen === 'auth') {
    // keep what was typed on the login / register form
    authOpts = { ...authOpts, ...keepAuthFields(), error: '', message: '' };
  }
  render();
  toast(t('lang.changed'));
}

window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (h && h !== ui.tab) setTab(h, false);
});

// Keep "today" fresh: recalc when the date rolls over or the tab becomes visible.
let lastClassSig = '';
function checkDayChange() {
  const now = getToday();
  if (now !== lastToday) {
    lastToday = now;
    ui.calMonth = '';
    render();
    return;
  }
  if (screen !== 'app' || !isStudent()) return;
  // Class status (now / next / done) moves on with the clock.
  const sig = todaysClasses(state.classes, getNow(), V.classDayOpts(ctx)).map((x) => x.status + Math.floor(Math.max(0, x.minsToStart) / 5)).join();
  if (sig !== lastClassSig) {
    lastClassSig = sig;
    if (['dashboard', 'jadual'].includes(ui.tab)) renderSoon();
  }
  scheduleReminders();
}
setInterval(checkDayChange, 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayChange(); });
// Another tab changed the data -> reload it.
window.addEventListener('storage', (e) => {
  if (screen === 'app' && e.key === cacheKey()) { state = store.load(localStorage, cacheKey()); applyLanguage(state.settings.language); renderSoon(); }
  if (e.key === 'internTracker.lang' && screen !== 'app' && applyLanguage(e.newValue)) render();
});

/* ---------- deferred render (remote updates while typing) ---------- */
let deferredRender = false;
function renderSoon() {
  const a = document.activeElement;
  if ($('#modal').open || (a && a.matches('input, textarea, select') && $('#main').contains(a))) {
    deferredRender = true;
    return;
  }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (deferredRender) { deferredRender = false; renderSoon(); }
}, 60));

/* ---------- cloud account ---------- */
function setSyncInfo(info) {
  const dbChanged = !!syncInfo?.dbUpdate !== !!info?.dbUpdate;
  syncInfo = info;
  // the "database update needed" notices appear / disappear with a re-render
  if (dbChanged && screen === 'app' && ['tetapan', 'tugasan', 'jadual'].includes(ui.tab)) renderSoon();
  const pill = $('#sync-pill');
  if (pill) pill.outerHTML = V.syncPill(info);
  const txt = $('[data-sync-text]');
  if (txt) txt.textContent = $('#sync-pill')?.textContent.trim() || '';
}

// Pre-fill the register form from data already saved in this browser, so the
// details typed there match what may be migrated after sign-up.
function registerDefaults() {
  const legacy = store.load(localStorage, store.STORAGE_KEY);
  if (!store.hasUserData(legacy)) return {};
  const s = legacy.settings;
  return {
    studentName: s.studentName && s.studentName !== store.DEFAULT_STUDENT ? s.studentName : '',
    company: s.company && s.company !== store.DEFAULT_COMPANY ? s.company : '',
    stateCode: s.state,
    userType: s.userType,
  };
}

/** What was typed on the login / register form (kept when the form is redrawn). */
function keepAuthFields() {
  return {
    email: $('#auth-email')?.value ?? authOpts.email,
    studentName: $('#auth-student')?.value ?? authOpts.studentName,
    company: $('#auth-company')?.value ?? authOpts.company,
    stateCode: $('#auth-state')?.value ?? authOpts.stateCode,
    userType: $('[data-form="register"] [name="userType"]')?.value ?? authOpts.userType,
  };
}

function showAuth(m = 'login', opts = {}) {
  screen = 'auth';
  authMode = m;
  authOpts = { allowLocal: true, ...registerDefaults(), ...opts };
  render();
  setTimeout(() => {
    // Don't steal focus if the user already started typing in another field.
    const a = document.activeElement;
    if (a && a !== document.body && $('#main').contains(a) && a.matches('input, select, textarea')) return;
    ($('#auth-student') || $('#auth-email'))?.focus();
  }, 30);
}

function startLocal() {
  if (sync) { sync.stop(); sync = null; }
  mode = 'local';
  user = null;
  localStorage.setItem(LOCAL_MODE_KEY, '1');
  state = store.load(localStorage, store.STORAGE_KEY);
  if (!V.TABS.some((tb) => tb.id === location.hash.slice(1))) ui.tab = state.ui?.tab || 'dashboard';
  adoptLanguage();
  screen = 'app';
  ui.calMonth = '';
  render();
}

/** Language for the loaded data: the saved choice wins; otherwise keep this device's choice and save it. */
function adoptLanguage() {
  const saved = normLang(state.settings.language);
  if (saved) { writeLangPref(saved); applyLanguage(saved); return false; }
  state.settings.language = getLang();
  return true;
}

function setBusy(form, busy, label) {
  const btn = form.querySelector('[data-submit]');
  btn.classList.toggle('loading', busy);
  btn.disabled = busy;
  btn.setAttribute('aria-busy', String(busy));
  const span = btn.querySelector('span');
  if (busy) { btn.dataset.label = span.textContent; span.textContent = label; } else if (btn.dataset.label) span.textContent = btn.dataset.label;
  form.querySelectorAll('input').forEach((i) => { i.disabled = busy; });
}

function authMessage(error, message) {
  const e = $('[data-auth-error]');
  const m = $('[data-auth-msg]');
  if (e) { e.textContent = error || ''; e.hidden = !error; }
  if (m) { m.innerHTML = message || ''; m.hidden = !message; }
}

async function handleAuthSubmit(form) {
  const email = (form.email?.value || '').trim().toLowerCase();
  const password = form.password?.value || '';
  authMessage('', '');
  form.querySelectorAll('.input').forEach((i) => i.classList.remove('invalid'));
  const fail = (msg, field) => { authMessage(msg); if (field) { form[field].classList.add('invalid'); form[field].focus(); } };
  if (!cloud.EMAIL_RE.test(email)) return fail(t('auth.errEmail'), 'email');
  const kind = form.dataset.form;
  if (kind !== 'forgot' && !password) return fail(t('auth.errPassword'), 'password');
  if (kind === 'register') {
    if (!form.studentName.value.trim()) return fail(t('auth.errStudent'), 'studentName');
    if (!form.company.value.trim()) return fail(t('auth.errCompany'), 'company');
    if (password.length < cloud.MIN_PASSWORD) return fail(t('auth.errShort', { n: cloud.MIN_PASSWORD }), 'password');
    if (password !== form.password2.value) return fail(t('auth.errMismatch'), 'password2');
  }
  if (navigator.onLine === false) return fail(t('auth.errOffline'));
  setBusy(form, true, kind === 'login' ? t('auth.busyLogin') : kind === 'register' ? t('auth.busyRegister') : t('auth.busySend'));
  try {
    if (kind === 'login') {
      const { user: u } = await cloud.signIn(email, password);
      await startCloud(u);
      toast(t('auth.welcomeBack'));
    } else if (kind === 'register') {
      const { session, user: u } = await cloud.signUp(email, password, { student_name: form.studentName.value.trim().slice(0, 60), company_name: form.company.value.trim().slice(0, 100), state_code: form.stateCode.value, user_type: form.userType.value === 'student' ? 'student' : 'intern' });
      if (session) {
        await startCloud(u);
        toast(t('auth.created'));
      } else {
        showAuth('login', { email, message: t('auth.checkEmail', { email: esc(email) }) });
      }
    } else {
      await cloud.sendPasswordReset(email);
      setBusy(form, false);
      authMessage('', t('auth.resetSent'));
    }
  } catch (e) {
    if (form.isConnected) { setBusy(form, false); authMessage(cloud.friendlyAuthError(e)); }
    else toast(cloud.friendlyAuthError(e));
  }
}

let starting = null;
/** Sign-in completed (or existing session): load cloud data, migrate, start syncing. */
function startCloud(u, force = false) {
  if (!force && user && user.id === u.id && mode === 'cloud' && screen === 'app') return Promise.resolve();
  if (starting) return starting;
  starting = (async () => {
    if (sync) { await sync.stop(); sync = null; }
    mode = 'cloud';
    user = { id: u.id, email: u.email };
    localStorage.removeItem(LOCAL_MODE_KEY);
    screen = 'loading';
    render();
    sync = new SyncEngine({ client: cloud.getClient(), userId: u.id, storage: localStorage, onStatus: setSyncInfo, onRemoteState: applyRemoteState });
    const key = store.userCacheKey(u.id);
    const hadCache = localStorage.getItem(key) !== null;
    let rows;
    try {
      rows = await sync.fetchRows();
    } catch (e) {
      if (hadCache) {
        // Offline (or server unreachable): keep working on this device's copy.
        state = store.load(localStorage, key);
        sync.setBaseline(stateToRows(state));
        if (adoptLanguage()) sync.track(state);
        screen = 'app';
        render();
        sync.startRealtime();
        sync.handleError(e, 'pull');
        toast(t('auth.offlineCache'));
        return;
      }
      $('#main').innerHTML = `<div class="view"><section class="card empty"><p>${t('auth.loadFailed')}<br>${esc(cloud.friendlyAuthError(e))}</p>
        <button type="button" class="btn btn-sm btn-yellow" data-action="retry-load">${t('auth.retry')}</button></section></div>`;
      return;
    }
    // Old browser data the user chose to move wins over the register-form values.
    if (await reconcile(rows) !== 'migrated') applySignupNames(rows, u);
    adoptLanguage(); // the account's saved language wins; a first login keeps this device's choice
    state.ui = { tab: ui.tab };
    store.save(state, localStorage, key);
    screen = 'app';
    ui.calMonth = '';
    prevNums = {};
    render();
    sync.track(state); // uploads anything decided during migration
    sync.flush();
    sync.startRealtime();
  })().finally(() => { starting = null; });
  return starting;
}

function readMigration() {
  try { return { migratedTo: null, declined: [], ...JSON.parse(localStorage.getItem(MIGRATION_KEY) || '{}') }; } catch { return { migratedTo: null, declined: [] }; }
}
function writeMigration(m) { localStorage.setItem(MIGRATION_KEY, JSON.stringify(m)); }

function summary(st) {
  const s = st.settings;
  const dates = s.startDate && s.endDate ? `${D.formatShort(s.startDate)} – ${D.formatShort(s.endDate)}` : t('mig.noDates');
  const notes = Object.values(st.days).filter((d) => d.note).length;
  return `<b>${escapeHtml(s.studentName || '-')}</b> · ${escapeHtml(s.company || '-')}<br>${dates} · ${t('mig.summary', { days: Object.keys(st.days).length, notes, hols: st.holidays.custom.length, todos: st.todos.length })}`;
}

/**
 * Decide what this account starts with. Never overwrites cloud data without an
 * explicit, typed confirmation; the browser's original data is never deleted.
 */
// Names typed on the register form are kept in the account's metadata (the user
// may not be logged in until the e-mail is confirmed). Apply them once, only while
// the account has no saved profile yet, so later edits in Tetapan always win.
function applySignupNames(rows, u) {
  const meta = u?.user_metadata || {};
  if (!rows?.profiles) {
    if (meta.student_name) state.settings.studentName = String(meta.student_name).slice(0, 60);
    if (meta.company_name) state.settings.company = String(meta.company_name).slice(0, 100);
  }
  // The chosen state decides the public holidays (and its usual weekend days).
  const st = meta.state_code && STATES.find((x) => x.code === meta.state_code);
  if (st && !rows?.user_settings) {
    state.settings.state = st.code;
    state.settings.weekendDays = [...st.weekend];
  }
  if (['intern', 'student'].includes(meta.user_type) && !state.settings.userType) state.settings.userType = meta.user_type;
}

async function reconcile(rows) {
  const cloudEmpty = isCloudEmpty(rows);
  const legacy = store.load(localStorage, store.STORAGE_KEY);
  const mig = readMigration();
  const offer = store.hasUserData(legacy) && !mig.migratedTo && !mig.declined.includes(user.id);

  if (offer && cloudEmpty && !sync.pendingCount()) {
    const choice = await openModal({
      title: t('mig.title'),
      tone: 'turq',
      html: `<div class="modal-body">
        <p style="margin-top:0;font-weight:700">${t('mig.intro')}</p>
        <div class="notice ok">${summary(legacy)}</div>
        <p class="small" style="font-weight:700">${t('mig.question')}</p>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-sm" data-pick="fresh">${t('mig.fresh')}</button>
        <button type="button" class="btn btn-sm btn-yellow" data-pick="migrate">${t('mig.migrate')}</button>
      </div>`,
      onMount(dlg, close) { dlg.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => close(b.dataset.pick))); },
    });
    if (choice === 'migrate') {
      state = legacy;
      sync.setBaseline(null);
      writeMigration({ ...mig, migratedTo: user.id });
      toast(t('mig.moved'));
      return 'migrated';
    }
    if (choice === 'fresh') writeMigration({ ...mig, declined: [...mig.declined, user.id] });
    state = store.defaultState();
    sync.setBaseline(null);
    return;
  }

  const cloudState = rowsToState(sync.merged(rows));
  sync.setBaseline(cloudEmpty && !sync.pendingCount() ? null : sync.merged(rows));
  state = cloudEmpty && !sync.pendingCount() ? store.defaultState() : cloudState;
  if (!offer) return;

  if (sameData(legacy, cloudState)) { writeMigration({ ...mig, migratedTo: user.id }); return; }
  const choice = await openModal({
    title: t('mig.conflictTitle'),
    tone: 'pink',
    html: `<div class="modal-body">
      <p style="margin-top:0;font-weight:700">${t('mig.conflictIntro')}</p>
      <div class="label">${t('mig.cloudData')}</div><div class="notice ok">${summary(cloudState)}</div>
      <div class="label">${t('mig.browserData')}</div><div class="notice">${summary(legacy)}</div>
      <p class="muted small" style="font-weight:700">${t('mig.neverDeleted')} <button type="button" class="linkish" style="display:inline;margin:0;padding:0" data-pick="backup">${t('mig.backup')}</button></p>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn btn-sm btn-red" data-pick="replace">${t('mig.replace')}</button>
      <button type="button" class="btn btn-sm btn-yellow" data-pick="cloud">${t('mig.useCloud')}</button>
    </div>`,
    onMount(dlg, close) {
      dlg.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.pick === 'backup') downloadFile(`sandaran-pelayar-${getToday()}.json`, JSON.stringify(legacy, null, 2), 'application/json');
        else close(b.dataset.pick);
      }));
    },
  });
  if (choice === 'cloud') { writeMigration({ ...mig, declined: [...mig.declined, user.id] }); return; }
  if (choice === 'replace') {
    const ok = await confirmDialog({
      title: t('mig.replaceTitle'),
      message: t('mig.replaceMsg'),
      confirmText: t('mig.replace'),
      danger: true,
      requireText: getLang() === 'en' ? 'REPLACE' : 'GANTI',
    });
    if (ok) {
      state = legacy; // baseline = cloud rows, so the next track() uploads the differences
      writeMigration({ ...mig, migratedTo: user.id });
      toast(t('mig.replaced'));
    }
  }
  // closed without choosing: keep cloud data, ask again next time
}

function applyRemoteState(next) {
  if (screen !== 'app' || mode !== 'cloud') return;
  if (sameData(next, state)) return;
  next.ui = state.ui;
  const langOnly = sameData({ ...next, settings: { ...next.settings, language: state.settings.language } }, state);
  state = next;
  store.save(state, localStorage, cacheKey());
  if (normLang(state.settings.language)) { writeLangPref(state.settings.language); applyLanguage(state.settings.language); }
  if (!langOnly) toast(t('remote.updated'));
  renderSoon();
}

let loggingOut = false;
async function logout() {
  if (sync && sync.pendingCount()) await sync.flush();
  if (sync && sync.pendingCount()) {
    const ok = await confirmDialog({
      title: t('out.pendingTitle'),
      message: t('out.pendingMsg', { n: sync.pendingCount() }),
      confirmText: t('out.anyway'),
      danger: true,
    });
    if (!ok) return;
  }
  loggingOut = true;
  try { await cloud.signOut(); } catch (e) { console.warn(e); }
  await endCloudSession(true, t('auth.loggedOut'));
  loggingOut = false;
}

/** clear = remove this user's cached copy from this device (explicit logout). */
async function endCloudSession(clear, message) {
  if (sync) {
    await sync.stop();
    if (clear) sync.clearLocal();
    sync = null;
  }
  if (clear && user) {
    localStorage.removeItem(store.userCacheKey(user.id));
    // The timetable photo is device-only: don't leave it behind on a shared computer.
    await photo.deletePhoto(photo.photoKey(user.id)).catch(() => {});
  }
  user = null;
  mode = 'local';
  syncInfo = null;
  state = store.defaultState();
  prevNums = {};
  ui.tab = 'dashboard'; // next person starts on the dashboard
  rem.clearAll();
  setPhotoUrl('', '');
  history.replaceState(null, '', location.pathname + location.search);
  showAuth('login', { message });
}

function openNewPasswordDialog() {
  openModal({
    title: t('auth.newPwTitle'),
    tone: 'turq',
    html: `<form class="modal-body" data-new-pw novalidate>
      <div class="field"><label for="np1">${t('auth.newPw')}</label><input class="input" type="password" id="np1" autocomplete="new-password" minlength="8"></div>
      <div class="field"><label for="np2">${t('auth.newPw2')}</label><input class="input" type="password" id="np2" autocomplete="new-password"></div>
      <div class="err-text" data-err></div>
      <div class="modal-foot" style="padding:8px 0 0"><button type="submit" class="btn btn-sm btn-yellow" data-submit><span>${t('common.save')}</span></button></div>
    </form>`,
    onMount(dlg, close) {
      const f = dlg.querySelector('form');
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const a = f.querySelector('#np1').value;
        const err = f.querySelector('[data-err]');
        if (a.length < cloud.MIN_PASSWORD) { err.textContent = t('auth.minChars', { n: cloud.MIN_PASSWORD }); return; }
        if (a !== f.querySelector('#np2').value) { err.textContent = t('auth.errMismatch'); return; }
        const btn = f.querySelector('[data-submit]');
        btn.classList.add('loading');
        try { await cloud.updatePassword(a); close(true); toast(t('auth.pwUpdated')); }
        catch (x) { err.textContent = cloud.friendlyAuthError(x); btn.classList.remove('loading'); }
      });
    },
  });
}

/* ---------- PWA ---------- */
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  if (screen === 'app' && ui.tab === 'tetapan') renderSoon();
});
async function installApp() {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => null);
  installEvt = null;
  render();
}
/* global __DEV__ */
function registerServiceWorker() {
  if (typeof __DEV__ !== 'undefined' && __DEV__) return; // no caching while developing
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && secure && !/[?&]nosw\b/.test(location.search)) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.info('Service worker not registered:', e.message));
  }
}

/* ---------- boot ---------- */
async function boot() {
  setLang(readLangPref() || 'ms'); // this device's choice until an account says otherwise
  const hashTab = location.hash.slice(1);
  if (V.TABS.some((tb) => tb.id === hashTab)) ui.tab = hashTab;
  // An expired / invalid e-mail link comes back as #error=...&error_description=...
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('error_description')) {
    authOpts.error = t('auth.linkInvalid');
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (!cloud.cloudEnabled) return startLocal(); // no Supabase configured: original behaviour
  render(); // loading
  const client = cloud.getClient();
  client.auth.onAuthStateChange((event, session) => {
    // Defer: Supabase must not be called from inside this callback.
    if (event === 'PASSWORD_RECOVERY') setTimeout(openNewPasswordDialog, 0);
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session && (!user || user.id !== session.user.id) && screen !== 'loading') {
      setTimeout(() => startCloud(session.user), 0);
    }
    if (event === 'SIGNED_OUT' && mode === 'cloud' && !loggingOut) {
      setTimeout(() => endCloudSession(false, t('auth.sessionEnded')), 0);
    }
  });
  let session = null;
  try {
    ({ data: { session } } = await client.auth.getSession());
  } catch (e) { console.warn(e); }
  if (session) return startCloud(session.user);
  if (localStorage.getItem(LOCAL_MODE_KEY) === '1') return startLocal();
  const legacy = store.load(localStorage, store.STORAGE_KEY);
  showAuth('login', {
    ...authOpts,
    message: authOpts.error ? '' : store.hasUserData(legacy) ? t('auth.browserData') : '',
  });
}

registerServiceWorker();
boot();
