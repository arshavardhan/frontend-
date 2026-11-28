-- Rollback for migration 202611280011 (club places + announcement feed).
-- Run inside a transaction AFTER redeploying the previous frontend build.
-- Keeps all data: announcements, read states and audit rows stay in place
-- (tables are left, unused). Members-only announcements STAY hidden from the
-- public (the visibility policy is kept) — rolling back must not leak them.
-- WARNING: the restored pre-0011 publish function copies EVERY new announcement
-- into the public club catalog. Do not publish members-only content while rolled back.
begin;

-- 1. Club place limit
drop trigger if exists club_applications_place_guard on public.club_applications;
drop trigger if exists club_memberships_place_guard on public.club_memberships;
drop function if exists public.submit_club_application(jsonb);
alter function public.submit_club_application_insert(jsonb) rename to submit_club_application;
revoke execute on function public.submit_club_application(jsonb) from public, anon;
grant execute on function public.submit_club_application(jsonb) to authenticated;
drop function if exists public.withdraw_club_application(text);
drop function if exists public.leave_club(text);
drop function if exists public.get_my_club_places();

-- 2. Announcement feed RPCs (tables kept)
drop function if exists public.get_badges();
drop function if exists public.list_club_announcements(text, timestamptz, uuid, integer);
drop function if exists public.mark_announcements_read(text, timestamptz, uuid);
drop function if exists public.delete_club_announcement(uuid);
drop function if exists public.get_announcement_topic(text);
drop function if exists public.publish_club_announcement(text, text, text, boolean, text, uuid);
create or replace function public.publish_club_announcement(p_club_id text, p_title text, p_content text, p_is_important boolean default false)
returns public.club_announcements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.club_announcements;
begin
  if not (public.has_platform_permission('review_applications') or public.is_club_reviewer(p_club_id)) then
    raise exception 'You are not allowed to publish announcements for this club.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 140 or char_length(btrim(coalesce(p_content, ''))) not between 3 and 2000 then
    raise exception 'Title (3–140) and content (3–2000 characters) are required.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('club_announcement');
  insert into public.club_announcements (club_id, title, content, is_important)
  values (p_club_id, btrim(p_title), btrim(p_content), coalesce(p_is_important, false))
  returning * into v_row;
  -- Keep the denormalised list on clubs (read by the public catalog) in sync.
  update public.clubs
     set announcements = jsonb_build_array(jsonb_build_object(
           'id', v_row.id, 'date', to_char(v_row.published_at at time zone 'UTC', 'FMDD Mon YYYY'),
           'title', v_row.title, 'content', v_row.content, 'isImportant', v_row.is_important)) || coalesce(announcements, '[]'::jsonb),
         updated_at = now()
   where id = p_club_id;
  insert into public.membership_audit_log (actor_id, action, club_id, details)
  values (auth.uid(), 'publish_announcement', p_club_id, jsonb_build_object('announcement_id', v_row.id));
  return v_row;
end;
$$;
revoke execute on function public.publish_club_announcement(text, text, text, boolean) from public, anon;
grant execute on function public.publish_club_announcement(text, text, text, boolean) to authenticated;
update public.community_channels set archived_at = null where slug = 'announcements';

-- 3. Realtime authorisation and topic rotation as before 0011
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
  if array_length(v_parts, 1) <> 3 or v_parts[2] !~ '^[0-9a-f-]{36}$' then return false; end if;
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
revoke execute on function public.realtime_can_receive(text) from public, anon;
grant execute on function public.realtime_can_receive(text) to authenticated;
create or replace function public.rotate_club_topics(p_club_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  for r in select id from public.community_channels where club_id = p_club_id loop
    perform public.rotate_channel_topic(r.id, p_reason);
  end loop;
end;
$$;
revoke execute on function public.rotate_club_topics(text, text) from public, anon, authenticated;

-- 4. Typing as before 0011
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
revoke execute on function public.signal_typing(uuid, uuid) from public, anon;
grant execute on function public.signal_typing(uuid, uuid) to authenticated;

-- Remove the migration record if you use the Supabase migration history:
-- delete from supabase_migrations.schema_migrations where version = '202611280011';
commit;
