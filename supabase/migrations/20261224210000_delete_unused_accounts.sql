-- Deletes accounts that nobody has used for 12 months, once a day.
--
-- Run once, after all the older files: Supabase -> SQL Editor -> paste this
-- file -> Run. Safe to re-run: it never plans the job twice. Running it deletes
-- nothing by itself; the job does, every night from then on.
--
-- BEFORE you run it: this only counts how many accounts would be deleted today.
-- Copy it without the dashes.
--
--   select count(*) from (
--     select life.id
--     from (
--       select id, coalesce(greatest(created_at, last_sign_in_at, updated_at), 'infinity') as at from auth.users
--       union all select user_id, coalesce(greatest(created_at, updated_at, refreshed_at at time zone 'utc'), 'infinity') from auth.sessions
--       union all select user_id::uuid, coalesce(greatest(created_at, updated_at), 'infinity') from auth.refresh_tokens
--       union all select u.id, coalesce(a.created_at, 'infinity') from auth.audit_log_entries a join auth.users u on u.id::text = a.payload->>'actor_id'
--       union all select user_id, updated_at from public.learner_state
--       union all select user_id, updated_at from public.progress_public
--       union all select user_id, greatest(created_at, updated_at) from public.profiles
--       union all select user_id, updated_at from public.topic_progress
--       union all select user_id, created_at from public.saved_setups
--       union all select requester, created_at from public.friendships
--       union all select blocker, created_at from public.friend_blocks
--     ) as life
--     where life.id is not null
--     group by life.id
--     having max(life.at) < now() - interval '12 months'
--   ) as unused;
--
-- What counts as use is the latest of: the account was made or changed, a
-- sign-in, a session that was renewed (a browser that stays signed in does that
-- by itself while the site is open), a line in the log of sign-ins (signing out
-- takes the session away, the log still knows the day), progress saved, the
-- numbers for friends or a lanyard saved, a topic mark, a saved simulation, a
-- friend request sent, a person blocked. In doubt the account stays: a user or a
-- session without any time and a time in the future both keep it, and if one of
-- the tables cannot be read as a whole, the job stops with an error and deletes
-- nothing.
--
-- With the login goes everything that belongs to it, the same as when a student
-- dissolves the account: every table points to auth.users with "on delete
-- cascade". Friends keep their own things; only the connection goes.

do $$
declare
  t text;
begin
  foreach t in array array['learner_state', 'progress_public', 'profiles', 'topic_progress',
                           'saved_setups', 'friendships', 'friend_blocks'] loop
    if to_regclass('public.' || t) is null then
      raise exception 'Run the older files first: the table % is missing.', t;
    end if;
  end loop;
end $$;

-- "row_security = off" does not open anything: a role that may not see every
-- row gets an error, where it would otherwise take unseen rows for no use.
create or replace function public.unused_accounts()
returns setof uuid
language sql
stable
set search_path = ''
set row_security = off
as $$
  select life.id
  from (
    select id, coalesce(greatest(created_at, last_sign_in_at, updated_at), 'infinity') as at from auth.users
    union all select user_id, coalesce(greatest(created_at, updated_at, refreshed_at at time zone 'utc'), 'infinity') from auth.sessions
    union all select user_id::uuid, coalesce(greatest(created_at, updated_at), 'infinity') from auth.refresh_tokens
    union all select u.id, coalesce(a.created_at, 'infinity') from auth.audit_log_entries a join auth.users u on u.id::text = a.payload->>'actor_id'
    union all select user_id, updated_at from public.learner_state
    union all select user_id, updated_at from public.progress_public
    union all select user_id, greatest(created_at, updated_at) from public.profiles
    union all select user_id, updated_at from public.topic_progress
    union all select user_id, created_at from public.saved_setups
    union all select requester, created_at from public.friendships
    union all select blocker, created_at from public.friend_blocks
  ) as life
  where life.id is not null
  group by life.id
  having max(life.at) < now() - interval '12 months';
$$;

-- Returns how many accounts it deleted.
create or replace function public.delete_unused_accounts()
returns integer
language plpgsql
set search_path = ''
set row_security = off
as $$
declare
  n integer;
begin
  delete from auth.users where id in (select public.unused_accounts());
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Only the owner of the database runs them, nobody through the web address.
-- They also run with the rights of whoever calls them, not with more.
revoke all on function public.unused_accounts() from public, anon, authenticated, service_role;
revoke all on function public.delete_unused_accounts() from public, anon, authenticated, service_role;

-- The daily plan, at 03:17 UTC. A plan of the same name from an earlier run goes first.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform set_config('slimeib.plan', 'NOT planned. Switch on pg_cron under Database -> Extensions, then run this file again.', false);
  else
    perform cron.unschedule(jobid) from cron.job where jobname = 'delete-unused-accounts';
    perform cron.schedule('delete-unused-accounts', '17 3 * * *', 'select public.delete_unused_accounts()');
    perform set_config('slimeib.plan', 'planned, every day at 03:17 UTC', false);
  end if;
  raise notice 'Daily job: %', current_setting('slimeib.plan');
exception when others then
  perform set_config('slimeib.plan', 'NOT planned: ' || sqlerrm, false);
  raise notice 'Daily job: %', current_setting('slimeib.plan');
end $$;

-- The SQL Editor shows no notices, so the same stands in the result.
select current_setting('slimeib.plan') as daily_job,
       (select count(*) from public.unused_accounts()) as accounts_the_next_run_deletes;
