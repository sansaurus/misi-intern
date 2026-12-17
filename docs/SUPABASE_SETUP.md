# Supabase setup (step by step)

Follow this guide once to turn on accounts and multi-device sync. It assumes you have never used Supabase before.

The app also works **without** Supabase. If you skip this guide, it runs in "this device only" mode, exactly like before.

You need:
- Node.js 18 or newer (`node -v` to check)
- This project folder (`misi-intern`)
- About 15 minutes

> ### Already set up before? Run the update (To-Do List + BM/EN language)
> If your Supabase project already works with the app, you only need **one** extra step:
> 1. Supabase → **SQL Editor** → **New query**.
> 2. Paste the whole file `supabase/migrations/20261217000000_todos_language.sql` and click **Run**.
>    If Supabase asks *"Run without RLS / Run and enable RLS"*, choose **Run and enable RLS** (the file turns RLS on itself, either choice is safe).
> 3. Done. It adds the `todos` table (with RLS) and a `language` column. It is safe to run more than once.
>
> Until you run it, everything else keeps syncing. New tasks are kept on each device (and the app shows *"Kemas kini pangkalan data diperlukan"*); they upload automatically once the file has been run.

---

## 1. Create a free Supabase account

1. Go to **https://supabase.com** and click **Start your project**.
2. Sign up with GitHub or with an email address and password.
3. If you used email, confirm it with the link Supabase sends you.
4. Create an **organization** when asked. Any name works (for example, your name). Choose the **Free** plan.

## 2. Create a Supabase project

1. On the dashboard click **New project**.
2. Fill in:
   - **Name**: `misi-intern` (any name)
   - **Database password**: click **Generate a password** and save it in a password manager. The app never needs it, but you need it if you ever connect to the database directly.
   - **Region**: **Southeast Asia (Singapore)**, the closest one to Malaysia.
3. Click **Create new project** and wait 1–2 minutes until the project is ready.

> Free projects are **paused after about a week with no activity**. If login stops working after a long break, open the Supabase dashboard and click **Restore project**.

## 3. Get the Project URL and the public (anon / publishable) key

1. In your project, click the **Connect** button at the top of the page, or open **Project Settings** (gear icon) → **API Keys**.
2. Copy two values:
   - **Project URL**: looks like `https://abcdefghijklmnop.supabase.co`. It is also under **Project Settings → Data API**.
   - **Public key**, either one of:
     - the **Publishable key** (`sb_publishable_...`), or
     - the **anon public** key (a long text starting with `eyJ...`), under the **Legacy API Keys** tab.

> ⚠️ **Never copy the `service_role` key or a secret key (`sb_secret_...`).** These keys skip all security rules. Anything in the website's code can be read by anyone who visits it. The public key is safe to put in a website because the database security rules (step 6) protect the data. The build script refuses a service_role or secret key if you paste one by mistake.

## 4. Configure the environment variables

1. In the project folder, copy the example file:
   ```bash
   cd intern-tracker
   cp .env.example .env
   ```
2. Open `.env` in a text editor and paste your values:
   ```
   SUPABASE_URL=https://abcdefghijklmnop.supabase.co
   SUPABASE_ANON_KEY=sb_publishable_xxxxxxxxxxxxxxxxxxxx
   ```
   No quotes and no spaces around `=`.
3. Install the dependencies (once) and build:
   ```bash
   npm install
   npm run build
   ```
   The build prints **`cloud sync: ON → https://abcdefghijklmnop.supabase.co`**. If it says **OFF**, check the `.env` file name and values.

`.env` is listed in `.gitignore`, so it is not uploaded to GitHub by accident.

The values are put into the built files in `dist/` at build time. After you change `.env`, run `npm run build` again (or `npm start` for development, which rebuilds on every save).

## 5. Create the database tables

1. In Supabase, open **SQL Editor** (left sidebar) → **New query**.
2. Open the file `supabase/migrations/20261216000000_internship_tracker.sql` from this project in a text editor. Select all, copy, and paste it into the SQL Editor.
3. Click **Run**. You should see *"Success. No rows returned"*.
3b. Do the same with the second file, `supabase/migrations/20261217000000_todos_language.sql` (To-Do List + language), and then the third, `supabase/migrations/20261218000000_student_timetable.sql` (intern/student choice + class timetable). Always run the files in this order. If you already ran the earlier ones, only run the new file.
   - Supabase may warn that the query contains destructive operations or changes permissions. That refers to the `revoke` lines, which **remove** access for logged-out visitors. Click **Run this query**.
   - If you get *"relation ... already exists"*, the script was already run. You don't need to run it again.
4. Open **Table Editor**. You should see 9 tables:

   | Table | Holds |
   |---|---|
   | `profiles` | student name, company name |
   | `internships` | start date, end date |
   | `user_settings` | state, weekend days, "count today" option, interface language (`ms` / `en`), intern or student (`user_type`) |
   | `daily_entries` | per-day checklist status (done / absent / leave) and note |
   | `custom_holidays` | holidays you added or edited |
   | `disabled_holidays` | official holidays you removed |
   | `todos` | your To-Do List: title, description, due date (optional), priority, category, done / not done |
