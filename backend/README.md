# Teklozy backend (Supabase)

The working backend for this landing site is **Supabase Auth + PostgREST + PostgreSQL**.

- `supabase/migrations/`: SQL schema, policies and triggers to apply to your Supabase project.
- `BACKEND_SETUP.md`: step-by-step configuration, OAuth, SMTP, and production checks.
- The frontend calls Supabase through `src/lib/supabase.ts` (browser integration, not a backend server).

This is not a standalone Node/Express server. Deploying the frontend alone does not provision the backend.
You must apply the SQL migration and configure your own Supabase project and `.env` values.
No real credentials are bundled.

## Clubs Communication Platform

Migrations `202611280001`–`202611280007` add server-authoritative club membership and the
community chat platform. Edge Functions live in `supabase/functions/`. Behavioral database tests
and load tests live in `supabase/tests/` (`npm --prefix backend/supabase/tests test`).
Start with [docs/community/README.md](../docs/community/README.md) and
[docs/community/SETUP.md](../docs/community/SETUP.md).
