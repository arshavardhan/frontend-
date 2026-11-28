-- ============================================================================
-- Migration 202611280009: privacy hardening after audit.
--
--  * Terms/Guidelines ACCEPTANCE vs Privacy-notice ACKNOWLEDGEMENT vs purpose
--    CONSENT are recorded as different actions.
--  * Policy versions are immutable; drafts can never be "in force"; onboarding
--    is refused until reviewed, effective versions exist.
--  * Consent withdrawal changes processing (résumés deleted, applications and
--    memberships ended, community access suspended), not just a flag.
--  * Eligibility enforced at every community entry point via access blocks.
--  * Parental consent requires guardian-side confirmation from the guardian's
--    own adult account plus officer verification under an APPROVED procedure.
--  * Grievances: high-entropy tracking tokens (no e-mail lookup), verified
--    deadline metadata, ownership, escalation, notification outbox, restricted
--    evidence, appeals, abuse-resistant quarantine, lawful-order intake.
--  * Legal holds with owner, review dates and scope-aware erasure.
--  * Erasure and storage deletion through retryable, lock-safe queues.
--  * Security event log separate from application data; statutory minimums
--    enforced when retention periods are approved.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Security event log (no message bodies, credentials or file contents)
-- ----------------------------------------------------------------------------
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  event_type text not null check (event_type ~ '^[a-z_.]{3,64}$'),
  actor_id uuid,
  subject_id uuid,
  object_ref text check (object_ref is null or char_length(object_ref) <= 200),
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) < 2000)
);
create index if not exists security_events_time_idx on public.security_events (occurred_at desc);

create or replace function public.log_security_event(p_type text, p_subject uuid, p_ref text, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.security_events (event_type, actor_id, subject_id, object_ref, details)
  values (p_type, auth.uid(), p_subject, left(p_ref, 200), coalesce(p_details, '{}'::jsonb));
$$;

create or replace function public.audit_permission_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'platform_user_permissions' then
    perform public.log_security_event(case when tg_op = 'INSERT' then 'privilege.granted' else 'privilege.revoked' end,
      coalesce(new.user_id, old.user_id), coalesce(new.permission, old.permission), '{}'::jsonb);
  elsif tg_table_name = 'platform_role_permissions' then
    perform public.log_security_event(case when tg_op = 'INSERT' then 'role_privilege.granted' else 'role_privilege.revoked' end,
      null, coalesce(new.role, old.role) || ':' || coalesce(new.permission, old.permission), '{}'::jsonb);
  elsif tg_table_name = 'profiles' then
    perform public.log_security_event('profile.role_changed', new.id, old.role || '->' || new.role, '{}'::jsonb);
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists audit_user_permissions on public.platform_user_permissions;
create trigger audit_user_permissions after insert or delete on public.platform_user_permissions
for each row execute procedure public.audit_permission_change();
drop trigger if exists audit_role_permissions on public.platform_role_permissions;
create trigger audit_role_permissions after insert or delete on public.platform_role_permissions
for each row execute procedure public.audit_permission_change();
drop trigger if exists audit_profile_role on public.profiles;
create trigger audit_profile_role after update of role on public.profiles
for each row when (old.role is distinct from new.role) execute procedure public.audit_permission_change();

-- ----------------------------------------------------------------------------
-- 1. Policies: acceptance kinds, immutability, effective versions only
-- ----------------------------------------------------------------------------
alter table public.policy_documents add column if not exists response_kind text not null default 'notice'
  check (response_kind in ('accept', 'acknowledge', 'notice'));
alter table public.policy_documents add column if not exists legal_review_reference text;
update public.policy_documents set response_kind = case slug
  when 'terms' then 'accept' when 'community_guidelines' then 'accept' when 'privacy' then 'acknowledge' else 'notice' end;
-- A draft (version ending in -draft…) can never carry an effective date.
alter table public.policy_documents drop constraint if exists policy_documents_draft_not_effective;
alter table public.policy_documents add constraint policy_documents_draft_not_effective
  check ((version ~ '-draft') = (effective_date is null));
alter table public.policy_documents drop constraint if exists policy_documents_reviewed_when_effective;
alter table public.policy_documents add constraint policy_documents_reviewed_when_effective
  check (effective_date is null or legal_review_reference is not null);

alter table public.policy_acceptances add column if not exists action text not null default 'accepted'
  check (action in ('accepted', 'acknowledged'));
update public.policy_acceptances a set action = 'acknowledged' where a.policy_slug = 'privacy';

create or replace function public.forbid_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% rows are immutable (%).', tg_table_name, tg_op using errcode = '55000';
end;
$$;
drop trigger if exists policy_documents_immutable on public.policy_documents;
create trigger policy_documents_immutable before update or delete on public.policy_documents
for each row execute procedure public.forbid_mutation();
drop trigger if exists policy_acceptances_append_only on public.policy_acceptances;
create trigger policy_acceptances_append_only before update on public.policy_acceptances
for each row execute procedure public.forbid_mutation();
drop trigger if exists consent_records_append_only on public.consent_records;
create trigger consent_records_append_only before update on public.consent_records
for each row execute procedure public.forbid_mutation();

-- Versions that may be relied on: effective ones once any exist; before the
-- first reviewed version, drafts (so pre-launch testing works) — but
-- onboarding refuses to run on drafts (see assert_onboarding_allowed).
create or replace function public.policy_in_force_exists(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.policy_documents where slug = p_slug and effective_date is not null and effective_date <= current_date);
$$;

create or replace function public.current_policy_version(p_slug text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select version from public.policy_documents d
  where d.slug = p_slug
    and case when public.policy_in_force_exists(p_slug) then d.effective_date is not null and d.effective_date <= current_date
             else d.effective_date is null end
  order by d.published_at desc, d.version desc limit 1;
$$;

create or replace function public.policy_acceptance_current(p_user uuid, p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with candidates as (
    select * from public.policy_documents d
    where d.slug = p_slug
      and case when public.policy_in_force_exists(p_slug) then d.effective_date is not null and d.effective_date <= current_date
               else d.effective_date is null end
  ), last_required as (
    select published_at from candidates where requires_acceptance order by published_at desc limit 1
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
  v_kind text;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('policy_accept');
  foreach v_slug in array p_slugs loop
    v_version := public.current_policy_version(v_slug);
    if v_version is null then raise exception 'Unknown policy %', v_slug using errcode = '22023'; end if;
    select response_kind into v_kind from public.policy_documents where slug = v_slug and version = v_version;
    if v_kind = 'notice' then continue; end if;
    -- Privacy notice is acknowledged (read), never "accepted" as consent.
    insert into public.policy_acceptances (user_id, policy_slug, policy_version, context, action)
    values (v_uid, v_slug, v_version, p_context, case when v_kind = 'acknowledge' then 'acknowledged' else 'accepted' end);
  end loop;
  return public.get_my_policy_status();
end;
$$;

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
        'in_force', d.effective_date is not null and d.effective_date <= current_date,
        'response_kind', d.response_kind,
        'requires_acceptance', d.requires_acceptance,
        'accepted_current', public.policy_acceptance_current(auth.uid(), d.slug),
        'last_accepted_version', (select a.policy_version from public.policy_acceptances a
                                  where a.user_id = auth.uid() and a.policy_slug = d.slug order by a.created_at desc limit 1)
      ) order by d.slug), '[]'::jsonb),
    'periodic_notice_due', coalesce((
      select max(n.delivered_at) < now() - interval '90 days'
      from public.user_notice_deliveries n where n.user_id = auth.uid() and n.notice_key = 'periodic_rules_notice'), true)
  )
  from public.policy_documents d
  where d.version = public.current_policy_version(d.slug);
$$;

