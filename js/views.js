// View builders: turn app state + calculation results into HTML strings.
// No state is changed here; app.js wires the events.
import { ICONS, AVATAR, esc } from './ui.js';
import { MILESTONES, DAY_STATE_LABEL, STATUS } from './calc.js';
import { STATES, builtinYears } from './holidays.js';
import * as D from './dates.js';

export const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home' },
  { id: 'checklist', label: 'Checklist', icon: 'list' },
  { id: 'kalendar', label: 'Kalendar', icon: 'calendar' },
  { id: 'cuti', label: 'Cuti Umum', icon: 'flag' },
  { id: 'tetapan', label: 'Tetapan', icon: 'gear' },
];

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function weekendLabel(days) {
  const sorted = WEEK_ORDER.filter((d) => days.includes(d));
  if (!sorted.length) return 'Tiada hujung minggu';
  return 'Cuti ' + sorted.map((d) => D.DAYS_MS[d]).join(' & ');
}

/** "Ahmad" -> "AHMAD'S INTERNSHIP MISSION!" (CSS upper-cases it). */
export function missionTitle(name) {
  const n = String(name || '').trim();
  if (!n) return 'Internship Mission!';
  return `${n}${/s$/i.test(n) ? "'" : "'s"} Internship Mission!`;
}

const fmtNum = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/* ---------------- Header ---------------- */
export function heroView(ctx) {
  if (ctx.screen === 'auth' || ctx.screen === 'loading') return heroGateView(ctx);
  const { state, result, stateInfo, today } = ctx;
  const s = state.settings;
  const hasDates = result.valid;
  const meta = hasDates
    ? `${D.formatShort(s.startDate)} – ${D.formatShort(s.endDate)} • ${esc(stateInfo.name)} (${weekendLabel(s.weekendDays)})`
    : `Tetapkan tarikh mula &amp; tamat latihan untuk mula • ${esc(stateInfo.name)} (${weekendLabel(s.weekendDays)})`;
  return `<div class="hero-inner">
    <div class="hero-top">
      <div class="avatar">${AVATAR}</div>
      <div class="hero-text">
        <h1 id="hero-title">${esc(missionTitle(s.studentName))}</h1>
        <div class="company-pill" id="hero-company" ${s.company.trim() ? '' : 'hidden'}>${esc(s.company)}</div>
        <div class="hero-meta" id="hero-meta">${meta}</div>
        <div class="pill-row">
        ${hasDates ? `<div class="status-pill status-${result.status}" id="status-pill"><span class="status-dot"></span>${result.statusLabel}${result.status === STATUS.NOT_STARTED ? ` · ${result.daysUntilStart} hari lagi` : ''}</div>` : ''}
        ${syncPill(ctx.sync)}
        </div>
      </div>
    </div>
    <div class="hero-actions">
      <button type="button" class="btn btn-yellow" data-action="export-csv" ${hasDates ? '' : 'disabled'}>${ICONS.download} Eksport CSV</button>
      <button type="button" class="btn" data-action="reset">${ICONS.reset} Reset (${D.formatDayMonth(today)})</button>
    </div>
  </div>`;
}

/* Hero while logged out / loading: same banner, no actions. */
function heroGateView(ctx) {
  return `<div class="hero-inner">
    <div class="hero-top">
      <div class="avatar">${AVATAR}</div>
      <div class="hero-text">
        <h1 id="hero-title">Internship Mission!</h1>
        <div class="company-pill">Penjejak Latihan Industri</div>
        <div class="hero-meta">${ctx.screen === 'loading' ? 'Memuatkan data anda…' : 'Log masuk untuk menyegerak progres anda di semua peranti'}</div>
      </div>
    </div>
  </div>`;
}

const SYNC_LABEL = {
  synced: ['☁️', 'Disegerak'],
  syncing: ['⏳', 'Menyegerak…'],
  offline: ['📴', 'Luar talian'],
  error: ['⚠️', 'Ralat segerak'],
  local: ['💾', 'Peranti ini sahaja'],
};

/** Small cloud status pill (also updated in place by app.js). */
export function syncPill(sync) {
  if (!sync) return '';
  const [icon, label] = SYNC_LABEL[sync.status] || SYNC_LABEL.syncing;
  const extra = sync.pending && sync.status !== 'synced' ? ` · ${sync.pending} menunggu` : '';
  const title = sync.status === 'error' && sync.error ? sync.error : sync.lastSyncedAt ? `Terakhir disegerak ${sync.lastSyncedAt.toLocaleTimeString()}` : '';
  return `<button type="button" class="status-pill sync-pill sync-${sync.status}" id="sync-pill" data-action="sync-info" title="${esc(title)}"><span aria-hidden="true">${icon}</span> ${label}${extra}</button>`;
}

