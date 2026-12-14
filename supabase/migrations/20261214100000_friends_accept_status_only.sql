-- Accepting a friend request may change only its status.
--
-- Run once, after 20261213100000_friends.sql: Supabase -> SQL Editor -> paste
-- this file -> Run. Safe to re-run. The earlier friends.sql granted update on
-- every column; the current one grants update on status only, the same as
-- this file, so running either file again keeps the fix.
--
-- The "accept a request" policy checks that you received the request and that
-- the new status is 'accepted'. With update allowed on every column, the same
-- update could also rewrite requester, so anyone could make themselves a
-- friend of a user who never said yes. Signed-in users keep update on the
-- status column only, which is all the Friends page changes.

revoke update on public.friendships from authenticated;
grant update (status) on public.friendships to authenticated;
