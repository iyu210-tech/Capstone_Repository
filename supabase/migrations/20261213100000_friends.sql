-- Friends, and the four scores a friend is allowed to see.
--
-- Run once: Supabase -> SQL Editor -> paste this file -> Run. Safe to re-run.
--
-- Search finds a lanyard by display name and returns only the name and the
-- sprite, and needs at least 2 letters. A pending request sees only the name
-- and sprite (request_cards in 20261219100000_friends_pending_private.sql);
-- the profile and the chart (progress_public) are readable only after the
-- request is accepted. Answers never leave
-- learner_state, which stays private to the owner.

create table if not exists public.friendships (
  requester  uuid not null references auth.users (id) on delete cascade,
  addressee  uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

create table if not exists public.progress_public (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  share      jsonb not null default '{}'::jsonb
             check (jsonb_typeof(share) = 'object' and pg_column_size(share) <= 2000),
  updated_at timestamptz not null default now()
);

alter table public.friendships enable row level security;
alter table public.progress_public enable row level security;

revoke all on public.friendships from anon;
revoke all on public.progress_public from anon;
-- Accepting a request changes only its status. Update on every column would
-- let the person accepting also rewrite requester and so befriend anyone,
-- so signed-in users may update the status column only. The revoke comes
-- first so that running this file again also removes a wider update grant.
revoke update on public.friendships from authenticated;
grant select, insert, delete on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;
grant select, insert, update, delete on public.progress_public to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'friendships' and policyname = 'see own friendships') then
    create policy "see own friendships" on public.friendships
      for select to authenticated
      using ((select auth.uid()) = requester or (select auth.uid()) = addressee);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'friendships' and policyname = 'send a request') then
    create policy "send a request" on public.friendships
      for insert to authenticated
      with check ((select auth.uid()) = requester and status = 'pending');
  end if;

  if not exists (select 1 from pg_policies where tablename = 'friendships' and policyname = 'accept a request') then
    create policy "accept a request" on public.friendships
      for update to authenticated
      using ((select auth.uid()) = addressee)
      with check ((select auth.uid()) = addressee and status = 'accepted');
  end if;

  if not exists (select 1 from pg_policies where tablename = 'friendships' and policyname = 'end a friendship') then
    create policy "end a friendship" on public.friendships
      for delete to authenticated
      using ((select auth.uid()) = requester or (select auth.uid()) = addressee);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'profiles' and policyname = 'connected profile') then
    create policy "connected profile" on public.profiles
      for select to authenticated
      using (
        exists (
          select 1 from public.friendships f
          where f.status = 'accepted'
            and (
              (f.requester = (select auth.uid()) and f.addressee = profiles.user_id)
              or
              (f.addressee = (select auth.uid()) and f.requester = profiles.user_id)
            )
        )
      );
  end if;

  if not exists (select 1 from pg_policies where tablename = 'progress_public' and policyname = 'own public progress') then
    create policy "own public progress" on public.progress_public
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'progress_public' and policyname = 'friend public progress') then
    create policy "friend public progress" on public.progress_public
      for select to authenticated
      using (
        exists (
          select 1 from public.friendships f
          where f.status = 'accepted'
            and (
              (f.requester = (select auth.uid()) and f.addressee = progress_public.user_id)
              or
              (f.addressee = (select auth.uid()) and f.requester = progress_public.user_id)
            )
        )
      );
  end if;
end $$;

create or replace function public.search_profiles(q text)
returns table (user_id uuid, display_name text, sprite text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, p.display_name, p.sprite
  from public.profiles p
  where auth.uid() is not null
    and char_length(trim(replace(replace(replace(coalesce(q, ''), '\', ''), '%', ''), '_', ''))) >= 2
    and p.user_id <> auth.uid()
    and char_length(trim(p.display_name)) > 0
    and p.display_name ilike '%' || trim(replace(replace(replace(coalesce(q, ''), '\', ''), '%', ''), '_', '')) || '%'
  order by p.display_name
  limit 12;
$$;

revoke all on function public.search_profiles(text) from public;
revoke all on function public.search_profiles(text) from anon;
grant execute on function public.search_profiles(text) to authenticated;
