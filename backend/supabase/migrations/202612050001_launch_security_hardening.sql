-- ============================================================================
-- Launch security hardening (QA review of hackathon-main 1fd8aff, 5 Dec 2026)
--
--  1. Sign-up can no longer self-assign the reviewer ("teacher"/Mentor) role.
--     Reviewer and management roles are granted by an administrator only.
--  2. hackathon_registrations is written only by the server (/api, service
--     role). Students keep read access to their own rows but can no longer
--     insert or update them, so they cannot mark themselves Paid/Confirmed.
--  3. One Razorpay payment can confirm at most one registration, and one
--     account has at most one registration per event (database-enforced).
--  4. club_applications is written only by the server; anonymous inserts with
--     an arbitrary student_id are no longer possible.
--  5. Two-club rule: a student holds at most two club places. Active
--     applications (Submitted, Under Review, Shortlisted, Interview Scheduled,
--     Waitlisted, Accepted) and Active memberships count; Draft, Rejected and
--     Withdrawn do not. Enforced transactionally (per-student advisory lock)
--     on insert and on status changes, for every write path.
--  6. Legacy Cashfree tables (hackathon_teams, hackathon_participants,
--     cashfree_*) are no longer used (payments are Razorpay). They allowed
--     anyone to read team members' names, e-mails and phones, and to insert
--     rows. All browser access is removed; the data itself is kept.
--  7. Resume storage: only signed-in students may upload, only into their own
--     folder (applicants/<user id>/...). Students read their own files;
--     management and reviewers read all.
--  8. Club applications are visible to their owner by account id only (not by
--     a typed e-mail address).
--  9. The five clubs the site offers exist in public.clubs (applications have
--     a foreign key to it). Existing club rows are never changed.
--
-- Existing data is never modified or deleted. If existing rows already break
-- rule 3, this migration stops with a message so they can be fixed by hand;
-- use public.audit_launch_integrity() to list problems (see docs/qa).
-- ============================================================================

-- 1. Student-only self sign-up ------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Whatever role the browser sends in sign-up metadata is ignored: every
  -- self-registered account is a student. Reviewer (teacher) and management
  -- roles are assigned by an administrator in public.profiles.
  insert into public.profiles (id, full_name, institution_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'institution_name', new.raw_user_meta_data ->> 'college', ''),
    'student'
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    institution_name = excluded.institution_name,
    updated_at = now();
  return new;
end;
$$;

-- 2. Server-only writes to hackathon registrations ----------------------------
drop policy if exists "Authenticated users can insert own hackathon registrations" on public.hackathon_registrations;
drop policy if exists "Authenticated users can update own hackathon registrations" on public.hackathon_registrations;
revoke all on public.hackathon_registrations from anon, authenticated;
grant select on public.hackathon_registrations to authenticated;

alter table public.hackathon_registrations add column if not exists razorpay_order_id text;

-- 3. One payment -> one registration; one registration per account per event --
do $$
begin
  if exists (
    select 1 from public.hackathon_registrations
    where payment_reference is not null
    group by payment_reference having count(*) > 1
  ) then
    raise exception 'launch_hardening: the same payment_reference is used by more than one hackathon registration. Fix these rows by hand (select * from public.audit_launch_integrity()) and re-run.';
  end if;
  if exists (
    select 1 from public.hackathon_registrations
    where user_id is not null
    group by user_id, event_id having count(*) > 1
  ) then
    raise exception 'launch_hardening: an account has more than one hackathon registration for the same event. Fix these rows by hand and re-run.';
  end if;
end $$;

create unique index if not exists hackathon_reg_payment_reference_uniq
  on public.hackathon_registrations (payment_reference) where payment_reference is not null;
create unique index if not exists hackathon_reg_razorpay_order_uniq
  on public.hackathon_registrations (razorpay_order_id) where razorpay_order_id is not null;
create unique index if not exists hackathon_reg_user_event_uniq
  on public.hackathon_registrations (user_id, event_id) where user_id is not null;

