-- =============================================================================
-- Teklozy launch — STEP 3: checks after step 2 (read-only)
-- Run each query separately in the SQL Editor (select the lines, then Run).
-- =============================================================================

-- 3a. Integrity report. Expected: no rows. Fix any rows by hand (nothing is
--     changed automatically).
select * from public.audit_launch_integrity();

-- 3b. Payments report. Run DAILY while registration is open.
--     captured_without_registration -> the person paid but has no Pass ID:
--       contact them (they can reopen the hackathon page on the same device),
--       or register them by hand.
--     account_paid_more_than_once  -> refund the extra payment in Razorpay.
select * from public.audit_hackathon_payments();

-- 3c. The browser must not be able to write registrations / applications.
--     Expected: nothing for anon; authenticated has SELECT (and UPDATE on
--     club_applications, limited by RLS to mentors/management).
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
  from information_schema.role_table_grants
 where table_schema = 'public'
   and table_name in ('hackathon_registrations','club_applications','hackathon_payments','razorpay_webhook_events','hackathon_teams','hackathon_participants','cashfree_orders')
   and grantee in ('anon','authenticated')
 group by 1, 2 order by 1, 2;

-- 3d. Policies now in force on these tables and on resume storage.
select schemaname, tablename, policyname, cmd, roles
  from pg_policies
 where (schemaname = 'public' and tablename in ('hackathon_registrations','club_applications','hackathon_teams','hackathon_participants','cashfree_orders'))
    or (schemaname = 'storage' and tablename = 'objects')
 order by 1, 2, 3;

-- 3e. The two-club rule triggers exist (expected: 2 rows).
select event_object_table, trigger_name from information_schema.triggers
 where trigger_name in ('club_applications_enforce_places','club_memberships_enforce_places')
 group by 1, 2;

-- 3f. Sign-up always creates students (expected: 'student').
select role, count(*) from public.profiles group by role;

-- 3g. Make someone a mentor (club reviewer) or management — ONLY staff:
-- update public.profiles set role = 'teacher'    where id = (select id from auth.users where email = 'mentor@example.com');
-- update public.profiles set role = 'management' where id = (select id from auth.users where email = 'admin@example.com');
