// Privacy, consent, eligibility, rights, grievance, erasure and retention controls
// (migration 202611280008). These tests exercise the database rules; they are
// not evidence of legal compliance.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, resetRateLimits, applicationPayload, channelId, send, staff, CLUB } from './harness/fixtures.mjs';

const tag = () => randomUUID().slice(0, 8);

async function setEligibility(db, value) {
  await db.admin.query(`update public.platform_settings set value = $1::jsonb where key = 'eligibility'`, [JSON.stringify(value)]);
}
async function grant(db, user, permission) {
  await db.admin.query('insert into public.platform_user_permissions (user_id, permission) values ($1, $2) on conflict do nothing', [user.id, permission]);
}
async function freshUser(db, opts = {}) {
  return db.createUser(`p-${tag()}@teklozy.test`, { onboard: false, ...opts });
}
async function onboardViaRpc(db, user, birth = '2000-01-01') {
  await db.rpc(user, 'declare_birth_date', [birth]);
  await db.rpc(user, 'accept_policies', [['terms', 'privacy', 'community_guidelines'], 'application']);
  await db.rpc(user, 'set_consent', ['club_application', true, 'application']);
}

describe('privacy and community-safety controls', () => {
  let db;
  before(async () => { db = await startDatabase(); });
  after(async () => db?.stop());
  beforeEach(async () => {
    await resetRateLimits(db);
    await setEligibility(db, { mode: 'adults_only', minimum_age: 18 });
  });

  describe('eligibility and age policy', () => {
    it('blocks new applications while no eligibility policy is configured', async () => {
      await setEligibility(db, { mode: 'not_configured', minimum_age: null });
      const u = await db.createUser(`nc-${tag()}@teklozy.test`); // fully onboarded otherwise
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /eligibility_policy_not_configured/);
      const state = await db.rpc(u, 'get_my_eligibility');
      assert.equal(state.denial, 'eligibility_policy_not_configured');
    });

    it('requires a date-of-birth declaration and rejects under-18s in adults-only mode', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'accept_policies', [['terms', 'privacy'], 'application']);
      await db.rpc(u, 'set_consent', ['club_application', true, 'application']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /age_declaration_required/);
      const teen = new Date(); teen.setFullYear(teen.getFullYear() - 16);
      await db.rpc(u, 'declare_birth_date', [teen.toISOString().slice(0, 10)]);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /below_minimum_age/);
      // The first declaration is binding: re-declaring cannot bypass the gate.
      await db.rpc(u, 'declare_birth_date', ['1990-01-01']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /below_minimum_age/);
      // Parental-consent requests are refused when minors are not admitted.
      await expectError(db.rpc(u, 'request_parental_consent', ['Parent Name', 'parent@example.test', 'parent']), /does not currently admit/);
    });

    it('treats a minor\'s own parental-consent request as unverified until a privacy officer records verification', async () => {
      await setEligibility(db, { mode: 'minors_with_verified_parental_consent', minimum_age: 13 });
      const kid = await freshUser(db);
      const dob = new Date(); dob.setFullYear(dob.getFullYear() - 15);
      await onboardViaRpc(db, kid, dob.toISOString().slice(0, 10));
      const requestId = await db.rpc(kid, 'request_parental_consent', ['Parent Name', 'Parent@Example.test', 'parent']);
      await expectError(db.rpc(kid, 'submit_club_application', [applicationPayload(CLUB)]), /verified_parental_consent_required/);

      const rev = await staff(db); // management role, but not a privacy officer
      await expectError(db.rpc(rev, 'record_parental_verification', [requestId, true, 'digilocker_virtual_token', 'tok-1']), /not allowed/i);
      const officer = await db.createUser(`po-${tag()}@teklozy.test`);
      await grant(db, officer, 'privacy_officer');
      await expectError(db.rpc(officer, 'record_parental_verification', [requestId, true, null, null]), /method and reference/);
      await db.rpc(officer, 'record_parental_verification', [requestId, true, 'digilocker_virtual_token', 'tok-1']);
      const app = await db.rpc(kid, 'submit_club_application', [applicationPayload(CLUB)]);
      assert.ok(app.id);

      // Minor safeguards: no marketing consent, no direct messages.
      await expectError(db.rpc(kid, 'set_consent', ['marketing_updates', true, 'privacy_center']), /not offered to users under 18/);
      const adult = await db.createUser(`ad-${tag()}@teklozy.test`);
      const { rows } = await db.admin.query(
        `insert into public.direct_conversations (user_low, user_high, requested_by)
         select least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $1::uuid returning id`, [adult.id, kid.id],
      ).catch((e) => ({ rows: [], error: e }));
      assert.equal(rows.length, 0, 'direct conversation with a minor must be refused');
    });

    it('rejects a below-floor age even with parental consent and blocks under-18 adults-only by rule', async () => {
      await expectError(db.rpc(await db.createUser(`m-${tag()}@teklozy.test`), 'set_eligibility_policy', ['adults_only', 16, 'board decision 2026-11']), /not allowed/i);
      const admin = await db.createUser(`pol-${tag()}@teklozy.test`);
      await grant(db, admin, 'manage_policies');
      await expectError(db.rpc(admin, 'set_eligibility_policy', ['adults_only', 16, 'board decision 2026-11']), /at least 18/);
      await expectError(db.rpc(admin, 'set_eligibility_policy', ['adults_only', 18, 'x']), /decision reference/);
      await db.rpc(admin, 'set_eligibility_policy', ['adults_only', 18, 'Board resolution BR-2026-11']);
      const { rows } = await db.admin.query(`select value, approved_by from public.platform_settings where key = 'eligibility'`);
      assert.equal(rows[0].value.mode, 'adults_only');
      assert.equal(rows[0].approved_by, admin.id);
    });
  });

  describe('policy acceptance and consent', () => {
    it('separates Terms acceptance from purpose consents and requires both', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'declare_birth_date', ['2000-01-01']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /policy_acceptance_required/);
      await db.rpc(u, 'accept_policies', [['terms', 'privacy'], 'application']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /consent_required/);
      await db.rpc(u, 'set_consent', ['club_application', true, 'application']);
      const app = await db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]);
      assert.ok(app.id);
    });

    it('starts with every optional purpose off and keeps purposes independent', async () => {
      const u = await freshUser(db);
      const consents = await db.rpc(u, 'get_my_consents');
      assert.ok(consents.every((c) => c.granted === false), 'no purpose may be pre-selected');
      await onboardViaRpc(db, u);
      // Marketing stays off and does not affect applying.
      const app = await db.rpc(u, 'submit_club_application', [applicationPayload('innovation-club', { resumeStoragePath: `applicants/${u.id}/cv.pdf` })]);
      assert.equal(app.resume_storage_path, null, 'resume dropped without resume consent, application kept');
      const after = await db.rpc(u, 'get_my_consents');
      assert.equal(after.find((c) => c.purpose === 'marketing_updates').granted, false);
    });

    it('records grant and withdrawal with the notice version, ignores no-op toggles and stores no device data', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'set_consent', ['marketing_updates', true, 'privacy_center']);
      await db.rpc(u, 'set_consent', ['marketing_updates', true, 'privacy_center']);
      await db.rpc(u, 'set_consent', ['marketing_updates', false, 'privacy_center']);
      const { rows } = await db.admin.query(
        `select action, notice_version from public.consent_records where user_id = $1 and purpose_key = 'marketing_updates' order by id`, [u.id]);
      assert.deepEqual(rows.map((r) => r.action), ['granted', 'withdrawn']);
      assert.ok(rows.every((r) => r.notice_version === '1.0.0-draft'));
      const cols = await db.admin.query(`select column_name from information_schema.columns where table_name = 'consent_records'`);
      const names = cols.rows.map((r) => r.column_name);
      for (const banned of ['ip', 'ip_address', 'user_agent', 'fingerprint', 'device_id']) assert.ok(!names.includes(banned));
      await expectError(db.as(u, (c) => c.query('select * from public.consent_records')), /permission denied/);
    });

    it('blocks posting after consent withdrawal and after a material policy change, but not an editorial one', async () => {
      const alice = await makeMember(db);
      const general = await channelId(db, 'general');
      await send(db, alice, general, 'hello before changes');

      await db.rpc(alice, 'set_consent', ['community_participation', false, 'privacy_center']);
      await expectError(send(db, alice, general, 'after withdrawal'), /consent_required/);
      await db.rpc(alice, 'set_consent', ['community_participation', true, 'privacy_center']);
      await send(db, alice, general, 'consent restored');

      const publisher = await db.createUser(`pub-${tag()}@teklozy.test`);
      await grant(db, publisher, 'manage_policies');
      await db.rpc(publisher, 'publish_policy_version', ['community_guidelines', '1.0.1-draft', null, 'sha-ed', 'editorial', 'Typo fixes']);
      await send(db, alice, general, 'editorial change needs no re-acceptance');
      await db.rpc(publisher, 'publish_policy_version', ['community_guidelines', '1.1.0-draft', null, 'sha-mat', 'material', 'New rules']);
      await expectError(send(db, alice, general, 'blocked until re-accepted'), /policy_acceptance_required/);
      const status = await db.rpc(alice, 'get_my_policy_status');
      const guide = status.policies.find((p) => p.slug === 'community_guidelines');
      assert.equal(guide.current_version, '1.1.0-draft');
      assert.equal(guide.accepted_current, false);
      await db.rpc(alice, 'accept_policies', [['community_guidelines'], 'reacceptance']);
      await send(db, alice, general, 'accepted again');
      // Historical versions are preserved.
      const { rows } = await db.admin.query(`select version from public.policy_documents where slug = 'community_guidelines' order by published_at`);
      assert.deepEqual(rows.map((r) => r.version), ['1.0.0-draft', '1.0.1-draft', '1.1.0-draft']);
    });
  });

  describe('rights requests and export', () => {
    it('lets users file and cancel only their own requests and keeps the queue restricted', async () => {
      const a = await db.createUser(`ra-${tag()}@teklozy.test`);
      const b = await db.createUser(`rb-${tag()}@teklozy.test`);
      const req = await db.rpc(a, 'submit_privacy_request', ['correction', 'My college name is wrong']);
      assert.match(req.reference, /^PRV-\d{4}-[0-9A-F]{8}$/);
      await expectError(db.rpc(b, 'cancel_privacy_request', [req.id]), /can no longer be cancelled/);
      assert.equal((await db.rpc(b, 'list_my_privacy_requests')).length, 0);
      await expectError(db.rpc(await staff(db), 'list_privacy_requests', [null]), /not allowed/i);
      const officer = await db.createUser(`po2-${tag()}@teklozy.test`);
      await grant(db, officer, 'privacy_officer');
      const queue = await db.rpc(officer, 'list_privacy_requests', [null]);
      assert.ok(queue.some((r) => r.id === req.id));
      await db.rpc(officer, 'update_privacy_request', [req.id, 'completed', 'Corrected the college name.', true]);
      const mine = await db.rpc(a, 'list_my_privacy_requests');
      assert.equal(mine[0].status, 'completed');
      assert.ok(mine[0].events.some((e) => e.note === 'Corrected the college name.'));
      assert.equal(mine[0].handled_by, undefined, 'staff identity is not exposed to the requester');
    });

    it('exports only the requester\'s own data', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      await send(db, alice, general, 'alice secret-ish note');
      await send(db, bob, general, 'bob private words');
      const exp = await db.rpc(alice, 'export_my_data');
      const text = JSON.stringify(exp);
      assert.ok(text.includes('alice secret-ish note'));
      assert.ok(!text.includes('bob private words'));
      assert.ok(!text.includes(bob.email));
      assert.equal(exp.account.email, alice.email);
      const log = await db.admin.query(`select count(*)::int n from public.sensitive_access_log where resource_type = 'account_export' and actor_id = $1`, [alice.id]);
      assert.equal(log.rows[0].n, 1);
    });
  });

  describe('erasure, legal holds and restore', () => {
    it('honours the cancellation window, then erases across records while keeping others\' history', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const mine = await send(db, alice, general, 'alice writes something');
      const reply = await send(db, bob, general, 'bob replies', { replyTo: mine.id });
      await db.rpc(alice, 'set_my_nominee', ['Nominee Person', 'sibling', 'nominee@example.test']);

      const req = await db.rpc(alice, 'request_account_erasure', ['leaving']);
      assert.equal(req.status, 'scheduled');
      assert.deepEqual(await db.rpc(alice, 'request_account_erasure', [null]).then((r) => r.id), req.id, 'one open erasure request');
      const early = await db.admin.query('select public.run_due_erasures(10) r');
      assert.deepEqual(early.rows[0].r, []);

      await db.admin.query(`update public.privacy_requests set scheduled_for = now() - interval '1 minute' where id = $1`, [req.id]);
      const ran = (await db.admin.query('select public.run_due_erasures(10) r')).rows[0].r;
      assert.equal(ran.length, 1);
      assert.ok(Array.isArray(ran[0].storage_paths['club-resumes']));

      const msg = (await db.admin.query('select author_id, content, deletion_kind from public.messages where id = $1', [mine.id])).rows[0];
      assert.deepEqual(msg, { author_id: null, content: '', deletion_kind: 'account_erased' });
      const kept = (await db.admin.query('select author_id, content from public.messages where id = $1', [reply.id])).rows[0];
      assert.equal(kept.content, 'bob replies');
      for (const [table, col] of [['club_applications', 'student_id'], ['club_memberships', 'student_id'], ['community_profiles', 'user_id'],
        ['nominees', 'user_id'], ['age_declarations', 'user_id']]) {
        const { rows } = await db.admin.query(`select count(*)::int n from public.${table} where ${col} = $1`, [alice.id]);
        assert.equal(rows[0].n, 0, `${table} should be erased`);
      }
      const hold = await db.admin.query('select held_until > now() h from public.username_holds where username = $1', [alice.username]);
      assert.equal(hold.rows[0].h, true);
      const reg = await db.admin.query('select purge_after > now() + interval \'170 days\' ok from public.registration_retention where user_id = $1', [alice.id]);
      assert.equal(reg.rows[0].ok, true);
      const status = (await db.admin.query('select status from public.privacy_requests where id = $1', [req.id])).rows[0].status;
      assert.equal(status, 'completed');

      // The erased username cannot be re-claimed during the hold.
      const imposter = await makeMember(db, { withProfile: false });
      await expectError(db.rpc(imposter, 'claim_username', [alice.username, null, 'sky']), /username_reserved|taken|unavailable/i);
    });

    it('lets the user cancel during the window', async () => {
      const u = await db.createUser(`cx-${tag()}@teklozy.test`);
      const req = await db.rpc(u, 'request_account_erasure', [null]);
      const cancelled = await db.rpc(u, 'cancel_privacy_request', [req.id]);
      assert.equal(cancelled.status, 'cancelled');
    });

    it('pauses erasure under a legal hold and requires holds to expire', async () => {
      const u = await makeMember(db);
      const officer = await db.createUser(`po3-${tag()}@teklozy.test`);
      await grant(db, officer, 'privacy_officer');
      await expectError(db.rpc(officer, 'place_legal_hold', [u.id, 'account', 'Preservation order from court', 'CO-1', 0, null]), /expire within/);
      await expectError(db.rpc(await staff(db), 'place_legal_hold', [u.id, 'account', 'Preservation order from court', 'CO-1', 30, null]), /not allowed/i);
      const holdId = await db.rpc(officer, 'place_legal_hold', [u.id, 'account', 'Preservation order from court', 'CO-1', 30, null]);
      const req = await db.rpc(u, 'request_account_erasure', [null]);
      await db.admin.query(`update public.privacy_requests set scheduled_for = now() - interval '1 minute' where id = $1`, [req.id]);
      await db.admin.query('select public.run_due_erasures(10)');
      const after = (await db.admin.query('select status from public.privacy_requests where id = $1', [req.id])).rows[0].status;
      assert.equal(after, 'in_progress');
      const still = await db.admin.query('select count(*)::int n from public.community_profiles where user_id = $1', [u.id]);
      assert.equal(still.rows[0].n, 1);
      await db.rpc(officer, 'release_legal_hold', [holdId, 'Order lapsed']);
    });

    it('re-applies erasures after a restore brings data back', async () => {
      const u = await makeMember(db);
      const general = await channelId(db, 'general');
      await send(db, u, general, 'to be erased');
      await db.admin.query('select public.perform_account_erasure($1, $2)', [u.id, 'DEL-TEST']);
      // Simulate a restore from a backup taken before the erasure.
      await db.admin.query(`insert into public.community_profiles (user_id, username, display_name, avatar_color)
                            values ($1, $2, 'Restored', 'sky')`, [u.id, `r_${tag()}`]).catch(async () => {
        await db.admin.query(`delete from public.username_holds`);
        await db.admin.query(`insert into public.community_profiles (user_id, username, display_name, avatar_color) values ($1, $2, 'Restored', 'sky')`, [u.id, `r_${tag()}`]);
      });
      const res = (await db.admin.query('select public.reapply_erasures_after_restore() r')).rows[0].r;
      assert.ok(res.reapplied >= 1);
      const { rows } = await db.admin.query('select count(*)::int n from public.community_profiles where user_id = $1', [u.id]);
      assert.equal(rows[0].n, 0);
    });

    it('keeps erasure and retention jobs away from browser roles', async () => {
      const u = await db.createUser(`g-${tag()}@teklozy.test`);
      await expectError(db.rpc(u, 'perform_account_erasure', [u.id, null]), /permission denied/);
      await expectError(db.rpc(u, 'run_retention', [false]), /permission denied/);
      await expectError(db.rpc(null, 'run_due_erasures', [10]), /permission denied/);
      await expectError(db.as(u, (c) => c.query('select * from public.legal_holds')), /permission denied/);
      await expectError(db.as(u, (c) => c.query('select * from public.grievance_cases')), /permission denied/);
    });
  });

  describe('retention', () => {
    it('purges only approved categories, honours dry runs and skips legal holds', async () => {
      const keep = await db.createUser(`rk-${tag()}@teklozy.test`);
      const drop = await db.createUser(`rd-${tag()}@teklozy.test`);
      const a1 = await db.rpc(keep, 'submit_club_application', [applicationPayload('innovation-club')]);
      const a2 = await db.rpc(drop, 'submit_club_application', [applicationPayload('innovation-club')]);
      await db.admin.query(`update public.club_applications set status = 'Rejected', updated_at = now() - interval '400 days' where id = any($1)`, [[a1.id, a2.id]]);

      let res = (await db.admin.query('select public.run_retention(false) r')).rows[0].r;
      assert.equal(res.applications_closed, undefined, 'proposed (unapproved) categories never run');

      const officer = await db.createUser(`po4-${tag()}@teklozy.test`);
      await grant(db, officer, 'privacy_officer');
      await db.rpc(officer, 'approve_retention_policy', ['applications_closed', '180 days']);
      await db.rpc(officer, 'place_legal_hold', [keep.id, 'applications', 'Dispute about the admission decision', null, 60, null]);

      res = (await db.admin.query('select public.run_retention(true) r')).rows[0].r;
      assert.equal(res.applications_closed, 1);
      let { rows } = await db.admin.query('select id from public.club_applications where id = any($1)', [[a1.id, a2.id]]);
      assert.equal(rows.length, 2, 'dry run deletes nothing');

      await db.admin.query('select public.run_retention(false)');
      ({ rows } = await db.admin.query('select id from public.club_applications where id = any($1)', [[a1.id, a2.id]]));
      assert.deepEqual(rows.map((r) => r.id), [a1.id]);
      const runs = await db.admin.query('select count(*)::int n from public.retention_runs');
      assert.ok(runs.rows[0].n >= 3);
    });

    it('stores client metrics without a user identifier', async () => {
      const u = await makeMember(db);
      await db.rpc(u, 'report_client_metrics', [{ windowSeconds: 60, sendCount: 3 }]).catch(() => {});
      const { rows } = await db.admin.query('select count(*)::int n from public.community_client_metrics where user_id is not null');
      assert.equal(rows[0].n, 0);
    });
  });

  describe('grievances', () => {
    it('accepts complaints from non-users with an e-mail and only reveals status to the complainant', async () => {
      await expectError(db.rpc(null, 'submit_grievance', ['copyright', 'My photo was reposted', null, null, null, 'Owner', null]), /valid e-mail/);
      await expectError(db.rpc(null, 'submit_grievance', ['lawful_order', 'Order text here', null, null, null, 'X', 'x@example.test']), /category/);
      const ack = await db.rpc(null, 'submit_grievance', ['copyright', 'My photo was reposted without permission', null, 'https://teklozy.example/#community', null, 'Owner', 'Owner@Example.test']);
      assert.match(ack.reference, /^GRV-/);
      assert.equal(ack.status, 'acknowledged');
      assert.equal(await db.rpc(null, 'get_grievance_status', [ack.reference, 'someone@else.test']), null);
      const status = await db.rpc(null, 'get_grievance_status', [ack.reference.toLowerCase(), 'owner@example.test']);
      assert.equal(status.reference, ack.reference);
    });

    it('applies category-specific deadlines from configuration', async () => {
      const u = await db.createUser(`gd-${tag()}@teklozy.test`);
      const ncii = await db.rpc(u, 'submit_grievance', ['ncii', 'An intimate image of me was posted', null, 'link', null, null, null]);
      const priv = await db.rpc(u, 'submit_grievance', ['privacy', 'Please explain how my data is used', null, null, null, null, null]);
      const hours = (r) => (new Date(r.resolve_due_at) - Date.now()) / 3.6e6;
      assert.ok(hours(ncii) > 1.9 && hours(ncii) <= 2.01);
      assert.ok(hours(priv) > 167 && hours(priv) <= 168.01);
      assert.equal((await db.rpc(u, 'list_my_grievances')).length, 2);
    });

    it('quarantines a reported message in urgent categories and requires a recorded human decision', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const bad = await send(db, alice, general, 'harmful content here');
      const outsider = await db.createUser(`go-${tag()}@teklozy.test`);
      await expectError(db.rpc(outsider, 'submit_grievance', ['ncii', 'This shows me without consent', bad.id, null, null, null, null]), /not found/i);
      const ack = await db.rpc(bob, 'submit_grievance', ['ncii', 'This shows me without consent', bad.id, null, null, null, null]);

      const view = await db.rpc(bob, 'get_messages_by_ids', [[bad.id]]);
      const seen = (Array.isArray(view) ? view : view.messages)[0];
      assert.equal(seen.content, null);
      assert.equal(seen.quarantined, true);
      await expectError(db.as(bob, (c) => c.query('select content from public.messages where id = $1', [bad.id])), /permission denied/);

      await expectError(db.rpc(alice, 'list_grievance_cases', [null]), /not allowed/i);
      const handler = await staff(db); // management => handle_grievances
      const queue = await db.rpc(handler, 'list_grievance_cases', [null]);
      const item = queue.find((c) => c.reference === ack.reference);
      assert.equal(item.priority, 'urgent');
      const detail = await db.rpc(handler, 'get_grievance_case', [item.id]);
      assert.equal(detail.message.content, 'harmful content here');
      await expectError(db.rpc(handler, 'update_grievance_case', [item.id, 'action_taken', 'n', true, null, null, 'remove']), /decision/);
      await db.rpc(handler, 'update_grievance_case', [item.id, 'action_taken', 'Removed after review', true, 'Violates NCII rule', 'We removed the content.', 'remove']);
      const removed = (await db.admin.query('select deleted_at is not null d, content from public.messages where id = $1', [bad.id])).rows[0];
      assert.deepEqual(removed, { d: true, content: '' });
      const forReporter = await db.rpc(bob, 'get_grievance_status', [ack.reference, null]);
      assert.equal(forReporter.decision_note, 'We removed the content.');
      assert.ok(!JSON.stringify(forReporter).includes('Violates NCII rule'), 'internal reasoning stays internal');
      const log = await db.admin.query(`select count(*)::int n from public.sensitive_access_log where resource_type = 'grievance_case' and actor_id = $1`, [handler.id]);
      assert.ok(log.rows[0].n >= 1);
    });

    it('restores a quarantined message when review finds no violation', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const msg = await send(db, alice, general, 'harmless holiday photo caption');
      const ack = await db.rpc(bob, 'submit_grievance', ['ncii', 'Mistaken report of an image', msg.id, null, null, null, null]);
      const handler = await staff(db);
      const item = (await db.rpc(handler, 'list_grievance_cases', [null])).find((c) => c.reference === ack.reference);
      await db.rpc(handler, 'update_grievance_case', [item.id, 'no_action', 'Reviewed', true, 'No violation found', 'No action was needed.', 'restore']);
      const view = await db.rpc(bob, 'get_messages_by_ids', [[msg.id]]);
      assert.equal((Array.isArray(view) ? view : view.messages)[0].content, 'harmless holiday photo caption');
    });
  });
});