drop function if exists public.publish_policy_version(text, text, date, text, text, text);
create or replace function public.publish_policy_version(
  p_slug text, p_version text, p_effective_date date, p_sha256 text, p_change_class text, p_summary text, p_legal_review_reference text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := case p_slug when 'terms' then 'accept' when 'community_guidelines' then 'accept' when 'privacy' then 'acknowledge' else 'notice' end;
begin
  if not public.has_platform_permission('manage_policies') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'Provide the SHA-256 of the published text.' using errcode = '22023'; end if;
  if p_version !~ '-draft' then
    if p_effective_date is null or p_effective_date < current_date then
      raise exception 'A non-draft version needs an effective date today or later.' using errcode = '22023';
    end if;
    if char_length(btrim(coalesce(p_legal_review_reference, ''))) < 5 then
      raise exception 'Record the legal review reference for a non-draft version.' using errcode = '22023';
    end if;
  end if;
  insert into public.policy_documents (slug, version, effective_date, content_sha256, change_class, requires_acceptance,
                                       summary_of_changes, published_by, response_kind, legal_review_reference)
  values (p_slug, p_version, case when p_version ~ '-draft' then null else p_effective_date end, p_sha256, p_change_class,
          -- Material changes and new purposes need renewed acceptance (Terms,
          -- Guidelines) or acknowledgement (Privacy notice). Editorial do not.
          p_change_class in ('initial', 'material', 'new_purpose') and v_kind <> 'notice',
          p_summary, auth.uid(), v_kind, nullif(btrim(coalesce(p_legal_review_reference, '')), ''));
  perform public.log_security_event('policy.published', null, p_slug || '@' || p_version, jsonb_build_object('change_class', p_change_class));
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Community access blocks (consent withdrawn / eligibility lost)
-- ----------------------------------------------------------------------------
create table if not exists public.community_access_blocks (
  user_id uuid not null,
  reason text not null check (reason in ('consent_withdrawn', 'eligibility')),
  created_at timestamptz not null default now(),
  primary key (user_id, reason)
);

create or replace function public.rotate_user_topics(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record; v_old text;
begin
  for r in select distinct club_id from public.club_memberships where student_id = p_user loop
    perform public.rotate_club_topics(r.club_id, p_reason);
  end loop;
  for r in select id from public.direct_conversations where p_user in (user_low, user_high) loop
    v_old := public.conversation_topic(r.id);
    update public.direct_conversations set topic_key = replace(gen_random_uuid()::text, '-', '') where id = r.id;
    perform public.emit_realtime(v_old, 'rekey', jsonb_build_object('conversation_id', r.id, 'reason', p_reason));
  end loop;
  perform public.emit_realtime('u:' || p_user::text, 'access_changed', jsonb_build_object('reason', p_reason));
end;
$$;

create or replace function public.refresh_community_access(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant boolean := exists (select 1 from public.community_profiles where user_id = p_user)
                           or exists (select 1 from public.club_memberships where student_id = p_user);
  v_added boolean := false;
begin
  if p_user is null then return; end if;
  -- consent
  if v_participant and exists (select 1 from public.community_profiles where user_id = p_user)
     and not public.has_consent(p_user, 'community_participation') then
    insert into public.community_access_blocks (user_id, reason) values (p_user, 'consent_withdrawn')
    on conflict do nothing;
    v_added := v_added or found;
  else
    delete from public.community_access_blocks where user_id = p_user and reason = 'consent_withdrawn';
  end if;
  -- eligibility
  if v_participant and public.eligibility_denial(p_user) is not null then
    insert into public.community_access_blocks (user_id, reason) values (p_user, 'eligibility')
    on conflict do nothing;
    v_added := v_added or found;
  else
    delete from public.community_access_blocks where user_id = p_user and reason = 'eligibility';
  end if;
  if v_added then
    delete from public.channel_presence where user_id = p_user;
    perform public.rotate_user_topics(p_user, 'access_suspended');
  end if;
end;
$$;

create or replace function public.community_access_blocked(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.community_access_blocks where user_id = p_user);
$$;

-- Every read path (channels, messages RLS, realtime, search, members) goes
-- through club_community_role / can_read_conversation.
create or replace function public.club_community_role(p_club_id text, p_user uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_role text;
begin
  if v_user is null then return null; end if;
  if exists (select 1 from public.community_access_blocks b where b.user_id = v_user) then return null; end if;
  if public.has_platform_permission('moderate_community', v_user) then return 'staff'; end if;
  if public.active_sanction(p_club_id, v_user, 'ban') then return null; end if;
  select m.community_role into v_role from public.club_memberships m
   where m.club_id = p_club_id and m.student_id = v_user and m.status = 'Active';
  if v_role is null then return null; end if;
  if not exists (select 1 from public.community_profiles p where p.user_id = v_user) then return null; end if;
  return v_role;
end;
$$;

create or replace function public.can_read_conversation(p_conversation_id uuid, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.direct_conversations d
    where d.id = p_conversation_id
      and coalesce(p_user, auth.uid()) in (d.user_low, d.user_high)
      and exists (select 1 from public.community_profiles p where p.user_id = coalesce(p_user, auth.uid()))
      and not exists (select 1 from public.community_access_blocks b where b.user_id = coalesce(p_user, auth.uid()))
  );
$$;

create or replace function public.is_community_eligible(p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.community_access_blocks b where b.user_id = coalesce(p_user, auth.uid()))
     and (exists (select 1 from public.club_memberships m where m.student_id = coalesce(p_user, auth.uid()) and m.status = 'Active')
          or public.has_platform_permission('moderate_community', coalesce(p_user, auth.uid())));
$$;

-- Posting: Terms + Guidelines accepted, consent present, no access block,
-- eligibility satisfied (also covers direct RPC/API inserts).
create or replace function public.messages_privacy_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or new.author_id is distinct from auth.uid() then return new; end if;
  if public.eligibility_denial(new.author_id) is not null then
    raise exception '%', public.eligibility_denial(new.author_id) using errcode = '42501';
  end if;
  if public.community_access_blocked(new.author_id) or not public.has_consent(new.author_id, 'community_participation') then
    raise exception 'consent_required' using errcode = '42501', hint = 'Community participation is switched off for your account. Re-enable it in the Privacy Center to post.';
  end if;
  if not public.policy_acceptance_current(new.author_id, 'terms')
     or not public.policy_acceptance_current(new.author_id, 'community_guidelines') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the updated Terms and Community Guidelines to keep posting.';
  end if;
  return new;
end;
$$;

-- Onboarding needs effective (reviewed) policies, eligibility, Terms accepted
-- and the privacy notice acknowledged.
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
  if not public.policy_in_force_exists('terms') or not public.policy_in_force_exists('privacy')
     or (p_context = 'community' and not public.policy_in_force_exists('community_guidelines')) then
    raise exception 'policies_not_in_effect' using errcode = '42501',
      hint = 'Teklozy has not yet published reviewed, effective Terms and Privacy Policy. New sign-ups are paused.';
  end if;
  if v_denial is not null then
    raise exception '%', v_denial using errcode = '42501',
      hint = case v_denial
        when 'eligibility_policy_not_configured' then 'Teklozy has not yet published its eligibility policy. New sign-ups are paused.'
        when 'age_declaration_required' then 'Confirm your date of birth to continue.'
        when 'below_minimum_age' then 'You do not meet the minimum age to use this service.'
        when 'verified_parental_consent_required' then 'A parent or lawful guardian must complete verification first.'
        else null end;
  end if;
  if not public.policy_acceptance_current(p_user, 'terms') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the current Terms of Use.';
  end if;
  if not public.policy_acceptance_current(p_user, 'privacy') then
    raise exception 'privacy_notice_acknowledgement_required' using errcode = '42501', hint = 'Read the Privacy Policy and confirm you have read it.';
  end if;
  if p_context = 'community' and not public.policy_acceptance_current(p_user, 'community_guidelines') then
    raise exception 'policy_acceptance_required' using errcode = '42501', hint = 'Review and accept the Community Guidelines.';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Storage deletion queue (retryable, lock-safe)
-- ----------------------------------------------------------------------------
create table if not exists public.storage_deletion_queue (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('club-resumes', 'community-attachments')),
  path text not null,
  owner_id uuid,
  reason text not null,
  created_at timestamptz not null default now(),
  locked_until timestamptz,
  attempts integer not null default 0,
  last_error text,
  done_at timestamptz,
  unique (bucket, path)
);
create index if not exists storage_deletion_queue_pending_idx on public.storage_deletion_queue (created_at) where done_at is null;

create or replace function public.queue_storage_deletion(p_bucket text, p_path text, p_owner uuid, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.storage_deletion_queue (bucket, path, owner_id, reason)
  select p_bucket, p_path, p_owner, p_reason where p_path is not null
  on conflict (bucket, path) do update set done_at = null, reason = excluded.reason;
$$;

-- Claims a batch for 5 minutes; concurrent workers get disjoint batches.
create or replace function public.claim_storage_deletions(p_limit integer default 100)
returns table (id bigint, bucket text, path text)
language sql
security definer
set search_path = ''
as $$
  update public.storage_deletion_queue q
     set locked_until = now() + interval '5 minutes', attempts = q.attempts + 1
   where q.id in (
     select s.id from public.storage_deletion_queue s
      where s.done_at is null and (s.locked_until is null or s.locked_until < now()) and s.attempts < 20
        -- Objects of accounts under a legal hold stay.
        and not public.is_under_legal_hold(s.owner_id)
      order by s.created_at
      limit least(greatest(p_limit, 1), 500)
      for update skip locked)
  returning q.id, q.bucket, q.path;
$$;

create or replace function public.complete_storage_deletions(p_done bigint[], p_failed bigint[] default '{}', p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.storage_deletion_queue set done_at = now(), locked_until = null, last_error = null where id = any(p_done);
  update public.storage_deletion_queue set locked_until = null, last_error = left(p_error, 300) where id = any(p_failed);
$$;

-- ----------------------------------------------------------------------------
-- 4. Consent withdrawal has downstream effects
-- ----------------------------------------------------------------------------
create or replace function public.apply_consent_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  if new.action = 'withdrawn' then
    if new.purpose_key in ('resume_processing', 'club_application') then
      for r in select id, resume_storage_path from public.club_applications
                where student_id = new.user_id and resume_storage_path is not null loop
        perform public.queue_storage_deletion('club-resumes', r.resume_storage_path, new.user_id, 'consent_withdrawn');
        delete from public.resume_access_grants where storage_path = r.resume_storage_path;
      end loop;
      update public.club_applications set resume_storage_path = null, resume_file_name = null, resume_file_size = null
       where student_id = new.user_id and resume_storage_path is not null;
    end if;
    if new.purpose_key = 'club_application' and not public.is_under_legal_hold(new.user_id, 'applications') then
      -- Withdrawing application consent withdraws from clubs: memberships end
      -- (realtime topics rotate) and application records are erased.
      delete from public.club_memberships where student_id = new.user_id;
      delete from public.club_applications where student_id = new.user_id;
      insert into public.membership_audit_log (actor_id, action, target_user_id, details)
      values (new.user_id, 'consent_withdrawn', new.user_id, '{}'::jsonb);
    end if;
    if new.purpose_key = 'community_participation' then
      perform public.refresh_community_access(new.user_id);
    end if;
    if new.purpose_key = 'marketing_updates' then
      update public.notification_outbox set status = 'suppressed', last_error = 'consent_withdrawn'
       where recipient_user_id = new.user_id and kind = 'marketing' and status = 'pending';
    end if;
  elsif new.purpose_key = 'community_participation' then
    perform public.refresh_community_access(new.user_id);
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Notification outbox (no complaint content stored; reference only)
-- ----------------------------------------------------------------------------
create table if not exists public.notification_outbox (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('grievance_update', 'content_actioned', 'staff_escalation', 'privacy_request_update', 'marketing')),
  recipient_user_id uuid,
  recipient_email text check (recipient_email is null or char_length(recipient_email) <= 254),
  reference text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'suppressed')),
  attempts integer not null default 0,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (recipient_user_id is not null or recipient_email is not null or kind = 'staff_escalation')
);
create index if not exists notification_outbox_pending_idx on public.notification_outbox (next_attempt_at) where status = 'pending';

drop trigger if exists consent_records_apply on public.consent_records;
create trigger consent_records_apply after insert on public.consent_records
for each row execute procedure public.apply_consent_change();

create or replace function public.claim_notifications(p_limit integer default 50)
returns table (id bigint, kind text, reference text, recipient_email text)
language sql
security definer
set search_path = ''
as $$
  update public.notification_outbox o
     set locked_until = now() + interval '5 minutes', attempts = o.attempts + 1
   where o.id in (select n.id from public.notification_outbox n
                   where n.status = 'pending' and n.next_attempt_at <= now()
                     and (n.locked_until is null or n.locked_until < now())
                   order by n.next_attempt_at limit least(greatest(p_limit, 1), 200) for update skip locked)
  returning o.id, o.kind, o.reference,
    -- E-mail resolved at send time; never copied into logs.
    coalesce(o.recipient_email, (select u.email from auth.users u where u.id = o.recipient_user_id));
$$;

create or replace function public.complete_notification(p_id bigint, p_sent boolean, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notification_outbox
     set status = case when p_sent then 'sent' when attempts >= 8 then 'failed' else 'pending' end,
         sent_at = case when p_sent then now() end,
         last_error = case when p_sent then null else left(p_error, 300) end,
         -- exponential backoff: 2^attempts minutes
         next_attempt_at = case when p_sent then next_attempt_at else now() + make_interval(mins => power(2, least(attempts, 10))::int) end,
         locked_until = null
   where id = p_id;
$$;

-- ----------------------------------------------------------------------------
-- 6. Eligibility: approved verification procedures and guardian confirmation
-- ----------------------------------------------------------------------------
create table if not exists public.verification_procedures (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  method text not null check (method in ('digilocker_virtual_token', 'existing_verified_adult_account', 'documented_manual_check')),
  description text not null check (char_length(description) >= 40),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'retired')),
  approval_reference text,
  approved_by uuid,
  approved_at timestamptz,
  check (status <> 'approved' or (approval_reference is not null and approved_by is not null))
);

-- Proposed (unapproved) descriptions of the Rule 10 options. Approval is a
-- human decision recorded with approve_verification_procedure().
insert into public.verification_procedures (name, method, description) values
  ('DigiLocker virtual token', 'digilocker_virtual_token',
   'Guardian confirms from their own adult Teklozy account; officer verifies identity and age using a virtual token issued through DigiLocker (DPDP Rules r.10(1)(b)(ii)). Only the token reference is stored, never documents.'),
  ('Existing verified adult account', 'existing_verified_adult_account',
   'Guardian confirms from their own Teklozy account whose identity and adulthood were previously verified under an approved procedure (DPDP Rules r.10(1)(b)(i)). Officer records the earlier verification reference.')
on conflict do nothing;

alter table public.parental_consents add column if not exists guardian_user_id uuid;
alter table public.parental_consents add column if not exists guardian_code_sha256 text;
alter table public.parental_consents add column if not exists guardian_confirmed_at timestamptz;
alter table public.parental_consents add column if not exists procedure_id uuid references public.verification_procedures(id);
alter table public.parental_consents drop constraint if exists parental_consents_status_check;
alter table public.parental_consents add constraint parental_consents_status_check
  check (status in ('pending', 'guardian_confirmed', 'verified', 'rejected', 'withdrawn'));

create or replace function public.approve_verification_procedure(p_id uuid, p_approval_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('manage_policies') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_approval_reference, ''))) < 5 then
    raise exception 'Record the approval reference (e.g. counsel opinion / board minute).' using errcode = '22023';
  end if;
  update public.verification_procedures set status = 'approved', approval_reference = btrim(p_approval_reference),
         approved_by = auth.uid(), approved_at = now() where id = p_id and status = 'proposed';
  if not found then raise exception 'Procedure not found or not proposed.' using errcode = 'P0002'; end if;
  perform public.log_security_event('verification_procedure.approved', null, p_id::text, '{}'::jsonb);
