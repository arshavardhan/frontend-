-- ==============================================================================
-- Teklozy Hackathon 2026: secure Cashfree payments for team registration
-- Migration: 202611290002_hackathon_cashfree_hardening.sql
--
-- Builds on 202611290001 (hackathon_teams / hackathon_participants). It:
--   1. Removes 202611290001's anonymous policies. They let anyone read every
--      team's emails and phone numbers and insert teams already marked
--      Paid / Confirmed.
--   2. Adds a private `payments` schema (not exposed through the Data API)
--      holding server-side checkout configuration, Cashfree order attempts,
--      verified transactions, deduplicated webhook receipts, refunds and an
--      audit log.
--   3. Lets browsers act only through narrow RPCs: read the public checkout
--      configuration, create or update their own unpaid registration, read
--      their own safe summary, and (staff only) list payments.
--   4. Lets only service_role (Edge Functions) change payment state. Every
--      change goes through payments.apply_provider_state(), which never
--      downgrades a paid registration.
--
-- Money is stored as integer minor units (paise). Paid checkout stays off
-- until every required business value is set in payments.event_config and
-- checkout_enabled is switched on by staff.
-- ==============================================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Close the holes left by 202611290001
-- ------------------------------------------------------------------------------
drop policy if exists "Allow anonymous creation of hackathon teams" on public.hackathon_teams;
drop policy if exists "Allow reading confirmed teams" on public.hackathon_teams;
drop policy if exists "Allow anonymous creation of participants" on public.hackathon_participants;
drop policy if exists "Allow reading participants" on public.hackathon_participants;
drop policy if exists "Allow reading cashfree orders" on public.cashfree_orders;

revoke all on public.hackathon_teams from anon, authenticated;
revoke all on public.hackathon_participants from anon, authenticated;
-- The three payment tables from 202611290001 are superseded by the payments
-- schema below. They are locked rather than dropped so that nothing already
-- written to them is lost; drop them once confirmed empty (see PAYMENTS.md).
revoke all on public.cashfree_orders from anon, authenticated;
revoke all on public.payment_transactions from anon, authenticated;
revoke all on public.cashfree_webhook_events from anon, authenticated;
comment on table public.cashfree_orders is 'DEPRECATED by 202611290002: use payments.order_attempts.';
comment on table public.payment_transactions is 'DEPRECATED by 202611290002: use payments.transactions.';
comment on table public.cashfree_webhook_events is 'DEPRECATED by 202611290002: use payments.webhook_events.';

-- Staff (management) may read registrations directly; nobody else can.
drop policy if exists "Management reads hackathon teams" on public.hackathon_teams;
create policy "Management reads hackathon teams"
  on public.hackathon_teams for select to authenticated
  using ((select public.is_management()));
drop policy if exists "Management reads hackathon participants" on public.hackathon_participants;
create policy "Management reads hackathon participants"
  on public.hackathon_participants for select to authenticated
  using ((select public.is_management()));
grant select on public.hackathon_teams, public.hackathon_participants to authenticated;

-- The fee is no longer hard-coded in a check constraint; it comes from
-- payments.event_config and is copied onto the registration when created.
alter table public.hackathon_teams drop constraint if exists hackathon_teams_total_fee_check;

alter table public.hackathon_teams
  add column if not exists event_id text not null default 'teklozy-hackathon-2026',
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null,
  add column if not exists fee_per_participant_minor integer check (fee_per_participant_minor > 0),
  add column if not exists amount_minor integer check (amount_minor > 0),
  add column if not exists currency text not null default 'INR' check (currency = 'INR'),
  add column if not exists terms_version_accepted text,
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists paid_order_id text,
  add column if not exists paid_at timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists needs_review boolean not null default false,
  add column if not exists review_reason text;

-- status 'Submitted' means "details saved, payment not yet verified".
-- payment_status 'Pending' means "not paid yet"; only the server sets 'Paid'.
create unique index if not exists hackathon_teams_one_active_per_owner
  on public.hackathon_teams (event_id, owner_user_id)
  where status <> 'Cancelled' and owner_user_id is not null;
create unique index if not exists hackathon_teams_one_active_per_leader_email
  on public.hackathon_teams (event_id, lower(leader_email))
  where status <> 'Cancelled';
create index if not exists hackathon_teams_owner_idx on public.hackathon_teams (owner_user_id);
create index if not exists hackathon_teams_event_status_idx on public.hackathon_teams (event_id, status);

drop trigger if exists hackathon_teams_set_updated_at on public.hackathon_teams;
create trigger hackathon_teams_set_updated_at
  before update on public.hackathon_teams
  for each row execute procedure public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 2. Private payments schema
-- ------------------------------------------------------------------------------
create schema if not exists payments;
revoke all on schema payments from public, anon, authenticated;
grant usage on schema payments to service_role;

