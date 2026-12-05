// Runs supabase-launch/01, 02 (twice) and 03 against databases shaped like
// the hosted project: with and without the legacy Cashfree tables.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDatabase } from './harness/db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const mig = (f) => fs.readFileSync(path.resolve(here, '../migrations', f), 'utf8');
const script = (f) => fs.readFileSync(path.resolve(here, '../../../supabase-launch', f), 'utf8');

async function run(withCashfree) {
  const db = await startDatabase({ upTo: '202611170001_events_and_clubs_ecosystem.sql' });
  try {
    if (withCashfree) await db.admin.query(mig('202611290001_cashfree_payments_and_hackathon_teams.sql'));
    await db.admin.query(mig('202612020001_hackathon_registrations_rls_and_sheets_sync.sql'));
    await db.admin.query(mig('202612020002_clubs_sheets_sync_and_rls.sql'));
    const u = await db.createUser({ meta: { requested_role: 'teacher' } });

    const pre = (await db.admin.query(script('01_precheck.sql'))).pop().rows;
    assert.ok(!pre.some((r) => r.status === 'FIX FIRST'), JSON.stringify(pre));
    assert.ok(pre.some((r) => r.check_name.startsWith('mentor/management') && r.status === 'REVIEW' && r.details.includes(u.id)));

    await db.admin.query(script('02_apply_launch_updates.sql'));
    await db.admin.query(script('02_apply_launch_updates.sql')); // safe to run again

    const after = script('03_after_checks.sql').split(/;\s*\n/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter((s) => s.toLowerCase().startsWith('select'));
    for (const q of after) await db.admin.query(q);
    const grants = (await db.admin.query(after[2])).rows;
    assert.ok(!grants.some((g) => g.grantee === 'anon'), JSON.stringify(grants));
    assert.ok(!grants.some((g) => /INSERT|DELETE|TRUNCATE/.test(g.privileges)), JSON.stringify(grants));
    assert.ok(!grants.some((g) => g.table_name === 'hackathon_registrations' && g.privileges !== 'SELECT'), JSON.stringify(grants));
    assert.equal((await db.admin.query(after[4])).rows.length, 2);
    const preAgain = (await db.admin.query(script('01_precheck.sql'))).pop().rows;
    assert.ok(preAgain.some((r) => r.check_name.startsWith('the 5 clubs') && r.status === 'OK'));
  } finally { await db.stop(); }
}

async function runNewProject() {
  const db = await startDatabase({ upTo: '0' }); // stubs only, no migrations
  try {
    assert.equal(db.files.length, 0);
    await db.admin.query(script('00_new_project_all_migrations.sql'));
    const u = await db.createUser({ meta: { role: 'management' } });
    const role = await db.admin.query('select role from public.profiles where id = $1', [u.id]);
    assert.equal(role.rows[0].role, 'student');
    const pre = (await db.admin.query(script('01_precheck.sql'))).pop().rows;
    assert.ok(!pre.some((r) => r.status === 'FIX FIRST'), JSON.stringify(pre));
    await db.admin.query(script('02_apply_launch_updates.sql')); // harmless if run by mistake
    assert.equal((await db.admin.query('select count(*)::int as n from public.clubs')).rows[0].n, 5);
  } finally { await db.stop(); }
}

describe('supabase-launch SQL scripts', () => {
  it('00 builds a brand-new project from nothing', () => runNewProject());
  it('work on a project that has the legacy Cashfree tables', () => run(true));
  it('work on a project without them', () => run(false));
});
