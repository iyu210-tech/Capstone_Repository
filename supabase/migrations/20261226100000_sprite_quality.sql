-- Lets a lanyard picture be 32, 64 or 128 pixels on a side.
--
-- Run once, after the older files: Supabase -> SQL Editor -> paste this file ->
-- Run. Safe to re-run. It deletes nothing and changes no row.
--
-- A 32 picture is still 1024 hex digits. 64 is 4096 and 128 is 16384. The size
-- is the length, so pictures already saved stay as they are. The check uses
-- char_length rather than a {n} repeat: Postgres allows at most 255 there.

alter table public.profiles
  add column if not exists sprite text not null default '';

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and (
        conname = 'profiles_sprite_check'
        or pg_get_constraintdef(oid) like '%char_length(sprite)%'
        or position(chr(123) || '1024' || chr(125) in pg_get_constraintdef(oid)) > 0
      )
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;

  alter table public.profiles
    add constraint profiles_sprite_check
    check (
      sprite = ''
      or (
        char_length(sprite) in (1024, 4096, 16384)
        and sprite !~ '[^0-9a-f]'
      )
    )
    not valid;
end $$;
