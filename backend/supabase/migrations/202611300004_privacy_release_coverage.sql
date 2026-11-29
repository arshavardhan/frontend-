-- ============================================================================
-- Migration 202611300004: privacy export and erasure cover the active release
--
-- The privacy migrations (0008/0009) predate hackathon registration and the
-- payments schema (202611290001/0002), so:
--   * export did not include event/hackathon registrations or payment records;
--   * account erasure did not touch hackathon teams or their participants.
--
-- Export: export_my_data_v3() = v2 + event registrations, hackathon team
-- registrations and payment summaries (no session tokens or provider secrets).
--
-- Erasure: perform_account_erasure() now also erases hackathon data unless an
-- 'applications' legal hold is active:
--   * unpaid registrations (no payment attempts) are deleted;
--   * registrations with payment attempts keep the financial record (order and
--     payment ids, amounts, statuses) but every personal field is replaced and
--     teammates' details are deleted. How long financial records must be kept
--     is a business/legal decision recorded in docs/RELEASE_DECISIONS.md.
-- ============================================================================

create or replace function public.erase_hackathon_data(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := (select lower(email) from auth.users where id = p_user);
  v_deleted int := 0;
  v_anonymised int := 0;
  r record;
begin
  for r in
    select t.id, exists (select 1 from payments.order_attempts a where a.registration_id = t.id) as has_payments
      from public.hackathon_teams t
     where t.owner_user_id = p_user or (v_email is not null and lower(t.leader_email) = v_email)
     for update
  loop
    delete from public.hackathon_participants where team_id = r.id;
    if r.has_payments then
      update public.hackathon_teams set
        team_name = '[erased]', leader_name = '[erased]',
        leader_email = 'erased-' || r.id::text || '@invalid.teklozy',
        leader_phone = '0000000000', leader_college = '[erased]',
        leader_department = null, leader_year = null, leader_github = null, leader_linkedin = null,
        owner_user_id = null
      where id = r.id;
      v_anonymised := v_anonymised + 1;
    else
      delete from payments.audit_log where registration_id = r.id;
      delete from public.hackathon_teams where id = r.id;
      v_deleted := v_deleted + 1;
    end if;
  end loop;
  update payments.order_attempts set created_by = null where created_by = p_user;
  update payments.refunds set requested_by = '00000000-0000-0000-0000-000000000000' where requested_by = p_user;
  update payments.audit_log set actor = 'user:erased' where actor = 'user:' || p_user::text;
  return jsonb_build_object('hackathon_deleted', v_deleted, 'hackathon_anonymised', v_anonymised);
end;
$$;
revoke all on function public.erase_hackathon_data(uuid) from public, anon, authenticated;
grant execute on function public.erase_hackathon_data(uuid) to service_role;

-- Wrap the existing erasure so every caller (run_due_erasures, restore re-apply)
-- picks up the hackathon step without copying the original body.
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'perform_account_erasure_core') then
    alter function public.perform_account_erasure(uuid, text) rename to perform_account_erasure_core;
  end if;
end $$;
revoke all on function public.perform_account_erasure_core(uuid, text) from public, anon, authenticated;
grant execute on function public.perform_account_erasure_core(uuid, text) to service_role;

create or replace function public.perform_account_erasure(p_user uuid, p_request_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb := public.perform_account_erasure_core(p_user, p_request_reference);
  v_hold_apps boolean := exists (select 1 from public.legal_holds h where h.user_id = p_user and h.scope = 'applications'
                                   and h.released_at is null and h.expires_at > now());
begin
  -- Same holds as the core step: nothing while the account is held, and
  -- registrations are kept while an 'applications' hold is active.
  if not public.is_under_legal_hold(p_user, 'account') and not v_hold_apps then
    v_result := v_result || public.erase_hackathon_data(p_user);
  end if;
  return v_result;
end;
$$;
revoke all on function public.perform_account_erasure(uuid, text) from public, anon, authenticated;
grant execute on function public.perform_account_erasure(uuid, text) to service_role;

create or replace function public.export_my_data_v3()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v jsonb;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  v := public.export_my_data_v2();
  v_email := (select lower(email) from auth.users where id = v_uid);
  return v || jsonb_build_object(
    'event_registrations', coalesce((select jsonb_agg(to_jsonb(e) - 'reviewer_notes' order by e.created_at)
        from public.event_registrations e where e.student_id = v_uid or lower(e.email) = v_email), '[]'::jsonb),
    'hackathon_registrations', coalesce((select jsonb_agg(jsonb_build_object(
        'reference', t.registration_id, 'event_id', t.event_id, 'team_name', t.team_name, 'team_size', t.team_size,
        'challenge', t.challenge_domain || ' / ' || t.challenge_name,
        'leader', jsonb_build_object('name', t.leader_name, 'email', t.leader_email, 'phone', t.leader_phone,
                                     'college', t.leader_college, 'department', t.leader_department, 'year', t.leader_year,
                                     'github', t.leader_github, 'linkedin', t.leader_linkedin),
        'members_you_entered', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'email', p.email,
            'phone', p.phone, 'college', p.college) order by p.member_index)
            from public.hackathon_participants p where p.team_id = t.id), '[]'::jsonb),
        'registration_status', t.status, 'payment_status', t.payment_status,
        'amount_minor', t.amount_minor, 'currency', t.currency,
        'terms_version_accepted', t.terms_version_accepted, 'terms_accepted_at', t.terms_accepted_at,
        'created_at', t.created_at,
        'payment_attempts', coalesce((select jsonb_agg(jsonb_build_object(
            'order_id', a.order_id, 'status', a.status, 'environment', a.environment, 'amount_minor', a.amount_minor,
            'currency', a.currency, 'created_at', a.created_at, 'paid_at', a.paid_at,
            'payments', coalesce((select jsonb_agg(jsonb_build_object('cf_payment_id', x.cf_payment_id, 'status', x.payment_status,
                'amount_minor', x.amount_minor, 'method', x.payment_group, 'time', x.payment_time))
                from payments.transactions x where x.order_id = a.order_id), '[]'::jsonb),
            'refunds', coalesce((select jsonb_agg(jsonb_build_object('refund_id', f.refund_id, 'status', f.status,
                'amount_minor', f.amount_minor, 'created_at', f.created_at))
                from payments.refunds f where f.order_id = a.order_id), '[]'::jsonb))
            order by a.attempt_no) from payments.order_attempts a where a.registration_id = t.id), '[]'::jsonb))
        order by t.created_at)
      from public.hackathon_teams t where t.owner_user_id = v_uid), '[]'::jsonb));
end;
$$;
revoke all on function public.export_my_data_v3() from public, anon, authenticated;
grant execute on function public.export_my_data_v3() to authenticated;