-- Server-side source of truth for what a registration costs and whether paid
-- checkout is open. Edited by staff with SQL (Dashboard SQL editor).
create table if not exists payments.event_config (
  event_id text primary key,
  fee_per_participant_minor integer check (fee_per_participant_minor > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  min_team_size integer not null check (min_team_size >= 1),
  max_team_size integer not null,
  capacity integer check (capacity > 0),
  capacity_unit text check (capacity_unit in ('participants', 'teams')),
  registration_deadline timestamptz,
  terms_version text,
  refund_policy_url text,
  tax_note text,
  over_capacity_action text check (over_capacity_action in ('waitlist', 'admit')),
  order_ttl_minutes integer not null default 30 check (order_ttl_minutes between 15 and 1440),
  environment text not null default 'SANDBOX' check (environment in ('SANDBOX', 'PRODUCTION')),
  checkout_enabled boolean not null default false,
  refunds_enabled boolean not null default false,
  support_email text,
  updated_at timestamptz not null default now(),
  constraint event_config_team_range check (max_team_size >= min_team_size)
);

-- Values approved in the repository (event page copy and FAQ): ₹150 per
-- participant, INR, teams of 2–4, deadline 12 Dec 2026 11:59 PM IST,
-- capacity 250. Still unset on purpose: what capacity counts, refund policy,
-- terms version, tax treatment and over-capacity handling. Checkout stays
-- disabled until staff set them.
insert into payments.event_config (
  event_id, fee_per_participant_minor, currency, min_team_size, max_team_size,
  capacity, registration_deadline, environment, checkout_enabled
) values (
  'teklozy-hackathon-2026', 15000, 'INR', 2, 4,
  250, timestamptz '2026-12-12 23:59:00+05:30', 'SANDBOX', false
) on conflict (event_id) do nothing;

create table if not exists payments.order_attempts (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.hackathon_teams(id) on delete restrict,
  attempt_no integer not null check (attempt_no > 0),
  order_id text not null unique check (order_id ~ '^[A-Za-z0-9_-]{3,45}$'),
  cf_order_id text,
  idempotency_key uuid not null unique default gen_random_uuid(),
  environment text not null check (environment in ('SANDBOX', 'PRODUCTION')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency = 'INR'),
  status text not null default 'CREATING' check (status in (
    'CREATING', 'ACTIVE', 'PAID', 'EXPIRED', 'TERMINATED',
    'CREATE_FAILED', 'AMOUNT_MISMATCH', 'SUPERSEDED')),
  payment_session_id text,
  order_expires_at timestamptz,
  last_payment_status text,
  last_payment_message text,
  create_error text,
  provider_checked_at timestamptz,
  created_by uuid,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (registration_id, attempt_no)
);
-- At most one open (creating/active) order per registration: blocks double
-- clicks, retries and concurrent requests from creating parallel orders.
create unique index if not exists order_attempts_one_open_per_registration
  on payments.order_attempts (registration_id) where status in ('CREATING', 'ACTIVE');
-- Cashfree ids are only unique within one environment (sandbox vs production).
create unique index if not exists order_attempts_env_cf_order_uidx
  on payments.order_attempts (environment, cf_order_id) where cf_order_id is not null;
create index if not exists order_attempts_reconcile_idx
  on payments.order_attempts (status, provider_checked_at) where status in ('CREATING', 'ACTIVE', 'SUPERSEDED');

create table if not exists payments.transactions (
  cf_payment_id text primary key,
  order_id text not null references payments.order_attempts(order_id) on delete restrict,
  registration_id uuid not null references public.hackathon_teams(id) on delete restrict,
  payment_status text not null,
  amount_minor integer not null,
  currency text not null,
  payment_group text,
  payment_time timestamptz,
  bank_reference text,
  is_duplicate boolean not null default false,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists transactions_order_idx on payments.transactions (order_id);
create index if not exists transactions_registration_idx on payments.transactions (registration_id);

-- Webhook receipts: deduplication evidence only. No raw payload, no customer
-- details. Purged after 180 days by the reconciliation job.
create table if not exists payments.webhook_events (
  event_key text primary key,
  event_type text,
  order_id text,
  cf_payment_id text,
  payment_status text,
  webhook_timestamp text,
  environment text,
  processing_status text not null default 'received' check (processing_status in (
    'received', 'processed', 'unmatched', 'ignored', 'error')),
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists webhook_events_order_idx on payments.webhook_events (order_id);
create index if not exists webhook_events_received_idx on payments.webhook_events (received_at);

create table if not exists payments.refunds (
  refund_id text primary key check (refund_id ~ '^[A-Za-z0-9]{3,40}$'),
  order_id text not null references payments.order_attempts(order_id) on delete restrict,
  registration_id uuid not null references public.hackathon_teams(id) on delete restrict,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency = 'INR'),
  idempotency_key uuid not null unique default gen_random_uuid(),
  status text not null default 'REQUESTED' check (status in (
    'REQUESTED', 'PENDING', 'SUCCESS', 'CANCELLED', 'ONHOLD', 'REJECTED', 'PENDING_APPROVAL', 'CREATE_FAILED')),
  cf_refund_id text,
  reason text not null check (char_length(reason) between 3 and 100),
  requested_by uuid not null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists refunds_order_idx on payments.refunds (order_id);
create index if not exists refunds_registration_idx on payments.refunds (registration_id);

create table if not exists payments.audit_log (
  id bigint generated always as identity primary key,
  registration_id uuid,
  order_id text,
  actor text not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_registration_idx on payments.audit_log (registration_id, created_at);
create index if not exists audit_log_order_idx on payments.audit_log (order_id);

alter table payments.event_config enable row level security;
alter table payments.order_attempts enable row level security;
alter table payments.transactions enable row level security;
alter table payments.webhook_events enable row level security;
alter table payments.refunds enable row level security;
alter table payments.audit_log enable row level security;
-- No policies: only service_role (bypassrls) and security-definer functions
-- owned by the migration role can touch these tables.
revoke all on all tables in schema payments from public, anon, authenticated;
grant all on all tables in schema payments to service_role;
alter default privileges in schema payments revoke all on tables from public, anon, authenticated;
alter default privileges in schema payments revoke execute on functions from public;

-- ------------------------------------------------------------------------------
-- 3. Helpers
-- ------------------------------------------------------------------------------
create or replace function payments.checkout_blockers(c payments.event_config)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array_remove(array[
    case when c.fee_per_participant_minor is null then 'fee' end,
    case when c.capacity is null or c.capacity_unit is null then 'capacity_basis' end,
    case when c.registration_deadline is null then 'deadline' end,
    case when c.terms_version is null or c.refund_policy_url is null then 'refund_policy' end,
    case when c.tax_note is null then 'tax_treatment' end,
    case when c.over_capacity_action is null then 'over_capacity_action' end,
    case when not c.checkout_enabled then 'checkout_disabled' end
  ], null);
$$;

create or replace function payments.audit(
  p_registration uuid, p_order text, p_actor text, p_action text, p_detail jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into payments.audit_log (registration_id, order_id, actor, action, detail)
  values (p_registration, p_order, p_actor, p_action, coalesce(p_detail, '{}'::jsonb));
$$;

create or replace function payments.confirmed_units(p_event text, p_unit text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(case when p_unit = 'teams' then count(*)::int else sum(team_size)::int end, 0)
  from public.hackathon_teams
  where event_id = p_event and status = 'Confirmed';
$$;

create or replace function payments.normalize_phone(p text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if length(d) = 12 and left(d, 2) = '91' then d := right(d, 10); end if;
  if length(d) = 11 and left(d, 1) = '0' then d := right(d, 10); end if;
  if d !~ '^[6-9][0-9]{9}$' then return null; end if;
  return d;
end;
$$;

-- ------------------------------------------------------------------------------
-- 4. Browser-facing RPCs
-- ------------------------------------------------------------------------------

-- Public: fee, rules and whether paid checkout is open. No secrets.
create or replace function public.get_hackathon_checkout_config(p_event_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c payments.event_config;
  blockers text[];
begin
  select * into c from payments.event_config where event_id = p_event_id;
  if not found then return null; end if;
  blockers := payments.checkout_blockers(c);
  if c.registration_deadline is not null and now() > c.registration_deadline then
    blockers := blockers || 'deadline_passed';
  end if;
  return jsonb_build_object(
    'eventId', c.event_id,
    'feePerParticipantMinor', c.fee_per_participant_minor,
    'currency', c.currency,
    'minTeamSize', c.min_team_size,
    'maxTeamSize', c.max_team_size,
    'paymentBasis', 'team',
    'registrationDeadline', c.registration_deadline,
    'termsVersion', c.terms_version,
    'refundPolicyUrl', c.refund_policy_url,
    'taxNote', c.tax_note,
    'supportEmail', c.support_email,
    'environment', c.environment,
    'checkoutAvailable', coalesce(array_length(blockers, 1), 0) = 0,
    'blockers', to_jsonb(blockers)
  );
end;
$$;

-- Authenticated: create (or, while unpaid, update) the caller's own team
-- registration. The caller never supplies an amount or payment state.
create or replace function public.upsert_my_hackathon_registration(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c payments.event_config;
  ev text := coalesce(p ->> 'eventId', 'teklozy-hackathon-2026');
  members jsonb := coalesce(p -> 'members', '[]'::jsonb);
  size int;
  t public.hackathon_teams;
  ref text;
  emails text[];
  m jsonb;
  i int := 0;
  v_leader_phone text;
  v_member_phone text;
begin
  if uid is null then
    raise exception 'Sign in to register.' using errcode = '28000';
  end if;
  select * into c from payments.event_config where event_id = ev;
  if not found then raise exception 'Unknown event.' using errcode = '22023'; end if;
  if c.registration_deadline is not null and now() > c.registration_deadline then
    raise exception 'Registration has closed.' using errcode = '22023';
  end if;
  if c.fee_per_participant_minor is null then
    raise exception 'Registration fee is not configured yet.' using errcode = '22023';
  end if;
  if jsonb_typeof(members) <> 'array' then raise exception 'members must be an array' using errcode = '22023'; end if;

  size := 1 + jsonb_array_length(members);
  if size < c.min_team_size or size > c.max_team_size then
    raise exception 'Teams must have % to % participants.', c.min_team_size, c.max_team_size using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p ->> 'teamName')), 0) not between 2 and 80 then
    raise exception 'Enter a team name (2–80 characters).' using errcode = '22023';
  end if;
  if coalesce(p ->> 'challengeDomain', '') not in ('Agriculture', 'Medical', 'Finance') then
    raise exception 'Choose a challenge track.' using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p ->> 'challengeName')), 0) not between 2 and 160 then
    raise exception 'Choose a problem statement.' using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p ->> 'leaderName')), 0) not between 2 and 100 then
    raise exception 'Enter the team leader''s full name.' using errcode = '22023';
  end if;
  if coalesce(p ->> 'leaderEmail', '') !~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$' then
    raise exception 'Enter a valid email for the team leader.' using errcode = '22023';
  end if;
  v_leader_phone := payments.normalize_phone(p ->> 'leaderPhone');
  if v_leader_phone is null then
    raise exception 'Enter a valid 10-digit Indian mobile number for the team leader.' using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p ->> 'leaderCollege')), 0) not between 2 and 160 then
    raise exception 'Enter the team leader''s college.' using errcode = '22023';
  end if;

  emails := array[lower(trim(p ->> 'leaderEmail'))];
  for m in select * from jsonb_array_elements(members) loop
    i := i + 1;
    if coalesce(char_length(trim(m ->> 'fullName')), 0) not between 2 and 100 then
      raise exception 'Enter Member %''s full name.', i + 1 using errcode = '22023';
    end if;
    if coalesce(m ->> 'email', '') !~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$' then
      raise exception 'Enter a valid email for Member %.', i + 1 using errcode = '22023';
    end if;
    if payments.normalize_phone(m ->> 'phone') is null then
      raise exception 'Enter a valid 10-digit mobile number for Member %.', i + 1 using errcode = '22023';
    end if;
    if coalesce(char_length(trim(m ->> 'college')), 0) not between 2 and 160 then
      raise exception 'Enter Member %''s college.', i + 1 using errcode = '22023';
    end if;
    emails := emails || lower(trim(m ->> 'email'));
  end loop;
  if (select count(distinct e) from unnest(emails) e) <> size then
    raise exception 'Each participant needs a different email address.' using errcode = '22023';
  end if;

  -- Serialise registrations for this event so cross-team email checks are reliable.
  perform pg_advisory_xact_lock(hashtextextended('hackathon_registration:' || ev, 0));

  select * into t from public.hackathon_teams
   where event_id = ev and owner_user_id = uid and status <> 'Cancelled'
   for update;

  if found and t.payment_status = 'Paid' then
    raise exception 'Your team is already paid; contact support to change details.' using errcode = '22023';
  end if;
  if found and exists (select 1 from payments.order_attempts a
                        where a.registration_id = t.id and a.status in ('CREATING', 'ACTIVE')) then
    raise exception 'A payment is in progress for this registration. Check its status before changing details.'
      using errcode = '55000';
  end if;

  if exists (
    select 1 from public.hackathon_teams o
     where o.event_id = ev and o.status <> 'Cancelled' and o.id is distinct from t.id
       and lower(o.leader_email) = any(emails)
    union all
    select 1 from public.hackathon_participants pp
      join public.hackathon_teams o on o.id = pp.team_id
     where o.event_id = ev and o.status <> 'Cancelled' and o.id is distinct from t.id
       and lower(pp.email) = any(emails)
  ) then
    raise exception 'One of these email addresses is already registered in another team.' using errcode = '23505';
  end if;

  if t.id is null then
    ref := 'TKH26-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    insert into public.hackathon_teams (
      registration_id, event_id, owner_user_id, team_name, team_size, challenge_domain, challenge_name,
      leader_name, leader_email, leader_phone, leader_college, leader_department, leader_year,
      leader_github, leader_linkedin, fee_per_participant_minor, amount_minor, currency, total_fee,
      payment_status, status, terms_version_accepted, terms_accepted_at)
    values (
      ref, ev, uid, trim(p ->> 'teamName'), size, p ->> 'challengeDomain', trim(p ->> 'challengeName'),
      trim(p ->> 'leaderName'), lower(trim(p ->> 'leaderEmail')), v_leader_phone, trim(p ->> 'leaderCollege'),
      nullif(trim(p ->> 'leaderDepartment'), ''), nullif(trim(p ->> 'leaderYear'), ''),
      nullif(trim(p ->> 'leaderGithub'), ''), nullif(trim(p ->> 'leaderLinkedin'), ''),
      c.fee_per_participant_minor, c.fee_per_participant_minor * size, c.currency,
      (c.fee_per_participant_minor * size) / 100.0,
      'Pending', 'Submitted', null, null)
    returning * into t;
    perform payments.audit(t.id, null, 'user:' || uid, 'registration_created', jsonb_build_object('team_size', size));
  else
    update public.hackathon_teams set
      team_name = trim(p ->> 'teamName'), team_size = size,
      challenge_domain = p ->> 'challengeDomain', challenge_name = trim(p ->> 'challengeName'),
      leader_name = trim(p ->> 'leaderName'), leader_email = lower(trim(p ->> 'leaderEmail')),
      leader_phone = v_leader_phone, leader_college = trim(p ->> 'leaderCollege'),
      leader_department = nullif(trim(p ->> 'leaderDepartment'), ''), leader_year = nullif(trim(p ->> 'leaderYear'), ''),
      leader_github = nullif(trim(p ->> 'leaderGithub'), ''), leader_linkedin = nullif(trim(p ->> 'leaderLinkedin'), ''),
      fee_per_participant_minor = c.fee_per_participant_minor,
      amount_minor = c.fee_per_participant_minor * size,
      total_fee = (c.fee_per_participant_minor * size) / 100.0,
      terms_version_accepted = null, terms_accepted_at = null
    where id = t.id
    returning * into t;
    delete from public.hackathon_participants where team_id = t.id;
    perform payments.audit(t.id, null, 'user:' || uid, 'registration_updated', jsonb_build_object('team_size', size));
  end if;

  i := 1;
  for m in select * from jsonb_array_elements(members) loop
    i := i + 1;
    v_member_phone := payments.normalize_phone(m ->> 'phone');
    insert into public.hackathon_participants (
      team_id, member_index, full_name, email, phone, college, department, year_of_study, github_url, linkedin_url)
    values (
      t.id, i, trim(m ->> 'fullName'), lower(trim(m ->> 'email')), v_member_phone, trim(m ->> 'college'),
      nullif(trim(m ->> 'department'), ''), nullif(trim(m ->> 'year'), ''),
      nullif(trim(m ->> 'github'), ''), nullif(trim(m ->> 'linkedin'), ''));
  end loop;

  return payments.registration_summary(t.id, null);
