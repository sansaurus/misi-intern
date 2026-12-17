// Holiday logic: merges the built-in gazetted list for the chosen state with the
// user's own custom / imported holidays, minus any built-in ones they removed.
import { BUILTIN_HOLIDAYS } from './holidays-data.js';
import { isValidISO } from './dates.js';
import { t } from './i18n.js';

// Official weekly rest days per state (0 = Sun ... 6 = Sat).
// Johor moved to Saturday-Sunday from 1 Jan 2025.
export const STATES = [
  { code: 'JHR', name: 'Johor', weekend: [6, 0] },
  { code: 'KDH', name: 'Kedah', weekend: [5, 6] },
  { code: 'KTN', name: 'Kelantan', weekend: [5, 6] },
  { code: 'MLK', name: 'Melaka', weekend: [6, 0] },
  { code: 'NSN', name: 'Negeri Sembilan', weekend: [6, 0] },
  { code: 'PHG', name: 'Pahang', weekend: [6, 0] },
  { code: 'PRK', name: 'Perak', weekend: [6, 0] },
  { code: 'PLS', name: 'Perlis', weekend: [6, 0] },
  { code: 'PNG', name: 'Pulau Pinang', weekend: [6, 0] },
  { code: 'SBH', name: 'Sabah', weekend: [6, 0] },
  { code: 'SWK', name: 'Sarawak', weekend: [6, 0] },
  { code: 'SGR', name: 'Selangor', weekend: [6, 0] },
  { code: 'TRG', name: 'Terengganu', weekend: [5, 6] },
  { code: 'KUL', name: 'WP Kuala Lumpur', weekend: [6, 0] },
  { code: 'LBN', name: 'WP Labuan', weekend: [6, 0] },
  { code: 'PJY', name: 'WP Putrajaya', weekend: [6, 0] },
];

export function stateByCode(code) {
  return STATES.find((s) => s.code === code) || STATES[0];
}

export function builtinYears() {
  return Object.keys(BUILTIN_HOLIDAYS).map(Number).sort((a, b) => a - b);
}

export function builtinKey(date, name) {
  return `${date}|${name}`;
}

/** Built-in holidays for one state, optionally limited to some years. */
export function builtinForState(stateCode, years = null) {
  const out = [];
  for (const [year, rows] of Object.entries(BUILTIN_HOLIDAYS)) {
    if (years && !years.includes(+year)) continue;
    for (const [date, name, states] of rows) {
      if (states === 'ALL' || states.split(',').includes(stateCode)) {
        out.push({ key: builtinKey(date, name), date, name, source: 'builtin' });
      }
    }
  }
  return out;
}

/**
 * Every holiday that applies to the user, sorted by date.
 * cfg = { state, custom: [{id,date,name}], disabled: [builtinKey] }
 */
export function effectiveHolidays(cfg) {
  const disabled = new Set(cfg.disabled || []);
  const list = builtinForState(cfg.state).filter((h) => !disabled.has(h.key));
  for (const c of cfg.custom || []) {
    if (isValidISO(c.date)) list.push({ key: `custom:${c.id}`, id: c.id, date: c.date, name: c.name || 'Cuti', source: 'custom' });
  }
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
  return list;
}

/** Map date -> [names]. Several holidays on one date count as ONE day off. */
export function holidayMap(list) {
  const map = new Map();
  for (const h of list) {
    if (!map.has(h.date)) map.set(h.date, []);
    const names = map.get(h.date);
    if (!names.includes(h.name)) names.push(h.name);
  }
  return map;
}

/**
 * Parse holidays pasted/imported by the user.
 * Accepts JSON ([{date,name}] or [[date,name]]) or CSV / lines "YYYY-MM-DD,Name".
 * Returns { items, errors }.
 */
export function parseHolidayImport(text) {
  const items = [];
  const errors = [];
  const txt = (text || '').trim();
  if (!txt) return { items, errors: [t('imp.noData')] };
  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      let data = JSON.parse(txt);
      if (!Array.isArray(data)) data = data.holidays || [];
      data.forEach((row, i) => {
        const date = Array.isArray(row) ? row[0] : row.date;
        const name = Array.isArray(row) ? row[1] : row.name;
        if (isValidISO(date)) items.push({ date, name: String(name || t('hol.defaultName')).trim() });
        else errors.push(t('imp.badDate', { n: i + 1, v: date }));
      });
    } catch (e) {
      errors.push(t('imp.badJson', { msg: e.message }));
    }
    return { items, errors };
  }
  txt.split(/\r?\n/).forEach((line, i) => {
    const l = line.trim();
    if (!l || l.startsWith('#') || /^tarikh|^date/i.test(l)) return;
    const m = /^(\d{4}-\d{2}-\d{2})\s*[,;\t]\s*"?(.*?)"?\s*$/.exec(l);
    if (m && isValidISO(m[1])) items.push({ date: m[1], name: (m[2] || '').replace(/""/g, '"').replace(/^'(?=[=+\-@])/, '') || t('hol.defaultName') });
    else errors.push(t('imp.badLine', { n: i + 1, v: l.slice(0, 40) }));
  });
  return { items, errors };
}
