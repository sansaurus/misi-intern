// View builders: turn app state + calculation results into HTML strings.
// No state is changed here; app.js wires the events.
// All interface text comes from i18n.js (t); user-entered text is escaped, never translated.
import { ICONS, AVATAR, esc } from './ui.js';
import { MILESTONES, dayStateLabel, STATUS } from './calc.js';
import { STATES, builtinYears } from './holidays.js';
import { t, getLang, holidayName, stateName } from './i18n.js';
import { CLASS_KINDS, CLASS_COLORS, REMINDER_CHOICES, classesOn, shownDays, gridRange, toMin, todaysClasses, isClassDate } from './timetable.js';
import { groupTodos, todoStats, todoSection, sortTodos, FILTERS, SORTS } from './todos.js';
import { PRIORITIES, CATEGORIES } from './store.js';
import * as D from './dates.js';

export const TABS = [
  { id: 'dashboard', icon: 'home' },
  { id: 'jadual', icon: 'clock', student: true },
  { id: 'checklist', icon: 'list' },
  { id: 'kalendar', icon: 'calendar' },
  { id: 'cuti', icon: 'flag' },
  { id: 'tugasan', icon: 'clipboard' },
  { id: 'tetapan', icon: 'gear' },
];

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const hnames = (names) => names.map((n) => esc(holidayName(n)));

/** "Sabtu & Ahad" / "Saturday & Sunday" */
export function weekendDaysText(days) {
  return WEEK_ORDER.filter((d) => days.includes(d)).map((d) => D.dayName(d)).join(t('week.and'));
}

export function weekendLabel(days) {
  const txt = weekendDaysText(days);
  return txt ? t('week.off', { days: txt }) : t('week.none');
}

/** BM: "MISI INTERN AHMAD!", EN: "AHMAD'S INTERNSHIP MISSION!" (CSS upper-cases it). */
export function missionTitle(name) {
  return t('hero.mission', { name: String(name || '').trim() });
}

const fmtNum = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** BM | EN segmented switch (header and login page). */
export function langToggle() {
  const l = getLang();
  const b = (code, label) => `<button type="button" data-lang="${code}" aria-pressed="${l === code}" lang="${code}">${label}</button>`;
  return `<div class="lang-toggle" role="group" aria-label="${t('lang.switch')}">${b('ms', 'BM')}${b('en', 'EN')}</div>`;
}

/* ---------------- Header ---------------- */
export function heroView(ctx) {
  if (ctx.screen === 'auth' || ctx.screen === 'loading') return heroGateView(ctx);
  const { state, result, stateInfo, today } = ctx;
  const s = state.settings;
  const hasDates = result.valid;
  const where = `${esc(stateName(stateInfo))} (${esc(weekendLabel(s.weekendDays))})`;
  const meta = hasDates ? `${D.formatShort(s.startDate)} – ${D.formatShort(s.endDate)} • ${where}` : `${t('hero.setDates')} • ${where}`;
  return `<div class="hero-inner">
    ${langToggle()}
    <div class="hero-top">
      <div class="avatar">${AVATAR}</div>
      <div class="hero-text">
        <h1 id="hero-title">${esc(missionTitle(s.studentName))}</h1>
        <div class="company-pill" id="hero-company" ${s.company.trim() ? '' : 'hidden'}>${esc(s.company)}</div>
        <div class="hero-meta" id="hero-meta">${meta}</div>
        <div class="pill-row">
        ${hasDates ? `<div class="status-pill status-${result.status}" id="status-pill"><span class="status-dot"></span>${result.statusLabel}${result.status === STATUS.NOT_STARTED ? ` · ${t('hero.daysToGo', { n: result.daysUntilStart })}` : ''}</div>` : ''}
        ${syncPill(ctx.sync)}
        </div>
      </div>
    </div>
  </div>`;
}

/* Hero while logged out / loading: same banner, no actions. */
function heroGateView(ctx) {
  return `<div class="hero-inner">
    ${langToggle()}
    <div class="hero-top">
      <div class="avatar">${AVATAR}</div>
      <div class="hero-text">
        <h1 id="hero-title">${esc(missionTitle(''))}</h1>
        <div class="company-pill">${t('app.tracker')}</div>
        <div class="hero-meta">${ctx.screen === 'loading' ? t('hero.loading') : t('hero.loginPrompt')}</div>
      </div>
    </div>
  </div>`;
}

const SYNC_ICON = { synced: '☁️', syncing: '⏳', offline: '📴', error: '⚠️', local: '💾' };
export const syncLabel = (status) => t(`sync.${SYNC_ICON[status] ? status : 'syncing'}`);

/** Small cloud status pill (also updated in place by app.js). */
export function syncPill(sync) {
  if (!sync) return '';
  const status = SYNC_ICON[sync.status] ? sync.status : 'syncing';
  const extra = sync.pending && status !== 'synced' ? ` · ${t('sync.pending', { n: sync.pending })}` : '';
  const title = status === 'error' && sync.error ? sync.error : sync.lastSyncedAt ? t('sync.last', { time: sync.lastSyncedAt.toLocaleTimeString(getLang() === 'en' ? 'en-GB' : 'ms-MY') }) : '';
  return `<button type="button" class="status-pill sync-pill sync-${status}" id="sync-pill" data-action="sync-info" title="${esc(title)}"><span aria-hidden="true">${SYNC_ICON[status]}</span> ${syncLabel(status)}${extra}</button>`;
}

/* ---------------- Auth screens ---------------- */
export function authView(mode, opts = {}) {
  const { message = '', error = '', email = '', allowLocal = true } = opts;
  const tab = (id, label) => `<button type="button" class="chip" data-auth-mode="${id}" aria-pressed="${mode === id}">${label}</button>`;
  const emailField = (id) => `<div class="field"><label for="${id}">${t('auth.email')}</label><input class="input" type="email" id="${id}" name="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>`;
  let form = '';
  if (mode === 'login') {
    form = `<form data-form="login" novalidate>
      ${emailField('auth-email')}
      <div class="field"><label for="auth-password">${t('auth.password')}</label><input class="input" type="password" id="auth-password" name="password" autocomplete="current-password" required></div>
      <button type="submit" class="btn btn-yellow btn-block" data-submit>${ICONS.checkDark}<span>${t('auth.login')}</span></button>
      <button type="button" class="linkish" data-auth-mode="forgot">${t('auth.forgotLink')}</button>
    </form>`;
  } else if (mode === 'register') {
    form = `<form data-form="register" novalidate>
      <div class="field"><span class="label">${t('type.title')}</span>${typePicker(opts.userType, 'data-reg-type')}<input type="hidden" name="userType" value="${opts.userType === 'student' ? 'student' : 'intern'}"></div>
      <div class="field"><label for="auth-student">${t('auth.student')}</label><input class="input" type="text" id="auth-student" name="studentName" autocomplete="name" maxlength="60" required placeholder="${t('auth.studentPh')}" value="${esc(opts.studentName || '')}"></div>
      <div class="field"><label for="auth-company">${t('auth.company')}</label><input class="input" type="text" id="auth-company" name="company" autocomplete="organization" maxlength="100" required placeholder="${t('auth.companyPh')}" value="${esc(opts.company || '')}"></div>
      <div class="field"><label for="auth-state">${t('auth.state')}</label><select class="input" id="auth-state" name="stateCode" required>${STATES.map((st) => `<option value="${st.code}" ${st.code === (opts.stateCode || 'JHR') ? 'selected' : ''}>${esc(stateName(st))}</option>`).join('')}</select>
        <span class="muted small" style="font-weight:700">${t('auth.stateHint')}</span></div>
      ${emailField('auth-email')}
      <div class="field"><label for="auth-password">${t('auth.password')}</label><input class="input" type="password" id="auth-password" name="password" autocomplete="new-password" minlength="8" required>
        <span class="muted small" style="font-weight:700">${t('auth.minChars', { n: 8 })}</span></div>
      <div class="field"><label for="auth-password2">${t('auth.password2')}</label><input class="input" type="password" id="auth-password2" name="password2" autocomplete="new-password" required></div>
      <button type="submit" class="btn btn-pink btn-block" data-submit>${ICONS.plus}<span>${t('auth.createAccount')}</span></button>
    </form>`;
  } else {
    form = `<form data-form="forgot" novalidate>
      <p class="muted small" style="margin-top:0;font-weight:700">${t('auth.forgotText')}</p>
      ${emailField('auth-email')}
      <button type="submit" class="btn btn-turq btn-block" data-submit>${ICONS.download}<span>${t('auth.sendLink')}</span></button>
      <button type="button" class="linkish" data-auth-mode="login">${t('auth.backToLogin')}</button>
    </form>`;
  }
  return `<div class="view auth-wrap">
    <section class="card auth-card">
      <h3>${mode === 'register' ? t('auth.titleRegister') : mode === 'forgot' ? t('auth.titleForgot') : t('auth.titleLogin')}</h3>
      ${mode !== 'forgot' ? `<div class="toolbar">${tab('login', t('auth.login'))}${tab('register', t('auth.register'))}</div>` : ''}
      <div class="notice error" data-auth-error role="alert" ${error ? '' : 'hidden'}>${esc(error)}</div>
      <div class="notice ok" data-auth-msg role="status" ${message ? '' : 'hidden'}>${message}</div>
      ${form}
    </section>
    ${allowLocal ? `<section class="card auth-local">
      <h3>${t('auth.localTitle')}</h3>
      <p class="muted small" style="margin-top:0;font-weight:700">${t('auth.localText')}</p>
      <button type="button" class="btn btn-sm" data-action="use-local">${ICONS.home} ${t('auth.localBtn')}</button>
    </section>` : ''}
  </div>`;
}

