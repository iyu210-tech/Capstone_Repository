-- A pending friend request shows only the other person's name and slime.
--
-- Run once, after 20261214100000_friends_accept_status_only.sql: Supabase ->
-- SQL Editor -> paste this file -> Run. Safe to re-run.
--
-- Until now the "connected profile" rule let a pending request read the whole
-- profile (goal, exam session, subjects) before the other person said yes,
-- and search_profiles listed up to 12 names for an empty search. Now:
--   - the full profile is readable only once a request is accepted;
--   - request_cards() returns just the name and slime for people you have a
--     request with, so the Requests and Waiting lists still show who it is;
--   - search needs at least 2 letters, as the Friends page already asks.

drop policy if exists "connected profile" on public.profiles;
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

create or replace function public.request_cards(ids uuid[])
returns table (user_id uuid, display_name text, sprite text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, p.display_name, p.sprite
  from public.profiles p
  where auth.uid() is not null
    and p.user_id = any (coalesce(ids, '{}'::uuid[]))
    and exists (
      select 1 from public.friendships f
      where (f.requester = auth.uid() and f.addressee = p.user_id)
         or (f.addressee = auth.uid() and f.requester = p.user_id)
    )
  limit 200;
$$;

revoke all on function public.request_cards(uuid[]) from public;
revoke all on function public.request_cards(uuid[]) from anon;
grant execute on function public.request_cards(uuid[]) to authenticated;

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
