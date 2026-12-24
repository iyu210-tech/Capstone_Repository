-- Friends: a declined request stays declined, and a person can be blocked.
--
-- Run once, after all the older files: Supabase -> SQL Editor -> paste this
-- file -> Run. Safe to re-run. It deletes nothing and changes no row. If one of
-- the older friends files is ever run again, run this one again after it.
--
-- Until now Decline deleted the request, so the same person could ask again at
-- once, as often as they liked. Now:
--   - decline_request() keeps the request with the status 'declined'. Only the
--     person who received it can do that. The person who asked still has the
--     row, so they can neither ask again nor take it back or change it. The
--     receiver no longer sees it and may ask that person themselves later,
--     which clears the decline;
--   - nobody can have more than 20 requests waiting;
--   - block_person() ends a friendship or a request with that person. After it
--     neither can ask the other, find the other in the search or see the
--     other's lanyard. Only the person who blocked can see the block and lift
--     it. For the other one it looks as if the account were gone.
-- A page from before this file goes on working; there Decline still deletes.

do $$
declare
  c record;
begin
  if to_regclass('public.friendships') is null then
    raise exception 'Run the older friends files first.';
  end if;

  for c in
    select conname from pg_constraint
    where conrelid = 'public.friendships'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%pending%'
  loop
    execute format('alter table public.friendships drop constraint %I', c.conname);
  end loop;

  alter table public.friendships
    add constraint friendships_status_check check (status in ('pending', 'accepted', 'declined'));
end $$;

