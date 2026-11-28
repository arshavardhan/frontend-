-- ============================================================================
-- Migration 202611280001: server-authoritative club membership foundation
--
-- Fixes membership integrity before any community chat access is granted:
--   * PostgreSQL is the only source of truth for applications and memberships.
--   * Ownership is bound to auth.users.id taken from the session (auth.uid()),
--     never to a client-supplied e-mail or user id.
--   * Approval is atomic and idempotent and creates/reactivates exactly one
--     membership per (club, user).
--   * Only authorized reviewers can change application status.
--
-- This migration is additive. Historical migrations are not edited.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Ensure the five existing clubs exist with their stable ids.
--    Existing rows are never modified (ON CONFLICT DO NOTHING), so marketing
--    copy edited in production is preserved and no duplicate clubs are created.
-- ----------------------------------------------------------------------------
insert into public.clubs (id, slug, name, description, category, mission, expected_participation)
values
  ('dev-club', 'development-club', 'Development Club',
   'A community of builders dedicated to production engineering standards, full-stack systems, and open-source sprints.',
   'Software Engineering', 'Production-ready software engineering through collaborative projects.', '4 to 6 hours per week'),
  ('ai-data-club', 'ai-data-science-club', 'Artificial Intelligence & Data Science Club',
   'Students transforming raw data into insights and intelligent systems.',
   'Artificial Intelligence', 'Practical capability in machine learning and data systems.', '4 to 5 hours per week'),
  ('design-creative-club', 'design-creative-club', 'Design & Creative Club',
   'Visual thinkers, UX researchers, product designers, and creative storytellers.',
   'Product & Design', 'Human-centered design instincts and product design expertise.', '3 to 5 hours per week'),
  ('cyber-cloud-club', 'cybersecurity-cloud-club', 'Cybersecurity & Cloud Club',
   'Securing the digital world and running resilient cloud workloads.',
   'Security & DevOps', 'Ethical security engineering and cloud architecture.', '4 to 5 hours per week'),
  ('innovation-club', 'innovation-entrepreneurship-club', 'Innovation & Entrepreneurship Club',
   'Teklozy''s startup incubator track.',
   'Venture & Product', 'Student entrepreneurship and real-world business impact.', '3 to 5 hours per week')
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 1. Explicit platform permissions (maps existing `management` role explicitly)
-- ----------------------------------------------------------------------------
create table if not exists public.platform_role_permissions (
  role text not null check (role in ('student', 'teacher', 'management')),
  permission text not null check (permission in (
    'review_applications',   -- approve / reject club applications in any club
    'moderate_community',    -- moderator powers in every club and on reports
    'manage_channels',       -- create / archive / reorder channels in any club
    'manage_club_roles',     -- assign owner / moderator roles
    'reconcile_records'      -- link legacy applications to auth users
  )),
  primary key (role, permission)
);

insert into public.platform_role_permissions (role, permission) values
  ('management', 'review_applications'),
  ('management', 'moderate_community'),
  ('management', 'manage_channels'),
  ('management', 'manage_club_roles'),
  ('management', 'reconcile_records')
on conflict do nothing;

-- Individual grants for staff who are not `management` (e.g. a teacher acting as
-- a club reviewer). Only management can write this table (service role / SQL).
create table if not exists public.platform_user_permissions (
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in (
    'review_applications', 'moderate_community', 'manage_channels', 'manage_club_roles', 'reconcile_records'
  )),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, permission)
);

alter table public.platform_role_permissions enable row level security;
alter table public.platform_user_permissions enable row level security;
revoke all on public.platform_role_permissions from anon, authenticated;
revoke all on public.platform_user_permissions from anon, authenticated;

create or replace function public.has_platform_permission(p_permission text, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.platform_role_permissions rp on rp.role = p.role
    where p.id = coalesce(p_user, auth.uid()) and rp.permission = p_permission
  ) or exists (
    select 1 from public.platform_user_permissions up
    where up.user_id = coalesce(p_user, auth.uid()) and up.permission = p_permission
  );
