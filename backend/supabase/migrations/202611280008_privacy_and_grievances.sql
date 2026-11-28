-- ============================================================================
-- Migration 202611280008: privacy, consent, eligibility, rights, grievances,
-- legal holds, audited sensitive access, erasure, export and retention.
--
-- Legal references and their effective dates are documented in
-- docs/privacy/LEGAL_APPLICABILITY.md. Nothing here constitutes legal advice or
-- certification; deadlines live in configuration tables so counsel-approved
-- values can be set without code changes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. New least-privilege staff permissions
-- ----------------------------------------------------------------------------
alter table public.platform_role_permissions drop constraint if exists platform_role_permissions_permission_check;
alter table public.platform_role_permissions add constraint platform_role_permissions_permission_check check (permission in (
  'review_applications', 'moderate_community', 'manage_channels', 'manage_club_roles', 'reconcile_records',
  'handle_grievances',   -- triage and decide content/account complaints
  'privacy_officer',     -- privacy requests, legal holds, erasure oversight, sensitive exports
  'manage_policies'      -- publish policy versions and eligibility settings
));
alter table public.platform_user_permissions drop constraint if exists platform_user_permissions_permission_check;
alter table public.platform_user_permissions add constraint platform_user_permissions_permission_check check (permission in (
  'review_applications', 'moderate_community', 'manage_channels', 'manage_club_roles', 'reconcile_records',
  'handle_grievances', 'privacy_officer', 'manage_policies'
));
-- Management may triage complaints. Privacy-officer and policy powers are NOT
-- granted by role; they must be granted to named people in platform_user_permissions.
insert into public.platform_role_permissions (role, permission) values ('management', 'handle_grievances')
on conflict do nothing;

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('policy_accept', 30, 3600),
  ('consent_change', 30, 3600),
  ('privacy_request', 10, 86400),
  ('data_export', 3, 86400),
  ('grievance_submit', 10, 3600),
  ('grievance_submit_anon_global', 60, 3600),
  ('grievance_lookup', 20, 3600),
  ('profile_correction', 20, 86400),
  ('resume_access', 120, 3600)
on conflict (action) do nothing;

-- ----------------------------------------------------------------------------
-- 1. Policy versions and acceptances
-- ----------------------------------------------------------------------------
create table if not exists public.policy_documents (
  slug text not null check (slug in ('terms', 'privacy', 'community_guidelines', 'cookies', 'grievance', 'privacy_rights', 'children')),
  version text not null check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[a-z0-9.]+)?$'),
  effective_date date,                 -- null while a draft is not in force
  content_sha256 text not null,        -- hash of the published text (text itself is versioned in the repository)
  change_class text not null check (change_class in ('initial', 'editorial', 'material', 'new_purpose')),
  requires_acceptance boolean not null default false,
  summary_of_changes text not null default '',
  published_at timestamptz not null default now(),
  published_by uuid references auth.users(id) on delete set null,
  primary key (slug, version)
);

-- Drafts pending legal review. Hashes are recomputed and re-published when the
-- reviewed text is final (see docs/privacy/POLICY_VERSIONING.md).
insert into public.policy_documents (slug, version, effective_date, content_sha256, change_class, requires_acceptance, summary_of_changes) values
  ('terms', '1.0.0-draft', null, 'pending-final-text', 'initial', true, 'Initial draft for legal review'),
  ('privacy', '1.0.0-draft', null, 'pending-final-text', 'initial', true, 'Initial draft for legal review'),
  ('community_guidelines', '1.0.0-draft', null, 'pending-final-text', 'initial', true, 'Initial draft for legal review'),
  ('cookies', '1.0.0-draft', null, 'pending-final-text', 'initial', false, 'Initial draft for legal review'),
  ('grievance', '1.0.0-draft', null, 'pending-final-text', 'initial', false, 'Initial draft for legal review'),
  ('privacy_rights', '1.0.0-draft', null, 'pending-final-text', 'initial', false, 'Initial draft for legal review'),
  ('children', '1.0.0-draft', null, 'pending-final-text', 'initial', false, 'Initial draft for legal review')
on conflict do nothing;

create table if not exists public.policy_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null,               -- no FK: evidence survives account erasure until its retention expires
  policy_slug text not null,
  policy_version text not null,
  context text not null check (context in ('application', 'community_onboarding', 'reacceptance', 'settings')),
  created_at timestamptz not null default now(),
  foreign key (policy_slug, policy_version) references public.policy_documents(slug, version)
);
create index if not exists policy_acceptances_user_idx on public.policy_acceptances (user_id, policy_slug, created_at desc);

-- Latest version per slug.
create or replace function public.current_policy_version(p_slug text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select version from public.policy_documents where slug = p_slug order by published_at desc, version desc limit 1;
$$;

-- A user has accepted the current terms if they accepted a version at or after
-- the most recent version that required acceptance (editorial changes do not
-- force re-acceptance; material ones do).
create or replace function public.policy_acceptance_current(p_user uuid, p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with last_required as (
    select published_at from public.policy_documents
    where slug = p_slug and requires_acceptance
    order by published_at desc limit 1
  )
  select case
    when not exists (select 1 from last_required) then true
    else exists (
      select 1 from public.policy_acceptances a
      join public.policy_documents d on d.slug = a.policy_slug and d.version = a.policy_version
      where a.user_id = p_user and a.policy_slug = p_slug
        and d.published_at >= (select published_at from last_required))
  end;
$$;

create or replace function public.accept_policies(p_slugs text[], p_context text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_slug text;
  v_version text;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('policy_accept');
  foreach v_slug in array p_slugs loop
    v_version := public.current_policy_version(v_slug);
    if v_version is null then raise exception 'Unknown policy %', v_slug using errcode = '22023'; end if;
    insert into public.policy_acceptances (user_id, policy_slug, policy_version, context)
    values (v_uid, v_slug, v_version, p_context);
  end loop;
  return public.get_my_policy_status();
end;
$$;

-- IT Rules r.3(1)(c): periodic (quarterly) notice delivery tracking.
create table if not exists public.user_notice_deliveries (
  user_id uuid not null references auth.users(id) on delete cascade,
  notice_key text not null,
  delivered_at timestamptz not null default now(),
  primary key (user_id, notice_key, delivered_at)
);

create or replace function public.get_my_policy_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'policies', coalesce(jsonb_agg(jsonb_build_object(
        'slug', d.slug,
        'current_version', d.version,
        'effective_date', d.effective_date,
        'requires_acceptance', d.requires_acceptance,
        'accepted_current', public.policy_acceptance_current(auth.uid(), d.slug),
        'last_accepted_version', (select a.policy_version from public.policy_acceptances a
                                  where a.user_id = auth.uid() and a.policy_slug = d.slug order by a.created_at desc limit 1)
      ) order by d.slug), '[]'::jsonb),
    'periodic_notice_due', coalesce((
      select max(n.delivered_at) < now() - interval '90 days'
      from public.user_notice_deliveries n where n.user_id = auth.uid() and n.notice_key = 'periodic_rules_notice'), true)
  )
  from (select distinct on (slug) * from public.policy_documents order by slug, published_at desc, version desc) d;
$$;

-- IT Rules rule 3(1)(c) (as amended by G.S.R. 120(E)): inform users of the
-- rules at least once every three months. We record delivery, not consent.

create or replace function public.acknowledge_periodic_notice()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_notice_deliveries (user_id, notice_key) select auth.uid(), 'periodic_rules_notice' where auth.uid() is not null;
$$;

-- ----------------------------------------------------------------------------
-- 2. Purpose-specific consent (append-only, versioned, no device fingerprinting)
-- ----------------------------------------------------------------------------
create table if not exists public.consent_purposes (
  key text primary key,
  title text not null,
  description text not null,
  required_for text,                   -- feature that cannot work without it, or null when fully optional
  notice_slug text not null,
  allowed_for_minors boolean not null default true
);

insert into public.consent_purposes (key, title, description, required_for, notice_slug, allowed_for_minors) values
  ('club_application', 'Club application review',
   'Process the details in your club application so club reviewers and Teklozy staff can assess it and manage your membership.',
   'Submitting a club application', 'privacy', true),
  ('resume_processing', 'Resume review (optional)',
   'Store the resume you choose to upload so reviewers of that club application can read it.',
   null, 'privacy', true),
  ('community_participation', 'Community participation',
   'Show your public username and process the messages, reactions and files you post in club channels and direct messages.',
   'Using the club community', 'privacy', true),
  ('marketing_updates', 'Programme updates by e-mail (optional)',
   'Send occasional e-mails about Teklozy events, programmes and opportunities. Not needed to use any feature.',
   null, 'privacy', false)
on conflict (key) do nothing;

create table if not exists public.consent_records (
  id bigint generated always as identity primary key,
  user_id uuid not null,               -- no FK: consent evidence is retained per schedule after erasure
  purpose_key text not null references public.consent_purposes(key),
  action text not null check (action in ('granted', 'withdrawn')),
  notice_slug text not null,
  notice_version text not null,
  source text not null check (source in ('application', 'resume_upload', 'community_onboarding', 'privacy_center', 'guardian')),
  created_at timestamptz not null default now()
);
create index if not exists consent_records_user_idx on public.consent_records (user_id, purpose_key, created_at desc);

create or replace function public.has_consent(p_user uuid, p_purpose text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select action = 'granted' from public.consent_records
                   where user_id = p_user and purpose_key = p_purpose
                   order by created_at desc, id desc limit 1), false);
$$;

create or replace function public.set_consent(p_purpose text, p_granted boolean, p_source text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_purpose public.consent_purposes;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select * into v_purpose from public.consent_purposes where key = p_purpose;
  if not found then raise exception 'Unknown purpose.' using errcode = '22023'; end if;
  if p_granted and not v_purpose.allowed_for_minors and public.is_registered_minor(v_uid) then
    raise exception 'This optional purpose is not offered to users under 18.' using errcode = '42501';
  end if;
  perform public.enforce_rate_limit('consent_change');
  -- Only record changes (idempotent toggles do not spam the log).
  if public.has_consent(v_uid, p_purpose) is distinct from p_granted then
    insert into public.consent_records (user_id, purpose_key, action, notice_slug, notice_version, source)
    values (v_uid, p_purpose, case when p_granted then 'granted' else 'withdrawn' end,
            v_purpose.notice_slug, public.current_policy_version(v_purpose.notice_slug), p_source);
  end if;
  return public.get_my_consents();
end;
$$;

create or replace function public.get_my_consents()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'purpose', p.key, 'title', p.title, 'description', p.description, 'required_for', p.required_for,
    'granted', public.has_consent(auth.uid(), p.key),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', c.action, 'notice_version', c.notice_version,
                                                            'source', c.source, 'at', c.created_at) order by c.created_at desc)
                          from public.consent_records c where c.user_id = auth.uid() and c.purpose_key = p.key), '[]'::jsonb)
  ) order by p.key), '[]'::jsonb)
  from public.consent_purposes p;