create table if not exists public.friend_blocks (
  blocker    uuid not null references auth.users (id) on delete cascade,
  blocked    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create index if not exists friend_blocks_blocked on public.friend_blocks (blocked);

alter table public.friend_blocks enable row level security;

-- A block is made only by block_person() below.
revoke all on public.friend_blocks from anon;
revoke all on public.friend_blocks from authenticated;
grant select, delete on public.friend_blocks to authenticated;

drop policy if exists "own blocks" on public.friend_blocks;
create policy "own blocks" on public.friend_blocks
  for select to authenticated
  using ((select auth.uid()) = blocker);

drop policy if exists "lift own block" on public.friend_blocks;
create policy "lift own block" on public.friend_blocks
  for delete to authenticated
  using ((select auth.uid()) = blocker);

-- The rules on friendships, under their old names, so that running an older
-- file again adds none beside them.
drop policy if exists "see own friendships" on public.friendships;
create policy "see own friendships" on public.friendships
  for select to authenticated
  using (
    (select auth.uid()) = requester
    or ((select auth.uid()) = addressee and status <> 'declined')
  );

drop policy if exists "accept a request" on public.friendships;
create policy "accept a request" on public.friendships
  for update to authenticated
  using ((select auth.uid()) = addressee and status <> 'declined')
  with check ((select auth.uid()) = addressee and status = 'accepted');

drop policy if exists "end a friendship" on public.friendships;
create policy "end a friendship" on public.friendships
  for delete to authenticated
  using (status <> 'declined' and ((select auth.uid()) = requester or (select auth.uid()) = addressee));

-- Every new request passes here, also when many come in one call.
create or replace function public.check_friend_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- One at a time per person, or two calls at once could pass the limit.
  perform pg_advisory_xact_lock(hashtextextended(new.requester::text, 0));

  if exists (
    select 1 from public.friend_blocks b
    where (b.blocker = new.requester and b.blocked = new.addressee)
       or (b.blocker = new.addressee and b.blocked = new.requester)
  ) then
    -- The same answer as for an account that does not exist, so a block tells nothing.
    raise exception 'insert or update on table "friendships" violates foreign key constraint "friendships_addressee_fkey"'
      using errcode = '23503',
            detail = 'Key is not present in table "users".';
  end if;

  if new.status = 'pending'
     and not exists (
       select 1 from public.friendships f
       where f.requester = new.requester and f.addressee = new.addressee)
     and (
       select count(*) from public.friendships f
       where f.requester = new.requester and f.status = 'pending') >= 20
  then
    raise exception 'too many open requests';
  end if;

  -- Whoever declined somebody and now asks them has changed their mind.
  delete from public.friendships f
  where f.requester = new.addressee and f.addressee = new.requester and f.status = 'declined';

  return new;
end;
$$;

revoke all on function public.check_friend_request() from public;
revoke all on function public.check_friend_request() from anon;
revoke all on function public.check_friend_request() from authenticated;

drop trigger if exists check_friend_request on public.friendships;
create trigger check_friend_request
  before insert on public.friendships
  for each row execute function public.check_friend_request();

-- True when there was a request from this person to decline.
create or replace function public.decline_request(who uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.friendships
  set status = 'declined'
  where requester = who and addressee = auth.uid() and status = 'pending';
  return found;
end;
$$;

revoke all on function public.decline_request(uuid) from public;
revoke all on function public.decline_request(uuid) from anon;
grant execute on function public.decline_request(uuid) to authenticated;

-- Somebody who asked you, somebody you declined, or a friend. False for anybody else.
create or replace function public.block_person(who uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not exists (
    select 1 from public.friendships f
    where (f.requester = who and f.addressee = me)
       or (f.requester = me and f.addressee = who and f.status = 'accepted')
  ) then
    return false;
  end if;

  insert into public.friend_blocks (blocker, blocked) values (me, who)
  on conflict do nothing;

  delete from public.friendships f
  where (f.requester = who and f.addressee = me)
     or (f.requester = me and f.addressee = who);
  return true;
end;
$$;

revoke all on function public.block_person(uuid) from public;
revoke all on function public.block_person(uuid) from anon;
grant execute on function public.block_person(uuid) to authenticated;

-- The people you blocked, with the name and slime for the list.
create or replace function public.blocked_people()
returns table (user_id uuid, display_name text, sprite text)
language sql
stable
security definer
set search_path = public
as $$
  select b.blocked, coalesce(p.display_name, ''), coalesce(p.sprite, '')
  from public.friend_blocks b
  left join public.profiles p on p.user_id = b.blocked
  where b.blocker = auth.uid()
  order by b.created_at desc
  limit 200;
$$;

revoke all on function public.blocked_people() from public;
revoke all on function public.blocked_people() from anon;
grant execute on function public.blocked_people() to authenticated;

-- The search from 20261224100000_lanyard_can_be_saved.sql, without the people
-- you blocked and without those who blocked you.
create or replace function public.search_profiles(q text)
returns table (user_id uuid, display_name text, sprite text)
language sql
stable
security definer
set search_path = public
as $body$
  select p.user_id, p.display_name, p.sprite
  from public.profiles p
  where auth.uid() is not null
    and char_length(trim(normalize(regexp_replace(
      normalize(replace(replace(replace(coalesce(q, ''), '\', ''), '%', ''), '_', ''), NFD),
      '[\u0300-\u036f]', '', 'g'), NFC))) >= 2
    and p.user_id <> auth.uid()
    and char_length(trim(p.display_name)) > 0
    and not exists (
      select 1 from public.friend_blocks b
      where (b.blocker = auth.uid() and b.blocked = p.user_id)
         or (b.blocker = p.user_id and b.blocked = auth.uid())
    )
    and (
      select strpos(max(t.plain) filter (where t.side = 1), max(t.plain) filter (where t.side = 2))
      from (
        select s.side, replace(replace(replace(replace(translate(
          regexp_replace(normalize(lower(s.name), NFD), '[\u0300-\u036f]', '', 'g'),
          'łŁøØđĐðÐı', 'llooddddi'),
          'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'þ', 'th') as plain
        from (values (1, p.display_name), (2, trim(q))) as s(side, name)
      ) as t
    ) > 0
  order by p.display_name
  limit 12;
$body$;

revoke all on function public.search_profiles(text) from public;
revoke all on function public.search_profiles(text) from anon;
grant execute on function public.search_profiles(text) to authenticated;