end;
$$;

-- Records the caller's acceptance of the current terms/refund policy. Required
-- before an order can be created.
create or replace function public.accept_hackathon_payment_terms(p_registration_reference text, p_terms_version text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.hackathon_teams;
  c payments.event_config;
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select * into t from public.hackathon_teams
   where registration_id = p_registration_reference and owner_user_id = uid and status <> 'Cancelled'
   for update;
  if not found then raise exception 'Registration not found.' using errcode = 'P0002'; end if;
  select * into c from payments.event_config where event_id = t.event_id;
  if c.terms_version is null or p_terms_version is distinct from c.terms_version then
    raise exception 'The payment terms have changed. Reload and review them again.' using errcode = '22023';
  end if;
  update public.hackathon_teams set terms_version_accepted = c.terms_version, terms_accepted_at = now()
   where id = t.id;
  perform payments.audit(t.id, null, 'user:' || uid, 'terms_accepted', jsonb_build_object('version', c.terms_version));
  return payments.registration_summary(t.id, null);
end;
$$;

-- Authenticated: the caller's own registration and payment summary.
create or replace function public.get_my_hackathon_registration(p_event_id text default 'teklozy-hackathon-2026')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  rid uuid;
begin
  if uid is null then return null; end if;
  select id into rid from public.hackathon_teams
   where event_id = p_event_id and owner_user_id = uid and status <> 'Cancelled';
  if rid is null then return null; end if;
  return payments.registration_summary(rid, null);
end;
$$;

-- Staff: every registration with its payment state and safe provider references.
create or replace function public.admin_list_hackathon_payments(p_event_id text default 'teklozy-hackathon-2026')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_management() then
    raise exception 'Staff access only.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'registrationId', t.id,
      'reference', t.registration_id,
      'teamName', t.team_name,
      'teamSize', t.team_size,
      'leaderName', t.leader_name,
      'leaderEmail', t.leader_email,
      'status', t.status,
      'paymentStatus', t.payment_status,
      'amountMinor', t.amount_minor,
      'currency', t.currency,
      'paidOrderId', t.paid_order_id,
      'paidAt', t.paid_at,
      'confirmedAt', t.confirmed_at,
      'needsReview', t.needs_review,
      'reviewReason', t.review_reason,
      'createdAt', t.created_at,
      'attempts', coalesce((
        select jsonb_agg(jsonb_build_object(
          'orderId', a.order_id, 'cfOrderId', a.cf_order_id, 'status', a.status,
          'environment', a.environment, 'amountMinor', a.amount_minor,
          'lastPaymentStatus', a.last_payment_status, 'createdAt', a.created_at,
          'providerCheckedAt', a.provider_checked_at,
          'payments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'cfPaymentId', x.cf_payment_id, 'status', x.payment_status, 'amountMinor', x.amount_minor,
              'group', x.payment_group, 'time', x.payment_time, 'duplicate', x.is_duplicate)
              order by x.first_seen_at)
            from payments.transactions x where x.order_id = a.order_id), '[]'::jsonb),
          'refunds', coalesce((
            select jsonb_agg(jsonb_build_object(
              'refundId', r.refund_id, 'status', r.status, 'amountMinor', r.amount_minor, 'createdAt', r.created_at)
              order by r.created_at)
            from payments.refunds r where r.order_id = a.order_id), '[]'::jsonb))
          order by a.attempt_no)
        from payments.order_attempts a where a.registration_id = t.id), '[]'::jsonb)
    ) order by t.created_at desc)
    from public.hackathon_teams t
    where t.event_id = p_event_id), '[]'::jsonb);
