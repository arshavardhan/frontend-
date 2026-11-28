-- ============================================================================
-- Migration 202611280003: community core schema, permission functions, realtime
--
-- Shared messaging primitive: one `messages` table serves both club channels
-- and direct conversations (exactly one scope column is set). Authorization is
-- centralised in can_read_scope / can_post_scope so HTTP (RPC), RLS and
-- Realtime all use the same rules.
--
-- Browser roles get NO insert/update/delete grants on any table here. All writes
-- go through SECURITY DEFINER RPCs (migration 0004+) that validate identity,
-- permissions, sanctions, blocks, content limits and rate limits.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Channels
-- ----------------------------------------------------------------------------
create table if not exists public.community_channels (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.clubs(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
  name text not null check (char_length(name) between 1 and 40),
  topic text check (topic is null or char_length(topic) <= 300),
  kind text not null default 'text' check (kind in ('text', 'announcement')),
  is_private boolean not null default false,
  position integer not null default 0,
  archived_at timestamptz,
  -- Revocable realtime topic secret. Rotated whenever someone loses access so
  -- already-joined sockets stop receiving new events (see docs/realtime).
  topic_key text not null default replace(gen_random_uuid()::text, '-', ''),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (club_id, slug)
);
create index if not exists community_channels_club_idx on public.community_channels (club_id, position) where archived_at is null;

create table if not exists public.channel_members (
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index if not exists channel_members_user_idx on public.channel_members (user_id);

-- Default channels for every club (idempotent).
insert into public.community_channels (club_id, slug, name, topic, kind, position)
select c.id, d.slug, d.name, d.topic, d.kind, d.position
from public.clubs c
cross join (values
  ('welcome', 'welcome', 'Start here — club norms and orientation.', 'announcement', 0),
  ('announcements', 'announcements', 'Official updates from club leads.', 'announcement', 1),
  ('general', 'general', 'Day-to-day club conversation.', 'text', 2),
  ('introductions', 'introductions', 'Say hello and share what you are working on.', 'text', 3),
  ('help', 'help', 'Ask questions and unblock each other.', 'text', 4),
  ('resources', 'resources', 'Useful links, guides and references.', 'text', 5),
  ('showcase', 'showcase', 'Share projects and get feedback.', 'text', 6)
) as d(slug, name, topic, kind, position)
on conflict (club_id, slug) do nothing;

-- ----------------------------------------------------------------------------
-- Sanctions (club-scoped timeouts and bans)
-- ----------------------------------------------------------------------------
create table if not exists public.member_sanctions (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.clubs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('timeout', 'ban')),
  reason text not null check (char_length(reason) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  check (kind = 'ban' or expires_at is not null)
);
create index if not exists member_sanctions_lookup_idx
  on public.member_sanctions (club_id, user_id, kind) where revoked_at is null;

-- ----------------------------------------------------------------------------
-- Direct conversations and blocks
-- ----------------------------------------------------------------------------
create table if not exists public.direct_conversations (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  topic_key text not null default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  last_message_at timestamptz,
  constraint direct_conversations_ordered check (user_low < user_high),
  constraint direct_conversations_requester check (requested_by in (user_low, user_high)),
  constraint direct_conversations_pair_unique unique (user_low, user_high)
);
create index if not exists direct_conversations_high_idx on public.direct_conversations (user_high, last_message_at desc);
create index if not exists direct_conversations_low_idx on public.direct_conversations (user_low, last_message_at desc);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- ----------------------------------------------------------------------------
-- Messages, reactions, mentions, attachments
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid references public.community_channels(id) on delete cascade,
  conversation_id uuid references public.direct_conversations(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  client_request_id uuid not null,
  content text not null default '',
  content_hash text not null,
  reply_to_id uuid references public.messages(id) on delete set null,
  has_attachments boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_kind text check (deletion_kind in ('author', 'moderator')),
  constraint messages_one_scope check (num_nonnulls(channel_id, conversation_id) = 1),
  constraint messages_content_len check (char_length(content) <= 4000),
  constraint messages_not_empty check (deleted_at is not null or has_attachments or char_length(btrim(content)) > 0),
  constraint messages_tombstone check (deleted_at is null or content = '')
);

-- Idempotency: one message per (sender, client request id).
create unique index if not exists messages_author_request_key on public.messages (author_id, client_request_id);
-- Cursor pagination with a stable unique tie-breaker (created_at, id).
create index if not exists messages_channel_page_idx on public.messages (channel_id, created_at desc, id desc) where channel_id is not null;
create index if not exists messages_conversation_page_idx on public.messages (conversation_id, created_at desc, id desc) where conversation_id is not null;
create index if not exists messages_reply_idx on public.messages (reply_to_id) where reply_to_id is not null;
create index if not exists messages_author_idx on public.messages (author_id, created_at desc);
create index if not exists messages_search_idx on public.messages using gin (to_tsvector('simple', content)) where deleted_at is null;

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '🙏', '👀', '🔥', '✅', '🚀', '💡', '😮', '😢')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.message_mentions (
  message_id uuid not null references public.messages(id) on delete cascade,
  mentioned_user_id uuid not null references auth.users(id) on delete cascade,
  primary key (message_id, mentioned_user_id)
);
create index if not exists message_mentions_user_idx on public.message_mentions (mentioned_user_id, message_id);

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references auth.users(id) on delete cascade,
  channel_id uuid references public.community_channels(id) on delete cascade,
  conversation_id uuid references public.direct_conversations(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 120),
  declared_mime text not null,
  verified_mime text,
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  status text not null default 'pending' check (status in ('pending', 'ready', 'rejected', 'removed')),
  rejection_reason text,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint message_attachments_one_scope check (num_nonnulls(channel_id, conversation_id) = 1),
  constraint message_attachments_mime check (declared_mime in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'))
);
create index if not exists message_attachments_message_idx on public.message_attachments (message_id);
create index if not exists message_attachments_pending_idx on public.message_attachments (created_at) where message_id is null;

-- ----------------------------------------------------------------------------
-- Read state and presence
-- ----------------------------------------------------------------------------
create table if not exists public.channel_read_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  channel_id uuid references public.community_channels(id) on delete cascade,
  conversation_id uuid references public.direct_conversations(id) on delete cascade,
  last_read_at timestamptz not null,
  last_read_message_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint channel_read_states_one_scope check (num_nonnulls(channel_id, conversation_id) = 1)
);
create unique index if not exists channel_read_states_channel_key on public.channel_read_states (user_id, channel_id) where channel_id is not null;
create unique index if not exists channel_read_states_conversation_key on public.channel_read_states (user_id, conversation_id) where conversation_id is not null;

