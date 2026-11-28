-- ============================================================================
-- Migration 202611280005: channel management, roles, moderation, reports
--
-- Role ranks: member(1) < moderator(2) < owner(3) < staff(4, platform).
-- An actor may only act on members of strictly lower rank and may never change
-- their own role, which prevents role escalation through the API.
-- ============================================================================

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('channel_manage', 30, 60),
  ('moderation', 60, 60),
  ('report', 10, 3600)
on conflict (action) do nothing;

create or replace function public.community_role_rank(p_role text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_role when 'staff' then 4 when 'owner' then 3 when 'moderator' then 2 when 'member' then 1 else 0 end;
$$;

-- Raw membership role (ignores profile requirement) for targets.
create or replace function public.target_role(p_club_id text, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.has_platform_permission('moderate_community', p_user) then 'staff'
              else (select m.community_role from public.club_memberships m
                     where m.club_id = p_club_id and m.student_id = p_user and m.status = 'Active') end;
$$;
revoke execute on function public.target_role(text, uuid) from public, anon, authenticated;

create or replace function public.audit_moderation(
  p_action text, p_club_id text, p_channel_id uuid, p_target_user uuid, p_target_message uuid, p_reason text, p_metadata jsonb default '{}'
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.moderation_actions (actor_id, action, club_id, channel_id, target_user_id, target_message_id, reason, metadata)
  values (auth.uid(), p_action, p_club_id, p_channel_id, p_target_user, p_target_message, left(p_reason, 500), coalesce(p_metadata, '{}'));
$$;
revoke execute on function public.audit_moderation(text, text, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.can_manage_channels(p_club_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_platform_permission('manage_channels')
      or coalesce(public.club_community_role(p_club_id) = 'owner', false);
$$;
revoke execute on function public.can_manage_channels(text) from public, anon;
grant execute on function public.can_manage_channels(text) to authenticated;

-- ----------------------------------------------------------------------------
-- Channel management
-- ----------------------------------------------------------------------------
create or replace function public.create_channel(
  p_club_id text, p_slug text, p_name text, p_kind text default 'text', p_is_private boolean default false, p_topic text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ch public.community_channels;
begin
  if not public.can_manage_channels(p_club_id) then perform public.raise_denial('forbidden'); end if;
  perform public.enforce_rate_limit('channel_manage');
  insert into public.community_channels (club_id, slug, name, kind, is_private, topic, position, created_by)
  values (p_club_id, lower(btrim(p_slug)), btrim(p_name), coalesce(p_kind, 'text'), coalesce(p_is_private, false),
          nullif(btrim(coalesce(p_topic, '')), ''),
          coalesce((select max(position) + 1 from public.community_channels where club_id = p_club_id), 0), auth.uid())
  returning * into v_ch;
  perform public.audit_moderation('create_channel', p_club_id, v_ch.id, null, null, null,
    jsonb_build_object('slug', v_ch.slug, 'kind', v_ch.kind, 'is_private', v_ch.is_private));
  return to_jsonb(v_ch) - 'topic_key';
exception when unique_violation then
  raise exception 'A channel with that slug already exists in this club.' using errcode = '23505';
end;
$$;
revoke execute on function public.create_channel(text, text, text, text, boolean, text) from public, anon;
grant execute on function public.create_channel(text, text, text, text, boolean, text) to authenticated;

create or replace function public.update_channel(
  p_channel_id uuid, p_name text default null, p_topic text default null, p_position integer default null,
  p_archived boolean default null, p_is_private boolean default null, p_kind text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ch public.community_channels;
begin
  select * into v_ch from public.community_channels where id = p_channel_id for update;
  if not found or not public.can_manage_channels(v_ch.club_id) then perform public.raise_denial('forbidden'); end if;
  perform public.enforce_rate_limit('channel_manage');
  update public.community_channels set
    name = coalesce(nullif(btrim(p_name), ''), name),
    topic = case when p_topic is null then topic else nullif(btrim(p_topic), '') end,
    position = coalesce(p_position, position),
    archived_at = case when p_archived is null then archived_at when p_archived then coalesce(archived_at, now()) else null end,
    is_private = coalesce(p_is_private, is_private),
    kind = coalesce(p_kind, kind),
    updated_at = now()
  where id = p_channel_id
  returning * into v_ch;
  perform public.audit_moderation('update_channel', v_ch.club_id, v_ch.id, null, null, null,
    jsonb_build_object('name', p_name, 'position', p_position, 'archived', p_archived, 'is_private', p_is_private, 'kind', p_kind));
  return to_jsonb(v_ch) - 'topic_key';
end;
$$;
revoke execute on function public.update_channel(uuid, text, text, integer, boolean, boolean, text) from public, anon;
grant execute on function public.update_channel(uuid, text, text, integer, boolean, boolean, text) to authenticated;

create or replace function public.set_private_channel_member(p_channel_id uuid, p_user_id uuid, p_member boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ch public.community_channels;
begin
  select * into v_ch from public.community_channels where id = p_channel_id;
  if not found or not v_ch.is_private then
    raise exception 'Not a private channel.' using errcode = '22023';
  end if;
  if not public.is_club_moderator(v_ch.club_id) then perform public.raise_denial('forbidden'); end if;
  perform public.enforce_rate_limit('channel_manage');
  if p_member then
    if public.target_role(v_ch.club_id, p_user_id) is null then
      raise exception 'User is not an active member of this club.' using errcode = '22023';
    end if;
    insert into public.channel_members (channel_id, user_id, added_by) values (p_channel_id, p_user_id, auth.uid())
    on conflict do nothing;
  else
    -- Deleting the row fires channel_members_removed -> topic rotation.
    delete from public.channel_members where channel_id = p_channel_id and user_id = p_user_id;
  end if;
  perform public.audit_moderation(case when p_member then 'add_channel_member' else 'remove_channel_member' end,
    v_ch.club_id, p_channel_id, p_user_id, null, null);
end;
$$;
revoke execute on function public.set_private_channel_member(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_private_channel_member(uuid, uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Roles
-- ----------------------------------------------------------------------------
create or replace function public.set_member_role(p_club_id text, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text := public.club_community_role(p_club_id, v_actor);
  v_target_role text;
begin
  if p_role not in ('owner', 'moderator', 'member') then
    raise exception 'Unknown role.' using errcode = '22023';
  end if;
  if p_user_id = v_actor then
    raise exception 'You cannot change your own role.' using errcode = '42501';
  end if;
  select community_role into v_target_role from public.club_memberships
   where club_id = p_club_id and student_id = p_user_id and status = 'Active' for update;
  if v_target_role is null then
    raise exception 'User is not an active member of this club.' using errcode = '22023';
  end if;
  -- Staff with manage_club_roles may assign any role; owners may only toggle
  -- member <-> moderator; nobody else can change roles.
  if public.has_platform_permission('manage_club_roles', v_actor) then
    null;
  elsif v_actor_role = 'owner' and p_role in ('moderator', 'member') and v_target_role in ('moderator', 'member') then
    null;
  else
    perform public.raise_denial('forbidden');
  end if;
  perform public.enforce_rate_limit('moderation');
  update public.club_memberships set community_role = p_role
   where club_id = p_club_id and student_id = p_user_id;
  perform public.audit_moderation('set_role', p_club_id, null, p_user_id, null, null,
    jsonb_build_object('from', v_target_role, 'to', p_role));
end;
$$;
revoke execute on function public.set_member_role(text, uuid, text) from public, anon;
grant execute on function public.set_member_role(text, uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Sanctions
-- ----------------------------------------------------------------------------
create or replace function public.assert_can_sanction(p_club_id text, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.club_community_role(p_club_id);
  v_target_role text := public.target_role(p_club_id, p_user_id);
begin
  if p_user_id = auth.uid() then
    raise exception 'You cannot sanction yourself.' using errcode = '42501';
  end if;
  if v_actor_role is null or v_actor_role not in ('moderator', 'owner', 'staff') then
    perform public.raise_denial('forbidden');
  end if;
  if public.community_role_rank(coalesce(v_target_role, 'member')) >= public.community_role_rank(v_actor_role) then
    raise exception 'You can only moderate members below your role.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.assert_can_sanction(text, uuid) from public, anon, authenticated;

create or replace function public.timeout_member(p_club_id text, p_user_id uuid, p_minutes integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.member_sanctions;
begin
  perform public.assert_can_sanction(p_club_id, p_user_id);
  if p_minutes is null or p_minutes < 1 or p_minutes > 10080 then
    raise exception 'Timeouts last between 1 minute and 7 days.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('moderation');
  insert into public.member_sanctions (club_id, user_id, kind, reason, created_by, expires_at)
  values (p_club_id, p_user_id, 'timeout', btrim(p_reason), auth.uid(), now() + make_interval(mins => p_minutes))
  returning * into v_row;
  perform public.audit_moderation('timeout', p_club_id, null, p_user_id, null, p_reason, jsonb_build_object('minutes', p_minutes));
  perform public.emit_realtime('u:' || p_user_id::text, 'sanction', jsonb_build_object('club_id', p_club_id, 'kind', 'timeout', 'expires_at', v_row.expires_at));
  return to_jsonb(v_row);
end;
$$;
revoke execute on function public.timeout_member(text, uuid, integer, text) from public, anon;
grant execute on function public.timeout_member(text, uuid, integer, text) to authenticated;

create or replace function public.ban_member(p_club_id text, p_user_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.member_sanctions;
begin
  perform public.assert_can_sanction(p_club_id, p_user_id);
  perform public.enforce_rate_limit('moderation');
  -- Inserting fires member_sanctions_created -> rotates every club topic.
  insert into public.member_sanctions (club_id, user_id, kind, reason, created_by)
  values (p_club_id, p_user_id, 'ban', btrim(p_reason), auth.uid())
  returning * into v_row;
  delete from public.channel_presence cp using public.community_channels ch
   where cp.channel_id = ch.id and ch.club_id = p_club_id and cp.user_id = p_user_id;
  perform public.audit_moderation('ban', p_club_id, null, p_user_id, null, p_reason);
  return to_jsonb(v_row);
end;
$$;
revoke execute on function public.ban_member(text, uuid, text) from public, anon;
grant execute on function public.ban_member(text, uuid, text) to authenticated;

create or replace function public.revoke_sanction(p_sanction_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.member_sanctions;
begin
  select * into v_row from public.member_sanctions where id = p_sanction_id for update;
  if not found or not public.is_club_moderator(v_row.club_id) then perform public.raise_denial('forbidden'); end if;
  if v_row.kind = 'ban' and public.club_community_role(v_row.club_id) not in ('owner', 'staff') then
    raise exception 'Only club owners or staff can lift bans.' using errcode = '42501';
  end if;
  perform public.enforce_rate_limit('moderation');
  update public.member_sanctions set revoked_at = now(), revoked_by = auth.uid() where id = p_sanction_id and revoked_at is null;
  perform public.audit_moderation('revoke_' || v_row.kind, v_row.club_id, null, v_row.user_id, null, p_reason);
end;
$$;
revoke execute on function public.revoke_sanction(uuid, text) from public, anon;
grant execute on function public.revoke_sanction(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Reports and moderation queue
-- ----------------------------------------------------------------------------
create or replace function public.report_message(p_message_id uuid, p_category text, p_details text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_club text;
  v_id uuid;
begin
  select * into v_msg from public.messages where id = p_message_id;
  if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if v_msg.author_id = v_uid then
    raise exception 'You cannot report your own message.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('report');
  if v_msg.channel_id is not null then
    select club_id into v_club from public.community_channels where id = v_msg.channel_id;
  end if;
  insert into public.message_reports (reporter_id, message_id, reported_user_id, club_id, conversation_id, category, details, message_snapshot)
  values (v_uid, v_msg.id, v_msg.author_id, v_club, v_msg.conversation_id, p_category,
          nullif(left(btrim(coalesce(p_details, '')), 1000), ''), nullif(v_msg.content, ''))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'You already reported this message.' using errcode = '23505';
end;
$$;
revoke execute on function public.report_message(uuid, text, text) from public, anon;
grant execute on function public.report_message(uuid, text, text) to authenticated;

create or replace function public.report_user(p_user_id uuid, p_category text, p_details text default null, p_club_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if not public.is_community_eligible(v_uid) then perform public.raise_denial('forbidden'); end if;
  if p_user_id = v_uid then raise exception 'You cannot report yourself.' using errcode = '22023'; end if;
  if not exists (select 1 from public.community_profiles where user_id = p_user_id) then
    raise exception 'User not found.' using errcode = 'P0002';
  end if;
  if p_club_id is not null and public.club_community_role(p_club_id, v_uid) is null then
    perform public.raise_denial('forbidden');
  end if;
  perform public.enforce_rate_limit('report');
  insert into public.message_reports (reporter_id, reported_user_id, club_id, category, details)
  values (v_uid, p_user_id, p_club_id, p_category, nullif(left(btrim(coalesce(p_details, '')), 1000), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.report_user(uuid, text, text, text) from public, anon;
grant execute on function public.report_user(uuid, text, text, text) to authenticated;

-- Queue for one club (club moderators) or for platform scope (club null; DM and
-- user reports) which only platform moderators see.
create or replace function public.list_reports(p_club_id text default null, p_status text default 'open', p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_club_id is null then
    if not public.has_platform_permission('moderate_community') then perform public.raise_denial('forbidden'); end if;
  elsif not public.is_club_moderator(p_club_id) then
    perform public.raise_denial('forbidden');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'category', r.category, 'details', r.details, 'status', r.status, 'created_at', r.created_at,
      'club_id', r.club_id, 'message_id', r.message_id, 'message_snapshot', r.message_snapshot,
      'reporter', public.public_profile_json(r.reporter_id),
      'reported_user', case when r.reported_user_id is null then null else public.public_profile_json(r.reported_user_id) end,
      'resolution_note', r.resolution_note, 'handled_at', r.handled_at
    ) order by r.created_at desc)
    from (select * from public.message_reports r
           where r.club_id is not distinct from p_club_id and (p_status is null or r.status = p_status)
           order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100)) r
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_reports(text, text, integer) from public, anon;
grant execute on function public.list_reports(text, text, integer) to authenticated;

create or replace function public.resolve_report(p_report_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.message_reports;
begin
  select * into v_r from public.message_reports where id = p_report_id for update;
  if not found then perform public.raise_denial('forbidden'); end if;
  if v_r.club_id is null then
    if not public.has_platform_permission('moderate_community') then perform public.raise_denial('forbidden'); end if;
  elsif not public.is_club_moderator(v_r.club_id) then
    perform public.raise_denial('forbidden');
  end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('moderation');
  update public.message_reports set status = p_status, handled_by = auth.uid(), handled_at = now(),
         resolution_note = nullif(left(btrim(coalesce(p_note, '')), 1000), '')
   where id = p_report_id;
  perform public.audit_moderation('report_' || p_status, v_r.club_id, null, v_r.reported_user_id, v_r.message_id, p_note,
    jsonb_build_object('report_id', p_report_id));
end;
$$;
revoke execute on function public.resolve_report(uuid, text, text) from public, anon;
grant execute on function public.resolve_report(uuid, text, text) to authenticated;

create or replace function public.list_club_moderation(p_club_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_club_moderator(p_club_id) then perform public.raise_denial('forbidden'); end if;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(public.public_profile_json(m.student_id) || jsonb_build_object('role', m.community_role) order by p.username)
      from public.club_memberships m join public.community_profiles p on p.user_id = m.student_id
      where m.club_id = p_club_id and m.status = 'Active'), '[]'::jsonb),
    'sanctions', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'reason', s.reason, 'created_at', s.created_at,
                                          'expires_at', s.expires_at, 'user', public.public_profile_json(s.user_id),
                                          'created_by', public.public_profile_json(s.created_by)) order by s.created_at desc)
      from public.member_sanctions s
      where s.club_id = p_club_id and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())), '[]'::jsonb),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'reason', a.reason, 'created_at', a.created_at,
                                          'actor', public.public_profile_json(a.actor_id),
                                          'target', case when a.target_user_id is null then null else public.public_profile_json(a.target_user_id) end,
                                          'metadata', a.metadata) order by a.created_at desc)
      from (select * from public.moderation_actions where club_id = p_club_id order by created_at desc limit 100) a), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.list_club_moderation(text) from public, anon;
grant execute on function public.list_club_moderation(text) to authenticated;
