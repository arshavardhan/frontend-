# RPC contracts

All functions are called with `supabase.rpc(name, args)` by an authenticated user unless noted.
They derive the caller from the JWT (`auth.uid()`), never from arguments. Errors are raised as
PostgreSQL errors; the client maps them in `src/lib/community/errors.ts`.

| Error (message / SQLSTATE) | Meaning |
| --- | --- |
| `forbidden` / `42501` | No access (non-member, wrong club, private channel, not participant) |
| `timed_out`, `read_only_channel`, `channel_archived`, `blocked`, `request_pending`, `request_pending_accept`, `request_declined` / `P0403` | Access exists but posting is not allowed now |
| `rate_limited:<action>:<window>` / `P0429` (hint has retry window) | Shared server-side limit exceeded |
| `idempotency_key_reused` / `P0409` | Same `client_request_id` reused for different content |
| `message_too_long` / `22001`, `message_empty`, validation / `22023` | Input rejected |
| `username_taken`, `username_already_set` / `23505`; `username_reserved`, `invalid_username_format` / `23514` | Username claim failed |
| `28000` | Not signed in |

## Membership (migration 0001)

| Function | Args | Returns |
| --- | --- | --- |
| `submit_club_application` | `p_application jsonb` (camelCase fields of `ClubApplication`; `email`/`studentId` ignored) | `club_applications` row |
| `review_club_application` | `p_application_id, p_new_status, p_note` | `{application, membership \| null, changed}` — idempotent |
| `admin_link_application_user` | `p_application_id, p_user_id, p_override_reason` | `club_applications` row |
| `list_application_notes` | `p_application_id` | reviewer notes |
| `publish_club_announcement` | `p_club_id, p_title, p_content, p_is_important` | `club_announcements` row |
| `get_my_club_permissions` | — | `{review_applications, moderate_community, owned_clubs[]}` |

## Identity (0002)

| Function | Args | Returns |
| --- | --- | --- |
| `get_my_community_state` | — | `{user_id, eligible, is_staff, profile \| null}` |
| `check_username_available` | `p_username` | `{available, reason: invalid_format\|reserved\|taken\|null, username}` (30/min) |
| `claim_username` | `p_username, p_display_name, p_avatar_color` | profile (10/hour) |
| `update_community_profile` | `p_display_name, p_avatar_color` | profile |
| `get_public_profiles` | `p_user_ids uuid[]` (≤ 200) | `setof {user_id, username, display_name, avatar_color}` |

## Channels and messages (0004)

| Function | Args | Returns |
| --- | --- | --- |
| `list_community_clubs` | — | `[{club_id, name, slug, accent_color, role, timed_out_until}]` |
| `list_club_channels` | `p_club_id, p_include_archived` | `[{id, slug, name, topic, kind, is_private, position, archived_at, post_denial, unread_count, mention_count, last_message_at}]` |
| `get_realtime_topic` | `p_channel_id \| p_conversation_id` | topic string (re-authorized every call) |
| `get_messages` | scope, `p_before_created_at+p_before_id` **or** `p_after_created_at+p_after_id`, `p_limit` (1–100, default 50) | `{messages: Message[] (oldest→newest), has_more}` |
| `get_messages_by_ids` | `p_ids uuid[]` (≤ 100) | readable messages only |
| `send_message` | `p_client_request_id uuid, p_content, p_channel_id \| p_conversation_id, p_reply_to_id, p_attachment_ids uuid[] (≤ 4)` | canonical `Message` + `replayed` |
| `edit_message` | `p_message_id, p_content` | `Message` (author only) |
| `delete_message` | `p_message_id, p_reason` (required for moderator removal) | tombstone `Message` |
| `set_reaction` | `p_message_id, p_emoji (12 allowed), p_active` | `Message` |
| `mark_read` | `p_message_id` | read state (monotonic) |
| `get_unread_summary` | — | `{channels: [...], conversations: [...]}` (counts capped at 100) |
| `signal_typing` | scope | `boolean` (1 per 3 s; false when not allowed) |
| `presence_heartbeat` / `list_channel_presence` | `p_channel_id` | `boolean` / `uuid[]` (seen in last 75 s) |
| `list_channel_members` | `p_channel_id, p_after_username, p_limit` | public profiles + role (keyset paging) |
| `search_messages` | `p_club_id, p_query (≥ 2 chars), p_limit (≤ 50)` | readable messages (10/min) |

