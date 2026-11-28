-- ============================================================================
-- DEVELOPMENT-ONLY FIXTURES — never run against production.
--
-- Turns three accounts that you have already signed up locally (through the
-- app or `supabase auth` in a local stack) into an approved test community:
--   dev.student1@example.test  -> member of dev-club, username dev_student1
--   dev.student2@example.test  -> member of dev-club, username dev_student2
--   dev.moderator@example.test -> owner of dev-club,  username dev_moderator
--
-- Guard: the script refuses to run unless the session opts in explicitly:
--   set app.teklozy_dev_fixtures = 'enable';
--   \i backend/supabase/seed/dev_fixtures.sql
-- It creates no auth users, fake member counts or production data.
-- ============================================================================
do $$
declare
  v_enabled text := current_setting('app.teklozy_dev_fixtures', true);
  r record;
  v_user uuid;
  v_app text;
begin
  if v_enabled is distinct from 'enable' then
    raise notice 'dev fixtures skipped (set app.teklozy_dev_fixtures = ''enable'' in a local database to load them)';
    return;
  end if;

  for r in select * from (values
      ('dev.student1@example.test', 'dev_student1', 'member'),
      ('dev.student2@example.test', 'dev_student2', 'member'),
      ('dev.moderator@example.test', 'dev_moderator', 'owner')
    ) as t(email, username, role)
  loop
    select id into v_user from auth.users where email = r.email;
    if v_user is null then
      raise notice 'skipping %: sign this account up locally first', r.email;
      continue;
    end if;

    v_app := 'TK-CLB-DEV-' || left(replace(v_user::text, '-', ''), 8);
    insert into public.club_applications (
      id, club_id, club_name, student_id, full_name, email, phone, college, degree, branch, current_year,
      graduation_year, location, current_course, specialization, relevant_coursework, academic_projects_summary,
      certifications, primary_interest, reason_for_joining, learning_goals, expected_contributions,
      hackathon_experience, hours_per_week, work_mode_preference, status, consent_given
    ) values (
      v_app, 'dev-club', 'Development Club', v_user, 'Local Dev ' || r.username, r.email, '0000000000',
      'Local Dev College', 'B.Tech', 'CSE', '2', '2028', 'Localhost', 'B.Tech CSE', 'Systems', 'DSA', 'Fixture',
      'None', 'Web', 'Local testing', 'Testing', 'Testing', 'None', '4-6', 'Remote', 'Accepted', true
    ) on conflict (id) do nothing;

    insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email,
                                         college, community_role, application_id, status)
    values ('TK-MBR-DEV-LOCAL-' || left(replace(v_user::text, '-', ''), 6), 'dev-club', 'Development Club', v_user,
            'Local Dev ' || r.username, r.email, 'Local Dev College', r.role, v_app, 'Active')
    on conflict (club_id, student_id) where student_id is not null
    do update set status = 'Active', community_role = excluded.community_role;

    insert into public.community_profiles (user_id, username, display_name)
    values (v_user, r.username, initcap(replace(r.username, '_', ' ')))
    on conflict (user_id) do nothing;
  end loop;
end $$;