export function loadingView(text = t('auth.loadingCloud')) {
  return `<div class="view"><section class="card empty"><div class="spinner" aria-hidden="true"></div><p>${esc(text)}</p></section></div>`;
}

export function tabsView(active, student = false) {
  const tabs = TABS.filter((tb) => student || !tb.student);
  return `<div class="tabs-inner n${tabs.length}">${tabs.map(
    (tb) => `<button type="button" class="tab" data-tab="${tb.id}" ${tb.id === active ? 'aria-current="page"' : ''}>${ICONS[tb.icon]}<span>${t('tab.' + tb.id)}</span></button>`
  ).join('')}</div>`;
}

/* ---------------- Setup (when dates are missing / invalid) ---------------- */
export function setupView(ctx) {
  const s = ctx.state.settings;
  const errs = s.startDate || s.endDate ? ctx.result.errors : [];
  return `<section class="card setup view">
    <h3>${t('setup.title')}</h3>
    <div class="label" style="margin-bottom:8px">${t('type.title')}</div>
    ${typePicker(s.userType)}
    <div class="bubble">${t('setup.bubble')}</div>
    ${datesForm(s, errs, 'setup')}
  </section>`;
}

/** Intern / student choice (setup, settings and register form). */
export function typePicker(cur, attr = 'data-user-type') {
  const isStudent = cur === 'student';
  const b = (v, icon, on) => `<button type="button" class="opt type-opt" ${attr}="${v}" aria-pressed="${on}"><span class="type-ico" aria-hidden="true">${icon}</span><span>${t('type.' + v)}</span></button>`;
  return `<div class="opt-grid type-opts" role="group" aria-label="${t('type.title')}">${b('intern', '💼', !isStudent)}${b('student', '🎓', isStudent)}</div>`;
}

function datesForm(s, errors, id) {
  return `<form id="${id}-form" data-form="dates" novalidate>
    <div class="row">
      <div class="field"><label for="${id}-start">${t('dates.start')}</label>
        <input class="input" type="date" id="${id}-start" name="startDate" value="${esc(s.startDate)}" required></div>
      <div class="field"><label for="${id}-end">${t('dates.end')}</label>
        <input class="input" type="date" id="${id}-end" name="endDate" value="${esc(s.endDate)}" required></div>
    </div>
    <div class="err-text" data-errors>${errors.map(esc).join('<br>')}</div>
    <div class="muted small" data-preview style="margin:6px 0 14px;font-weight:700"></div>
    <button type="submit" class="btn btn-yellow">${ICONS.checkDark} ${t('dates.save')}</button>
  </form>`;
}

/* ---------------- Dashboard ---------------- */
export function dashboardView(ctx) {
  const { result: r, state, stateInfo } = ctx;
  if (!r.valid) return setupView(ctx);

  const ms = MILESTONES.map((m, i) => {
    const cls = i < r.milestoneIndex ? 'done' : i === r.milestoneIndex ? 'current' : 'upcoming';
    const pre = i === 0 ? '0%' : i === 4 ? '100%' : `${m.pct}%`;
    return `<div class="ms ${cls}" data-ms="${i}"><b>${pre}</b>(${esc(m.label)})</div>`;
  }).join('');

  const nextMs = MILESTONES[r.milestoneIndex + 1];
  const daysToNext = nextMs ? Math.max(0, Math.ceil((nextMs.pct / 100) * r.countable) - r.completed) : 0;

  const todayEntry = r.days.find((d) => d.isToday);
  const upcomingHols = ctx.holidayList.filter((h) => h.date >= ctx.today).slice(0, 4);
  const holCount = r.holidaysOnWorkdays.length;

  return `<div class="view">
  <section class="card" aria-labelledby="prog-title">
    <div class="progress-head">
      <div><span class="label" id="prog-title">${t('dash.progress')}</span><div class="now">${t('dash.now')} <span id="ms-now">${esc(MILESTONES[r.milestoneIndex].label)}</span>${nextMs ? ` · <span class="muted">${esc(t('dash.toNext', { n: daysToNext, ms: nextMs.label }))}</span>` : ''}</div></div>
      <div class="big-pct"><span data-count="percent" data-dec="1">${r.percent.toFixed(1)}</span>%</div>
    </div>
    <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${r.percent}" aria-label="${t('dash.progressAria')}">
      <div class="fill ${r.percent <= 0 ? 'zero' : ''}" id="fill" data-pct="${r.percent}"></div>
      <div class="ticks"><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div>
      <div class="pct-label">${r.percent.toFixed(1)}%</div>
    </div>
    <div class="milestones">${ms}</div>
  </section>

  <section class="stats" aria-label="${t('dash.stats')}">
    <article class="stat accent-yellow" id="card-baki-hari">
      <div class="stat-head"><div class="stat-label">${t('dash.daysLeft')}</div><span class="badge black">${t('dash.mission')}</span></div>
      <div class="stat-value"><span class="stat-num" data-count="remaining">${r.remaining}</span><span class="stat-unit">${t('dash.daysLeftUnit')}</span></div>
      <div class="stat-sub">${t('dash.excl', { days: esc(weekendDaysText(state.settings.weekendDays) || '-'), n: holCount })}</div>
    </article>
    <article class="stat accent-teal" id="card-hari-selesai">
      <div class="stat-head"><div class="stat-label">${t('dash.daysDone')}</div><span class="check-box">${ICONS.checkDark}</span></div>
      <div class="stat-value"><span class="stat-num" data-count="completed">${r.completed}</span><span class="stat-unit">${t('dash.ofDays', { n: r.countable })}</span></div>
      <div class="stat-sub">${t('dash.leave', { n: r.leave })}${r.missed ? `<small>${t('dash.absent', { n: r.missed })}</small>` : ''}</div>
    </article>
    <article class="stat accent-teal" id="card-baki-minggu">
      <div class="stat-head"><div class="stat-label">${t('dash.weeksLeft')}</div><span class="badge">📅</span></div>
      <div class="stat-value"><span class="stat-num" data-count="weeks" data-dec="${Number.isInteger(r.workingWeeksRemaining) ? 0 : 1}">${fmtNum(r.workingWeeksRemaining)}</span><span class="stat-unit">${t('dash.workWeeks')}</span></div>
      <div class="stat-sub">${weekLine(r)}<small>${t('dash.calWeeksLeft', { n: r.calendarWeeksRemaining, d: r.daysPerWeek })}</small></div>
    </article>
    <article class="stat accent-pink" id="card-cuti-umum">
      <div class="stat-head"><div class="stat-label">${t('dash.hols')}</div><span class="badge">${esc(stateName(stateInfo).replace(/^(WP|FT) /, ''))}</span></div>
      <div class="stat-value"><span class="stat-num" data-count="hols">${holCount}</span><span class="stat-unit">${t('dash.holsUnit')}</span></div>
      <div class="stat-sub">${t('dash.baseToNet', { a: r.weekdaysCount, b: r.totalWorking })}${r.holidaysOnWeekends.length ? `<small>${t('dash.onWeekends', { n: r.holidaysOnWeekends.length })}</small>` : ''}</div>
    </article>
  </section>

  ${state.settings.userType === 'student' ? todayClassesCard(ctx) : ''}
  <div class="grid2">
    <section class="card dash-todos" id="dash-todos">
      ${dashTodos(state.todos || [], ctx.today)}
    </section>
    <section class="card">
      <h3>${t('dash.today', { date: D.formatShort(ctx.today) })}</h3>
      ${todayCard(todayEntry, r, ctx)}
      <h3 style="margin-top:18px">${t('dash.upcomingHols')}</h3>
      ${upcomingHols.length ? `<ul class="hol-list">${upcomingHols.map((h) => holItemSmall(h, D.parts(ctx.today).y)).join('')}</ul>` : `<div class="muted small">${t('dash.noUpcoming')}</div>`}
    </section>
  </div>
  </div>`;
}

function weekLine(r) {
  if (r.status === STATUS.NOT_STARTED) return t('dash.notStartedWeeks', { n: r.calendarWeeksTotal });
  if (r.status === STATUS.COMPLETED) return t('dash.finishedWeeks', { n: r.calendarWeeksTotal });
  return t('dash.weekOf', { a: r.currentWeek, b: r.calendarWeeksTotal });
}

function todayCard(entry, r, ctx) {
  if (!entry) {
    if (r.status === STATUS.NOT_STARTED) return `<div class="notice">${t('dash.startsOn', { date: D.formatLong(r.startDate), n: r.daysUntilStart })}</div>`;
    return `<div class="notice ok">${t('dash.endedOn', { date: D.formatLong(r.endDate) })}</div>`;
  }
  if (entry.type !== 'work') {
    const why = entry.type === 'holiday' ? t('dash.holidayToday', { names: hnames(entry.holidayNames).join(', ') }) : t('dash.weekendRest');
    return `<div class="notice">${why}</div><button type="button" class="btn btn-sm" data-open-day="${entry.date}">${ICONS.note} ${t('dash.todayNote')}</button>`;
  }
  const done = entry.state === 'done';
  return `<div class="day-row ${'state-' + entry.state}" data-open-day="${entry.date}" style="margin-bottom:12px">
      ${tickButton(entry, ctx)}
      <div class="d-main"><div class="d-title">${done ? t('dash.todayDone') : entry.state === 'leave' ? t('dash.todayLeave') : t('dash.markToday')}</div>
      <div class="d-sub">${ctx.state.settings.countToday ? t('dash.todayAuto') : t('dash.todayLater')}</div>
      ${entry.note ? `<div class="d-note">${esc(entry.note)}</div>` : ''}</div>
      <span class="tag ${tagTone(entry.state)}">${dayStateLabel(entry.state)}</span>
    </div>`;
}