$$;

revoke execute on function public.has_platform_permission(text, uuid) from public, anon;
grant execute on function public.has_platform_permission(text, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 1b. Club-level reviewer check (club owners may review their club)
-- ----------------------------------------------------------------------------
create or replace function public.is_club_reviewer(p_club_id text, p_user uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- plpgsql so the body is resolved at call time (community_role is added below).
  return exists (
    select 1 from public.club_memberships m
    where m.club_id = p_club_id
      and m.student_id = coalesce(p_user, auth.uid())
      and m.status = 'Active'
      and m.community_role = 'owner'
  );
end;
$$;
revoke execute on function public.is_club_reviewer(text, uuid) from public, anon;
grant execute on function public.is_club_reviewer(text, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Club applications: ownership bound to auth.users.id
-- ----------------------------------------------------------------------------
-- `student_id` already exists and references auth.users. It becomes the owner.
create unique index if not exists club_applications_club_student_unique
  on public.club_applications (club_id, student_id)
  where student_id is not null;
create index if not exists club_applications_student_id_idx on public.club_applications (student_id);

-- The old policies accepted anonymous inserts and matched ownership by e-mail.
drop policy if exists "Anyone can submit club application" on public.club_applications;
drop policy if exists "Students can read own club applications" on public.club_applications;

create policy "Students read own club applications by user id"
  on public.club_applications for select
  to authenticated
  using (student_id = auth.uid());

-- Reviewers can read applications; writes happen only through the RPCs below.
drop policy if exists "Management full access club applications" on public.club_applications;
create policy "Reviewers read club applications"
  on public.club_applications for select
  to authenticated
  using (public.has_platform_permission('review_applications') or public.is_club_reviewer(club_id));

-- Direct table writes are no longer allowed from the browser.
revoke insert, update, delete on public.club_applications from anon, authenticated;
revoke all on public.club_applications from anon;
grant select on public.club_applications to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Club memberships: one per user per club, constrained community roles
-- ----------------------------------------------------------------------------
alter table public.club_memberships
  add column if not exists community_role text not null default 'member',
  add column if not exists application_id text references public.club_applications(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists status_changed_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'club_memberships_community_role_check') then
    alter table public.club_memberships
      add constraint club_memberships_community_role_check
      check (community_role in ('owner', 'moderator', 'member'));
  end if;
  -- The legacy free-text `role` column remains a display title only
  -- ("Core Member"). It is length-bounded and carries no permissions.
  if not exists (select 1 from pg_constraint where conname = 'club_memberships_role_title_check') then
    alter table public.club_memberships
      add constraint club_memberships_role_title_check
      check (char_length(role) between 1 and 60);
  end if;
end $$;

-- Enforce one membership per user per club. If legacy data already contains
-- duplicates this statement fails loudly; reconcile them first (see docs).
create unique index if not exists club_memberships_club_student_unique
  on public.club_memberships (club_id, student_id)
  where student_id is not null;
create index if not exists club_memberships_student_active_idx
  on public.club_memberships (student_id, club_id)
  where status = 'Active';
create index if not exists club_memberships_club_active_idx
  on public.club_memberships (club_id, student_id)
  where status = 'Active';

drop policy if exists "Management full access club memberships" on public.club_memberships;
drop policy if exists "Students read own memberships" on public.club_memberships;
create policy "Students read own memberships"
  on public.club_memberships for select
  to authenticated
  using (student_id = auth.uid());

drop policy if exists "Reviewers read memberships" on public.club_memberships;
create policy "Reviewers read memberships"
  on public.club_memberships for select
  to authenticated
  using (public.has_platform_permission('review_applications') or public.is_club_reviewer(club_id));

-- Previously `select` was granted to anon, exposing the roster publicly.
revoke all on public.club_memberships from anon;
revoke insert, update, delete on public.club_memberships from authenticated;
grant select on public.club_memberships to authenticated;

drop trigger if exists club_memberships_set_updated_at on public.club_memberships;
create trigger club_memberships_set_updated_at
before update on public.club_memberships
for each row execute procedure public.set_updated_at();

-- Reviewer notes become readable only by reviewers.
alter table public.club_reviewer_notes enable row level security;
revoke all on public.club_reviewer_notes from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Shared rate limiter (server-side, shared across all API instances)
-- ----------------------------------------------------------------------------
create table if not exists public.rate_limit_policies (
  action text primary key,
  max_count integer not null check (max_count > 0),
  window_seconds integer not null check (window_seconds between 1 and 86400)
);

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('submit_application', 5, 3600),
  ('review_application', 120, 60)
on conflict (action) do nothing;

create table if not exists public.rate_limit_counters (
  user_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  hit_count integer not null default 0,
  primary key (user_id, action, window_start)
);
create index if not exists rate_limit_counters_window_idx on public.rate_limit_counters (window_start);

alter table public.rate_limit_policies enable row level security;
alter table public.rate_limit_counters enable row level security;
revoke all on public.rate_limit_policies from anon, authenticated;
revoke all on public.rate_limit_counters from anon, authenticated;

-- Fixed-window counter. Raises SQLSTATE 'P0429' (custom) when exceeded so that
-- PostgREST surfaces a clear error and the transaction is rolled back.
create or replace function public.enforce_rate_limit(p_action text, p_user uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.rate_limit_policies;
  v_user uuid := coalesce(p_user, auth.uid());
  v_window timestamptz;
  v_count integer;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  select * into v_policy from public.rate_limit_policies where action = p_action;
  if not found then
    raise exception 'rate limit policy % missing', p_action;
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / v_policy.window_seconds) * v_policy.window_seconds);
  insert into public.rate_limit_counters as c (user_id, action, window_start, hit_count)
  values (v_user, p_action, v_window, 1)
  on conflict (user_id, action, window_start)
  do update set hit_count = c.hit_count + 1
  returning hit_count into v_count;
  if v_count > v_policy.max_count then
    raise exception 'rate_limited:%:%', p_action, v_policy.window_seconds
      using errcode = 'P0429',
            hint = format('Too many %s requests. Try again in up to %s seconds.', p_action, v_policy.window_seconds);
  end if;
end;
$$;
revoke execute on function public.enforce_rate_limit(text, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Submit application (authenticated only, owner from session)
-- ----------------------------------------------------------------------------
create or replace function public.submit_club_application(p_application jsonb)
returns public.club_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_club public.clubs;
  v_row public.club_applications;
  v_id text;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in before applying to a club.' using errcode = '28000';
  end if;
  perform public.enforce_rate_limit('submit_application');

  -- Contact e-mail comes from the authenticated account, never from the client.
  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null then
    raise exception 'Your account has no e-mail address on file.' using errcode = '22023';
  end if;

  select * into v_club from public.clubs where id = p_application ->> 'clubId';
  if not found or not v_club.is_published then
    raise exception 'This club does not exist.' using errcode = 'P0002';
  end if;
  if not v_club.is_application_open then
    raise exception 'Applications for % are closed.', v_club.name using errcode = '55000';
  end if;

  if exists (select 1 from public.club_applications a
             where a.club_id = v_club.id and (a.student_id = v_uid or lower(a.email) = lower(v_email))) then
    raise exception 'You have already applied to %.', v_club.name using errcode = '23505';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_id := 'TK-CLB-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
    exit when not exists (select 1 from public.club_applications where id = v_id) or v_attempt > 5;
  end loop;

  insert into public.club_applications (
    id, club_id, club_name, student_id, full_name, email, phone, date_of_birth, college, degree, branch,
    current_year, graduation_year, location, current_course, specialization, relevant_coursework,
    cgpa_or_percentage, academic_projects_summary, certifications, club_specific_interests, primary_interest,
    secondary_interests, reason_for_joining, learning_goals, expected_contributions, skills, projects,
    hackathon_experience, community_experience, leadership_experience, resume_file_name, resume_file_size,
    resume_storage_path, hours_per_week, preferred_days, work_mode_preference, willingness_meetings,
    willingness_collaboration, availability_notes, status, consent_given
  ) values (
    v_id, v_club.id, v_club.name, v_uid,
    left(btrim(coalesce(p_application ->> 'fullName', '')), 120),
    lower(v_email),
    left(coalesce(p_application ->> 'phone', ''), 40),
    nullif(left(coalesce(p_application ->> 'dateOfBirth', ''), 20), ''),
    left(coalesce(p_application ->> 'college', ''), 200),
    left(coalesce(p_application ->> 'degree', ''), 120),
    left(coalesce(p_application ->> 'branch', ''), 120),
    left(coalesce(p_application ->> 'currentYear', ''), 40),
    left(coalesce(p_application ->> 'graduationYear', ''), 10),
    left(coalesce(p_application ->> 'location', ''), 200),
    left(coalesce(p_application ->> 'currentCourse', ''), 200),
    left(coalesce(p_application ->> 'specialization', ''), 200),
    left(coalesce(p_application ->> 'relevantCoursework', ''), 2000),
    nullif(left(coalesce(p_application ->> 'cgpaOrPercentage', ''), 20), ''),
    left(coalesce(p_application ->> 'academicProjectsSummary', ''), 4000),
    left(coalesce(p_application ->> 'certifications', ''), 2000),
    coalesce((select array_agg(left(x, 120)) from jsonb_array_elements_text(coalesce(p_application -> 'clubSpecificInterests', '[]')) x), '{}'),
    left(coalesce(p_application ->> 'primaryInterest', ''), 200),
    coalesce((select array_agg(left(x, 120)) from jsonb_array_elements_text(coalesce(p_application -> 'secondaryInterests', '[]')) x), '{}'),
    left(coalesce(p_application ->> 'reasonForJoining', ''), 4000),
    left(coalesce(p_application ->> 'learningGoals', ''), 4000),
    left(coalesce(p_application ->> 'expectedContributions', ''), 4000),
    case when jsonb_typeof(p_application -> 'skills') = 'array' then p_application -> 'skills' else '[]'::jsonb end,
    case when jsonb_typeof(p_application -> 'projects') = 'array' then p_application -> 'projects' else '[]'::jsonb end,
    left(coalesce(p_application ->> 'hackathonExperience', ''), 2000),
    nullif(left(coalesce(p_application ->> 'communityExperience', ''), 2000), ''),
    nullif(left(coalesce(p_application ->> 'leadershipExperience', ''), 2000), ''),
    nullif(left(coalesce(p_application ->> 'resumeFileName', ''), 200), ''),
    nullif(p_application ->> 'resumeFileSize', '')::integer,
    -- Resume paths must live under the applicant's own folder.
    case when (p_application ->> 'resumeStoragePath') like 'applicants/' || v_uid::text || '/%'
         then left(p_application ->> 'resumeStoragePath', 500) else null end,
    left(coalesce(p_application ->> 'hoursPerWeek', ''), 40),
    coalesce((select array_agg(left(x, 20)) from jsonb_array_elements_text(coalesce(p_application -> 'preferredDays', '[]')) x), '{}'),
    left(coalesce(p_application ->> 'workModePreference', ''), 40),
    coalesce((p_application ->> 'willingnessMeetings')::boolean, true),
    coalesce((p_application ->> 'willingnessCollaboration')::boolean, true),
    nullif(left(coalesce(p_application ->> 'availabilityNotes', ''), 2000), ''),
    'Submitted',
    coalesce((p_application ->> 'consentGiven')::boolean, false)
  )
  returning * into v_row;

  if not v_row.consent_given then
    raise exception 'Consent is required to submit an application.' using errcode = '22023';
  end if;
  if char_length(v_row.full_name) < 2 then
    raise exception 'Full name is required.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke execute on function public.submit_club_application(jsonb) from public, anon;
grant execute on function public.submit_club_application(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Review (status change) — atomic, idempotent, authorized
-- ----------------------------------------------------------------------------
create table if not exists public.membership_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  application_id text,
  club_id text,
  target_user_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.membership_audit_log enable row level security;
revoke all on public.membership_audit_log from anon, authenticated;

create or replace function public.review_club_application(
  p_application_id text,
  p_new_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_app public.club_applications;
  v_membership public.club_memberships;
  v_reviewer_name text;
  v_note_id uuid;
  v_changed boolean := false;
begin
  if v_uid is null then
    raise exception 'Sign in to review applications.' using errcode = '28000';
  end if;
  if p_new_status not in ('Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled',
                          'Accepted', 'Waitlisted', 'Rejected') then
    raise exception 'Unsupported status %.', p_new_status using errcode = '22023';
  end if;

  -- Row lock serialises concurrent approvals of the same application.
  select * into v_app from public.club_applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0002';
  end if;
  if not (public.has_platform_permission('review_applications') or public.is_club_reviewer(v_app.club_id)) then
    raise exception 'You are not allowed to review applications for this club.' using errcode = '42501';
  end if;
  perform public.enforce_rate_limit('review_application');

  if p_new_status = 'Accepted' and v_app.student_id is null then
    raise exception 'This legacy application is not linked to a user account. Reconcile it before approval.'
      using errcode = '55000';
  end if;

  select coalesce(nullif(p.full_name, ''), 'Reviewer') into v_reviewer_name from public.profiles p where p.id = v_uid;

  if p_note is not null and btrim(p_note) <> '' then
    insert into public.club_reviewer_notes (application_id, reviewer_id, author_name, note)
    values (v_app.id, v_uid, coalesce(v_reviewer_name, 'Reviewer'), left(btrim(p_note), 2000))
    returning id into v_note_id;
  end if;

  if v_app.status is distinct from p_new_status then
    v_changed := true;
  end if;

  if p_new_status = 'Accepted' then
    -- Create or reactivate the single membership for this (club, user).
    insert into public.club_memberships as m (
      membership_id, club_id, club_name, student_id, student_name, student_email, college,
      role, community_role, application_id, status, joined_at, status_changed_at
    ) values (
      coalesce(v_app.membership_id,
               'TK-MBR-' || upper(left(regexp_replace(v_app.club_id, '[^a-z]', '', 'g'), 3)) || '-'
               || to_char(now(), 'YYYY') || '-' || lpad((floor(random() * 900000) + 100000)::int::text, 6, '0')),
      v_app.club_id, v_app.club_name, v_app.student_id, v_app.full_name, v_app.email, v_app.college,
      'Core Member', 'member', v_app.id, 'Active', now(), now()
    )
    on conflict (club_id, student_id) where student_id is not null
    do update set
      status = 'Active',
      application_id = excluded.application_id,
      status_changed_at = case when m.status = 'Active' then m.status_changed_at else now() end
    returning * into v_membership;

    update public.club_applications
       set status = 'Accepted',
           membership_id = v_membership.membership_id,
           membership_issued_at = coalesce(membership_issued_at, now()),
           reviewer_notes = case when v_note_id is null then reviewer_notes else reviewer_notes || jsonb_build_array(jsonb_build_object(
             'id', v_note_id, 'authorName', coalesce(v_reviewer_name, 'Reviewer'), 'note', left(btrim(p_note), 2000), 'createdAt', now())) end,
           updated_at = now()
     where id = v_app.id
     returning * into v_app;
  else
    update public.club_applications
       set status = p_new_status,
           reviewer_notes = case when v_note_id is null then reviewer_notes else reviewer_notes || jsonb_build_array(jsonb_build_object(
             'id', v_note_id, 'authorName', coalesce(v_reviewer_name, 'Reviewer'), 'note', left(btrim(p_note), 2000), 'createdAt', now())) end,
           updated_at = now()
     where id = v_app.id
     returning * into v_app;

    -- Moving an accepted application away from Accepted deactivates access.
    if v_changed and p_new_status in ('Rejected', 'Waitlisted') and v_app.student_id is not null then
      update public.club_memberships
         set status = 'Inactive', status_changed_at = now()
       where club_id = v_app.club_id and student_id = v_app.student_id and status = 'Active';
    end if;
  end if;

  if v_changed or v_note_id is not null then
    insert into public.membership_audit_log (actor_id, action, application_id, club_id, target_user_id, details)
    values (v_uid, 'review_application', v_app.id, v_app.club_id, v_app.student_id,
            jsonb_build_object('status', p_new_status, 'status_changed', v_changed, 'note_added', v_note_id is not null));
  end if;

  return jsonb_build_object(
    'application', to_jsonb(v_app),
    'membership', case when v_membership.id is null then null else to_jsonb(v_membership) end,
    'changed', v_changed
  );
end;
$$;
revoke execute on function public.review_club_application(text, text, text) from public, anon;
grant execute on function public.review_club_application(text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Trusted reconciliation of legacy applications without a user UUID
-- ----------------------------------------------------------------------------
-- Only staff with `reconcile_records` may link an application to an account,
-- and only when the account's verified e-mail matches the application e-mail
-- (unless p_override_reason documents a manual identity check).
create or replace function public.admin_link_application_user(
  p_application_id text,
  p_user_id uuid,
  p_override_reason text default null
)
returns public.club_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.club_applications;
  v_user_email text;
  v_confirmed timestamptz;
begin
  if not public.has_platform_permission('reconcile_records') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_app from public.club_applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0002';
  end if;
  if v_app.student_id is not null then
    raise exception 'Application is already linked to an account.' using errcode = '55000';
  end if;
  select email, email_confirmed_at into v_user_email, v_confirmed from auth.users where id = p_user_id;
  if v_user_email is null then
    raise exception 'User not found.' using errcode = 'P0002';
  end if;
  if (lower(v_user_email) <> lower(v_app.email) or v_confirmed is null)
     and (p_override_reason is null or char_length(btrim(p_override_reason)) < 10) then
    raise exception 'E-mail does not match a verified account. Provide an override reason after manual identity verification.'
      using errcode = '42501';
  end if;
  update public.club_applications set student_id = p_user_id, updated_at = now()
   where id = p_application_id returning * into v_app;
  update public.club_memberships set student_id = p_user_id
   where membership_id = v_app.membership_id and student_id is null;
  insert into public.membership_audit_log (actor_id, action, application_id, club_id, target_user_id, details)
  values (auth.uid(), 'link_application_user', v_app.id, v_app.club_id, p_user_id,
          jsonb_build_object('override_reason', p_override_reason, 'email_matched', lower(v_user_email) = lower(v_app.email)));
  return v_app;
end;
$$;
revoke execute on function public.admin_link_application_user(text, uuid, text) from public, anon;
grant execute on function public.admin_link_application_user(text, uuid, text) to authenticated;

-- Reviewer-facing list of reviewer notes (no direct table grant).
create or replace function public.list_application_notes(p_application_id text)
returns setof public.club_reviewer_notes
language sql
stable
security definer
set search_path = ''
as $$
  select n.* from public.club_reviewer_notes n
  join public.club_applications a on a.id = n.application_id
  where n.application_id = p_application_id
    and (public.has_platform_permission('review_applications') or public.is_club_reviewer(a.club_id))
  order by n.created_at;
$$;
revoke execute on function public.list_application_notes(text) from public, anon;
grant execute on function public.list_application_notes(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Resume storage: authenticated applicants write only their own folder
-- ----------------------------------------------------------------------------
-- The previous policy let anonymous users upload any path into club-resumes.
drop policy if exists "Applicants can upload resume" on storage.objects;
create policy "Applicants upload own resume"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'club-resumes'
    and (storage.foldername(name))[1] = 'applicants'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create or replace function public.can_read_resume_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (storage.foldername(p_name))[2] = auth.uid()::text
      or public.has_platform_permission('review_applications')
      or exists (select 1 from public.club_applications a
                 where a.resume_storage_path = p_name and public.is_club_reviewer(a.club_id));
$$;
revoke execute on function public.can_read_resume_object(text) from public, anon;
grant execute on function public.can_read_resume_object(text) to authenticated;

drop policy if exists "Applicants read own resume" on storage.objects;
create policy "Applicants and reviewers read resumes"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'club-resumes' and (storage.foldername(name))[1] = 'applicants' and public.can_read_resume_object(name));

-- ----------------------------------------------------------------------------
-- 10. Club announcements persist server-side (previously browser-only)
-- ----------------------------------------------------------------------------
insert into public.rate_limit_policies (action, max_count, window_seconds) values ('club_announcement', 20, 3600)
on conflict (action) do nothing;

alter table public.club_announcements enable row level security;
drop policy if exists "Public reads club announcements" on public.club_announcements;
create policy "Public reads club announcements" on public.club_announcements for select using (true);
revoke all on public.club_announcements from anon, authenticated;
grant select on public.club_announcements to anon, authenticated;

create or replace function public.publish_club_announcement(p_club_id text, p_title text, p_content text, p_is_important boolean default false)
returns public.club_announcements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.club_announcements;
begin
  if not (public.has_platform_permission('review_applications') or public.is_club_reviewer(p_club_id)) then
    raise exception 'You are not allowed to publish announcements for this club.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 140 or char_length(btrim(coalesce(p_content, ''))) not between 3 and 2000 then
    raise exception 'Title (3–140) and content (3–2000 characters) are required.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('club_announcement');
  insert into public.club_announcements (club_id, title, content, is_important)
  values (p_club_id, btrim(p_title), btrim(p_content), coalesce(p_is_important, false))
  returning * into v_row;
  -- Keep the denormalised list on clubs (read by the public catalog) in sync.
  update public.clubs
     set announcements = jsonb_build_array(jsonb_build_object(
           'id', v_row.id, 'date', to_char(v_row.published_at at time zone 'UTC', 'FMDD Mon YYYY'),
           'title', v_row.title, 'content', v_row.content, 'isImportant', v_row.is_important)) || coalesce(announcements, '[]'::jsonb),
         updated_at = now()
   where id = p_club_id;
  insert into public.membership_audit_log (actor_id, action, club_id, details)
  values (auth.uid(), 'publish_announcement', p_club_id, jsonb_build_object('announcement_id', v_row.id));
  return v_row;
end;
$$;
revoke execute on function public.publish_club_announcement(text, text, text, boolean) from public, anon;
grant execute on function public.publish_club_announcement(text, text, text, boolean) to authenticated;

-- Lets the UI decide whether to show reviewer tools (the server still enforces).
create or replace function public.get_my_club_permissions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'review_applications', public.has_platform_permission('review_applications'),
    'moderate_community', public.has_platform_permission('moderate_community'),
    'owned_clubs', coalesce((select jsonb_agg(m.club_id) from public.club_memberships m
                              where m.student_id = auth.uid() and m.status = 'Active' and m.community_role = 'owner'), '[]'::jsonb)
  );
$$;
revoke execute on function public.get_my_club_permissions() from public, anon;
grant execute on function public.get_my_club_permissions() to authenticated;
