# Release scope 2026-12

## Included
* Public website and the Teklozy Hackathon 2026 page.
* Student sign-up (e-mail + verification), login, logout, password recovery; Google/GitHub sign-in code
  (provider configuration pending — docs/AUTH_SETUP.md).
* Club discovery, application, reviewer decisions, memberships; at most **two club places** per student
  (active memberships + pending applications), with withdraw and leave.
* Privacy Center (export, correction, consents, deletion), policy pages (drafts), grievance submission/tracking.
* Hackathon team registration. Details can be saved; payment is **not available** yet and places are not
  confirmed until payment is verified.
* Cashfree integration code, disabled (docs/payments/CASHFREE_ACTIVATION.md).

## Deferred (code and schema kept, switched off)
Community chat, direct messages, presence/typing, club channels, message attachments, the members-only
announcement feed, community metrics.

| Layer | How it is off | Re-enable |
|---|---|---|
| Database | Migration `202611300001`: 54 communication RPCs revoked from browsers; direct reads revoked; `emit_realtime` is a no-op; Realtime receive and attachment storage policies dropped; `platform_settings.communication = {"enabled": false}` | `backend/supabase/rollback/202611300001_enable_communication.sql` |
| Frontend | Build switch `VITE_FEATURE_COMMUNICATION` (default off): the community bundle, `#community` route, "Open Community" links and the announcement composer are not built | set `VITE_FEATURE_COMMUNICATION=true` |
| Edge Functions | `finalize-attachment` refuses work unless `COMMUNICATION_ENABLED=true`; do not deploy it yet | set the secret and deploy |
| Jobs | Keep `process-privacy-jobs` (privacy/erasure/retention) and `cleanup-attachments` (storage hygiene). No communication jobs are scheduled. | — |

Students apply to clubs without a username, channel subscription, community profile or Community Guidelines
acceptance. Accepted members see a membership card; nothing promises chat access.

## Integration record
* Baseline: `hackathon-main` `15bd03b6940832e5f3ec5b0fdf569da7bc862b1f` (= remote; local checkout identical apart
  from Windows line endings).
* Payments: `hackathon-main-cashfree` `1e3c90c`.
* Membership, clubs redesign, privacy, auth client: `preview-all-merged` `9c1e6c9` from `teklozy-community.bundle`
  (code identical to local `codex/local-backup-20261129` `979f365`; that branch's three extra untracked files:
  `requestGate.ts` was brought in, the other two were stale).
* Release branch: `release/clubs-auth-privacy` (see `git log`).