function holItemSmall(h, thisYear) {
  const p = D.parts(h.date);
  return `<li class="hol"><div class="hol-date"><b>${p.d}</b><small>${D.monthShort(p.m)}</small></div>
    <div><div class="hol-name">${esc(holidayName(h.name))}</div><div class="hol-meta"><span class="tag grey">${D.dayName(D.weekday(h.date))}</span>${p.y !== thisYear ? `<span class="tag grey">${p.y}</span>` : ''}</div></div><span></span></li>`;
}

/* ---------------- Checklist ---------------- */
export function tickButton(d, ctx) {
  if (d.type !== 'work') return `<span class="tick blank"></span>`;
  const future = d.state === 'upcoming';
  const cls = d.state === 'done' ? 'on' : d.state === 'leave' ? 'leave' : d.state === 'missed' ? 'missed' : '';
  const icon = d.state === 'leave' ? ICONS.leave : d.state === 'missed' ? ICONS.x : ICONS.checkDark;
  const label = future ? t('chk.notYet') : d.state === 'done' ? t('chk.markUndone') : t('chk.markDone');
  return `<button type="button" class="tick ${cls}" data-toggle="${d.date}" ${future ? 'disabled' : ''} aria-label="${label} ${D.formatShort(d.date)}" title="${label}">${icon}</button>`;
}

function tagTone(state) {
  return { done: 'turq', missed: 'red', leave: 'yellow', today: 'black', upcoming: 'grey', off: 'pink' }[state] || 'grey';
}

export function checklistView(ctx) {
  const { result: r, ui } = ctx;
  if (!r.valid) return setupView(ctx);
  const f = ui.filter;
  const thisWeek = D.startOfWeek(ctx.today);
  const weeks = new Map();
  for (const d of r.days) {
    const wk = D.startOfWeek(d.date);
    if (!weeks.has(wk)) weeks.set(wk, []);
    weeks.get(wk).push(d);
  }
  const firstWeek = D.startOfWeek(r.startDate);
  let html = '';
  let shown = 0;
  for (const [wk, list] of weeks) {
    const rows = list.filter((d) => {
      if (d.type === 'weekend' && !ui.showWeekends && !d.note) return false;
      if (f === 'pending') return d.type === 'work' && ['today', 'upcoming', 'missed'].includes(d.state);
      if (f === 'notes') return !!d.note;
      if (f === 'week') return wk === thisWeek;
      if (f === 'manual') return d.manual;
      return true;
    });
    if (!rows.length) continue;
    shown += rows.length;
    const n = D.diffDays(firstWeek, wk) / 7 + 1;
    const work = list.filter((d) => d.type === 'work');
    const done = work.filter((d) => d.state === 'done').length;
    html += `<section class="card week ${wk === thisWeek ? 'current' : ''}" id="week-${wk}">
      <div class="week-head"><h4>${t('chk.week', { n })} <span class="muted small">${D.formatDayMonth(list[0].date)} – ${D.formatDayMonth(list[list.length - 1].date)}</span></h4>
      <span class="tag ${done === work.length && work.length ? 'turq' : 'grey'}">${t('chk.doneOf', { a: done, b: work.length })}</span></div>
      ${rows.map((d) => dayRow(d, ctx)).join('')}
    </section>`;
  }
  const chip = (id, label) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${f === id}">${label}</button>`;
  return `<div class="view">
    <h2 class="section-title">${t('chk.title')} <span class="tag turq">${t('chk.doneOf', { a: r.completed, b: r.countable })}</span></h2>
    <div class="notice ok">${t('chk.help')}</div>
    <div class="toolbar">
      ${chip('all', t('chk.all'))}${chip('week', t('chk.thisWeek'))}${chip('pending', t('chk.pending'))}${chip('notes', t('chk.notes'))}${chip('manual', t('chk.manual'))}
      <label class="switch small" style="margin-left:auto"><input type="checkbox" data-action="toggle-weekends" ${ui.showWeekends ? 'checked' : ''}> ${t('chk.weekends')}</label>
    </div>
    ${r.status === STATUS.IN_PROGRESS ? `<button type="button" class="btn btn-sm" data-action="jump-week" style="margin-bottom:16px">${ICONS.calendar} ${t('chk.jump')}</button>` : ''}
    ${shown ? html : `<div class="card empty">${t('chk.empty')}</div>`}
  </div>`;
}

export function dayRow(d, ctx) {
  const wdName = D.dayName(d.weekday);
  if (d.type !== 'work') {
    const sub = d.type === 'holiday' ? hnames(d.holidayNames).join(' / ') : d.holidayNames ? `${t('chk.weekend')} · ${hnames(d.holidayNames).join(' / ')}` : t('chk.weekend');
    return `<div class="day-row off ${d.type} ${d.isToday ? 'is-today' : ''}" data-open-day="${d.date}">
      <span class="tick blank"></span>
      <div class="d-main"><button type="button" class="d-title d-open" aria-label="${t('chk.openDay', { date: `${wdName}, ${D.formatShort(d.date)}` })}">${wdName}, ${D.formatShort(d.date)}</button><div class="d-sub">${sub}</div>${d.note ? `<div class="d-note">${esc(d.note)}</div>` : ''}</div>
      <span class="tag ${d.type === 'holiday' ? 'pink' : 'grey'}">${d.type === 'holiday' ? t('chk.holiday') : t('chk.rest')}</span></div>`;
  }
  return `<div class="day-row state-${d.state} ${d.isToday ? 'is-today' : ''}" data-open-day="${d.date}">
    ${tickButton(d, ctx)}
    <div class="d-main"><button type="button" class="d-title d-open" aria-label="${t('chk.openDay', { date: `${wdName}, ${D.formatShort(d.date)}` })}">${wdName}, ${D.formatShort(d.date)}${d.isToday ? ` <span class="tag red">${t('chk.today')}</span>` : ''}</button>
      ${d.note ? `<div class="d-note">${esc(d.note)}</div>` : `<div class="d-sub">${d.manual ? t('chk.markedManual') : d.state === 'done' ? t('chk.auto') : ''}</div>`}</div>
    <div class="d-side"><span class="tag ${tagTone(d.state)}">${dayStateLabel(d.state)}</span></div>
  </div>`;
}

/* ---------------- Calendar ---------------- */
export function calendarView(ctx) {
  const { result: r, ui, hmap } = ctx;
  const month = ui.calMonth; // "YYYY-MM"
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const dim = D.daysInMonth(y, m);
  const lead = (D.weekday(first) + 6) % 7; // Monday first
  const byDate = r.valid ? new Map(r.days.map((d) => [d.date, d])) : new Map();
  const weekend = new Set(ctx.state.settings.weekendDays);
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="cell blank"></div>';
  const counts = { done: 0, leave: 0, missed: 0, off: 0, work: 0 };
  for (let day = 1; day <= dim; day++) {
    const date = `${month}-${D.pad(day)}`;
    const e = byDate.get(date);
    const names = hmap.get(date);
    const isToday = date === ctx.today;
    if (!e) {
      const cls = ['cell', 'out', weekend.has(D.weekday(date)) ? 'weekend' : '', names ? 'holiday' : '', isToday ? 'today' : ''].join(' ');
      cells += `<div class="${cls}"${isToday ? ` data-today="${esc(t('chk.today'))}"` : ''} title="${names ? hnames(names).join(', ') : t('cal.outside')}"><span>${day}</span></div>`;
      continue;
    }
    let cls = 'cell';
    let mark = '';
    if (e.type === 'weekend') cls += ' weekend';
    else if (e.type === 'holiday') { cls += ' holiday'; mark = '🎌'; }
    else {
      counts.work++;
      if (e.state === 'done') { cls += ' done'; mark = '✔'; counts.done++; }
      if (e.state === 'leave') { cls += ' leave'; mark = 'MC'; counts.leave++; }
      if (e.state === 'missed') { cls += ' missed'; mark = '✖'; counts.missed++; }
    }
    if (e.type === 'holiday' || (e.type === 'weekend' && names)) counts.off++;
    if (isToday) cls += ' today';
    const title = `${D.formatLong(date)}${names ? ' · ' + names.map(holidayName).join(', ') : ''}${e.type === 'work' ? ' · ' + dayStateLabel(e.state) : ''}${e.note ? t('cal.note') + e.note : ''}`;
    cells += `<button type="button" class="${cls}"${isToday ? ` data-today="${esc(t('chk.today'))}"` : ''} data-open-day="${date}" title="${esc(title)}" aria-label="${esc(title)}"><span>${day}</span>${e.note ? '<i class="dot"></i>' : ''}<span class="mark">${mark}</span></button>`;
  }
  const dows = WEEK_ORDER.map((d) => `<div class="cal-dow ${weekend.has(d) ? 'we' : ''}">${D.dayShort(d)}</div>`).join('');
  const minM = r.valid ? D.monthKey(r.startDate) : null;
  const maxM = r.valid ? D.monthKey(r.endDate) : null;
  return `<div class="view">
    <h2 class="section-title">${t('cal.title')}</h2>
    ${r.valid ? '' : `<div class="notice">${t('cal.setDates')}</div>`}
    <section class="card">
      <div class="cal-head">
        <button type="button" class="icon-btn" data-cal="-1" aria-label="${t('cal.prev')}">${ICONS.left}</button>
        <h3 id="cal-title">${D.monthLong(m)} ${y}</h3>
        <button type="button" class="icon-btn" data-cal="1" aria-label="${t('cal.next')}">${ICONS.right}</button>
      </div>
      <div class="cal-grid">${dows}${cells}</div>
      <div class="month-sum">
        ${r.valid ? `<span class="tag turq">${t('cal.nDone', { n: counts.done })}</span><span class="tag grey">${t('cal.nWork', { n: counts.work })}</span>${counts.leave ? `<span class="tag yellow">${t('cal.nLeave', { n: counts.leave })}</span>` : ''}${counts.missed ? `<span class="tag red">${t('cal.nAbsent', { n: counts.missed })}</span>` : ''}${counts.off ? `<span class="tag pink">${t('cal.nHols', { n: counts.off })}</span>` : ''}` : ''}
      </div>
      <div class="toolbar" style="margin:14px 0 0">
        <button type="button" class="btn btn-sm" data-cal="today">${ICONS.calendar} ${t('cal.thisMonth')}</button>
        ${minM ? `<button type="button" class="btn btn-sm" data-cal-go="${minM}">${t('cal.start')}</button><button type="button" class="btn btn-sm" data-cal-go="${maxM}">${t('cal.end')}</button>` : ''}
      </div>
      <div class="legend">
        <span><i style="background:var(--turq)"></i>${t('cal.lgDone')}</span>
        <span><i style="background:var(--white)"></i>${t('cal.lgUpcoming')}</span>
        <span><i style="background:var(--pink)"></i>${t('cal.lgHoliday')}</span>
        <span><i class="lg-weekend"></i>${t('cal.lgWeekend')}</span>
        <span><i style="background:var(--yellow)"></i>${t('cal.lgLeave')}</span>
        <span><i style="border-color:var(--danger)"></i>${t('cal.lgAbsent')}</span>
        <span><i style="box-shadow:0 0 0 2px var(--black)"></i>${t('cal.lgToday')}</span>
      </div>
    </section>
  </div>`;
}

