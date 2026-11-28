# Scheduled privacy jobs

| Job | What | Schedule (suggested) |
| --- | --- | --- |
| `process-privacy-jobs` Edge Function | Executes due erasure requests (after the cancellation window), deletes their storage objects and auth users; runs retention (dry run unless `?retention=apply`) | Hourly for erasures; add `?retention=apply` once approved categories are reviewed |
| `cleanup-attachments` | Removes abandoned/removed attachment objects; `community_maintenance` | Every 15 min (existing) |

## Deploy

```bash
supabase functions deploy process-privacy-jobs --no-verify-jwt
supabase secrets set CRON_SECRET=<long random value>   # same secret as cleanup-attachments
```

Schedule with Supabase Cron (pg_cron + pg_net) or an external scheduler that sends header `x-cron-secret`. The function uses `SUPABASE_SERVICE_ROLE_KEY`, available only server-side.

## Monitoring

- Response `207` lists failures (`<reference>:<bucket>` or `:auth`); a human must retry. The job is idempotent for completed requests.
- Erasures blocked by a legal hold become `in_progress` with a requester-visible note; the privacy officer reviews them.
- `retention_runs` records each run's counts.

## Manual equivalent

```sql
select public.run_due_erasures(20);          -- service role
select public.run_retention(true);           -- dry run
```