$$;

-- ----------------------------------------------------------------------------
-- 3. Eligibility / age policy (configurable; NOT chosen by this migration)
-- ----------------------------------------------------------------------------
create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  note text
);

-- 'not_configured' blocks NEW applications and community onboarding until the
-- operator records an approved policy. Existing members are not locked out.
insert into public.platform_settings (key, value, note) values
  ('eligibility', '{"mode": "not_configured", "minimum_age": null}'::jsonb,
   'Set to adults_only (minimum_age 18) or minors_with_verified_parental_consent after a documented decision.')
on conflict (key) do nothing;

create table if not exists public.age_declarations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  birth_date date not null check (birth_date > date '1900-01-01'),
  declared_at timestamptz not null default now()
);

create table if not exists public.parental_consents (
  id uuid primary key default gen_random_uuid(),
  child_user_id uuid not null references auth.users(id) on delete cascade,
  guardian_name text not null check (char_length(guardian_name) between 2 and 120),
  guardian_email text not null check (char_length(guardian_email) <= 254),
  relationship text not null check (relationship in ('parent', 'lawful_guardian')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'withdrawn')),
  -- Proportionate verification: a reference to how the adult was verified, never a document image.
  verification_method text check (verification_method in ('digilocker_virtual_token', 'existing_verified_adult_account', 'documented_manual_check')),
  verification_reference text check (verification_reference is null or char_length(verification_reference) <= 120),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists parental_consents_child_idx on public.parental_consents (child_user_id, status);

create or replace function public.eligibility_setting()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value from public.platform_settings where key = 'eligibility'), '{"mode":"not_configured"}'::jsonb);
$$;

create or replace function public.age_of(p_birth date)
returns integer
language sql
stable
set search_path = ''
as $$
  select extract(year from age(current_date, p_birth))::int;
$$;

create or replace function public.is_registered_minor(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select public.age_of(birth_date) < 18 from public.age_declarations where user_id = p_user), false);
$$;

