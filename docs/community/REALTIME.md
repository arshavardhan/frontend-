# Realtime design and access revocation

## Investigation: what happens to already-connected subscribers?

Supabase Realtime authorizes a private channel by evaluating the `SELECT` policy on
`realtime.messages` when the socket joins the topic (with `realtime.topic()` set). The result is
cached for the connection / JWT session. Consequences:

* Changing an RLS policy, deleting a membership or adding a ban does **not** disconnect a socket
  that already joined. It would keep receiving broadcasts on that topic.
* A client-side `unsubscribe` is under the user's control and cannot be relied on.
* Token refresh re-sends the JWT but does not re-run per-topic checks for content already flowing.

So revocation must be enforced by the server deciding *where* events go, not by hoping the socket
is re-checked.

## Mechanism: revocable topic keys

* Every channel and DM conversation has a secret `topic_key` (never column-granted to browsers).
* Topics are `ch:<channel_uuid>:<topic_key>` and `dm:<conversation_uuid>:<topic_key>`.
* `get_realtime_topic(channel|conversation)` returns the topic **only** after re-checking access.
* The join policy (`realtime_can_receive`) requires both the current key and current access.
* All events are sent by the database to the *current* topic.
* Losing access rotates the key in the same transaction as the change:

| Trigger | Rotation scope |
| --- | --- |
| Ban inserted (`member_sanctions`, kind `ban`) | all channels of the club |
| Membership leaves `Active` or is deleted | all channels of the club |
| Moderator/owner demoted to member | all channels of the club (private-channel implicit access) |
| Private-channel member removed | that channel |
| Channel switched from public to private | that channel |

On rotation the old topic receives one content-free `rekey` event (`{channel_id, reason}`); the
affected user also gets `access_changed` on their personal topic. Clients that still have access
call `get_realtime_topic` again, rejoin, and run history catch-up. The revoked socket stays joined
to a topic that never receives another event, and it cannot obtain or join the new topic.

Tests (`backend/supabase/tests/realtime_moderation.test.mjs`) assert for ban, membership end and
private-channel removal that: the old topic gets `rekey`; the new topic differs; the revoked user's
`get_realtime_topic` is denied; the join policy denies both old and new topics; a message sent
afterwards appears only on the new topic; history RPCs return nothing to the revoked user.

Cost: a rotation makes every remaining subscriber of the affected channels rejoin (a small
reconnect burst). Bans and removals are rare, and the reconnect scenario in the load test covers
the database side of that burst.

## Events

| Topic | Event | Payload |
| --- | --- | --- |
| `ch:` / `dm:` | `message_created`, `message_updated`, `message_deleted` | canonical saved record: `id, channel_id, conversation_id, author_id, client_request_id, content (null if deleted), reply_to_id, has_attachments, created_at, edited_at, deleted_at, deletion_kind, mentions[]` |
| `ch:` / `dm:` | `reactions_changed` | `{message_id, reactions: [{emoji, count}]}` |
| `ch:` / `dm:` | `typing` | `{user_id, expires_in_ms: 6000}` — `user_id` is set by the server from the JWT |
| `ch:` / `dm:` | `rekey` | `{channel_id, reason}` — no content |
| `u:<uid>` | `mention` | `{message_id, channel_id, club_id}` (suppressed across blocks) |
| `u:<uid>` | `dm_request`, `dm_accepted`, `dm_activity` | `{conversation_id[, message_id]}` |
| `u:<uid>` | `read_state` | `{channel_id, conversation_id, last_read_at, last_read_message_id}` (multi-tab/device sync) |
| `u:<uid>` | `access_changed`, `sanction` | `{club_id | channel_id[, kind, expires_at]}` |

## Client behaviour (`src/lib/community/realtime.ts`, `useConversation.ts`)

* Subscribes only to the open conversation and the personal topic; never to all channels.
* Status is shown in the conversation header: connecting, live, reconnecting, offline, access removed.
* `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED` → exponential backoff with jitter (max 30 s); the topic is
  re-requested on every retry, so a revoked user lands in the "access removed" state.
* After every successful (re)subscribe: catch-up via `get_messages(after = newest cursor)`, up to 5
  pages; beyond that the window is reset to the latest page.
* Events are merged idempotently by message id; stale events cannot roll back edits or resurrect
  deleted content (`messageStore.ts`, tested in `test/communityMessageStore.test.mjs`).
* The Supabase client calls `realtime.setAuth` on sign-in and token refresh, and removes all
  channels on sign-out; components stop their connections on unmount and conversation change.

## Launch traffic policy (migration 0011, `community-launch`)

- **One WebSocket per tab; one channel per topic.** `src/lib/community/subscriptions.ts` shares a single channel among all listeners of a topic and keeps it 1.5 s after the last listener leaves, so React StrictMode double-mounts and quick navigation do not leave/re-join.
- **What a tab subscribes to:** the personal topic `u:<id>` + the open conversation (`ch:` or `dm:`) + the club feed `ann:<club>:<key>` **only while the Announcements page is open and the tab is visible**. Never every channel; badges for other channels come from one `get_badges` call (every 2 min while visible, on focus, on personal hints).
- **Announcements:** stored once (`club_announcements`), read through `list_club_announcements` (membership-authorised, cursor `(published_at, id)`, ≤ 50 per page), per-user read position in `announcement_read_states`. Publishing emits one content-free `feed_changed`; open feeds re-fetch through a coalescer (≤ 1 fetch per 2 s). Hidden tabs unsubscribe; becoming visible or reconnecting re-fetches.
- **Typing:** off in shared channels (server-enforced, `platform_settings.community_features.channel_typing`); DMs only, ≤ 1 hint per 4 s, 6 s expiry.
- **Revocation:** leaving a club, bans, consent withdrawal and eligibility loss rotate the club's channel **and feed** topic keys and send `rekey`; already-connected sockets stop receiving because the server emits only to the new topic, which the removed user cannot be authorised for. Tested in `launch.test.mjs` ("revokes live access when leaving").
- **Reconciliation:** every (re)subscribe and every return to a visible tab (≥ 30 s apart) fetches missed history from PostgreSQL; events are hints, the database is the source of truth.
