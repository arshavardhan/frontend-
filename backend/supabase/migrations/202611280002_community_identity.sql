-- ============================================================================
-- Migration 202611280002: community identity (unique usernames, public profile)
--
-- * community_profiles holds ONLY public fields (username, display name, avatar
--   colour). It never contains e-mail, phone, real names from applications,
--   resumes or academic data. Private `profiles` access is NOT broadened.
-- * Usernames: 3–24 ASCII letters/digits/underscore, stored lowercase,
--   case-insensitively unique, reserved names blocked, immutable after setup
--   (first release). Every relationship uses the immutable auth user UUID.
-- ============================================================================

create table if not exists public.reserved_usernames (
  username text primary key check (username = lower(username))
);

insert into public.reserved_usernames (username) values
  ('admin'), ('administrator'), ('root'), ('system'), ('sysadmin'), ('support'), ('help'), ('helpdesk'),
  ('moderator'), ('mod'), ('mods'), ('staff'), ('team'), ('teklozy'), ('teklozy_team'), ('teklozyhq'),
  ('official'), ('security'), ('abuse'), ('postmaster'), ('webmaster'), ('noreply'), ('no_reply'),
  ('everyone'), ('here'), ('channel'), ('all'), ('null'), ('undefined'), ('anonymous'), ('deleted'),
  ('deleted_user'), ('unknown'), ('owner'), ('management'), ('api'), ('bot'), ('server'), ('announcements')
on conflict do nothing;

alter table public.reserved_usernames enable row level security;
revoke all on public.reserved_usernames from anon, authenticated;

create table if not exists public.community_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text,
  avatar_color text not null default 'sky',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_profiles_username_format check (username ~ '^[a-z0-9_]{3,24}$'),
  constraint community_profiles_display_name_len check (display_name is null or char_length(display_name) between 1 and 40),
  constraint community_profiles_display_name_chars check (display_name is null or display_name !~ '[[:cntrl:]<>]'),
  constraint community_profiles_avatar_color check (avatar_color in ('sky', 'violet', 'emerald', 'amber', 'rose', 'slate', 'indigo', 'teal'))
);

-- Lowercase canonical storage + unique index = case-insensitive uniqueness.
create unique index if not exists community_profiles_username_key on public.community_profiles (username);

create or replace function public.community_profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.username is distinct from old.username then
      raise exception 'Usernames cannot be changed in this release.' using errcode = '42501';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'Profile owner cannot change.' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;
  if exists (select 1 from public.reserved_usernames r where r.username = new.username) then
    raise exception 'username_reserved' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists community_profiles_guard on public.community_profiles;
create trigger community_profiles_guard
before insert or update on public.community_profiles
for each row execute procedure public.community_profiles_guard();

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('username_check', 30, 60),
  ('username_claim', 10, 3600),
  ('profile_update', 20, 3600),
  ('profile_lookup', 120, 60)
on conflict (action) do nothing;

-- ----------------------------------------------------------------------------
-- Community eligibility: an active membership in any club, or platform staff.
-- ----------------------------------------------------------------------------
create or replace function public.is_community_eligible(p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_memberships m
    where m.student_id = coalesce(p_user, auth.uid()) and m.status = 'Active'
  ) or public.has_platform_permission('moderate_community', coalesce(p_user, auth.uid()));
$$;
revoke execute on function public.is_community_eligible(uuid) from public, anon;
grant execute on function public.is_community_eligible(uuid) to authenticated;

alter table public.community_profiles enable row level security;

-- Public identity is visible to other community-eligible users only (not anon,
-- not merely-registered accounts). Only public columns exist on this table.
drop policy if exists "Community members read public profiles" on public.community_profiles;
create policy "Community members read public profiles"
  on public.community_profiles for select
  to authenticated
  using (user_id = auth.uid() or public.is_community_eligible());

revoke all on public.community_profiles from anon, authenticated;
grant select (user_id, username, display_name, avatar_color, created_at) on public.community_profiles to authenticated;

-- ----------------------------------------------------------------------------
-- RPCs
-- ----------------------------------------------------------------------------
create or replace function public.normalize_username(p_username text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(coalesce(p_username, '')));
$$;

