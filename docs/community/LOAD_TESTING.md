# Load testing

Two harnesses, measuring different tiers:

| Script | Tier | Where it runs | Status |
| --- | --- | --- | --- |
| `backend/supabase/tests/load/db-load.mjs` | Database: real SQL functions, RLS, rate limiter, idempotency, pagination, `realtime.send` enqueue, connection-pool contention | Any machine (embedded PostgreSQL 17) | **Run; results below** |
| `backend/supabase/tests/load/realtime-load.mjs` | End to end: Supabase Auth, PostgREST, private Realtime joins, WebSocket fan-out, delivery lag | Against a **staging** Supabase project | **Not run** — needs your project, test accounts and quotas |

## Database tier — measured results (28 Nov 2026)

**Infrastructure:** 2 vCPU Intel Xeon @ 2.10 GHz, 8 GiB RAM, single host running both PostgreSQL
17.12 (embedded, default settings, `max_connections=300`) and the Node 22 load generator. A shared
pool of **60** connections models PostgREST/Supavisor. Every call runs as `authenticated` with a JWT
claim, through RLS and the real RPCs. Each user's history starts with 200 seeded messages in
`#general`. Raw JSON: `backend/supabase/tests/load/results/`.

**Workload:** users join over a 10 s ramp (initial history load), then act every ~10 s on average for
20 s (35 % send, 45 % history page, 10 % typing, 10 % channel list; 30 % of sends followed by
`mark_read`). "Mixed" acts every ~5 s with 50 % sends. "Crowded" puts every user in one channel.

### Steady state (latency in ms, all operations succeeded)

| Users | Scenario | send/s | send p50 / p95 / p99 | history page p50 / p95 / p99 | other ops p95 | host CPU |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | distributed | 4.0 | 4.4 / 11.2 / 16.3 | 4.9 / 9.1 / 17.0 | ≤ 9 | 4 % |
| 100 | crowded (1 channel) | 4.0 | 4.3 / 8.4 / 12.6 | 4.8 / 7.9 / 13.1 | ≤ 8 | 4 % |
| 100 | mixed | 11.3 | 4.2 / 7.4 / 13.9 | 4.7 / 9.8 / 12.8 | ≤ 12 | 5 % |
| 500 | distributed | 18.6 | 3.8 / 7.6 / 13.1 | 4.5 / 8.9 / 11.7 | ≤ 9 | 13 % |
| 500 | crowded (1 channel) | 17.2 | 3.9 / 8.4 / 20.7 | 4.5 / 8.7 / 14.7 | ≤ 9 | 13 % |
| 500 | mixed | 51.1 | 3.6 / 8.1 / 12.3 | 4.4 / 9.7 / 19.7 | ≤ 9 | 18 % |
| 1,000 | distributed | 35.3 | 3.6 / 8.7 / 13.1 | 4.3 / 8.7 / 12.0 | ≤ 9 | 22 % |
| 1,000 | crowded (1 channel) | 34.4 | 3.6 / 7.9 / 12.1 | 4.3 / 8.9 / 12.8 | ≤ 9 | 20 % |
| 1,000 | mixed | 99.7 | 3.7 / 10.5 / 20.1 | 4.7 / 11.2 / 20.3 | ≤ 11 | 32 % |

Initial history load during the ramp: p95 8–11 ms at every size.

### Reconnect bursts (every user: topic lookup, join authorization, catch-up page of 100, unread summary)

| Users | Spread | topic p95 | join auth p95 | catch-up p95 | unread summary p95 | errors | host CPU |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | all within 0.2 s | 269 | 229 | 451 | 298 | 0 | 95 % |
| 100 | 5 s client jitter | 5.9 | 1.7 | 12.8 | 7.0 | 0 | 15 % |
| 500 | all within 0.2 s | 464 | 485 | 1,684 | 1,639 | 0 | 96 % |
| 500 | 5 s client jitter | 15.4 | 11.3 | 32.1 | 22.6 | 0 | 61 % |
| 1,000 | all within 0.2 s | 654 | 676 | 3,640 | 3,452 | 0 | 95 % |
| 1,000 | 5 s client jitter | 575 | 593 | 605 | 589 | 0 | 95 % |