| `classes` | students' class timetable: subject, code, type, day, start/end time, room, lecturer, colour |
   | `sync_cursor` | a change counter used to tell your other devices to refresh |

   Progress, remaining days and weeks are **not stored**. The app always recalculates them from the dates, so they can't go out of date. The official Malaysian holiday list is built into the app; only your own changes are stored.

## 6. Apply the Row Level Security (RLS) policies

The SQL file from step 5 already did this. Check it:

1. Open **Authentication** → **Policies** (or **Database** → **Policies**).
2. Every table should show **RLS enabled**, with these policies:
   - `own rows: select`, `own rows: insert`, `own rows: update`, `own rows: delete` on the eight data tables (including `todos` and `classes`)
   - only `own rows: select` on `sync_cursor` (the app can read it but never write it)

   Each policy says `(select auth.uid()) = user_id`: *a logged-in user can only see, add, change or delete rows that belong to their own account.*
3. Extra protection in the SQL:
   - A trigger replaces the `user_id` sent by the browser with the real logged-in user's id. A changed or fake id from the browser is ignored.
   - Rows can't be moved to another user.
   - Logged-out visitors (`anon`) have no access at all.

   Your friend can have their own account on the same app, but they can never read, edit or delete your internship data, your tasks or your timetable, and you can't touch theirs.

> If the dashboard ever shows a table with **"RLS disabled"** or *"Unrestricted"*, something went wrong. Run the SQL file again on a fresh project, or ask for help before using the app.

## 7. Configure email authentication

1. Open **Authentication** → **Sign In / Providers** (called **Providers** in some versions) → **Email**.
   - **Enable Email provider**: ON
   - **Confirm email**: ON (recommended; new users must click the link in their email before they can log in). If you turn it OFF, users are logged in straight after registering.
   - **Minimum password length**: `8` (the app also asks for at least 8 characters).
   - Click **Save**.
2. Open **Authentication** → **URL Configuration**:
   - **Site URL**: the address where your app runs.
     - While testing on your computer: `http://localhost:5173/`
     - After you publish it (step 9): your HTTPS address, e.g. `https://misi-intern.netlify.app/`
   - **Redirect URLs** → **Add URL**: add **every** address you use, e.g.
     - `http://localhost:5173/`
     - `https://misi-intern.netlify.app/`

   These are the pages that confirmation and password-reset links may open. A link to an address that isn't in the list goes to the Site URL instead.
3. **Email limits**: Supabase's built-in email sender only sends a few emails per hour and is meant for testing. That is fine for you and a few friends. If you hit *"Terlalu banyak cubaan"* (too many attempts), wait an hour. For more users, set up your own SMTP server (for example Resend, Brevo or Gmail SMTP) in **Authentication** → **Emails** → **SMTP Settings**.
4. Optional: change the confirmation email wording in **Authentication** → **Emails** → **Templates**.

## 8. Test registration and login

1. Start the app:
   ```bash
   npm start
   ```
   Open **http://localhost:5173** in your browser.
2. You see the login screen (**Log Masuk** / **Daftar**). Click **Daftar** (register).
3. Fill in:
   - **Student Name** and **Company / Organisation Name** (shown in the banner)
   - **Negeri Tempat Latihan** (the state of your internship). Public holidays follow this state, and so do the weekend days: Kedah, Kelantan and Terengganu use Friday–Saturday.
   - your email and a password of at least 8 characters (twice)

   Then click **Daftar Akaun**. You can change all of these later in **Tetapan**.
4. You see a message asking you to check your inbox. Open the email from Supabase and click the confirmation link. The app opens and logs you in.
   - The link opens the address set as Site URL / Redirect URL. If it opens a "page not found", fix step 7.2.
