# Launch cost model — Supabase Pro

Prepared 28 Nov 2026. Prices and limits were read from Supabase's official pages on that date (table below). Behaviour figures come from **local** measurements (embedded PostgreSQL 17, mocked Realtime client in the browser tests); recipient-delivery counts are **derived** from the measured number of database emits and the subscription policy, not measured on Supabase. Re-check against the Supabase usage page after the first week (see "Validate in production").

## 1. Verified plan facts (sources checked 28 Nov 2026)

| Item | Pro plan | Source (page updated) |
| --- | --- | --- |
| Base price | From $25/month per org; first project included | supabase.com/pricing |
| Compute | $10/month compute credits ≈ one **Micro** instance (shared CPU, 1 GB RAM, 60 direct / 200 pooler connections). Small ≈ $15, Medium ≈ $60, Large ≈ $110 per month | pricing; docs/guides/platform/compute-and-disk (25 Nov 2026) |
| Realtime peak connections | 500 included, then **$10 per 1,000** (package, rounded up). Every WebSocket counts, incl. server clients | pricing; manage-your-usage/realtime-peak-connections (18 Nov 2026) |
| Realtime messages | 5 million/month included, then **$2.50 per million** (package, rounded up) | pricing; manage-your-usage/realtime-messages (18 Nov 2026) |
| What counts as a Realtime message | Broadcast = **1 sent + 1 per receiving client**; database changes = 1 per listening client; Presence billable; heartbeats/joins not mentioned | realtime-messages (18 Nov 2026) |
| Realtime rate limits | **Pro (spend cap on): 500 concurrent connections, 500 messages/s, 500 joins/s**, 100 channels/connection. Pro without spend cap: 10,000 / 2,500 / 2,500 | docs/guides/realtime/limits (29 Oct 2026) |
| Egress | 250 GB included, then $0.09/GB (cached 250 GB, then $0.03/GB) | pricing |
| Database disk | 8 GB per project, then $0.125/GB | pricing |
| File storage | 100 GB, then $0.0213/GB | pricing |
| Edge Function invocations | 2 million, then $2 per million | pricing |
| Monthly active users | 100,000, then $0.00325/MAU | pricing |
| Logs / backups | 7-day log retention; daily backups kept 7 days; PITR $100/month per 7 days | pricing |
| Spend cap | **On by default.** Covers disk, egress, functions, logs, MAU, **Realtime messages and peak connections**, storage. **Not covered:** compute, branching/read-replica compute, custom domain, extra IOPS/throughput, IPv4, log drains, MFA phone, PITR. When a capped item is exhausted, "further usage … is disallowed until the next billing cycle" | docs/guides/platform/cost-control (27 May 2026) |
| Usage alerts | The cost-control page describes **no** usage/billing alerts; it points to the organisation usage page and the "Upcoming invoice" estimate | cost-control |

**Consequence:** with the spend cap on, Pro accepts at most **500 simultaneous Realtime connections**. 1,000 simultaneous connections are **not** available on a default Pro project; they need the spend cap off (billed per 1,000) or a higher plan. Registered accounts are not connections: only open browser tabs/devices are.

## 2. What the app sends (measured locally)

| Action | Database writes | Realtime emits (database → topic) | Who receives |
| --- | --- | --- | --- |
| Chat message | 1 message row (+ rate-limit counter, mentions) | **1** `message_created` to the channel topic | Sockets with that channel **open** |
| DM | as above + conversation timestamp | 1 to the conversation + 1 `dm_activity` to the other person's personal topic | 2 people's open sockets |
| Reaction | 1 row | 1 to the open-channel topic | Viewers of that channel |
| Read marker (chat) | 1 upsert, debounced ≥ 1.2 s, only when visible and at bottom | 1 to the reader's **own** personal topic | Reader's other devices |
| Typing | none | **0 in channels** (disabled by default); in DMs ≤ 1 per 4 s, 6 s expiry | DM partner |
| Announcement | **1 row** (dedup by request id) | **1** content-free `feed_changed` to the club's feed topic | Sockets with that club's **announcement page open and visible** |
| Announcement read | ≤ 1 upsert per user per club (newest position), debounced 1.5 s | none | — |
| Badges (unread counts) | none | none — one `get_badges` call every 2 min while visible, on focus, and on personal hints | — |
| Leaving / access loss | status update | 1 `rekey` per topic of that club + 1 to the user (topics rotate so open sockets stop receiving) | Current viewers of that club re-join after 0–5 s jitter |

