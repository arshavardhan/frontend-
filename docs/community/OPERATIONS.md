# Operations, capacity and observability

## Capacity dimensions (treated separately)

| Dimension | Launch (≈1,000 members) | Growth target (10,000 registered) | Main lever |
| --- | --- | --- | --- |
| Registered users | 1,000 | 10,000 | Postgres rows; indexes on `(student_id, club_id)`, `(username)` — negligible at this size |
| Concurrent sockets | assume 10–30 % online at peak → 100–300 | 1,000–3,000 | Supabase Realtime **concurrent connection quota** (one socket per tab; each socket carries ≤ 2 channels: the open conversation and the personal topic) |
| Active senders | a few % of online users | — | `message_send` limit 12 / 10 s / user; DB insert cost |
| Message fan-out | messages/s × subscribers of that channel | — | Realtime **messages/s quota** and broadcast payload size (≤ ~5 KB per message) |
| Channel joins | normal + reconnect bursts (topic rotation, deploys, network blips) | — | Realtime **joins/s quota**, `get_realtime_topic` + join RLS cost |

## Supabase quotas to check before launch

From the Supabase Realtime limits page (checked 28 Nov 2026; re-check, they change):
Free: 200 concurrent connections, 100 messages/s, 100 joins/s. Pro: 500 connections,
500 messages/s, 500 joins/s. Pro with spend cap off / Team: 10,000 connections, 2,500 messages/s,
2,500 joins/s. Broadcast payload limit 256 KB (Free) / 3,000 KB (Pro+).

What this means:

* **Free plan is not sufficient** beyond ~200 simultaneous tabs.
* **Pro (with spend cap)** covers launch if peak simultaneous tabs stay under 500.
* Growth toward thousands of simultaneous users needs Pro without spend cap or Team, plus a staging
  load test (`load/realtime-load.mjs`). **This branch makes no claim that 10,000 simultaneous users
  are supported** — that has not been measured against Supabase infrastructure.
* Fan-out counts per delivered message. A message in a channel with 1,000 live subscribers is
  ~1,000 deliveries. Keep announcement-style broadcasts in read-only channels and watch the
  Realtime report "messages per second". The design already avoids per-channel subscriptions for
  unopened channels and global presence, which are the usual multipliers.
* No plan or subscription changes were made.

## Built-in controls

* Bounded pages (history ≤ 100, default 50; by-ids ≤ 100; member lists ≤ 100; search ≤ 50;
  profiles ≤ 200; unread counts capped at 100).
* Rate limits (`public.rate_limit_policies`, shared Postgres counters, enforced inside RPCs so
  direct PostgREST calls cannot bypass them):

| Action | Limit |
| --- | --- |
| message_send | 12 / 10 s |
| message_edit / message_delete | 30 / min |
| reaction | 30 / 30 s |
| typing | 1 / 3 s (silently dropped) |
| presence | 4 / min (silently dropped) |
| search | 10 / min |
| username_check | 30 / min · username_claim 10 / h |
| user_lookup | 30 / min · dm_request 20 / h · block 30 / h |
| upload | 10 / 10 min |
| report | 10 / h · moderation 60 / min · channel_manage 30 / min |
| submit_application | 5 / h · review_application 120 / min |

  Tune with `update public.rate_limit_policies set max_count = … where action = '…';` (takes effect
  immediately). Counters older than a day are pruned by `community_maintenance()`.

## Metrics

Client-side (aggregated per minute, sent through `report_client_metrics`, stored in
`community_client_metrics`, no message bodies/tokens/URLs):

* message persistence latency (send RPC round-trip) p50/p95
* delivery lag (receive time − server `created_at`) p50/p95 — includes client clock skew
* Realtime disconnects and join failures
* authorization failures and rate-limited calls seen by clients
* messages recovered by reconnect catch-up

Staff can read a 24 h roll-up with `select public.community_health_summary(24);`. Server-side
signals: Supabase Dashboard → Reports (API, Database, Realtime: connections, messages/s, join
RLS execution time) and Logs (Postgres, Edge Functions).

## Logs and error monitoring

* `src/lib/community/metrics.ts` → `logEvent()` writes structured lines and redacts keys matching
  token/authorization/content/body/email/password/apikey/signed. Message bodies are never logged.
* Hook a tracker with `setMonitoringHook((e) => Sentry.captureMessage(e.message, { extra: e.context }))`
  in `src/main.jsx`; warnings and errors are forwarded with the same redaction.
* Edge Functions log JSON lines without tokens or file contents.

## Retention

| Data | Retention |
| --- | --- |
| Messages | Indefinite (tombstones keep `id`, timestamps, author for thread integrity; content cleared on delete). Adopt a policy before launch if required (e.g. purge tombstones after 90 days). |
| Message reports, moderation actions, membership audit | Indefinite (evidence) |
| Attachments | Deleted with the message (marked `removed`); abandoned uploads (not attached within 24 h) and rejected files are deleted from Storage by `cleanup-attachments` |
| Presence rows | pruned after 10 min |
| Rate-limit counters | pruned after 1 day |
| Client metrics | pruned after 30 days |

## Adding malware scanning later

Keep the `pending → ready` gate. Replace the body of `finalize-attachment` to stream the object to
your scanner (e.g. ClamAV service, VirusTotal for business) and call `mark_attachment_processed`
only after a clean verdict; then the supported-type list can be widened.