`Message` = `{id, channel_id, conversation_id, author_id, client_request_id (own only), content
(null when deleted), reply_to {id, author_id, excerpt, deleted} | null, created_at, edited_at,
deleted_at, deletion_kind, mentions uuid[], reactions [{emoji, count, me}], attachments [{id,
file_name, mime, size}]}`.

**Send semantics.** Generate a UUID `client_request_id` per message and reuse it on retries. The
server validates sender, access, sanctions, blocks, size, attachments and rate limit, persists,
then broadcasts the saved record. A retry with the same id and content returns the same message
(`replayed: true`); the same id with different content fails with `idempotency_key_reused`.
Uniqueness is the database constraint `messages_author_request_key (author_id, client_request_id)`.

**Pagination.** Ordered by `(created_at, id)`; cursors carry both values, so equal timestamps
never duplicate or skip rows. Index: `messages_channel_page_idx (channel_id, created_at desc, id desc)`.

## Moderation and channels (0005)

`create_channel`, `update_channel`, `set_private_channel_member`, `set_member_role`,
`timeout_member (1–10080 min)`, `ban_member`, `revoke_sanction`, `report_message`, `report_user`,
`list_reports (club or platform queue)`, `resolve_report`, `list_club_moderation` (members,
active sanctions, last 100 audit actions). Every state change writes `moderation_actions`
(actor, action, club/channel, target, reason, metadata, timestamp).

## Direct messages and attachments (0006)

`find_user_by_username` (exact, 30/min; returns null instead of revealing blocks),
`open_direct_conversation`, `respond_direct_request`, `list_direct_conversations`,
`set_user_block`, `list_blocked_users`, `create_attachment_upload → {id, bucket, path}`,
`get_attachment_download → {bucket, path, file_name, mime, size}`.

Service-role only: `mark_attachment_processed`, `list_attachments_for_cleanup`,
`forget_attachments`, `community_maintenance`.

## Edge Functions

| Function | Auth | Request | Response |
| --- | --- | --- | --- |
| `finalize-attachment` | user JWT | `{attachment_id}` | `200 {ok: true, status: 'ready'}` · `422 {ok: false, reason}` · `404` (missing or not yours) |
| `cleanup-attachments` | header `x-cron-secret` | — | `{ok, removed, housekeeping}` |

## Operations (0007)

`report_client_metrics(p jsonb)` (6/min, aggregated, no content), `community_health_summary(p_hours)` (staff).

## Launch additions (migration 0011)

| RPC | Who | Purpose |
| --- | --- | --- |
| `get_my_club_places()` | signed-in | `{limit, used, places[]}` |
| `submit_club_application(jsonb)` | signed-in | now idempotent per club; returns jsonb with `replayed` / `reopened` |
| `withdraw_club_application(id)` | applicant | pending → Withdrawn (idempotent) |
| `leave_club(club_id)` | member | Active → Inactive, revokes live access |
| `publish_club_announcement(club, title, content, important, visibility, client_request_id)` | publishers | one row; `visibility` `members` (default) or `public`; retries with the same id return the stored row |
| `list_club_announcements(club, before_at, before_id, limit≤50)` | members | page + read position + `can_publish` |
| `mark_announcements_read(club, at, id)` | members | monotonic, one row per user per club |
| `delete_club_announcement(id)` | author / publishers | soft delete |
| `get_announcement_topic(club)` | members | private feed topic |
| `get_badges()` | signed-in | chat unread + mentions + announcement unread in one call |
| `audit_club_places()` | service role | records users above the limit |
