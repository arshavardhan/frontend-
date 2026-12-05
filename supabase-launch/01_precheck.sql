-- =============================================================================
-- Teklozy launch — STEP 1: read-only pre-check (changes nothing)
-- Supabase Dashboard → SQL Editor → New query → paste all → Run.
-- Every row with status 'FIX FIRST' must be fixed by hand before step 2.
-- =============================================================================
drop table if exists pg_temp.teklozy_precheck;
create temp table teklozy_precheck (check_name text, status text, details text);

do $$
declare n int; d text;
begin
  -- Tables the site needs
  foreach d in array array['profiles','clubs','club_applications','club_memberships','hackathon_registrations','contact_submissions'] loop
    insert into teklozy_precheck values ('table public.' || d || ' exists',
      case when to_regclass('public.' || d) is not null then 'OK' else 'FIX FIRST' end,
      case when to_regclass('public.' || d) is not null then '' else 'Run the earlier migrations in backend/supabase/migrations first' end);
  end loop;

  if to_regclass('public.hackathon_registrations') is not null then
    -- Same Razorpay payment used by two registrations (blocks step 2)
    execute $q$select count(*), string_agg(payment_reference, ', ') from (
      select payment_reference from public.hackathon_registrations
      where payment_reference is not null group by 1 having count(*) > 1) x$q$ into n, d;
    insert into teklozy_precheck values ('payment used by more than one registration', case when n = 0 then 'OK' else 'FIX FIRST' end, coalesce(d, ''));

    -- One account with two registrations (blocks step 2)
    execute $q$select count(*), string_agg(user_id::text, ', ') from (
      select user_id from public.hackathon_registrations
      where user_id is not null group by user_id, event_id having count(*) > 1) x$q$ into n, d;
    insert into teklozy_precheck values ('account with more than one hackathon registration', case when n = 0 then 'OK' else 'FIX FIRST' end, coalesce(d, ''));

    -- Rows marked Paid without a payment id (review; does not block)
    execute $q$select count(*) from public.hackathon_registrations where payment_status = 'Paid' and payment_reference is null$q$ into n;
    insert into teklozy_precheck values ('Paid registrations without a payment id', case when n = 0 then 'OK' else 'REVIEW' end, n || ' row(s)');

    execute $q$select count(*) from public.hackathon_registrations$q$ into n;
    insert into teklozy_precheck values ('hackathon registrations today', 'INFO', n || ' row(s)');
  end if;

  if to_regclass('public.profiles') is not null then
    select count(*), string_agg(p.id::text, ', ') into n, d
      from public.profiles p join auth.users u on u.id = p.id
     where p.role in ('teacher', 'management')
       and coalesce(u.raw_user_meta_data ->> 'requested_role', u.raw_user_meta_data ->> 'role') = p.role;
    insert into teklozy_precheck values ('mentor/management accounts that chose the role at sign-up', case when n = 0 then 'OK' else 'REVIEW' end,
      coalesce(d, '') || case when n > 0 then '  -> if not real staff: update public.profiles set role = ''student'' where id = ''<id>'';' else '' end);
  end if;

  if to_regclass('public.club_applications') is not null then
    execute $q$select count(*), string_agg(student_id::text, ', ') from (
      select student_id from (
        select student_id, club_id from public.club_applications
         where student_id is not null and status in ('Submitted','Under Review','Shortlisted','Interview Scheduled','Waitlisted','Accepted')
        union
        select student_id, club_id from public.club_memberships where student_id is not null and status = 'Active') t
      group by student_id having count(distinct club_id) > 2) x$q$ into n, d;
    insert into teklozy_precheck values ('students holding more than two club places', case when n = 0 then 'OK' else 'REVIEW' end, coalesce(d, ''));
  end if;

  if to_regclass('public.clubs') is not null then
    execute $q$select count(*) from public.clubs where id in ('dev-club','ai-data-club','design-creative-club','cyber-cloud-club','innovation-club')$q$ into n;
    insert into teklozy_precheck values ('the 5 clubs exist in public.clubs', case when n = 5 then 'OK' else 'INFO' end, n || ' of 5 (step 2 adds the missing ones)');
  end if;

  select count(*) into n from storage.buckets where id = 'club-resumes';
  insert into teklozy_precheck values ('private bucket club-resumes exists', case when n = 1 then 'OK' else 'INFO' end, case when n = 1 then '' else 'created by migration 202611170001' end);

  insert into teklozy_precheck values ('legacy Cashfree tables present', 'INFO',
    concat_ws(', ', case when to_regclass('public.hackathon_teams') is not null then 'hackathon_teams' end,
                    case when to_regclass('public.hackathon_participants') is not null then 'hackathon_participants' end,
                    case when to_regclass('public.cashfree_orders') is not null then 'cashfree_orders' end));
end $$;

select * from teklozy_precheck order by case status when 'FIX FIRST' then 0 when 'REVIEW' then 1 when 'INFO' then 3 else 2 end, check_name;
