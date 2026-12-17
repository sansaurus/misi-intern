-- =====================================================================
-- Misi Intern – update 3: Student (semester) mode + class timetable
--
-- Run this ONCE in the Supabase SQL Editor (after 20261217000000_todos_language.sql).
-- It is safe to run again: everything uses "if not exists" / "drop ... if exists".
--
--   * user_settings.user_type: 'intern' (internship) or 'student'
--     (college / university semester). NULL = never chosen (works as intern).
--   * classes: the user's weekly class timetable (subject, code, type, day,
--     start / end time, room, lecturer, colour).
--
-- Not stored here: the timetable photo (kept on the phone only) and the
-- reminder settings (each phone decides for itself).
--
-- Security: same rules as every other table – Row Level Security allows a
-- user to read / add / change / delete ONLY rows where user_id = auth.uid(),
-- and a trigger overwrites user_id with auth.uid(), so a user id sent by the
-- browser is never trusted. Logged-out (anon) users have no access.
-- =====================================================================

-- ---------- intern / student ----------
alter table public.user_settings
  add column if not exists user_type text;

alter table public.user_settings drop constraint if exists user_settings_user_type_check;
alter table public.user_settings
  add constraint user_settings_user_type_check check (user_type is null or user_type in ('intern', 'student'));

-- ---------- class timetable ----------
create table if not exists public.classes (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (char_length(id) between 1 and 40),
  subject      text not null check (char_length(btrim(subject)) between 1 and 100),
  code         text not null default '' check (char_length(code) <= 30),
  kind         text not null default 'lecture' check (kind in ('lecture', 'tutorial', 'lab', 'other')),
  day_of_week  smallint not null check (day_of_week between 0 and 6),      -- 0 = Sunday … 6 = Saturday
  start_time   text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time     text not null check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  room         text not null default '' check (char_length(room) <= 100),
  lecturer     text not null default '' check (char_length(lecturer) <= 100),
  color        text not null default 'teal' check (color in ('teal', 'yellow', 'pink', 'mint', 'cream', 'blush')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, id),
  constraint classes_end_after_start check (end_time > start_time)
);

create index if not exists classes_user_day_idx on public.classes (user_id, day_of_week);

-- owner + updated_at (never trust the client-supplied user id)
drop trigger if exists set_owner on public.classes;
create trigger set_owner before insert or update on public.classes
  for each row execute function public.tg_set_owner();

-- tell the user's other devices that something changed (Realtime)
drop trigger if exists bump_sync_cursor on public.classes;
create trigger bump_sync_cursor after insert or update or delete on public.classes
  for each row execute function public.tg_bump_sync_cursor();

-- ---------- Row Level Security ----------
alter table public.classes enable row level security;

drop policy if exists "own rows: select" on public.classes;
drop policy if exists "own rows: insert" on public.classes;
drop policy if exists "own rows: update" on public.classes;
drop policy if exists "own rows: delete" on public.classes;

create policy "own rows: select" on public.classes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.classes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.classes
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.classes
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.classes from anon;
grant select, insert, update, delete on public.classes to authenticated;

-- make the new table / column visible to the API straight away
notify pgrst, 'reload schema';
