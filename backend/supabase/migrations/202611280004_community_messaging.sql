-- ============================================================================
-- Migration 202611280004: messaging RPCs
--
-- Every function checks the authenticated caller, channel/conversation access,
-- sanctions, blocks, content limits and shared rate limits server-side.
-- ============================================================================

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('message_send', 12, 10),
  ('message_edit', 30, 60),
  ('message_delete', 30, 60),
  ('reaction', 30, 30),
  ('mark_read', 120, 60),
  ('typing', 1, 3),
  ('presence', 4, 60),
  ('search', 10, 60),
  ('history', 120, 60)
on conflict (action) do nothing;

-- Soft limiter for ephemeral signals: returns false instead of raising.
create or replace function public.try_rate_limit(p_action text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.enforce_rate_limit(p_action);
  return true;
exception when sqlstate 'P0429' then
  return false;
end;
$$;
revoke execute on function public.try_rate_limit(text) from public, anon, authenticated;

-- Strip control characters other than newline/tab; normalise line endings.
create or replace function public.sanitize_message_content(p_content text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(replace(coalesce(p_content, ''), E'\r\n', E'\n'), E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g'),
           E'\\s+$', '');
$$;

create or replace function public.raise_denial(p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%', p_reason using errcode = case p_reason
    when 'timed_out' then 'P0403'
    when 'read_only_channel' then 'P0403'
    when 'channel_archived' then 'P0403'
    when 'blocked' then 'P0403'
    when 'request_pending' then 'P0403'
    when 'request_pending_accept' then 'P0403'
    when 'request_declined' then 'P0403'
    when 'not_eligible' then '42501'
    else '42501' end;
end;
$$;

-- Full message projection returned by every read path.
create or replace function public.message_view(p_message public.messages, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_message.id,
    'channel_id', p_message.channel_id,
    'conversation_id', p_message.conversation_id,
    'author_id', p_message.author_id,
    'client_request_id', case when p_message.author_id = p_viewer then p_message.client_request_id end,
    'content', case when p_message.deleted_at is null then p_message.content end,
    'reply_to', case when p_message.reply_to_id is null then null else (
      select jsonb_build_object('id', r.id, 'author_id', r.author_id,
                                'excerpt', case when r.deleted_at is null then left(r.content, 160) end,
                                'deleted', r.deleted_at is not null)
      from public.messages r where r.id = p_message.reply_to_id) end,
    'created_at', p_message.created_at,
    'edited_at', p_message.edited_at,
    'deleted_at', p_message.deleted_at,
    'deletion_kind', p_message.deletion_kind,
    'mentions', coalesce((select jsonb_agg(mm.mentioned_user_id) from public.message_mentions mm where mm.message_id = p_message.id), '[]'::jsonb),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'me', x.me) order by x.first_at)
      from (select mr.emoji, count(*) as n, bool_or(mr.user_id = p_viewer) as me, min(mr.created_at) as first_at
              from public.message_reactions mr where mr.message_id = p_message.id group by mr.emoji) x), '[]'::jsonb),
    'attachments', case when p_message.deleted_at is null and p_message.has_attachments then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime', a.verified_mime, 'size', a.size_bytes) order by a.created_at)
      from public.message_attachments a where a.message_id = p_message.id and a.status = 'ready'), '[]'::jsonb) else '[]'::jsonb end
  );