Measured at **1,000 users / 1,000 messages** (`backend/supabase/tests/load/results/scale-2026-11-28.json`): 1,000 sends → exactly **1,000** Realtime emits, all `message_created`, 0 errors; persisted-message latency p50 57 ms / p95 95 ms / p99 169 ms at 25 concurrent senders (local, no network); 892 bytes of table+index storage per message; 50-message history page ≈ 22.5 KB and 6 ms (p50); badge call ≈ 1.5 KB; announcement feed page (1 item) 428 bytes. One announcement to a 400-member club → **1** emit and **1** stored row.

Browser subscription behaviour (mocked Supabase, `test/ui/smoke.py`, 25/25 pass): a member reading chat holds **2** channel joins on **one** WebSocket (personal topic + open conversation), never an announcement topic; the feed topic is joined only while the announcement page is open and the tab visible and is left ~1.5 s after leaving or hiding; no topic is joined twice; one read-marker write after viewing.

## 3. Formula

```
Realtime messages ≈ Σ over emits (1 sent + subscribed recipient sockets for that topic at that moment)
Peak connections  = max over time of open browser tabs/devices with the app open (1 WebSocket each)
```

Assumptions used below (change them in the table as real data arrives): **1.3 sockets per connected user** (phone + laptop/tabs); clubs have ~400 members each (1,000 users × 2 clubs ÷ 5); 35 chat channels (5 clubs × 7); a 30-day month.

## 4. Scenarios

| # | Scenario | Assumptions | Optimised (this build) | "Subscribe everyone to everything" | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | One announcement viewed by 1,000 members across a day | 2 % of members have the feed open at publish time (20 users → 26 sockets) | **≈ 27 Realtime messages**; 1,000 fetches × ~0.5–8 KB ≈ **≤ 8 MB egress**; ≤ 1,000 read-marker upserts; 1 stored row | 1 + 1,300 sockets if every online member is subscribed to every feed (only connected sockets are billed); an inbox model would also write 1,000 rows | Offline members see it on their next visit. No e-mail/push sent. |
| 2 | One announcement with 1,000 members subscribed simultaneously | 1,000 users × 1.3 = 1,300 sockets on the feed | **1,301 messages** (+ 1,300 bounded re-fetches ≈ 1–10 MB) — fan-out cannot be avoided once that many sockets are listening | Same deliveries, plus delivery to members not looking at announcements | **Needs > 500 connections → refused with spend cap on.** Spend cap off: peak 1,300 → 1 package = **$10/month** |
| 3 | Ordinary chat spread across clubs | 1,000 messages/day; peak 150 users online (≈ 5.6 viewing sockets per channel); 3,000 read marks, 300 reactions, 100 mentions per day | ≈ 15.7k/day → **≈ 0.47 M/month** (9 % of quota) | Each message to all online members of the club (≈ 60 users × 1.3 = 78 sockets): ≈ 79k/day for messages alone, ≈ **2.4 M+/month**, ≈ 7 M+ with channel typing on | Unread badges for closed channels lag ≤ 2 min (stated in the sidebar) |
| 4 | A busy shared channel | 300 sockets in one channel, 500 messages/day there | 500 × 301 ≈ 150k/day → **≈ 4.5 M/month** from this channel alone | Same (they are all viewing it) | Bursts: 1 msg/s → ~300 deliveries/s; **≥ 2 msg/s exceeds Pro's 500 msg/s cap → Realtime disconnects clients (`tenant_events`)** until throughput drops. 1,000 msgs/day → 9 M/month → 4 packages = **$10** over quota |
| 5 | Growth to 10,000 registered accounts | 8 % peak online = 800 users → 1,040 sockets; chat ×10 of scenario 3 | ≈ 4.7 M/month for spread chat (+ busy channels); **peak 1,040 sockets > 500** | ≈ 24 M+/month | Requires spend cap off (or Team): +$10 per 1,000 peak connections; messages +$2.50 per million over 5 M |