-- 4. Server-only inserts to club applications ---------------------------------
drop policy if exists "Anyone can submit club application" on public.club_applications;
drop policy if exists "Students can insert own club applications" on public.club_applications;
-- Least privilege: students read their own rows (RLS); mentors/management
-- may also update through RLS policies. Nothing else from the browser.
revoke all on public.club_applications from anon, authenticated;
grant select, update on public.club_applications to authenticated;

-- 5. Two-club rule ------------------------------------------------------------
create or replace function public.club_application_occupies_place(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Waitlisted', 'Accepted');
$$;

create or replace function public.enforce_club_places()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places integer;
begin
  if new.student_id is null or not public.club_application_occupies_place(new.status) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and public.club_application_occupies_place(old.status)
     and old.student_id is not distinct from new.student_id
     and old.club_id = new.club_id then
    return new; -- moving between active states keeps the same place
  end if;

  -- Serialise all place-taking writes for this student (concurrent requests).
  perform pg_advisory_xact_lock(hashtextextended('teklozy-club-places:' || new.student_id::text, 0));

  if exists (
    select 1 from public.club_applications a
    where a.student_id = new.student_id and a.club_id = new.club_id and a.id <> new.id
      and public.club_application_occupies_place(a.status)
  ) or exists (
    select 1 from public.club_memberships m
    where m.student_id = new.student_id and m.club_id = new.club_id and m.status = 'Active'
  ) then
    raise exception 'You already have an active application or membership for this club.'
      using errcode = '23505', hint = 'club_duplicate';
  end if;

  select count(distinct club_id) into v_places from (
    select a.club_id from public.club_applications a
     where a.student_id = new.student_id and a.id <> new.id
       and public.club_application_occupies_place(a.status)
    union
    select m.club_id from public.club_memberships m
     where m.student_id = new.student_id and m.status = 'Active'
  ) taken;

  if v_places >= 2 then
    raise exception 'You can hold at most two club places. Withdraw an application or leave a club to apply here.'
      using errcode = 'P0001', hint = 'club_limit_reached';
  end if;
  return new;
end;
$$;

drop trigger if exists club_applications_enforce_places on public.club_applications;
create trigger club_applications_enforce_places
  before insert or update of status, student_id, club_id on public.club_applications
  for each row execute function public.enforce_club_places();

create or replace function public.enforce_club_membership_places()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places integer;
begin
  if new.student_id is null or new.status <> 'Active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'Active' and old.student_id is not distinct from new.student_id and old.club_id = new.club_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('teklozy-club-places:' || new.student_id::text, 0));
  select count(distinct club_id) into v_places from (
    select a.club_id from public.club_applications a
     where a.student_id = new.student_id and a.club_id <> new.club_id
       and public.club_application_occupies_place(a.status)
    union
    select m.club_id from public.club_memberships m
     where m.student_id = new.student_id and m.status = 'Active' and m.id <> new.id and m.club_id <> new.club_id
  ) taken;
  if v_places >= 2 then
    raise exception 'This student already holds two club places.'
      using errcode = 'P0001', hint = 'club_limit_reached';
  end if;
  return new;
end;
$$;

drop trigger if exists club_memberships_enforce_places on public.club_memberships;
create trigger club_memberships_enforce_places
  before insert or update of status, student_id, club_id on public.club_memberships
  for each row execute function public.enforce_club_membership_places();

-- Report-only integrity audit (never changes data). Management/service only.
create or replace function public.audit_launch_integrity()
returns table (problem text, subject text, details text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'student_over_two_club_places', t.student_id::text, string_agg(t.club_id, ', ' order by t.club_id)
    from (
      select a.student_id, a.club_id from public.club_applications a
       where a.student_id is not null and public.club_application_occupies_place(a.status)
      union
      select m.student_id, m.club_id from public.club_memberships m
       where m.student_id is not null and m.status = 'Active'
    ) t
   group by t.student_id having count(distinct t.club_id) > 2
  union all
  select 'payment_reference_reused', r.payment_reference, string_agg(coalesce(r.registration_id, r.id::text), ', ')
    from public.hackathon_registrations r where r.payment_reference is not null
   group by r.payment_reference having count(*) > 1
  union all
  select 'account_with_multiple_registrations', r.user_id::text, string_agg(coalesce(r.registration_id, r.id::text), ', ')
    from public.hackathon_registrations r where r.user_id is not null
   group by r.user_id, r.event_id having count(*) > 1
  union all
  select 'paid_without_payment_reference', coalesce(r.registration_id, r.id::text), r.payment_status
    from public.hackathon_registrations r where r.payment_status = 'Paid' and r.payment_reference is null
  union all
  select 'self_assigned_reviewer_role', p.id::text, p.role
    from public.profiles p join auth.users u on u.id = p.id
   where p.role in ('teacher', 'management')
     and coalesce(u.raw_user_meta_data ->> 'requested_role', u.raw_user_meta_data ->> 'role') = p.role;
$$;

revoke all on function public.audit_launch_integrity() from public, anon, authenticated;
revoke all on function public.enforce_club_places() from public, anon, authenticated;
revoke all on function public.enforce_club_membership_places() from public, anon, authenticated;
grant execute on function public.audit_launch_integrity() to service_role;

-- 6. Lock down the unused Cashfree-era tables (data kept) ----------------------
do $$
declare t text;
begin
  foreach t in array array['hackathon_teams', 'hackathon_participants', 'cashfree_orders', 'payment_transactions', 'cashfree_webhook_events'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;
-- (only where the tables exist; a project without them is fine)
do $$
begin
  if to_regclass('public.hackathon_teams') is not null then
    drop policy if exists "Allow anonymous creation of hackathon teams" on public.hackathon_teams;
    drop policy if exists "Allow reading confirmed teams" on public.hackathon_teams;
  end if;
  if to_regclass('public.hackathon_participants') is not null then
    drop policy if exists "Allow anonymous creation of participants" on public.hackathon_participants;
    drop policy if exists "Allow reading participants" on public.hackathon_participants;
  end if;
  if to_regclass('public.cashfree_orders') is not null then
    drop policy if exists "Allow reading cashfree orders" on public.cashfree_orders;
  end if;
end $$;

-- 7. Resume storage ------------------------------------------------------------
drop policy if exists "Applicants can upload resume" on storage.objects;
create policy "Applicants can upload resume"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'club-resumes'
    and (storage.foldername(name))[1] = 'applicants'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create or replace function public.is_club_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('management', 'teacher'));
$$;
revoke all on function public.is_club_reviewer() from public, anon;
grant execute on function public.is_club_reviewer() to authenticated;

drop policy if exists "Applicants read own resume" on storage.objects;
create policy "Applicants read own resume"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'club-resumes'
    and (storage.foldername(name))[1] = 'applicants'
    and ((storage.foldername(name))[2] = auth.uid()::text or public.is_club_reviewer())
  );

-- 8. Club applications: owner by account id only -------------------------------
drop policy if exists "Students can read own club applications" on public.club_applications;

-- 9. The clubs offered on the site ---------------------------------------------
insert into public.clubs (id, slug, name, tagline, description, category, mission, expected_participation)
values
  ('dev-club', 'development-club', 'Development Club', '', 'Web, app and open-source development.', 'Development', 'Build real software together.', 'Weekly sessions'),
  ('ai-data-club', 'ai-data-science-club', 'Artificial Intelligence & Data Science Club', '', 'Machine learning, generative AI and data.', 'AI & Data', 'Learn and apply AI responsibly.', 'Weekly sessions'),
  ('design-creative-club', 'design-creative-club', 'Design & Creative Club', '', 'Interface, visual and product design.', 'Design', 'Design useful, delightful products.', 'Weekly sessions'),
  ('cyber-cloud-club', 'cybersecurity-cloud-club', 'Cybersecurity & Cloud Club', '', 'Security, ethical hacking and cloud.', 'Security & Cloud', 'Build and defend resilient systems.', 'Weekly sessions'),
  ('innovation-club', 'innovation-entrepreneurship-club', 'Innovation & Entrepreneurship Club', '', 'Turning student ideas into products.', 'Innovation', 'Turn ideas into ventures.', 'Weekly sessions')
on conflict do nothing;

