-- ============================================================================
-- Clean up duplicate columns in public.hackathon_registrations
-- Keeps one canonical column per form field (matching Google Sheets 1:1)
-- Migration: 202612020003_clean_hackathon_registrations_columns.sql
-- ============================================================================

-- 0. Make sure the canonical columns exist. On the hosted project they were
--    created outside the migrations; without this, a fresh database (local,
--    staging, disaster recovery) cannot be rebuilt from the repository.
--    Every statement is a no-op where the column already exists.
alter table public.hackathon_registrations add column if not exists team_leader_name text;
alter table public.hackathon_registrations add column if not exists email text;
alter table public.hackathon_registrations add column if not exists phone text;
alter table public.hackathon_registrations add column if not exists college text;
alter table public.hackathon_registrations add column if not exists track text;
alter table public.hackathon_registrations add column if not exists registration_status text default 'Submitted';

-- 1. Backfill canonical columns from any temporary duplicate columns on existing rows
--    (only while the old columns still exist, so this file can be run again).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hackathon_registrations' and column_name = 'leader_name') then
    execute $sql$
update public.hackathon_registrations
set
  team_leader_name = coalesce(nullif(team_leader_name, ''), leader_name),
  email = coalesce(nullif(email, ''), leader_email),
  phone = coalesce(nullif(phone, ''), leader_phone),
  college = coalesce(nullif(college, ''), leader_college),
  track = coalesce(
    nullif(track, ''),
    case
      when coalesce(challenge_domain, '') <> '' and coalesce(challenge_name, '') <> ''
        then challenge_domain || ' — ' || challenge_name
      else coalesce(challenge_domain, challenge_name, '')
    end
  ),
  registration_status = coalesce(nullif(status, ''), registration_status, 'Submitted')
where
  team_leader_name is null
  or email is null
  or phone is null
  or college is null
  or track is null
    $sql$;
  end if;
end $$;

-- 2. Drop redundant duplicate columns
alter table public.hackathon_registrations
  drop column if exists leader_name,
  drop column if exists leader_email,
  drop column if exists leader_phone,
  drop column if exists leader_college,
  drop column if exists challenge_domain,
  drop column if exists challenge_name,
  drop column if exists status;

-- 3. Ensure canonical indexes exist
drop index if exists idx_hackathon_reg_leader_email;
create index if not exists idx_hackathon_reg_email on public.hackathon_registrations(email);
