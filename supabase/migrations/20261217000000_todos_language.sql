-- =====================================================================
-- Misi Intern – update 2: To-Do List + interface language (BM / EN)
--
-- Run this ONCE in the Supabase SQL Editor (after 20261216000000_internship_tracker.sql).
-- It is safe to run again: everything uses "if not exists" / "drop ... if exists".
--
--   * todos: the user's own task list (title, description, due date,
--     priority, category, done / not done).
--   * user_settings.language: 'ms' (Bahasa Melayu) or 'en' (English).
--     NULL = never chosen (the app then uses Bahasa Melayu).
--
-- Security: same rules as every other table – Row Level Security allows a
-- user to read / add / change / delete ONLY rows where user_id = auth.uid(),
-- and a trigger overwrites user_id with auth.uid(), so a user id sent by the
-- browser is never trusted. Logged-out (anon) users have no access.
-- =====================================================================

-- ---------- language preference ----------
alter table public.user_settings
  add column if not exists language text;

alter table public.user_settings drop constraint if exists user_settings_language_check;
alter table public.user_settings
  add constraint user_settings_language_check check (language is null or language in ('ms', 'en'));

-- ---------- to-do list ----------
create table if not exists public.todos (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (char_length(id) between 1 and 40),
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  description  text not null default '' check (char_length(description) <= 2000),
  due_date     date,                                   -- NULL = no due date (never overdue)
  priority     text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  category     text not null default 'other' check (category in ('work', 'personal', 'assignment', 'meeting', 'other')),
  is_completed boolean not null default false,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists todos_user_due_idx on public.todos (user_id, due_date);

-- owner + updated_at (never trust the client-supplied user id)
drop trigger if exists set_owner on public.todos;
create trigger set_owner before insert or update on public.todos
  for each row execute function public.tg_set_owner();

-- tell the user's other devices that something changed (Realtime)
drop trigger if exists bump_sync_cursor on public.todos;
create trigger bump_sync_cursor after insert or update or delete on public.todos
  for each row execute function public.tg_bump_sync_cursor();

-- ---------- Row Level Security ----------
alter table public.todos enable row level security;

drop policy if exists "own rows: select" on public.todos;
drop policy if exists "own rows: insert" on public.todos;
drop policy if exists "own rows: update" on public.todos;
drop policy if exists "own rows: delete" on public.todos;

create policy "own rows: select" on public.todos
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.todos
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.todos
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.todos
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.todos from anon;
grant select, insert, update, delete on public.todos to authenticated;

-- make the new table / column visible to the API straight away
notify pgrst, 'reload schema';
