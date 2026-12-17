// Small UI toolkit: icons, escaping, modal dialogs, toast, file download.
import { t } from './i18n.js';

const P = (d) => `<path d="${d}"/>`;
const svg = (inner, extra = '') =>
  `<svg ${extra} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`; // extra first: duplicate attributes keep the first value

export const ICONS = {
  download: svg(P('M12 4v11') + P('M7 10l5 5 5-5') + P('M5 20h14')),
  reset: svg(P('M3 12a9 9 0 0 1 15.5-6.3L21 8') + P('M21 3v5h-5') + P('M21 12a9 9 0 0 1-15.5 6.3L3 16') + P('M3 21v-5h5')),
  check: svg(P('M5 12.5l4.5 4.5L19 7.5'), 'stroke="#fff" stroke-width="3.4"'),
  checkDark: svg(P('M5 12.5l4.5 4.5L19 7.5'), 'stroke-width="3.4"'),
  x: svg(P('M6 6l12 12') + P('M18 6L6 18'), 'stroke-width="3.2"'),
  home: svg(P('M3 11l9-7 9 7') + P('M5 10v10h14V10') + P('M10 20v-6h4v6')),
  list: svg(P('M9 6h12') + P('M9 12h12') + P('M9 18h12') + P('M3.5 6l1.5 1.5L7.5 5') + P('M3.5 12l1.5 1.5L7.5 11') + P('M3.5 18l1.5 1.5L7.5 17')),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="3"/>' + P('M3 10h18') + P('M8 3v4') + P('M16 3v4')),
  flag: svg(P('M5 21V4') + P('M5 4h11l-2 4 2 4H5')),
  gear: svg('<circle cx="12" cy="12" r="3.2"/>' + P('M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1')),
  edit: svg(P('M4 20h4L19 9l-4-4L4 16v4z') + P('M13.5 6.5l4 4')),
  trash: svg(P('M4 7h16') + P('M9 7V4h6v3') + P('M6 7l1 13h10l1-13')),
  plus: svg(P('M12 5v14') + P('M5 12h14')),
  clipboard: svg('<rect x="5" y="4" width="14" height="17" rx="2.5"/>' + P('M9 4.5V3h6v1.5') + P('M8.5 11l1.6 1.6 3-3') + P('M8.5 16.5h7')),
  search: svg('<circle cx="11" cy="11" r="6.5"/>' + P('M16 16l4.5 4.5')),
  sort: svg(P('M7 4v16') + P('M3.5 16.5L7 20l3.5-3.5') + P('M13 7h8') + P('M13 12h6') + P('M13 17h4')),
  broom: svg(P('M14 4l6 6') + P('M17 7l-7.5 7.5') + P('M9.5 14.5L4 20h7l3-3')),
  undo: svg(P('M9 14L4 9l5-5') + P('M4 9h10a6 6 0 0 1 0 12h-3')),
  left: svg(P('M15 5l-7 7 7 7'), 'stroke-width="3"'),
  right: svg(P('M9 5l7 7-7 7'), 'stroke-width="3"'),
  upload: svg(P('M12 20V9') + P('M7 14l5-5 5 5') + P('M5 4h14')),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/>' + P('M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3')),
  note: svg(P('M5 4h14v12l-4 4H5z') + P('M15 20v-4h4') + P('M9 9h6M9 13h4')),
  clock: svg('<circle cx="12" cy="12" r="8.5"/>' + P('M12 7.5V12l3 2')),
  leave: svg(P('M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z')),
};

/**
 * Original cartoon avatar: a cheerful chibi intern kid (drawn for this app).
 */
