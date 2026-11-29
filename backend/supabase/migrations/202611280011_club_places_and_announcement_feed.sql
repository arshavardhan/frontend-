-- ============================================================================
-- Migration 202611280011: two-club place limit, durable announcement feed,
-- and Realtime traffic controls for launch on Supabase Pro.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Club places: at most N (default 2) clubs per user, counting
--    ACTIVE memberships + PENDING applications to distinct clubs.
--
--    Pending application statuses (occupy a place):
--      Submitted, Under Review, Shortlisted, Interview Scheduled, Waitlisted
--    Do NOT occupy a place: Draft (never submitted), Accepted (the place is
--    held by the resulting membership instead), Rejected, Withdrawn.
--    Memberships occupy a place only while status = 'Active'
--    (Inactive / Alumni do not).
-- ----------------------------------------------------------------------------
insert into public.platform_settings (key, value, note) values
  ('club_places', '{"limit": 2}'::jsonb, 'Maximum clubs per user: active memberships plus pending applications to distinct clubs.')
on conflict (key) do nothing;

create or replace function public.club_place_limit()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (value ->> 'limit')::int from public.platform_settings where key = 'club_places'), 2);
$$;

create or replace function public.application_status_occupies(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Waitlisted');
$$;

create index if not exists club_applications_student_pending_idx
  on public.club_applications (student_id, club_id)
  where status in ('Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Waitlisted');

-- Distinct clubs a user occupies, excluding one club (the one being changed).
create or replace function public.club_places_used(p_user uuid, p_except_club text default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from (
    select club_id from public.club_memberships
     where student_id = p_user and status = 'Active' and club_id is distinct from p_except_club
    union
    select club_id from public.club_applications
     where student_id = p_user and public.application_status_occupies(status) and club_id is distinct from p_except_club
  ) x;
$$;

-- Serialises every place-changing write for one user (advisory transaction
-- lock), then counts with a fresh snapshot. Two concurrent requests for the
-- same user therefore cannot both see "1 used".
create or replace function public.assert_club_place_available(p_user uuid, p_club text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_used integer; v_limit integer := public.club_place_limit();
begin
  perform pg_advisory_xact_lock(hashtextextended('teklozy.club_places:' || p_user::text, 0));
  v_used := public.club_places_used(p_user, p_club);
  if v_used >= v_limit then
    raise exception 'club_place_limit' using errcode = '23514',
      detail = format('%s of %s club places are already in use.', v_used, v_limit),
      hint = format('You can be in at most %s clubs at a time — active memberships plus pending applications. Withdraw a pending application or leave a club to free a place.', v_limit);
  end if;
end;
$$;

create or replace function public.club_applications_place_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.student_id is null or not public.application_status_occupies(new.status) then return new; end if;
  if tg_op = 'UPDATE' and public.application_status_occupies(old.status)
     and old.student_id is not distinct from new.student_id and old.club_id = new.club_id then
    return new;  -- already occupied this place (e.g. Submitted → Under Review)
  end if;
  perform public.assert_club_place_available(new.student_id, new.club_id);
  return new;
end;
$$;
drop trigger if exists club_applications_place_guard on public.club_applications;
create trigger club_applications_place_guard
before insert or update of status, student_id, club_id on public.club_applications
for each row execute procedure public.club_applications_place_guard();

create or replace function public.club_memberships_place_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.student_id is null or new.status <> 'Active' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'Active'
     and old.student_id is not distinct from new.student_id and old.club_id = new.club_id then
    return new;
  end if;
  -- A pending application to the SAME club is excluded from the count, so
  -- acceptance converts that place into membership instead of using another.
  perform public.assert_club_place_available(new.student_id, new.club_id);
  return new;
end;
$$;
drop trigger if exists club_memberships_place_guard on public.club_memberships;
create trigger club_memberships_place_guard
before insert or update of status, student_id, club_id on public.club_memberships
for each row execute procedure public.club_memberships_place_guard();

-- Idempotent submission: a retry for the same club returns the existing
-- application; a previously withdrawn application (or a former membership)
-- is reopened in place. Rejected applications are not reopened.
alter function public.submit_club_application(jsonb) rename to submit_club_application_insert;
revoke execute on function public.submit_club_application_insert(jsonb) from public, anon, authenticated;

create or replace function public.submit_club_application(p_application jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club text := p_application ->> 'clubId';
  v_app public.club_applications;
begin
  if v_uid is null then raise exception 'Sign in before applying to a club.' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('teklozy.club_places:' || v_uid::text, 0));
  select * into v_app from public.club_applications where club_id = v_club and student_id = v_uid for update;
  if found then
    if public.application_status_occupies(v_app.status) then
      return to_jsonb(v_app) || jsonb_build_object('replayed', true);
    elsif v_app.status = 'Withdrawn'
       or (v_app.status = 'Accepted' and not exists (select 1 from public.club_memberships m
                                                       where m.club_id = v_club and m.student_id = v_uid and m.status = 'Active')) then
      perform public.enforce_rate_limit('submit_application');
      perform public.assert_onboarding_allowed(v_uid, 'application');
      update public.club_applications set status = 'Submitted', updated_at = now() where id = v_app.id returning * into v_app;
      insert into public.membership_audit_log (actor_id, action, application_id, club_id, target_user_id, details)
      values (v_uid, 'application_reopened', v_app.id, v_club, v_uid, '{}'::jsonb);
      return to_jsonb(v_app) || jsonb_build_object('replayed', false, 'reopened', true);
    elsif v_app.status = 'Accepted' then
      raise exception 'already_member' using errcode = '23505', hint = 'You are already a member of this club.';
    else
      raise exception 'already_applied' using errcode = '23505',
        hint = 'You have already applied to this club and the application was not accepted. Contact the club leads if you think this is a mistake.';
    end if;
  end if;
  v_app := public.submit_club_application_insert(p_application);
  return to_jsonb(v_app) || jsonb_build_object('replayed', false);
end;
$$;
revoke execute on function public.submit_club_application(jsonb) from public, anon;
grant execute on function public.submit_club_application(jsonb) to authenticated;

create or replace function public.withdraw_club_application(p_application_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_app public.club_applications;
begin
  select * into v_app from public.club_applications where id = p_application_id and student_id = auth.uid() for update;
  if not found then raise exception 'Application not found.' using errcode = 'P0002'; end if;
  if v_app.status = 'Withdrawn' then return to_jsonb(v_app) || jsonb_build_object('changed', false); end if;
  if not public.application_status_occupies(v_app.status) then
    raise exception 'not_withdrawable' using errcode = '55000', hint = 'Only pending applications can be withdrawn. To leave a club, use Leave club.';
  end if;
  update public.club_applications set status = 'Withdrawn', updated_at = now() where id = v_app.id returning * into v_app;
  insert into public.membership_audit_log (actor_id, action, application_id, club_id, target_user_id, details)
  values (auth.uid(), 'application_withdrawn', v_app.id, v_app.club_id, auth.uid(), '{}'::jsonb);
  return to_jsonb(v_app) || jsonb_build_object('changed', true);
end;
$$;

create or replace function public.leave_club(p_club_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_m public.club_memberships;
begin
  select * into v_m from public.club_memberships where club_id = p_club_id and student_id = auth.uid() for update;
  if not found or v_m.status <> 'Active' then
    raise exception 'not_a_member' using errcode = 'P0002', hint = 'You are not an active member of this club.';
  end if;
  if v_m.community_role = 'owner' and not exists (
       select 1 from public.club_memberships o where o.club_id = p_club_id and o.status = 'Active'
          and o.community_role = 'owner' and o.student_id <> auth.uid()) then
    raise exception 'last_owner' using errcode = '55000', hint = 'Hand ownership to another member before leaving.';
  end if;
  -- Status change (history kept). The access trigger rotates realtime topics
  -- so already-connected sockets stop receiving this club's events.
  update public.club_memberships set status = 'Inactive', status_changed_at = now() where id = v_m.id returning * into v_m;
  delete from public.channel_members cm using public.community_channels c
   where c.id = cm.channel_id and c.club_id = p_club_id and cm.user_id = auth.uid();
  delete from public.channel_presence p using public.community_channels c
   where c.id = p.channel_id and c.club_id = p_club_id and p.user_id = auth.uid();
  insert into public.membership_audit_log (actor_id, action, club_id, target_user_id, details)
  values (auth.uid(), 'left_club', p_club_id, auth.uid(), '{}'::jsonb);
  return jsonb_build_object('club_id', p_club_id, 'status', v_m.status);
end;
$$;

create or replace function public.get_my_club_places()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'limit', public.club_place_limit(),
    'used', public.club_places_used(auth.uid(), null),
    'places', coalesce((
      select jsonb_agg(x order by x ->> 'since') from (
        select jsonb_build_object('club_id', m.club_id, 'club_name', m.club_name, 'kind', 'membership', 'status', m.status,
                                  'since', m.joined_at, 'can_leave', true) x
          from public.club_memberships m where m.student_id = auth.uid() and m.status = 'Active'
        union all
        select jsonb_build_object('club_id', a.club_id, 'club_name', a.club_name, 'kind', 'application', 'status', a.status,
                                  'since', a.created_at, 'application_id', a.id, 'can_withdraw', true)
          from public.club_applications a
         where a.student_id = auth.uid() and public.application_status_occupies(a.status)
           and not exists (select 1 from public.club_memberships m where m.student_id = auth.uid() and m.club_id = a.club_id and m.status = 'Active')
      ) s), '[]'::jsonb));
$$;

-- Audit of users already above the limit (reported, never auto-removed).
create table if not exists public.club_place_audit (
  id bigint generated always as identity primary key,
  audited_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id) on delete cascade,  -- removed with the account
  place_limit integer not null,
  places_used integer not null,
  active_clubs text[] not null,
  pending_clubs text[] not null,
  resolved_at timestamptz,
  resolution_note text
);
alter table public.club_place_audit enable row level security;
revoke all on public.club_place_audit from anon, authenticated;

create or replace function public.audit_club_places()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  insert into public.club_place_audit (user_id, place_limit, places_used, active_clubs, pending_clubs)
  select u.user_id, public.club_place_limit(), public.club_places_used(u.user_id, null),
         coalesce((select array_agg(club_id order by club_id) from public.club_memberships where student_id = u.user_id and status = 'Active'), '{}'),
         coalesce((select array_agg(club_id order by club_id) from public.club_applications
                    where student_id = u.user_id and public.application_status_occupies(status)), '{}')
    from (select student_id as user_id from public.club_memberships where student_id is not null and status = 'Active'
          union select student_id from public.club_applications where student_id is not null and public.application_status_occupies(status)) u
   where public.club_places_used(u.user_id, null) > public.club_place_limit();
  get diagnostics n = row_count;
  return n;
end;
$$;
-- Run once now. Violations are reported in club_place_audit; nothing is deleted.
-- Those users cannot take NEW places until they are below the limit.
select public.audit_club_places();

-- ----------------------------------------------------------------------------
-- 2. Durable announcement feed (one row per publication; member reads)
-- ----------------------------------------------------------------------------
alter table public.club_announcements add column if not exists author_id uuid references auth.users(id) on delete set null;
alter table public.club_announcements add column if not exists client_request_id uuid;
alter table public.club_announcements add column if not exists visibility text not null default 'members';
alter table public.club_announcements add column if not exists deleted_at timestamptz;
alter table public.club_announcements drop constraint if exists club_announcements_visibility_check;
alter table public.club_announcements add constraint club_announcements_visibility_check check (visibility in ('members', 'public'));
alter table public.club_announcements drop constraint if exists club_announcements_size_check;
alter table public.club_announcements add constraint club_announcements_size_check
  check (char_length(title) <= 140 and char_length(content) <= 2000) not valid;
-- Rows published before this migration were readable by anyone; keep that
-- (honest) visibility rather than silently changing what was already public.
update public.club_announcements set visibility = 'public' where author_id is null and client_request_id is null and visibility = 'members';
create unique index if not exists club_announcements_request_key on public.club_announcements (author_id, client_request_id)
  where client_request_id is not null;
create index if not exists club_announcements_feed_idx on public.club_announcements (club_id, published_at desc, id desc)
  where deleted_at is null;

drop policy if exists "Public reads club announcements" on public.club_announcements;
drop policy if exists "Anyone reads public club announcements" on public.club_announcements;
create policy "Anyone reads public club announcements" on public.club_announcements for select
  using (visibility = 'public' and deleted_at is null);
revoke all on public.club_announcements from anon, authenticated;
grant select (id, club_id, title, content, is_important, published_at, visibility, deleted_at) on public.club_announcements to anon, authenticated;

create table if not exists public.announcement_read_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  club_id text not null references public.clubs(id) on delete cascade,
  last_read_at timestamptz not null,
  last_read_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, club_id)
);
alter table public.announcement_read_states enable row level security;
revoke all on public.announcement_read_states from anon, authenticated;

-- Revocable per-club feed topic (rotated with the club's channel topics).
create table if not exists public.club_feed_topics (
  club_id text primary key references public.clubs(id) on delete cascade,
  topic_key text not null default replace(gen_random_uuid()::text, '-', '')
);
alter table public.club_feed_topics enable row level security;
revoke all on public.club_feed_topics from anon, authenticated;
insert into public.club_feed_topics (club_id) select id from public.clubs on conflict do nothing;

create or replace function public.feed_topic(p_club_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_key text;
begin
  insert into public.club_feed_topics (club_id) values (p_club_id) on conflict do nothing;
  select topic_key into v_key from public.club_feed_topics where club_id = p_club_id;
  return 'ann:' || p_club_id || ':' || v_key;
end;
$$;

create or replace function public.rotate_club_topics(p_club_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record; v_old text;
begin
  for r in select id from public.community_channels where club_id = p_club_id loop
    perform public.rotate_channel_topic(r.id, p_reason);
  end loop;
  v_old := public.feed_topic(p_club_id);
  update public.club_feed_topics set topic_key = replace(gen_random_uuid()::text, '-', '') where club_id = p_club_id;
  perform public.emit_realtime(v_old, 'rekey', jsonb_build_object('club_id', p_club_id, 'reason', p_reason));
end;
$$;

create or replace function public.can_read_club_feed(p_club_id text, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.club_community_role(p_club_id, coalesce(p_user, auth.uid())) is not null;
$$;

create or replace function public.realtime_can_receive(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_parts text[];
  v_id uuid;
begin
  if v_uid is null or p_topic is null then return false; end if;
  v_parts := string_to_array(p_topic, ':');
  if v_parts[1] = 'u' and array_length(v_parts, 1) = 2 then
    return v_parts[2] = v_uid::text;
  end if;
  if array_length(v_parts, 1) <> 3 then return false; end if;
  if v_parts[1] = 'ann' then
    return exists (select 1 from public.club_feed_topics f where f.club_id = v_parts[2] and f.topic_key = v_parts[3])
       and public.can_read_club_feed(v_parts[2], v_uid);
  end if;
  if v_parts[2] !~ '^[0-9a-f-]{36}$' then return false; end if;
  v_id := v_parts[2]::uuid;
  if v_parts[1] = 'ch' then
    return exists (select 1 from public.community_channels c where c.id = v_id and c.topic_key = v_parts[3])
       and public.can_read_channel(v_id, v_uid);
  elsif v_parts[1] = 'dm' then
    return exists (select 1 from public.direct_conversations d where d.id = v_id and d.topic_key = v_parts[3])
       and public.can_read_conversation(v_id, v_uid);
  end if;
  return false;
end;
$$;

create or replace function public.get_announcement_topic(p_club_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_read_club_feed(p_club_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return public.feed_topic(p_club_id);
end;
$$;

create or replace function public.announcement_view(p_row public.club_announcements)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p_row.id, 'club_id', p_row.club_id, 'title', p_row.title, 'content', p_row.content,
    'is_important', p_row.is_important, 'visibility', p_row.visibility, 'published_at', p_row.published_at,
    'author', case when p_row.author_id is null then null else public.public_profile_json(p_row.author_id) end);
$$;

create or replace function public.can_publish_announcement(p_club_id text, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_platform_permission('review_applications', coalesce(p_user, auth.uid()))
      or public.is_club_reviewer(p_club_id)
      or coalesce(public.club_community_role(p_club_id, coalesce(p_user, auth.uid())) in ('owner', 'moderator', 'staff'), false);
$$;

drop function if exists public.publish_club_announcement(text, text, text, boolean);
create or replace function public.publish_club_announcement(
  p_club_id text, p_title text, p_content text, p_is_important boolean default false,
  p_visibility text default 'members', p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.club_announcements;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if not public.can_publish_announcement(p_club_id) then
    raise exception 'You are not allowed to publish announcements for this club.' using errcode = '42501';
  end if;
  if p_visibility not in ('members', 'public') then raise exception 'Unknown visibility.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 140 or char_length(btrim(coalesce(p_content, ''))) not between 3 and 2000 then
    raise exception 'Title (3–140) and content (3–2000 characters) are required.' using errcode = '22023';
  end if;
  -- Retry of the same publication returns the stored row (no second fan-out).
  if p_client_request_id is not null then
    select * into v_row from public.club_announcements where author_id = v_uid and client_request_id = p_client_request_id;
    if found then return public.announcement_view(v_row) || jsonb_build_object('replayed', true); end if;
  end if;
  perform public.enforce_rate_limit('club_announcement');
  insert into public.club_announcements (club_id, title, content, is_important, visibility, author_id, client_request_id)
  values (p_club_id, btrim(p_title), btrim(p_content), coalesce(p_is_important, false), p_visibility, v_uid, p_client_request_id)
  on conflict (author_id, client_request_id) where client_request_id is not null do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.club_announcements where author_id = v_uid and client_request_id = p_client_request_id;
    return public.announcement_view(v_row) || jsonb_build_object('replayed', true);
  end if;
  if p_visibility = 'public' then
    -- Only explicitly public announcements reach the public catalog.
    update public.clubs
       set announcements = jsonb_build_array(jsonb_build_object(
             'id', v_row.id, 'date', to_char(v_row.published_at at time zone 'UTC', 'FMDD Mon YYYY'),
             'title', v_row.title, 'content', v_row.content, 'isImportant', v_row.is_important)) || coalesce(announcements, '[]'::jsonb),
           updated_at = now()
     where id = p_club_id;
  end if;
  insert into public.membership_audit_log (actor_id, action, club_id, details)
  values (v_uid, 'publish_announcement', p_club_id, jsonb_build_object('announcement_id', v_row.id, 'visibility', p_visibility));
  -- One small, content-free invalidation to members currently viewing this
  -- club's feed; they fetch through the authorised RPC.
  perform public.emit_realtime(public.feed_topic(p_club_id), 'feed_changed',
    jsonb_build_object('club_id', p_club_id, 'announcement_id', v_row.id, 'published_at', v_row.published_at));
  return public.announcement_view(v_row) || jsonb_build_object('replayed', false);
end;
$$;

create or replace function public.delete_club_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.club_announcements;
begin
  select * into v_row from public.club_announcements where id = p_id and deleted_at is null for update;
  if not found then raise exception 'Announcement not found.' using errcode = 'P0002'; end if;
  if not (v_row.author_id = auth.uid() or public.can_publish_announcement(v_row.club_id)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.club_announcements set deleted_at = now() where id = p_id;
  update public.clubs set announcements = coalesce((select jsonb_agg(a) from jsonb_array_elements(announcements) a where a ->> 'id' <> p_id::text), '[]'::jsonb)
   where id = v_row.club_id;
  insert into public.membership_audit_log (actor_id, action, club_id, details)
  values (auth.uid(), 'delete_announcement', v_row.club_id, jsonb_build_object('announcement_id', p_id));
  perform public.emit_realtime(public.feed_topic(v_row.club_id), 'feed_changed', jsonb_build_object('club_id', v_row.club_id));
end;
$$;

-- Bounded, cursor-paginated (published_at desc, id desc — unique tie-breaker).
create or replace function public.list_club_announcements(p_club_id text, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_rows jsonb;
  v_count integer;
  v_state public.announcement_read_states;
begin
  if not public.can_read_club_feed(p_club_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(public.announcement_view(a) order by a.published_at desc, a.id desc), '[]'::jsonb), count(*)
    into v_rows, v_count
    from (select * from public.club_announcements a
           where a.club_id = p_club_id and a.deleted_at is null
             and (p_before_at is null or (a.published_at, a.id) < (p_before_at, p_before_id))
           order by a.published_at desc, a.id desc
           limit v_limit + 1) a;
  select * into v_state from public.announcement_read_states where user_id = auth.uid() and club_id = p_club_id;
  return jsonb_build_object(
    'items', case when v_count > v_limit then (select jsonb_agg(e) from (select e from jsonb_array_elements(v_rows) with ordinality t(e, i) where i <= v_limit) s) else v_rows end,
    'has_more', v_count > v_limit,
    'last_read_at', v_state.last_read_at, 'last_read_id', v_state.last_read_id,
    'can_publish', public.can_publish_announcement(p_club_id));
end;
$$;

-- One row per user per club; monotonic.
create or replace function public.mark_announcements_read(p_club_id text, p_upto_at timestamptz, p_upto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_read_club_feed(p_club_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.club_announcements where id = p_upto_id and club_id = p_club_id and published_at = p_upto_at) then
    raise exception 'Announcement not found.' using errcode = 'P0002';
  end if;
  perform public.enforce_rate_limit('mark_read');
  insert into public.announcement_read_states as r (user_id, club_id, last_read_at, last_read_id)
  values (auth.uid(), p_club_id, p_upto_at, p_upto_id)
  on conflict (user_id, club_id) do update set last_read_at = excluded.last_read_at, last_read_id = excluded.last_read_id, updated_at = now()
    where (excluded.last_read_at, excluded.last_read_id) > (r.last_read_at, r.last_read_id);
  return (select to_jsonb(s) - 'user_id' from public.announcement_read_states s where s.user_id = auth.uid() and s.club_id = p_club_id);
end;
$$;

-- Badges in ONE call: chat unread summary + announcement unread per club.
create or replace function public.get_badges()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.get_unread_summary() || jsonb_build_object('announcements', coalesce((
    select jsonb_agg(jsonb_build_object('club_id', m.club_id, 'unread', (
      select count(*) from (select 1 from public.club_announcements a
                              left join public.announcement_read_states r on r.user_id = auth.uid() and r.club_id = a.club_id
                             where a.club_id = m.club_id and a.deleted_at is null
                               and (r.last_read_at is null or (a.published_at, a.id) > (r.last_read_at, r.last_read_id))
                             limit 99) x)))
      from public.club_memberships m
     where m.student_id = auth.uid() and m.status = 'Active' and public.can_read_club_feed(m.club_id)), '[]'::jsonb));
end;
$$;

-- The feed replaces the #announcements chat channel (kept, archived, readable by managers).
update public.community_channels set archived_at = now() where slug = 'announcements' and archived_at is null;

-- ----------------------------------------------------------------------------
-- 3. Realtime traffic controls
-- ----------------------------------------------------------------------------
-- Typing indicators in shared channels fan out to every viewer; keep them for
-- direct messages (2 recipients) and off in channels unless enabled here.
insert into public.platform_settings (key, value, note) values
  ('community_features', '{"channel_typing": false}'::jsonb, 'channel_typing=true re-enables typing indicators in club channels (costs one Realtime message per viewer per signal).')
on conflict (key) do nothing;

create or replace function public.signal_typing(p_channel_id uuid default null, p_conversation_id uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_denial text;
begin
  if num_nonnulls(p_channel_id, p_conversation_id) <> 1 then return false; end if;
  if p_channel_id is not null and not coalesce((select (value ->> 'channel_typing')::boolean from public.platform_settings where key = 'community_features'), false) then
    return false;
  end if;
  v_denial := case when p_channel_id is not null then public.can_post_channel(p_channel_id, v_uid)
                   else public.can_post_conversation(p_conversation_id, v_uid) end;
  if v_denial is not null then return false; end if;
  if not public.try_rate_limit('typing') then return false; end if;
  perform public.emit_realtime(
    case when p_channel_id is not null then public.channel_topic(p_channel_id) else public.conversation_topic(p_conversation_id) end,
    'typing', jsonb_build_object('user_id', v_uid, 'expires_in_ms', 6000));
  return true;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Grants
-- ----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.submit_club_application(jsonb)', 'public.withdraw_club_application(text)', 'public.leave_club(text)',
    'public.get_my_club_places()', 'public.get_announcement_topic(text)',
    'public.publish_club_announcement(text, text, text, boolean, text, uuid)', 'public.delete_club_announcement(uuid)',
    'public.list_club_announcements(text, timestamptz, uuid, integer)', 'public.mark_announcements_read(text, timestamptz, uuid)',
    'public.get_badges()', 'public.signal_typing(uuid, uuid)', 'public.realtime_can_receive(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.club_place_limit()', 'public.club_places_used(uuid, text)', 'public.assert_club_place_available(uuid, text)',
    'public.feed_topic(text)', 'public.can_read_club_feed(text, uuid)', 'public.announcement_view(public.club_announcements)',
    'public.can_publish_announcement(text, uuid)', 'public.rotate_club_topics(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function public.audit_club_places() from public, anon, authenticated';
  execute 'grant execute on function public.audit_club_places() to service_role';
end $$;
