-- =====================================================================
-- Misi Intern – Internship Progress Tracker: database schema + security
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run.
-- Safe to run once on a new project.
-- =====================================================================
--
-- Design
--   * One row per user in profiles / internships / user_settings (user_id is the
--     primary key, so duplicates are impossible).
--   * daily_entries: one row per user per date holding BOTH the checklist status
--     and the note (primary key (user_id, day) prevents duplicates).
--   * The official Malaysian holiday list ships with the app; only the user's own
--     changes are stored: custom_holidays (added/edited) and disabled_holidays
--     (official holidays the user removed).
--   * Progress numbers are NOT stored: they are always recalculated from the
--     dates, so they can never go stale or disagree between devices.
--   * sync_cursor: one tiny row per user bumped by triggers on every change.
--     Devices listen to it via Realtime to know when to refresh.
--
-- Security
--   * Row Level Security on every table: a user can only select / insert /
--     update / delete rows where user_id = auth.uid().
--   * A trigger overwrites user_id with auth.uid() on every insert/update, so a
--     user id sent by the browser is never trusted.
--   * The anon (logged-out) role has no access at all.
-- =====================================================================

-- ---------- helper: force owner + timestamp ----------
create or replace function public.tg_set_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  new.user_id := auth.uid();           -- never trust the client-supplied id
  if tg_op = 'UPDATE' and old.user_id <> new.user_id then
    raise exception 'Cannot change owner' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------- tables ----------
create table if not exists public.profiles (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  student_name text not null default 'Kasukabe'      check (char_length(student_name) <= 60),
  company_name text not null default 'Tadika Futaba' check (char_length(company_name) <= 100),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.internships (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  start_date date,
  end_date   date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint internships_dates_order check (start_date is null or end_date is null or end_date >= start_date),
  constraint internships_max_length check (start_date is null or end_date is null or end_date - start_date <= 1100)
);

create table if not exists public.user_settings (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  state_code   text not null default 'JHR'
               check (state_code in ('JHR','KDH','KTN','MLK','NSN','PHG','PRK','PLS','PNG','SBH','SWK','SGR','TRG','KUL','LBN','PJY')),
  weekend_days smallint[] not null default '{6,0}'
               check (weekend_days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(weekend_days) < 7),
  count_today  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.daily_entries (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day        date not null,
  status     text check (status in ('done', 'undone', 'leave')),   -- null = automatic
  note       text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.custom_holidays (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (char_length(id) between 1 and 40),
  holiday_date date not null,
  name         text not null check (char_length(name) between 1 and 100),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.disabled_holidays (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  holiday_key text not null check (char_length(holiday_key) between 1 and 200),  -- "YYYY-MM-DD|Name"
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, holiday_key)
);

create table if not exists public.sync_cursor (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  version    bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- owner triggers ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','internships','user_settings','daily_entries','custom_holidays','disabled_holidays'] loop
    execute format('drop trigger if exists set_owner on public.%I', t);
    execute format('create trigger set_owner before insert or update on public.%I for each row execute function public.tg_set_owner()', t);
  end loop;
end $$;

-- ---------- change cursor (for Realtime multi-device refresh) ----------
create or replace function public.tg_bump_sync_cursor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := coalesce(new.user_id, old.user_id);
begin
  -- Only ever touches the cursor of the row's (already RLS-checked) owner.
  insert into public.sync_cursor as c (user_id, version, updated_at)
  values (uid, 1, now())
  on conflict (user_id) do update set version = c.version + 1, updated_at = now();
  return null;
exception
  when foreign_key_violation then
    return null;  -- the account itself is being deleted (cascade): nothing to sync
end;
$$;
revoke all on function public.tg_bump_sync_cursor() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','internships','user_settings','daily_entries','custom_holidays','disabled_holidays'] loop
    execute format('drop trigger if exists bump_sync_cursor on public.%I', t);
    execute format('create trigger bump_sync_cursor after insert or update or delete on public.%I for each row execute function public.tg_bump_sync_cursor()', t);
  end loop;
end $$;

-- ---------- Row Level Security ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','internships','user_settings','daily_entries','custom_holidays','disabled_holidays'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows: select" on public.%I', t);
    execute format('drop policy if exists "own rows: insert" on public.%I', t);
    execute format('drop policy if exists "own rows: update" on public.%I', t);
    execute format('drop policy if exists "own rows: delete" on public.%I', t);
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- sync_cursor: users may only READ their own cursor (the trigger writes it).
alter table public.sync_cursor enable row level security;
drop policy if exists "own cursor: select" on public.sync_cursor;
create policy "own cursor: select" on public.sync_cursor for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.sync_cursor from anon, authenticated;
grant select on public.sync_cursor to authenticated;

-- ---------- Realtime: only the cursor table is broadcast ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sync_cursor') then
    alter publication supabase_realtime add table public.sync_cursor;
  end if;
end $$;
