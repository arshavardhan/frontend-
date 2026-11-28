# Backups, restores and deletion re-application

Backups are provided by Supabase (daily backups / point-in-time recovery depending on plan). The retention window is **to confirm** and must be written into `src/legal/operator.ts` (`backupRetention`) and `RETENTION_SCHEDULE.md`.

## Rules

- Deleted data disappears from backups only when those backups expire. The Privacy Policy says so; never claim instant deletion.
- After **any** restore (full, PITR, or branch promoted to production) erased accounts must not come back.
- `erasure_ledger` keeps only the ids of erased accounts and must be retained longer than the longest backup (`erasure_ledger` retention category).

## Restore procedure

1. Announce maintenance; stop scheduled jobs (`process-privacy-jobs`, `cleanup-attachments`).
2. Before restoring, export the current `erasure_ledger` and `legal_holds` (they may be newer than the backup):
   `copy (select * from public.erasure_ledger) to stdout with csv` (via SQL editor / psql as service role).
3. Restore via the Supabase dashboard.
4. Re-import the exported ledger rows (`insert … on conflict (user_id) do nothing`).
5. Run `select public.record_restore_test('production' | 'staging', '<backup id>', '<backup time>', '<your name>', '<notes>');` as service role. It re-applies every erasure in the ledger (storage objects are re-queued in `storage_deletion_queue`), records an auditable row in `restore_test_runs` (`passed` = no erased profile left) and lists Auth users that reappeared.
6. Delete the listed Auth users (Dashboard → Authentication, or run `process-privacy-jobs`, which drains the storage queue).
7. Confirm `restore_test_runs.passed = true`.
8. Resume jobs; record the restore in the incident log.

## Restore test (quarterly)

Use a Supabase branch or a separate project: restore the latest backup, run steps 4–7 with a test account erased after the backup time, and confirm it stays erased.

**Status:** the procedure is verified **locally** by `backend/supabase/tests/restore.test.mjs` (physical copy of a PostgreSQL data directory, erasure after the copy, restore, ledger re-import, replay; recorded in `restore_test_runs` with environment `local_test`). **No Supabase backup has been restored** — that requires access to the project and, for a branch, paid branching approval.
