# Testing

## Suites

| Suite | Command | What it proves |
| --- | --- | --- |
| Existing + client logic | `npm test` | Original 29 source-text tests (2 updated, see below) plus behavioral tests of the client message store (dedup, ordering at equal timestamps, catch-up after missed events, stale events cannot undo edits/deletes, optimistic send reconciliation by `client_request_id`), error classification, metric percentiles |
| Database behavior | `npm --prefix backend/supabase/tests test` | Applies **all** migrations to a throwaway PostgreSQL 17 server with Supabase-equivalent roles, default grants, `auth`/`storage`/`realtime` stand-ins, then exercises RLS and RPCs as real users, including true concurrency over separate connections |
| Attachment validation | (included above) `file_validation.test.mjs` | Magic-byte detection, type spoofing, size limits, PDF active-content rejection (runs the Edge Function's shared validator) |
| DB load | `node backend/supabase/tests/load/db-load.mjs` | See LOAD_TESTING.md |
| Realtime load (staging) | `node backend/supabase/tests/load/realtime-load.mjs` | See LOAD_TESTING.md — requires a staging project |

Type check: `npx -p typescript@5.9 tsc --noEmit -p .` · Lint: `npm run lint` · Build: `npm run build`.

## Results on this branch (28 Nov 2026)

| Check | Result |
| --- | --- |
| `npm test` | 36 / 36 pass (29 existing + 7 new) |
| DB behavioral suite | 54 / 54 pass |
| `npm run lint` | clean (note: the ESLint config only covers `.js/.jsx`, a pre-existing setting) |
| TypeScript | 1 error — **pre-existing on `main`** (`src/lib/clubsService.ts`, `SkillProficiency` compared with `'all'` in `filterApplicants`); no new errors |
| `npm run build` | succeeds; main bundle 749.3 kB (219.2 kB gzip) vs 729.5 kB (212.3 kB gzip) on `main` (+supabase-js); community UI is a separate lazy chunk of 80.2 kB (22.9 kB gzip) |

Two existing tests asserted that IDs were generated in browser code (`TK-CLB-2026-${rand}`,
`generateMembershipId`). That behavior intentionally moved into the database; the tests now assert
the server-side generation and the atomic approval RPC instead.

## Behavioral coverage (DB suite)

| Requirement | Test |
| --- | --- |
| Concurrent case-insensitive username claims | 12 users race `Neo_Coder`/`NEO_CODER`/… → exactly one wins, others get `username_taken` |
| Username and private-profile isolation | other users' `profiles`/applications invisible; community profile exposes 4 public columns only; non-members and anon cannot enumerate |
| Atomic and repeated approval | 8 concurrent approvals → 1 membership, 1 status change, same membership id |
| Unauthorized membership or role changes | direct `UPDATE`/`INSERT` on applications, memberships, profiles denied; non-reviewers and other-club owners cannot review; owner cannot grant owner or change own role; moderators cannot set roles |
| Cross-club and private-channel access | history, send, channel list, topic lookup, search and direct selects all denied; private channel requires membership |
| Sender impersonation | direct inserts with another `author_id` denied; client broadcasts to `realtime.messages` denied; author always `auth.uid()` |
| Duplicate sends and retries | 6 sequential + 8 concurrent retries → one row; reused key with different content rejected; same key by another sender allowed |
| Pagination boundaries and equal timestamps | 25 rows with identical `created_at`, pages of 7 → 4 pages, no gaps/duplicates, id tie-break; forward catch-up from mid-cursor exact; page size capped at 100 |
| Reconnect recovery and event dedup | client store tests (see above) + forward catch-up query |
| Read-state monotonicity | older `mark_read` cannot move the marker back; unread counts drop to 0 |
| Author-only edits | non-author edit denied; `edited_at` set; deleted messages cannot be edited |
| Moderator permissions and timeouts | timeout blocks send, reaction, typing, upload but not reading; expires; rank checks; reasons required; audit rows written; report queue restricted |
| Access revocation for connected users | ban, membership end and private-channel removal: old topic gets `rekey`, new topic unobtainable and unjoinable, later messages only on the new topic |
| DM isolation and blocking | non-participants denied on every path; one canonical pair under concurrency; no self-DMs; request/accept flow; blocks stop send, react, typing, requests, lookup and mention notifications; history stays readable |
| Private attachments | uploads only to own pending path; pending files unreadable and unattachable; only service role can mark processed; others' uploads unattachable; readable only by those who can read the message; deleting the message revokes access; abandoned uploads listed for cleanup |
| Resume storage, announcements, rate limits | applicant-only folder; reviewer reads; spoofed resume path dropped; announcements require reviewer; send limit exactly 12/10 s under concurrency; submission and username-check limits |

## UI verification

Live verification with two member sessions and a moderator session against a real Supabase
project was **not** possible here (no project credentials; no Docker daemon for a local stack).
It is the last item in SETUP.md's deployment checklist.

What was run instead: the production build was driven in four separate headless Chromium sessions
(member A desktop, member B mobile, moderator, non-member) against an **emulated** Supabase (REST
RPC responses and the Realtime Phoenix WebSocket protocol were mocked in the test process). 14 / 14
checks passed: non-member gate; username availability (taken/available); onboarding into
`#general`; Realtime status "Live"; A's message delivered live to B with `<script>` rendered as
text; dropped-network send shows "Not sent" with Retry and the retry (same `client_request_id`)
delivers exactly once; moderator timeout via the Moderation panel; timed-out member sees a disabled
composer; no uncaught page errors in any session. This catches UI/runtime defects but says nothing
about the real backend; the database behavior is covered by the DB suite above.

## Launch suites

| File | Kind | Covers |
| --- | --- | --- |
| `backend/supabase/tests/launch.test.mjs` | local DB | third place refused; 4 concurrent applications → 1 succeeds; concurrent duplicate submissions → 1 row; concurrent approvals/reactivations; import guard; withdraw/leave release places; live revocation on leave (old topics refused, `rekey` sent); last-owner guard; audit without deletion; announcement dedup, single content-free emit, membership-authorised reads, cursor pagination with ties, monotonic read state, deletion; channel typing off; one emit per chat message |
| `backend/supabase/tests/scale.test.mjs` | local DB, slow | 1,000 users / 1,000 messages, two-club invariant, busy channel pagination, badge and feed latency, index use |
| `backend/supabase/tests/rollback.test.mjs` | local DB | migration 0011 down script |
| `test/communityRealtime.test.mjs` | unit (fake client) | shared subscriptions, StrictMode grace, teardown, refresh coalescing, read-marker batching, subscription scope |
| `test/ui/smoke.py` | **mocked** Supabase, real build in Chromium | journey + subscription lifecycle (no feed topic while chatting, no duplicate joins, feed only while open/visible, single read marker) |
