# Retention schedule

Retention is per category, enforced by `public.run_retention(dry_run)` (service role) and the `process-privacy-jobs` Edge Function. **A category is purged only after its row in `public.retention_policies` is `approved`** by someone with the `privacy_officer` permission (`approve_retention_policy`). Until then nothing is deleted automatically and the period below is a proposal.

Legal holds (`public.legal_holds`, each with a reason and a mandatory expiry ≤ 730 days) exclude the affected user's records from both retention and erasure.

| Category (`retention_policies.category`) | Data | Proposed period | Trigger | Basis / note | Status |
| --- | --- | --- | --- | --- | --- |
| — | Account, profile, community profile, memberships | Life of account | Erasure request | Purpose continues while the account exists | n/a |
| `applications_closed` | Rejected / withdrawn / wait-listed applications | 180 days | Last update | Appeal/query window | Proposed |
| `resumes_after_decision` | Résumé objects and paths | 90 days | Application decision | Only needed for review | Proposed |
| `declined_dm_requests` | Declined DM requests (+ intro message) | 30 days | Decline | No purpose | Proposed |
| `message_reports_resolved` | Resolved reports incl. content snapshot | 180 days | Resolution | IT Rules r.3(1)(g) | Proposed — counsel |
| `grievance_cases_closed` | Closed grievance cases + events | 3 years | Closure | Evidence; limitation | Proposed — counsel |
| `privacy_requests_closed` | Completed/rejected/cancelled requests | 1 year | Completion | Evidence of handling | Proposed |
| `moderation_actions` | Moderation audit log | 1 year | Creation | DPDP Rules r.6 (from 2027) | Proposed |
| `sensitive_access_log` | Access audit log | 1 year | Creation | DPDP Rules r.6 | Proposed |
| `membership_audit_log` | Application/membership audit | 1 year | Creation | Accountability | Proposed |
| `expired_sanctions` | Expired/revoked timeouts and bans | 1 year | Expiry / revocation | Repeat-offence context | Proposed |
| `registration_retention` | Registration data kept after erasure | `privacy_settings.registration_retention_days_after_erasure` (180 d) | `purge_after` | IT Rules r.3(1)(h) | Proposed — counsel |
| `consent_and_acceptance_records` | Consent/acceptance evidence of erased users | 1 year after erasure | Erasure | DPDP s.6(10) | Proposed — counsel |
| `erasure_ledger` | IDs of erased accounts | 400 days | Erasure | Must outlast the longest backup | Set after backup window confirmed |
| `contact_submissions` | Contact-form messages | 1 year | Creation | Support | Proposed |
| `event_registrations` | Event registrations | 1 year | Event end date | Event follow-up | Proposed |
| `client_metrics` | Aggregate metrics (no user id) | 30 days | Creation | Operations | Proposed (pruned by `community_maintenance`) |
| `legal_holds_released` | Released/expired holds | 1 year | Release / expiry | Accountability | Proposed |
| — | Username fingerprint after erasure (SHA-256 of the username only) | 90 days (proposed) | Erasure | Anti-impersonation | `privacy_settings` |
| `security_events` | Security event log (no content/credentials) | ≥ 180 days (enforced floor) | Creation | CERT-In para (iv) | Proposed |
| `grievance_evidence` | Evidence snapshots and preserved attachments | ≥ 180 days after case closure (enforced floor) | Closure | IT Rules r.3(1)(g) | Proposed |
| `notification_outbox` | Delivered/failed notice records (reference only) | 90 days | Creation | Delivery troubleshooting | Proposed |
| `storage_deletion_queue` | Proof of completed object deletions | 90 days | Completion | Accountability | Proposed |
| — | Provider logs (Supabase, Vercel) | Plan-defined | — | CERT-In 180-day rule — see legal matrix | **To confirm** |
| — | Backups | _to confirm (plan / PITR window)_ | — | Expire on provider schedule; erasure re-applied after restore | **To confirm** |

## Operating the schedule

1. Review this table with counsel; adjust periods in SQL with `select public.approve_retention_policy('<category>', '<interval>')` (as a privacy officer, via the dashboard SQL editor using a signed-in session, or with service role and a recorded approver).
2. Run a dry run: `select public.run_retention(true);` — returns counts per approved category; stored in `retention_runs`.
3. Schedule `process-privacy-jobs` daily with `?retention=apply` once the dry-run numbers are reviewed (see `runbooks/PRIVACY_JOBS.md`).

## Statutory floors enforced in code

`approve_retention_policy` refuses periods shorter than: `security_events` 180 days, `message_reports_resolved` 180 days, `grievance_evidence` 180 days, `sensitive_access_log` 1 year, `moderation_actions` 1 year, `erasure_ledger` 35 days (set it longer than the confirmed backup window).

## Necessity review of two identifiable retentions

| Retention | Why needed | Proportionality | User notice |
| --- | --- | --- | --- |
| 7-day cancellation window before erasure | Protects against deletion by someone who took over the account, and against mistakes; a deleted account cannot be restored | Proposed 7 days; nothing new is collected; the request can be cancelled in one click; the execution date is shown | Privacy Center shows the date; Privacy Rights page explains it |
| Username fingerprint after erasure | Prevents a newcomer taking a departed member's username to impersonate them | Stores only a SHA-256 of the username (not the name, not linked to any user id), for a proposed 90 days (reduced from 365) | Privacy Rights page |

Both values remain operator decisions (`OPERATOR_REQUEST.md` item 9).

## Verification

`backend/supabase/tests/privacy.test.mjs` → "has a working cleanup path for every category once approved" approves **every** category in a local test database, seeds expired rows, checks dry runs delete nothing, that each category is handled, and that a legal hold protects a held user's records. Approval in production has **not** happened.