/* ---------------- Public holidays ---------------- */
export function holidaysView(ctx) {
  const { state, result: r, ui, builtinAll } = ctx;
  const s = state.settings;
  const disabled = new Set(state.holidays.disabled);
  const years = builtinYears();
  const yearSet = new Set(years);
  // Years the internship touches that have no built-in gazette data.
  const needYears = [];
  if (r.valid) for (let y = +r.startDate.slice(0, 4); y <= +r.endDate.slice(0, 4); y++) if (!yearSet.has(y)) needYears.push(y);
  const customYears = state.holidays.custom.map((c) => +c.date.slice(0, 4));
  const allYears = [...new Set([...years, ...customYears])].sort();
  const yearFilter = ui.holYear;

  const inRange = (date) => r.valid && date >= r.startDate && date <= r.endDate;
  const weekend = new Set(s.weekendDays);

  const items = [
    ...builtinAll.map((h) => ({ ...h, disabled: disabled.has(h.key) })),
    ...state.holidays.custom.map((c) => ({ key: `custom:${c.id}`, id: c.id, date: c.date, name: c.name, source: 'custom', disabled: false })),
  ]
    .filter((h) => (yearFilter === 'range' ? inRange(h.date) : yearFilter === 'all' ? true : h.date.startsWith(yearFilter)))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  let lastYear = '';
  const list = items.map((h) => {
    const y = h.date.slice(0, 4);
    const p = D.parts(h.date);
    const head = y !== lastYear ? `<li class="year-group">${y}</li>` : '';
    lastYear = y;
    const name = esc(h.source === 'builtin' ? holidayName(h.name) : h.name);
    const tags = [
      h.source === 'builtin' ? `<span class="tag grey">${t('hol.official')}</span>` : `<span class="tag turq">${t('hol.custom')}</span>`,
      `<span class="tag grey">${D.dayName(D.weekday(h.date))}</span>`,
      weekend.has(D.weekday(h.date)) ? `<span class="tag yellow">${t('hol.weekend')}</span>` : '',
      inRange(h.date) ? `<span class="tag pink">${t('hol.inPeriod')}</span>` : '',
      h.disabled ? `<span class="tag red">${t('hol.removed')}</span>` : '',
    ].join('');
    const actions = h.disabled
      ? `<button type="button" class="icon-btn" data-hol-restore="${esc(h.key)}" title="${t('hol.restore')}" aria-label="${t('hol.restore')} ${name}">${ICONS.undo}</button>`
      : `<button type="button" class="icon-btn" data-hol-edit="${esc(h.key)}" title="${t('common.edit')}" aria-label="${t('common.edit')} ${name}">${ICONS.edit}</button>
         <button type="button" class="icon-btn" data-hol-del="${esc(h.key)}" title="${t('common.delete')}" aria-label="${t('common.delete')} ${name}">${ICONS.trash}</button>`;
    return `${head}<li class="hol ${h.disabled ? 'disabled' : ''}"><div class="hol-date"><b>${p.d}</b><small>${D.monthShort(p.m)}</small></div>
      <div><div class="hol-name">${name}</div><div class="hol-meta">${tags}</div></div>
      <div class="hol-actions">${actions}</div></li>`;
  }).join('');

  const yChip = (id, label) => `<button type="button" class="chip" data-hol-year="${id}" aria-pressed="${yearFilter === id}">${label}</button>`;
  return `<div class="view">
    <h2 class="section-title">${t('tab.cuti')} <span class="tag pink">${r.valid ? t('hol.daysInPeriod', { n: r.holidaysOnWorkdays.length }) : ''}</span></h2>
    ${needYears.length ? `<div class="notice error">${t('hol.missingYears', { years: needYears.join(', ') })}</div>` : ''}
    <div class="grid2">
      <section class="card">
        <h3>${t('hol.state')}</h3>
        <div class="field"><label for="state-select">${t('hol.chooseState')}</label>
          <select class="input" id="state-select" data-action="state">${STATES.map((st) => `<option value="${st.code}" ${st.code === s.state ? 'selected' : ''}>${esc(stateName(st))}</option>`).join('')}</select></div>
        <p class="muted small" style="margin:0;font-weight:700">${t('hol.source', { from: years[0], to: years[years.length - 1] })}</p>
      </section>
      <section class="card">
        <h3>${t('hol.addOwn')}</h3>
        <form data-form="add-holiday" class="row" novalidate>
          <div class="field"><label for="hol-date">${t('hol.date')}</label><input class="input" type="date" id="hol-date" name="date" required></div>
          <div class="field"><label for="hol-until">${t('hol.until')} <span class="muted small">${t('tt.optional')}</span></label><input class="input" type="date" id="hol-until" name="until"></div>
          <div class="field"><label for="hol-name">${t('hol.name')}</label><input class="input" id="hol-name" name="name" maxlength="80" placeholder="${t('hol.namePh')}" required></div>
          <button type="submit" class="btn btn-sm btn-yellow" style="margin-bottom:14px">${ICONS.plus} ${t('hol.add')}</button>
        </form>
        <div class="err-text" data-hol-error></div>
        <p class="muted small" style="margin:6px 0 0;font-weight:700">${t('hol.rangeHint')}</p>
      </section>
    </div>
    <section class="card">
      <div class="toolbar">${r.valid ? yChip('range', t('hol.period')) : ''}${allYears.map((y) => yChip(String(y), String(y))).join('')}${yChip('all', t('hol.all'))}</div>
      ${items.length ? `<ul class="hol-list">${list}</ul>` : `<div class="empty">${t('hol.empty')}</div>`}
    </section>
    <section class="card">
      <h3>${t('hol.updateTitle')}</h3>
      <p class="muted small" style="font-weight:700;margin-top:0">${t('hol.updateText')}</p>
      <div class="field"><label for="import-text">${t('hol.list')}</label><textarea class="input" id="import-text" placeholder="${t('hol.listPh')}"></textarea></div>
      <div class="toolbar">
        <button type="button" class="btn btn-sm btn-yellow" data-action="import-holidays">${ICONS.upload} ${t('hol.import')}</button>
        <label class="btn btn-sm">${ICONS.upload} ${t('hol.chooseFile')}<input type="file" accept=".csv,.json,.txt,text/csv,application/json" data-action="import-file" hidden></label>
        <button type="button" class="btn btn-sm" data-action="export-holidays">${ICONS.download} ${t('hol.export')}</button>
        ${state.holidays.disabled.length ? `<button type="button" class="btn btn-sm" data-action="restore-all-hol">${ICONS.undo} ${t('hol.restoreAll')}</button>` : ''}
      </div>
      <div class="small" data-import-result style="font-weight:700"></div>
    </section>
  </div>`;
}

/* ---------------- To-Do List ---------------- */
const CAT_ICON = { work: '💼', personal: '🏠', assignment: '📚', meeting: '👥', other: '✨' };
const PRIO_TONE = { high: 'red', medium: 'yellow', low: 'turq' };
const SECTION_TONE = { overdue: 'red', today: 'yellow', upcoming: 'turq', nodate: 'grey', completed: 'turq' };