-- Presence is a soft heartbeat scoped to the channel the user is viewing.
create table if not exists public.channel_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

-- ----------------------------------------------------------------------------
-- Moderation records
-- ----------------------------------------------------------------------------
create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  reported_user_id uuid references auth.users(id) on delete set null,
  club_id text references public.clubs(id) on delete cascade,
  conversation_id uuid references public.direct_conversations(id) on delete set null,
  category text not null check (category in ('spam', 'harassment', 'hate', 'self_harm', 'sexual', 'violence', 'privacy', 'other')),
  details text check (details is null or char_length(details) <= 1000),
  -- Snapshot so moderators can review even after author deletion.
  message_snapshot text check (message_snapshot is null or char_length(message_snapshot) <= 4000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  created_at timestamptz not null default now(),
  check (message_id is not null or reported_user_id is not null)
);
create unique index if not exists message_reports_once_per_message on public.message_reports (reporter_id, message_id) where message_id is not null;
create index if not exists message_reports_queue_idx on public.message_reports (club_id, status, created_at desc);

create table if not exists public.moderation_actions (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  club_id text references public.clubs(id) on delete set null,
  channel_id uuid references public.community_channels(id) on delete set null,
  conversation_id uuid references public.direct_conversations(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_message_id uuid,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists moderation_actions_club_idx on public.moderation_actions (club_id, created_at desc);

-- ----------------------------------------------------------------------------
-- Permission functions (single source of truth)
-- ----------------------------------------------------------------------------
create or replace function public.active_sanction(p_club_id text, p_user uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.member_sanctions s
    where s.club_id = p_club_id and s.user_id = p_user and s.kind = p_kind
      and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())
  );
$$;

-- Returns the caller's community role in the club, or null when not an active,
-- non-banned member. Platform moderators are treated as 'staff'.
create or replace function public.club_community_role(p_club_id text, p_user uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_role text;
begin
  if v_user is null then return null; end if;
  if public.has_platform_permission('moderate_community', v_user) then return 'staff'; end if;
  if public.active_sanction(p_club_id, v_user, 'ban') then return null; end if;
  select m.community_role into v_role from public.club_memberships m
   where m.club_id = p_club_id and m.student_id = v_user and m.status = 'Active';
  if v_role is null then return null; end if;
  -- Chat requires a public identity.
  if not exists (select 1 from public.community_profiles p where p.user_id = v_user) then return null; end if;
  return v_role;
end;
$$;

create or replace function public.is_club_moderator(p_club_id text, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.club_community_role(p_club_id, p_user) in ('owner', 'moderator', 'staff'), false);
$$;

create or replace function public.can_read_channel(p_channel_id uuid, p_user uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_ch public.community_channels;
  v_role text;
begin
  select * into v_ch from public.community_channels where id = p_channel_id;
  if not found then return false; end if;
  v_role := public.club_community_role(v_ch.club_id, v_user);
  if v_role is null then return false; end if;
  if not v_ch.is_private then return true; end if;
  if v_role in ('owner', 'moderator', 'staff') then return true; end if;
  return exists (select 1 from public.channel_members cm where cm.channel_id = p_channel_id and cm.user_id = v_user);
end;
$$;

create or replace function public.can_post_channel(p_channel_id uuid, p_user uuid default null)
returns text  -- null = allowed, otherwise a machine-readable denial reason
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_ch public.community_channels;
  v_role text;
begin
  select * into v_ch from public.community_channels where id = p_channel_id;
  if not found or not public.can_read_channel(p_channel_id, v_user) then return 'forbidden'; end if;
  if v_ch.archived_at is not null then return 'channel_archived'; end if;
  v_role := public.club_community_role(v_ch.club_id, v_user);
  if v_role <> 'staff' and public.active_sanction(v_ch.club_id, v_user, 'timeout') then return 'timed_out'; end if;
  if v_ch.kind = 'announcement' and v_role not in ('owner', 'moderator', 'staff') then return 'read_only_channel'; end if;
  return null;
end;
$$;

create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function public.can_read_conversation(p_conversation_id uuid, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.direct_conversations d
    where d.id = p_conversation_id
      and coalesce(p_user, auth.uid()) in (d.user_low, d.user_high)
      and exists (select 1 from public.community_profiles p where p.user_id = coalesce(p_user, auth.uid()))
  );
$$;

create or replace function public.can_post_conversation(p_conversation_id uuid, p_user uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_dc public.direct_conversations;
  v_other uuid;
begin
  select * into v_dc from public.direct_conversations where id = p_conversation_id;
  if not found or v_user not in (v_dc.user_low, v_dc.user_high) then return 'forbidden'; end if;
  if not exists (select 1 from public.community_profiles p where p.user_id = v_user) then return 'forbidden'; end if;
  v_other := case when v_dc.user_low = v_user then v_dc.user_high else v_dc.user_low end;
  if public.is_blocked_between(v_user, v_other) then return 'blocked'; end if;
  if not public.is_community_eligible(v_user) then return 'not_eligible'; end if;
  if v_dc.status = 'declined' then return 'request_declined'; end if;
  if v_dc.status = 'pending' then
    if v_dc.requested_by <> v_user then return 'request_pending_accept'; end if;
    -- The requester may send a single introductory message until accepted.
    if exists (select 1 from public.messages m where m.conversation_id = p_conversation_id and m.author_id = v_user) then
      return 'request_pending';
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.can_read_scope(p_channel_id uuid, p_conversation_id uuid, p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_channel_id is not null then public.can_read_channel(p_channel_id, p_user)
    when p_conversation_id is not null then public.can_read_conversation(p_conversation_id, p_user)
    else false end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.active_sanction(text, uuid, text)',
    'public.club_community_role(text, uuid)',
    'public.is_club_moderator(text, uuid)',
    'public.can_read_channel(uuid, uuid)',
    'public.can_post_channel(uuid, uuid)',
    'public.is_blocked_between(uuid, uuid)',
    'public.can_read_conversation(uuid, uuid)',
    'public.can_post_conversation(uuid, uuid)',
    'public.can_read_scope(uuid, uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- RLS: read-only policies; no browser writes on any community table
-- ----------------------------------------------------------------------------
alter table public.community_channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.member_sanctions enable row level security;
alter table public.direct_conversations enable row level security;
alter table public.user_blocks enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_mentions enable row level security;
alter table public.message_attachments enable row level security;
alter table public.channel_read_states enable row level security;
alter table public.channel_presence enable row level security;
alter table public.message_reports enable row level security;
alter table public.moderation_actions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['community_channels', 'channel_members', 'member_sanctions', 'direct_conversations',
    'user_blocks', 'messages', 'message_reactions', 'message_mentions', 'message_attachments',
    'channel_read_states', 'channel_presence', 'message_reports', 'moderation_actions'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Channels: visible to readers. topic_key is never column-granted.
create policy "Readers see channels" on public.community_channels for select to authenticated
  using (public.can_read_channel(id));
grant select (id, club_id, slug, name, topic, kind, is_private, position, archived_at, created_at) on public.community_channels to authenticated;

create policy "Readers see private channel members" on public.channel_members for select to authenticated
  using (public.can_read_channel(channel_id));
grant select on public.channel_members to authenticated;

create policy "Participants see conversations" on public.direct_conversations for select to authenticated
  using (auth.uid() in (user_low, user_high));
grant select (id, user_low, user_high, requested_by, status, created_at, responded_at, last_message_at) on public.direct_conversations to authenticated;

create policy "Users see own blocks" on public.user_blocks for select to authenticated
  using (blocker_id = auth.uid());
grant select on public.user_blocks to authenticated;

create policy "Readers see messages" on public.messages for select to authenticated
  using (public.can_read_scope(channel_id, conversation_id));
-- content_hash and client_request_id are not exposed through direct selects.
grant select (id, channel_id, conversation_id, author_id, content, reply_to_id, has_attachments, created_at, edited_at, deleted_at, deletion_kind) on public.messages to authenticated;

create policy "Readers see reactions" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_read_scope(m.channel_id, m.conversation_id)));
grant select on public.message_reactions to authenticated;

create policy "Readers see mentions" on public.message_mentions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_read_scope(m.channel_id, m.conversation_id)));
grant select on public.message_mentions to authenticated;

create policy "Readers see ready attachments" on public.message_attachments for select to authenticated
  using (uploader_id = auth.uid()
         or (status = 'ready' and message_id is not null and public.can_read_scope(channel_id, conversation_id)));
grant select (id, message_id, file_name, verified_mime, size_bytes, status, created_at) on public.message_attachments to authenticated;

create policy "Users see own read state" on public.channel_read_states for select to authenticated
  using (user_id = auth.uid());
grant select on public.channel_read_states to authenticated;

create policy "Moderators see sanctions" on public.member_sanctions for select to authenticated
  using (user_id = auth.uid() or public.is_club_moderator(club_id));
grant select on public.member_sanctions to authenticated;

create policy "Moderators see club reports" on public.message_reports for select to authenticated
  using (reporter_id = auth.uid()
         or (club_id is not null and public.is_club_moderator(club_id))
         or public.has_platform_permission('moderate_community'));
grant select (id, message_id, reported_user_id, club_id, category, details, status, created_at, handled_at) on public.message_reports to authenticated;

create policy "Moderators see audit log" on public.moderation_actions for select to authenticated
  using ((club_id is not null and public.is_club_moderator(club_id)) or public.has_platform_permission('moderate_community'));
grant select on public.moderation_actions to authenticated;
-- channel_presence: no direct access; read through list_channel_presence().

-- ----------------------------------------------------------------------------
-- Realtime authorization (private channels) and revocable topics
-- ----------------------------------------------------------------------------
-- Topic formats (all private):
--   ch:<channel_uuid>:<topic_key>        club channel events
--   dm:<conversation_uuid>:<topic_key>   direct conversation events
--   u:<user_uuid>                        personal notifications (mentions, DMs, rekey)
-- Browsers never broadcast: there is no INSERT policy for authenticated, so
-- every event originates from the database (triggers / RPCs via realtime.send).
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

alter table realtime.messages enable row level security;
drop policy if exists "teklozy community receive" on realtime.messages;
create policy "teklozy community receive" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.realtime_can_receive(realtime.topic()));
-- Intentionally no INSERT policy: client broadcasts / presence are rejected.

-- Best-effort send; persistence must never fail because realtime is unavailable.
create or replace function public.emit_realtime(p_topic text, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(p_payload, p_event, p_topic, true);
exception when others then
  raise warning 'realtime emit failed for event %: %', p_event, sqlstate;
end;
$$;
revoke execute on function public.emit_realtime(text, text, jsonb) from public, anon, authenticated;

create or replace function public.channel_topic(p_channel_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select 'ch:' || c.id::text || ':' || c.topic_key from public.community_channels c where c.id = p_channel_id;
$$;
create or replace function public.conversation_topic(p_conversation_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select 'dm:' || d.id::text || ':' || d.topic_key from public.direct_conversations d where d.id = p_conversation_id;
$$;
revoke execute on function public.channel_topic(uuid) from public, anon, authenticated;
revoke execute on function public.conversation_topic(uuid) from public, anon, authenticated;

-- Rotate a channel topic: the old topic gets a content-free `rekey` notice and
-- all future events go to the new topic, which a revoked user can neither
-- learn (get_realtime_topic checks access) nor join (realtime RLS checks key).
create or replace function public.rotate_channel_topic(p_channel_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text := public.channel_topic(p_channel_id);
begin
  if v_old is null then return; end if;
  update public.community_channels set topic_key = replace(gen_random_uuid()::text, '-', '') where id = p_channel_id;
  perform public.emit_realtime(v_old, 'rekey', jsonb_build_object('channel_id', p_channel_id, 'reason', p_reason));
end;
$$;
revoke execute on function public.rotate_channel_topic(uuid, text) from public, anon, authenticated;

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

-- Access-loss triggers --------------------------------------------------------
create or replace function public.on_membership_access_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'Active' and new.status <> 'Active' then
    perform public.rotate_club_topics(new.club_id, 'membership_ended');
    if new.student_id is not null then
      perform public.emit_realtime('u:' || new.student_id::text, 'access_changed', jsonb_build_object('club_id', new.club_id));
    end if;
  elsif old.community_role in ('owner', 'moderator') and new.community_role = 'member' then
    -- Demoted moderators lose implicit access to private channels.
    perform public.rotate_club_topics(new.club_id, 'role_changed');
  end if;
  return new;
end;
$$;
drop trigger if exists club_memberships_access_change on public.club_memberships;
create trigger club_memberships_access_change
after update of status, community_role on public.club_memberships
for each row execute procedure public.on_membership_access_change();

create or replace function public.on_membership_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'Active' then
    perform public.rotate_club_topics(old.club_id, 'membership_ended');
  end if;
  return old;
end;
$$;
drop trigger if exists club_memberships_deleted on public.club_memberships;
create trigger club_memberships_deleted
after delete on public.club_memberships
for each row execute procedure public.on_membership_deleted();

create or replace function public.on_sanction_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'ban' then
    perform public.rotate_club_topics(new.club_id, 'member_banned');
    perform public.emit_realtime('u:' || new.user_id::text, 'access_changed', jsonb_build_object('club_id', new.club_id));
  end if;
  return new;
end;
$$;
drop trigger if exists member_sanctions_created on public.member_sanctions;
create trigger member_sanctions_created
after insert on public.member_sanctions
for each row execute procedure public.on_sanction_created();

create or replace function public.on_channel_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.rotate_channel_topic(old.channel_id, 'channel_member_removed');
  perform public.emit_realtime('u:' || old.user_id::text, 'access_changed', jsonb_build_object('channel_id', old.channel_id));
  return old;
end;
$$;
drop trigger if exists channel_members_removed on public.channel_members;
create trigger channel_members_removed
after delete on public.channel_members
for each row execute procedure public.on_channel_member_removed();

create or replace function public.on_channel_privacy_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (not old.is_private and new.is_private) then
    perform public.rotate_channel_topic(new.id, 'channel_made_private');
  end if;
  return new;
end;
$$;
drop trigger if exists community_channels_privacy_change on public.community_channels;
create trigger community_channels_privacy_change
after update of is_private on public.community_channels
for each row execute procedure public.on_channel_privacy_change();

-- Message events: broadcast the canonical saved record (DB-originated only).
create or replace function public.message_event_payload(p_message public.messages)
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
    'client_request_id', p_message.client_request_id,
    'content', case when p_message.deleted_at is null then p_message.content else null end,
    'reply_to_id', p_message.reply_to_id,
    'has_attachments', p_message.has_attachments,
    'created_at', p_message.created_at,
    'edited_at', p_message.edited_at,
    'deleted_at', p_message.deleted_at,
    'deletion_kind', p_message.deletion_kind,
    'mentions', coalesce((select jsonb_agg(mm.mentioned_user_id) from public.message_mentions mm where mm.message_id = p_message.id), '[]'::jsonb)
  );
$$;
revoke execute on function public.message_event_payload(public.messages) from public, anon, authenticated;

create or replace function public.on_message_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic text;
  v_event text;
begin
  v_topic := case when new.channel_id is not null then public.channel_topic(new.channel_id)
                  else public.conversation_topic(new.conversation_id) end;
  v_event := case when tg_op = 'INSERT' then 'message_created'
                  when new.deleted_at is not null and old.deleted_at is null then 'message_deleted'
                  else 'message_updated' end;
  -- Deferred to statement end so mentions/attachments inserted in the same
  -- transaction are visible: we send from an AFTER trigger after the RPC has
  -- written them (send_message inserts mentions before returning).
  perform public.emit_realtime(v_topic, v_event, public.message_event_payload(new));
  return new;
end;
$$;
drop trigger if exists messages_changed on public.messages;
create trigger messages_changed
after update on public.messages
for each row
when (old.content is distinct from new.content or old.deleted_at is distinct from new.deleted_at or old.edited_at is distinct from new.edited_at)
execute procedure public.on_message_changed();
-- INSERT events are emitted explicitly by send_message once mentions and
-- attachments are attached, so subscribers receive the complete record.