end;
$$;

create or replace function public.admin_hackathon_payment_audit(p_registration_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_management() then
    raise exception 'Staff access only.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'at', l.created_at, 'actor', l.actor, 'action', l.action, 'orderId', l.order_id, 'detail', l.detail)
      order by l.id)
    from payments.audit_log l where l.registration_id = p_registration_id), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------------------
-- 5. Server-only functions (called by Edge Functions with service_role)
-- ------------------------------------------------------------------------------

-- Safe summary. When p_order_id is given, describes that attempt; otherwise
-- the latest attempt.
create or replace function payments.registration_summary(p_registration uuid, p_order_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.hackathon_teams;
  a payments.order_attempts;
  c payments.event_config;
  v_view text;
begin
  select * into t from public.hackathon_teams where id = p_registration;
  if not found then return null; end if;
  select * into c from payments.event_config where event_id = t.event_id;
  if p_order_id is not null then
    select * into a from payments.order_attempts where registration_id = t.id and order_id = p_order_id;
  else
    select * into a from payments.order_attempts where registration_id = t.id order by attempt_no desc limit 1;
  end if;

  v_view := case
    when t.payment_status = 'Refunded' then 'refunded'
    when t.payment_status = 'Paid' and t.status = 'Confirmed' then 'paid_confirmed'
    when t.payment_status = 'Paid' and t.status = 'Waitlisted' then 'paid_waitlisted'
    when t.payment_status = 'Paid' then 'paid_review'
    when a.id is null then 'not_started'
    when a.status = 'AMOUNT_MISMATCH' then 'needs_review'
    when a.status in ('EXPIRED', 'TERMINATED', 'SUPERSEDED') then 'expired'
    when a.status = 'CREATE_FAILED' then 'failed'
    when a.last_payment_status in ('FAILED', 'VOID') then 'failed'
    when a.last_payment_status in ('USER_DROPPED', 'CANCELLED') then 'cancelled'
    else 'pending'
  end;

  return jsonb_build_object(
    'registrationId', t.id,
    'reference', t.registration_id,
    'eventId', t.event_id,
    'teamName', t.team_name,
    'teamSize', t.team_size,
    'challengeDomain', t.challenge_domain,
    'challengeName', t.challenge_name,
    'leaderName', t.leader_name,
    'leaderEmail', t.leader_email,
    'members', coalesce((select jsonb_agg(jsonb_build_object('fullName', pp.full_name, 'email', pp.email)
                          order by pp.member_index)
                         from public.hackathon_participants pp where pp.team_id = t.id), '[]'::jsonb),
    'registrationStatus', t.status,
    'paymentStatus', t.payment_status,
    'amountMinor', t.amount_minor,
    'currency', t.currency,
    'termsAccepted', t.terms_version_accepted is not null and t.terms_version_accepted = c.terms_version,
    'paidAt', t.paid_at,
    'confirmedAt', t.confirmed_at,
    'needsReview', t.needs_review,
    'view', v_view,
    'attempt', case when a.id is null then null else jsonb_build_object(
      'orderId', a.order_id, 'status', a.status, 'amountMinor', a.amount_minor,
      'currency', a.currency, 'environment', a.environment,
      'lastPaymentStatus', a.last_payment_status, 'expiresAt', a.order_expires_at,
      'createdAt', a.created_at) end
  );
end;
$$;

-- Starts (or reuses) a payment attempt. Concurrency: the registration row is
-- locked FOR UPDATE and the partial unique index allows one open attempt.
-- Outcomes:
--   reuse          ACTIVE order with a session that is still valid → return it
--   new / resume   caller must call Cashfree Create Order with the returned
--                  order_id and idempotency key (resume = retry after an
--                  interrupted create; Cashfree's idempotency makes it safe)
--   in_progress    another request is creating the order right now
--   verify_first   an open order is expired/stale: caller must fetch its status
--                  from Cashfree, apply it, then call again
--   already_paid   nothing to do
--   blocked        reason in `reason`
create or replace function payments.begin_attempt(p_reference text, p_user uuid, p_environment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.hackathon_teams;
  c payments.event_config;
  a payments.order_attempts;
  blockers text[];
  units int;
  next_no int;
  expires timestamptz;
begin
  select * into t from public.hackathon_teams where registration_id = p_reference for update;
  if not found or t.owner_user_id is distinct from p_user or t.status = 'Cancelled' then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'not_found');
  end if;
  if t.payment_status = 'Paid' then
    return jsonb_build_object('outcome', 'already_paid', 'summary', payments.registration_summary(t.id, t.paid_order_id));
  end if;
  if t.payment_status = 'Refunded' then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'refunded');
  end if;

  select * into c from payments.event_config where event_id = t.event_id;
  blockers := payments.checkout_blockers(c);
  if coalesce(array_length(blockers, 1), 0) > 0 then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'checkout_unavailable', 'blockers', to_jsonb(blockers));
  end if;
  if c.environment <> p_environment then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'environment_mismatch');
  end if;
  if now() > c.registration_deadline then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'deadline_passed');
  end if;
  if t.terms_version_accepted is distinct from c.terms_version then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'terms_not_accepted');
  end if;
  if t.amount_minor is distinct from c.fee_per_participant_minor * t.team_size then
    -- Fee changed after the registration was saved: refresh the expected amount.
    update public.hackathon_teams
       set fee_per_participant_minor = c.fee_per_participant_minor,
           amount_minor = c.fee_per_participant_minor * t.team_size,
           total_fee = (c.fee_per_participant_minor * t.team_size) / 100.0
     where id = t.id returning * into t;
  end if;
  units := case when c.capacity_unit = 'teams' then 1 else t.team_size end;
  if c.over_capacity_action = 'waitlist'
     and payments.confirmed_units(t.event_id, c.capacity_unit) + units > c.capacity then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'capacity_full');
  end if;

  select * into a from payments.order_attempts
   where registration_id = t.id and status in ('CREATING', 'ACTIVE');
  if found then
    if a.status = 'CREATING' then
      if a.created_at > now() - interval '20 seconds' then
        return jsonb_build_object('outcome', 'in_progress', 'orderId', a.order_id);
      end if;
      update payments.order_attempts set updated_at = now() where id = a.id;
      return jsonb_build_object('outcome', 'resume', 'attempt', to_jsonb(a) - 'payment_session_id',
        'customer', jsonb_build_object('name', t.leader_name, 'email', t.leader_email, 'phone', t.leader_phone),
        'expiresAt', a.order_expires_at, 'reference', t.registration_id);
    end if;
    -- ACTIVE
    if a.order_expires_at is not null and a.order_expires_at <= now() + interval '2 minutes' then
      return jsonb_build_object('outcome', 'verify_first', 'orderId', a.order_id);
    end if;
    if a.amount_minor = t.amount_minor and a.payment_session_id is not null then
      return jsonb_build_object('outcome', 'reuse', 'orderId', a.order_id,
        'paymentSessionId', a.payment_session_id, 'amountMinor', a.amount_minor,
        'currency', a.currency, 'environment', a.environment, 'reference', t.registration_id);
    end if;
    -- Amount changed: retire the old order locally. It can still be paid at its
    -- own amount; apply_provider_state accepts that and flags duplicates.
    update payments.order_attempts set status = 'SUPERSEDED', updated_at = now() where id = a.id;
    perform payments.audit(t.id, a.order_id, 'system', 'attempt_superseded', '{}'::jsonb);
  end if;

  select coalesce(max(attempt_no), 0) + 1 into next_no from payments.order_attempts where registration_id = t.id;
  if next_no > 20 then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'too_many_attempts');
  end if;
  expires := least(now() + make_interval(mins => c.order_ttl_minutes), c.registration_deadline);
  if expires < now() + interval '15 minutes' then
    return jsonb_build_object('outcome', 'blocked', 'reason', 'deadline_passed');
  end if;
  insert into payments.order_attempts (registration_id, attempt_no, order_id, environment, amount_minor, currency,
                                       status, order_expires_at, created_by)
  values (t.id, next_no,
          'tkh26_' || lower(replace(substr(t.registration_id, 7), '-', '')) || '_a' || next_no,
          c.environment, t.amount_minor, t.currency, 'CREATING', expires, p_user)
  returning * into a;
  perform payments.audit(t.id, a.order_id, 'user:' || p_user, 'attempt_created',
                         jsonb_build_object('amount_minor', a.amount_minor, 'attempt_no', next_no));
  return jsonb_build_object('outcome', 'new', 'attempt', to_jsonb(a) - 'payment_session_id',
    'customer', jsonb_build_object('name', t.leader_name, 'email', t.leader_email, 'phone', t.leader_phone),
    'expiresAt', a.order_expires_at, 'reference', t.registration_id);