export const AVATAR = `<svg viewBox="0 0 64 64" aria-label="Avatar intern" role="img">
  <path d="M14 58c1-9 8-14 18-14s17 5 18 14z" fill="#F47BAA" stroke="#24242C" stroke-width="2.6" stroke-linejoin="round"/>
  <path d="M26 45l6 6 6-6" fill="#fff" stroke="#24242C" stroke-width="2.2" stroke-linejoin="round"/>
  <ellipse cx="32" cy="29" rx="18" ry="16.5" fill="#FFE2C6" stroke="#24242C" stroke-width="2.6"/>
  <path d="M14.5 27c-1-11 7-17 17.5-17s18.5 6 17.5 17c-3-4-6-6-9-6.5 1 2 1 3.5 0 5-2.5-3-6-5-9-5.2-3 .5-7 2.5-9.5 6-.8-2-.4-4 .8-5.8C19.8 21 17 23.5 14.5 27z" fill="#24242C"/>
  <ellipse cx="25" cy="31" rx="3.6" ry="4.6" fill="#24242C"/>
  <ellipse cx="39" cy="31" rx="3.6" ry="4.6" fill="#24242C"/>
  <circle cx="26.3" cy="29.2" r="1.4" fill="#fff"/><circle cx="40.3" cy="29.2" r="1.4" fill="#fff"/>
  <ellipse cx="19.5" cy="37" rx="3.2" ry="2" fill="#F47BAA" opacity=".85"/>
  <ellipse cx="44.5" cy="37" rx="3.2" ry="2" fill="#F47BAA" opacity=".85"/>
  <path d="M28.5 38.5q3.5 4 7 0" fill="#F47BAA" stroke="#24242C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

let toastTimer;
export function toast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/**
 * Open the shared <dialog>. `build(body)` receives the dialog element after the
 * HTML is injected so callers can wire events. Returns a promise resolved with
 * the value passed to close(value).
 */
export function openModal({ title, tone = '', html, onMount }) {
  const dlg = document.getElementById('modal');
  if (dlg.open) dlg.close();
  dlg.innerHTML = `
    <div class="modal-head ${tone}"><h3>${title}</h3>
      <button type="button" class="icon-btn" data-close aria-label="${t('common.close')}">${ICONS.x}</button></div>
    ${html}`;
  return new Promise((resolve) => {
    let result;
    const close = (value) => { result = value; dlg.close(); };
    dlg.onclose = () => { dlg.onclose = null; resolve(result); };
    dlg.onclick = (e) => {
      if (e.target === dlg) close(undefined); // backdrop click
      if (e.target.closest('[data-close]')) close(undefined);
    };
    if (onMount) onMount(dlg, close);
    dlg.showModal();
  });
}

/** Styled replacement for window.confirm(). Resolves true/false. */
export function confirmDialog({ title, message, confirmText = t('common.yes'), danger = false, requireText = '' }) {
  return openModal({
    title,
    tone: danger ? 'red' : '',
    html: `<div class="modal-body"><p style="margin:0 0 12px;font-weight:700;line-height:1.5">${message}</p>
      ${requireText ? `<div class="field"><label for="confirm-text">${t('common.typeToConfirm', { text: esc(requireText) })}</label><input id="confirm-text" class="input" autocomplete="off"></div>` : ''}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-sm" data-close>${t('common.cancel')}</button>
        <button type="button" class="btn btn-sm ${danger ? 'btn-red' : 'btn-yellow'}" data-ok ${requireText ? 'disabled' : ''}>${confirmText}</button>
      </div>`,
    onMount(dlg, close) {
      const ok = dlg.querySelector('[data-ok]');
      ok.addEventListener('click', () => close(true));
      const inp = dlg.querySelector('#confirm-text');
      if (inp) inp.addEventListener('input', () => { ok.disabled = inp.value.trim().toUpperCase() !== requireText.toUpperCase(); });
    },
  }).then((v) => v === true);
}

export function downloadFile(filename, content, mime = 'text/plain') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** Animate a number from its previous value to a new one. */
export function countUp(el, from, to, decimals = 0) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || from === to) { el.textContent = to.toFixed(decimals); return; }
  const t0 = performance.now();
  const dur = 700;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = (from + (to - from) * e).toFixed(decimals);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