end;
$$;

drop function if exists public.request_parental_consent(text, text, text);
create or replace function public.request_parental_consent(p_guardian_name text, p_guardian_email text, p_relationship text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 32));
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
  update public.parental_consents set status = 'withdrawn', withdrawn_at = now()
   where child_user_id = v_uid and status in ('pending', 'guardian_confirmed');
  insert into public.parental_consents (child_user_id, guardian_name, guardian_email, relationship, guardian_code_sha256)
  values (v_uid, btrim(p_guardian_name), lower(btrim(p_guardian_email)), p_relationship, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'))
  returning id into v_id;
  -- The code is shown once to the child to give to the parent; only its hash is stored.
  return jsonb_build_object('id', v_id, 'guardian_code', v_code);
end;
$$;

-- Guardian, signed in to their OWN account (declared adult), confirms.
create or replace function public.confirm_parental_consent(p_guardian_code text, p_relationship text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.parental_consents;
begin
  if v_uid is null then raise exception 'Sign in to your own account first.' using errcode = '28000'; end if;
  perform public.enforce_rate_limit('grievance_lookup');
  if not exists (select 1 from public.age_declarations a where a.user_id = v_uid and public.age_of(a.birth_date) >= 18) then
    raise exception 'Only an adult account can give parental consent.' using errcode = '42501';
  end if;
  select * into v_row from public.parental_consents
   where guardian_code_sha256 = encode(sha256(convert_to(upper(btrim(coalesce(p_guardian_code, ''))), 'UTF8')), 'hex')
     and status = 'pending';
  if not found or v_row.child_user_id = v_uid then raise exception 'Code not recognised.' using errcode = 'P0002'; end if;
  update public.parental_consents set guardian_user_id = v_uid, guardian_confirmed_at = now(), status = 'guardian_confirmed',
         relationship = coalesce(p_relationship, relationship)
   where id = v_row.id;
  return jsonb_build_object('id', v_row.id, 'status', 'guardian_confirmed');
end;
$$;

drop function if exists public.record_parental_verification(uuid, boolean, text, text);
create or replace function public.record_parental_verification(p_id uuid, p_verified boolean, p_procedure_id uuid, p_evidence_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.parental_consents;
  v_proc public.verification_procedures;
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select * into v_row from public.parental_consents where id = p_id for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if auth.uid() in (v_row.child_user_id, v_row.guardian_user_id) then
    raise exception 'You cannot verify a request you are party to.' using errcode = '42501';
  end if;
  if p_verified then
    if v_row.status <> 'guardian_confirmed' then
      raise exception 'The guardian has not confirmed from their own account yet.' using errcode = '55000';
    end if;
    select * into v_proc from public.verification_procedures where id = p_procedure_id;
    if not found or v_proc.status <> 'approved' then
      raise exception 'Use an approved verification procedure.' using errcode = '55000';
    end if;
    if char_length(btrim(coalesce(p_evidence_reference, ''))) < 4 then
      raise exception 'Record the verification evidence reference (not the document).' using errcode = '22023';
    end if;
  elsif v_row.status not in ('pending', 'guardian_confirmed') then
    raise exception 'Request not open.' using errcode = '55000';
  end if;
  update public.parental_consents
     set status = case when p_verified then 'verified' else 'rejected' end,
         procedure_id = p_procedure_id, verification_method = v_proc.method,
         verification_reference = left(btrim(p_evidence_reference), 120),
         verified_by = auth.uid(), verified_at = now()
   where id = p_id;
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'parental_consent', p_id::text, case when p_verified then 'verified' else 'rejected' end);
  perform public.refresh_community_access(v_row.child_user_id);
end;
$$;

-- Guardian (or the privacy officer acting on a guardian's grievance) withdraws.
create or replace function public.withdraw_parental_consent(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.parental_consents;
begin
  select * into v_row from public.parental_consents where id = p_id for update;
  if not found or not (v_row.guardian_user_id = auth.uid() or public.has_platform_permission('privacy_officer')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.parental_consents set status = 'withdrawn', withdrawn_at = now() where id = p_id;
  perform public.refresh_community_access(v_row.child_user_id);
  perform public.log_security_event('parental_consent.withdrawn', v_row.child_user_id, p_id::text, '{}'::jsonb);
end;
$$;

create or replace function public.list_my_guardian_consents()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status, 'confirmed_at', guardian_confirmed_at,
                                               'verified_at', verified_at, 'relationship', relationship)), '[]'::jsonb)
  from public.parental_consents where guardian_user_id = auth.uid();
$$;

-- Recompute access when an age declaration changes.
create or replace function public.on_age_declaration_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.refresh_community_access(new.user_id); return new; end; $$;
drop trigger if exists age_declarations_access on public.age_declarations;
create trigger age_declarations_access after insert or update on public.age_declarations
for each row execute procedure public.on_age_declaration_change();

create or replace function public.set_eligibility_policy(p_mode text, p_minimum_age integer, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  if not public.has_platform_permission('manage_policies') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_mode not in ('not_configured', 'adults_only', 'minors_with_verified_parental_consent') then
    raise exception 'Unknown mode.' using errcode = '22023';
  end if;
  if p_mode = 'adults_only' and coalesce(p_minimum_age, 0) < 18 then
    raise exception 'Adults-only requires a minimum age of at least 18.' using errcode = '22023';
  end if;
  if p_mode = 'minors_with_verified_parental_consent' and not exists (select 1 from public.verification_procedures where status = 'approved') then
    raise exception 'Approve a parental verification procedure before admitting minors.' using errcode = '55000';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) < 10 then
    raise exception 'Record the decision reference (e.g. board/counsel approval).' using errcode = '22023';
  end if;
  update public.platform_settings set value = jsonb_build_object('mode', p_mode, 'minimum_age', p_minimum_age),
         approved_by = auth.uid(), approved_at = now(), note = p_note where key = 'eligibility';
  perform public.log_security_event('eligibility.policy_set', null, p_mode, jsonb_build_object('minimum_age', p_minimum_age));
  for r in select user_id from public.community_profiles union select student_id from public.club_memberships where student_id is not null loop
    perform public.refresh_community_access(r.user_id);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Username holds store only a hash (shorter, non-identifying)
-- ----------------------------------------------------------------------------
drop table if exists public.username_holds;
create table public.username_holds (
  username_sha256 text primary key,
  held_until timestamptz not null
);
update public.privacy_settings set value = '90', note = 'Anti-impersonation hold after erasure; only a hash of the username is kept. Operator to confirm.'
 where key = 'username_hold_days_after_erasure';

create or replace function public.username_hash(p_username text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(lower(btrim(coalesce(p_username, ''))), 'UTF8')), 'hex');
$$;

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
  if exists (select 1 from public.username_holds h where h.username_sha256 = public.username_hash(new.username) and h.held_until > now()) then
    raise exception 'username_reserved' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Legal holds: owner, review date, scope-aware erasure
-- ----------------------------------------------------------------------------
alter table public.legal_holds add column if not exists owner_id uuid;
alter table public.legal_holds add column if not exists review_due_at timestamptz;
alter table public.legal_holds add column if not exists last_reviewed_at timestamptz;

drop function if exists public.place_legal_hold(uuid, text, text, text, integer, text);
create or replace function public.place_legal_hold(
  p_user uuid, p_scope text, p_reason text, p_authority_reference text, p_expiry_days integer,
  p_owner uuid, p_review_days integer default 30, p_case_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_expiry_days is null or p_expiry_days < 1 or p_expiry_days > 730 then
    raise exception 'Holds expire within 1–730 days and must be renewed with a fresh justification.' using errcode = '22023';
  end if;
  if p_review_days is null or p_review_days < 1 or p_review_days > 90 or p_review_days > p_expiry_days then
    raise exception 'Set a review date within 90 days (and before expiry).' using errcode = '22023';
  end if;
  if p_owner is null or not public.has_platform_permission('privacy_officer', p_owner) then
    raise exception 'The hold owner must be a privacy officer.' using errcode = '22023';
  end if;
  insert into public.legal_holds (user_id, scope, case_reference, reason, authority_reference, created_by, expires_at, owner_id, review_due_at)
  values (p_user, p_scope, p_case_reference, btrim(p_reason), p_authority_reference, auth.uid(),
          now() + make_interval(days => p_expiry_days), p_owner, now() + make_interval(days => p_review_days))
  returning id into v_id;
  perform public.log_security_event('legal_hold.placed', p_user, v_id::text, jsonb_build_object('scope', p_scope, 'expiry_days', p_expiry_days));
  return v_id;
end;
$$;

create or replace function public.review_legal_hold(p_id uuid, p_note text, p_next_review_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 10 then raise exception 'Record why the hold is still needed.' using errcode = '22023'; end if;
  update public.legal_holds
     set last_reviewed_at = now(),
         review_due_at = least(expires_at, now() + make_interval(days => least(greatest(coalesce(p_next_review_days, 30), 1), 90)))
   where id = p_id and released_at is null;
  if not found then raise exception 'Active hold not found.' using errcode = 'P0002'; end if;
  perform public.log_security_event('legal_hold.reviewed', null, p_id::text, '{}'::jsonb);
end;
$$;

create or replace function public.release_legal_hold(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid;
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update public.legal_holds set released_at = now(), released_by = auth.uid() where id = p_id and released_at is null
  returning user_id into v_user;
  if not found then raise exception 'Active hold not found.' using errcode = 'P0002'; end if;
  perform public.log_security_event('legal_hold.released', v_user, p_id::text, jsonb_build_object('note', left(coalesce(p_note, ''), 200)));
  -- Paused erasures resume on the next job run.
  update public.privacy_requests set status = 'scheduled', updated_at = now()
   where user_id = v_user and request_type = 'erasure' and status = 'on_hold' and not public.is_under_legal_hold(v_user);
end;
$$;

create or replace function public.list_legal_holds()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(h) || jsonb_build_object('review_overdue', h.review_due_at < now()) order by h.review_due_at)
                   from public.legal_holds h where h.released_at is null and h.expires_at > now()), '[]'::jsonb);
end;
$$;

-- ----------------------------------------------------------------------------
-- 9. Erasure: scope-aware, queue-based, idempotent
-- ----------------------------------------------------------------------------
alter table public.privacy_requests drop constraint if exists privacy_requests_status_check;
alter table public.privacy_requests add constraint privacy_requests_status_check
  check (status in ('submitted', 'in_progress', 'scheduled', 'on_hold', 'awaiting_external', 'completed', 'rejected', 'cancelled'));
alter table public.privacy_requests add column if not exists db_erased_at timestamptz;
alter table public.privacy_requests add column if not exists auth_deleted_at timestamptz;
drop index if exists public.privacy_requests_one_open_erasure;
create unique index privacy_requests_one_open_erasure on public.privacy_requests (user_id)
  where request_type = 'erasure' and status in ('submitted', 'in_progress', 'scheduled', 'on_hold', 'awaiting_external');

alter table public.message_attachments drop constraint if exists message_attachments_status_check;
alter table public.message_attachments add constraint message_attachments_status_check
  check (status in ('pending', 'ready', 'rejected', 'removed', 'preserved'));

create or replace function public.perform_account_erasure(p_user uuid, p_request_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_messages integer := 0;
  v_hold_account boolean := public.is_under_legal_hold(p_user, 'account');
  v_hold_messages boolean := exists (select 1 from public.legal_holds h where h.user_id = p_user and h.scope = 'messages' and h.released_at is null and h.expires_at > now());
  v_hold_apps boolean := exists (select 1 from public.legal_holds h where h.user_id = p_user and h.scope = 'applications' and h.released_at is null and h.expires_at > now());
  r record;
begin
  if v_hold_account then
    return jsonb_build_object('erased', false, 'partial', false, 'held_scopes', jsonb_build_array('account'));
  end if;

  select username into v_username from public.community_profiles where user_id = p_user;

  insert into public.registration_retention (user_id, email, full_name, institution_name, account_created_at, purge_after)
  select u.id, u.email, p.full_name, p.institution_name, u.created_at,
         now() + make_interval(days => public.privacy_setting_int('registration_retention_days_after_erasure'))
    from auth.users u left join public.profiles p on p.id = u.id where u.id = p_user
  on conflict (user_id) do nothing;

  if not v_hold_messages then
    for r in select storage_path from public.message_attachments where uploader_id = p_user and status <> 'preserved' loop
      perform public.queue_storage_deletion('community-attachments', r.storage_path, p_user, 'account_erased');
    end loop;
    update public.message_attachments set status = 'removed', rejection_reason = 'account_erased'
     where uploader_id = p_user and status <> 'preserved';
    update public.messages
       set content = '', deleted_at = coalesce(deleted_at, now()), deleted_by = null, deletion_kind = 'account_erased', author_id = null
     where author_id = p_user;
    get diagnostics v_messages = row_count;
    delete from public.message_reactions where user_id = p_user;
    delete from public.message_mentions where mentioned_user_id = p_user;
    delete from public.direct_conversations where (user_low = p_user or user_high = p_user) and status <> 'accepted';
  end if;

  if not v_hold_apps then
    for r in select resume_storage_path from public.club_applications where student_id = p_user and resume_storage_path is not null loop
      perform public.queue_storage_deletion('club-resumes', r.resume_storage_path, p_user, 'account_erased');
    end loop;
    delete from public.club_memberships where student_id = p_user;
    delete from public.club_applications where student_id = p_user;
    delete from public.event_registrations where student_id = p_user
       or lower(email) = (select lower(email) from auth.users where id = p_user);
    delete from public.contact_submissions where lower(email) = (select lower(email) from auth.users where id = p_user);
  end if;

  update public.message_reports set reporter_id = null where reporter_id = p_user;
  update public.message_reports set reported_user_id = null where reported_user_id = p_user;
  update public.grievance_cases set reporter_user_id = null where reporter_user_id = p_user;
  update public.grievance_cases set subject_user_id = null where subject_user_id = p_user;
  delete from public.notification_outbox where recipient_user_id = p_user and status <> 'sent';
  delete from public.user_blocks where blocker_id = p_user or blocked_id = p_user;
  delete from public.channel_read_states where user_id = p_user;
  delete from public.channel_presence where user_id = p_user;
  delete from public.channel_members where user_id = p_user;
  delete from public.member_sanctions where user_id = p_user;
  delete from public.nominees where user_id = p_user;
  delete from public.age_declarations where user_id = p_user;
  delete from public.parental_consents where child_user_id = p_user;
  update public.parental_consents set guardian_user_id = null where guardian_user_id = p_user;
  delete from public.resume_access_grants where actor_id = p_user;
  delete from public.user_notice_deliveries where user_id = p_user;
  delete from public.community_access_blocks where user_id = p_user;
  update public.membership_audit_log set target_user_id = null where target_user_id = p_user;
  update public.membership_audit_log set actor_id = null where actor_id = p_user;
  if not v_hold_messages then
    delete from public.community_profiles where user_id = p_user;
  end if;
  update public.profiles set full_name = '', institution_name = '' where id = p_user;

  if v_username is not null and not v_hold_messages then
    insert into public.username_holds (username_sha256, held_until)
    values (public.username_hash(v_username), now() + make_interval(days => public.privacy_setting_int('username_hold_days_after_erasure')))
    on conflict (username_sha256) do update set held_until = excluded.held_until;
  end if;

  if not v_hold_messages and not v_hold_apps then
    insert into public.erasure_ledger (user_id, request_reference) values (p_user, p_request_reference)
    on conflict (user_id) do update set erased_at = now();
  end if;

  return jsonb_build_object(
    'erased', not v_hold_messages and not v_hold_apps,
    'partial', v_hold_messages or v_hold_apps,
    'held_scopes', to_jsonb(array_remove(array[case when v_hold_messages then 'messages' end, case when v_hold_apps then 'applications' end], null)),
    'messages_tombstoned', v_messages);
end;
$$;

-- Step 1 (DB): due requests → erased in DB, then 'awaiting_external' until the
-- job has deleted storage objects and the Auth user. Concurrent callers skip
-- rows locked by another worker.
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
      update public.privacy_requests set status = 'awaiting_external', db_erased_at = now(), updated_at = now() where id = r.id;
      insert into public.privacy_request_events (request_id, event, note) values (r.id, 'erased_in_database', null);
      perform public.log_security_event('erasure.database_done', null, r.reference, '{}'::jsonb);
      v_out := v_out || jsonb_build_array(jsonb_build_object('request_id', r.id, 'reference', r.reference));
    else
      update public.privacy_requests set status = 'on_hold', updated_at = now() where id = r.id;
      insert into public.privacy_request_events (request_id, event, note, visible_to_requester)
      values (r.id, 'paused_by_legal_hold',
              'Part of your data must be kept because of a legal obligation. Everything else has been erased; the rest will be erased when the obligation ends.', true);
    end if;
  end loop;
  return v_out;
end;
$$;

-- Step 2 (job): requests whose storage queue is drained and whose Auth user
-- still needs deleting. Retried every run until marked done.
create or replace function public.list_erasures_awaiting_external(p_limit integer default 20)
returns table (request_id uuid, reference text, user_id uuid, storage_pending integer)
language sql
security definer
set search_path = ''
as $$
  select r.id, r.reference, r.user_id,
         (select count(*)::int from public.storage_deletion_queue q where q.owner_id = r.user_id and q.done_at is null)
    from public.privacy_requests r
   where r.request_type = 'erasure' and r.status = 'awaiting_external'
   order by r.db_erased_at limit least(greatest(p_limit, 1), 100);
$$;

create or replace function public.complete_erasure(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare r public.privacy_requests;
begin
  select * into r from public.privacy_requests where id = p_request_id and status = 'awaiting_external' for update skip locked;
  if not found then return false; end if;
  if exists (select 1 from public.storage_deletion_queue q where q.owner_id = r.user_id and q.done_at is null) then return false; end if;
  if exists (select 1 from auth.users where id = r.user_id) then return false; end if;
  update public.privacy_requests set status = 'completed', auth_deleted_at = now(), completed_at = now(), updated_at = now(),
         resolution = 'Account data erased. Backups expire on their own schedule; erasure is re-applied after any restore.'
   where id = r.id;
  insert into public.privacy_request_events (request_id, event, note) values (r.id, 'erased', null);
  perform public.log_security_event('erasure.completed', null, r.reference, '{}'::jsonb);
  return true;
end;
$$;

create or replace function public.reapply_erasures_after_restore()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in select user_id, request_reference from public.erasure_ledger loop
    if exists (select 1 from public.messages where author_id = r.user_id)
       or exists (select 1 from public.club_applications where student_id = r.user_id)
       or exists (select 1 from public.community_profiles where user_id = r.user_id)
       or exists (select 1 from public.profiles where id = r.user_id and (full_name <> '' or institution_name <> '')) then
      perform public.perform_account_erasure(r.user_id, coalesce(r.request_reference, 'restore-reapply'));
      v_count := v_count + 1;
    end if;
  end loop;
  perform public.log_security_event('restore.erasures_reapplied', null, v_count::text, '{}'::jsonb);
  -- Auth users that reappeared are returned so the operator (or job) deletes them.
  return jsonb_build_object('reapplied', v_count,
    'auth_users_to_delete', coalesce((select jsonb_agg(e.user_id) from public.erasure_ledger e join auth.users u on u.id = e.user_id), '[]'::jsonb),
    'storage_pending', (select count(*) from public.storage_deletion_queue where done_at is null));
end;
$$;

-- Auditable restore tests.
create table if not exists public.restore_test_runs (
  id bigint generated always as identity primary key,
  performed_at timestamptz not null default now(),
  environment text not null check (environment in ('local_test', 'staging', 'production')),
  backup_reference text not null,
  backup_taken_at timestamptz,
  ledger_entries integer not null,
  reapplied integer not null,
  residual_profiles integer not null,
  passed boolean not null,
  performed_by text not null,
  notes text
);

create or replace function public.record_restore_test(p_environment text, p_backup_reference text, p_backup_taken_at timestamptz, p_performed_by text, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb := public.reapply_erasures_after_restore();
  v_residual integer;
  v_row public.restore_test_runs;
begin
  select count(*) into v_residual from public.community_profiles p join public.erasure_ledger e using (user_id);
  insert into public.restore_test_runs (environment, backup_reference, backup_taken_at, ledger_entries, reapplied, residual_profiles, passed, performed_by, notes)
  values (p_environment, p_backup_reference, p_backup_taken_at, (select count(*) from public.erasure_ledger),
          (v_res ->> 'reapplied')::int, v_residual, v_residual = 0, p_performed_by, p_notes)
  returning * into v_row;
  return to_jsonb(v_row) || jsonb_build_object('auth_users_to_delete', v_res -> 'auth_users_to_delete');
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. Grievances: verified deadline metadata, tokens, ownership, evidence
-- ----------------------------------------------------------------------------
alter table public.grievance_categories add column if not exists clock_event text;
alter table public.grievance_categories add column if not exists provision text;
alter table public.grievance_categories add column if not exists statutory boolean not null default true;
alter table public.grievance_categories add column if not exists internal_target_hours integer;
alter table public.grievance_categories add column if not exists requires_subject_attestation boolean not null default false;
alter table public.grievance_categories add column if not exists staff_only boolean not null default false;

-- Re-seeded after re-reading MeitY's consolidated IT Rules (updated 10.02.2026).
-- resolve_hours = statutory outer limit; internal_target_hours = our own faster target.
delete from public.grievance_categories where key not in (select distinct category from public.grievance_cases);
insert into public.grievance_categories (key, label, acknowledge_hours, resolve_hours, priority, auto_quarantine, basis, clock_event, provision, statutory, internal_target_hours, requires_subject_attestation, staff_only) values
  ('ncii', 'Intimate or sexual images of you (or someone you act for), including morphed or AI-made images', 24, 2, 'urgent', true,
   'IT Rules r.3(2)(b): take all reasonable and practicable measures to remove or disable access within 2 hours.', 'receipt of complaint by the individual or a person on their behalf', 'IT Rules 2021 r.3(2)(b) (G.S.R. 120(E), in force 20.02.2026)', true, null, true, false),
  ('impersonation', 'Impersonation of you (or someone you act for) in electronic form', 24, 2, 'urgent', false,
   'IT Rules r.3(2)(b) covers content in the nature of impersonation of the complaining individual: 2 hours.', 'receipt of complaint by the individual or a person on their behalf', 'IT Rules 2021 r.3(2)(b) (G.S.R. 120(E))', true, null, true, false),
  ('csam', 'Child sexual abuse material', 24, 36, 'urgent', true,
   'Removal request for r.3(1)(b) content: 36 hours (r.3(2)(a)(i) proviso). POCSO ss.19–21 reporting duty applies separately. 2-hour figure is an internal target, not a statutory deadline.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i) proviso; IT Act s.67B; POCSO Act ss.19–21', true, 2, false, false),
  ('harassment', 'Harassment, threats or hate', 24, 36, 'high', false,
   'Removal request for r.3(1)(b) content: resolve within 36 hours.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i) proviso (G.S.R. 120(E))', true, null, false, false),
  ('doxxing', 'Sharing someone''s private information (doxxing)', 24, 36, 'high', false,
   'Removal request for privacy-invasive content (r.3(1)(b)(ii)): 36 hours.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i) proviso', true, null, false, false),
  ('unlawful_content', 'Other potentially unlawful content, including impersonation of someone else', 24, 36, 'high', false,
   'Removal requests under r.3(1)(b) other than sub-clauses (i), (iv), (xi): 36 hours.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i) proviso', true, null, false, false),
  ('synthetic_media', 'Deceptive synthetic or AI-generated media', 24, 36, 'high', false,
   'Removal request for r.3(1)(b) content: 36 hours.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i) proviso', true, null, false, false),
  ('copyright', 'Copyright, trademark or patent complaint', 24, 168, 'normal', false,
   'r.3(1)(b)(iv) is excepted from the 36-hour proviso: general 7-day resolution applies.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i)', true, null, false, false),
  ('privacy', 'Privacy or personal-data grievance', 24, 168, 'normal', false,
   'Acknowledge in 24 hours, resolve in 7 days. DPDP Rules r.14(3) 90-day outer limit applies from May 2027 (shorter IT Rules limit still applies).', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i)', true, null, false, false),
  ('account', 'Account, membership or moderation complaint, including appeals', 24, 168, 'normal', false,
   'Acknowledge in 24 hours, resolve in 7 days.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i)', true, null, false, false),
  ('parental_request', 'Request from a parent or guardian', 24, 168, 'high', false,
   'Grievance timeline (r.3(2)(a)(i)); DPDP s.9 / r.10 from May 2027.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i)', true, null, false, false),
  ('other', 'Something else', 24, 168, 'normal', false,
   'Acknowledge in 24 hours, resolve in 7 days.', 'receipt of complaint', 'IT Rules 2021 r.3(2)(a)(i)', true, null, false, false),
  ('lawful_order', 'Court order or authorised Government/police intimation to remove (staff intake)', 1, 3, 'urgent', false,
   'Remove or disable within 3 hours of actual knowledge, which arises only by court order or written intimation from an authorised officer (≥ Joint Secretary, or Director where none; police ≥ DIG specially authorised).', 'receipt of the order or intimation (actual knowledge)', 'IT Rules 2021 r.3(1)(d) (G.S.R. 775(E) w.e.f. 15.11.2025; "three hours" by G.S.R. 120(E))', true, null, false, true),
  ('information_request', 'Order for information or assistance from an authorised agency (staff intake)', 1, 72, 'urgent', false,
   'Provide information or assistance as soon as possible and not later than 72 hours.', 'receipt of the order', 'IT Rules 2021 r.3(1)(j)', true, null, false, true)
on conflict (key) do update set label = excluded.label, acknowledge_hours = excluded.acknowledge_hours, resolve_hours = excluded.resolve_hours,
  priority = excluded.priority, auto_quarantine = excluded.auto_quarantine, basis = excluded.basis, clock_event = excluded.clock_event,
  provision = excluded.provision, statutory = excluded.statutory, internal_target_hours = excluded.internal_target_hours,
  requires_subject_attestation = excluded.requires_subject_attestation, staff_only = excluded.staff_only;
grant select (key, label, acknowledge_hours, resolve_hours, priority, requires_human_review, clock_event, provision,
              internal_target_hours, requires_subject_attestation, staff_only) on public.grievance_categories to anon, authenticated;

alter table public.grievance_cases add column if not exists tracking_token_sha256 text;
alter table public.grievance_cases add column if not exists clock_started_at timestamptz;
alter table public.grievance_cases add column if not exists target_due_at timestamptz;
alter table public.grievance_cases add column if not exists escalated_at timestamptz;
alter table public.grievance_cases add column if not exists appeal_of uuid references public.grievance_cases(id) on delete set null;
alter table public.grievance_cases add column if not exists subject_attested boolean not null default false;
alter table public.grievance_cases add column if not exists authority_reference text;
alter table public.grievance_cases add column if not exists decided_by uuid;
alter table public.grievance_cases drop constraint if exists grievance_cases_check;
alter table public.grievance_cases add constraint grievance_cases_contact_check
  check (reporter_user_id is not null or reporter_email is not null or category in ('lawful_order', 'information_request'));
update public.grievance_cases set clock_started_at = created_at where clock_started_at is null;

create table if not exists public.grievance_evidence (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.grievance_cases(id) on delete cascade,
  message_id uuid,
  author_id uuid,
  content_snapshot text,
  attachment_paths text[] not null default '{}',
  captured_at timestamptz not null default now(),
  captured_reason text not null
);

create or replace function public.capture_message_evidence(p_case uuid, p_message uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_msg public.messages; v_paths text[];
begin
  select * into v_msg from public.messages where id = p_message;
  if not found or exists (select 1 from public.grievance_evidence where case_id = p_case and message_id = p_message) then return; end if;
  select coalesce(array_agg(storage_path), '{}') into v_paths from public.message_attachments where message_id = p_message;
  insert into public.grievance_evidence (case_id, message_id, author_id, content_snapshot, attachment_paths, captured_reason)
  values (p_case, p_message, v_msg.author_id, nullif(v_msg.content, ''), v_paths, p_reason);
end;
$$;

create or replace function public.new_tracking_token()
returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

drop function if exists public.submit_grievance(text, text, uuid, text, text, text, text);
create or replace function public.submit_grievance(
  p_category text, p_description text, p_message_id uuid default null, p_content_location text default null,
  p_subject_username text default null, p_reporter_name text default null, p_reporter_email text default null,
  p_subject_attested boolean default false, p_appeal_reference text default null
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
  v_token text := public.new_tracking_token();
  v_appeal public.grievance_cases;
  v_quarantined boolean := false;
begin
  select * into v_cat from public.grievance_categories where key = p_category;
  if not found or v_cat.staff_only then raise exception 'Choose a complaint category.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_description, ''))) < 10 then
    raise exception 'Describe the problem in at least 10 characters.' using errcode = '22023';
  end if;
  if v_cat.requires_subject_attestation and not coalesce(p_subject_attested, false) then
    raise exception 'Confirm that the content shows you, or someone you are acting for.' using errcode = '22023';
  end if;
  if v_uid is null then
    if v_email is null or v_email !~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$' then
      raise exception 'Enter a valid e-mail so we can reply.' using errcode = '22023';
    end if;
    perform public.enforce_rate_limit('grievance_submit_anon_global', '00000000-0000-0000-0000-000000000000'::uuid);
    perform public.enforce_rate_limit('grievance_submit', md5('grievance:' || v_email)::uuid);
  else
    perform public.enforce_rate_limit('grievance_submit');
    v_email := null;
  end if;

  if p_appeal_reference is not null then
    select * into v_appeal from public.grievance_cases where reference = upper(btrim(p_appeal_reference));
    if not found or v_uid is null or v_uid not in (coalesce(v_appeal.reporter_user_id, '00000000-0000-0000-0000-000000000000'::uuid),
                                                   coalesce(v_appeal.subject_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) then
      raise exception 'You can only appeal a decision on your own complaint or your own content.' using errcode = '42501';
    end if;
  end if;

  if p_message_id is not null and v_uid is not null then
    select * into v_msg from public.messages where id = p_message_id;
    if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
      raise exception 'Message not found.' using errcode = 'P0002';
    end if;
    v_subject := v_msg.author_id;
  end if;
  if v_subject is null and p_subject_username is not null then
    select user_id into v_subject from public.community_profiles where username = public.normalize_username(p_subject_username);
  end if;

  insert into public.grievance_cases (reference, category, priority, reporter_user_id, reporter_name, reporter_email,
    subject_user_id, message_id, content_location, description, clock_started_at, acknowledge_due_at, resolve_due_at, target_due_at,
    status, acknowledged_at, tracking_token_sha256, subject_attested, appeal_of)
  values (public.new_reference('GRV'), v_cat.key, v_cat.priority, v_uid,
          nullif(left(btrim(coalesce(p_reporter_name, '')), 120), ''), v_email,
          v_subject, v_msg.id, nullif(left(btrim(coalesce(p_content_location, '')), 500), ''),
          left(btrim(p_description), 4000), now(),
          now() + make_interval(hours => v_cat.acknowledge_hours), now() + make_interval(hours => v_cat.resolve_hours),
          case when v_cat.internal_target_hours is not null then now() + make_interval(hours => v_cat.internal_target_hours) end,
          'acknowledged', now(), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), coalesce(p_subject_attested, false), v_appeal.id)
  returning * into v_case;
  insert into public.grievance_case_events (case_id, actor_id, event, note, visible_to_reporter)
  values (v_case.id, v_uid, 'acknowledged', 'Complaint received. Reference ' || v_case.reference || '.', true);
  if v_appeal.id is not null then
    insert into public.grievance_case_events (case_id, actor_id, event, note) values (v_appeal.id, v_uid, 'appealed', v_case.reference);
  end if;

  if v_msg.id is not null then
    perform public.capture_message_evidence(v_case.id, v_msg.id, 'reported');
    -- Abuse-resistant automatic hiding: only urgent categories, signed-in
    -- reporters who can see the message, attestation where required, at most
    -- a few per reporter per day; preserved evidence; reversible by staff.
    if v_cat.auto_quarantine and public.try_rate_limit('grievance_quarantine') then
      update public.messages set quarantined_at = now(), quarantine_case_id = v_case.id where id = v_msg.id and quarantined_at is null;
      v_quarantined := found;
      if v_quarantined then
        insert into public.grievance_case_events (case_id, event, note) values (v_case.id, 'auto_quarantine', 'Referenced message hidden pending human review.');
      end if;
    end if;
  end if;

  return jsonb_build_object('reference', v_case.reference, 'tracking_token', v_token, 'category', v_case.category,
                            'status', v_case.status, 'acknowledge_due_at', v_case.acknowledge_due_at,
                            'resolve_due_at', v_case.resolve_due_at, 'hidden_pending_review', v_quarantined);
end;
$$;

insert into public.rate_limit_policies (action, max_count, window_seconds) values ('grievance_quarantine', 3, 86400)
on conflict (action) do nothing;

drop function if exists public.get_grievance_status(text, text);
create or replace function public.get_grievance_status(p_reference text, p_tracking_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_case public.grievance_cases;
begin
  perform public.enforce_rate_limit('grievance_lookup', coalesce(auth.uid(), md5('lookup:' || upper(coalesce(p_reference, '')))::uuid));
  select * into v_case from public.grievance_cases where reference = upper(btrim(coalesce(p_reference, '')));
  if not found or not coalesce(
       (auth.uid() is not null and v_case.reporter_user_id = auth.uid())
       or (p_tracking_token is not null and v_case.tracking_token_sha256 = encode(sha256(convert_to(btrim(p_tracking_token), 'UTF8')), 'hex')),
       false) then
    return null;   -- identical response for unknown reference and wrong token
  end if;
  return jsonb_build_object('reference', v_case.reference, 'status', v_case.status,
    'created_at', v_case.created_at, 'resolve_due_at', v_case.resolve_due_at, 'resolved_at', v_case.resolved_at,
    'decision_note', v_case.decision_public_note,
    'events', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'at', e.created_at) order by e.created_at)
                        from public.grievance_case_events e where e.case_id = v_case.id and e.visible_to_reporter), '[]'::jsonb));
end;
$$;

-- Staff intake of court orders / authorised intimations / information orders.
create or replace function public.log_lawful_order(p_kind text, p_received_at timestamptz, p_authority_reference text, p_issuer_verified boolean, p_description text, p_subject_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_cat public.grievance_categories; v_case public.grievance_cases;
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select * into v_cat from public.grievance_categories where key = p_kind and staff_only;
  if not found then raise exception 'Unknown order type.' using errcode = '22023'; end if;
  if p_received_at is null or p_received_at > now() + interval '5 minutes' then
    raise exception 'Enter when the order was received (the clock starts then).' using errcode = '22023';
  end if;
  if not coalesce(p_issuer_verified, false) then
    raise exception 'Verify the issuing authority (court, or officer of the required rank authorised in writing) before logging.' using errcode = '22023';
  end if;
  insert into public.grievance_cases (reference, category, priority, subject_user_id, description, clock_started_at,
    acknowledge_due_at, resolve_due_at, status, acknowledged_at, authority_reference, assigned_to, created_at)
  values (public.new_reference('ORD'), v_cat.key, 'urgent', p_subject_user, left(btrim(p_description), 4000), p_received_at,
          p_received_at + make_interval(hours => v_cat.acknowledge_hours), p_received_at + make_interval(hours => v_cat.resolve_hours),
          'in_review', now(), left(p_authority_reference, 200), auth.uid(), now())
  returning * into v_case;
  insert into public.grievance_case_events (case_id, actor_id, event, note) values (v_case.id, auth.uid(), 'order_logged', p_authority_reference);
  perform public.log_security_event('lawful_order.logged', p_subject_user, v_case.reference, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('id', v_case.id, 'reference', v_case.reference, 'resolve_due_at', v_case.resolve_due_at);
end;
$$;

create or replace function public.assign_grievance_case(p_case_id uuid, p_assignee uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_assignee is not null and not public.has_platform_permission('handle_grievances', p_assignee) then
    raise exception 'The assignee must be a grievance handler.' using errcode = '22023';
  end if;
  update public.grievance_cases set assigned_to = p_assignee, updated_at = now() where id = p_case_id;
  if not found then raise exception 'Case not found.' using errcode = 'P0002'; end if;
  insert into public.grievance_case_events (case_id, actor_id, event, note) values (p_case_id, auth.uid(), 'assigned', coalesce(p_assignee::text, 'unassigned'));
end;
$$;

-- Escalates overdue open cases once; staff notification carries the reference only.
create or replace function public.escalate_overdue_grievances()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare r record; n integer := 0;
begin
  for r in select id, reference from public.grievance_cases
            where escalated_at is null and status not in ('action_taken', 'no_action', 'closed', 'withdrawn')
              and (resolve_due_at < now() or (target_due_at is not null and target_due_at < now())
                   or (assigned_to is null and created_at < now() - interval '1 hour' and priority = 'urgent'))
            for update skip locked loop
    update public.grievance_cases set escalated_at = now(), status = case when status in ('received', 'acknowledged') then 'escalated' else status end where id = r.id;
    insert into public.grievance_case_events (case_id, event, note) values (r.id, 'auto_escalated', 'Deadline or target passed, or urgent case unassigned.');
    insert into public.notification_outbox (kind, reference) values ('staff_escalation', r.reference);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.list_grievance_cases(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'reference', c.reference, 'category', c.category, 'priority', c.priority, 'status', c.status,
        'created_at', c.created_at, 'clock_started_at', c.clock_started_at, 'acknowledge_due_at', c.acknowledge_due_at,
        'resolve_due_at', c.resolve_due_at, 'target_due_at', c.target_due_at,
        'overdue', c.resolve_due_at < now() and c.status not in ('action_taken', 'no_action', 'closed', 'withdrawn'),
        'escalated', c.escalated_at is not null, 'assigned_to_me', c.assigned_to = auth.uid(), 'assigned', c.assigned_to is not null,
        'has_message', c.message_id is not null, 'is_appeal', c.appeal_of is not null) order by
          case c.priority when 'urgent' then 0 when 'high' then 1 else 2 end, c.resolve_due_at)
      from public.grievance_cases c
      where (p_status is null and c.status not in ('closed', 'withdrawn')) or c.status = p_status), '[]'::jsonb),
    'undelivered_notifications', (select count(*) from public.notification_outbox o where o.status in ('pending', 'failed') and o.attempts > 0));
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
  v_hide boolean;
begin
  if not public.has_platform_permission('handle_grievances') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select * into v_case from public.grievance_cases where id = p_case_id;
  if not found then raise exception 'Case not found.' using errcode = 'P0002'; end if;
  v_hide := v_case.category = 'csam';
  insert into public.sensitive_access_log (actor_id, resource_type, resource_id, purpose)
  values (auth.uid(), 'grievance_case', v_case.reference, 'case_review');
  select * into v_msg from public.messages where id = v_case.message_id;
  return (to_jsonb(v_case) - 'tracking_token_sha256') || jsonb_build_object(
    'reporter', case when v_case.reporter_user_id is null then null else public.public_profile_json(v_case.reporter_user_id) end,
    'subject', case when v_case.subject_user_id is null then null else public.public_profile_json(v_case.subject_user_id) end,
    'message', case when v_msg.id is null then null else jsonb_build_object(
        'id', v_msg.id, 'content', case when v_hide then null else v_msg.content end, 'created_at', v_msg.created_at,
        'deleted_at', v_msg.deleted_at, 'quarantined_at', v_msg.quarantined_at, 'is_direct_message', v_msg.conversation_id is not null) end,
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('captured_at', e.captured_at, 'reason', e.captured_reason,
                           'content', case when v_hide then null else e.content_snapshot end,
                           'attachments', coalesce(array_length(e.attachment_paths, 1), 0)))
                          from public.grievance_evidence e where e.case_id = v_case.id), '[]'::jsonb),
    'legal_hold', public.is_under_legal_hold(v_case.subject_user_id),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('kind', o.kind, 'status', o.status, 'attempts', o.attempts, 'last_error', o.last_error))
                               from public.notification_outbox o where o.reference = v_case.reference), '[]'::jsonb),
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
  if v_case.reporter_user_id = auth.uid() or v_case.subject_user_id = auth.uid() then
    raise exception 'You cannot decide a case you are party to.' using errcode = '42501';
  end if;
  if p_status in ('action_taken', 'no_action') and (p_decision is null or char_length(btrim(p_decision)) < 5) then
    raise exception 'Record the decision and reason (human review is required).' using errcode = '22023';
  end if;

  if p_message_action = 'remove' and v_case.message_id is not null then
    perform public.capture_message_evidence(v_case.id, v_case.message_id, 'before_removal');
    -- Attachments are preserved as evidence (r.3(1)(g), 180 days) rather than deleted.
    update public.message_attachments set status = 'preserved', rejection_reason = 'grievance_' || v_case.reference where message_id = v_case.message_id;
    update public.messages set content = '', deleted_at = coalesce(deleted_at, now()), deleted_by = auth.uid(), deletion_kind = 'moderator'
     where id = v_case.message_id;
    if v_case.subject_user_id is not null then
      insert into public.notification_outbox (kind, recipient_user_id, reference) values ('content_actioned', v_case.subject_user_id, v_case.reference);
    end if;
  elsif p_message_action = 'restore' and v_case.message_id is not null then
    update public.messages set quarantined_at = null, quarantine_case_id = null where id = v_case.message_id and deleted_at is null;
  end if;

  update public.grievance_cases
     set status = p_status, assigned_to = coalesce(assigned_to, auth.uid()), updated_at = now(),
         decision = coalesce(nullif(btrim(coalesce(p_decision, '')), ''), decision),
         decision_public_note = coalesce(nullif(btrim(coalesce(p_public_note, '')), ''), decision_public_note),
         decided_by = case when p_status in ('action_taken', 'no_action') then auth.uid() else decided_by end,
         resolved_at = case when p_status in ('action_taken', 'no_action', 'closed') then coalesce(resolved_at, now()) else resolved_at end
   where id = p_case_id;
  insert into public.grievance_case_events (case_id, actor_id, event, note, visible_to_reporter)
  values (p_case_id, auth.uid(), p_status || coalesce(':' || p_message_action, ''), left(p_note, 4000), p_visible_to_reporter);
  if p_visible_to_reporter and (v_case.reporter_user_id is not null or v_case.reporter_email is not null) then
    insert into public.notification_outbox (kind, recipient_user_id, recipient_email, reference)
    values ('grievance_update', v_case.reporter_user_id, v_case.reporter_email, v_case.reference);
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 11. Retention: statutory minimums; new categories; queue-based storage
-- ----------------------------------------------------------------------------
insert into public.retention_policies (category, description, retention, trigger_event, basis) values
  ('security_events', 'Security event log (no content or credentials)', interval '180 days', 'creation',
   'CERT-In Directions 28.04.2022 para (iv): 180 days minimum. Location requirement: see legal matrix.'),
  ('grievance_evidence', 'Evidence snapshots and preserved attachments of closed cases', interval '180 days', 'case closure',
   'IT Rules r.3(1)(g): preserve removed information 180 days.'),
  ('notification_outbox', 'Sent/failed/suppressed notification records (reference only)', interval '90 days', 'creation', 'Delivery troubleshooting.'),
  ('storage_deletion_queue', 'Completed storage-deletion records', interval '90 days', 'completion', 'Proof that objects were deleted.')
