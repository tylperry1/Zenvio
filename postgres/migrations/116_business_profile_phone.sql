-- Unified Business Profile: one authoritative business phone.
--
-- Before this migration the business phone only existed on a Digital Identity
-- (private.smart_profiles.phone), so the Business Profile hub had no phone at
-- all and every Smart Card had to repeat it. This adds the canonical column.
-- Additive and reversible: existing rows get an empty string, nothing is
-- backfilled automatically, and the column can be dropped without touching
-- any other table (see ZENVIO_PROFILE_MIGRATION_AND_COMPATIBILITY_REPORT.md).
begin;

alter table public.profiles add column if not exists phone text not null default '';

alter table public.profiles drop constraint if exists profiles_phone_length;
alter table public.profiles add constraint profiles_phone_length check (length(phone) <= 40);

grant update(phone) on public.profiles to authenticated;

commit;
