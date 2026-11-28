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
5. Run `select public.reapply_erasures_after_restore();` as service role. It erases every ledger user whose rows reappeared and returns storage paths.
6. Delete returned storage paths and re-delete auth users (run `process-privacy-jobs` or the same calls manually).
7. Re-check: `select count(*) from public.community_profiles p join public.erasure_ledger e using (user_id);` must be 0.
8. Resume jobs; record the restore in the incident log.

## Restore test (quarterly)

Use a Supabase branch or a separate project: restore the latest backup, run steps 4–7 with a test account erased after the backup time, and confirm it stays erased. Record date, backup id, result. **Not yet performed** — required before launch.