export function todoView(ctx) {
  const { state, ui, today } = ctx;
  const todos = state.todos;
  const st = todoStats(todos, today);
  const groups = groupTodos(todos, { today, filter: ui.todoFilter, search: ui.todoSearch, sort: ui.todoSort, locale: getLang() });
  const chip = (id) => `<button type="button" class="chip" data-todo-filter="${id}" aria-pressed="${ui.todoFilter === id}">${t('todo.f.' + id)}</button>`;
  const searching = !!ui.todoSearch.trim() || ui.todoFilter !== 'all';

  let body;
  if (!todos.length) {
    body = `<section class="card empty todo-empty">
      <div class="todo-empty-art" aria-hidden="true">${AVATAR}</div>
      <h3>${t('todo.emptyTitle')}</h3>
      <p>${t('todo.emptyText')}</p>
      <button type="button" class="btn btn-pink" data-action="todo-add">${ICONS.plus} ${t('todo.add')}</button>
    </section>`;
  } else if (!groups.length) {
    body = `<section class="card empty"><p>${t('todo.noMatch')}</p>${searching ? `<button type="button" class="btn btn-sm" data-action="todo-show-all">${t('todo.showAll')}</button>` : ''}</section>`;
  } else {
    body = groups.map((g) => `<section class="card todo-group todo-group-${g.id}" data-todo-section="${g.id}">
      <div class="week-head"><h4>${t('todo.sec.' + g.id)}</h4><span class="tag ${SECTION_TONE[g.id]}">${t('todo.count', { n: g.items.length })}</span></div>
      <div class="todo-list">${g.items.map((td) => todoCard(td, today)).join('')}</div>
      ${g.id === 'completed' ? `<button type="button" class="btn btn-sm" data-action="todo-clear-done" style="margin-top:12px">${ICONS.broom} ${t('todo.clearDone')}</button>` : ''}
    </section>`).join('');
  }

  return `<div class="view todo-view">
    <section class="card todo-hero">
      <div class="todo-hero-text">
        <h2>${t('todo.title')}</h2>
        <p>${t('todo.subtitle')}</p>
      </div>
      <button type="button" class="btn btn-pink todo-add-btn" data-action="todo-add">${ICONS.plus} ${t('todo.add')}</button>
    </section>
    ${ctx.sync?.dbUpdate ? `<div class="notice error">${t('todo.dbNotice')}</div>` : ''}

    <section class="stats" aria-label="${t('dash.stats')}">
      <article class="stat accent-yellow" id="todo-stat-total">
        <div class="stat-head"><div class="stat-label">${t('todo.statTotal')}</div><span class="badge black">${ICONS.clipboard}</span></div>
        <div class="stat-value"><span class="stat-num" data-count="todoTotal">${st.total}</span><span class="stat-unit">${t('todo.unitTasks', { n: st.total })}</span></div>
        <div class="stat-sub">${t('todo.statTotalSub')}</div>
      </article>
      <article class="stat accent-teal" id="todo-stat-done">
        <div class="stat-head"><div class="stat-label">${t('todo.statDone')}</div><span class="check-box">${ICONS.checkDark}</span></div>
        <div class="stat-value"><span class="stat-num" data-count="todoDone">${st.done}</span><span class="stat-unit">/ ${st.total}</span></div>
        <div class="stat-sub">${t('todo.statDoneSub', { pct: st.pct })}</div>
      </article>
      <article class="stat accent-teal" id="todo-stat-pending">
        <div class="stat-head"><div class="stat-label">${t('todo.statPending')}</div><span class="badge">⏳</span></div>
        <div class="stat-value"><span class="stat-num" data-count="todoPending">${st.pending}</span><span class="stat-unit">${t('todo.unitTasks', { n: st.pending })}</span></div>
        <div class="stat-sub">${t('todo.statPendingSub', { n: st.noDate })}</div>
      </article>
      <article class="stat accent-pink" id="todo-stat-overdue">
        <div class="stat-head"><div class="stat-label">${t('todo.statOverdue')}</div><span class="badge">⏰</span></div>
        <div class="stat-value"><span class="stat-num" data-count="todoOverdue">${st.overdue}</span><span class="stat-unit">${t('todo.unitTasks', { n: st.overdue })}</span></div>
        <div class="stat-sub">${st.overdue ? t('todo.statOverdueSub') : t('todo.statOverdueNone')}</div>
      </article>
    </section>

    ${todos.length ? `<section class="card todo-tools">
      <div class="todo-search-row">
        <div class="field todo-search"><label for="todo-search" class="sr-only">${t('todo.search')}</label>
          <span class="todo-search-icon" aria-hidden="true">${ICONS.search}</span>
          <input class="input" type="search" id="todo-search" data-todo-search placeholder="${t('todo.searchPh')}" value="${esc(ui.todoSearch)}" autocomplete="off" maxlength="100"></div>
        <div class="field todo-sort"><label for="todo-sort" class="sr-only">${t('todo.sort')}</label>
          <span class="todo-search-icon" aria-hidden="true">${ICONS.sort}</span>
          <select class="input" id="todo-sort" data-todo-sort aria-label="${t('todo.sort')}">${SORTS.map((s) => `<option value="${s}" ${ui.todoSort === s ? 'selected' : ''}>${t('todo.sort')}: ${t('todo.s.' + s)}</option>`).join('')}</select></div>
      </div>
      <div class="toolbar" style="margin:0">${FILTERS.map(chip).join('')}</div>
    </section>` : ''}

    ${body}
  </div>`;
}

function dueTag(td, today) {
  if (td.done) return td.completedAt ? `<span class="tag turq">✔ ${t('todo.doneOn', { date: D.formatShort(td.completedAt.slice(0, 10)) })}</span>` : '';
  if (!td.due) return `<span class="tag grey">${t('todo.noDue')}</span>`;
  const sec = todoSection(td, today);
  const diff = D.diffDays(today, td.due);
  if (sec === 'overdue') return `<span class="tag red">⏰ ${D.formatShort(td.due)} · ${t('todo.lateBy', { n: -diff })}</span>`;
  if (sec === 'today') return `<span class="tag black">📅 ${t('todo.dueToday')}</span>`;
  return `<span class="tag grey">📅 ${diff === 1 ? t('todo.dueTomorrow') : t('todo.due', { date: D.formatShort(td.due) })}</span>`;
}

function todoCard(td, today) {
  const sec = todoSection(td, today);
  const title = esc(td.title);
  const label = td.done ? t('todo.markUndone', { title }) : t('todo.markDone', { title });
  return `<article class="todo-card prio-${td.priority} ${td.done ? 'is-done' : ''} ${sec === 'overdue' ? 'is-overdue' : ''}" data-todo-id="${esc(td.id)}">
    <button type="button" class="tick ${td.done ? 'on' : ''}" data-todo-toggle="${esc(td.id)}" role="checkbox" aria-checked="${td.done}" aria-label="${label}" title="${label}">${ICONS.checkDark}</button>
    <div class="todo-main">
      <div class="todo-title">${title}</div>
      ${td.description ? `<div class="todo-desc">${esc(td.description)}</div>` : ''}
      <div class="todo-meta">
        ${dueTag(td, today)}
        <span class="tag ${PRIO_TONE[td.priority]}">${t('todo.p.' + td.priority)}</span>
        <span class="tag outline">${CAT_ICON[td.category]} ${t('todo.c.' + td.category)}</span>
      </div>
    </div>
    <div class="todo-actions">
      <button type="button" class="icon-btn" data-todo-edit="${esc(td.id)}" title="${t('common.edit')}" aria-label="${t('todo.editAria', { title })}">${ICONS.edit}</button>
      <button type="button" class="icon-btn" data-todo-del="${esc(td.id)}" title="${t('common.delete')}" aria-label="${t('todo.delAria', { title })}">${ICONS.trash}</button>
    </div>
  </article>`;
}

/** Dashboard mini to-do list: the next pending tasks, soonest due first. */
function dashTodos(todos, today) {
  const pending = sortTodos(todos.filter((x) => !x.done), 'due', getLang());
  const shown = pending.slice(0, 5);
  const more = pending.length - shown.length;
  return `<div class="dash-todos-head">
      <h3>${t('tab.tugasan')}</h3>
      <button type="button" class="btn btn-pink btn-sm" data-action="todo-add">${ICONS.plus} ${t('dash.todoAdd')}</button>
    </div>
    ${shown.length
      ? `<div class="todo-list">${shown.map((td) => todoCard(td, today)).join('')}</div>`
      : `<div class="todo-empty-mini muted small">${todos.length ? t('dash.todoAllDone') : t('dash.todoNone')}</div>`}
    <button type="button" class="btn btn-sm dash-todos-all" data-tab="tugasan">${more > 0 ? t('dash.todoMore', { n: more }) : t('dash.todoViewAll')} →</button>`;
}