-- Returns null when eligible, otherwise a machine-readable reason.
create or replace function public.eligibility_denial(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_setting jsonb := public.eligibility_setting();
  v_mode text := v_setting ->> 'mode';
  v_min integer := nullif(v_setting ->> 'minimum_age', '')::int;
  v_birth date;
begin
  if v_mode is null or v_mode = 'not_configured' then return 'eligibility_policy_not_configured'; end if;
  select birth_date into v_birth from public.age_declarations where user_id = p_user;
  if v_birth is null then return 'age_declaration_required'; end if;
  if v_mode = 'adults_only' then
    if public.age_of(v_birth) < coalesce(v_min, 18) then return 'below_minimum_age'; end if;
    return null;
  elsif v_mode = 'minors_with_verified_parental_consent' then
    if v_min is not null and public.age_of(v_birth) < v_min then return 'below_minimum_age'; end if;
    if public.age_of(v_birth) < 18 and not exists (
         select 1 from public.parental_consents pc where pc.child_user_id = p_user and pc.status = 'verified') then
      return 'verified_parental_consent_required';
    end if;
    return null;
  end if;
  return 'eligibility_policy_not_configured';
end;
$$;

create or replace function public.declare_birth_date(p_birth_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_birth_date is null or p_birth_date > current_date then
    raise exception 'Enter a valid date of birth.' using errcode = '22023';
  end if;
  -- First declaration is binding; corrections go through a privacy request so
  -- the age gate cannot be bypassed by editing the date repeatedly.
  insert into public.age_declarations (user_id, birth_date) values (v_uid, p_birth_date)
  on conflict (user_id) do nothing;
  return public.get_my_eligibility();
end;
$$;

create or replace function public.get_my_eligibility()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'mode', public.eligibility_setting() ->> 'mode',
    'minimum_age', public.eligibility_setting() -> 'minimum_age',
    'declared', exists (select 1 from public.age_declarations where user_id = auth.uid()),
    'is_minor', public.is_registered_minor(auth.uid()),
    'denial', public.eligibility_denial(auth.uid()),
    'parental_consent_status', (select status from public.parental_consents where child_user_id = auth.uid() order by created_at desc limit 1)
  );
$$;

create or replace function public.request_parental_consent(p_guardian_name text, p_guardian_email text, p_relationship text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if (public.eligibility_setting() ->> 'mode') <> 'minors_with_verified_parental_consent' then
    raise exception 'Teklozy does not currently admit users under 18.' using errcode = '42501';
  end if;
  if not public.is_registered_minor(v_uid) then
    raise exception 'Parental consent is only needed for users under 18.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('privacy_request');
  insert into public.parental_consents (child_user_id, guardian_name, guardian_email, relationship)
  values (v_uid, btrim(p_guardian_name), lower(btrim(p_guardian_email)), p_relationship)
  returning id into v_id;
  return v_id;
end;
$$;

-- Staff record the outcome of an out-of-band verification (Rule 10, DPDP
-- Rules 2025). A ticked box by the child is never treated as verification.
create or replace function public.record_parental_verification(p_id uuid, p_verified boolean, p_method text, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_verified and (p_method is null or p_reference is null) then
    raise exception 'Verification method and reference are required.' using errcode = '22023';
  end if;
  update public.parental_consents
     set status = case when p_verified then 'verified' else 'rejected' end,
         verification_method = p_method, verification_reference = left(p_reference, 120),
         verified_by = auth.uid(), verified_at = now()
   where id = p_id and status = 'pending';
  if not found then raise exception 'Request not pending.' using errcode = '55000'; end if;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'parental_consent', p_id::text, case when p_verified then 'verified' else 'rejected' end);
end;
$$;

-- Enforcement points (triggers so every write path is covered) ---------------
create or replace function public.assert_onboarding_allowed(p_user uuid, p_context text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_denial text := public.eligibility_denial(p_user);
begin
  if v_denial is not null then
    raise exception '%', v_denial using errcode = '42501',
      hint = case v_denial
        when 'eligibility_policy_not_configured' then 'Teklozy has not yet published its eligibility policy. New sign-ups are paused.'
        when 'age_declaration_required' then 'Confirm your date of birth to continue.'
        when 'below_minimum_age' then 'You do not meet the minimum age to use this service.'
        when 'verified_parental_consent_required' then 'A parent or lawful guardian must complete verification first.'
        else null end;
  end if;
  if not public.policy_acceptance_current(p_user, 'terms') or not public.policy_acceptance_current(p_user, 'privacy') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the current Terms and Privacy Policy.';
  end if;
  if p_context = 'community' and not public.policy_acceptance_current(p_user, 'community_guidelines') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the Community Guidelines.';
  end if;
end;
$$;

create or replace function public.club_applications_privacy_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- Only end-user submissions are gated (staff/admin back-office imports run without a user JWT).
  if v_uid is null or new.student_id is distinct from v_uid then return new; end if;
  perform public.assert_onboarding_allowed(v_uid, 'application');
  if not public.has_consent(v_uid, 'club_application') then
    raise exception 'consent_required' using errcode = '42501', hint = 'Consent to application processing is needed to apply.';
  end if;
  if new.resume_storage_path is not null and not public.has_consent(v_uid, 'resume_processing') then
    -- Resume is optional: without consent the path is dropped, not the application.
    new.resume_storage_path := null;
    new.resume_file_name := null;
    new.resume_file_size := null;
  end if;
  return new;
end;
$$;
drop trigger if exists club_applications_privacy_gate on public.club_applications;
create trigger club_applications_privacy_gate before insert on public.club_applications
for each row execute procedure public.club_applications_privacy_gate();

create or replace function public.community_profiles_privacy_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or new.user_id is distinct from auth.uid() then return new; end if;
  perform public.assert_onboarding_allowed(new.user_id, 'community');
  if not public.has_consent(new.user_id, 'community_participation') then
    raise exception 'consent_required' using errcode = '42501', hint = 'Consent to community participation is needed to choose a username.';
  end if;
  if exists (select 1 from public.username_holds h where h.username = new.username and h.held_until > now()) then
    raise exception 'username_reserved' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Usernames of erased accounts are held for a period to deter impersonation.
create table if not exists public.username_holds (
  username text primary key,
  held_until timestamptz not null,
  reason text not null default 'account_erased'
);

drop trigger if exists community_profiles_privacy_gate on public.community_profiles;
create trigger community_profiles_privacy_gate before insert on public.community_profiles
for each row execute procedure public.community_profiles_privacy_gate();

-- Posting requires current Terms/Guidelines acceptance (material changes) and
-- an active community-participation consent.
create or replace function public.messages_privacy_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or new.author_id is distinct from auth.uid() then return new; end if;
  if not public.policy_acceptance_current(new.author_id, 'terms')
     or not public.policy_acceptance_current(new.author_id, 'community_guidelines') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the updated Terms and Community Guidelines to keep posting.';
  end if;
  if not public.has_consent(new.author_id, 'community_participation') then
    raise exception 'consent_required' using errcode = '42501', hint = 'You withdrew consent to community participation. Re-enable it in the Privacy Center to post.';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_privacy_gate on public.messages;
create trigger messages_privacy_gate before insert on public.messages
for each row execute procedure public.messages_privacy_gate();

-- Child safeguard (only relevant if minors are ever admitted): no direct
-- messages to or from registered minors.
create or replace function public.direct_conversations_minor_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_registered_minor(new.user_low) or public.is_registered_minor(new.user_high) then
    raise exception 'Direct messages are not available for accounts of users under 18.' using errcode = 'P0403';
  end if;
  return new;
end;
$$;
drop trigger if exists direct_conversations_minor_gate on public.direct_conversations;
create trigger direct_conversations_minor_gate before insert on public.direct_conversations
for each row execute procedure public.direct_conversations_minor_gate();

-- Client metrics become fully aggregate (no user identifier stored).
create or replace function public.community_client_metrics_strip_user()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.user_id := null;
  return new;
end;
$$;
drop trigger if exists community_client_metrics_strip_user on public.community_client_metrics;
create trigger community_client_metrics_strip_user before insert on public.community_client_metrics
for each row execute procedure public.community_client_metrics_strip_user();
update public.community_client_metrics set user_id = null where user_id is not null;

-- ----------------------------------------------------------------------------
-- 4. Restricted, audited access to sensitive records
-- ----------------------------------------------------------------------------
create table if not exists public.sensitive_access_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  resource_type text not null,
  resource_id text not null,
  purpose text not null,
  created_at timestamptz not null default now()
);
create index if not exists sensitive_access_log_time_idx on public.sensitive_access_log (created_at desc);

-- Resume reads now require a short-lived, logged grant.
create table if not exists public.resume_access_grants (
  actor_id uuid not null,
  storage_path text not null,
  expires_at timestamptz not null,
  primary key (actor_id, storage_path)
);

create or replace function public.authorize_resume_access(p_application_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.club_applications;
begin
  select * into v_app from public.club_applications where id = p_application_id;
  if not found or v_app.resume_storage_path is null then raise exception 'No resume on this application.' using errcode = 'P0002'; end if;
  if v_app.student_id is distinct from auth.uid()
     and not (public.has_platform_permission('review_applications') or public.is_club_reviewer(v_app.club_id)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  perform public.enforce_rate_limit('resume_access');
  insert into public.resume_access_grants (actor_id, storage_path, expires_at)
  values (auth.uid(), v_app.resume_storage_path, now() + interval '5 minutes')
  on conflict (actor_id, storage_path) do update set expires_at = excluded.expires_at;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'resume', v_app.id, case when v_app.student_id = auth.uid() then 'owner_view' else 'application_review' end);
  return jsonb_build_object('bucket', 'club-resumes', 'path', v_app.resume_storage_path);
end;
$$;

create or replace function public.can_read_resume_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Applicants read their own folder; everyone else needs a logged grant.
  select (storage.foldername(p_name))[2] = auth.uid()::text
      or exists (select 1 from public.resume_access_grants g
                 where g.actor_id = auth.uid() and g.storage_path = p_name and g.expires_at > now());
$$;

-- ----------------------------------------------------------------------------
-- 5. Legal holds (documented reason, mandatory expiry)
-- ----------------------------------------------------------------------------
create table if not exists public.legal_holds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,                        -- no FK: a hold can outlive the auth account
  scope text not null check (scope in ('account', 'messages', 'applications', 'grievance_case')),
  case_reference text,
  reason text not null check (char_length(reason) between 10 and 1000),
  authority_reference text,            -- e.g. order number; never the order document itself
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  released_at timestamptz,
  released_by uuid,
  check (expires_at > created_at)
);
create index if not exists legal_holds_user_idx on public.legal_holds (user_id) where released_at is null;

create or replace function public.is_under_legal_hold(p_user uuid, p_scope text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.legal_holds h
                 where h.user_id = p_user and h.released_at is null and h.expires_at > now()
                   and (p_scope is null or h.scope in (p_scope, 'account')));
$$;

create or replace function public.place_legal_hold(p_user uuid, p_scope text, p_reason text, p_authority_reference text, p_days integer, p_case_reference text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 730 then
    raise exception 'Holds expire within 1–730 days and must be renewed with a fresh justification.' using errcode = '22023';
  end if;
  insert into public.legal_holds (user_id, scope, case_reference, reason, authority_reference, created_by, expires_at)
  values (p_user, p_scope, p_case_reference, btrim(p_reason), p_authority_reference, auth.uid(), now() + make_interval(days => p_days))
  returning id into v_id;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'legal_hold', v_id::text, 'placed');
  return v_id;
end;
$$;

create or replace function public.release_legal_hold(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update public.legal_holds set released_at = now(), released_by = auth.uid() where id = p_id and released_at is null;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'legal_hold', p_id::text, 'released: ' || left(coalesce(p_note, ''), 200));
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Privacy requests (access, correction, erasure, nomination, other)
-- ----------------------------------------------------------------------------
create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid,                        -- no FK: the record of an erasure request outlives the account
  request_type text not null check (request_type in ('access', 'correction', 'erasure', 'consent_help', 'nomination', 'other')),
  status text not null default 'submitted' check (status in ('submitted', 'in_progress', 'scheduled', 'completed', 'rejected', 'cancelled')),
  details text check (details is null or char_length(details) <= 2000),
  scheduled_for timestamptz,           -- erasure execution time after the cancellation window
  due_at timestamptz not null,
  resolution text check (resolution is null or char_length(resolution) <= 2000),
  handled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists privacy_requests_user_idx on public.privacy_requests (user_id, created_at desc);
create index if not exists privacy_requests_queue_idx on public.privacy_requests (status, due_at);
create unique index if not exists privacy_requests_one_open_erasure on public.privacy_requests (user_id)
  where request_type = 'erasure' and status in ('submitted', 'in_progress', 'scheduled');

create table if not exists public.privacy_request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.privacy_requests(id) on delete cascade,
  actor_id uuid,
  event text not null,
  note text,
  visible_to_requester boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.privacy_settings (
  key text primary key,
  value jsonb not null,
  note text
);
insert into public.privacy_settings (key, value, note) values
  ('erasure_cancellation_window_hours', '168', 'Time between an erasure request and execution during which the user can cancel. Operator to confirm.'),
  ('privacy_request_due_days', '30', 'Internal target. Statutory outer limit under DPDP Rules 2025 rule 14(3) is 90 days from 13 May 2027 (counsel to confirm).'),
  ('registration_retention_days_after_erasure', '180', 'IT Rules 2021 rule 3(1)(h). Counsel to confirm applicability.'),
  ('username_hold_days_after_erasure', '365', 'Impersonation deterrent. Operator to confirm.')
on conflict (key) do nothing;

create or replace function public.privacy_setting_int(p_key text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (value #>> '{}')::int from public.privacy_settings where key = p_key;
$$;

create or replace function public.new_reference(p_prefix text)
returns text
language sql
volatile
set search_path = ''
as $$
  select p_prefix || '-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

create or replace function public.submit_privacy_request(p_type text, p_details text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.privacy_requests;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_type = 'erasure' then
    raise exception 'Use request_account_erasure for deletion.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('privacy_request');
  insert into public.privacy_requests (reference, user_id, request_type, details, due_at)
  values (public.new_reference('PRV'), v_uid, p_type, nullif(left(btrim(coalesce(p_details, '')), 2000), ''),
          now() + make_interval(days => public.privacy_setting_int('privacy_request_due_days')))
  returning * into v_req;
  insert into public.privacy_request_events (request_id, actor_id, event, note) values (v_req.id, v_uid, 'submitted', null);
  return to_jsonb(v_req) - 'handled_by';
end;
$$;

create or replace function public.request_account_erasure(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.privacy_requests;
  v_window integer := public.privacy_setting_int('erasure_cancellation_window_hours');
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('privacy_request');
  select * into v_req from public.privacy_requests
   where user_id = v_uid and request_type = 'erasure' and status in ('submitted', 'in_progress', 'scheduled');
  if found then return to_jsonb(v_req) - 'handled_by'; end if;
  insert into public.privacy_requests (reference, user_id, request_type, status, details, scheduled_for, due_at)
  values (public.new_reference('DEL'), v_uid, 'erasure', 'scheduled', nullif(left(btrim(coalesce(p_reason, '')), 2000), ''),
          now() + make_interval(hours => v_window),
          now() + make_interval(hours => v_window) + make_interval(days => 7))
  returning * into v_req;
  insert into public.privacy_request_events (request_id, actor_id, event, note)
  values (v_req.id, v_uid, 'erasure_scheduled', 'You can cancel until ' || to_char(v_req.scheduled_for at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ' IST.');
  return to_jsonb(v_req) - 'handled_by';
end;
$$;

create or replace function public.cancel_privacy_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.privacy_requests;
begin
  update public.privacy_requests set status = 'cancelled', updated_at = now(), completed_at = now()
   where id = p_request_id and user_id = auth.uid() and status in ('submitted', 'scheduled')
   returning * into v_req;
  if not found then raise exception 'This request can no longer be cancelled.' using errcode = '55000'; end if;
  insert into public.privacy_request_events (request_id, actor_id, event) values (v_req.id, auth.uid(), 'cancelled_by_requester');
  return to_jsonb(v_req) - 'handled_by';
end;
$$;

create or replace function public.list_my_privacy_requests()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg((to_jsonb(r) - 'handled_by' - 'user_id') || jsonb_build_object(
      'events', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'at', e.created_at) order by e.created_at)
                          from public.privacy_request_events e where e.request_id = r.id and e.visible_to_requester), '[]'::jsonb))
    order by r.created_at desc), '[]'::jsonb)
  from public.privacy_requests r where r.user_id = auth.uid();
$$;

-- Privacy officer queue ---------------------------------------------------------
create or replace function public.list_privacy_requests(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(r) || jsonb_build_object('overdue', r.due_at < now() and r.status not in ('completed', 'rejected', 'cancelled'),
                                                       'legal_hold', public.is_under_legal_hold(r.user_id))
                     order by r.due_at)
    from public.privacy_requests r where p_status is null or r.status = p_status), '[]'::jsonb);
