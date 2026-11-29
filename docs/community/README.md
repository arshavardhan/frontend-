# Teklozy Clubs Communication Platform

Discord-style club channels and direct messages for approved Teklozy club members, built on the
existing Supabase backend (Auth, PostgreSQL, Realtime, Storage, Edge Functions). No new auth system,
database or standalone server was introduced.

**User journey:** login → approved club membership → choose a unique username → club channels → conversation.

| Document | Contents |
| --- | --- |
| [SETUP.md](SETUP.md) | Local setup, deployment steps, environment variables, remaining external steps |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Audit findings, design decisions and their trade-offs |
| [API.md](API.md) | RPC contracts and Realtime event contracts |
| [PERMISSIONS.md](PERMISSIONS.md) | Permission matrix (who can do what, where it is enforced) |
| [REALTIME.md](REALTIME.md) | Private topics, revocation of already-connected subscribers, reconnect recovery |
| [MEMBERSHIP_RECONCILIATION.md](MEMBERSHIP_RECONCILIATION.md) | Linking legacy applications that have no user UUID |
| [OPERATIONS.md](OPERATIONS.md) | Capacity model, quotas, metrics, logs, retention, cleanup |
| [LOAD_TESTING.md](LOAD_TESTING.md) | Load-test scripts, measured results and limitations |
| [TESTING.md](TESTING.md) | How to run every test suite; verified results |

## Code map

| Area | Location |
| --- | --- |
| Migrations (incremental, additive) | `backend/supabase/migrations/202611280001…0007_*.sql` |
| Edge Functions | `backend/supabase/functions/finalize-attachment`, `cleanup-attachments`, `_shared/fileValidation.ts` |
| Dev-only fixtures | `backend/supabase/seed/dev_fixtures.sql` (guarded; never for production) |
| DB behavioral tests + load tests | `backend/supabase/tests/` |
| Auth client (single session owner) | `src/lib/supabase.ts` (official `@supabase/supabase-js`) |
| Server-backed clubs service | `src/lib/clubsService.ts`, `src/lib/storageService.ts` |
| Community client library | `src/lib/community/` (api, errors, messageStore, realtime, metrics, types) |
| Community UI | `src/components/community/` (route `#community`, code-split) |

## What "done" means here

An approved student can sign in, choose a unique username, open their club community, send a
persistent message to another authorized member, reconnect without losing history, and is prevented
from reading or joining conversations they do not belong to — including after a ban, membership
removal or private-channel removal while already connected. All of this is enforced in PostgreSQL
and covered by behavioral tests against a real PostgreSQL 17 server (see TESTING.md).

Deployment to your Supabase project and live multi-session verification require your credentials
and are listed as explicit remaining steps in SETUP.md. Nothing was deployed from this branch.
