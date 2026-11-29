# Setup and deployment

## Environment variables

Frontend (`.env`, see `.env.example`) — public values only:

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon / publishable key>
```

Never put the service-role key in any `VITE_` variable or frontend file. It is read only by the
Edge Functions from their runtime environment (`SUPABASE_SERVICE_ROLE_KEY` is injected by
Supabase automatically). Edge Function secrets you set yourself:

| Secret | Used by | Value |
| --- | --- | --- |
| `CRON_SECRET` | `cleanup-attachments` | long random string |
| `ALLOWED_ORIGIN` (optional) | `finalize-attachment` CORS | your site origin, e.g. `https://teklozy.com` |

## Local development

```bash
npm install
cp .env.example .env            # fill in your project URL and anon key
npm run dev                     # site; community at http://localhost:5173/#community
```

Run the test suites (see TESTING.md):

```bash
npm test                                        # existing + client-logic tests
npm --prefix backend/supabase/tests install     # once; downloads an embedded PostgreSQL 17
npm --prefix backend/supabase/tests test        # behavioral DB tests (no Supabase project needed)
```

Optional full local stack with the Supabase CLI (requires Docker). The repository keeps Supabase
files under `backend/supabase/`, so pass `--workdir backend`; run `supabase init --workdir backend`
once to create `config.toml` (it does not touch existing migrations):

```bash
supabase start --workdir backend          # uses backend/supabase/migrations
supabase functions serve --workdir backend
```

Dev-only fixtures: sign up `dev.student1@example.test`, `dev.student2@example.test` and
`dev.moderator@example.test` in your local stack, then:

```sql
set app.teklozy_dev_fixtures = 'enable';
\i backend/supabase/seed/dev_fixtures.sql
```

The script refuses to run without that setting and creates no auth users or fake counts.

## Deploying to your Supabase project (remaining external steps)

These steps need your project credentials and were **not** performed from this branch.

1. **Back up** the database (Dashboard → Database → Backups) before applying migrations.
2. **Check for duplicate memberships** that would block the new unique index:
   ```sql
   select club_id, student_id, count(*) from public.club_memberships
   where student_id is not null group by 1, 2 having count(*) > 1;
   ```
   Resolve any rows (keep one per club/user) before step 3.
3. **Apply migrations** in order (`202611280001` … `202611280007`):
   `supabase db push --workdir backend` (linked project) or paste each file into the SQL editor.
   Earlier migrations are unchanged.
4. **Deploy Edge Functions**:
   ```bash
   supabase functions deploy finalize-attachment --workdir backend
   supabase functions deploy cleanup-attachments --workdir backend --no-verify-jwt
   supabase secrets set CRON_SECRET=<random> ALLOWED_ORIGIN=https://<your-site> --workdir backend
   ```
5. **Realtime**: Dashboard → Realtime → Settings → disable "Allow public access" so only private
   channels are accepted. Confirm `realtime.messages` shows the policy "teklozy community receive".
6. **Schedule cleanup**: enable `pg_cron` + `pg_net` (Dashboard → Database → Extensions) and schedule
   the cleanup function every 15 minutes (`community_maintenance` is scheduled automatically by
   migration 0007 when `pg_cron` was already enabled; otherwise run it from the same job):
   ```sql
   select cron.schedule('teklozy-attachment-cleanup', '*/15 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/cleanup-attachments',
       headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>')
     ) $$);
   ```
7. **Grant reviewers / staff**: management accounts already map to all platform permissions.
   Make a student the owner of their club (optional):
   `update public.club_memberships set community_role = 'owner' where club_id = 'dev-club' and student_id = '<uuid>';`
   Grant a non-management reviewer:
   `insert into public.platform_user_permissions (user_id, permission) values ('<uuid>', 'review_applications');`
8. **Reconcile legacy applications** without a user UUID (see MEMBERSHIP_RECONCILIATION.md).
9. **Auth settings**: keep e-mail confirmation on; set the Site URL and redirect URLs
   (`/login`) for OAuth and password recovery.
10. **Live verification** with three real accounts (two members of one club, one moderator) in
    separate browsers:
    * both members choose usernames; a third account without approval cannot open the community;
    * member A sends in `#general`; member B receives it live; B goes offline, A sends two more,
      B reconnects and sees both without duplicates;
    * moderator times out B → B's composer is disabled and `send_message` fails server-side;
    * moderator removes B from a private channel / bans B while B has it open → B's view switches
      to "access removed" and B receives no further events;
    * A and B exchange a DM request, accept, then A blocks B → B can no longer send;
    * attach a PNG and a PDF; confirm a non-member cannot open the signed URL path.
11. **Load test on staging** (not production) with `backend/supabase/tests/load/realtime-load.mjs`
    at 100/500/1000 connections, within your plan's Realtime quotas (LOAD_TESTING.md).

## Rollback

All new objects are additive. To disable the community quickly without dropping data, revoke
execute on the community RPCs from `authenticated` (or remove the `#community` route). Do not
revert migration 0001's policy changes without replacing them: the old policies allowed anonymous
application inserts and public roster reads.