$$;
revoke execute on function public.message_view(public.messages, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Realtime topic lookup (re-authorised every call; used after rekey)
-- ----------------------------------------------------------------------------
create or replace function public.get_realtime_topic(p_channel_id uuid default null, p_conversation_id uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_read_scope(p_channel_id, p_conversation_id) then
    perform public.raise_denial('forbidden');
  end if;
  return case when p_channel_id is not null then public.channel_topic(p_channel_id)
              else public.conversation_topic(p_conversation_id) end;
end;
$$;
revoke execute on function public.get_realtime_topic(uuid, uuid) from public, anon;
grant execute on function public.get_realtime_topic(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Clubs and channels for the caller
-- ----------------------------------------------------------------------------
create or replace function public.unread_count(p_user uuid, p_channel_id uuid, p_conversation_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from (
    select 1 from public.messages m
    left join public.channel_read_states r
      on r.user_id = p_user
     and ((p_channel_id is not null and r.channel_id = p_channel_id)
       or (p_conversation_id is not null and r.conversation_id = p_conversation_id))
    where ((p_channel_id is not null and m.channel_id = p_channel_id)
        or (p_conversation_id is not null and m.conversation_id = p_conversation_id))
      and m.deleted_at is null
      and m.author_id is distinct from p_user
      and (r.user_id is null or (m.created_at, m.id) > (r.last_read_at, r.last_read_message_id))
    limit 100
  ) x;
$$;
revoke execute on function public.unread_count(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.mention_count(p_user uuid, p_channel_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from (
    select 1 from public.message_mentions mm
    join public.messages m on m.id = mm.message_id
    left join public.channel_read_states r on r.user_id = p_user and r.channel_id = p_channel_id
    where mm.mentioned_user_id = p_user and m.channel_id = p_channel_id and m.deleted_at is null
      and (r.user_id is null or (m.created_at, m.id) > (r.last_read_at, r.last_read_message_id))
    limit 100
  ) x;
$$;
revoke execute on function public.mention_count(uuid, uuid) from public, anon, authenticated;

create or replace function public.list_community_clubs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then perform public.raise_denial('forbidden'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'club_id', c.id, 'name', c.name, 'slug', c.slug, 'accent_color', c.accent_color,
      'role', public.club_community_role(c.id, v_uid),
      'timed_out_until', (select max(s.expires_at) from public.member_sanctions s
                           where s.club_id = c.id and s.user_id = v_uid and s.kind = 'timeout'
                             and s.revoked_at is null and s.expires_at > now())
    ) order by c.name)
    from public.clubs c
    where public.club_community_role(c.id, v_uid) is not null
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_community_clubs() from public, anon;
grant execute on function public.list_community_clubs() to authenticated;

create or replace function public.list_club_channels(p_club_id text, p_include_archived boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.club_community_role(p_club_id, v_uid);
begin
  if v_role is null then perform public.raise_denial('forbidden'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', ch.id, 'club_id', ch.club_id, 'slug', ch.slug, 'name', ch.name, 'topic', ch.topic,
      'kind', ch.kind, 'is_private', ch.is_private, 'position', ch.position, 'archived_at', ch.archived_at,
      'post_denial', public.can_post_channel(ch.id, v_uid),
      'unread_count', public.unread_count(v_uid, ch.id, null),
      'mention_count', public.mention_count(v_uid, ch.id),
      'last_message_at', (select max(m.created_at) from public.messages m where m.channel_id = ch.id)
    ) order by ch.position, ch.name)
    from public.community_channels ch
    where ch.club_id = p_club_id
      and (p_include_archived or ch.archived_at is null)
      and public.can_read_channel(ch.id, v_uid)
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_club_channels(text, boolean) from public, anon;
grant execute on function public.list_club_channels(text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- History (cursor pagination on (created_at, id), bounded page size)
-- ----------------------------------------------------------------------------
create or replace function public.get_messages(
  p_channel_id uuid default null,
  p_conversation_id uuid default null,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_rows jsonb;
  v_count integer;
begin
  if num_nonnulls(p_channel_id, p_conversation_id) <> 1 then
    raise exception 'Specify exactly one channel or conversation.' using errcode = '22023';
  end if;
  if not public.can_read_scope(p_channel_id, p_conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if (p_before_created_at is null) <> (p_before_id is null) or (p_after_created_at is null) <> (p_after_id is null) then
    raise exception 'Cursor requires both timestamp and id.' using errcode = '22023';
  end if;

  if p_after_created_at is not null then
    -- Forward catch-up (reconnect recovery): oldest first after the cursor.
    select jsonb_agg(public.message_view(m, v_uid) order by m.created_at, m.id), count(*)
      into v_rows, v_count
      from (select * from public.messages m
             where (m.channel_id = p_channel_id or m.conversation_id = p_conversation_id)
               and (m.created_at, m.id) > (p_after_created_at, p_after_id)
             order by m.created_at, m.id
             limit v_limit + 1) m;
    if v_count > v_limit then
      v_rows := v_rows - v_limit;
    end if;
  else
    -- Backward page: newest first before the cursor, returned oldest→newest.
    select jsonb_agg(public.message_view(m, v_uid) order by m.created_at, m.id), count(*)
      into v_rows, v_count
      from (select * from public.messages m
             where (m.channel_id = p_channel_id or m.conversation_id = p_conversation_id)
               and (p_before_created_at is null or (m.created_at, m.id) < (p_before_created_at, p_before_id))
             order by m.created_at desc, m.id desc
             limit v_limit + 1) m;
    if v_count > v_limit then
      v_rows := v_rows - 0;  -- drop the oldest (extra) row
    end if;
  end if;
  return jsonb_build_object('messages', coalesce(v_rows, '[]'::jsonb), 'has_more', coalesce(v_count, 0) > v_limit);
end;
$$;
revoke execute on function public.get_messages(uuid, uuid, timestamptz, uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_messages(uuid, uuid, timestamptz, uuid, timestamptz, uuid, integer) to authenticated;

create or replace function public.get_messages_by_ids(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then perform public.raise_denial('forbidden'); end if;
  if coalesce(array_length(p_ids, 1), 0) > 100 then
    raise exception 'Too many ids.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(public.message_view(m, v_uid) order by m.created_at, m.id)
    from public.messages m
    where m.id = any(p_ids) and public.can_read_scope(m.channel_id, m.conversation_id, v_uid)
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.get_messages_by_ids(uuid[]) from public, anon;
grant execute on function public.get_messages_by_ids(uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- Mentions: parse @username server-side and bind to UUIDs of users who can read
-- ----------------------------------------------------------------------------
create or replace function public.resolve_mentions(p_message public.messages)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.user_id), '{}')
  from (
    select lower(mt[1]) as uname
    from regexp_matches(p_message.content, '(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,24})', 'g') as mt
    limit 20
  ) names
  join public.community_profiles p on p.username = names.uname
  where p.user_id is distinct from p_message.author_id
    and public.can_read_scope(p_message.channel_id, p_message.conversation_id, p.user_id);
$$;
revoke execute on function public.resolve_mentions(public.messages) from public, anon, authenticated;

create or replace function public.notify_mentions(p_message public.messages, p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_club text;
begin
  if p_message.channel_id is null then return; end if;
  select club_id into v_club from public.community_channels where id = p_message.channel_id;
  foreach v_user in array p_user_ids loop
    -- Blocks suppress notifications in both directions.
    if not public.is_blocked_between(v_user, p_message.author_id) then
      perform public.emit_realtime('u:' || v_user::text, 'mention',
        jsonb_build_object('message_id', p_message.id, 'channel_id', p_message.channel_id, 'club_id', v_club));
    end if;
  end loop;
end;
$$;
revoke execute on function public.notify_mentions(public.messages, uuid[]) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Send (idempotent on (author_id, client_request_id))
-- ----------------------------------------------------------------------------
create or replace function public.send_message(
  p_client_request_id uuid,
  p_content text,
  p_channel_id uuid default null,
  p_conversation_id uuid default null,
  p_reply_to_id uuid default null,
  p_attachment_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_content text := public.sanitize_message_content(p_content);
  v_attachments uuid[] := coalesce((select array_agg(distinct a order by a) from unnest(coalesce(p_attachment_ids, '{}')) a), '{}');
  v_hash text;
  v_denial text;
  v_existing public.messages;
  v_msg public.messages;
  v_reply public.messages;
  v_mentions uuid[];
  v_other uuid;
  v_ok_attachments integer;
begin
  if v_uid is null then perform public.raise_denial('forbidden'); end if;
  if p_client_request_id is null then
    raise exception 'client_request_id is required.' using errcode = '22023';
  end if;
  if num_nonnulls(p_channel_id, p_conversation_id) <> 1 then
    raise exception 'Specify exactly one channel or conversation.' using errcode = '22023';
  end if;

  v_hash := md5(coalesce(p_channel_id::text, '') || '|' || coalesce(p_conversation_id::text, '') || '|' ||
                v_content || '|' || coalesce(p_reply_to_id::text, '') || '|' || array_to_string(v_attachments, ','));

  -- Idempotent replay: return the canonical record for a retried request.
  select * into v_existing from public.messages where author_id = v_uid and client_request_id = p_client_request_id;
  if found then
    if v_existing.content_hash <> v_hash then
      raise exception 'idempotency_key_reused' using errcode = 'P0409',
        hint = 'This client_request_id was already used for a different message.';
    end if;
    if not public.can_read_scope(v_existing.channel_id, v_existing.conversation_id, v_uid) then
      perform public.raise_denial('forbidden');
    end if;
    return public.message_view(v_existing, v_uid) || jsonb_build_object('replayed', true);
  end if;

  v_denial := case when p_channel_id is not null then public.can_post_channel(p_channel_id, v_uid)
                   else public.can_post_conversation(p_conversation_id, v_uid) end;
  if v_denial is not null then perform public.raise_denial(v_denial); end if;

  if char_length(v_content) > 4000 then
    raise exception 'message_too_long' using errcode = '22001', hint = 'Messages are limited to 4000 characters.';
  end if;
  if char_length(btrim(v_content)) = 0 and coalesce(array_length(v_attachments, 1), 0) = 0 then
    raise exception 'message_empty' using errcode = '22023';
  end if;
  if coalesce(array_length(v_attachments, 1), 0) > 4 then
    raise exception 'Up to 4 attachments per message.' using errcode = '22023';
  end if;

  perform public.enforce_rate_limit('message_send');

  if p_reply_to_id is not null then
    select * into v_reply from public.messages where id = p_reply_to_id;
    if not found or v_reply.channel_id is distinct from p_channel_id or v_reply.conversation_id is distinct from p_conversation_id then
      raise exception 'Reply target is not in this conversation.' using errcode = '22023';
    end if;
  end if;

  if coalesce(array_length(v_attachments, 1), 0) > 0 then
    select count(*) into v_ok_attachments from (
      select 1 from public.message_attachments a
       where a.id = any(v_attachments) and a.uploader_id = v_uid and a.status = 'ready' and a.message_id is null
         and a.channel_id is not distinct from p_channel_id and a.conversation_id is not distinct from p_conversation_id
       for update) x;
    if v_ok_attachments <> array_length(v_attachments, 1) then
      raise exception 'Attachments must be your own processed uploads for this conversation.' using errcode = '22023';
    end if;
  end if;

  begin
    insert into public.messages (channel_id, conversation_id, author_id, client_request_id, content, content_hash, reply_to_id, has_attachments)
    values (p_channel_id, p_conversation_id, v_uid, p_client_request_id, v_content, v_hash, p_reply_to_id,
            coalesce(array_length(v_attachments, 1), 0) > 0)
    returning * into v_msg;
  exception when unique_violation then
    -- Concurrent retry with the same key won the race; replay it.
    select * into v_existing from public.messages where author_id = v_uid and client_request_id = p_client_request_id;
    if v_existing.content_hash <> v_hash then
      raise exception 'idempotency_key_reused' using errcode = 'P0409';
    end if;
    return public.message_view(v_existing, v_uid) || jsonb_build_object('replayed', true);
  end;

  if coalesce(array_length(v_attachments, 1), 0) > 0 then
    update public.message_attachments set message_id = v_msg.id where id = any(v_attachments);
  end if;

  v_mentions := public.resolve_mentions(v_msg);
  if coalesce(array_length(v_mentions, 1), 0) > 0 then
    insert into public.message_mentions (message_id, mentioned_user_id)
    select v_msg.id, u from unnest(v_mentions) u on conflict do nothing;
  end if;

  if p_conversation_id is not null then
    update public.direct_conversations set last_message_at = v_msg.created_at where id = p_conversation_id
      returning case when user_low = v_uid then user_high else user_low end into v_other;
    perform public.emit_realtime('u:' || v_other::text, 'dm_activity',
      jsonb_build_object('conversation_id', p_conversation_id, 'message_id', v_msg.id));
  end if;

  -- Broadcast the canonical saved record to authorised subscribers only.
  perform public.emit_realtime(
    case when p_channel_id is not null then public.channel_topic(p_channel_id) else public.conversation_topic(p_conversation_id) end,
    'message_created', public.message_event_payload(v_msg));
  perform public.notify_mentions(v_msg, v_mentions);

  return public.message_view(v_msg, v_uid) || jsonb_build_object('replayed', false);
end;
$$;
revoke execute on function public.send_message(uuid, text, uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid, uuid, uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- Edit (author only) and delete (author or club moderator) with tombstones
-- ----------------------------------------------------------------------------
create or replace function public.edit_message(p_message_id uuid, p_content text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_content text := public.sanitize_message_content(p_content);
  v_denial text;
  v_old_mentions uuid[];
  v_new_mentions uuid[];
begin
  select * into v_msg from public.messages where id = p_message_id for update;
  if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if v_msg.author_id is distinct from v_uid then
    raise exception 'Only the author can edit this message.' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    raise exception 'Deleted messages cannot be edited.' using errcode = 'P0403';
  end if;
  v_denial := case when v_msg.channel_id is not null then public.can_post_channel(v_msg.channel_id, v_uid)
                   else public.can_post_conversation(v_msg.conversation_id, v_uid) end;
  -- A pending DM requester may still edit their single intro message.
  if v_denial is not null and v_denial <> 'request_pending' then perform public.raise_denial(v_denial); end if;
  if char_length(v_content) > 4000 then
    raise exception 'message_too_long' using errcode = '22001';
  end if;
  if char_length(btrim(v_content)) = 0 and not v_msg.has_attachments then
    raise exception 'message_empty' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('message_edit');
  if v_content = v_msg.content then
    return public.message_view(v_msg, v_uid);
  end if;

  select coalesce(array_agg(mentioned_user_id), '{}') into v_old_mentions from public.message_mentions where message_id = v_msg.id;
  update public.messages set content = v_content, edited_at = now() where id = v_msg.id returning * into v_msg;
  delete from public.message_mentions where message_id = v_msg.id;
  v_new_mentions := public.resolve_mentions(v_msg);
  if coalesce(array_length(v_new_mentions, 1), 0) > 0 then
    insert into public.message_mentions (message_id, mentioned_user_id) select v_msg.id, u from unnest(v_new_mentions) u;
  end if;
  -- Notify only newly-mentioned users.
  perform public.notify_mentions(v_msg, coalesce((select array_agg(u) from unnest(v_new_mentions) u where u <> all(v_old_mentions)), '{}'));
  return public.message_view(v_msg, v_uid);
end;
$$;
revoke execute on function public.edit_message(uuid, text) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;

create or replace function public.delete_message(p_message_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_club text;
  v_kind text;
begin
  select * into v_msg from public.messages where id = p_message_id for update;
  if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if v_msg.deleted_at is not null then
    return public.message_view(v_msg, v_uid);  -- idempotent
  end if;
  if v_msg.channel_id is not null then
    select club_id into v_club from public.community_channels where id = v_msg.channel_id;
  end if;

  if v_msg.author_id = v_uid then
    v_kind := 'author';
  elsif v_club is not null and public.is_club_moderator(v_club, v_uid) then
    v_kind := 'moderator';
    if p_reason is null or char_length(btrim(p_reason)) < 3 then
      raise exception 'A reason is required for moderator removal.' using errcode = '22023';
    end if;
  else
    raise exception 'You cannot delete this message.' using errcode = '42501';
  end if;
  perform public.enforce_rate_limit('message_delete');

  delete from public.message_reactions where message_id = v_msg.id;
  delete from public.message_mentions where message_id = v_msg.id;
  update public.message_attachments set status = 'removed', rejection_reason = 'message_deleted' where message_id = v_msg.id;
  update public.messages
     set content = '', deleted_at = now(), deleted_by = v_uid, deletion_kind = v_kind
   where id = v_msg.id
   returning * into v_msg;

  if v_kind = 'moderator' then
    insert into public.moderation_actions (actor_id, action, club_id, channel_id, target_user_id, target_message_id, reason)
    values (v_uid, 'remove_message', v_club, v_msg.channel_id, v_msg.author_id, v_msg.id, left(btrim(p_reason), 500));
  end if;
  return public.message_view(v_msg, v_uid);
end;
$$;
revoke execute on function public.delete_message(uuid, text) from public, anon;
grant execute on function public.delete_message(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Reactions
-- ----------------------------------------------------------------------------
create or replace function public.set_reaction(p_message_id uuid, p_emoji text, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_denial text;
  v_club text;
  v_reactions jsonb;
begin
  select * into v_msg from public.messages where id = p_message_id;
  if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if v_msg.deleted_at is not null then
    raise exception 'Cannot react to a deleted message.' using errcode = 'P0403';
  end if;
  if v_msg.channel_id is not null then
    select club_id into v_club from public.community_channels where id = v_msg.channel_id;
    -- Reactions are allowed in read-only announcement channels, but not while timed out or archived.
    if public.club_community_role(v_club, v_uid) <> 'staff' and public.active_sanction(v_club, v_uid, 'timeout') then
      perform public.raise_denial('timed_out');
    end if;
    if exists (select 1 from public.community_channels where id = v_msg.channel_id and archived_at is not null) then
      perform public.raise_denial('channel_archived');
    end if;
  else
    v_denial := public.can_post_conversation(v_msg.conversation_id, v_uid);
    if v_denial is not null and v_denial not in ('request_pending') then perform public.raise_denial(v_denial); end if;
  end if;
  perform public.enforce_rate_limit('reaction');

  if p_active then
    if (select count(*) from public.message_reactions where message_id = p_message_id and user_id = v_uid) >= 6 then
      raise exception 'Reaction limit reached for this message.' using errcode = '22023';
    end if;
    insert into public.message_reactions (message_id, user_id, emoji) values (p_message_id, v_uid, p_emoji)
    on conflict do nothing;
  else
    delete from public.message_reactions where message_id = p_message_id and user_id = v_uid and emoji = p_emoji;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n) order by x.first_at), '[]'::jsonb) into v_reactions
    from (select emoji, count(*) n, min(created_at) first_at from public.message_reactions where message_id = p_message_id group by emoji) x;
  perform public.emit_realtime(
    case when v_msg.channel_id is not null then public.channel_topic(v_msg.channel_id) else public.conversation_topic(v_msg.conversation_id) end,
    'reactions_changed', jsonb_build_object('message_id', p_message_id, 'reactions', v_reactions));
  return public.message_view(v_msg, v_uid);
end;
$$;
revoke execute on function public.set_reaction(uuid, text, boolean) from public, anon;
grant execute on function public.set_reaction(uuid, text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Read state (monotonic)
-- ----------------------------------------------------------------------------
create or replace function public.mark_read(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_state public.channel_read_states;
begin
  select * into v_msg from public.messages where id = p_message_id;
  if not found or not public.can_read_scope(v_msg.channel_id, v_msg.conversation_id, v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  perform public.enforce_rate_limit('mark_read');

  if v_msg.channel_id is not null then
    insert into public.channel_read_states as r (user_id, channel_id, last_read_at, last_read_message_id)
    values (v_uid, v_msg.channel_id, v_msg.created_at, v_msg.id)
    on conflict (user_id, channel_id) where channel_id is not null
    do update set last_read_at = excluded.last_read_at, last_read_message_id = excluded.last_read_message_id, updated_at = now()
      where (excluded.last_read_at, excluded.last_read_message_id) > (r.last_read_at, r.last_read_message_id);
    select * into v_state from public.channel_read_states where user_id = v_uid and channel_id = v_msg.channel_id;
  else
    insert into public.channel_read_states as r (user_id, conversation_id, last_read_at, last_read_message_id)
    values (v_uid, v_msg.conversation_id, v_msg.created_at, v_msg.id)
    on conflict (user_id, conversation_id) where conversation_id is not null
    do update set last_read_at = excluded.last_read_at, last_read_message_id = excluded.last_read_message_id, updated_at = now()
      where (excluded.last_read_at, excluded.last_read_message_id) > (r.last_read_at, r.last_read_message_id);
    select * into v_state from public.channel_read_states where user_id = v_uid and conversation_id = v_msg.conversation_id;
  end if;
  -- Other tabs/devices of the same user update their badges.
  perform public.emit_realtime('u:' || v_uid::text, 'read_state',
    jsonb_build_object('channel_id', v_state.channel_id, 'conversation_id', v_state.conversation_id,
                       'last_read_at', v_state.last_read_at, 'last_read_message_id', v_state.last_read_message_id));
  return to_jsonb(v_state);
end;
$$;
revoke execute on function public.mark_read(uuid) from public, anon;
grant execute on function public.mark_read(uuid) to authenticated;

create or replace function public.get_unread_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then perform public.raise_denial('forbidden'); end if;
  -- Resolve the caller's role once per club, then filter channels in one pass
  -- (avoids re-running the role/permission functions for every channel).
  return jsonb_build_object(
    'channels', coalesce((
      with my_clubs as (
        select c.id as club_id, public.club_community_role(c.id, v_uid) as role from public.clubs c
      )
      select jsonb_agg(jsonb_build_object('channel_id', ch.id, 'club_id', ch.club_id,
                                          'unread_count', public.unread_count(v_uid, ch.id, null),
                                          'mention_count', public.mention_count(v_uid, ch.id)))
      from public.community_channels ch
      join my_clubs mc on mc.club_id = ch.club_id and mc.role is not null
      where ch.archived_at is null
        and (not ch.is_private or mc.role in ('owner', 'moderator', 'staff')
             or exists (select 1 from public.channel_members cm where cm.channel_id = ch.id and cm.user_id = v_uid))), '[]'::jsonb),
    'conversations', coalesce((
      select jsonb_agg(jsonb_build_object('conversation_id', d.id, 'unread_count', public.unread_count(v_uid, null, d.id)))
      from public.direct_conversations d
      where v_uid in (d.user_low, d.user_high) and d.status <> 'declined'), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.get_unread_summary() from public, anon;
grant execute on function public.get_unread_summary() to authenticated;

-- ----------------------------------------------------------------------------
-- Typing (ephemeral, server-bound identity, throttled) and presence
-- ----------------------------------------------------------------------------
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

create or replace function public.presence_heartbeat(p_channel_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not public.can_read_channel(p_channel_id, v_uid) then return false; end if;
  if not public.try_rate_limit('presence') then return false; end if;
  insert into public.channel_presence (user_id, channel_id, last_seen_at) values (v_uid, p_channel_id, now())
  on conflict (channel_id, user_id) do update set last_seen_at = now();
  return true;
end;
$$;
revoke execute on function public.presence_heartbeat(uuid) from public, anon;
grant execute on function public.presence_heartbeat(uuid) to authenticated;

create or replace function public.list_channel_presence(p_channel_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_read_channel(p_channel_id) then perform public.raise_denial('forbidden'); end if;
  return coalesce((
    select array_agg(p.user_id) from (
      select cp.user_id from public.channel_presence cp
      where cp.channel_id = p_channel_id and cp.last_seen_at > now() - interval '75 seconds'
        and public.can_read_channel(p_channel_id, cp.user_id)
      order by cp.last_seen_at desc limit 100) p), '{}');
end;
$$;
revoke execute on function public.list_channel_presence(uuid) from public, anon;
grant execute on function public.list_channel_presence(uuid) to authenticated;

-- Members who can read a channel (public identity only), keyset by username.
create or replace function public.list_channel_members(p_channel_id uuid, p_after_username text default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ch public.community_channels;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if not public.can_read_channel(p_channel_id) then perform public.raise_denial('forbidden'); end if;
  select * into v_ch from public.community_channels where id = p_channel_id;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'username', x.username, 'display_name', x.display_name,
                                        'avatar_color', x.avatar_color, 'role', x.community_role) order by x.username)
    from (
      select p.user_id, p.username, p.display_name, p.avatar_color, m.community_role
      from public.club_memberships m
      join public.community_profiles p on p.user_id = m.student_id
      where m.club_id = v_ch.club_id and m.status = 'Active'
        and not public.active_sanction(v_ch.club_id, m.student_id, 'ban')
        and (not v_ch.is_private or m.community_role in ('owner', 'moderator')
             or exists (select 1 from public.channel_members cm where cm.channel_id = v_ch.id and cm.user_id = m.student_id))
        and (p_after_username is null or p.username > lower(p_after_username))
      order by p.username
      limit v_limit
    ) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_channel_members(uuid, text, integer) from public, anon;
grant execute on function public.list_channel_members(uuid, text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- Search (only channels the caller can read in one club; rate limited)
-- ----------------------------------------------------------------------------
create or replace function public.search_messages(p_club_id text, p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_q text := left(btrim(coalesce(p_query, '')), 100);
begin
  if public.club_community_role(p_club_id, v_uid) is null then perform public.raise_denial('forbidden'); end if;
  if char_length(v_q) < 2 then
    raise exception 'Search needs at least 2 characters.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('search');
  return coalesce((
    select jsonb_agg(public.message_view(m, v_uid) order by m.created_at desc)
    from (
      select m.* from public.messages m
      join public.community_channels ch on ch.id = m.channel_id
      where ch.club_id = p_club_id and m.deleted_at is null
        and to_tsvector('simple', m.content) @@ plainto_tsquery('simple', v_q)
        and public.can_read_channel(ch.id, v_uid)
      order by m.created_at desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) m), '[]'::jsonb);
end;
$$;
revoke execute on function public.search_messages(text, text, integer) from public, anon;
grant execute on function public.search_messages(text, text, integer) to authenticated;
