-- ============================================================================
-- Razorpay payment ledger (QA review, 5 Dec 2026)
--
-- Every Razorpay payment for the hackathon is recorded here by the server:
--   * by the signed webhook (/api/razorpay-webhook: order.paid,
--     payment.captured, payment.failed), and
--   * when a registration is confirmed (/api/hackathon/register).
-- It lets the organisers find payments that never became a registration
-- (browser closed after paying, duplicate payment) and refund or confirm
-- them by hand. Server-only: no browser access at all.
-- Amounts are integer paise.
-- ============================================================================

create table if not exists public.hackathon_payments (
  payment_id text primary key check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  order_id text not null check (order_id ~ '^order_[A-Za-z0-9]+$'),
  user_id uuid references auth.users(id) on delete set null,
  event_id text not null default 'teklozy-hackathon-2026',
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null check (status in ('created', 'authorized', 'captured', 'failed', 'refunded')),
  registration_id text,
  last_event text,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hackathon_payments_order_idx on public.hackathon_payments (order_id);
create index if not exists hackathon_payments_user_idx on public.hackathon_payments (user_id);

-- Webhook deliveries already processed (Razorpay may send an event more than
-- once). Only the id and type are kept, never the payload.
create table if not exists public.razorpay_webhook_events (
  event_id text primary key,
  event_type text not null,
  received_at timestamptz not null default now()
);

alter table public.hackathon_payments enable row level security;
alter table public.razorpay_webhook_events enable row level security;
revoke all on public.hackathon_payments from anon, authenticated;
revoke all on public.razorpay_webhook_events from anon, authenticated;
grant all on public.hackathon_payments to service_role;
grant all on public.razorpay_webhook_events to service_role;

-- Status only moves forward (a late "failed" or "authorized" event never
-- overwrites "captured"; "refunded" is final).
create or replace function public.record_hackathon_payment(
  p_payment_id text,
  p_order_id text,
  p_user_id uuid,
  p_amount_paise integer,
  p_currency text,
  p_status text,
  p_event text,
  p_registration_id text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rank_of constant jsonb := '{"created":0,"failed":1,"authorized":2,"captured":3,"refunded":4}';
begin
  insert into public.hackathon_payments (payment_id, order_id, user_id, amount_paise, currency, status, registration_id, last_event, last_event_at)
  values (p_payment_id, p_order_id, p_user_id, p_amount_paise, p_currency, p_status, p_registration_id, p_event, now())
  on conflict (payment_id) do update set
    user_id = coalesce(public.hackathon_payments.user_id, excluded.user_id),
    registration_id = coalesce(excluded.registration_id, public.hackathon_payments.registration_id),
    status = case when (rank_of ->> excluded.status)::int > (rank_of ->> public.hackathon_payments.status)::int
                  then excluded.status else public.hackathon_payments.status end,
    last_event = excluded.last_event,
    last_event_at = now(),
    updated_at = now();
end;
$$;

revoke all on function public.record_hackathon_payment(text, text, uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_hackathon_payment(text, text, uuid, integer, text, text, text, text) to service_role;

-- Report-only: captured payments with no confirmed registration, and accounts
-- that paid more than once. Never changes data.
create or replace function public.audit_hackathon_payments()
returns table (problem text, payment_id text, order_id text, user_id uuid, amount_paise integer, captured_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select 'captured_without_registration', p.payment_id, p.order_id, p.user_id, p.amount_paise, p.last_event_at
    from public.hackathon_payments p
   where p.status = 'captured'
     and not exists (select 1 from public.hackathon_registrations r where r.payment_reference = p.payment_id)
  union all
  select 'account_paid_more_than_once', p.payment_id, p.order_id, p.user_id, p.amount_paise, p.last_event_at
    from public.hackathon_payments p
   where p.status = 'captured' and p.user_id is not null
     and (select count(*) from public.hackathon_payments q where q.user_id = p.user_id and q.status = 'captured' and q.event_id = p.event_id) > 1;
$$;

revoke all on function public.audit_hackathon_payments() from public, anon, authenticated;
grant execute on function public.audit_hackathon_payments() to service_role;
