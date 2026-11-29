-- ============================================================================
-- Migration 202611280006: direct messages, blocking, private attachments
--
-- Direct messages are NOT end-to-end encrypted. They are protected by TLS in
-- transit, Supabase encryption at rest, and participant-only authorization.
--
-- Blocking policy:
--   * Either party blocking prevents new messages, reactions, typing and new
--     requests in both directions, and suppresses mention/DM notifications.
--   * Existing history stays readable by both participants (it is evidence for
--     reports) but nothing new is delivered.
--   * A blocked user cannot find the blocker through username lookup.
-- ============================================================================

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('user_lookup', 30, 60),
  ('dm_request', 20, 3600),
  ('dm_respond', 60, 3600),
  ('block', 30, 3600),
  ('upload', 10, 600)
on conflict (action) do nothing;

-- ----------------------------------------------------------------------------
-- Lookup and conversations
-- ----------------------------------------------------------------------------
create or replace function public.find_user_by_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
begin
  if not public.is_community_eligible(v_uid) or not exists (select 1 from public.community_profiles where user_id = v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  perform public.enforce_rate_limit('user_lookup');
  select user_id into v_target from public.community_profiles where username = public.normalize_username(p_username);
  -- Same "not found" answer for missing, ineligible, self-blocked-by-target users.
  if v_target is null or v_target = v_uid
     or not public.is_community_eligible(v_target)
     or exists (select 1 from public.user_blocks b where b.blocker_id = v_target and b.blocked_id = v_uid) then
    return null;
  end if;
  return public.public_profile_json(v_target);
end;
$$;
revoke execute on function public.find_user_by_username(text) from public, anon;
grant execute on function public.find_user_by_username(text) to authenticated;

create or replace function public.conversation_view(p_dc public.direct_conversations, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_dc.id,
    'status', p_dc.status,
    'requested_by_me', p_dc.requested_by = p_viewer,
    'other', public.public_profile_json(case when p_dc.user_low = p_viewer then p_dc.user_high else p_dc.user_low end),
    'created_at', p_dc.created_at,
    'last_message_at', p_dc.last_message_at,
    'i_blocked', exists (select 1 from public.user_blocks b where b.blocker_id = p_viewer
                         and b.blocked_id = case when p_dc.user_low = p_viewer then p_dc.user_high else p_dc.user_low end),
    'post_denial', public.can_post_conversation(p_dc.id, p_viewer),
    'unread_count', public.unread_count(p_viewer, null, p_dc.id)
  );
$$;
revoke execute on function public.conversation_view(public.direct_conversations, uuid) from public, anon, authenticated;

create or replace function public.open_direct_conversation(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_dc public.direct_conversations;
begin
  if v_uid is null or p_user_id is null then perform public.raise_denial('forbidden'); end if;
  if p_user_id = v_uid then
    raise exception 'You cannot message yourself.' using errcode = '22023';
  end if;
  if not public.is_community_eligible(v_uid) or not exists (select 1 from public.community_profiles where user_id = v_uid) then
    perform public.raise_denial('forbidden');
  end if;
  if not public.is_community_eligible(p_user_id) or not exists (select 1 from public.community_profiles where user_id = p_user_id)
     or public.is_blocked_between(v_uid, p_user_id) then
    -- Do not reveal whether a block exists.
    raise exception 'This user cannot receive messages from you.' using errcode = 'P0403';
  end if;
  v_low := least(v_uid, p_user_id);
  v_high := greatest(v_uid, p_user_id);

  select * into v_dc from public.direct_conversations where user_low = v_low and user_high = v_high for update;
  if found then
    if v_dc.status = 'declined' and v_dc.requested_by <> v_uid then
      -- The person who declined can start over by requesting themselves.
      update public.direct_conversations set status = 'pending', requested_by = v_uid, responded_at = null
       where id = v_dc.id returning * into v_dc;
      perform public.emit_realtime('u:' || p_user_id::text, 'dm_request', jsonb_build_object('conversation_id', v_dc.id));
    end if;
    return public.conversation_view(v_dc, v_uid);
  end if;

  perform public.enforce_rate_limit('dm_request');
  begin
    insert into public.direct_conversations (user_low, user_high, requested_by) values (v_low, v_high, v_uid)
    returning * into v_dc;
  exception when unique_violation then
    select * into v_dc from public.direct_conversations where user_low = v_low and user_high = v_high;
    return public.conversation_view(v_dc, v_uid);
  end;
  perform public.emit_realtime('u:' || p_user_id::text, 'dm_request', jsonb_build_object('conversation_id', v_dc.id));
  return public.conversation_view(v_dc, v_uid);
end;
$$;
revoke execute on function public.open_direct_conversation(uuid) from public, anon;
grant execute on function public.open_direct_conversation(uuid) to authenticated;

create or replace function public.respond_direct_request(p_conversation_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_dc public.direct_conversations;
begin
  select * into v_dc from public.direct_conversations where id = p_conversation_id for update;
  if not found or v_uid not in (v_dc.user_low, v_dc.user_high) then perform public.raise_denial('forbidden'); end if;
  if v_dc.requested_by = v_uid then
    raise exception 'Only the recipient can respond to a request.' using errcode = '42501';
  end if;
  if v_dc.status <> 'pending' then
    return public.conversation_view(v_dc, v_uid);
  end if;
  perform public.enforce_rate_limit('dm_respond');
  update public.direct_conversations
     set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = p_conversation_id returning * into v_dc;
  if p_accept and not public.is_blocked_between(v_dc.user_low, v_dc.user_high) then
    perform public.emit_realtime('u:' || v_dc.requested_by::text, 'dm_accepted', jsonb_build_object('conversation_id', v_dc.id));
  end if;
  return public.conversation_view(v_dc, v_uid);
end;
$$;
revoke execute on function public.respond_direct_request(uuid, boolean) from public, anon;
grant execute on function public.respond_direct_request(uuid, boolean) to authenticated;

create or replace function public.list_direct_conversations()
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
    select jsonb_agg(public.conversation_view(d, v_uid) order by coalesce(d.last_message_at, d.created_at) desc)
    from (select * from public.direct_conversations d
           where v_uid in (d.user_low, d.user_high)
             -- Pending requests from someone the viewer blocked are hidden.
             and not (d.status = 'pending' and d.requested_by <> v_uid
                      and exists (select 1 from public.user_blocks b where b.blocker_id = v_uid and b.blocked_id = d.requested_by))
             and not (d.status = 'declined' and d.requested_by <> v_uid)
           order by coalesce(d.last_message_at, d.created_at) desc limit 200) d
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_direct_conversations() from public, anon;
grant execute on function public.list_direct_conversations() to authenticated;

create or replace function public.set_user_block(p_user_id uuid, p_blocked boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_user_id is null or p_user_id = v_uid then
    raise exception 'Invalid block target.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('block');
  if p_blocked then
    insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, p_user_id) on conflict do nothing;
    -- Decline any pending request from the blocked user.
    update public.direct_conversations set status = 'declined', responded_at = now()
     where user_low = least(v_uid, p_user_id) and user_high = greatest(v_uid, p_user_id)
       and status = 'pending' and requested_by = p_user_id;
  else
    delete from public.user_blocks where blocker_id = v_uid and blocked_id = p_user_id;
  end if;
end;
$$;
revoke execute on function public.set_user_block(uuid, boolean) from public, anon;
grant execute on function public.set_user_block(uuid, boolean) to authenticated;

create or replace function public.list_blocked_users()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(public.public_profile_json(b.blocked_id) order by b.created_at desc), '[]'::jsonb)
  from public.user_blocks b where b.blocker_id = auth.uid();
$$;
revoke execute on function public.list_blocked_users() from public, anon;
grant execute on function public.list_blocked_users() to authenticated;

-- ----------------------------------------------------------------------------
-- Attachments: private bucket, server-side validation, short-lived URLs
-- ----------------------------------------------------------------------------
-- Supported-file policy (no malware scanner configured): PNG, JPEG, WebP, GIF
-- images and PDF documents up to 5 MB. Files stay `pending` and unreadable
-- until the `finalize-attachment` Edge Function verifies magic bytes and size.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-attachments', 'community-attachments', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];

create or replace function public.create_attachment_upload(
  p_file_name text, p_mime text, p_size integer, p_channel_id uuid default null, p_conversation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_denial text;
  v_id uuid := gen_random_uuid();
  v_name text;
  v_path text;
begin
  if num_nonnulls(p_channel_id, p_conversation_id) <> 1 then
    raise exception 'Specify exactly one channel or conversation.' using errcode = '22023';
  end if;
  v_denial := case when p_channel_id is not null then public.can_post_channel(p_channel_id, v_uid)
                   else public.can_post_conversation(p_conversation_id, v_uid) end;
  if v_denial is not null then perform public.raise_denial(v_denial); end if;
  if p_mime not in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf') then
    raise exception 'Only PNG, JPEG, WebP, GIF images and PDF files are supported.' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 or p_size > 5242880 then
    raise exception 'Files must be 5 MB or smaller.' using errcode = '22023';
  end if;
  perform public.enforce_rate_limit('upload');
  v_name := left(regexp_replace(coalesce(p_file_name, 'file'), '[^A-Za-z0-9._-]', '_', 'g'), 100);
  if v_name = '' or v_name ~ '^\.+$' then v_name := 'file'; end if;
  v_path := v_uid::text || '/' || v_id::text || '/' || v_name;
  insert into public.message_attachments (id, uploader_id, channel_id, conversation_id, storage_path, file_name, declared_mime, size_bytes)
  values (v_id, v_uid, p_channel_id, p_conversation_id, v_path, v_name, p_mime, p_size);
  return jsonb_build_object('id', v_id, 'bucket', 'community-attachments', 'path', v_path);
end;
$$;
revoke execute on function public.create_attachment_upload(text, text, integer, uuid, uuid) from public, anon;
grant execute on function public.create_attachment_upload(text, text, integer, uuid, uuid) to authenticated;

-- Storage RLS helpers ----------------------------------------------------------
create or replace function public.can_upload_attachment_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.message_attachments a
    where a.storage_path = p_name and a.uploader_id = auth.uid() and a.status = 'pending'
      and a.created_at > now() - interval '1 hour'
  );
$$;

create or replace function public.can_download_attachment_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.message_attachments a
    join public.messages m on m.id = a.message_id
    where a.storage_path = p_name and a.status = 'ready' and m.deleted_at is null
      and public.can_read_scope(m.channel_id, m.conversation_id, auth.uid())
  );
$$;
revoke execute on function public.can_upload_attachment_object(text) from public, anon;
revoke execute on function public.can_download_attachment_object(text) from public, anon;
grant execute on function public.can_upload_attachment_object(text) to authenticated;
grant execute on function public.can_download_attachment_object(text) to authenticated;

drop policy if exists "community attachments upload" on storage.objects;
create policy "community attachments upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'community-attachments' and public.can_upload_attachment_object(name));

-- Signed URLs are only issued (and objects only read) when the attachment is
-- processed, attached to a non-deleted message, and the caller can read it.
drop policy if exists "community attachments read" on storage.objects;
create policy "community attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'community-attachments' and public.can_download_attachment_object(name));
-- No update/delete policies: objects are immutable for browsers; cleanup runs
-- with the service role.

-- Returns the object path for signing after re-checking access.
create or replace function public.get_attachment_download(p_attachment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_a public.message_attachments;
begin
  select * into v_a from public.message_attachments where id = p_attachment_id;
  if not found or not public.can_download_attachment_object(v_a.storage_path) then
    perform public.raise_denial('forbidden');
  end if;
  return jsonb_build_object('bucket', 'community-attachments', 'path', v_a.storage_path,
                            'file_name', v_a.file_name, 'mime', v_a.verified_mime, 'size', v_a.size_bytes);
end;
$$;
revoke execute on function public.get_attachment_download(uuid) from public, anon;
grant execute on function public.get_attachment_download(uuid) to authenticated;

-- Called only by the finalize-attachment Edge Function (service role).
create or replace function public.mark_attachment_processed(p_attachment_id uuid, p_ok boolean, p_verified_mime text, p_actual_size integer, p_reason text default null)
returns public.message_attachments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.message_attachments;
begin
  update public.message_attachments
     set status = case when p_ok then 'ready' else 'rejected' end,
         verified_mime = case when p_ok then p_verified_mime end,
         size_bytes = coalesce(p_actual_size, size_bytes),
         rejection_reason = case when p_ok then null else left(p_reason, 200) end,
         processed_at = now()
   where id = p_attachment_id and status = 'pending'
   returning * into v_a;
  return v_a;
end;
$$;
revoke execute on function public.mark_attachment_processed(uuid, boolean, text, integer, text) from public, anon, authenticated;
grant execute on function public.mark_attachment_processed(uuid, boolean, text, integer, text) to service_role;

-- Abandoned (never attached within 24h), rejected and removed uploads for the
-- cleanup function to delete from Storage, then from this table.
create or replace function public.list_attachments_for_cleanup(p_limit integer default 200)
returns setof public.message_attachments
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.message_attachments a
  where (a.message_id is null and a.created_at < now() - interval '24 hours')
     or a.status in ('rejected', 'removed')
  order by a.created_at
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;
revoke execute on function public.list_attachments_for_cleanup(integer) from public, anon, authenticated;
grant execute on function public.list_attachments_for_cleanup(integer) to service_role;

create or replace function public.forget_attachments(p_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.message_attachments where id = any(p_ids) returning 1) select count(*)::int from d;
$$;
revoke execute on function public.forget_attachments(uuid[]) from public, anon, authenticated;
grant execute on function public.forget_attachments(uuid[]) to service_role;
