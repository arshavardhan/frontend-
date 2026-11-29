-- ============================================================================
-- Migration 202611300003: self-registered accounts are always students
--
-- handle_new_user() previously accepted raw_user_meta_data.requested_role =
-- 'teacher', so anyone calling the Auth sign-up API could make themselves a
-- mentor. Sign-up metadata is user-controlled, so it must never grant a role.
-- Mentor ('teacher') and 'management' roles are assigned only by staff
-- (SQL editor / service role); see docs/AUTH_SETUP.md.
--
-- Also accepts Google's `name` claim when `full_name` is absent and bounds the
-- stored name length. Existing profiles are not changed.
-- ============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, institution_name, role)
  values (
    new.id,
    left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 120),
    left(btrim(coalesce(new.raw_user_meta_data ->> 'institution_name', '')), 160),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Report (do not change) accounts that may have self-assigned the mentor role
-- before this migration, for staff to review.
create or replace function public.audit_self_assigned_roles()
returns table (user_id uuid, role text, requested_role text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.role, u.raw_user_meta_data ->> 'requested_role', p.created_at
    from public.profiles p join auth.users u on u.id = p.id
   where p.role <> 'student' and u.raw_user_meta_data ? 'requested_role';
$$;
revoke all on function public.audit_self_assigned_roles() from public, anon, authenticated;
grant execute on function public.audit_self_assigned_roles() to service_role;