end;
$$;

create or replace function public.update_privacy_request(p_request_id uuid, p_status text, p_note text, p_visible_to_requester boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_status not in ('in_progress', 'completed', 'rejected') then raise exception 'Unsupported status.' using errcode = '22023'; end if;
  update public.privacy_requests
     set status = p_status, handled_by = auth.uid(), updated_at = now(),
         resolution = case when p_status in ('completed', 'rejected') then left(p_note, 2000) else resolution end,
         completed_at = case when p_status in ('completed', 'rejected') then now() else completed_at end
   where id = p_request_id and request_type <> 'erasure';
  if not found then raise exception 'Request not found (erasure requests are executed by the erasure job).' using errcode = 'P0002'; end if;
  insert into public.privacy_request_events (request_id, actor_id, event, note, visible_to_requester)
  values (p_request_id, auth.uid(), p_status, left(p_note, 2000), p_visible_to_requester);
end;
$$;

-- Correction of editable personal data ------------------------------------------
create or replace function public.correct_my_personal_details(p_full_name text, p_institution_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if char_length(btrim(coalesce(p_full_name, ''))) not between 2 and 120 or char_length(coalesce(p_institution_name, '')) > 200 then
    raise exception 'Enter a name of 2–120 characters and an institution up to 200 characters.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('profile_correction');
  update public.profiles set full_name = btrim(p_full_name), institution_name = btrim(coalesce(p_institution_name, '')) where id = auth.uid();
  return (select jsonb_build_object('full_name', full_name, 'institution_name', institution_name) from public.profiles where id = auth.uid());
end;
$$;

-- Nomination (DPDP Act s.14; operational from 13 May 2027 — readiness) ---------
create table if not exists public.nominees (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nominee_name text not null check (char_length(nominee_name) between 2 and 120),
  relationship text not null check (char_length(relationship) between 2 and 60),
  contact_email text not null check (char_length(contact_email) <= 254),
  updated_at timestamptz not null default now()
);

create or replace function public.set_my_nominee(p_name text, p_relationship text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('profile_correction');
  if p_name is null then
    delete from public.nominees where user_id = auth.uid();
    return null;
  end if;
  insert into public.nominees (user_id, nominee_name, relationship, contact_email)
  values (auth.uid(), btrim(p_name), btrim(p_relationship), lower(btrim(p_email)))
  on conflict (user_id) do update set nominee_name = excluded.nominee_name, relationship = excluded.relationship,
    contact_email = excluded.contact_email, updated_at = now();
  return (select to_jsonb(n) - 'user_id' from public.nominees n where n.user_id = auth.uid());
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Grievances and content complaints
-- ----------------------------------------------------------------------------
-- Response targets per category, sourced from the IT Rules 2021 as amended up to
-- G.S.R. 120(E) (in force 20 Feb 2026). Values are configuration so counsel can
-- correct them; see docs/privacy/LEGAL_APPLICABILITY.md for citations.
create table if not exists public.grievance_categories (
  key text primary key,
  label text not null,
  acknowledge_hours integer not null check (acknowledge_hours > 0),
  resolve_hours integer not null check (resolve_hours > 0),
  priority text not null check (priority in ('urgent', 'high', 'normal')),
  auto_quarantine boolean not null default false,
  basis text not null,
  requires_human_review boolean not null default true
);

insert into public.grievance_categories (key, label, acknowledge_hours, resolve_hours, priority, auto_quarantine, basis) values
  ('ncii', 'Intimate or sexual images, nudity, or morphed images of a person', 2, 2, 'urgent', true,
   'IT Rules 2021 r.3(2)(b): act within 2 hours of a complaint by the individual (G.S.R. 120(E)).'),
  ('csam', 'Child sexual abuse material', 1, 2, 'urgent', true,
   'IT Act s.67B; POCSO Act ss.19-21 and POCSO Rules 2020 r.11 reporting duties (counsel to confirm process). Treated as most urgent.'),
  ('impersonation', 'Impersonation of a person', 2, 2, 'urgent', false,
   'IT Rules 2021 r.3(2)(b) covers impersonation in electronic form incl. morphed images: 2 hours.'),
  ('harassment', 'Harassment, threats or hate', 24, 36, 'high', false,
   'IT Rules 2021 r.3(2)(a)(i) proviso: removal requests for r.3(1)(b) content resolved within 36 hours.'),
  ('doxxing', 'Sharing someone''s private information (doxxing)', 24, 36, 'high', false,
   'IT Rules 2021 r.3(1)(b)(ii) privacy-invasive content; 36-hour removal-request proviso.'),
  ('unlawful_content', 'Other potentially unlawful content', 24, 36, 'high', false,
   'IT Rules 2021 r.3(2)(a)(i) proviso: 36 hours for r.3(1)(b) removal requests (some sub-clauses excepted; counsel to confirm).'),
  ('synthetic_media', 'Deceptive synthetic or AI-generated media', 24, 36, 'high', false,
   'IT Rules 2021 r.2(1A), r.3(1)(b) as amended by G.S.R. 120(E).'),
  ('copyright', 'Copyright or other intellectual-property complaint', 24, 36, 'normal', false,
   'IT Rules 2021 r.3(1)(b)(iv) (excepted from the 36-hour proviso; 7-day general timeline applies — counsel to confirm).'),
  ('privacy', 'Privacy or personal-data grievance', 24, 168, 'normal', false,
   'IT Rules 2021 r.3(2)(a)(i): acknowledge in 24 hours, resolve in 7 days. DPDP Rules r.14(3) 90-day outer limit from 13 May 2027.'),
  ('account', 'Account, membership or moderation complaint (including appeals)', 24, 168, 'normal', false,
   'IT Rules 2021 r.3(2)(a)(i): 24-hour acknowledgement, 7-day resolution.'),
  ('parental_request', 'Request from a parent or guardian', 24, 168, 'high', false,
   'DPDP Act s.9 and DPDP Rules r.10 (from 13 May 2027); handled as a priority grievance now.'),
  ('lawful_order', 'Court order or government direction (staff intake only)', 1, 3, 'urgent', false,
   'IT Rules 2021 r.3(1)(d): remove within 3 hours of actual knowledge via court order or authorised intimation (G.S.R. 120(E)). Information requests: r.3(1)(j) 72 hours.'),
  ('other', 'Something else', 24, 168, 'normal', false,
   'IT Rules 2021 r.3(2)(a)(i).')
on conflict (key) do nothing;

create table if not exists public.grievance_cases (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  category text not null references public.grievance_categories(key),
  status text not null default 'received' check (status in ('received', 'acknowledged', 'in_review', 'action_taken', 'no_action', 'escalated', 'closed', 'withdrawn')),
  priority text not null,
  reporter_user_id uuid,               -- no FK; nulled on reporter erasure
  reporter_name text check (reporter_name is null or char_length(reporter_name) <= 120),
  reporter_email text check (reporter_email is null or char_length(reporter_email) <= 254),
  subject_user_id uuid,
  message_id uuid,
  content_location text check (content_location is null or char_length(content_location) <= 500),
  description text not null check (char_length(description) between 10 and 4000),
  acknowledge_due_at timestamptz not null,
  resolve_due_at timestamptz not null,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  assigned_to uuid,
  decision text check (decision is null or char_length(decision) <= 2000),
  decision_public_note text check (decision_public_note is null or char_length(decision_public_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reporter_user_id is not null or reporter_email is not null)
);
create index if not exists grievance_cases_queue_idx on public.grievance_cases (status, resolve_due_at);
create index if not exists grievance_cases_reporter_idx on public.grievance_cases (reporter_user_id, created_at desc);

create table if not exists public.grievance_case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.grievance_cases(id) on delete cascade,
  actor_id uuid,
  event text not null,
  note text check (note is null or char_length(note) <= 4000),
  visible_to_reporter boolean not null default false,
  created_at timestamptz not null default now()
);

-- Reports must survive the reporter's erasure (with the reporter de-identified).
alter table public.message_reports alter column reporter_id drop not null;
alter table public.message_reports drop constraint if exists message_reports_reporter_id_fkey;
alter table public.message_reports add constraint message_reports_reporter_id_fkey
  foreign key (reporter_id) references auth.users(id) on delete set null;

alter table public.messages add column if not exists quarantined_at timestamptz;
alter table public.messages add column if not exists quarantine_case_id uuid;

create or replace function public.submit_grievance(
  p_category text, p_description text, p_message_id uuid default null, p_content_location text default null,
  p_subject_username text default null, p_reporter_name text default null, p_reporter_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cat public.grievance_categories;
  v_case public.grievance_cases;
  v_subject uuid;
  v_msg public.messages;
  v_email text := nullif(lower(btrim(coalesce(p_reporter_email, ''))), '');
begin
  select * into v_cat from public.grievance_categories where key = p_category;
  if not found or p_category = 'lawful_order' then raise exception 'Choose a complaint category.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_description, ''))) < 10 then
    raise exception 'Describe the problem in at least 10 characters.' using errcode = '22023';
  end if;
  if v_uid is null then
    -- Non-users (e.g. a person depicted in content, a rights holder) may file with a contact e-mail.
    if v_email is null or v_email !~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$' then
      raise exception 'Enter a valid e-mail so we can reply.' using errcode = '22023';
    end if;
    perform public.enforce_rate_limit('grievance_submit_anon_global', '00000000-0000-0000-0000-000000000000'::uuid);
    perform public.enforce_rate_limit('grievance_submit', md5('grievance:' || v_email)::uuid);
  else
    perform public.enforce_rate_limit('grievance_submit');
  end if;

  if p_message_id is not null and v_uid is not null then
    select * into v_msg from public.messages where id = p_message_id;
    -- Only reference messages the reporter can actually see.
    if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
      raise exception 'Message not found.' using errcode = 'P0002';
    end if;
    v_subject := v_msg.author_id;
  end if;
  if v_subject is null and p_subject_username is not null then
    select user_id into v_subject from public.community_profiles where username = public.normalize_username(p_subject_username);
  end if;

  insert into public.grievance_cases (reference, category, priority, reporter_user_id, reporter_name, reporter_email,
    subject_user_id, message_id, content_location, description, acknowledge_due_at, resolve_due_at, status, acknowledged_at)
  values (public.new_reference('GRV'), v_cat.key, v_cat.priority, v_uid,
          nullif(left(btrim(coalesce(p_reporter_name, '')), 120), ''), v_email,
          v_subject, case when v_msg.id is not null then v_msg.id end, nullif(left(btrim(coalesce(p_content_location, '')), 500), ''),
          left(btrim(p_description), 4000),
          now() + make_interval(hours => v_cat.acknowledge_hours), now() + make_interval(hours => v_cat.resolve_hours),
          'acknowledged', now())   -- on-screen reference number is the immediate acknowledgement
  returning * into v_case;
  insert into public.grievance_case_events (case_id, actor_id, event, note, visible_to_reporter)
  values (v_case.id, v_uid, 'acknowledged', 'Complaint received. Reference ' || v_case.reference || '.', true);

  -- Urgent categories: hide the referenced message from everyone except staff
  -- immediately, pending human review (reversible).
  if v_cat.auto_quarantine and v_msg.id is not null then
    update public.messages set quarantined_at = now(), quarantine_case_id = v_case.id where id = v_msg.id and quarantined_at is null;
    insert into public.grievance_case_events (case_id, actor_id, event, note)
    values (v_case.id, null, 'auto_quarantine', 'Referenced message hidden pending review.');
  end if;

  return jsonb_build_object('reference', v_case.reference, 'category', v_case.category, 'status', v_case.status,
                            'acknowledge_due_at', v_case.acknowledge_due_at, 'resolve_due_at', v_case.resolve_due_at);
end;
$$;

create or replace function public.get_grievance_status(p_reference text, p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.grievance_cases;
begin
  perform public.enforce_rate_limit('grievance_lookup', coalesce(auth.uid(), md5('lookup:' || lower(coalesce(p_email, '')))::uuid));
  select * into v_case from public.grievance_cases where reference = upper(btrim(p_reference));
  -- Same "not found" for wrong reference and wrong requester.
  -- coalesce: a NULL comparison must never count as a match.
  if not found or not coalesce(
       (auth.uid() is not null and v_case.reporter_user_id = auth.uid())
       or (v_case.reporter_email is not null and v_case.reporter_email = lower(btrim(coalesce(p_email, '')))), false) then
    return null;
  end if;
  return jsonb_build_object('reference', v_case.reference, 'category', v_case.category, 'status', v_case.status,
    'created_at', v_case.created_at, 'resolve_due_at', v_case.resolve_due_at, 'resolved_at', v_case.resolved_at,
    'decision_note', v_case.decision_public_note,
    'events', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'at', e.created_at) order by e.created_at)
                        from public.grievance_case_events e where e.case_id = v_case.id and e.visible_to_reporter), '[]'::jsonb));
end;
$$;

create or replace function public.list_my_grievances()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('reference', c.reference, 'category', c.category, 'status', c.status,
                                               'created_at', c.created_at, 'resolve_due_at', c.resolve_due_at,
                                               'decision_note', c.decision_public_note) order by c.created_at desc), '[]'::jsonb)
  from public.grievance_cases c where c.reporter_user_id = auth.uid();
