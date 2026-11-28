# Launch deployment (Supabase Pro, one production project)

Branch `community-launch` (built on `privacy-compliance` → `clubs-communication`). **Nothing here has been run against Supabase**: the connected account cannot reach the intended project (`deiolxdlftpdulnlpero`). Every step below needs someone with access to that project.

## 0. Pre-flight (local, no cost)

```bash
cd backend/supabase/tests && npm install
npm test                 # 102 local database tests incl. rollback
npm run test:scale       # 1,000 users / 1,000 messages
cd ../../.. && npm ci && npm test && npx tsc --noEmit -p . && npx eslint src test && npx vite build
```

## 1. Before applying migrations to production

1. Confirm the project ref and that you are an Owner/Admin. Take a manual backup (Database → Backups) and note its time.
2. Audit club places on the **current** data (read-only):
   ```sql
   select student_id, count(*) from public.club_memberships where status = 'Active' and student_id is not null group by 1 having count(*) > 2;
   ```
   Users above the limit are **not** changed by the migration; they are recorded in `club_place_audit` and simply cannot take new places. Remediation is a human decision (contact them; they leave a club themselves).
3. Check for duplicate (club, user) rows — the 0001 unique index requires none (see `MEMBERSHIP_RECONCILIATION.md`).

## 2. Apply

```bash
supabase link --project-ref <ref>
supabase db diff --linked            # review: expect migrations 0001–0011 not yet applied
supabase db push                     # applies pending migrations in order
```

Then in the SQL editor:

```sql
select * from public.club_place_audit order by audited_at desc;   -- remediation report
select key, value from public.platform_settings;                   -- club_places.limit = 2, channel_typing = false
```

Deploy functions and secrets (values are never printed or committed):

```bash
supabase functions deploy finalize-attachment
supabase functions deploy cleanup-attachments --no-verify-jwt
supabase functions deploy process-privacy-jobs --no-verify-jwt
supabase secrets set CRON_SECRET=<random 32+ bytes>
```

Schedule `cleanup-attachments` (every 15 min) and `process-privacy-jobs` (every 15 min) with Supabase Cron + pg_net or an external scheduler sending `x-cron-secret`.

Realtime: in Project Settings → Realtime, if the project offers an "Allow public access" (public channels) toggle, turn it off so only private channels authorised by `realtime.messages` RLS work. The app never uses public channels. Storage: confirm buckets `club-resumes` and `community-attachments` are private with 5 MB limits.

Frontend (Vercel): set only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable). Never a service-role key. Deploy, then smoke-test the journey with two real staff-approved accounts: sign in → username → apply (see "1 of 2 club places used") → approve → open club → chat + Announcements → leave club (access disappears within seconds).

## 3. Rollback

| Layer | How |
| --- | --- |
| Frontend | Redeploy the previous Vercel deployment (instant) **first** |
| Migration 0011 | Run `backend/supabase/rollback/202611280011_down.sql` (tested locally by `rollback.test.mjs`). Data is kept; members-only announcements stay hidden; the restored old publish function copies new announcements to the public catalog, so pause publishing while rolled back |
| Earlier migrations | No automated down scripts. Restore the backup taken in step 1 (then follow `docs/privacy/runbooks/BACKUP_RESTORE.md` to re-apply erasures) |
| Edge Functions | `supabase functions deploy <name>` from the previous commit |

## 4. External blockers (need people, access or money)

1. **Access** to the production project and Vercel for whoever deploys (the connected Supabase account reaches a different project and its database rejects the connector's credentials).
2. **Spend-cap decision**: keep it on (hard 500 simultaneous connections) or turn it off before events expecting > 400 open tabs.
3. **Staging** for hosted load tests: a separate Pro project (+$10/month compute) or Supabase branching (paid). Not created — needs approval.
4. Privacy/legal launch blockers remain as listed in `docs/privacy/OPERATOR_REQUEST.md` (eligibility policy, reviewed policies, officers). Until the eligibility policy and reviewed policies exist, applications and username onboarding are refused by design.
5. Test accounts for hosted load tests must be created in **staging only** (`LOAD_TESTING.md`); never seed fake users into production.
