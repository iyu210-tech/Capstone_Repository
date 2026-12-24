-- Lets a painted lanyard be saved, and lets the friend search find every name.
--
-- Run once, after the older files: Supabase -> SQL Editor -> paste this file ->
-- Run. Safe to re-run. It deletes nothing and changes no row.
--
-- The rule on profiles.sprite asked for "1024 times a hex digit" as {1024}.
-- Postgres allows at most 255 there, so every save with a painted slime failed
-- with "invalid repetition count". The same rule is written another way here:
-- 1024 signs, and none that is not a hex digit. "not valid" means that rows
-- already stored are left as they are; every new save is checked.

alter table public.profiles
  add column if not exists sprite text not null default '';

do $$
declare
  c record;
begin
  -- Whatever the old rule is called, it goes.
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and (conname = 'profiles_sprite_check' or pg_get_constraintdef(oid) like '%{1024}%')
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;

  alter table public.profiles
    add constraint profiles_sprite_check
    check (sprite = '' or (char_length(sprite) = 1024 and sprite !~ '[^0-9a-f]'))
    not valid;
end $$;

-- The friend search, only where friends are already switched on. It took _ and %
-- out of the typed name but not out of the stored one, and told e from é.
-- Now both sides are compared in small letters and without accents, and letters
-- that have no accent to take off count as their plain ones: Lukasz finds
-- Łukasz and the other way round. Who may search, the two letters needed and the
-- 12 names at most stay the same.
do $outer$
begin
  if to_regprocedure('public.search_profiles(text)') is null then
    return;
  end if;

  execute $fn$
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
    $body$
  $fn$;

  revoke all on function public.search_profiles(text) from public;
  revoke all on function public.search_profiles(text) from anon;
  grant execute on function public.search_profiles(text) to authenticated;
exception when invalid_function_definition then
  -- A search made in another way stays as it is; the rule above still counts.
  raise notice 'search_profiles has another shape and was left alone';
end $outer$;