create or replace function public.check_username_available(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := public.normalize_username(p_username);
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  perform public.enforce_rate_limit('username_check');
  if v_name !~ '^[a-z0-9_]{3,24}$' then
    return jsonb_build_object('available', false, 'reason', 'invalid_format', 'username', v_name);
  end if;
  if exists (select 1 from public.reserved_usernames where username = v_name) then
    return jsonb_build_object('available', false, 'reason', 'reserved', 'username', v_name);
  end if;
  if exists (select 1 from public.community_profiles where username = v_name) then
    return jsonb_build_object('available', false, 'reason', 'taken', 'username', v_name);
  end if;
  return jsonb_build_object('available', true, 'reason', null, 'username', v_name);
end;
$$;
revoke execute on function public.check_username_available(text) from public, anon;
grant execute on function public.check_username_available(text) to authenticated;

-- Claim is safe under concurrency: the unique index decides the winner and the
-- loser receives a clean `username_taken` error.
create or replace function public.claim_username(p_username text, p_display_name text default null, p_avatar_color text default 'sky')
returns public.community_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := public.normalize_username(p_username);
  v_row public.community_profiles;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  perform public.enforce_rate_limit('username_claim');
  if not public.is_community_eligible(v_uid) then
    raise exception 'An approved club membership is required before choosing a community username.' using errcode = '42501';
  end if;
  if exists (select 1 from public.community_profiles where user_id = v_uid) then
    raise exception 'username_already_set' using errcode = '23505';
  end if;
  if v_name !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'invalid_username_format' using errcode = '23514',
      hint = 'Use 3–24 letters, numbers or underscores.';
  end if;
  begin
    insert into public.community_profiles (user_id, username, display_name, avatar_color)
    values (v_uid, v_name, nullif(btrim(coalesce(p_display_name, '')), ''), coalesce(p_avatar_color, 'sky'))
    returning * into v_row;
  exception
    when unique_violation then
      if exists (select 1 from public.community_profiles where user_id = v_uid) then
        raise exception 'username_already_set' using errcode = '23505';
      end if;
      raise exception 'username_taken' using errcode = '23505';
  end;
  return v_row;
end;
$$;
revoke execute on function public.claim_username(text, text, text) from public, anon;
grant execute on function public.claim_username(text, text, text) to authenticated;

create or replace function public.update_community_profile(p_display_name text, p_avatar_color text)
returns public.community_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.community_profiles;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  perform public.enforce_rate_limit('profile_update');
  update public.community_profiles
     set display_name = nullif(btrim(coalesce(p_display_name, '')), ''),
         avatar_color = coalesce(p_avatar_color, avatar_color)
   where user_id = auth.uid()
   returning * into v_row;
  if not found then
    raise exception 'Choose a username first.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;
revoke execute on function public.update_community_profile(text, text) from public, anon;
grant execute on function public.update_community_profile(text, text) to authenticated;

-- Public profile projection used by every community response.
create or replace function public.public_profile_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('user_id', p.user_id, 'username', p.username,
                               'display_name', p.display_name, 'avatar_color', p.avatar_color)
       from public.community_profiles p where p.user_id = p_user),
    jsonb_build_object('user_id', p_user, 'username', null, 'display_name', null, 'avatar_color', 'slate'));
$$;
revoke execute on function public.public_profile_json(uuid) from public, anon, authenticated;

create or replace function public.get_my_community_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'user_id', v_uid,
    'eligible', public.is_community_eligible(v_uid),
    'profile', (select to_jsonb(p) - 'updated_at' from public.community_profiles p where p.user_id = v_uid),
    'is_staff', public.has_platform_permission('moderate_community', v_uid)
  );
end;
$$;
revoke execute on function public.get_my_community_state() from public, anon;
grant execute on function public.get_my_community_state() to authenticated;

create or replace function public.get_public_profiles(p_user_ids uuid[])
returns setof jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_community_eligible() then
    raise exception 'Community access required.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_user_ids, 1), 0) > 200 then
    raise exception 'Too many profiles requested.' using errcode = '22023';
  end if;
  return query
    select public.public_profile_json(u) from unnest(p_user_ids) as u;
end;
$$;
revoke execute on function public.get_public_profiles(uuid[]) from public, anon;
grant execute on function public.get_public_profiles(uuid[]) to authenticated;