$$;

-- Restricted case management -----------------------------------------------------
create or replace function public.list_grievance_cases(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'reference', c.reference, 'category', c.category, 'priority', c.priority, 'status', c.status,
      'created_at', c.created_at, 'acknowledge_due_at', c.acknowledge_due_at, 'resolve_due_at', c.resolve_due_at,
      'overdue', c.resolve_due_at < now() and c.status not in ('action_taken', 'no_action', 'closed', 'withdrawn'),
      'assigned_to', c.assigned_to, 'has_message', c.message_id is not null) order by
        case c.priority when 'urgent' then 0 when 'high' then 1 else 2 end, c.resolve_due_at)
    from public.grievance_cases c
    where (p_status is null and c.status not in ('closed', 'withdrawn')) or c.status = p_status), '[]'::jsonb);
end;
$$;

create or replace function public.get_grievance_case(p_case_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.grievance_cases;
  v_msg public.messages;
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select * into v_case from public.grievance_cases where id = p_case_id;
  if not found then raise exception 'Case not found.' using errcode = 'P0002'; end if;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'grievance_case', v_case.reference, 'case_review');
  select * into v_msg from public.messages where id = v_case.message_id;
  return to_jsonb(v_case) || jsonb_build_object(
    'reporter', case when v_case.reporter_user_id is null then null else public.public_profile_json(v_case.reporter_user_id) end,
    'subject', case when v_case.subject_user_id is null then null else public.public_profile_json(v_case.subject_user_id) end,
    'message', case when v_msg.id is null then null else jsonb_build_object(
        -- CSAM is never displayed in the case view (see runbooks/CSAM_AND_NCII.md).
        'id', v_msg.id, 'content', case when v_case.category = 'csam' then null else v_msg.content end, 'created_at', v_msg.created_at, 'deleted_at', v_msg.deleted_at,
        'quarantined_at', v_msg.quarantined_at, 'channel_id', v_msg.channel_id, 'is_direct_message', v_msg.conversation_id is not null) end,
    'legal_hold', public.is_under_legal_hold(v_case.subject_user_id),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.grievance_case_events e where e.case_id = v_case.id), '[]'::jsonb));
end;
$$;

create or replace function public.update_grievance_case(
  p_case_id uuid, p_status text, p_note text, p_visible_to_reporter boolean default false,
  p_decision text default null, p_public_note text default null, p_message_action text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.grievance_cases;
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_status not in ('in_review', 'action_taken', 'no_action', 'escalated', 'closed') then
    raise exception 'Unsupported status.' using errcode = '22023';
  end if;
  select * into v_case from public.grievance_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.' using errcode = 'P0002'; end if;
  if p_status in ('action_taken', 'no_action') and (p_decision is null or char_length(btrim(p_decision)) < 5) then
    raise exception 'Record the decision and reason (human review is required).' using errcode = '22023';
  end if;

  if p_message_action = 'remove' and v_case.message_id is not null then
    update public.messages set content = '', deleted_at = coalesce(deleted_at, now()), deleted_by = auth.uid(), deletion_kind = 'moderator'
     where id = v_case.message_id;
    update public.message_attachments set status = 'removed', rejection_reason = 'grievance_' || v_case.reference where message_id = v_case.message_id;
  elsif p_message_action = 'restore' and v_case.message_id is not null then
    update public.messages set quarantined_at = null, quarantine_case_id = null where id = v_case.message_id and deleted_at is null;
  end if;

  update public.grievance_cases
     set status = p_status, assigned_to = coalesce(assigned_to, auth.uid()), updated_at = now(),
         decision = coalesce(nullif(btrim(coalesce(p_decision, '')), ''), decision),
         decision_public_note = coalesce(nullif(btrim(coalesce(p_public_note, '')), ''), decision_public_note),
         resolved_at = case when p_status in ('action_taken', 'no_action', 'closed') then coalesce(resolved_at, now()) else resolved_at end
   where id = p_case_id;
  insert into public.grievance_case_events (case_id, actor_id, event, note, visible_to_reporter)
  values (p_case_id, auth.uid(), p_status || coalesce(':' || p_message_action, ''), left(p_note, 4000), p_visible_to_reporter);
end;
$$;

-- Message projection respects quarantine (content hidden except for staff) ------
create or replace function public.message_view(p_message public.messages, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_message.id,
    'channel_id', p_message.channel_id,
    'conversation_id', p_message.conversation_id,
    'author_id', p_message.author_id,
    'client_request_id', case when p_message.author_id = p_viewer then p_message.client_request_id end,
    'content', case when p_message.deleted_at is not null then null
                    when p_message.quarantined_at is not null and not public.has_platform_permission('handle_grievances', p_viewer) then null
                    else p_message.content end,
    'quarantined', p_message.quarantined_at is not null,
    'reply_to', case when p_message.reply_to_id is null then null else (
      select jsonb_build_object('id', r.id, 'author_id', r.author_id,
                                'excerpt', case when r.deleted_at is null and r.quarantined_at is null then left(r.content, 160) end,
                                'deleted', r.deleted_at is not null)
      from public.messages r where r.id = p_message.reply_to_id) end,
    'created_at', p_message.created_at,
    'edited_at', p_message.edited_at,
    'deleted_at', p_message.deleted_at,
    'deletion_kind', p_message.deletion_kind,
    'mentions', coalesce((select jsonb_agg(mm.mentioned_user_id) from public.message_mentions mm where mm.message_id = p_message.id), '[]'::jsonb),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'me', x.me) order by x.first_at)
      from (select mr.emoji, count(*) as n, bool_or(mr.user_id = p_viewer) as me, min(mr.created_at) as first_at
              from public.message_reactions mr where mr.message_id = p_message.id group by mr.emoji) x), '[]'::jsonb),
    'attachments', case when p_message.deleted_at is null and p_message.quarantined_at is null and p_message.has_attachments then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime', a.verified_mime, 'size', a.size_bytes) order by a.created_at)
      from public.message_attachments a where a.message_id = p_message.id and a.status = 'ready'), '[]'::jsonb) else '[]'::jsonb end
  );
$$;
revoke execute on function public.message_view(public.messages, uuid) from public, anon, authenticated;

