-- Rollback for 202611290002_hackathon_cashfree_hardening.sql.
-- Review before running. It DROPS the payments schema (order attempts,
-- verified transactions, refunds and audit history). Export them first:
--   copy (select * from payments.order_attempts) to stdout with csv header; -- etc.
-- It does NOT restore 202611290001's anonymous read/insert policies, because
-- those exposed participant contact details and allowed self-marked payments.

begin;

drop function if exists public.get_hackathon_checkout_config(text);
drop function if exists public.upsert_my_hackathon_registration(jsonb);
drop function if exists public.accept_hackathon_payment_terms(text, text);
drop function if exists public.get_my_hackathon_registration(text);
drop function if exists public.admin_list_hackathon_payments(text);
drop function if exists public.admin_hackathon_payment_audit(uuid);

drop schema if exists payments cascade;

drop policy if exists "Management reads hackathon teams" on public.hackathon_teams;
drop policy if exists "Management reads hackathon participants" on public.hackathon_participants;
drop trigger if exists hackathon_teams_set_updated_at on public.hackathon_teams;
drop index if exists public.hackathon_teams_one_active_per_owner;
drop index if exists public.hackathon_teams_one_active_per_leader_email;
drop index if exists public.hackathon_teams_owner_idx;
drop index if exists public.hackathon_teams_event_status_idx;

alter table public.hackathon_teams
  drop column if exists event_id,
  drop column if exists owner_user_id,
  drop column if exists fee_per_participant_minor,
  drop column if exists amount_minor,
  drop column if exists currency,
  drop column if exists terms_version_accepted,
  drop column if exists terms_accepted_at,
  drop column if exists paid_order_id,
  drop column if exists paid_at,
  drop column if exists confirmed_at,
  drop column if exists cancelled_at,
  drop column if exists needs_review,
  drop column if exists review_reason;

comment on table public.cashfree_orders is null;
comment on table public.payment_transactions is null;
comment on table public.cashfree_webhook_events is null;

commit;