Egress and storage stay far inside quota at these sizes: e.g. 1,000 daily users × 20 history pages × 22.5 KB ≈ 13.5 GB/month (of 250 GB); 10,000 messages/day ≈ 9 MB/day of database disk (8 GB lasts years). Attachments: ≤ 5 MB each, private bucket, images download only when tapped.

## 5. Expected monthly bill (USD, before tax)

| Stage | Assumptions | Estimate |
| --- | --- | --- |
| Launch: ~1,000 registered, peak ≤ ~300 sockets, spread chat | Spend cap **on**, Micro compute | **$25** (compute covered by the $10 credit; no overages) |
| Launch + optional PITR | 7-day point-in-time recovery | $125 (PITR is **not** stopped by the spend cap) |
| Busy launch event: 1,000 people watching one feed/channel at once | Spend cap **off** | $25 + $10 (connections) + $0–10 (messages) ≈ **$35–45** |
| 10,000 registered, ~800 peak online | Spend cap off, Small compute | $25 + $5 (Small minus credit) + $10 + $0–5 ≈ **$40–45**; Medium compute instead ≈ **$85–90** |

## 6. Spend controls — what stops spending and what only informs

| Control | Type | Where | Status |
| --- | --- | --- | --- |
| Supabase **spend cap** | **Stops** usage of covered items (incl. Realtime connections > 500, messages > 5 M) until next cycle; does not cover compute/PITR/custom domain/IPv4/log drains | Org billing settings | Default on; **not changed by us** (no dashboard access) |
| Usage page + "Upcoming invoice" | Informational only | Org → Usage / Billing | Check weekly; Supabase documents no automatic usage alerts |
| App rate limits (`rate_limit_policies`) | **Stops** abusive volume at the database (sends, announcements 20/h/user, typing 1 per 3 s, read marks) | Database | Deployed with migrations |
| Channel typing off (`platform_settings.community_features`) | Reduces fan-out | Database | Off by default |
| Attachment limits | **Stops** oversize/unknown files: 5 MB, PNG/JPEG/WebP/GIF/PDF, private bucket | Storage bucket config | In migrations |
| Message/announcement length | 4,000 / 2,000 characters | Database | Enforced |

There is no universal hard billing cap: compute and opted-in add-ons bill regardless of the spend cap.

## 7. Upgrade and redesign triggers

| Signal (Supabase usage / logs) | Action |
| --- | --- |
| Realtime peak connections > **400** (80 % of the capped 500) | Decide: turn spend cap off (pay $10/1,000) or move to a higher plan before an event |
| Realtime messages/s peaks > **350**, or any `tenant_events` disconnects | Add slow-mode/per-channel rate limits, move broadcast content to announcements, split busy channels |
| Realtime messages > **4 M/month** | Review busiest channels; keep channel typing off |
| Database CPU > **70 %** sustained, RPC p95 > **250 ms**, or pooler clients near **200** | Micro → Small (2 GB) → Medium (4 GB) compute |
| Disk > **6 GB** | Review retention, then add disk |
| Realtime spend > **~$200/month**, > 10,000 concurrent sockets, or a data-residency requirement Supabase cannot meet | Consider moving Realtime/hosting (e.g. AWS) — see boundaries below |

**Service boundaries kept for a later move:** all authorisation and business rules are SQL functions (portable to any PostgreSQL); every Realtime send goes through one function, `public.emit_realtime(topic, event, payload)`, and every browser subscription through `src/lib/community/subscriptions.ts` — the two places to swap for another broker; files go through `storageService.ts` / signed-URL RPCs; jobs are HTTP Edge Functions with no Supabase-only logic beyond the client library.

## 8. Validate in production (first week)

1. Supabase usage page: Realtime messages/day and peak connections vs the scenario-3 estimate.
2. `community_client_metrics` (aggregate, no user ids): send latency, reconnects, join failures.
3. Run `backend/supabase/tests/load/run-hosted-ladder.sh` against a **staging** project (never production) to measure real delivery latency and billed messages at 25→400 sockets; update the assumptions table.