create or replace function public.message_event_payload(p_message public.messages)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_message.id,
    'channel_id', p_message.channel_id,
    'conversation_id', p_message.conversation_id,
    'author_id', p_message.author_id,
    'client_request_id', p_message.client_request_id,
    'content', case when p_message.deleted_at is null and p_message.quarantined_at is null then p_message.content else null end,
    'quarantined', p_message.quarantined_at is not null,
    'reply_to_id', p_message.reply_to_id,
    'has_attachments', p_message.has_attachments,
    'created_at', p_message.created_at,
    'edited_at', p_message.edited_at,
    'deleted_at', p_message.deleted_at,
    'deletion_kind', p_message.deletion_kind,
    'mentions', coalesce((select jsonb_agg(mm.mentioned_user_id) from public.message_mentions mm where mm.message_id = p_message.id), '[]'::jsonb)
  );
$$;
revoke execute on function public.message_event_payload(public.messages) from public, anon, authenticated;

drop trigger if exists messages_changed on public.messages;
create trigger messages_changed
after update on public.messages
for each row
when (old.content is distinct from new.content or old.deleted_at is distinct from new.deleted_at
      or old.edited_at is distinct from new.edited_at or old.quarantined_at is distinct from new.quarantined_at)
execute procedure public.on_message_changed();

-- Attachments of quarantined messages are not downloadable.
create or replace function public.can_download_attachment_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.message_attachments a
    join public.messages m on m.id = a.message_id
    where a.storage_path = p_name and a.status = 'ready' and m.deleted_at is null and m.quarantined_at is null
      and public.can_read_scope(m.channel_id, m.conversation_id, auth.uid())
  );
$$;

-- Search must not match quarantined content.
create or replace function public.search_messages(p_club_id text, p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_q text := left(btrim(coalesce(p_query, '')), 100);
begin
  if public.club_community_role(p_club_id, v_uid) is null then perform public.raise_denial('forbidden'); end if;
  if char_length(v_q) < 2 then
    raise exception 'Search needs at least 2 characters.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('search');
  return coalesce((
    select jsonb_agg(public.message_view(m, v_uid) order by m.created_at desc)
    from (
      select m.* from public.messages m
      join public.community_channels ch on ch.id = m.channel_id
      where ch.club_id = p_club_id and m.deleted_at is null and m.quarantined_at is null
        and to_tsvector('simple', m.content) @@ plainto_tsquery('simple', v_q)
        and public.can_read_channel(ch.id, v_uid)
      order by m.created_at desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) m), '[]'::jsonb);
end;
$$;

-- Direct selects on messages must not reveal quarantined content either.
revoke select (content) on public.messages from authenticated;

-- ----------------------------------------------------------------------------
-- 8. Data export (own data only)
-- ----------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('data_export');
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose) values (v_uid, 'account_export', v_uid::text, 'self_export');
  return jsonb_build_object(
    'generated_at', now(),
    'notice', 'This export contains personal data about you held by Teklozy. It does not include other people''s messages or private details.',
    'account', (select jsonb_build_object('user_id', u.id, 'email', u.email, 'created_at', u.created_at) from auth.users u where u.id = v_uid),
    'profile', (select jsonb_build_object('full_name', p.full_name, 'institution_name', p.institution_name, 'role', p.role, 'created_at', p.created_at) from public.profiles p where p.id = v_uid),
    'community_profile', (select to_jsonb(c) - 'user_id' from public.community_profiles c where c.user_id = v_uid),
    'age_declaration', (select jsonb_build_object('birth_date', a.birth_date, 'declared_at', a.declared_at) from public.age_declarations a where a.user_id = v_uid),
    'club_applications', coalesce((select jsonb_agg(to_jsonb(a) - 'student_id') from public.club_applications a where a.student_id = v_uid), '[]'::jsonb),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('club_id', m.club_id, 'membership_id', m.membership_id, 'role', m.community_role,
                                                                 'status', m.status, 'joined_at', m.joined_at)) from public.club_memberships m where m.student_id = v_uid), '[]'::jsonb),
    'messages_you_wrote', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'where', coalesce((select 'club ' || ch.club_id || ' #' || ch.slug from public.community_channels ch where ch.id = m.channel_id),
                                      'direct message with @' || coalesce((select p.username from public.direct_conversations d
                                         join public.community_profiles p on p.user_id = case when d.user_low = v_uid then d.user_high else d.user_low end
                                         where d.id = m.conversation_id), 'former member')),
        'content', case when m.deleted_at is null then m.content end, 'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted_at', m.deleted_at)
        order by m.created_at) from public.messages m where m.author_id = v_uid), '[]'::jsonb),
    'reactions_you_added', coalesce((select jsonb_agg(jsonb_build_object('message_id', r.message_id, 'emoji', r.emoji, 'at', r.created_at))
                                     from public.message_reactions r where r.user_id = v_uid), '[]'::jsonb),
    'attachments_you_uploaded', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'file_name', a.file_name, 'size', a.size_bytes, 'status', a.status, 'at', a.created_at))
                                          from public.message_attachments a where a.uploader_id = v_uid), '[]'::jsonb),
    'users_you_blocked', coalesce((select jsonb_agg(public.public_profile_json(b.blocked_id) ->> 'username') from public.user_blocks b where b.blocker_id = v_uid), '[]'::jsonb),
    'sanctions_on_your_account', coalesce((select jsonb_agg(jsonb_build_object('club_id', s.club_id, 'kind', s.kind, 'reason', s.reason,
                                                    'created_at', s.created_at, 'expires_at', s.expires_at, 'revoked_at', s.revoked_at))
                                           from public.member_sanctions s where s.user_id = v_uid), '[]'::jsonb),
    'consents', public.get_my_consents(),
    'policy_acceptances', coalesce((select jsonb_agg(jsonb_build_object('policy', a.policy_slug, 'version', a.policy_version, 'context', a.context, 'at', a.created_at) order by a.created_at)
                                    from public.policy_acceptances a where a.user_id = v_uid), '[]'::jsonb),
    'privacy_requests', public.list_my_privacy_requests(),
    'complaints_you_filed', public.list_my_grievances(),
    'nominee', (select to_jsonb(n) - 'user_id' from public.nominees n where n.user_id = v_uid)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 9. Erasure (executed by the process-account-deletions job, service role)
-- ----------------------------------------------------------------------------
alter table public.messages drop constraint if exists messages_deletion_kind_check;
alter table public.messages add constraint messages_deletion_kind_check check (deletion_kind in ('author', 'moderator', 'account_erased'));

-- Minimal record needed to re-apply erasures after a backup restore.
create table if not exists public.erasure_ledger (
  user_id uuid primary key,
  request_reference text,
  erased_at timestamptz not null default now()
);

-- Registration details kept after erasure only where a law requires it.
create table if not exists public.registration_retention (
  user_id uuid primary key,
  email text,
  full_name text,
  institution_name text,
  account_created_at timestamptz,
  erased_at timestamptz not null default now(),
  purge_after timestamptz not null
);

