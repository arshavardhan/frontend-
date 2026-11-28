# Scheduled privacy jobs

`process-privacy-jobs` (Edge Function, service role) runs these steps; each is idempotent and safe when two invocations overlap (row claims use `FOR UPDATE SKIP LOCKED` with 5-minute leases; failures stay queued):

| Step | Database function | Effect |
| --- | --- | --- |
| 1 | `run_due_erasures` | Erases due accounts in the database → request `awaiting_external` (or `on_hold` under a legal hold; unheld scopes are still erased) |
| 2 | `claim_storage_deletions` / `complete_storage_deletions` | Deletes queued Storage objects (résumés, attachments, expired evidence); retries up to 20 times; objects of users under a hold are skipped |
| 3 | `list_erasures_awaiting_external` → Auth delete → `complete_erasure` | Request becomes `completed` only when the storage queue for that user is empty **and** the Auth user is gone |
| 4 | `escalate_overdue_grievances` | Escalates overdue / unassigned-urgent cases once; queues a reference-only staff alert |
| 5 | `claim_notifications` / `complete_notification` | Delivers reference-only notices through `NOTIFY_WEBHOOK_URL`; without one, attempts are recorded as `no_delivery_channel`, retried with exponential backoff, then marked `failed` and shown in the desk |
| 6 | `run_retention_all` | Approved categories only; dry run unless invoked with `?retention=apply` |

## Deploy (requires authorization — not done)

```bash
supabase link --project-ref <production ref>
supabase db push                                    # migrations 0008–0010 (review first: supabase db diff)
supabase functions deploy process-privacy-jobs --no-verify-jwt
supabase secrets set CRON_SECRET=<random 32+ bytes>  # never commit or print
# optional, once a provider is chosen:
supabase secrets set NOTIFY_WEBHOOK_URL=<https endpoint> NOTIFY_WEBHOOK_SECRET=<secret> STAFF_ALERT_ADDRESS=<team inbox>
```

Schedule (Supabase Cron with pg_net, or an external scheduler) every 15 minutes with header `x-cron-secret`. Alert on: HTTP 207/500 responses, `storage_deletion_queue` rows with `attempts >= 5`, `notification_outbox.status = 'failed'`, requests in `awaiting_external` for more than 24 h, and any `escalated` grievance.

## Monitoring queries

```sql
select status, count(*) from public.privacy_requests where request_type = 'erasure' group by 1;
select count(*) from public.storage_deletion_queue where done_at is null and attempts >= 5;
select kind, status, count(*) from public.notification_outbox group by 1, 2;
select * from public.retention_runs order by id desc limit 5;
```
