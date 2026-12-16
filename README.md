# Misi Intern – Penjejak Progres & Checklist Latihan Industri

An internship progress tracker in a manga sticker style (red / yellow / pink / turquoise, thick black borders, offset shadows).
You enter **only the start and end dates**. The app works out everything else. Data is saved in the browser and, optionally, synced to your Supabase account across devices.

![Dashboard](assets/screenshot-dashboard.png)

## Run it

```bash
npm install          # once
npm start            # http://localhost:5173  (rebuilds on save)
```

`npm run build` writes the site to **`dist/`** (upload this folder to any HTTPS host) and a single-file copy, **`dist/misi-intern.html`**.

```bash
npm test             # unit tests (calculations, storage, sync, to-do list, translations)
npm run test:e2e     # browser tests in Chromium (start `npm start` first)
npm run test:todo    # To-Do List + BM/EN switch in Chromium (start `npm start` first)
```

Tip: add `?today=2027-03-01` to the URL to preview how the app will look on another date.

## Accounts & multi-device sync (Supabase)

With a free [Supabase](https://supabase.com) project the app gets:
- email/password registration, login, logout and password reset
- your data saved in the cloud and restored on any device you log in on
- live updates between devices, and offline editing that syncs later
- a sync status pill in the banner

Each account can only see its own data. Row Level Security on every table enforces this in the database itself.

**👉 Setup, step by step: [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)**

Short version:
1. Create a project.
2. Run `supabase/migrations/20261216000000_internship_tracker.sql` in the SQL Editor, then `supabase/migrations/20261217000000_todos_language.sql` (To-Do List + language). **Existing projects only need the second file.**
3. Copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the public anon/publishable key, **never** the service_role key).
4. Run `npm run build`.

Without `.env` the app works exactly as before, saving to this browser only. When cloud is on, the login screen has a **"Teruskan tanpa akaun"** (continue without an account) option.

Data from the old browser-only version is offered for migration after the first login. Cloud data is never overwritten without confirmation.

The app is also a **PWA**: once it is served over HTTPS, it can be installed on Android, iOS and desktop, and its screens open offline.

## Sections

| Section | What it does |
|---|---|
| **Dashboard** | Progress bar with 5 milestones (Mula Lapor Diri → Shiro → Chocobi → Kapten → Action Kamen!), 4 stat cards (Baki Hari, Hari Selesai, Baki Minggu, Cuti Umum), duration summary, today's day, upcoming holidays |
| **Checklist** | Working days grouped by week. Past days are ticked **automatically**. Tap a box to override (done ↔ absent). Tap a row for Cuti/MC and notes. Filters: this week / not done / has notes / marked by hand |
| **Kalendar** | Month view: done, upcoming, public holidays, weekends, Cuti/MC, absent, today, and a dot for notes |
| **Cuti Umum** | Pick a state (default Johor). Official national, state and replacement (cuti ganti) holidays. Add, edit, delete and restore holidays. Import a list for a new year (CSV/JSON) |
| **Senarai Tugasan / To-Do List** | Your own tasks: title, description, optional due date, priority (Rendah/Sederhana/Tinggi), category. Stats (total, completed, pending, overdue), sections (overdue, today, upcoming, no date, completed), filters, search by title, sort (due date, priority, newest, A–Z), edit, delete with confirmation, clear completed. Tasks without a due date are never overdue |
| **Tetapan** | Start/end dates (validated, with a live preview), weekend days, count today, Student Name / Company (shown in the banner), account & sync, install app, CSV export, JSON backup/restore, Reset Progress / Full Reset |

## Bahasa Melayu / English

Switch with the **BM | EN** button in the banner (also on the login page) or in **Tetapan → Bahasa / Language**. The whole interface changes, including dates, holiday names, CSV headings, dialogs and errors. Your own text (names, company, notes, task titles and descriptions) is never translated. The choice is saved on the device and in your account, so it follows you to other devices and after logout/login. Bahasa Melayu is the default. Switching never changes any data or calculation.

All interface text is in `js/i18n.js` (one `[BM, EN]` pair per key); `npm test` checks that every key used in the code exists in both languages.

## How the calculations work (`js/calc.js`)

- **Calendar duration**: every date from start to end, inclusive.
- **Base days ("hari asal")**: calendar days minus the configured weekend days.
- **Net working days**: base days minus public holidays that fall on a working day. A date with several holidays counts **once**.
- **Days completed**: working days **before today**, unless you mark one by hand (*Tidak Hadir* or *Cuti/MC*). Today counts once you tick it, or automatically if *Kira hari ini* is on. Future dates are never counted.
- **Days remaining**: working days from today to the end date (planned Cuti/MC excluded).
  `completed + remaining + Cuti/MC + absent = net working days`.
- **Progress %** = completed ÷ net working days. It is rounded down, so it never shows 100% before the last day.
- **Weeks remaining** = remaining working days ÷ working days per week (e.g. 81 ÷ 5 = 16.2 working weeks). Calendar weeks (Monday to Sunday) are shown separately ("Minggu 3 daripada 20").
- **Status**: Belum Mula (not started) / Sedang Berjalan (in progress) / Tamat (completed).
- All dates are `YYYY-MM-DD` strings computed on UTC day numbers. That keeps them safe from timezone and DST shifts, and handles leap years and month lengths correctly. "Today" is your device's local date, and the app updates itself after midnight.

## Public holidays

`js/holidays-data.js` holds the **gazetted** dates for **2024–2027** for all 16 states and federal territories, replacement holidays included. They come from the official *Jadual Hari Kelepasan Am* (JPM, kabinet.gov.my `HKA_<year>.pdf`) through the open-source [`holidays`](https://pypi.org/project/holidays/) dataset.

When the government publishes a new year's list, either:
1. **In the app**: go to Cuti Umum → *Kemas Kini Senarai Cuti* and paste lines like `2028-01-01,Tahun Baharu`, or import a .csv/.json file. Duplicates are skipped. Or
2. **Regenerate the built-in data** (it refuses years that only have estimated dates):
   ```bash
   python3 -m venv .venv && .venv/bin/pip install --upgrade holidays
   .venv/bin/python scripts/generate_holidays.py 2025 2026 2027 2028
   npm run build
   ```

If your internship includes a year with no built-in data, the Cuti Umum page shows a warning.

## Project layout

```
index.html            page shell
css/style.css         all styling (design tokens in :root)
js/dates.js           pure date helpers (timezone-safe)
js/calc.js            calculation engine + CSV builder (no DOM)
js/holidays.js        state list, holiday merging/dedupe, import parser
js/holidays-data.js   official holiday dataset (generated)
js/holidays-names-en.js  English names of the official holidays (generated)
js/i18n.js            BM / EN interface text, language switch helpers
js/todos.js           To-Do List logic: sections, stats, filters, search, sort (no DOM)
js/store.js           local cache load/save/reset, v1 → v2 data migration
js/cloud.js           Supabase client + auth (sign up / in / out / reset)
js/sync.js            cloud sync engine (diff, offline queue, realtime)
js/views.js           HTML builders for each section, auth screens
js/ui.js              icons, avatar, dialogs, toast, download helpers
js/app.js             controller: state, rendering, events, auth & migration flow
public/               PWA manifest, service worker, app icons
supabase/migrations/  database tables + RLS policies (SQL)
docs/                 Supabase setup guide
tests/                unit, RLS security and browser end-to-end tests
scripts/              build (reads .env), dev server, icons, holiday data generator
```
