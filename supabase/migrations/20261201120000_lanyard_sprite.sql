-- Adds the painted slime to profiles, for databases that already ran
-- 20261201000000_profile.sql. Safe to run more than once.
--
-- Running this does not delete anything. It only adds an empty column.

alter table public.profiles
  add column if not exists sprite text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_sprite_check'
  ) then
    alter table public.profiles
      add constraint profiles_sprite_check
      check (sprite = '' or (char_length(sprite) = 1024 and sprite ~ '^[0-9a-f]{1024}$'));
  end if;
end $$;
