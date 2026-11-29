-- ============================================================================
-- Migration 202611300005: owner decisions for Teklozy Hackathon 2026 payments
--
-- Decisions supplied by the owner on 29 Nov 2026:
--   * The fee is NON-REFUNDABLE.
--   * ₹150 per participant is the price students pay; any tax is included in
--     it (the shown wording is "inclusive of all applicable taxes"; GST
--     liability itself is for the operator's accountant to confirm).
--   * Capacity is counted in TEAMS. About 100 teams are expected and more are
--     accepted, so paid teams are always admitted (over_capacity_action =
--     'admit'); 250 is kept only as the planning figure from the event page.
--   * Only the team leader signs up and pays; teammates do not need accounts.
--   * Hackathon Terms (version hackathon-2026-v1, page /#hackathon-terms) must
--     be read and accepted before payment.
--
-- Checkout stays DISABLED (checkout_enabled = false) until Cashfree is set up.
--
-- Also:
--   * The leader e-mail on a registration is always the signed-in account's
--     e-mail (the browser cannot register someone else as leader).
--   * Non-refundable has two necessary exceptions that staff can still refund
--     without enabling general refunds: a second (duplicate) payment for an
--     already-paid team, and a payment whose amount did not match the order.
-- ============================================================================

update payments.event_config set
  capacity = 250,
  capacity_unit = 'teams',
  over_capacity_action = 'admit',
  terms_version = 'hackathon-2026-v1',
  refund_policy_url = '/#hackathon-terms',
  tax_note = 'The fee is ₹150 per participant, inclusive of all applicable taxes, and is non-refundable.',
  refunds_enabled = false,
  updated_at = now()
where event_id = 'teklozy-hackathon-2026';

-- ---------------------------------------------------------------------------
-- Leader = signed-in account. Wrap the existing function so its validation and
-- locking stay unchanged; only the leader e-mail is replaced by the account's.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'upsert_my_hackathon_registration_core') then
    alter function public.upsert_my_hackathon_registration(jsonb) rename to upsert_my_hackathon_registration_core;
  end if;
end $$;
revoke all on function public.upsert_my_hackathon_registration_core(jsonb) from public, anon, authenticated;

create or replace function public.upsert_my_hackathon_registration(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'Sign in to register.' using errcode = '28000';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is null or v_email = '' then
    raise exception 'Your account has no e-mail address. Sign in with an e-mail or Google account to register.'
      using errcode = '22023';
  end if;
  return public.upsert_my_hackathon_registration_core(coalesce(p, '{}'::jsonb) || jsonb_build_object('leaderEmail', v_email));
end;
$$;
revoke all on function public.upsert_my_hackathon_registration(jsonb) from public, anon;
grant execute on function public.upsert_my_hackathon_registration(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Refunds: general refunds stay off (non-refundable), but duplicate and
-- wrong-amount payments can always be returned by staff.
-- ---------------------------------------------------------------------------
drop function if exists payments.begin_refund(uuid, uuid, integer, text, text);

create or replace function payments.begin_refund(
  p_registration uuid, p_staff uuid, p_amount_minor integer, p_reason text, p_environment text,
  p_order_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.hackathon_teams;
  c payments.event_config;
  a payments.order_attempts;
  r payments.refunds;
  v_order text;
  v_paid int;
  v_refunded int;
  v_exception boolean := false;
  n int;
begin
  if not exists (select 1 from public.profiles where id = p_staff and role = 'management') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into t from public.hackathon_teams where id = p_registration for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_refundable'); end if;
  select * into c from payments.event_config where event_id = t.event_id;

  v_order := coalesce(p_order_id, t.paid_order_id);
  select * into a from payments.order_attempts where order_id = v_order and registration_id = t.id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_refundable'); end if;
  if a.environment <> p_environment then return jsonb_build_object('ok', false, 'reason', 'environment_mismatch'); end if;

  -- Money actually received on this order.
  select coalesce(sum(amount_minor), 0) into v_paid from payments.transactions
   where order_id = a.order_id and payment_status = 'SUCCESS';
  if v_paid = 0 then return jsonb_build_object('ok', false, 'reason', 'not_refundable'); end if;

  v_exception := exists (select 1 from payments.transactions x where x.order_id = a.order_id
                          and x.payment_status = 'SUCCESS' and x.is_duplicate)
              or a.status = 'AMOUNT_MISMATCH'
              or (a.order_id is distinct from t.paid_order_id and t.payment_status = 'Paid');
  if not v_exception and not c.refunds_enabled then
    return jsonb_build_object('ok', false, 'reason', 'refunds_disabled');
  end if;

  -- Re-use an in-flight request instead of creating a second refund.
  select * into r from payments.refunds where order_id = a.order_id and status in ('REQUESTED', 'CREATE_FAILED')
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'refund', to_jsonb(r), 'orderId', a.order_id);
  end if;
  select coalesce(sum(amount_minor), 0) into v_refunded from payments.refunds
   where order_id = a.order_id and status not in ('CANCELLED', 'REJECTED', 'CREATE_FAILED');
  if p_amount_minor <= 0 or v_refunded + p_amount_minor > v_paid then
    return jsonb_build_object('ok', false, 'reason', 'amount_exceeds_paid');
  end if;
  select count(*) + 1 into n from payments.refunds where order_id = a.order_id;
  insert into payments.refunds (refund_id, order_id, registration_id, amount_minor, currency, reason, requested_by)
  values ('rf' || replace(a.order_id, '_', '') || 'n' || n, a.order_id, t.id, p_amount_minor, a.currency,
          left(p_reason, 100), p_staff)
  returning * into r;
  perform payments.audit(t.id, a.order_id, 'staff:' || p_staff,
                         case when v_exception then 'refund_requested_exception' else 'refund_requested' end,
                         jsonb_build_object('refund_id', r.refund_id, 'amount_minor', p_amount_minor));
  return jsonb_build_object('ok', true, 'refund', to_jsonb(r), 'orderId', a.order_id, 'exception', v_exception);
end;
$$;
revoke all on function payments.begin_refund(uuid, uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function payments.begin_refund(uuid, uuid, integer, text, text, text) to service_role;
