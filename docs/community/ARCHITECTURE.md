# Architecture and decisions

## 1. Repository audit (what was found)

Verified against the actual files on `main`:

| Item | Finding | Action |
| --- | --- | --- |
| Stack | React 19 + TypeScript + Vite 8 + Tailwind 3; no router library (hash/path view switching in `App.tsx`) | Reused; added a `#community` / `/community` view, code-split |
| `AGENTS.md` | None in the repository | — |
| Auth | `src/lib/supabase.ts` was a hand-rolled fetch client storing tokens in `localStorage`/`sessionStorage` | Replaced with official `@supabase/supabase-js` as the single session owner; same exported functions so `LoginPage` and `ContactUsModal` keep working |
| Club applications | Saved to `localStorage` first; the Supabase insert was fire-and-forget (errors swallowed, success shown regardless). Anonymous inserts allowed. Ownership matched by e-mail | Authenticated `submit_club_application` RPC; owner = `auth.uid()`; e-mail taken from the account |
| Approval | Done entirely in `localStorage`; the REST `PATCH` could never succeed (no `UPDATE` grant) and errors were swallowed; memberships were browser-only | Atomic, idempotent `review_club_application` RPC |
| Memberships | `club_memberships` roster was `SELECT`-granted to `anon` (publicly readable); no student read policy; free-text `role` | Anon access revoked; owner-only RLS; one row per (club, user) enforced by a unique index; constrained `community_role` |
| Resumes | Anonymous users could upload anything to `club-resumes`; uploads used an application-id folder that the read policy never matched; the resume path was never saved on the application (a base64 copy lived in `localStorage`) | Authenticated uploads only into `applicants/<uid>/`; reviewers read via RLS; path saved server-side |
| Announcements | Admin "publish" only wrote to the browser cache | `publish_club_announcement` RPC with authorization |
| Clubs | The five club ids (`dev-club`, `ai-data-club`, `design-creative-club`, `cyber-cloud-club`, `innovation-club`) were only in front-end code, not seeded by any migration | Seeded with `ON CONFLICT DO NOTHING` (existing rows untouched, no duplicates) |
| Admin portal | Reachable by anyone from the clubs page | Rendered only for reviewers; the server enforces regardless |
| Tests | 29 source-text tests (`node --test`); ESLint only covers `.js/.jsx`; one pre-existing TypeScript error (`clubsService.ts`, `SkillProficiency` vs `'all'`) | Added behavioral DB tests, client logic tests; pre-existing error left untouched and reported |

## 2. Consequential decisions

**Supabase only (no NestJS / extra service).** Every requirement maps to an existing Supabase
capability: Postgres for durable state, authorization and rate limits; Realtime Broadcast for
delivery; Storage for files; one Edge Function for work that needs the service role (file
validation, cleanup). Adding a server would duplicate authorization logic and create a second place
for permissions to drift.

**All writes through `SECURITY DEFINER` RPCs; browsers have no `INSERT/UPDATE/DELETE` grants on any
community table.** Each RPC re-derives the caller from `auth.uid()`, checks membership, role,
sanctions, blocks, content limits and the shared rate limiter in one transaction. RLS `SELECT`
policies use the same permission functions as the RPCs (`can_read_channel`, `can_post_channel`,
`can_read_conversation`, …), so direct PostgREST reads cannot see more than the RPCs return.
Every definer function sets `search_path = ''`, uses fully-qualified names, and has `EXECUTE`
revoked from `public`/`anon` (internal helpers are revoked from `authenticated` too).

**Shared messaging primitive.** One `messages` table serves club channels and DMs (exactly one of
`channel_id` / `conversation_id` is set, enforced by a check constraint). One read/post
authorization entry point (`can_read_scope`, `can_post_*`) covers both, which keeps pagination,
idempotency, reactions, mentions, read state and attachments identical for channels and DMs. The
spec's `direct_conversation_members` table was folded into `direct_conversations(user_low,
user_high)` because a pair table with `user_low < user_high` and a unique constraint is the
simplest way to guarantee one canonical conversation per pair and no self-conversations.

**Server-originated Realtime only.** Clients never broadcast (no `INSERT` policy on
`realtime.messages`). Messages, edits, deletions, reactions and typing are emitted by the database
(`realtime.send`) after the write commits in the same transaction, so a client cannot impersonate a
saved message or another user's typing indicator. Typing therefore costs one throttled RPC per
3 seconds per typing user, which is acceptable at this scale.

**Revocable topics instead of trusting cached Realtime authorization.** Supabase evaluates
private-channel RLS when a socket joins and caches the result for the connection, so changing a
policy or removing a member does not disconnect an existing subscriber. Each channel/conversation
has a secret `topic_key`; topics are `ch:<uuid>:<key>`. Losing access (ban, membership ending,
demotion, private-channel removal, channel made private) rotates the key in the same transaction:
the old topic receives a content-free `rekey` notice and all later events go to the new topic,
which a revoked user can neither learn nor join. Details and tests: REALTIME.md.

**Presence without global presence.** Supabase Presence payloads are client-controlled, so identity
could be spoofed. Presence is a server-side heartbeat (`presence_heartbeat`) scoped to the channel a
user is viewing, read through `list_channel_presence` (last 75 s). There is no global presence.

**Unread counts by polling, mentions/DMs by personal topic.** Subscribing every user to every
channel would multiply fan-out by the number of channels. Users subscribe only to the open
conversation plus their personal `u:<uuid>` topic (mentions, DM activity, read-state sync across
tabs/devices, access changes). Channel unread counts refresh every 60 s, on focus and on personal
events.

**Usernames immutable for the first release.** Allowed by the spec; avoids cooldown and
previous-name reservation logic. Messages and mentions are keyed by UUID, so a future rename feature
would not break history.

**Avatars are a preset colour, not an uploaded image or URL.** Avoids tracking pixels and image
moderation for launch; can be extended later through the attachment pipeline.

**Attachments without a malware scanner.** Limited supported-file policy (PNG/JPEG/WebP/GIF/PDF,
≤ 5 MB), magic-byte verification, PDFs with active content rejected, files unreadable until the
Edge Function marks them ready, only short-lived signed URLs, images rendered via `<img>` and PDFs
downloaded. See OPERATIONS.md for how to add scanning later.

**Direct messages are not end-to-end encrypted.** They are protected by TLS in transit, Supabase
encryption at rest and participant-only authorization. The UI says so in each DM header.