end;
$$;

create or replace function payments.record_order_created(
  p_order_id text, p_cf_order_id text, p_payment_session_id text, p_order_status text,
  p_order_amount_minor integer, p_order_currency text, p_expires_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare a payments.order_attempts;
begin
  select * into a from payments.order_attempts where order_id = p_order_id for update;
  if not found then raise exception 'unknown order %', p_order_id; end if;
  if p_order_amount_minor is distinct from a.amount_minor or p_order_currency is distinct from a.currency then
    update payments.order_attempts set status = 'AMOUNT_MISMATCH', cf_order_id = p_cf_order_id, updated_at = now()
     where id = a.id;
    update public.hackathon_teams set needs_review = true, review_reason = 'provider_order_amount_mismatch'
     where id = a.registration_id;
    perform payments.audit(a.registration_id, a.order_id, 'system', 'order_amount_mismatch',
      jsonb_build_object('expected', a.amount_minor, 'provider', p_order_amount_minor, 'currency', p_order_currency));
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;
  update payments.order_attempts set
    cf_order_id = p_cf_order_id,
    payment_session_id = p_payment_session_id,
    status = case when status = 'CREATING' then
               case p_order_status when 'PAID' then 'ACTIVE' when 'EXPIRED' then 'EXPIRED'
                                   when 'TERMINATED' then 'TERMINATED' else 'ACTIVE' end
             else status end,
    order_expires_at = coalesce(p_expires_at, order_expires_at),
    create_error = null,
    updated_at = now()
  where id = a.id returning * into a;
  perform payments.audit(a.registration_id, a.order_id, 'system', 'order_created',
                         jsonb_build_object('cf_order_id', p_cf_order_id, 'status', p_order_status));
  return jsonb_build_object('ok', true, 'status', a.status);
end;
$$;

create or replace function payments.mark_create_failed(p_order_id text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare a payments.order_attempts;
begin
  update payments.order_attempts set status = 'CREATE_FAILED', create_error = left(p_error, 300), updated_at = now()
   where order_id = p_order_id and status = 'CREATING' returning * into a;
  if found then
    perform payments.audit(a.registration_id, a.order_id, 'system', 'order_create_failed',
                           jsonb_build_object('error', left(p_error, 300)));
  end if;
end;
$$;

-- The only path that marks anything paid. Inputs come from Cashfree's
-- authenticated API (Get Order + Get Payments for Order), never from a browser.
-- p_payments: [{cf_payment_id, payment_status, amount_minor, currency,
--               payment_group, payment_time, bank_reference, payment_message}]
create or replace function payments.apply_provider_state(
  p_order_id text, p_environment text, p_order_status text,
  p_order_amount_minor integer, p_order_currency text, p_payments jsonb, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a payments.order_attempts;
  t public.hackathon_teams;
  c payments.event_config;
  p jsonb;
  has_success boolean := false;
  mismatched_success boolean := false;
  latest jsonb;
  units int;
  new_status text;
  prev_attempt_status text;
begin
  select * into a from payments.order_attempts where order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('matched', false);
  end if;
  if a.environment <> p_environment then
    perform payments.audit(a.registration_id, a.order_id, p_actor, 'environment_mismatch',
                           jsonb_build_object('attempt_env', a.environment, 'caller_env', p_environment));
    return jsonb_build_object('matched', true, 'error', 'environment_mismatch');
  end if;
  prev_attempt_status := a.status;
  select * into t from public.hackathon_teams where id = a.registration_id for update;

  if p_order_amount_minor is not null and
     (p_order_amount_minor <> a.amount_minor or p_order_currency is distinct from a.currency) then
    if a.status <> 'PAID' then
      update payments.order_attempts set status = 'AMOUNT_MISMATCH', provider_checked_at = now(), updated_at = now()
       where id = a.id;
    end if;
    update public.hackathon_teams set needs_review = true, review_reason = 'provider_order_amount_mismatch'
     where id = t.id;
    perform payments.audit(t.id, a.order_id, p_actor, 'order_amount_mismatch',
      jsonb_build_object('expected', a.amount_minor, 'provider', p_order_amount_minor, 'currency', p_order_currency));
    return jsonb_build_object('matched', true, 'error', 'amount_mismatch',
                              'summary', payments.registration_summary(t.id, a.order_id));
  end if;

  for p in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    insert into payments.transactions as x (cf_payment_id, order_id, registration_id, payment_status, amount_minor,
                                         currency, payment_group, payment_time, bank_reference)
    values (p ->> 'cf_payment_id', a.order_id, t.id, p ->> 'payment_status', (p ->> 'amount_minor')::int,
            p ->> 'currency', p ->> 'payment_group', (p ->> 'payment_time')::timestamptz, p ->> 'bank_reference')
    on conflict (cf_payment_id) do update set
      -- A SUCCESS is never downgraded by a late or out-of-order event.
      payment_status = case when x.payment_status = 'SUCCESS' then 'SUCCESS' else excluded.payment_status end,
      payment_group = coalesce(excluded.payment_group, x.payment_group),
      payment_time = coalesce(excluded.payment_time, x.payment_time),
      bank_reference = coalesce(excluded.bank_reference, x.bank_reference),
      updated_at = now()
    where x.order_id = excluded.order_id;
    if p ->> 'payment_status' = 'SUCCESS' then
      if (p ->> 'amount_minor')::int = a.amount_minor and p ->> 'currency' = a.currency then
        has_success := true;
      else
        mismatched_success := true;
      end if;
    end if;
  end loop;
  -- Successes recorded earlier (e.g. by a previous webhook) still count.
  if not has_success then
    select true into has_success from payments.transactions
     where order_id = a.order_id and payment_status = 'SUCCESS' and amount_minor = a.amount_minor and currency = a.currency
     limit 1;
    has_success := coalesce(has_success, false);
  end if;
  select to_jsonb(x) into latest from payments.transactions x
   where x.order_id = a.order_id order by x.payment_time desc nulls last, x.updated_at desc limit 1;

  if mismatched_success then
    update public.hackathon_teams set needs_review = true, review_reason = 'payment_amount_mismatch' where id = t.id;
    perform payments.audit(t.id, a.order_id, p_actor, 'payment_amount_mismatch', '{}'::jsonb);
  end if;

  if has_success then
    update payments.order_attempts set
      status = 'PAID', paid_at = coalesce(paid_at, now()), last_payment_status = 'SUCCESS',
      last_payment_message = null, provider_checked_at = now(), updated_at = now()
    where id = a.id;
    if t.payment_status = 'Paid' and t.paid_order_id is distinct from a.order_id then
      -- A second successful payment for an already-paid registration.
      update payments.transactions set is_duplicate = true where order_id = a.order_id and payment_status = 'SUCCESS';
      update public.hackathon_teams set needs_review = true, review_reason = 'duplicate_payment' where id = t.id;
      perform payments.audit(t.id, a.order_id, p_actor, 'duplicate_payment', '{}'::jsonb);
    elsif t.payment_status = 'Pending' then
      -- Capacity decision is serialised per event by locking its config row.
      select * into c from payments.event_config where event_id = t.event_id for update;
      units := case when c.capacity_unit = 'teams' then 1 else t.team_size end;
      if c.capacity is not null and c.capacity_unit is not null
         and payments.confirmed_units(t.event_id, c.capacity_unit) + units > c.capacity
         and coalesce(c.over_capacity_action, 'waitlist') = 'waitlist' then
        new_status := 'Waitlisted';
      else
        new_status := 'Confirmed';
      end if;
      update public.hackathon_teams set
        payment_status = 'Paid', paid_order_id = a.order_id, paid_at = now(), status = new_status,
        confirmed_at = case when new_status = 'Confirmed' then now() else null end,
        needs_review = case when new_status = 'Waitlisted' then true else needs_review end,
        review_reason = case when new_status = 'Waitlisted' then 'paid_over_capacity' else review_reason end
      where id = t.id;
      perform payments.audit(t.id, a.order_id, p_actor, 'payment_verified',
                             jsonb_build_object('registration_status', new_status, 'amount_minor', a.amount_minor));
      -- Any other open attempt is now pointless.
      update payments.order_attempts set status = 'SUPERSEDED', updated_at = now()
       where registration_id = t.id and id <> a.id and status in ('CREATING', 'ACTIVE');
    end if;
  elsif a.status in ('CREATING', 'ACTIVE', 'SUPERSEDED') then
    update payments.order_attempts set
      status = case
        when p_order_status = 'EXPIRED' then 'EXPIRED'
        when p_order_status in ('TERMINATED', 'TERMINATION_REQUESTED') then 'TERMINATED'
        when a.status = 'CREATING' and p_order_status = 'ACTIVE' then 'ACTIVE'
        else a.status end,
      last_payment_status = coalesce(latest ->> 'payment_status', last_payment_status),
      provider_checked_at = now(),
      updated_at = now()
    where id = a.id;
  else
    update payments.order_attempts set provider_checked_at = now() where id = a.id;
  end if;

  select * into a from payments.order_attempts where id = a.id;
  if a.status is distinct from prev_attempt_status then
    perform payments.audit(t.id, a.order_id, p_actor, 'attempt_status_changed',
      jsonb_build_object('from', prev_attempt_status, 'to', a.status, 'provider_order_status', p_order_status));
  end if;
  return jsonb_build_object('matched', true, 'summary', payments.registration_summary(t.id, a.order_id));
end;
$$;

-- Webhook deduplication: returns true only for the first delivery of a key.
create or replace function payments.record_webhook(
  p_event_key text, p_event_type text, p_order_id text, p_cf_payment_id text,
  p_payment_status text, p_webhook_timestamp text, p_environment text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare inserted int;
begin
  insert into payments.webhook_events (event_key, event_type, order_id, cf_payment_id, payment_status,
                                       webhook_timestamp, environment)
  values (p_event_key, p_event_type, p_order_id, p_cf_payment_id, p_payment_status, p_webhook_timestamp, p_environment)
  on conflict (event_key) do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    -- A previous delivery that failed processing may be retried.
    update payments.webhook_events set processing_status = 'received', error = null
     where event_key = p_event_key and processing_status = 'error';
    get diagnostics inserted = row_count;
  end if;
  return inserted > 0;
end;
$$;

create or replace function payments.finish_webhook(p_event_key text, p_status text, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update payments.webhook_events
     set processing_status = p_status, error = left(p_error, 300), processed_at = now()
   where event_key = p_event_key;
$$;

-- Orders the reconciliation job should re-check with Cashfree.
create or replace function payments.attempts_to_reconcile(p_environment text, p_limit integer default 50)
returns table (order_id text, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.order_id, a.status
    from payments.order_attempts a
   where a.environment = p_environment
     and a.status in ('CREATING', 'ACTIVE', 'SUPERSEDED')
     and a.created_at < now() - interval '2 minutes'
     and (a.provider_checked_at is null or a.provider_checked_at < now() - interval '5 minutes')
     -- Stop polling long-dead attempts after 7 days.
     and a.created_at > now() - interval '7 days'
   order by a.provider_checked_at nulls first, a.created_at
   limit greatest(1, least(p_limit, 200));
$$;

create or replace function payments.purge_webhook_events(p_days integer default 180)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  delete from payments.webhook_events where received_at < now() - make_interval(days => greatest(p_days, 30));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Refunds (staff, server-side, disabled unless event_config.refunds_enabled).
create or replace function payments.begin_refund(
  p_registration uuid, p_staff uuid, p_amount_minor integer, p_reason text, p_environment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.hackathon_teams;
  c payments.event_config;
  a payments.order_attempts;
  refunded int;
  r payments.refunds;
  n int;
begin
  if not exists (select 1 from public.profiles where id = p_staff and role = 'management') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into t from public.hackathon_teams where id = p_registration for update;
  if not found or t.payment_status <> 'Paid' or t.paid_order_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_refundable');
  end if;
  select * into c from payments.event_config where event_id = t.event_id;
  if not c.refunds_enabled then return jsonb_build_object('ok', false, 'reason', 'refunds_disabled'); end if;
  select * into a from payments.order_attempts where order_id = t.paid_order_id;
  if a.environment <> p_environment then return jsonb_build_object('ok', false, 'reason', 'environment_mismatch'); end if;
  -- Re-use an in-flight request instead of creating a second refund.
  select * into r from payments.refunds where order_id = a.order_id and status in ('REQUESTED', 'CREATE_FAILED')
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'refund', to_jsonb(r), 'orderId', a.order_id);
  end if;
  select coalesce(sum(amount_minor), 0) into refunded from payments.refunds
   where order_id = a.order_id and status not in ('CANCELLED', 'REJECTED', 'CREATE_FAILED');
  if p_amount_minor <= 0 or refunded + p_amount_minor > a.amount_minor then
    return jsonb_build_object('ok', false, 'reason', 'amount_exceeds_paid');
  end if;
  select count(*) + 1 into n from payments.refunds where order_id = a.order_id;
  insert into payments.refunds (refund_id, order_id, registration_id, amount_minor, currency, reason, requested_by)
  values ('rf' || replace(a.order_id, '_', '') || 'n' || n, a.order_id, t.id, p_amount_minor, a.currency,
          left(p_reason, 100), p_staff)
  returning * into r;
  perform payments.audit(t.id, a.order_id, 'staff:' || p_staff, 'refund_requested',
                         jsonb_build_object('refund_id', r.refund_id, 'amount_minor', p_amount_minor));
  return jsonb_build_object('ok', true, 'refund', to_jsonb(r), 'orderId', a.order_id);
end;
$$;

create or replace function payments.record_refund_result(
  p_refund_id text, p_status text, p_cf_refund_id text, p_error text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r payments.refunds;
  total_success int;
  paid int;
begin
  update payments.refunds set
    status = case when status = 'SUCCESS' then 'SUCCESS' else p_status end,
    cf_refund_id = coalesce(p_cf_refund_id, cf_refund_id),
    error = left(p_error, 300), updated_at = now()
  where refund_id = p_refund_id returning * into r;
  if not found then return jsonb_build_object('ok', false); end if;
  select coalesce(sum(amount_minor), 0) into total_success from payments.refunds
   where order_id = r.order_id and status = 'SUCCESS';
  select amount_minor into paid from payments.order_attempts where order_id = r.order_id;
  if total_success >= paid then
    update public.hackathon_teams set payment_status = 'Refunded', status = 'Cancelled', cancelled_at = now()
     where id = r.registration_id and paid_order_id = r.order_id;
  end if;
  perform payments.audit(r.registration_id, r.order_id, p_actor, 'refund_status',
                         jsonb_build_object('refund_id', r.refund_id, 'status', r.status));
  return jsonb_build_object('ok', true, 'refund', to_jsonb(r));
end;
$$;

-- ------------------------------------------------------------------------------
-- 6. Grants
-- ------------------------------------------------------------------------------
revoke all on all functions in schema payments from public, anon, authenticated;
grant execute on all functions in schema payments to service_role;

revoke all on function public.get_hackathon_checkout_config(text) from public;
revoke all on function public.upsert_my_hackathon_registration(jsonb) from public;
revoke all on function public.accept_hackathon_payment_terms(text, text) from public;
revoke all on function public.get_my_hackathon_registration(text) from public;
revoke all on function public.admin_list_hackathon_payments(text) from public;
revoke all on function public.admin_hackathon_payment_audit(uuid) from public;
revoke all on function public.get_hackathon_checkout_config(text) from anon, authenticated;
revoke all on function public.upsert_my_hackathon_registration(jsonb) from anon, authenticated;
revoke all on function public.accept_hackathon_payment_terms(text, text) from anon, authenticated;
revoke all on function public.get_my_hackathon_registration(text) from anon, authenticated;
revoke all on function public.admin_list_hackathon_payments(text) from anon, authenticated;
revoke all on function public.admin_hackathon_payment_audit(uuid) from anon, authenticated;

grant execute on function public.get_hackathon_checkout_config(text) to anon, authenticated, service_role;
grant execute on function public.upsert_my_hackathon_registration(jsonb) to authenticated;
grant execute on function public.accept_hackathon_payment_terms(text, text) to authenticated;
grant execute on function public.get_my_hackathon_registration(text) to authenticated;
grant execute on function public.admin_list_hackathon_payments(text) to authenticated;
grant execute on function public.admin_hackathon_payment_audit(uuid) to authenticated;