on conflict (category) do nothing;

create or replace function public.approve_retention_policy(p_category text, p_retention interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min interval := case p_category
    when 'security_events' then interval '180 days'          -- CERT-In
    when 'message_reports_resolved' then interval '180 days' -- IT Rules r.3(1)(g)
    when 'grievance_evidence' then interval '180 days'       -- IT Rules r.3(1)(g)
    when 'sensitive_access_log' then interval '1 year'       -- DPDP Rules r.6 (from May 2027)
    when 'moderation_actions' then interval '1 year'
    when 'erasure_ledger' then interval '35 days'            -- must exceed backup window (set higher)
    else interval '1 day' end;
begin
  if not public.has_platform_permission('privacy_officer') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_category <> 'registration_retention' and p_retention < v_min then
    raise exception 'Retention for % cannot be shorter than %.', p_category, v_min using errcode = '22023';
  end if;
  update public.retention_policies set retention = p_retention, status = 'approved', approved_by = auth.uid(), approved_at = now()
   where category = p_category;
  if not found then raise exception 'Unknown category.' using errcode = 'P0002'; end if;
  perform public.log_security_event('retention.approved', null, p_category, jsonb_build_object('retention', p_retention::text));
end;
$$;

create or replace function public.run_retention_extra(p_dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v interval; n integer; r record; v_out jsonb := '{}'::jsonb;
begin
  v := public.retention_approved('security_events');
  if v is not null then
    select count(*) into n from public.security_events where occurred_at < now() - v;
    if not p_dry_run then delete from public.security_events where occurred_at < now() - v; end if;
    v_out := v_out || jsonb_build_object('security_events', n);
  end if;
  v := public.retention_approved('grievance_evidence');
  if v is not null then
    select count(*) into n from public.grievance_evidence e join public.grievance_cases c on c.id = e.case_id
     where c.resolved_at < now() - v
       and not exists (select 1 from public.legal_holds h where h.case_reference = c.reference and h.released_at is null and h.expires_at > now());
    if not p_dry_run then
      for r in select e.id, unnest(e.attachment_paths) as path from public.grievance_evidence e join public.grievance_cases c on c.id = e.case_id
                where c.resolved_at < now() - v
                  and not exists (select 1 from public.legal_holds h where h.case_reference = c.reference and h.released_at is null and h.expires_at > now()) loop
        perform public.queue_storage_deletion('community-attachments', r.path, null, 'evidence_retention');
      end loop;
      delete from public.grievance_evidence e using public.grievance_cases c where c.id = e.case_id and c.resolved_at < now() - v
        and not exists (select 1 from public.legal_holds h where h.case_reference = c.reference and h.released_at is null and h.expires_at > now());
    end if;
    v_out := v_out || jsonb_build_object('grievance_evidence', n);
  end if;
  v := public.retention_approved('notification_outbox');
  if v is not null then
    select count(*) into n from public.notification_outbox where status <> 'pending' and created_at < now() - v;
    if not p_dry_run then delete from public.notification_outbox where status <> 'pending' and created_at < now() - v; end if;
    v_out := v_out || jsonb_build_object('notification_outbox', n);
  end if;
  v := public.retention_approved('storage_deletion_queue');
  if v is not null then
    select count(*) into n from public.storage_deletion_queue where done_at < now() - v;
    if not p_dry_run then delete from public.storage_deletion_queue where done_at < now() - v; end if;
    v_out := v_out || jsonb_build_object('storage_deletion_queue', n);
  end if;
  v := public.retention_approved('client_metrics');
  if v is not null then
    select count(*) into n from public.community_client_metrics where recorded_at < now() - v;
    if not p_dry_run then delete from public.community_client_metrics where recorded_at < now() - v; end if;
    v_out := v_out || jsonb_build_object('client_metrics', n);
  end if;
  delete from public.username_holds where held_until < now();
  return v_out;
end;
$$;

-- Wrap run_retention: résumé objects go through the queue, extra categories run.
create or replace function public.run_retention_all(p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_base jsonb; v_extra jsonb; p text;
begin
  v_base := public.run_retention(p_dry_run);
  if not p_dry_run then
    for p in select jsonb_array_elements_text(coalesce(v_base -> 'resume_paths_to_delete', '[]'::jsonb)) loop
      perform public.queue_storage_deletion('club-resumes', p, null, 'retention');
    end loop;
  end if;
  v_extra := public.run_retention_extra(p_dry_run);
  update public.retention_runs set results = results || v_extra where id = (select max(id) from public.retention_runs);
  return (v_base - 'resume_paths_to_delete') || v_extra;
end;
$$;

-- ----------------------------------------------------------------------------
-- 12. Export includes guardian/parental data; minimal and own-only
-- ----------------------------------------------------------------------------
create or replace function public.export_my_data_v2()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb := public.export_my_data();
begin
  return v || jsonb_build_object(
    'parental_consent_requests_as_child', coalesce((select jsonb_agg(jsonb_build_object('status', p.status, 'relationship', p.relationship,
        'created_at', p.created_at, 'verified_at', p.verified_at)) from public.parental_consents p where p.child_user_id = auth.uid()), '[]'::jsonb),
    'consents_you_gave_as_guardian', public.list_my_guardian_consents(),
    'community_access_suspended', public.community_access_blocked(auth.uid()));
end;
$$;

-- ----------------------------------------------------------------------------
-- 13. RLS and grants
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['security_events', 'community_access_blocks', 'storage_deletion_queue', 'notification_outbox',
    'verification_procedures', 'username_holds', 'grievance_evidence', 'restore_test_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.publish_policy_version(text, text, date, text, text, text, text)', 'public.approve_verification_procedure(uuid, text)',
    'public.request_parental_consent(text, text, text)', 'public.confirm_parental_consent(text, text)',
    'public.record_parental_verification(uuid, boolean, uuid, text)', 'public.withdraw_parental_consent(uuid)',
    'public.list_my_guardian_consents()', 'public.place_legal_hold(uuid, text, text, text, integer, uuid, integer, text)',
    'public.review_legal_hold(uuid, text, integer)', 'public.list_legal_holds()', 'public.log_lawful_order(text, timestamptz, text, boolean, text, uuid)',
    'public.assign_grievance_case(uuid, uuid)', 'public.export_my_data_v2()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.submit_grievance(text, text, uuid, text, text, text, text, boolean, text)', 'public.get_grievance_status(text, text)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.log_security_event(text, uuid, text, jsonb)', 'public.policy_in_force_exists(text)', 'public.rotate_user_topics(uuid, text)',
    'public.refresh_community_access(uuid)', 'public.community_access_blocked(uuid)', 'public.queue_storage_deletion(text, text, uuid, text)',
    'public.capture_message_evidence(uuid, uuid, text)', 'public.new_tracking_token()', 'public.username_hash(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.claim_storage_deletions(integer)', 'public.complete_storage_deletions(bigint[], bigint[], text)',
    'public.claim_notifications(integer)', 'public.complete_notification(bigint, boolean, text)',
    'public.list_erasures_awaiting_external(integer)', 'public.complete_erasure(uuid)', 'public.escalate_overdue_grievances()',
    'public.run_retention_all(boolean)', 'public.run_retention_extra(boolean)', 'public.record_restore_test(text, text, timestamptz, text, text)',
    'public.reapply_erasures_after_restore()', 'public.run_due_erasures(integer)', 'public.perform_account_erasure(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