5. Enter your start and end dates. Your name, company and state are already filled in from registration. The banner updates right away, and the sync pill in the banner shows **☁️ Disegerak** (synced).
6. Check that the data is in the cloud: in Supabase **Table Editor** → `internships` you should see one row with your dates.
7. **Second device / browser**: open the app in another browser (or a private window) and log in with the same email and password. Your dates, names, checklist and notes appear.
8. **Logout**: **Tetapan** → **Akaun & Segerak Awan** → **Log Keluar**. The app returns to the login screen and removes the cached copy from that browser.
9. **Separate accounts**: register a second account (for example your friend's). It starts empty and can't see your data.
10. **Forgot password**: on the login screen click **Lupa kata laluan?**, enter your email, and open the reset link. The app asks for a new password.

### Existing data in this browser (migration)

If you used the app before accounts existed, your old data stays in the browser. After you log in for the first time:

- **Empty cloud account**: the app asks *"Pindahkan data sedia ada?"*. Choose to move your dates, progress, notes and names to the cloud, or start fresh.
- **The account already has different cloud data**: the app shows both summaries. It keeps the cloud data unless you choose to replace it **and** type `GANTI` to confirm. You can also download a backup of the browser data first.

The old browser copy is never deleted, and you're only asked once per account.

## 9. Publish the app over HTTPS (to use it on your phone)

The app must be served over **HTTPS** to sync between devices and to be installable as an app. Free options:

**Netlify Drop (easiest, no account setup in the terminal)**
1. Run `npm run build` (with your `.env` filled in).
2. Go to **https://app.netlify.com/drop** and drag the **`dist`** folder onto the page.
3. You get an address such as `https://random-name-123.netlify.app`. You can rename it in Site settings.
4. Add this address to **Site URL** and **Redirect URLs** in Supabase (step 7.2).

**Other hosts**: Vercel, Cloudflare Pages and GitHub Pages also work.
- Upload the contents of `dist/`.
- If the host builds the project for you, set:
  - build command: `npm run build`
  - output folder: `dist`
  - environment variables: `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the host's settings
- Never add the service_role key there.

### Install it like an app (PWA)
- **Android (Chrome)**: open the HTTPS address → menu ⋮ → **Install app** / **Add to Home screen**. You can also use the **Pasang Aplikasi** button in Tetapan.
- **iPhone / iPad (Safari)**: Share button → **Add to Home Screen**.
- **Windows / Mac / Linux (Chrome or Edge)**: click the install icon in the address bar.

The installed app opens full screen with the Misi Intern icon. The app screens still load without internet. Changes made offline are saved on the device and uploaded automatically when you're back online.

---

## Sync status pill

The pill under the banner shows the cloud status. Tap it to open the account card.

| Pill | Meaning |
|---|---|
| ☁️ Disegerak | Everything is saved in the cloud |
| ⏳ Menyegerak… | Uploading or downloading |
| 📴 Luar talian | No internet; changes are kept on this device and sent later ("N menunggu" = N changes waiting) |
| ⚠️ Ralat segerak | The server rejected a change or another error happened; tap for details and **Segerak Sekarang** to retry. If the account card says **Kemas kini pangkalan data diperlukan**, run the update SQL file (top of this guide) |
| 💾 Peranti ini sahaja | Not logged in; data stays only in this browser |

If you edit on two devices at the same time, the most recent change to the same item wins.

## Troubleshooting

| Problem | Fix |
|---|---|
| No login screen, only the old app | The build didn't find the keys. Check `.env`, run `npm run build` again, and look for `cloud sync: ON` |
| "E-mel atau kata laluan tidak betul." | Wrong email/password, or the account doesn't exist yet |
| "E-mel belum disahkan." | Click the confirmation link in your email (check spam) |
| Confirmation link opens the wrong page | Add the exact app address to **Redirect URLs** and **Site URL** (step 7.2) |
| "Terlalu banyak cubaan." | Supabase email rate limit. Wait an hour or set up custom SMTP (step 7.3) |
| Sync pill stays ⚠️ | Make sure the SQL in step 5 ran successfully and the project isn't paused |
| "Kemas kini pangkalan data diperlukan" / "Database update needed" | Run the newest SQL files you haven't run yet (`20261217000000_todos_language.sql`, `20261218000000_student_timetable.sql`) in the SQL Editor. Tasks, classes and the intern/student choice waiting on your devices upload by themselves afterwards |
| Classes don't appear on my other device | Run `20261218000000_student_timetable.sql` (step 5). The timetable photo is never synced: it stays on the device where you added it |
| Tasks don't appear on my other device | Same as above; also check both devices are logged in to the same account |
| Build says the key is a service_role / secret key | You copied the wrong key. Use the publishable or anon public key |

## For developers: local Supabase and automated tests

You can run a full Supabase stack on your own machine with Docker to test without the hosted project:

```bash
npx supabase start          # needs Docker; prints a local API URL and keys
npx supabase db reset       # applies supabase/migrations/*.sql
npx supabase status -o env  # shows the local URL and keys
```

Put the local `API_URL` and `ANON_KEY` into `.env`. Emails are caught by Mailpit at http://127.0.0.1:54324.

| Command | What it tests |
|---|---|
| `npm test` | Calculations, storage, name migration, sync diff logic, to-do logic, translations, "database not updated yet" fallback |
| `npm run test:e2e` | Original features in Chromium (start `npm start` first) |
| `npm run test:todo` | To-Do List and the BM / EN switch in Chromium, incl. phone / tablet / desktop sizes |
| `npm run test:student` | Student mode: timetable, clash warning, week grid, today's classes, reminders, semester break, .ics, photo, phone / tablet / desktop sizes |
| `npm run test:rls` | Security: two users, cross-user read/write/delete blocked, fake user ids ignored |
| `npm run test:cloud` | Full browser flow: register, confirm, login, sync between two devices (incl. tasks, language, student mode and classes), offline, migration, logout, PWA (needs `npm run preview` with a cloud build) |

`test:rls` and `test:cloud` need `SUPABASE_URL`, `SUPABASE_ANON_KEY` and, for creating test users, `SUPABASE_SERVICE_ROLE_KEY` in the **terminal environment**. Only do this against the **local** stack, never with your real project's service key, and never put that key in `.env`.