The client spreads rejoins after a `rekey` over 5 s (`REKEY_JITTER_MS`), and backoff retries carry
jitter. A simultaneous reconnect of 1,000 clients saturates 2 vCPUs but completes without errors.
Larger compute or a wider jitter window would shorten that tail.

### Rate-limit enforcement

One client calling `send_message` in a tight loop for 30 s got exactly **12 accepted per 10 s
window** (48 accepted, 26,000+ rejected with `rate_limited`), with p95 under 7 ms for rejections, at
every population size. The limit lives in Postgres, so it holds across any number of API instances.

### Earlier run (kept for transparency)

The first run started every virtual user within 2 s. That produced p95s of 1.5–1.7 s at 1,000 users,
dominated by start-up queueing rather than steady-state cost. It led to two changes: the ramp-up in
the test, and the product changes above (5 s rekey jitter, and a single-pass `get_unread_summary`).

### Limitations of these numbers

* They measure the database tier only. There is no HTTP layer (PostgREST adds a few ms), no network
  RTT, no TLS, and no Realtime server. The load generator shares the 2 vCPUs.
* Supabase compute tiers differ (for example, Micro/Small have less RAM and shared CPU). Re-run
  `db-load.mjs` with `POOL` set to your plan's pooler size, or run it against a branch database.
* Fan-out, join rate and WebSocket delivery lag were **not** measured. Supabase's published limits
  apply: Free 200 connections, 100 msgs/s; Pro 500 connections, 500 msgs/s; Pro without spend cap or
  Team 10,000 connections, 2,500 msgs/s. A crowded channel with 1,000 live subscribers at 35 msgs/s
  is about 35,000 deliveries/s, far beyond those message quotas. Plan channel usage and quotas
  accordingly (OPERATIONS.md).
* No claim is made that 10,000 simultaneous users are supported.

## How to run

```bash
npm --prefix backend/supabase/tests install
cd backend/supabase/tests
USERS=100,500,1000 DURATION_S=20 RAMP_S=10 POOL=60 OUT=load/results/my-run.json node load/db-load.mjs
# subsets: SCENARIOS=distributed,crowded,reconnect,reconnect_jitter,mixed,ratelimit
```

End-to-end Realtime test on **staging** only (requires `LOAD_ACCOUNTS_FILE` with approved,
username-claimed test accounts; create them in staging with the dev fixtures approach or the
reviewer RPCs):

```bash
SUPABASE_URL=https://<staging>.supabase.co SUPABASE_ANON_KEY=<anon> LOAD_ACCOUNTS_FILE=accounts.json \
CONNECTIONS=100 SCENARIO=distributed DURATION_S=60 node load/realtime-load.mjs
# then CONNECTIONS=500 / 1000 within your plan's connection quota; SCENARIO=crowded|reconnect
```

It reports joins, join failures, send persistence p50/p95/p99, delivery lag p50/p95/p99, reconnect
time and rate-limited sends. Watch Dashboard → Reports → Realtime during the run.

## Launch measurements (28 Nov 2026)

- `npm run test:scale` (local): 1,000 users, 1,000 messages, results in `load/results/scale-2026-11-28.json`.
- `npm run load` with `USERS=100,500,1000`: `load/results/db-load-20261128-launch.json` (local database tier only).
- Hosted (staging only, not run): `SUPABASE_URL=… SUPABASE_ANON_KEY=… LOAD_ACCOUNTS_FILE=… npm run load:hosted-ladder` — distributed 25→400 sockets, busy channel (20 senders) and announcement fan-out at 100→400 sockets; prints deliveries, payload bytes and an estimate of billed Realtime messages to compare with the usage page. Stays within Pro's 500-connection cap.