create or replace function public.perform_account_erasure(p_user uuid, p_request_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resume_paths text[];
  v_attachment_paths text[];
  v_username text;
  v_messages integer;
begin
  if public.is_under_legal_hold(p_user) then
    return jsonb_build_object('erased', false, 'reason', 'legal_hold');
  end if;

  select coalesce(array_agg(resume_storage_path) filter (where resume_storage_path is not null), '{}') into v_resume_paths
    from public.club_applications where student_id = p_user;
  select coalesce(array_agg(storage_path), '{}') into v_attachment_paths from public.message_attachments where uploader_id = p_user;
  select username into v_username from public.community_profiles where user_id = p_user;

  -- Registration data retained (restricted) only for the configured legal period.
  insert into public.registration_retention (user_id, email, full_name, institution_name, account_created_at, purge_after)
  select u.id, u.email, p.full_name, p.institution_name, u.created_at,
         now() + make_interval(days => public.privacy_setting_int('registration_retention_days_after_erasure'))
    from auth.users u left join public.profiles p on p.id = u.id where u.id = p_user
  on conflict (user_id) do nothing;

  -- Messages: content removed (not just the name), attachments, reactions and
  -- mentions dropped. Other people's messages and replies stay; previews of the
  -- erased messages show as deleted.
  update public.messages
     set content = '', deleted_at = coalesce(deleted_at, now()), deleted_by = null, deletion_kind = 'account_erased', author_id = null
   where author_id = p_user;
  get diagnostics v_messages = row_count;
  delete from public.message_reactions where user_id = p_user;
  delete from public.message_mentions where mentioned_user_id = p_user;
  update public.message_attachments set status = 'removed', rejection_reason = 'account_erased' where uploader_id = p_user;
  -- Reports: the reporter's identity is removed; snapshots of reported content
  -- follow the report retention schedule (IT Rules r.3(1)(g) preservation).
  update public.message_reports set reporter_id = null where reporter_id = p_user;
  update public.message_reports set reported_user_id = null where reported_user_id = p_user;
  update public.grievance_cases set reporter_user_id = null where reporter_user_id = p_user;
  update public.grievance_cases set subject_user_id = null where subject_user_id = p_user;
  delete from public.user_blocks where blocker_id = p_user or blocked_id = p_user;
  delete from public.channel_read_states where user_id = p_user;
  delete from public.channel_presence where user_id = p_user;
  delete from public.channel_members where user_id = p_user;
  -- Pending/declined requests involving the user go; accepted conversations keep
  -- the other participant's messages (shared history), with ours tombstoned.
  delete from public.direct_conversations where (user_low = p_user or user_high = p_user) and status <> 'accepted';
  delete from public.club_memberships where student_id = p_user;
  delete from public.event_registrations where student_id = p_user
     or lower(email) = (select lower(email) from auth.users where id = p_user);
  delete from public.contact_submissions where lower(email) = (select lower(email) from auth.users where id = p_user);
  delete from public.club_applications where student_id = p_user;
  delete from public.member_sanctions where user_id = p_user;
  delete from public.nominees where user_id = p_user;
  delete from public.age_declarations where user_id = p_user;
  delete from public.parental_consents where child_user_id = p_user;
  delete from public.resume_access_grants where actor_id = p_user;
  delete from public.user_notice_deliveries where user_id = p_user;
  update public.membership_audit_log set target_user_id = null where target_user_id = p_user;
  update public.membership_audit_log set actor_id = null where actor_id = p_user;
  delete from public.community_profiles where user_id = p_user;
  update public.profiles set full_name = '', institution_name = '' where id = p_user;

  if v_username is not null then
    insert into public.username_holds (username, held_until)
    values (v_username, now() + make_interval(days => public.privacy_setting_int('username_hold_days_after_erasure')))
    on conflict (username) do update set held_until = excluded.held_until;
  end if;

  insert into public.erasure_ledger (user_id, request_reference) values (p_user, p_request_reference)
  on conflict (user_id) do update set erased_at = now();

  return jsonb_build_object('erased', true, 'messages_tombstoned', v_messages,
                            'storage_paths', jsonb_build_object('club-resumes', to_jsonb(v_resume_paths), 'community-attachments', to_jsonb(v_attachment_paths)));
end;
$$;

-- Picks due erasure requests (cancellation window elapsed), erases DB data and
-- returns the storage paths + auth user ids for the job to delete.
create or replace function public.run_due_erasures(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_out jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  for r in select * from public.privacy_requests
            where request_type = 'erasure' and status = 'scheduled' and scheduled_for <= now()
            order by scheduled_for limit least(greatest(p_limit, 1), 100)
            for update skip locked loop
    v_result := public.perform_account_erasure(r.user_id, r.reference);
    if (v_result ->> 'erased')::boolean then
      update public.privacy_requests set status = 'completed', completed_at = now(), updated_at = now(),
             resolution = 'Account data erased. Backups expire on their own schedule; erasure is re-applied after any restore.'
       where id = r.id;
      insert into public.privacy_request_events (request_id, event, note) values (r.id, 'erased', null);
      v_out := v_out || jsonb_build_array(jsonb_build_object('user_id', r.user_id, 'reference', r.reference) || v_result);
    else
      update public.privacy_requests set status = 'in_progress', updated_at = now() where id = r.id;
      insert into public.privacy_request_events (request_id, event, note, visible_to_requester)
      values (r.id, 'blocked_by_legal_hold', 'Erasure paused because a legal obligation requires us to keep some data. A privacy officer will contact you.', true);
    end if;
  end loop;
  return v_out;
end;
$$;

-- Run after any database restore (see docs/privacy/runbooks/BACKUP_RESTORE.md).
create or replace function public.reapply_erasures_after_restore()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
  v_paths jsonb := '[]'::jsonb;
  v_res jsonb;
begin
  for r in select user_id from public.erasure_ledger loop
    if exists (select 1 from public.messages where author_id = r.user_id)
       or exists (select 1 from public.club_applications where student_id = r.user_id)
       or exists (select 1 from public.community_profiles where user_id = r.user_id)
       or exists (select 1 from auth.users where id = r.user_id) then
      v_res := public.perform_account_erasure(r.user_id, 'restore-reapply');
      v_paths := v_paths || jsonb_build_array(jsonb_build_object('user_id', r.user_id) || v_res);
      v_count := v_count + 1;
    end if;
  end loop;
  return jsonb_build_object('reapplied', v_count, 'details', v_paths);
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. Retention schedule and automated purge (approved categories only)
-- ----------------------------------------------------------------------------
create table if not exists public.retention_policies (
  category text primary key,
  description text not null,
  retention interval not null,
  trigger_event text not null,
  status text not null default 'proposed' check (status in ('proposed', 'approved')),
  basis text not null,
  approved_by uuid,
  approved_at timestamptz
);

insert into public.retention_policies (category, description, retention, trigger_event, basis) values
  ('applications_closed', 'Rejected, withdrawn or waitlisted club applications (incl. resume path)', interval '180 days', 'last update', 'Purpose (admission decision) complete; time for queries/appeals. Operator to approve.'),
  ('resumes_after_decision', 'Resume files after an application decision', interval '90 days', 'application decision', 'Resume only needed for admission review. Operator to approve.'),
  ('declined_dm_requests', 'Declined direct-message requests and their intro message', interval '30 days', 'decline', 'No ongoing purpose. Operator to approve.'),
  ('message_reports_resolved', 'Resolved/dismissed message reports incl. content snapshot', interval '180 days', 'resolution', 'IT Rules 2021 r.3(1)(g) 180-day preservation after removal. Counsel to confirm.'),
  ('grievance_cases_closed', 'Closed grievance cases and events', interval '3 years', 'closure', 'Evidence of handling and appeal window; limitation periods. Counsel to confirm.'),
  ('privacy_requests_closed', 'Completed/rejected/cancelled privacy requests', interval '1 year', 'completion', 'Evidence of handling. Operator to approve.'),
  ('moderation_actions', 'Moderation audit log entries', interval '1 year', 'creation', 'DPDP Rules r.6(1)(e)/(f) logs for one year (from 13 May 2027). Counsel to confirm.'),
  ('sensitive_access_log', 'Audit of access to sensitive records', interval '1 year', 'creation', 'DPDP Rules r.6 one-year logs (from 13 May 2027).'),
  ('membership_audit_log', 'Application/membership audit trail', interval '1 year', 'creation', 'Accountability; operator to approve.'),
  ('expired_sanctions', 'Timeouts and revoked bans', interval '1 year', 'expiry or revocation', 'Repeat-offence context. Operator to approve.'),
  ('registration_retention', 'Registration data kept after account erasure', interval '0 days', 'purge_after column', 'IT Rules 2021 r.3(1)(h) 180 days (period set in privacy_settings).'),
  ('consent_and_acceptance_records', 'Consent / policy acceptance evidence for erased accounts', interval '1 year', 'account erasure', 'Evidence of consent (DPDP Act s.6(10)). Counsel to confirm.'),
  ('erasure_ledger', 'Minimal record of erased account ids for restore re-application', interval '400 days', 'erasure', 'Must exceed the longest backup retention. Set after confirming the backup window.'),
  ('contact_submissions', 'Landing-page contact form submissions', interval '1 year', 'creation', 'Operator to approve.'),
  ('event_registrations', 'Event registrations', interval '1 year', 'event end', 'Operator to approve.'),
  ('client_metrics', 'Aggregate client metrics (no user id)', interval '30 days', 'creation', 'Operational.'),
  ('legal_holds_released', 'Released or expired legal holds', interval '1 year', 'release or expiry', 'Accountability.')
on conflict (category) do nothing;

create table if not exists public.retention_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  dry_run boolean not null,
  results jsonb not null
);

create or replace function public.retention_approved(p_category text)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select retention from public.retention_policies where category = p_category and status = 'approved';
$$;

create or replace function public.run_retention(p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v interval;
  v_results jsonb := '{}'::jsonb;
  n integer;
  v_paths text[];
begin
  -- applications_closed
  v := public.retention_approved('applications_closed');
  if v is not null then
    select count(*) into n from public.club_applications a
     where a.status in ('Rejected', 'Withdrawn', 'Waitlisted') and a.updated_at < now() - v
       and not public.is_under_legal_hold(a.student_id, 'applications');
    if not p_dry_run then
      delete from public.club_applications a
       where a.status in ('Rejected', 'Withdrawn', 'Waitlisted') and a.updated_at < now() - v
         and not public.is_under_legal_hold(a.student_id, 'applications');
    end if;
    v_results := v_results || jsonb_build_object('applications_closed', n);
  end if;

  -- resumes_after_decision: paths returned so the job deletes the objects
  v := public.retention_approved('resumes_after_decision');
  if v is not null then
    select coalesce(array_agg(a.resume_storage_path), '{}') into v_paths from public.club_applications a
     where a.resume_storage_path is not null and a.status in ('Accepted', 'Rejected', 'Withdrawn', 'Waitlisted')
       and a.updated_at < now() - v and not public.is_under_legal_hold(a.student_id, 'applications');
    if not p_dry_run then
      update public.club_applications a set resume_storage_path = null
       where a.resume_storage_path = any(v_paths);
    end if;
    v_results := v_results || jsonb_build_object('resumes_after_decision', coalesce(array_length(v_paths, 1), 0),
                                                 'resume_paths_to_delete', to_jsonb(v_paths));
  end if;

  v := public.retention_approved('declined_dm_requests');
  if v is not null then
    select count(*) into n from public.direct_conversations d where d.status = 'declined' and d.responded_at < now() - v
       and not public.is_under_legal_hold(d.user_low, 'messages') and not public.is_under_legal_hold(d.user_high, 'messages');
    if not p_dry_run then
      delete from public.direct_conversations d where d.status = 'declined' and d.responded_at < now() - v
         and not public.is_under_legal_hold(d.user_low, 'messages') and not public.is_under_legal_hold(d.user_high, 'messages');
    end if;
    v_results := v_results || jsonb_build_object('declined_dm_requests', n);
  end if;

  v := public.retention_approved('message_reports_resolved');
  if v is not null then
    select count(*) into n from public.message_reports r where r.status in ('resolved', 'dismissed') and r.handled_at < now() - v;
    if not p_dry_run then
      delete from public.message_reports r where r.status in ('resolved', 'dismissed') and r.handled_at < now() - v;
    end if;
    v_results := v_results || jsonb_build_object('message_reports_resolved', n);
  end if;

  v := public.retention_approved('grievance_cases_closed');
  if v is not null then
    select count(*) into n from public.grievance_cases c where c.status in ('closed', 'withdrawn', 'action_taken', 'no_action')
       and coalesce(c.resolved_at, c.updated_at) < now() - v
       and not exists (select 1 from public.legal_holds h where h.case_reference = c.reference and h.released_at is null and h.expires_at > now());
    if not p_dry_run then
      delete from public.grievance_cases c where c.status in ('closed', 'withdrawn', 'action_taken', 'no_action')
         and coalesce(c.resolved_at, c.updated_at) < now() - v
         and not exists (select 1 from public.legal_holds h where h.case_reference = c.reference and h.released_at is null and h.expires_at > now());
    end if;
    v_results := v_results || jsonb_build_object('grievance_cases_closed', n);
  end if;

  v := public.retention_approved('privacy_requests_closed');
  if v is not null then
    select count(*) into n from public.privacy_requests r where r.status in ('completed', 'rejected', 'cancelled') and r.completed_at < now() - v;
    if not p_dry_run then
      delete from public.privacy_requests r where r.status in ('completed', 'rejected', 'cancelled') and r.completed_at < now() - v;
    end if;
    v_results := v_results || jsonb_build_object('privacy_requests_closed', n);
  end if;

  v := public.retention_approved('moderation_actions');
  if v is not null then
    select count(*) into n from public.moderation_actions where created_at < now() - v;
    if not p_dry_run then delete from public.moderation_actions where created_at < now() - v; end if;
    v_results := v_results || jsonb_build_object('moderation_actions', n);
  end if;

  v := public.retention_approved('sensitive_access_log');
  if v is not null then
    select count(*) into n from public.sensitive_access_log where created_at < now() - v;
    if not p_dry_run then delete from public.sensitive_access_log where created_at < now() - v; end if;
    v_results := v_results || jsonb_build_object('sensitive_access_log', n);
  end if;

  v := public.retention_approved('membership_audit_log');
  if v is not null then
    select count(*) into n from public.membership_audit_log where created_at < now() - v;
    if not p_dry_run then delete from public.membership_audit_log where created_at < now() - v; end if;
    v_results := v_results || jsonb_build_object('membership_audit_log', n);
  end if;

  v := public.retention_approved('expired_sanctions');
  if v is not null then
    select count(*) into n from public.member_sanctions s
     where coalesce(s.revoked_at, s.expires_at) < now() - v and not public.is_under_legal_hold(s.user_id);
    if not p_dry_run then
      delete from public.member_sanctions s where coalesce(s.revoked_at, s.expires_at) < now() - v and not public.is_under_legal_hold(s.user_id);
    end if;
    v_results := v_results || jsonb_build_object('expired_sanctions', n);
  end if;

  if public.retention_approved('registration_retention') is not null then
    select count(*) into n from public.registration_retention r where r.purge_after < now() and not public.is_under_legal_hold(r.user_id);
    if not p_dry_run then delete from public.registration_retention r where r.purge_after < now() and not public.is_under_legal_hold(r.user_id); end if;
    v_results := v_results || jsonb_build_object('registration_retention', n);
  end if;

  v := public.retention_approved('consent_and_acceptance_records');
  if v is not null then
    select count(*) into n from public.consent_records c join public.erasure_ledger e on e.user_id = c.user_id where e.erased_at < now() - v;
    if not p_dry_run then
      delete from public.consent_records c using public.erasure_ledger e where e.user_id = c.user_id and e.erased_at < now() - v;
      delete from public.policy_acceptances a using public.erasure_ledger e where e.user_id = a.user_id and e.erased_at < now() - v;
    end if;
    v_results := v_results || jsonb_build_object('consent_and_acceptance_records', n);
  end if;

  v := public.retention_approved('erasure_ledger');
  if v is not null then
    select count(*) into n from public.erasure_ledger where erased_at < now() - v;
    if not p_dry_run then delete from public.erasure_ledger where erased_at < now() - v; end if;
    v_results := v_results || jsonb_build_object('erasure_ledger', n);
  end if;

  v := public.retention_approved('contact_submissions');
  if v is not null then
    select count(*) into n from public.contact_submissions where created_at < now() - v;
    if not p_dry_run then delete from public.contact_submissions where created_at < now() - v; end if;
    v_results := v_results || jsonb_build_object('contact_submissions', n);
  end if;

  v := public.retention_approved('event_registrations');
  if v is not null then
    select count(*) into n from public.event_registrations r join public.events e on e.id = r.event_id where e.end_date < now() - v;
    if not p_dry_run then
      delete from public.event_registrations r using public.events e where e.id = r.event_id and e.end_date < now() - v;
    end if;
    v_results := v_results || jsonb_build_object('event_registrations', n);
  end if;

  v := public.retention_approved('legal_holds_released');
  if v is not null then
    select count(*) into n from public.legal_holds where coalesce(released_at, expires_at) < now() - v;
    if not p_dry_run then delete from public.legal_holds where coalesce(released_at, expires_at) < now() - v; end if;
    v_results := v_results || jsonb_build_object('legal_holds_released', n);
  end if;

  delete from public.resume_access_grants where expires_at < now() - interval '1 day';
  delete from public.username_holds where held_until < now();

  insert into public.retention_runs (dry_run, results) values (p_dry_run, v_results);
  return v_results;
end;
$$;

create or replace function public.approve_retention_policy(p_category text, p_retention interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update public.retention_policies set retention = p_retention, status = 'approved', approved_by = auth.uid(), approved_at = now()
   where category = p_category;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'retention_policy', p_category, 'approved ' || p_retention::text);
end;
$$;

create or replace function public.set_eligibility_policy(p_mode text, p_minimum_age integer, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('manage_policies') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_mode not in ('not_configured', 'adults_only', 'minors_with_verified_parental_consent') then
    raise exception 'Unknown mode.' using errcode = '22023';
  end if;
  if p_mode = 'adults_only' and coalesce(p_minimum_age, 0) < 18 then
    raise exception 'Adults-only requires a minimum age of at least 18.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) < 10 then
    raise exception 'Record the decision reference (e.g. board/counsel approval).' using errcode = '22023';
  end if;
  update public.platform_settings set value = jsonb_build_object('mode', p_mode, 'minimum_age', p_minimum_age),
         approved_by = auth.uid(), approved_at = now(), note = p_note where key = 'eligibility';
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'platform_setting', 'eligibility', p_mode);
end;
$$;

create or replace function public.publish_policy_version(p_slug text, p_version text, p_effective_date date, p_sha256 text, p_change_class text, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('manage_policies') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  insert into public.policy_documents (slug, version, effective_date, content_sha256, change_class, requires_acceptance, summary_of_changes, published_by)
  values (p_slug, p_version, p_effective_date, p_sha256, p_change_class,
          -- Only material changes and new purposes need renewed acceptance.
          p_change_class in ('initial', 'material', 'new_purpose') and p_slug in ('terms', 'privacy', 'community_guidelines'),
          p_summary, auth.uid());
end;
$$;

-- ----------------------------------------------------------------------------
-- 11. RLS and grants (no direct browser access to any of these tables)
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['policy_documents', 'policy_acceptances', 'user_notice_deliveries', 'consent_purposes', 'consent_records',
    'platform_settings', 'age_declarations', 'parental_consents', 'username_holds', 'sensitive_access_log', 'resume_access_grants',
    'legal_holds', 'privacy_requests', 'privacy_request_events', 'privacy_settings', 'nominees', 'grievance_categories',
    'grievance_cases', 'grievance_case_events', 'erasure_ledger', 'registration_retention', 'retention_policies', 'retention_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Public, non-personal reference data.
create policy "Anyone reads policy versions" on public.policy_documents for select using (true);
grant select on public.policy_documents to anon, authenticated;
create policy "Anyone reads grievance categories" on public.grievance_categories for select using (true);
grant select (key, label, acknowledge_hours, resolve_hours, priority, requires_human_review) on public.grievance_categories to anon, authenticated;

do $$
declare f text;
begin
  -- Callable by signed-in users (each checks auth.uid() / permissions internally).
  foreach f in array array[
    'public.accept_policies(text[], text)', 'public.get_my_policy_status()', 'public.acknowledge_periodic_notice()',
    'public.set_consent(text, boolean, text)', 'public.get_my_consents()', 'public.declare_birth_date(date)',
    'public.get_my_eligibility()', 'public.request_parental_consent(text, text, text)',
    'public.record_parental_verification(uuid, boolean, text, text)', 'public.authorize_resume_access(text)',
    'public.place_legal_hold(uuid, text, text, text, integer, text)', 'public.release_legal_hold(uuid, text)',
    'public.submit_privacy_request(text, text)', 'public.request_account_erasure(text)', 'public.cancel_privacy_request(uuid)',
    'public.list_my_privacy_requests()', 'public.list_privacy_requests(text)', 'public.update_privacy_request(uuid, text, text, boolean)',
    'public.correct_my_personal_details(text, text)', 'public.set_my_nominee(text, text, text)',
    'public.list_my_grievances()', 'public.list_grievance_cases(text)', 'public.get_grievance_case(uuid)',
    'public.update_grievance_case(uuid, text, text, boolean, text, text, text)', 'public.export_my_data()',
    'public.approve_retention_policy(text, interval)', 'public.set_eligibility_policy(text, integer, text)',
    'public.publish_policy_version(text, text, date, text, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Callable without signing in (rate-limited inside).
  foreach f in array array['public.submit_grievance(text, text, uuid, text, text, text, text)', 'public.get_grievance_status(text, text)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  -- Internal helpers.
  foreach f in array array[
    'public.current_policy_version(text)', 'public.policy_acceptance_current(uuid, text)', 'public.has_consent(uuid, text)',
    'public.eligibility_setting()', 'public.is_registered_minor(uuid)', 'public.eligibility_denial(uuid)',
    'public.assert_onboarding_allowed(uuid, text)', 'public.is_under_legal_hold(uuid, text)', 'public.privacy_setting_int(text)',
    'public.retention_approved(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Service role only (scheduled jobs / runbooks).
  foreach f in array array['public.perform_account_erasure(uuid, text)', 'public.run_due_erasures(integer)',
                           'public.reapply_erasures_after_restore()', 'public.run_retention(boolean)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Storage helper re-grant (function body replaced above).
revoke execute on function public.can_read_resume_object(text) from public, anon;
grant execute on function public.can_read_resume_object(text) to authenticated;
revoke execute on function public.can_download_attachment_object(text) from public, anon;
grant execute on function public.can_download_attachment_object(text) to authenticated;