/** Add / edit task form (inside the shared modal). */
export function todoFormHTML(td) {
  const v = td || { title: '', description: '', due: '', priority: 'medium', category: 'other' };
  const opt = (list, cur, prefix) => list.map((x) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${prefix === 'todo.c.' ? CAT_ICON[x] + ' ' : ''}${t(prefix + x)}</option>`).join('');
  return `<form class="modal-body" data-todo-form novalidate>
    <div class="field"><label for="td-title">${t('todo.fTitle')} <span class="req">*</span></label>
      <input class="input" id="td-title" name="title" maxlength="200" required autofocus placeholder="${t('todo.fTitlePh')}" value="${esc(v.title)}" autocomplete="off"></div>
    <div class="field"><label for="td-desc">${t('todo.fDesc')} <span class="muted small">(${t('todo.optional')})</span></label>
      <textarea class="input" id="td-desc" name="description" maxlength="2000" placeholder="${t('todo.fDescPh')}">${esc(v.description)}</textarea></div>
    <div class="field"><label for="td-due">${t('todo.fDue')} <span class="muted small">(${t('todo.optional')})</span></label>
      <div class="todo-due-row"><input class="input" type="date" id="td-due" name="due" value="${esc(v.due)}">
      <button type="button" class="btn btn-sm" data-clear-due>${t('todo.clearDue')}</button></div></div>
    <div class="row">
      <div class="field"><label for="td-priority">${t('todo.fPriority')}</label><select class="input" id="td-priority" name="priority">${opt(PRIORITIES, v.priority, 'todo.p.')}</select></div>
      <div class="field"><label for="td-category">${t('todo.fCategory')}</label><select class="input" id="td-category" name="category">${opt(CATEGORIES, v.category, 'todo.c.')}</select></div>
    </div>
    <div class="err-text" data-err role="alert"></div>
    <div class="modal-foot" style="padding:8px 0 0"><button type="button" class="btn btn-sm" data-close>${t('common.cancel')}</button><button type="submit" class="btn btn-sm btn-yellow">${ICONS.checkDark} ${t('common.save')}</button></div>
  </form>`;
}

/* ---------------- Settings ---------------- */
export function settingsView(ctx) {
  const { state, result: r } = ctx;
  const s = state.settings;
  const errs = s.startDate || s.endDate ? (r.valid ? [] : r.errors) : [];
  const dayPill = (d) => `<label class="day-pill"><input type="checkbox" name="weekend" value="${d}" ${s.weekendDays.includes(d) ? 'checked' : ''}><span>${D.dayName(d)}</span></label>`;
  const official = ctx.stateInfo.weekend;
  const l = getLang();
  return `<div class="view">
    <h2 class="section-title">${t('set.title')}</h2>
    <section class="card" id="type-card">
      <h3>${t('type.title')}</h3>
      ${typePicker(s.userType)}
      <p class="muted small" style="margin:0;font-weight:700">${s.userType === 'student' ? t('type.studentHelp') : t('type.internHelp')} ${t('type.note')}</p>
    </section>
    <section class="card">
      <h3>${t('set.dates')}</h3>
      ${datesForm(s, errs, 'settings')}
    </section>
    <div class="grid2">
      <section class="card">
        <h3>${t('set.weekend')}</h3>
        <p class="muted small" style="margin-top:0;font-weight:700">${t('set.weekendHelp')}</p>
        <div class="day-pills" data-form="weekend">${WEEK_ORDER.map(dayPill).join('')}</div>
        <div class="toolbar" style="margin:14px 0 0">
          <button type="button" class="btn btn-sm" data-action="weekend-default">${t('set.satSun')}</button>
          <button type="button" class="btn btn-sm" data-action="weekend-state">${t('set.followState', { state: esc(stateName(ctx.stateInfo)), days: esc(weekendDaysText(official)) })}</button>
        </div>
      </section>
      <section class="card">
        <h3>${t('set.calc')}</h3>
        <label class="switch" style="margin-bottom:12px"><input type="checkbox" data-action="count-today" ${s.countToday ? 'checked' : ''}> ${t('set.countToday')}</label>
        <p class="muted small" style="margin:0;font-weight:700">${t('set.countTodayHelp')}</p>
      </section>
    </div>
    <div class="grid2">
      <section class="card">
        <h3>${t('set.student')}</h3>
        <form data-form="labels" novalidate>
          <div class="field"><label for="student-input">${t('auth.student')}</label><input class="input" id="student-input" name="studentName" maxlength="60" autocomplete="name" placeholder="${t('auth.studentPh')}" value="${esc(s.studentName)}"></div>
          <div class="field"><label for="company-input">${t('auth.company')}</label><input class="input" id="company-input" name="company" maxlength="100" autocomplete="organization" placeholder="${t('auth.companyPh')}" value="${esc(s.company)}"></div>
        </form>
        <p class="muted small" style="margin:0;font-weight:700">${t('set.studentHelp')}</p>
      </section>
      <section class="card" id="language-card">
        <h3>${t('lang.card')}</h3>
        <div class="opt-grid lang-opts" role="group" aria-label="${t('lang.label')}">
          <button type="button" class="opt" data-lang="ms" aria-pressed="${l === 'ms'}" lang="ms">${t('lang.ms')}</button>
          <button type="button" class="opt" data-lang="en" aria-pressed="${l === 'en'}" lang="en">${t('lang.en')}</button>
        </div>
        <p class="muted small" style="margin:0;font-weight:700">${t('lang.note')}</p>
      </section>
    </div>
    <section class="card">
      <h3>${t('set.data')}</h3>
      <div class="toolbar">
        <button type="button" class="btn btn-sm btn-yellow" data-action="export-csv" ${r.valid ? '' : 'disabled'}>${ICONS.download} ${t('hero.exportCsv')}</button>
        <button type="button" class="btn btn-sm" data-action="copy-csv" ${r.valid ? '' : 'disabled'}>${ICONS.copy} ${t('set.copyCsv')}</button>
        <button type="button" class="btn btn-sm" data-action="backup">${ICONS.download} ${t('set.backup')}</button>
        <label class="btn btn-sm">${ICONS.upload} ${t('set.restore')}<input type="file" accept=".json,application/json" data-action="restore" hidden></label>
      </div>
      <p class="muted small" style="font-weight:700">${ctx.mode === 'cloud' ? t('set.cloudNote') : t('set.localNote')}</p>
      <div class="toolbar" style="margin-top:14px">
        <button type="button" class="btn btn-sm btn-pink" data-action="reset-progress">${ICONS.reset} ${t('set.resetProgress')}</button>
        <button type="button" class="btn btn-sm btn-red" data-action="reset-all">${ICONS.trash} ${t('set.resetAll')}</button>
      </div>
    </section>
    ${accountCard(ctx)}
    ${installCard(ctx)}
  </div>`;
}

function accountCard(ctx) {
  if (ctx.mode === 'cloud') {
    const sy = ctx.sync || {};
    return `<section class="card" id="account-card">
      <h3>${t('acc.title')}</h3>
      ${sy.dbUpdate ? `<div class="notice error" data-db-update>${t('acc.dbUpdate')}</div>` : ''}
      <dl class="kv">
        <dt>${t('acc.loggedInAs')}</dt><dd style="overflow-wrap:anywhere" data-account-email>${esc(ctx.email)}</dd>
        <dt>${t('acc.status')}</dt><dd data-sync-text>${esc(syncLabel(sy.status))}${sy.pending ? ` (${t('sync.pending', { n: sy.pending })})` : ''}</dd>
        <dt>${t('acc.live')}</dt><dd>${sy.realtime ? t('acc.active') : t('acc.everyMinute')}</dd>
      </dl>
      <div class="toolbar" style="margin-top:14px">
        <button type="button" class="btn btn-sm btn-turq" data-action="sync-now">${ICONS.reset} ${t('acc.syncNow')}</button>
        <button type="button" class="btn btn-sm" data-action="logout">${ICONS.x} ${t('acc.logout')}</button>
      </div>
    </section>`;
  }
  if (ctx.cloudEnabled) {
    return `<section class="card" id="account-card">
      <h3>${t('acc.title')}</h3>
      <p class="muted small" style="margin-top:0;font-weight:700">${t('acc.localMode')}</p>
      <button type="button" class="btn btn-sm btn-yellow" data-action="go-login">${ICONS.upload} ${t('acc.loginRegister')}</button>
    </section>`;
  }
  return `<section class="card" id="account-card">
    <h3>${t('acc.title')}</h3>
    <p class="muted small" style="margin:0;font-weight:700">${t('acc.notConfigured')}</p>
  </section>`;
}

function installCard(ctx) {
  if (ctx.standalone) return '';
  return `<section class="card" id="install-card">
    <h3>${t('inst.title')}</h3>
    ${ctx.canInstall ? `<button type="button" class="btn btn-sm btn-pink" data-action="install">${ICONS.download} ${t('inst.btn')}</button>` : ''}
    <p class="muted small" style="font-weight:700;margin-bottom:0">${ctx.canInstall ? t('inst.or') : ''}${t('inst.help')}</p>
  </section>`;
}

/* ---------------- Day dialog ---------------- */
export function dayDialogHTML(entry, rec, ctx) {
  const names = entry.holidayNames;
  let opts = '';
  if (entry.type === 'work') {
    const elapsed = entry.date < ctx.today || (entry.isToday && ctx.state.settings.countToday);
    const canDone = elapsed || entry.isToday;
    const cur = rec.status || 'auto';
    const o = (v, label, dis = false) => `<button type="button" class="opt" data-v="${v}" aria-pressed="${cur === v}" ${dis ? 'disabled' : ''}>${label}</button>`;
    opts = `<div class="label" style="margin-bottom:8px">${t('dd.status')}</div>
      <div class="opt-grid">
        ${o('auto', elapsed ? t('dd.autoDone') : t('dd.auto'))}
        ${o('done', t('dd.done'), !canDone)}
        ${o('undone', t('dd.absent'), !elapsed)}
        ${o('leave', t('dd.leave'))}
      </div>
      <p class="muted small" style="margin:-4px 0 14px;font-weight:700">${t('dd.current')} <b data-cur-state>${dayStateLabel(entry.state)}</b>${!canDone ? t('dd.futureOnly') : ''}</p>`;
  }
  const typeLine = entry.type === 'holiday' ? t('dd.holiday', { names: hnames(names).join(' / ') }) : entry.type === 'weekend' ? `${t('dd.weekend')}${names ? ` · ${hnames(names).join(' / ')}` : ''}` : t('dd.workday');
  return `<div class="modal-body">
    <div class="notice ${entry.type === 'work' ? 'ok' : ''}" style="margin-bottom:14px">${typeLine}</div>
    ${opts}
    <div class="field"><label for="day-note">${t('dd.note')}</label>
      <textarea class="input" id="day-note" maxlength="1000" placeholder="${t('dd.notePh')}">${esc(rec.note || '')}</textarea>
      <div class="save-hint" data-save-hint></div></div>
  </div>
  <div class="modal-foot"><button type="button" class="btn btn-sm btn-yellow" data-close>${t('common.done')}</button></div>`;
}

/* ---------------- Timetable (student mode) ---------------- */
const KIND_ICON = { lecture: '🎤', tutorial: '✏️', lab: '🧪', other: '📘' };

/** 14:05 -> "2:05 ptg" / "2:05 pm" (easy to read, no 24-hour clock). */
export function fmtTime(hhmm) {
  const m = toMin(hhmm);
  if (Number.isNaN(m)) return '';
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  const h12 = h % 12 || 12;
  if (getLang() === 'en') return `${h12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
  return `${h12}:${mm} ${h < 12 ? 'pg' : h < 14 ? 'tgh' : h < 19 ? 'ptg' : 'mlm'}`;
}
const fmtRange = (c) => `${fmtTime(c.start)} – ${fmtTime(c.end)}`;
const classTitle = (c) => (c.code ? `${c.subject} (${c.code})` : c.subject);

function statusBadge(st) {
  if (st.status === 'now') return `<span class="tag red tt-status">● ${t('tt.now')}</span>`;
  if (st.status === 'next') return `<span class="tag yellow tt-status">⏰ ${t('tt.next')}${st.minsToStart <= 180 ? ` · ${t('tt.inMin', { n: st.minsToStart })}` : ''}</span>`;
  if (st.status === 'done') return `<span class="tag grey tt-status">✔ ${t('tt.done')}</span>`;
  return '';
}

function classCard(c, st) {
  const title = esc(classTitle(c));
  return `<article class="cls-card c-${c.color} ${st ? 'is-' + st.status : ''}" data-class-id="${esc(c.id)}">
    <div class="cls-time"><b>${fmtTime(c.start)}</b><span>${fmtTime(c.end)}</span></div>
    <div class="cls-main">
      <div class="cls-title">${esc(c.subject)}</div>
      <div class="todo-meta">
        ${c.code ? `<span class="tag outline">${esc(c.code)}</span>` : ''}
        <span class="tag grey">${KIND_ICON[c.kind]} ${t('tt.k.' + c.kind)}</span>
        ${c.room ? `<span class="tag outline">📍 ${esc(c.room)}</span>` : ''}
        ${c.lecturer ? `<span class="tag outline">👤 ${esc(c.lecturer)}</span>` : ''}
        ${st ? statusBadge(st) : ''}
      </div>
    </div>
    <div class="todo-actions">
      <button type="button" class="icon-btn" data-tt-edit="${esc(c.id)}" title="${t('common.edit')}" aria-label="${t('tt.editAria', { title })}">${ICONS.edit}</button>
      <button type="button" class="icon-btn" data-tt-del="${esc(c.id)}" title="${t('common.delete')}" aria-label="${t('tt.delAria', { title })}">${ICONS.trash}</button>
    </div>
  </article>`;
}

/** Why there is no class today (holiday / break / outside the semester), or ''. */
function offReason(ctx) {
  const s = ctx.state.settings;
  const opts = { startDate: ctx.result.valid ? s.startDate : '', endDate: ctx.result.valid ? s.endDate : '' };
  if (!isClassDate(ctx.today, opts)) return t('tt.outside');
  const names = ctx.hmap.get(ctx.today);
  return names ? t('tt.todayOff', { label: hnames(names).join(', ') }) : '';
}

/** Options for timetable helpers: semester dates + holidays from the app context. */
export function classDayOpts(ctx) {
  const s = ctx.state.settings;
  return { startDate: ctx.result.valid ? s.startDate : '', endDate: ctx.result.valid ? s.endDate : '', isOff: (d) => ctx.hmap.has(d) };
}

function todayClassesCard(ctx) {
  const classes = ctx.state.classes;
  const wd = D.weekday(ctx.today);
  const head = `<div class="dash-todos-head"><h3>${t('tt.dashTitle', { label: D.dayName(wd) })}</h3>
    ${classes.length ? `<button type="button" class="btn btn-sm" data-tab="jadual">${t('tt.dashOpen')} →</button>` : ''}</div>`;
  let body;
  if (!classes.length) {
    body = `<div class="todo-empty-mini muted small">${t('tt.dashEmpty')}</div>
      <button type="button" class="btn btn-sm btn-pink" data-tab="jadual" style="margin-top:12px">${ICONS.clock} ${t('tt.dashSetup')}</button>`;
  } else {
    const list = todaysClasses(classes, ctx.now, classDayOpts(ctx));
    const off = classesOn(classes, wd).length ? offReason(ctx) : '';
    if (off) body = `<div class="notice">${off}</div>`;
    else if (!list.length) body = `<div class="todo-empty-mini muted small">${t('tt.dashNone')}</div>`;
    else {
      body = `<ul class="tt-today-list">${list.map((st) => `<li class="tt-today-row c-${st.cls.color} is-${st.status}">
          <span class="tt-today-time">${fmtTime(st.cls.start)}<small>${fmtTime(st.cls.end)}</small></span>
          <span class="tt-today-main"><b>${esc(st.cls.subject)}</b>${st.cls.code ? ` <span class="muted">${esc(st.cls.code)}</span>` : ''}${st.cls.room ? `<small>📍 ${esc(st.cls.room)}</small>` : ''}</span>
          ${statusBadge(st)}
        </li>`).join('')}</ul>`;
      if (list.every((x) => x.status === 'done')) body += `<p class="muted small" style="margin:10px 0 0;font-weight:800">${t('tt.dashAllDone')}</p>`;
    }
  }
  return `<section class="card tt-today" id="tt-today">${head}${body}</section>`;
}

/** Side-by-side lanes for overlapping classes on one day. */
function lanes(dayClasses) {
  const out = new Map();
  let cluster = [], clusterEnd = -1;
  const flush = () => {
    const ends = [];
    for (const c of cluster) {
      let lane = ends.findIndex((e) => e <= toMin(c.start));
      if (lane < 0) { lane = ends.length; ends.push(0); }
      ends[lane] = toMin(c.end);
      out.set(c.id, { lane });
    }
    for (const c of cluster) out.get(c.id).of = ends.length;
    cluster = [];
  };
  for (const c of dayClasses) {
    if (cluster.length && toMin(c.start) >= clusterEnd) flush();
    cluster.push(c);
    clusterEnd = Math.max(clusterEnd, toMin(c.end));
  }
  if (cluster.length) flush();
  return out;
}

function weekGrid(ctx) {
  const classes = ctx.state.classes;
  const days = shownDays(classes);
  const { from, to } = gridRange(classes);
  const STEP = 5; // minutes per grid row
  const rows = (to - from) / STEP;
  const todayWd = D.weekday(ctx.today);
  const row = (m) => 2 + Math.round((Math.min(Math.max(m, from), to) - from) / STEP);
  let html = `<div class="tt-corner"></div>`;
  days.forEach((d, i) => { html += `<div class="tt-dayhead ${d === todayWd ? 'is-today' : ''}" style="grid-column:${i + 2}">${D.dayShort(d)}</div>`; });
  for (let h = from; h < to; h += 60) html += `<div class="tt-hour" style="grid-row:${row(h)} / span ${60 / STEP}">${fmtTime(`${String(h / 60).padStart(2, '0')}:00`)}</div>`;
  days.forEach((d, i) => {
    html += `<div class="tt-col ${d === todayWd ? 'is-today' : ''}" style="grid-column:${i + 2};grid-row:2 / span ${rows}"></div>`;
    const list = classesOn(classes, d);
    const lane = lanes(list);
    for (const c of list) {
      const { lane: l, of } = lane.get(c.id);
      html += `<button type="button" class="tt-block c-${c.color}${toMin(c.end) - toMin(c.start) < 50 ? ' is-short' : ''}" data-tt-edit="${esc(c.id)}" aria-label="${esc(`${D.dayName(d)} ${fmtRange(c)} ${classTitle(c)}${c.room ? ', ' + c.room : ''}`)}"
        style="grid-column:${i + 2};grid-row:${row(toMin(c.start))} / ${row(toMin(c.end))};--lane:${l};--lanes:${of}">
        <b>${esc(c.code || c.subject)}</b><span>${fmtTime(c.start)}</span>${c.room ? `<span>📍 ${esc(c.room)}</span>` : ''}</button>`;
    }
  });
  return `<div class="tt-grid-wrap"><div class="tt-grid" style="--days:${days.length};--rows:${rows}">${html}</div></div>`;
}

export function timetableView(ctx) {
  const { state, ui } = ctx;
  const classes = state.classes;
  const todayWd = D.weekday(ctx.today);
  const sel = ui.ttDay === 'week' ? 'week' : Number.isInteger(ui.ttDay) ? ui.ttDay : todayWd;
  const days = shownDays(classes);
  const hero = `<section class="card todo-hero tt-hero">
      <div class="todo-hero-text">
        <h2>${t('tt.title')}</h2>
        <p>${t('tt.subtitle')}</p>
        ${classes.length ? `<p class="muted small" style="margin-top:6px">${t('tt.perWeek', { n: classes.length })}</p>` : ''}
      </div>
      <button type="button" class="btn btn-pink todo-add-btn" data-action="tt-add">${ICONS.plus} ${t('tt.add')}</button>
    </section>
    ${ctx.sync?.dbUpdate ? `<div class="notice error">${t('tt.dbNotice')}</div>` : ''}`;

  let board;
  if (!classes.length) {
    board = `<section class="card empty todo-empty">
      <div class="todo-empty-art" aria-hidden="true">${AVATAR}</div>
      <h3>${t('tt.emptyTitle')}</h3>
      <p>${t('tt.emptyText')}</p>
      <button type="button" class="btn btn-pink" data-action="tt-add">${ICONS.plus} ${t('tt.add')}</button>
    </section>`;
  } else {
    const chip = (d) => {
      const n = classesOn(classes, d).length;
      return `<button type="button" class="chip tt-chip ${d === todayWd ? 'is-today' : ''}" data-tt-day="${d}" aria-pressed="${sel === d}">${D.dayShort(d)}${n ? ` <small>${n}</small>` : ''}</button>`;
    };
    let content;
    if (sel === 'week') content = weekGrid(ctx);
    else {
      const list = classesOn(classes, sel);
      const isToday = sel === todayWd;
      const status = isToday ? new Map(todaysClasses(classes, ctx.now, classDayOpts(ctx)).map((x) => [x.cls.id, x])) : new Map();
      const off = isToday && list.length ? offReason(ctx) : '';
      content = `<div class="week-head"><h4>${D.dayName(sel)}${isToday ? ` · ${t('tt.today')}` : ''}</h4>${list.length ? `<span class="tag turq">${t('tt.count', { n: list.length })}</span>` : ''}</div>
        ${off ? `<div class="notice">${off}</div>` : ''}
        ${list.length ? `<div class="todo-list">${list.map((c) => classCard(c, off ? null : status.get(c.id))).join('')}</div>`
          : `<div class="todo-empty-mini muted small">${t('tt.noClass', { label: D.dayName(sel) })}</div>`}`;
    }
    board = `<section class="card tt-board">
      <div class="toolbar tt-days" role="group" aria-label="${t('tt.viewAria')}">${days.map(chip).join('')}<button type="button" class="chip" data-tt-day="week" aria-pressed="${sel === 'week'}">🗓️ ${t('tt.week')}</button></div>
      ${content}
    </section>`;
  }

  const rem = ctx.reminders;
  const permText = rem.perm === 'unsupported' ? t('rem.unsupported') : rem.perm === 'denied' ? t('rem.denied') : rem.perm === 'granted' ? t('rem.granted') : '';
  const datesOk = ctx.result.valid;
  const reminders = `<section class="card" id="reminder-card">
      <h3>🔔 ${t('rem.title')}</h3>
      <label class="switch" style="margin-bottom:12px"><input type="checkbox" data-action="rem-toggle" ${rem.on ? 'checked' : ''}> ${t('rem.switch')}</label>
      <div class="row">
        <div class="field"><label for="rem-before">${t('rem.before')}</label>
          <select class="input" id="rem-before" data-action="rem-before">${REMINDER_CHOICES.map((m) => `<option value="${m}" ${rem.before === m ? 'selected' : ''}>${t('rem.min', { n: m })}</option>`).join('')}</select></div>
        <div class="field" style="flex:0 0 auto"><button type="button" class="btn btn-sm" data-action="rem-test" ${rem.perm === 'unsupported' ? 'disabled' : ''}>🔔 ${t('rem.test')}</button></div>
      </div>
      ${permText && rem.on ? `<div class="notice ${rem.perm === 'granted' ? 'ok' : rem.perm === 'denied' ? 'error' : ''}" data-rem-status>${permText}</div>` : ''}
      <div class="tt-ics">
        <p class="small" style="margin:0 0 10px;font-weight:700">${t('rem.limit')}</p>
        <button type="button" class="btn btn-yellow btn-sm" data-action="tt-ics" ${datesOk && classes.length ? '' : 'disabled'}>📅 ${t('rem.ics')}</button>
        <p class="muted small" style="margin:10px 0 0;font-weight:700">${datesOk ? t('rem.icsHelp', { n: rem.before }) : t('rem.icsNeedDates')}</p>
      </div>
    </section>`;

  const photo = `<section class="card tt-photo" id="photo-card">
      <h3>🖼️ ${t('ph.title')}</h3>
      <p class="muted small" style="margin-top:0;font-weight:700">${t('ph.help')}</p>
      ${ctx.photoUrl ? `<button type="button" class="tt-photo-btn" data-action="photo-view" aria-label="${t('ph.view')}"><img src="${ctx.photoUrl}" alt="${t('ph.title')}" data-tt-photo></button>` : ''}
      <div class="toolbar" style="margin:12px 0 0">
        <label class="btn btn-sm ${ctx.photoUrl ? '' : 'btn-yellow'}">${ICONS.upload} ${ctx.photoUrl ? t('ph.replace') : t('ph.upload')}<input type="file" accept="image/*" data-action="photo-file" hidden></label>
        ${ctx.photoUrl ? `<button type="button" class="btn btn-sm" data-action="photo-remove">${ICONS.trash} ${t('ph.remove')}</button>` : ''}
      </div>
      <p class="muted small" style="margin:10px 0 0;font-weight:700">${t('ph.device')}</p>
    </section>`;

  return `<div class="view tt-view">
    ${hero}
    ${board}
    <div class="grid2">${reminders}${photo}</div>
  </div>`;
}

/** Add / edit class form (inside the shared modal). New classes can be created on several days at once. */
export function classFormHTML(c, ctx) {
  const isNew = !c;
  const wd = D.weekday(ctx.today);
  const v = c || { subject: '', code: '', kind: 'lecture', day: wd >= 1 && wd <= 5 ? wd : 1, start: '08:00', end: '10:00', room: '', lecturer: '', color: '' };
  const subjects = [...new Set(ctx.state.classes.map((x) => x.subject))];
  const opt = (list, cur, label) => list.map((x) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${label(x)}</option>`).join('');
  const dayField = isNew
    ? `<div class="field"><span class="label">${t('tt.fDay')} <span class="req">*</span></span>
        <div class="day-pills" data-days>${WEEK_ORDER.map((d) => `<label class="day-pill"><input type="checkbox" name="days" value="${d}" ${d === v.day ? 'checked' : ''}><span>${D.dayShort(d)}</span></label>`).join('')}</div>
        <span class="muted small" style="font-weight:700">${t('tt.alsoHelp')}</span></div>`
    : `<div class="field"><label for="cl-day">${t('tt.fDay')}</label><select class="input" id="cl-day" name="day">${opt(WEEK_ORDER, v.day, (d) => D.dayName(d))}</select></div>`;
  return `<form class="modal-body" data-class-form novalidate>
    <div class="field"><label for="cl-subject">${t('tt.fSubject')} <span class="req">*</span></label>
      <input class="input" id="cl-subject" name="subject" maxlength="100" required autofocus list="cl-subjects" placeholder="${t('tt.fSubjectPh')}" value="${esc(v.subject)}" autocomplete="off">
      <datalist id="cl-subjects">${subjects.map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist></div>
    <div class="row">
      <div class="field"><label for="cl-code">${t('tt.fCode')} <span class="muted small">${t('tt.optional')}</span></label><input class="input" id="cl-code" name="code" maxlength="30" placeholder="${t('tt.fCodePh')}" value="${esc(v.code)}" autocomplete="off"></div>
      <div class="field"><label for="cl-kind">${t('tt.fKind')}</label><select class="input" id="cl-kind" name="kind">${opt(CLASS_KINDS, v.kind, (k) => `${KIND_ICON[k]} ${t('tt.k.' + k)}`)}</select></div>
    </div>
    ${dayField}
    <div class="row">
      <div class="field"><label for="cl-start">${t('tt.fStart')} <span class="req">*</span></label><input class="input" type="time" id="cl-start" name="start" step="300" required value="${esc(v.start)}"></div>
      <div class="field"><label for="cl-end">${t('tt.fEnd')} <span class="req">*</span></label><input class="input" type="time" id="cl-end" name="end" step="300" required value="${esc(v.end)}"></div>
    </div>
    <div class="row">
      <div class="field"><label for="cl-room">${t('tt.fRoom')} <span class="muted small">${t('tt.optional')}</span></label><input class="input" id="cl-room" name="room" maxlength="100" placeholder="${t('tt.fRoomPh')}" value="${esc(v.room)}" autocomplete="off"></div>
      <div class="field"><label for="cl-lecturer">${t('tt.fLecturer')} <span class="muted small">${t('tt.optional')}</span></label><input class="input" id="cl-lecturer" name="lecturer" maxlength="100" placeholder="${t('tt.fLecturerPh')}" value="${esc(v.lecturer)}" autocomplete="off"></div>
    </div>
    <div class="field"><span class="label">${t('tt.fColor')}</span>
      <div class="swatches" role="radiogroup" aria-label="${t('tt.fColor')}">${CLASS_COLORS.map((col) => `<label class="swatch c-${col}"><input type="radio" name="color" value="${col}" ${col === v.color ? 'checked' : ''} aria-label="${col}"><span></span></label>`).join('')}</div></div>
    <div class="notice" data-overlap hidden></div>
    <div class="err-text" data-err role="alert"></div>
    <div class="modal-foot" style="padding:8px 0 0"><button type="button" class="btn btn-sm" data-close>${t('common.cancel')}</button><button type="submit" class="btn btn-sm btn-yellow">${ICONS.checkDark} ${t('tt.save')}</button></div>
  </form>`;
}

export { fmtRange, classTitle };
