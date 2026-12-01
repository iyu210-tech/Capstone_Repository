-- Profile and the account's slime dish.
--
-- Run once: Supabase -> SQL Editor -> paste this file -> Run. Safe to re-run.
--
-- docs/account.js reads and writes these. The publishable key is public, so
-- every policy pins the row to auth.uid(). Deleting the login is a definer
-- function because the browser key cannot touch auth.users itself.

create table if not exists public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  note         text not null default '' check (char_length(note) <= 280),
  exam_session text not null default '' check (char_length(exam_session) <= 40),
  subjects     text[] not null default '{}'::text[]
               check (subjects <@ array['math', 'physics', 'chemistry']::text[]),
  -- 32×32 slime, one hex digit per pixel. Empty until the student paints one.
  sprite       text not null default ''
               check (sprite = '' or (char_length(sprite) = 1024 and sprite ~ '^[0-9a-f]{1024}$')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- The whole slimeib progress blob for one account. The cap stops the public
-- key being used as free file storage.
create table if not exists public.learner_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  payload    jsonb not null default '{}'::jsonb
             check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 1500000),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.learner_state enable row level security;

revoke all on public.profiles from anon;
revoke all on public.learner_state from anon;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.learner_state to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'profiles' and policyname = 'own profile') then
    create policy "own profile" on public.profiles
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'learner_state' and policyname = 'own learner state') then
    create policy "own learner state" on public.learner_state
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;
end $$;

-- A student may delete their own login. Cascades wipe the profile and the dish.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_own_account() from public;
revoke all on function public.delete_own_account() from anon;
grant execute on function public.delete_own_account() to authenticated;
