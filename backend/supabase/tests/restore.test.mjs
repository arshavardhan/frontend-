// LOCAL DATABASE RESTORE TEST — physical file-level backup and restore of an
// embedded PostgreSQL 17 cluster, followed by deletion replay. This proves the
// replay procedure works; it is NOT a Supabase backup/PITR restore test.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import EmbeddedPostgres from 'embedded-postgres';
import { startDatabase } from './harness/db.mjs';
import { makeMember, channelId, send } from './harness/fixtures.mjs';

describe('backup restore re-applies erasures [local database, physical restore]', () => {
  let db;
  after(async () => db?.stop());

  it('does not resurrect an erased account after restoring an older backup', async () => {
    db = await startDatabase({ communication: true }); // uses community fixtures
    const victim = await makeMember(db);
    const keeper = await makeMember(db);
    const general = await channelId(db, 'general');
    await send(db, victim, general, 'written before the backup');
    await send(db, keeper, general, 'kept message');

    // embedded-postgres may run the server as a dedicated OS user: keep ownership.
    const { uid, gid } = fs.statSync(db.dataDir);
    const copyDir = (from, to) => {
      fs.cpSync(from, to, { recursive: true });
      execFileSync('chown', ['-R', `${uid}:${gid}`, to]);
      fs.chmodSync(to, 0o700);
    };
    const restart = async () => {
      db.server = new EmbeddedPostgres({ databaseDir: db.dataDir, user: 'postgres', password: 'postgres', port: db.config.port,
        persistent: true, onLog: (m) => process.env.PGDEBUG && console.log('LOG', m), onError: (m) => process.env.PGDEBUG && console.log('ERR', m) });
      await db.server.start();
    };
    // 1. Take a physical backup (clean shutdown + copy of the data directory).
    const snapshot = `${db.dataDir}-backup`;
    await db.pool.end();
    await db.admin.end();
    await db.server.stop();
    copyDir(db.dataDir, snapshot);
    await restart();
    const backupTakenAt = new Date();

    const connect = async () => { const c = new pg.Client(db.config); await c.connect(); return c; };
    let c = await connect();

    // 2. Erase after the backup was taken.
    await c.query('select public.perform_account_erasure($1, $2)', [victim.id, 'DEL-RESTORE-TEST']);
    const ledger = (await c.query('select user_id, request_reference, erased_at from public.erasure_ledger')).rows;
    assert.equal(ledger.length, 1);
    await c.end();

    // 3. Restore the older backup over the live data directory.
    await db.server.stop();
    fs.rmSync(db.dataDir, { recursive: true, force: true });
    copyDir(snapshot, db.dataDir);
    await restart();
    c = await connect();
    const resurrected = await c.query('select count(*)::int n from public.community_profiles where user_id = $1', [victim.id]);
    assert.equal(resurrected.rows[0].n, 1, 'restored data contains the erased account (as expected from an old backup)');

    // 4. Runbook: re-import the ledger exported before the restore, then replay.
    for (const row of ledger) {
      await c.query('insert into public.erasure_ledger (user_id, request_reference, erased_at) values ($1, $2, $3) on conflict do nothing',
        [row.user_id, row.request_reference, row.erased_at]);
    }
    const result = (await c.query(`select public.record_restore_test('local_test', $1, $2, 'automated test suite', 'physical copy of PGDATA') r`,
      [`snapshot:${snapshot}`, backupTakenAt.toISOString()])).rows[0].r;
    assert.equal(result.passed, true);
    assert.equal(result.reapplied, 1);
    assert.deepEqual(result.auth_users_to_delete, [victim.id], 'restored Auth user is listed for deletion');
    const profiles = await c.query('select count(*)::int n from public.community_profiles where user_id = $1', [victim.id]);
    assert.equal(profiles.rows[0].n, 0);
    const msgs = await c.query('select count(*)::int n from public.messages where author_id = $1', [victim.id]);
    assert.equal(msgs.rows[0].n, 0);
    const kept = await c.query(`select count(*)::int n from public.messages where content = 'kept message'`);
    assert.equal(kept.rows[0].n, 1);
    const audit = await c.query(`select environment, passed from public.restore_test_runs`);
    assert.deepEqual(audit.rows, [{ environment: 'local_test', passed: true }]);
    await c.end();
    fs.rmSync(snapshot, { recursive: true, force: true });
    await db.server.stop();
    fs.rmSync(db.dataDir, { recursive: true, force: true });
    db = null;
  });
});