/* ---------------- Auth screens ---------------- */
export function authView(mode, opts = {}) {
  const { message = '', error = '', email = '', allowLocal = true } = opts;
  const tab = (id, label) => `<button type="button" class="chip" data-auth-mode="${id}" aria-pressed="${mode === id}">${label}</button>`;
  const emailField = (id) => `<div class="field"><label for="${id}">E-mel</label><input class="input" type="email" id="${id}" name="email" autocomplete="email" inputmode="email" required value="${esc(email)}"></div>`;
  let form = '';
  if (mode === 'login') {
    form = `<form data-form="login" novalidate>
      ${emailField('auth-email')}
      <div class="field"><label for="auth-password">Kata Laluan</label><input class="input" type="password" id="auth-password" name="password" autocomplete="current-password" required></div>
      <button type="submit" class="btn btn-yellow btn-block" data-submit>${ICONS.checkDark}<span>Log Masuk</span></button>
      <button type="button" class="linkish" data-auth-mode="forgot">Lupa kata laluan?</button>
    </form>`;
  } else if (mode === 'register') {
    form = `<form data-form="register" novalidate>
      <div class="field"><label for="auth-student">Student Name</label><input class="input" type="text" id="auth-student" name="studentName" autocomplete="name" maxlength="60" required placeholder="cth. Ahmad" value="${esc(opts.studentName || '')}"></div>
      <div class="field"><label for="auth-company">Company / Organisation Name</label><input class="input" type="text" id="auth-company" name="company" autocomplete="organization" maxlength="100" required placeholder="cth. ABC Technology Sdn. Bhd." value="${esc(opts.company || '')}"></div>
      <div class="field"><label for="auth-state">Negeri Tempat Latihan</label><select class="input" id="auth-state" name="stateCode" required>${STATES.map((st) => `<option value="${st.code}" ${st.code === (opts.stateCode || 'JHR') ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}</select>
        <span class="muted small" style="font-weight:700">Cuti umum dan hari hujung minggu ikut negeri ini. Boleh ditukar kemudian di Tetapan.</span></div>
      ${emailField('auth-email')}
      <div class="field"><label for="auth-password">Kata Laluan</label><input class="input" type="password" id="auth-password" name="password" autocomplete="new-password" minlength="8" required>
        <span class="muted small" style="font-weight:700">Sekurang-kurangnya 8 aksara.</span></div>
      <div class="field"><label for="auth-password2">Sahkan Kata Laluan</label><input class="input" type="password" id="auth-password2" name="password2" autocomplete="new-password" required></div>
      <button type="submit" class="btn btn-pink btn-block" data-submit>${ICONS.plus}<span>Daftar Akaun</span></button>
    </form>`;
  } else {
    form = `<form data-form="forgot" novalidate>
      <p class="muted small" style="margin-top:0;font-weight:700">Masukkan e-mel akaun anda. Kami akan hantar pautan untuk menetapkan kata laluan baharu.</p>
      ${emailField('auth-email')}
      <button type="submit" class="btn btn-turq btn-block" data-submit>${ICONS.download}<span>Hantar Pautan</span></button>
      <button type="button" class="linkish" data-auth-mode="login">← Kembali ke log masuk</button>
    </form>`;
  }
  return `<div class="view auth-wrap">
    <section class="card auth-card">
      <h3>${mode === 'register' ? 'Daftar Misi Baharu! ✨' : mode === 'forgot' ? 'Lupa Kata Laluan' : 'Selamat Kembali! 👋'}</h3>
      ${mode !== 'forgot' ? `<div class="toolbar">${tab('login', 'Log Masuk')}${tab('register', 'Daftar')}</div>` : ''}
      <div class="notice error" data-auth-error role="alert" ${error ? '' : 'hidden'}>${esc(error)}</div>
      <div class="notice ok" data-auth-msg role="status" ${message ? '' : 'hidden'}>${message}</div>
      ${form}
    </section>
    ${allowLocal ? `<section class="card auth-local">
      <h3>Guna tanpa akaun?</h3>
      <p class="muted small" style="margin-top:0;font-weight:700">Data hanya disimpan dalam pelayar ini dan tidak disegerak ke peranti lain. Anda boleh log masuk kemudian dan memindahkan data ke awan.</p>
      <button type="button" class="btn btn-sm" data-action="use-local">${ICONS.home} Teruskan tanpa akaun</button>
    </section>` : ''}
  </div>`;
}

export function loadingView(text = 'Memuatkan data awan…') {
  return `<div class="view"><section class="card empty"><div class="spinner" aria-hidden="true"></div><p>${esc(text)}</p></section></div>`;
}

export function tabsView(active) {
  return `<div class="tabs-inner">${TABS.map(
    (t) => `<button type="button" class="tab" data-tab="${t.id}" ${t.id === active ? 'aria-current="page"' : ''}>${ICONS[t.icon]}<span>${t.label}</span></button>`
  ).join('')}</div>`;
}

/* ---------------- Setup (when dates are missing / invalid) ---------------- */
export function setupView(ctx) {
  const s = ctx.state.settings;
  const errs = s.startDate || s.endDate ? ctx.result.errors : [];
  return `<section class="card setup view">
    <h3>Mula Misi! 🚀</h3>
    <div class="bubble">Hanya dua perkara diperlukan: <u>tarikh mula</u> dan <u>tarikh tamat</u> latihan industri. Semua yang lain dikira secara automatik.</div>
    ${datesForm(s, errs, 'setup')}
  </section>`;
}

function datesForm(s, errors, id) {
  return `<form id="${id}-form" data-form="dates" novalidate>
    <div class="row">
      <div class="field"><label for="${id}-start">Tarikh Mula</label>
        <input class="input" type="date" id="${id}-start" name="startDate" value="${esc(s.startDate)}" required></div>
      <div class="field"><label for="${id}-end">Tarikh Tamat</label>
        <input class="input" type="date" id="${id}-end" name="endDate" value="${esc(s.endDate)}" required></div>
    </div>
    <div class="err-text" data-errors>${errors.map(esc).join('<br>')}</div>
    <div class="muted small" data-preview style="margin:6px 0 14px;font-weight:700"></div>
    <button type="submit" class="btn btn-yellow">${ICONS.checkDark} Simpan Tarikh</button>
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
  const daysToNext = nextMs ? Math.max(0, Math.ceil((nextMs.pct / 100) * r.totalWorking) - r.completed) : 0;

  const todayEntry = r.days.find((d) => d.isToday);
  const upcomingHols = ctx.holidayList.filter((h) => h.date >= ctx.today).slice(0, 4);
  const holCount = r.holidaysOnWorkdays.length;

  return `<div class="view">
  <section class="card" aria-labelledby="prog-title">
    <div class="progress-head">
      <div><span class="label" id="prog-title">Progres Misi</span><div class="now">Sekarang: <span id="ms-now">${esc(MILESTONES[r.milestoneIndex].label)}</span>${nextMs ? ` · <span class="muted">${daysToNext} hari lagi ke ${esc(nextMs.label)}</span>` : ''}</div></div>
      <div class="big-pct"><span data-count="percent" data-dec="1">${r.percent.toFixed(1)}</span>%</div>
    </div>
    <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${r.percent}" aria-label="Progres latihan">
      <div class="fill ${r.percent <= 0 ? 'zero' : ''}" id="fill" data-pct="${r.percent}"></div>
      <div class="ticks"><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div>
      <div class="pct-label">${r.percent.toFixed(1)}%</div>
    </div>
    <div class="milestones">${ms}</div>
  </section>

  <section class="stats" aria-label="Statistik">
    <article class="stat yellow" id="card-baki-hari">
      <div class="stat-head"><div class="stat-label">Baki Hari</div><span class="badge black">Misi</span></div>
      <div class="stat-value"><span class="stat-num" data-count="remaining">${r.remaining}</span><span class="stat-unit">hari lagi</span></div>
      <div class="stat-sub">Tolak ${esc(weekendLabel(state.settings.weekendDays).replace('Cuti ', ''))} &amp; ${holCount} cuti umum</div>
    </article>
    <article class="stat" id="card-hari-selesai">
      <div class="stat-head"><div class="stat-label red">Hari Selesai</div><span class="check-box">${ICONS.check}</span></div>
      <div class="stat-value"><span class="stat-num red" data-count="completed">${r.completed}</span><span class="stat-unit">/ ${r.totalWorking} hari</span></div>
      <div class="stat-sub">Cuti Rehat / MC: ${r.leave} hari${r.missed ? `<small>Tidak hadir: ${r.missed} hari</small>` : ''}</div>
    </article>
    <article class="stat" id="card-baki-minggu">
      <div class="stat-head"><div class="stat-label turq">Baki Minggu</div><span class="badge turq">${esc(MILESTONES[Math.min(r.milestoneIndex + 1, 4)].label.replace('!', ''))}</span></div>
      <div class="stat-value"><span class="stat-num" data-count="weeks" data-dec="${Number.isInteger(r.workingWeeksRemaining) ? 0 : 1}">${fmtNum(r.workingWeeksRemaining)}</span><span class="stat-unit">minggu kerja</span></div>
      <div class="stat-sub">${weekLine(r)}<small>${r.calendarWeeksRemaining} minggu kalendar lagi · ${r.daysPerWeek} hari kerja/minggu</small></div>
    </article>
    <article class="stat pink" id="card-cuti-umum">
      <div class="stat-head"><div class="stat-label">Cuti Umum</div><span class="badge">${esc(stateInfo.name.replace('WP ', ''))}</span></div>
      <div class="stat-value"><span class="stat-num" data-count="hols">${holCount}</span><span class="stat-unit">hari cuti</span></div>
      <div class="stat-sub">${r.weekdaysCount} hari asal → ${r.totalWorking} hari bersih${r.holidaysOnWeekends.length ? `<small>+${r.holidaysOnWeekends.length} jatuh pada hujung minggu</small>` : ''}</div>
    </article>
  </section>

  <div class="grid2">
    <section class="card">
      <h3>Ringkasan Tempoh</h3>
      <dl class="kv">
        <dt>Tempoh kalendar</dt><dd>${r.calendarDays} hari</dd>
        <dt>Hujung minggu</dt><dd>− ${r.weekendCount} hari</dd>
        <dt>Hari asal (tanpa hujung minggu)</dt><dd>${r.weekdaysCount} hari</dd>
        <dt>Cuti umum (hari bekerja)</dt><dd>− ${holCount} hari</dd>
        <dt class="total">Hari bekerja bersih</dt><dd class="total">${r.totalWorking} hari</dd>
        <dt>Minggu kerja (÷${r.daysPerWeek})</dt><dd>${fmtNum(r.workingWeeksTotal)} minggu</dd>
        <dt>Minggu kalendar</dt><dd>${r.calendarWeeksTotal} minggu</dd>
        <dt>Baki hari kalendar</dt><dd>${r.calendarDaysLeft} hari</dd>
      </dl>
    </section>
    <section class="card">
      <h3>Hari Ini · ${D.formatShort(ctx.today)}</h3>
      ${todayCard(todayEntry, r, ctx)}
      <h3 style="margin-top:18px">Cuti Umum Akan Datang</h3>
      ${upcomingHols.length ? `<ul class="hol-list">${upcomingHols.map((h) => holItemSmall(h, D.parts(ctx.today).y)).join('')}</ul>` : '<div class="muted small">Tiada cuti umum akan datang dalam data.</div>'}
    </section>
  </div>
  </div>`;
}

function weekLine(r) {
  if (r.status === STATUS.NOT_STARTED) return `Belum mula · ${r.calendarWeeksTotal} minggu kalendar`;
  if (r.status === STATUS.COMPLETED) return `Tamat · ${r.calendarWeeksTotal} minggu kalendar`;
  return `Minggu ${r.currentWeek} daripada ${r.calendarWeeksTotal}`;
}

function todayCard(entry, r, ctx) {
  if (!entry) {
    if (r.status === STATUS.NOT_STARTED) return `<div class="notice">Latihan bermula pada <b>${D.formatLong(r.startDate)}</b> (${r.daysUntilStart} hari lagi). Semoga berjaya! 🎌</div>`;
    return `<div class="notice ok">Tahniah! Latihan industri telah tamat pada <b>${D.formatLong(r.endDate)}</b>. 🎉</div>`;
  }
  if (entry.type !== 'work') {
    const why = entry.type === 'holiday' ? `Cuti umum: <b>${esc(entry.holidayNames.join(', '))}</b>` : 'Hujung minggu – rehat!';
    return `<div class="notice">${why}</div><button type="button" class="btn btn-sm" data-open-day="${entry.date}">${ICONS.note} Nota hari ini</button>`;
  }
  const done = entry.state === 'done';
  return `<div class="day-row ${'state-' + entry.state}" data-open-day="${entry.date}" style="margin-bottom:12px">
      ${tickButton(entry, ctx)}
      <div class="d-main"><div class="d-title">${done ? 'Hari ini selesai!' : entry.state === 'leave' ? 'Cuti / MC hari ini' : 'Tanda hari ini selesai'}</div>
      <div class="d-sub">${ctx.state.settings.countToday ? 'Hari ini dikira automatik' : 'Auto dikira esok, atau tanda sekarang'}</div>
      ${entry.note ? `<div class="d-note">${esc(entry.note)}</div>` : ''}</div>
      <span class="tag ${tagTone(entry.state)}">${DAY_STATE_LABEL[entry.state]}</span>
    </div>`;
}

function holItemSmall(h, thisYear) {
  const p = D.parts(h.date);
  return `<li class="hol"><div class="hol-date"><b>${p.d}</b><small>${D.MONTHS_MS[p.m - 1]}</small></div>
    <div><div class="hol-name">${esc(h.name)}</div><div class="hol-meta"><span class="tag grey">${D.DAYS_MS[D.weekday(h.date)]}</span>${p.y !== thisYear ? `<span class="tag grey">${p.y}</span>` : ''}</div></div><span></span></li>`;
}

/* ---------------- Checklist ---------------- */
export function tickButton(d, ctx) {
  if (d.type !== 'work') return `<span class="tick blank"></span>`;
  const future = d.state === 'upcoming';
  const cls = d.state === 'done' ? 'on' : d.state === 'leave' ? 'leave' : d.state === 'missed' ? 'missed' : '';
  const icon = d.state === 'leave' ? ICONS.leave : d.state === 'missed' ? ICONS.x.replace('stroke="currentColor"', 'stroke="#fff"') : ICONS.checkDark;
  const label = future ? 'Belum tiba' : d.state === 'done' ? 'Tandakan belum selesai' : 'Tandakan selesai';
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
    let rows = list.filter((d) => {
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
      <div class="week-head"><h4>Minggu ${n} <span class="muted small">${D.formatDayMonth(list[0].date)} – ${D.formatDayMonth(list[list.length - 1].date)}</span></h4>
      <span class="tag ${done === work.length && work.length ? 'turq' : 'grey'}">${done}/${work.length} selesai</span></div>
      ${rows.map((d) => dayRow(d, ctx)).join('')}
    </section>`;
  }
  const chip = (id, label) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${f === id}">${label}</button>`;
  return `<div class="view">
    <h2 class="section-title">Checklist Harian <span class="tag turq">${r.completed}/${r.totalWorking} selesai</span></h2>
    <div class="notice ok">Hari bekerja yang telah berlalu ditanda <b>selesai secara automatik</b>. Klik kotak untuk tukar (selesai ↔ tidak hadir), atau klik baris untuk Cuti/MC &amp; nota. Semua perubahan disimpan automatik.</div>
    <div class="toolbar">
      ${chip('all', 'Semua')}${chip('week', 'Minggu Ini')}${chip('pending', 'Belum Selesai')}${chip('notes', 'Ada Nota')}${chip('manual', 'Ditanda Manual')}
      <label class="switch small" style="margin-left:auto"><input type="checkbox" data-action="toggle-weekends" ${ui.showWeekends ? 'checked' : ''}> Hujung minggu</label>
    </div>
    ${r.status === STATUS.IN_PROGRESS ? `<button type="button" class="btn btn-sm" data-action="jump-week" style="margin-bottom:16px">${ICONS.calendar} Pergi ke minggu ini</button>` : ''}
    ${shown ? html : '<div class="card empty">Tiada hari untuk penapis ini.</div>'}
  </div>`;
}

export function dayRow(d, ctx) {
  const wdName = D.DAYS_MS[d.weekday];
  if (d.type !== 'work') {
    const sub = d.type === 'holiday' ? esc(d.holidayNames.join(' / ')) : d.holidayNames ? `Hujung minggu · ${esc(d.holidayNames.join(' / '))}` : 'Hujung minggu';
    return `<div class="day-row off ${d.type} ${d.isToday ? 'is-today' : ''}" data-open-day="${d.date}" role="button" tabindex="0">
      <span class="tick blank"></span>
      <div class="d-main"><div class="d-title">${wdName}, ${D.formatShort(d.date)}</div><div class="d-sub">${sub}</div>${d.note ? `<div class="d-note">${esc(d.note)}</div>` : ''}</div>
      <span class="tag ${d.type === 'holiday' ? 'pink' : 'grey'}">${d.type === 'holiday' ? 'Cuti Umum' : 'Rehat'}</span></div>`;
  }
  return `<div class="day-row state-${d.state} ${d.isToday ? 'is-today' : ''}" data-open-day="${d.date}" role="button" tabindex="0">
    ${tickButton(d, ctx)}
    <div class="d-main"><div class="d-title">${wdName}, ${D.formatShort(d.date)}${d.isToday ? ' <span class="tag red">Hari Ini</span>' : ''}</div>
      ${d.note ? `<div class="d-note">${esc(d.note)}</div>` : `<div class="d-sub">${d.manual ? 'Ditanda manual' : d.state === 'done' ? 'Auto' : ''}</div>`}</div>
    <div class="d-side"><span class="tag ${tagTone(d.state)}">${DAY_STATE_LABEL[d.state]}</span></div>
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
      cells += `<div class="${cls}" title="${names ? esc(names.join(', ')) : 'Di luar tempoh latihan'}"><span>${day}</span></div>`;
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
    const title = `${D.formatLong(date)}${names ? ' · ' + names.join(', ') : ''}${e.type === 'work' ? ' · ' + DAY_STATE_LABEL[e.state] : ''}${e.note ? ' · Nota: ' + e.note : ''}`;
    cells += `<button type="button" class="${cls}" data-open-day="${date}" title="${esc(title)}" aria-label="${esc(title)}"><span>${day}</span>${e.note ? '<i class="dot"></i>' : ''}<span class="mark">${mark}</span></button>`;
  }
  const dows = WEEK_ORDER.map((d) => `<div class="cal-dow ${weekend.has(d) ? 'we' : ''}">${D.DAYS_MS_SHORT[d]}</div>`).join('');
  const minM = r.valid ? D.monthKey(r.startDate) : null;
  const maxM = r.valid ? D.monthKey(r.endDate) : null;
  return `<div class="view">
    <h2 class="section-title">Kalendar Latihan</h2>
    ${r.valid ? '' : '<div class="notice">Tetapkan tarikh latihan di Tetapan untuk melihat hari bekerja anda.</div>'}
    <section class="card">
      <div class="cal-head">
        <button type="button" class="icon-btn" data-cal="-1" aria-label="Bulan sebelum">${ICONS.left}</button>
        <h3 id="cal-title">${D.MONTHS_MS_LONG[m - 1]} ${y}</h3>
        <button type="button" class="icon-btn" data-cal="1" aria-label="Bulan seterusnya">${ICONS.right}</button>
      </div>
      <div class="cal-grid">${dows}${cells}</div>
      <div class="month-sum">
        ${r.valid ? `<span class="tag turq">${counts.done} selesai</span><span class="tag grey">${counts.work} hari bekerja</span>${counts.leave ? `<span class="tag yellow">${counts.leave} cuti/MC</span>` : ''}${counts.missed ? `<span class="tag red">${counts.missed} tidak hadir</span>` : ''}${counts.off ? `<span class="tag pink">${counts.off} cuti umum</span>` : ''}` : ''}
      </div>
      <div class="toolbar" style="margin:14px 0 0">
        <button type="button" class="btn btn-sm" data-cal="today">${ICONS.calendar} Bulan ini</button>
        ${minM ? `<button type="button" class="btn btn-sm" data-cal-go="${minM}">Mula</button><button type="button" class="btn btn-sm" data-cal-go="${maxM}">Tamat</button>` : ''}
      </div>
      <div class="legend">
        <span><i style="background:var(--turq)"></i>Selesai</span>
        <span><i style="background:var(--white)"></i>Akan datang</span>
        <span><i style="background:var(--pink)"></i>Cuti umum</span>
        <span><i style="background:repeating-linear-gradient(45deg,#EEF1F5 0 4px,#d5dae2 4px 8px)"></i>Hujung minggu</span>
        <span><i style="background:var(--yellow)"></i>Cuti/MC</span>
        <span><i style="border-color:var(--red)"></i>Tidak hadir</span>
        <span><i style="box-shadow:0 0 0 2px var(--red)"></i>Hari ini</span>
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
    const tags = [
      h.source === 'builtin' ? '<span class="tag grey">Rasmi</span>' : '<span class="tag turq">Tersuai</span>',
      `<span class="tag grey">${D.DAYS_MS[D.weekday(h.date)]}</span>`,
      weekend.has(D.weekday(h.date)) ? '<span class="tag yellow">Hujung minggu</span>' : '',
      inRange(h.date) ? '<span class="tag pink">Dalam tempoh latihan</span>' : '',
      h.disabled ? '<span class="tag red">Dibuang</span>' : '',
    ].join('');
    const actions = h.disabled
      ? `<button type="button" class="icon-btn" data-hol-restore="${esc(h.key)}" title="Pulihkan" aria-label="Pulihkan ${esc(h.name)}">${ICONS.undo}</button>`
      : `<button type="button" class="icon-btn" data-hol-edit="${esc(h.key)}" title="Edit" aria-label="Edit ${esc(h.name)}">${ICONS.edit}</button>
         <button type="button" class="icon-btn" data-hol-del="${esc(h.key)}" title="Padam" aria-label="Padam ${esc(h.name)}">${ICONS.trash}</button>`;
    return `${head}<li class="hol ${h.disabled ? 'disabled' : ''}"><div class="hol-date"><b>${p.d}</b><small>${D.MONTHS_MS[p.m - 1]}</small></div>
      <div><div class="hol-name">${esc(h.name)}</div><div class="hol-meta">${tags}</div></div>
      <div class="hol-actions">${actions}</div></li>`;
  }).join('');

  const yChip = (id, label) => `<button type="button" class="chip" data-hol-year="${id}" aria-pressed="${yearFilter === id}">${label}</button>`;
  return `<div class="view">
    <h2 class="section-title">Cuti Umum <span class="tag pink">${r.valid ? r.holidaysOnWorkdays.length + ' hari dalam tempoh' : ''}</span></h2>
    ${needYears.length ? `<div class="notice error">⚠️ Data cuti rasmi untuk tahun <b>${needYears.join(', ')}</b> belum tersedia dalam aplikasi. Tambah cuti secara manual atau import senarai tahun tersebut di bawah supaya pengiraan tepat.</div>` : ''}
    <div class="grid2">
      <section class="card">
        <h3>Negeri</h3>
        <div class="field"><label for="state-select">Pilih negeri anda</label>
          <select class="input" id="state-select" data-action="state">${STATES.map((st) => `<option value="${st.code}" ${st.code === s.state ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}</select></div>
        <p class="muted small" style="margin:0;font-weight:700">Cuti umum kebangsaan + cuti negeri + cuti ganti yang diwartakan (sumber: Jadual Hari Kelepasan Am, Bahagian Kabinet, Perlembagaan dan Perhubungan Antara Kerajaan, JPM). Data rasmi: ${years[0]}–${years[years.length - 1]}.</p>
      </section>
      <section class="card">
        <h3>Tambah Cuti Sendiri</h3>
        <form data-form="add-holiday" class="row" novalidate>
          <div class="field"><label for="hol-date">Tarikh</label><input class="input" type="date" id="hol-date" name="date" required></div>
          <div class="field"><label for="hol-name">Nama Cuti</label><input class="input" id="hol-name" name="name" maxlength="80" placeholder="cth: Cuti Peristiwa Syarikat" required></div>
          <button type="submit" class="btn btn-sm btn-yellow" style="margin-bottom:14px">${ICONS.plus} Tambah</button>
        </form>
        <div class="err-text" data-hol-error></div>
      </section>
    </div>
    <section class="card">
      <div class="toolbar">${r.valid ? yChip('range', 'Tempoh Latihan') : ''}${allYears.map((y) => yChip(String(y), String(y))).join('')}${yChip('all', 'Semua')}</div>
      ${items.length ? `<ul class="hol-list">${list}</ul>` : '<div class="empty">Tiada cuti umum untuk paparan ini.</div>'}
    </section>
    <section class="card">
      <h3>Kemas Kini Senarai Cuti (Tahun Lain)</h3>
      <p class="muted small" style="font-weight:700;margin-top:0">Apabila kerajaan mengumumkan jadual cuti tahun baharu, tampal senarai di sini (satu baris: <code>YYYY-MM-DD,Nama Cuti</code>) atau import fail .csv / .json. Tarikh yang sama tidak akan dikira dua kali.</p>
      <div class="field"><label for="import-text">Senarai cuti</label><textarea class="input" id="import-text" placeholder="2028-01-01,Tahun Baharu&#10;2028-01-26,Tahun Baharu Cina"></textarea></div>
      <div class="toolbar">
        <button type="button" class="btn btn-sm btn-yellow" data-action="import-holidays">${ICONS.upload} Import</button>
        <label class="btn btn-sm">${ICONS.upload} Pilih fail<input type="file" accept=".csv,.json,.txt,text/csv,application/json" data-action="import-file" hidden></label>
        <button type="button" class="btn btn-sm" data-action="export-holidays">${ICONS.download} Eksport senarai cuti</button>
        ${state.holidays.disabled.length ? `<button type="button" class="btn btn-sm" data-action="restore-all-hol">${ICONS.undo} Pulihkan semua cuti rasmi</button>` : ''}
      </div>
      <div class="small" data-import-result style="font-weight:700"></div>
    </section>
  </div>`;
}

/* ---------------- Settings ---------------- */
export function settingsView(ctx) {
  const { state, result: r } = ctx;
  const s = state.settings;
  const errs = s.startDate || s.endDate ? (r.valid ? [] : r.errors) : [];
  const dayPill = (d) => `<label class="day-pill"><input type="checkbox" name="weekend" value="${d}" ${s.weekendDays.includes(d) ? 'checked' : ''}><span>${D.DAYS_MS[d]}</span></label>`;
  const official = ctx.stateInfo.weekend;
  return `<div class="view">
    <h2 class="section-title">Tetapan</h2>
    <section class="card">
      <h3>Tarikh Latihan Industri</h3>
      ${datesForm(s, errs, 'settings')}
    </section>
    <div class="grid2">
      <section class="card">
        <h3>Hari Hujung Minggu</h3>
        <p class="muted small" style="margin-top:0;font-weight:700">Hari yang ditanda <b>tidak</b> dikira sebagai hari bekerja.</p>
        <div class="day-pills" data-form="weekend">${WEEK_ORDER.map(dayPill).join('')}</div>
        <div class="toolbar" style="margin:14px 0 0">
          <button type="button" class="btn btn-sm" data-action="weekend-default">Sabtu &amp; Ahad</button>
          <button type="button" class="btn btn-sm" data-action="weekend-state">Ikut ${esc(ctx.stateInfo.name)} (${WEEK_ORDER.filter((d) => official.includes(d)).map((d) => D.DAYS_MS[d]).join(' & ')})</button>
        </div>
      </section>
      <section class="card">
        <h3>Pilihan Kiraan</h3>
        <label class="switch" style="margin-bottom:12px"><input type="checkbox" data-action="count-today" ${s.countToday ? 'checked' : ''}> Kira hari ini sebagai selesai secara automatik</label>
        <p class="muted small" style="margin:0;font-weight:700">Jika dimatikan, hari ini dikira selesai bermula esok (atau tanda sendiri di Checklist).</p>
      </section>
    </div>
    <section class="card">
      <h3>Maklumat Pelajar</h3>
      <form data-form="labels" class="row" novalidate>
        <div class="field"><label for="student-input">Student Name</label><input class="input" id="student-input" name="studentName" maxlength="60" autocomplete="name" placeholder="Kasukabe" value="${esc(s.studentName)}"></div>
        <div class="field"><label for="company-input">Company / Organisation Name</label><input class="input" id="company-input" name="company" maxlength="100" autocomplete="organization" placeholder="Tadika Futaba" value="${esc(s.company)}"></div>
      </form>
      <p class="muted small" style="margin:0;font-weight:700">Banner dikemas kini serta-merta dan disimpan automatik. Reset Progres tidak memadam maklumat ini.</p>
    </section>
    <section class="card">
      <h3>Data &amp; Sandaran</h3>
      <div class="toolbar">
        <button type="button" class="btn btn-sm btn-yellow" data-action="export-csv" ${r.valid ? '' : 'disabled'}>${ICONS.download} Eksport CSV</button>
        <button type="button" class="btn btn-sm" data-action="copy-csv" ${r.valid ? '' : 'disabled'}>${ICONS.copy} Salin CSV</button>
        <button type="button" class="btn btn-sm" data-action="backup">${ICONS.download} Sandaran (.json)</button>
        <label class="btn btn-sm">${ICONS.upload} Pulih sandaran<input type="file" accept=".json,application/json" data-action="restore" hidden></label>
      </div>
      <p class="muted small" style="font-weight:700">${ctx.mode === 'cloud' ? 'Data disimpan di awan (Supabase) dan disalin ke pelayar ini untuk kegunaan luar talian.' : 'Data disimpan dalam pelayar ini sahaja (localStorage). Buat sandaran sebelum menukar telefon / pelayar, atau log masuk untuk segerak ke awan.'}</p>
      <div class="toolbar" style="margin-top:14px">
        <button type="button" class="btn btn-sm btn-pink" data-action="reset-progress">${ICONS.reset} Reset Progres</button>
        <button type="button" class="btn btn-sm btn-red" data-action="reset-all">${ICONS.trash} Reset Penuh</button>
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
      <h3>Akaun &amp; Segerak Awan</h3>
      <dl class="kv">
        <dt>Log masuk sebagai</dt><dd style="overflow-wrap:anywhere" data-account-email>${esc(ctx.email)}</dd>
        <dt>Status</dt><dd data-sync-text>${esc((SYNC_LABEL[sy.status] || SYNC_LABEL.syncing)[1])}${sy.pending ? ` (${sy.pending} menunggu)` : ''}</dd>
        <dt>Segerak langsung</dt><dd>${sy.realtime ? 'Aktif' : 'Semak setiap minit'}</dd>
      </dl>
      <div class="toolbar" style="margin-top:14px">
        <button type="button" class="btn btn-sm btn-turq" data-action="sync-now">${ICONS.reset} Segerak Sekarang</button>
        <button type="button" class="btn btn-sm" data-action="logout">${ICONS.x} Log Keluar</button>
      </div>
    </section>`;
  }
  if (ctx.cloudEnabled) {
    return `<section class="card" id="account-card">
      <h3>Akaun &amp; Segerak Awan</h3>
      <p class="muted small" style="margin-top:0;font-weight:700">Anda sedang guna mod <b>peranti ini sahaja</b>. Log masuk atau daftar untuk menyimpan data di awan dan guna di telefon, tablet dan komputer lain. Data sedia ada boleh dipindahkan selepas log masuk.</p>
      <button type="button" class="btn btn-sm btn-yellow" data-action="go-login">${ICONS.upload} Log Masuk / Daftar</button>
    </section>`;
  }
  return `<section class="card" id="account-card">
    <h3>Akaun &amp; Segerak Awan</h3>
    <p class="muted small" style="margin:0;font-weight:700">Segerak awan belum dikonfigurasi untuk laman ini (tetapkan SUPABASE_URL dan SUPABASE_ANON_KEY – lihat README). Data disimpan dalam pelayar ini.</p>
  </section>`;
}

function installCard(ctx) {
  if (ctx.standalone) return '';
  return `<section class="card" id="install-card">
    <h3>Pasang di Skrin Utama</h3>
    ${ctx.canInstall ? `<button type="button" class="btn btn-sm btn-pink" data-action="install">${ICONS.download} Pasang Aplikasi</button>` : ''}
    <p class="muted small" style="font-weight:700;margin-bottom:0">${ctx.canInstall ? 'Atau: ' : ''}<b>Android (Chrome):</b> menu ⋮ → <i>Tambah ke skrin utama</i> / <i>Pasang aplikasi</i>. <b>iPhone / iPad (Safari):</b> butang Kongsi → <i>Add to Home Screen</i>. <b>Komputer (Chrome/Edge):</b> ikon pasang di bar alamat.</p>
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
    opts = `<div class="label" style="margin-bottom:8px">Status hari</div>
      <div class="opt-grid">
        ${o('auto', elapsed ? '⚙️ Auto (Selesai)' : '⚙️ Auto')}
        ${o('done', '✔ Selesai', !canDone)}
        ${o('undone', '✖ Tidak Hadir', !elapsed)}
        ${o('leave', '💛 Cuti Rehat / MC')}
      </div>
      <p class="muted small" style="margin:-4px 0 14px;font-weight:700">Status semasa: <b data-cur-state>${DAY_STATE_LABEL[entry.state]}</b>${!canDone ? ' · Hari akan datang hanya boleh ditanda Cuti/MC (dirancang).' : ''}</p>`;
  }
  const typeLine = entry.type === 'holiday' ? `🎌 Cuti umum: <b>${esc(names.join(' / '))}</b>` : entry.type === 'weekend' ? `Hujung minggu${names ? ` · ${esc(names.join(' / '))}` : ''}` : 'Hari bekerja';
  return `<div class="modal-body">
    <div class="notice ${entry.type === 'work' ? 'ok' : ''}" style="margin-bottom:14px">${typeLine}</div>
    ${opts}
    <div class="field"><label for="day-note">Nota hari ini</label>
      <textarea class="input" id="day-note" maxlength="1000" placeholder="Apa yang dibuat / dipelajari hari ini?">${esc(rec.note || '')}</textarea>
      <div class="save-hint" data-save-hint></div></div>
  </div>
  <div class="modal-foot"><button type="button" class="btn btn-sm btn-yellow" data-close>Siap</button></div>`;
}
