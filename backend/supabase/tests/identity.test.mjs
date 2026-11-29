import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, resetRateLimits, applicationPayload, CLUB } from './harness/fixtures.mjs';

describe('usernames and public identity', () => {
  let db;
  before(async () => { db = await startDatabase({ communication: true }); }); // deferred feature suite
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  it('requires an approved membership before claiming a username', async () => {
    const outsider = await db.createUser('outsider@teklozy.test');
    await expectError(db.rpc(outsider, 'claim_username', ['outsider', null, 'sky']), /approved club membership/);
    // Pending application is not enough either.
    await db.rpc(outsider, 'submit_club_application', [applicationPayload(CLUB)]);
    await expectError(db.rpc(outsider, 'claim_username', ['outsider', null, 'sky']), /approved club membership/);
  });

  it('lets exactly one of many simultaneous case-variant claims win', async () => {
    const members = await Promise.all(Array.from({ length: 12 }, () => makeMember(db, { withProfile: false })));
    const variants = ['Neo_Coder', 'NEO_CODER', 'neo_coder', 'nEo_CoDeR'];
    const results = await Promise.allSettled(members.map((m, i) => db.rpc(m, 'claim_username', [variants[i % variants.length], null, 'sky'])));
    const winners = results.filter((r) => r.status === 'fulfilled');
    assert.equal(winners.length, 1, 'exactly one claim succeeds');
    assert.equal(winners[0].value.username, 'neo_coder');
    for (const r of results.filter((x) => x.status === 'rejected')) assert.match(r.reason.message, /username_taken/);
    const { rows } = await db.admin.query(`select count(*)::int n from public.community_profiles where username = 'neo_coder'`);
    assert.equal(rows[0].n, 1);
  });

  it('validates format, reserved names and availability with server-side abuse limits', async () => {
    const m = await makeMember(db, { withProfile: false });
    for (const bad of ['ab', 'a'.repeat(25), 'has space', 'émile', 'dash-name', 'semi;colon']) {
      const r = await db.rpc(m, 'check_username_available', [bad]);
      assert.equal(r.available, false, bad);
      assert.equal(r.reason, 'invalid_format', bad);
      await expectError(db.rpc(m, 'claim_username', [bad, null, 'sky']), /invalid_username_format|value too long/);
    }
    for (const reserved of ['Admin', 'MODERATOR', 'teklozy', 'everyone']) {
      assert.equal((await db.rpc(m, 'check_username_available', [reserved])).reason, 'reserved');
      await expectError(db.rpc(m, 'claim_username', [reserved, null, 'sky']), /username_reserved/);
    }
    await db.admin.query(`update public.rate_limit_policies set max_count = 3 where action = 'username_check'`);
    try {
      await resetRateLimits(db);
      for (let i = 0; i < 3; i += 1) await db.rpc(m, 'check_username_available', [`probe_${i}`]);
      await expectError(db.rpc(m, 'check_username_available', ['probe_x']), /rate_limited/);
    } finally {
      await db.admin.query(`update public.rate_limit_policies set max_count = 30 where action = 'username_check'`);
    }
  });

  it('makes usernames immutable and one per user', async () => {
    const m = await makeMember(db, { username: 'steady_name' });
    await expectError(db.rpc(m, 'claim_username', ['another_name', null, 'sky']), /username_already_set/);
    await expectError(db.admin.query(`update public.community_profiles set username = 'changed' where user_id = $1`, [m.id]), /cannot be changed/);
    await expectError(db.as(m, (c) => c.query(`update public.community_profiles set username = 'x_changed' where user_id = $1`, [m.id])), /permission denied/);
    const updated = await db.rpc(m, 'update_community_profile', ['Steady Display', 'violet']);
    assert.equal(updated.display_name, 'Steady Display');
    assert.equal(updated.username, 'steady_name');
  });

  it('exposes only public fields and never broadens private profile access', async () => {
    const a = await makeMember(db, { username: 'alpha_user' });
    const b = await makeMember(db, { username: 'bravo_user' });
    // Private profiles: still own-row only.
    const own = await db.as(a, (c) => c.query('select id from public.profiles'));
    assert.deepEqual(own.rows.map((r) => r.id), [a.id]);
    // Application data of others is invisible.
    const apps = await db.as(a, (c) => c.query('select id from public.club_applications where student_id = $1', [b.id]));
    assert.equal(apps.rows.length, 0);
    // Community profile has no private columns and only granted columns are readable.
    const pub = await db.as(a, (c) => c.query('select user_id, username, display_name, avatar_color from public.community_profiles where user_id = $1', [b.id]));
    assert.equal(pub.rows[0].username, 'bravo_user');
    await expectError(db.as(a, (c) => c.query('select * from public.community_profiles')), /permission denied/);
    const profiles = await db.rpc(a, 'get_public_profiles', [[b.id]]);
    assert.deepEqual(Object.keys(profiles).sort(), ['avatar_color', 'display_name', 'user_id', 'username']);
    const json = JSON.stringify(profiles);
    assert.doesNotMatch(json, /@teklozy\.test|Test Student|Test College|\+91/);
    // Non-members (registered but not approved) cannot enumerate community profiles.
    const outsider = await db.createUser('lurker@teklozy.test');
    const seen = await db.as(outsider, (c) => c.query('select username from public.community_profiles'));
    assert.equal(seen.rows.length, 0);
    await expectError(db.rpc(outsider, 'get_public_profiles', [[a.id]]), /Community access required/);
    // Anonymous visitors see nothing.
    await expectError(db.as(null, (c) => c.query('select username from public.community_profiles')), /permission denied/);
  });
});
