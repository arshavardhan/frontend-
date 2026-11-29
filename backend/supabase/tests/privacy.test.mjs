// LOCAL DATABASE TESTS (embedded PostgreSQL 17 + Supabase stand-ins).
// They exercise the privacy/grievance SQL (migrations 0008–0009) under the
// same roles and RLS the API uses. They are not evidence of a live deployment
// and not evidence of legal compliance.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, resetRateLimits, applicationPayload, channelId, send, staff, CLUB } from './harness/fixtures.mjs';

const tag = () => randomUUID().slice(0, 8);
const q = (db, sql, params) => db.admin.query(sql, params);
const one = async (db, sql, params) => (await q(db, sql, params)).rows[0];

async function setEligibility(db, value) {
  await q(db, `update public.platform_settings set value = $1::jsonb where key = 'eligibility'`, [JSON.stringify(value)]);
  await q(db, `select public.refresh_community_access(user_id) from public.community_profiles`);
}
async function grant(db, user, permission) {
  await q(db, 'insert into public.platform_user_permissions (user_id, permission) values ($1, $2) on conflict do nothing', [user.id, permission]);
}
async function officer(db, extra = []) {
  const u = await db.createUser(`po-${tag()}@teklozy.test`);
  await grant(db, u, 'privacy_officer');
  for (const p of extra) await grant(db, u, p);
  return u;
}
const freshUser = (db, opts = {}) => db.createUser(`p-${tag()}@teklozy.test`, { onboard: false, ...opts });
const yearsAgo = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString().slice(0, 10); };
async function onboardViaRpc(db, user, birth = '2000-01-01') {
  await db.rpc(user, 'declare_birth_date', [birth]);
  await db.rpc(user, 'accept_policies', [['terms', 'privacy', 'community_guidelines'], 'application']);
  await db.rpc(user, 'set_consent', ['club_application', true, 'application']);
}
const grievance = (db, user, category, description, extra = {}) => db.rpc(user, 'submit_grievance', [
  category, description, extra.messageId ?? null, extra.location ?? null, extra.username ?? null,
  extra.name ?? null, extra.email ?? null, extra.attested ?? false, extra.appeal ?? null,
]);
async function readable(db, user, channel) {
  try { await db.rpc(user, 'get_messages', [channel, null, null, null, null, null, 10]); return true; } catch { return false; }
}

describe('privacy, consent, eligibility, rights and grievances [local database]', () => {
  let db;
  before(async () => { db = await startDatabase({ communication: true }); }); // covers community privacy paths too
  after(async () => db?.stop());
  beforeEach(async () => {
    await resetRateLimits(db);
    await setEligibility(db, { mode: 'adults_only', minimum_age: 18 });
  });

  describe('eligibility', () => {
    it('keeps applications, usernames and community access unavailable while no policy is configured', async () => {
      const member = await makeMember(db);
      const general = await channelId(db, 'general');
      assert.equal(await readable(db, member, general), true);
      await setEligibility(db, { mode: 'not_configured', minimum_age: null });
      const u = await db.createUser(`nc-${tag()}@teklozy.test`);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /eligibility_policy_not_configured/);
      assert.equal(await readable(db, member, general), false, 'existing members lose access too');
      await expectError(send(db, member, general, 'hello'), /eligibility_policy_not_configured|forbidden/);
      await setEligibility(db, { mode: 'adults_only', minimum_age: 18 });
      assert.equal(await readable(db, member, general), true);
    });

    it('rejects under-18s in adults-only mode and cannot be bypassed by re-declaring or direct table writes', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'accept_policies', [['terms', 'privacy'], 'application']);
      await db.rpc(u, 'set_consent', ['club_application', true, 'application']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /age_declaration_required/);
      await db.rpc(u, 'declare_birth_date', [yearsAgo(16)]);
      await db.rpc(u, 'declare_birth_date', ['1990-01-01']);
      await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /below_minimum_age/);
      await expectError(db.as(u, (c) => c.query(`update public.age_declarations set birth_date = '1990-01-01' where user_id = $1`, [u.id])), /permission denied/);
      await expectError(db.as(u, (c) => c.query(`insert into public.club_applications (id, club_id, student_id) values ('x', 'dev-club', $1)`, [u.id])), /permission denied/);
      await expectError(db.rpc(u, 'request_parental_consent', ['Parent', 'p@example.test', 'parent']), /does not currently admit/);
    });

    it('requires guardian confirmation from an adult account and officer verification under an approved procedure', async () => {
      const manager = await db.createUser(`mp-${tag()}@teklozy.test`);
      await grant(db, manager, 'manage_policies');
      await expectError(db.rpc(manager, 'set_eligibility_policy', ['minors_with_verified_parental_consent', 13, 'Board resolution BR-1']), /Approve a parental verification procedure/);
      const proc = await one(db, `select id from public.verification_procedures where method = 'digilocker_virtual_token'`);
      await expectError(db.rpc(manager, 'approve_verification_procedure', [proc.id, 'x']), /approval reference/);
      await db.rpc(manager, 'approve_verification_procedure', [proc.id, 'TEST-APPROVAL-REF-1']);
      await db.rpc(manager, 'set_eligibility_policy', ['minors_with_verified_parental_consent', 13, 'Board resolution BR-1']);

      const kid = await freshUser(db);
      await onboardViaRpc(db, kid, yearsAgo(15));
      const req = await db.rpc(kid, 'request_parental_consent', ['Parent Name', 'parent@example.test', 'parent']);
      assert.match(req.guardian_code, /^[0-9A-F]{32}$/);
      await expectError(db.rpc(kid, 'submit_club_application', [applicationPayload(CLUB)]), /verified_parental_consent_required/);
      await expectError(db.rpc(kid, 'confirm_parental_consent', [req.guardian_code, 'parent']), /adult account/);
      const otherKid = await freshUser(db);
      await db.rpc(otherKid, 'declare_birth_date', [yearsAgo(14)]);
      await expectError(db.rpc(otherKid, 'confirm_parental_consent', [req.guardian_code, 'parent']), /adult account/);

      const po = await officer(db);
      await expectError(db.rpc(po, 'record_parental_verification', [req.id, true, proc.id, 'TOKEN-123']), /not confirmed/);
      const parent = await db.createUser(`parent-${tag()}@teklozy.test`);
      await expectError(db.rpc(parent, 'confirm_parental_consent', ['WRONGCODE', 'parent']), /not recognised/);
      await db.rpc(parent, 'confirm_parental_consent', [req.guardian_code, 'parent']);
      await expectError(db.rpc(await staff(db), 'record_parental_verification', [req.id, true, proc.id, 'TOKEN-123']), /not allowed/i);
      const unapproved = await one(db, `select id from public.verification_procedures where status = 'proposed' limit 1`);
      await expectError(db.rpc(po, 'record_parental_verification', [req.id, true, unapproved.id, 'TOKEN-123']), /approved verification procedure/);
      await db.rpc(po, 'record_parental_verification', [req.id, true, proc.id, 'DL-TOKEN-REF-123']);
      const app = await db.rpc(kid, 'submit_club_application', [applicationPayload(CLUB)]);
      assert.ok(app.id);
      const stored = await one(db, 'select verification_reference, guardian_code_sha256 from public.parental_consents where id = $1', [req.id]);
      assert.equal(stored.verification_reference, 'DL-TOKEN-REF-123');
      assert.notEqual(stored.guardian_code_sha256, req.guardian_code, 'only a hash of the code is stored');

      // Child-specific controls.
      await expectError(db.rpc(kid, 'set_consent', ['marketing_updates', true, 'privacy_center']), /not offered to users under 18/);
      // Guardian withdrawal removes eligibility.
      await db.rpc(parent, 'withdraw_parental_consent', [req.id]);
      assert.equal((await db.rpc(kid, 'get_my_eligibility')).denial, 'verified_parental_consent_required');
      await expectError(db.rpc(kid, 'submit_club_application', [applicationPayload('ai-data-club')]), /verified_parental_consent_required/);
    });
  });

  describe('policy versions, acceptance and acknowledgement', () => {
    it('records Terms as accepted and the Privacy notice as acknowledged, never as consent', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'accept_policies', [['terms', 'privacy', 'cookies'], 'application']);
      const { rows } = await q(db, 'select policy_slug, action from public.policy_acceptances where user_id = $1 order by policy_slug', [u.id]);
      assert.deepEqual(rows, [{ policy_slug: 'privacy', action: 'acknowledged' }, { policy_slug: 'terms', action: 'accepted' }]);
      const consents = await db.rpc(u, 'get_my_consents');
      assert.ok(consents.every((c) => !c.granted), 'acknowledging the notice grants no purpose consent');
    });

    it('keeps versions immutable and refuses to make an unreviewed version effective', async () => {
      await expectError(q(db, `update public.policy_documents set summary_of_changes = 'x' where slug = 'terms'`), /immutable/);
      await expectError(q(db, `delete from public.policy_documents where slug = 'terms'`), /immutable/);
      const pub = await db.createUser(`pub-${tag()}@teklozy.test`);
      await grant(db, pub, 'manage_policies');
      const sha = 'a'.repeat(64);
      const today = new Date().toISOString().slice(0, 10);
      await expectError(db.rpc(pub, 'publish_policy_version', ['terms', '10.0.0', today, sha, 'material', 'x', null]), /legal review reference/);
      await expectError(db.rpc(pub, 'publish_policy_version', ['terms', '10.0.0', '2000-01-01', sha, 'material', 'x', 'LR-1']), /effective date/);
      await expectError(db.rpc(pub, 'publish_policy_version', ['terms', '10.0.0', today, 'nothex', 'material', 'x', 'LR-1']), /SHA-256/);
      const status = await db.rpc(pub, 'get_my_policy_status');
      assert.ok(status.policies.filter((p) => ['terms', 'privacy', 'community_guidelines'].includes(p.slug)).every((p) => p.in_force), 'test fixtures are the effective versions');
    });

    it('blocks posting after material Terms/Guidelines changes, not after editorial or privacy-notice changes', async () => {
      const alice = await makeMember(db);
      const general = await channelId(db, 'general');
      const pub = await db.createUser(`pub-${tag()}@teklozy.test`);
      await grant(db, pub, 'manage_policies');
      const today = new Date().toISOString().slice(0, 10);
      const v = `9.9.${10 + Math.floor(Math.random() * 1000)}`;
      await db.rpc(pub, 'publish_policy_version', ['community_guidelines', `${v}-ed`, today, 'b'.repeat(64), 'editorial', 'Typos', 'TEST-LR']);
      await send(db, alice, general, 'editorial change: still posting');
      await db.rpc(pub, 'publish_policy_version', ['privacy', `${v}-pm`, today, 'c'.repeat(64), 'material', 'New processor', 'TEST-LR']);
      await send(db, alice, general, 'privacy notice change does not block posting');
      await db.rpc(pub, 'publish_policy_version', ['community_guidelines', `${v}-mat`, today, 'd'.repeat(64), 'material', 'New rules', 'TEST-LR']);
      await expectError(send(db, alice, general, 'blocked'), /policy_acceptance_required/);
      await db.rpc(alice, 'accept_policies', [['community_guidelines'], 'reacceptance']);
      await send(db, alice, general, 'accepted again');
    });
  });

  describe('consent and withdrawal effects', () => {
    it('starts with optional purposes off; the résumé is dropped without consent', async () => {
      const u = await freshUser(db);
      assert.ok((await db.rpc(u, 'get_my_consents')).every((c) => !c.granted));
      await onboardViaRpc(db, u);
      const app = await db.rpc(u, 'submit_club_application', [applicationPayload('innovation-club', { resumeStoragePath: `applicants/${u.id}/cv.pdf` })]);
      assert.equal(app.resume_storage_path, null);
    });

    it('withdrawing résumé consent deletes the résumé path and queues the stored object for deletion', async () => {
      const u = await db.createUser(`rw-${tag()}@teklozy.test`);
      const path = `applicants/${u.id}/cv.pdf`;
      const app = await db.rpc(u, 'submit_club_application', [applicationPayload('innovation-club', { resumeStoragePath: path })]);
      assert.equal(app.resume_storage_path, path);
      await db.rpc(u, 'set_consent', ['resume_processing', false, 'privacy_center']);
      assert.equal((await one(db, 'select resume_storage_path p from public.club_applications where id = $1', [app.id])).p, null);
      const queued = await one(db, `select reason, done_at from public.storage_deletion_queue where bucket = 'club-resumes' and path = $1`, [path]);
      assert.equal(queued.reason, 'consent_withdrawn');
    });

    it('withdrawing application consent ends memberships and erases applications; community access stops', async () => {
      const m = await makeMember(db);
      const general = await channelId(db, 'general');
      assert.equal(await readable(db, m, general), true);
      await db.rpc(m, 'set_consent', ['club_application', false, 'privacy_center']);
      assert.equal((await one(db, 'select count(*)::int n from public.club_applications where student_id = $1', [m.id])).n, 0);
      assert.equal((await one(db, 'select count(*)::int n from public.club_memberships where student_id = $1', [m.id])).n, 0);
      assert.equal(await readable(db, m, general), false);
    });

    it('withdrawing community consent suspends reading and posting and rotates realtime topics; re-granting restores', async () => {
      const m = await makeMember(db);
      const general = await channelId(db, 'general');
      const before = (await one(db, 'select topic_key from public.community_channels where id = $1', [general])).topic_key;
      await db.rpc(m, 'set_consent', ['community_participation', false, 'privacy_center']);
      assert.equal(await readable(db, m, general), false);
      await expectError(send(db, m, general, 'x'), /consent_required|forbidden/);
      await expectError(db.rpc(m, 'get_realtime_topic', [general, null]), /forbidden|not allowed/i);
      const afterKey = (await one(db, 'select topic_key from public.community_channels where id = $1', [general])).topic_key;
      assert.notEqual(afterKey, before, 'topics rotated so the existing subscription stops receiving');
      await db.rpc(m, 'set_consent', ['community_participation', true, 'privacy_center']);
      assert.equal(await readable(db, m, general), true);
    });

    it('keeps consent records append-only and free of device data', async () => {
      const u = await freshUser(db);
      await db.rpc(u, 'set_consent', ['marketing_updates', true, 'privacy_center']);
      await expectError(q(db, `update public.consent_records set action = 'withdrawn' where user_id = $1`, [u.id]), /immutable/);
      const cols = (await q(db, `select column_name from information_schema.columns where table_name = 'consent_records'`)).rows.map((r) => r.column_name);
      for (const banned of ['ip', 'ip_address', 'user_agent', 'fingerprint', 'device_id']) assert.ok(!cols.includes(banned));
    });
  });

  describe('roles and isolation', () => {
    it('refuses self-assigned privileges and logs every grant', async () => {
      const u = await db.createUser(`r-${tag()}@teklozy.test`);
      await expectError(db.as(u, (c) => c.query(`insert into public.platform_user_permissions (user_id, permission) values ($1, 'privacy_officer')`, [u.id])), /permission denied/);
      await expectError(db.as(u, (c) => c.query(`update public.profiles set role = 'management' where id = $1`, [u.id])), /permission denied/);
      await expectError(db.as(u, (c) => c.query(`update public.club_memberships set community_role = 'owner'`)), /permission denied/);
      await expectError(db.as(u, (c) => c.query('select * from public.security_events')), /permission denied/);
      await grant(db, u, 'handle_grievances');
      const ev = await one(db, `select count(*)::int n from public.security_events where event_type = 'privilege.granted' and subject_id = $1`, [u.id]);
      assert.equal(ev.n, 1);
    });

    it('exports only the requester\'s data', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      await send(db, alice, general, 'alice own words');
      await send(db, bob, general, 'bob private words');
      const text = JSON.stringify(await db.rpc(alice, 'export_my_data_v2'));
      assert.ok(text.includes('alice own words'));
      assert.ok(!text.includes('bob private words') && !text.includes(bob.email));
    });

    it('keeps rights requests and the officer queue isolated', async () => {
      const a = await db.createUser(`ra-${tag()}@teklozy.test`);
      const b = await db.createUser(`rb-${tag()}@teklozy.test`);
      const req = await db.rpc(a, 'submit_privacy_request', ['correction', 'My college name is wrong']);
      await expectError(db.rpc(b, 'cancel_privacy_request', [req.id]), /can no longer be cancelled/);
      assert.equal((await db.rpc(b, 'list_my_privacy_requests')).length, 0);
      await expectError(db.rpc(await staff(db), 'list_privacy_requests', [null]), /not allowed/i);
    });

    it('requires an audited grant for reviewer résumé access', async () => {
      const student = await db.createUser(`rs-${tag()}@teklozy.test`);
      const other = await db.createUser(`ro-${tag()}@teklozy.test`);
      const app = await db.rpc(student, 'submit_club_application', [applicationPayload('innovation-club', { resumeStoragePath: `applicants/${student.id}/cv.pdf` })]);
      await expectError(db.rpc(other, 'authorize_resume_access', [app.id]), /not allowed/i);
    });
  });

  describe('erasure, holds and jobs', () => {
    async function dueErasure(user) {
      const req = await db.rpc(user, 'request_account_erasure', [null]);
      await q(db, `update public.privacy_requests set scheduled_for = now() - interval '1 minute' where id = $1`, [req.id]);
      return req;
    }

    it('erases across tables, storage and auth through retryable steps, keeping others\' history', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const mine = await send(db, alice, general, `hi @${bob.username} from alice`);
      const reply = await send(db, bob, general, `@${alice.username} replying`, { replyTo: mine.id });
      await q(db, `insert into public.message_attachments (id, message_id, uploader_id, storage_path, file_name, declared_mime, verified_mime, size_bytes, status)
                   values (gen_random_uuid(), $1, $2, $3, 'a.png', 'image/png', 'image/png', 10, 'ready')`, [mine.id, alice.id, `x/${alice.id}/a.png`]).catch(() => {});

      const req = await db.rpc(alice, 'request_account_erasure', [null]);
      assert.deepEqual((await q(db, 'select public.run_due_erasures(10) r')).rows[0].r, [], 'cancellation window respected');
      await q(db, `update public.privacy_requests set scheduled_for = now() - interval '1 minute' where id = $1`, [req.id]);
      await q(db, 'select public.run_due_erasures(10)');
      assert.equal((await one(db, 'select status from public.privacy_requests where id = $1', [req.id])).status, 'awaiting_external');

      const msg = await one(db, 'select author_id, content, deletion_kind from public.messages where id = $1', [mine.id]);
      assert.deepEqual(msg, { author_id: null, content: '', deletion_kind: 'account_erased' });
      assert.equal((await one(db, 'select content from public.messages where id = $1', [reply.id])).content, `@${alice.username} replying`);
      const view = await db.rpc(bob, 'get_messages_by_ids', [[reply.id]]);
      const r = (Array.isArray(view) ? view : view.messages)[0];
      assert.equal(r.reply_to.excerpt, null, 'quoted preview of the erased message is gone');
      assert.equal((await one(db, 'select count(*)::int n from public.message_mentions where mentioned_user_id = $1', [alice.id])).n, 0);
      for (const [table, col] of [['club_applications', 'student_id'], ['club_memberships', 'student_id'], ['community_profiles', 'user_id'], ['age_declarations', 'user_id']]) {
        assert.equal((await one(db, `select count(*)::int n from public.${table} where ${col} = $1`, [alice.id])).n, 0, table);
      }
      const holdCols = (await q(db, `select column_name from information_schema.columns where table_name = 'username_holds'`)).rows.map((x) => x.column_name);
      assert.ok(!holdCols.includes('username'), 'only a hash of the username is kept');
      const imposter = await makeMember(db, { withProfile: false });
      await expectError(db.rpc(imposter, 'claim_username', [alice.username, null, 'sky']), /reserved|taken|unavailable/i);

      // External step: not complete until storage is drained and Auth user deleted.
      assert.equal((await one(db, 'select public.complete_erasure($1) ok', [req.id])).ok, false);
      const claimed = (await q(db, 'select * from public.claim_storage_deletions(100)')).rows;
      await q(db, 'select public.complete_storage_deletions($1::bigint[])', [claimed.map((c) => c.id)]);
      assert.equal((await one(db, 'select public.complete_erasure($1) ok', [req.id])).ok, false, 'auth user still exists');
      await q(db, 'delete from auth.users where id = $1', [alice.id]);
      assert.equal((await one(db, 'select public.complete_erasure($1) ok', [req.id])).ok, true);
      assert.equal((await one(db, 'select public.complete_erasure($1) ok', [req.id])).ok, false, 'idempotent');
      assert.equal((await one(db, 'select status from public.privacy_requests where id = $1', [req.id])).status, 'completed');
    });

    it('processes each due erasure exactly once under concurrent workers', async () => {
      const users = await Promise.all([1, 2, 3, 4].map(() => makeMember(db)));
      for (const u of users) await dueErasure(u);
      const results = await Promise.all([1, 2, 3].map(() => db.pool.query('select public.run_due_erasures(10) r')));
      const processed = results.flatMap((r) => r.rows[0].r.map((x) => x.reference));
      assert.equal(new Set(processed).size, processed.length, 'no request processed twice');
      const n = await one(db, `select count(*)::int n from public.privacy_request_events e join public.privacy_requests r on r.id = e.request_id
                               where e.event = 'erased_in_database' and r.user_id = any($1)`, [users.map((u) => u.id)]);
      assert.equal(n.n, 4);
    });

    it('gives concurrent storage workers disjoint batches', async () => {
      for (let i = 0; i < 30; i += 1) await q(db, `select public.queue_storage_deletion('club-resumes', $1, null, 'test')`, [`t/${tag()}.pdf`]);
      const batches = await Promise.all([1, 2, 3].map(() => db.pool.query('select id from public.claim_storage_deletions(10)')));
      const ids = batches.flatMap((b) => b.rows.map((r) => r.id));
      assert.equal(new Set(ids).size, ids.length);
    });

    it('applies scoped legal holds with owner and review date, and resumes erasure on release', async () => {
      const u = await makeMember(db);
      const general = await channelId(db, 'general');
      const kept = await send(db, u, general, 'evidence message');
      const po = await officer(db);
      const notOfficer = await db.createUser(`no-${tag()}@teklozy.test`);
      await expectError(db.rpc(po, 'place_legal_hold', [u.id, 'messages', 'Police preservation request', 'REF-1', 60, notOfficer.id, 30, null]), /owner must be a privacy officer/);
      await expectError(db.rpc(po, 'place_legal_hold', [u.id, 'messages', 'Police preservation request', 'REF-1', 60, po.id, 120, null]), /review date/);
      const holdId = await db.rpc(po, 'place_legal_hold', [u.id, 'messages', 'Police preservation request', 'REF-1', 60, po.id, 30, null]);
      const req = await dueErasure(u);
      await q(db, 'select public.run_due_erasures(10)');
      assert.equal((await one(db, 'select status from public.privacy_requests where id = $1', [req.id])).status, 'on_hold');
      assert.equal((await one(db, 'select content from public.messages where id = $1', [kept.id])).content, 'evidence message', 'held scope kept');
      assert.equal((await one(db, 'select count(*)::int n from public.club_applications where student_id = $1', [u.id])).n, 0, 'unheld scope erased');
      await db.rpc(po, 'review_legal_hold', [holdId, 'Investigation still open per officer', 30]);
      await db.rpc(po, 'release_legal_hold', [holdId, 'Order lapsed']);
      assert.equal((await one(db, 'select status from public.privacy_requests where id = $1', [req.id])).status, 'scheduled');
      await q(db, 'select public.run_due_erasures(10)');
      assert.equal((await one(db, 'select content from public.messages where id = $1', [kept.id])).content, '');
      const events = (await q(db, `select event_type from public.security_events where object_ref = $1 order by id`, [holdId])).rows.map((r) => r.event_type);
      assert.deepEqual(events, ['legal_hold.placed', 'legal_hold.reviewed', 'legal_hold.released']);
    });

    it('keeps jobs away from browser roles', async () => {
      const u = await db.createUser(`g-${tag()}@teklozy.test`);
      for (const [fn, args] of [['perform_account_erasure', [u.id, null]], ['run_retention_all', [false]], ['claim_storage_deletions', [10]],
        ['claim_notifications', [10]], ['escalate_overdue_grievances', []], ['record_restore_test', ['local_test', 'x', null, 'x', null]]]) {
        await expectError(db.rpc(u, fn, args), /permission denied/);
      }
      await expectError(db.rpc(null, 'run_due_erasures', [10]), /permission denied/);
    });
  });

  describe('retention', () => {
    it('refuses periods below statutory minimums', async () => {
      const po = await officer(db);
      await expectError(db.rpc(po, 'approve_retention_policy', ['security_events', '30 days']), /cannot be shorter/);
      await expectError(db.rpc(po, 'approve_retention_policy', ['message_reports_resolved', '30 days']), /cannot be shorter/);
    });

    it('has a working cleanup path for every category once approved, and respects holds and dry runs', async () => {
      const po = await officer(db);
      const cats = (await q(db, 'select category, retention from public.retention_policies')).rows;
      const old = await db.createUser(`old-${tag()}@teklozy.test`);
      const held = await db.createUser(`held-${tag()}@teklozy.test`);
      const a1 = await db.rpc(old, 'submit_club_application', [applicationPayload('ai-data-club')]);
      const a2 = await db.rpc(held, 'submit_club_application', [applicationPayload('ai-data-club')]);
      await q(db, `update public.club_applications set status = 'Rejected', updated_at = now() - interval '3 years' where id = any($1)`, [[a1.id, a2.id]]);
      await db.rpc(po, 'place_legal_hold', [held.id, 'applications', 'Dispute about admission decision', null, 60, po.id, 30, null]);
      await q(db, `insert into public.security_events (event_type, occurred_at) values ('test.old', now() - interval '3 years')`);
      await q(db, `insert into public.contact_submissions (full_name, email, topic, message, created_at) values ('Old Person', 'old@example.test', 'Other', 'An old enquiry message', now() - interval '3 years')`);

      for (const c of cats) await db.rpc(po, 'approve_retention_policy', [c.category, c.retention]);
      const dry = (await q(db, 'select public.run_retention_all(true) r')).rows[0].r;
      assert.equal((await one(db, 'select count(*)::int n from public.club_applications where id = any($1)', [[a1.id, a2.id]])).n, 2, 'dry run deletes nothing');
      const res = (await q(db, 'select public.run_retention_all(false) r')).rows[0].r;
      const handled = new Set([...Object.keys(res), 'resumes_after_decision', 'registration_retention']);
      for (const c of cats) assert.ok(handled.has(c.category) || c.category in dry, `no cleanup path for ${c.category}`);
      assert.deepEqual((await q(db, 'select id from public.club_applications where id = any($1)', [[a1.id, a2.id]])).rows.map((r) => r.id), [a2.id]);
      assert.equal((await one(db, `select count(*)::int n from public.security_events where event_type = 'test.old'`)).n, 0);
      assert.equal((await one(db, `select count(*)::int n from public.contact_submissions where email = 'old@example.test'`)).n, 0);
      // reset approvals for the remaining tests
      await q(db, `update public.retention_policies set status = 'proposed'`);
    });
  });

  describe('grievances', () => {
    it('issues a high-entropy tracking token; guessed references and wrong tokens reveal nothing', async () => {
      await expectError(grievance(db, null, 'copyright', 'My photo was reposted', { name: 'Owner' }), /valid e-mail/);
      await expectError(grievance(db, null, 'lawful_order', 'Order text here', { email: 'x@example.test' }), /category/);
      const ack = await grievance(db, null, 'copyright', 'My photo was reposted without permission', { email: 'owner@example.test' });
      assert.match(ack.tracking_token, /^[0-9a-f]{64}$/);
      assert.equal(await db.rpc(null, 'get_grievance_status', [ack.reference, null]), null);
      assert.equal(await db.rpc(null, 'get_grievance_status', [ack.reference, 'owner@example.test']), null, 'e-mail is not a credential');
      assert.equal(await db.rpc(null, 'get_grievance_status', [ack.reference, '0'.repeat(64)]), null);
      assert.equal(await db.rpc(null, 'get_grievance_status', ['GRV-2026-00000000', ack.tracking_token]), null);
      const ok = await db.rpc(null, 'get_grievance_status', [ack.reference.toLowerCase(), ack.tracking_token]);
      assert.equal(ok.reference, ack.reference);
      for (const k of ['description', 'reporter_email', 'category', 'subject_user_id']) assert.equal(ok[k], undefined, `status must not expose ${k}`);
      const stored = await one(db, 'select tracking_token_sha256 from public.grievance_cases where reference = $1', [ack.reference]);
      assert.notEqual(stored.tracking_token_sha256, ack.tracking_token);
      for (let i = 0; i < 20; i += 1) await db.rpc(null, 'get_grievance_status', [ack.reference, 'x']).catch(() => {});
      await expectError(db.rpc(null, 'get_grievance_status', [ack.reference, ack.tracking_token]), /rate_limited/);
    });

    it('computes verified deadlines per category and requires attestation for 2-hour complaints', async () => {
      const u = await db.createUser(`gd-${tag()}@teklozy.test`);
      await expectError(grievance(db, u, 'ncii', 'An intimate image of me was posted'), /shows you/);
      const ncii = await grievance(db, u, 'ncii', 'An intimate image of me was posted', { attested: true });
      const csam = await grievance(db, u, 'csam', 'Abuse material seen in a channel');
      const copy = await grievance(db, u, 'copyright', 'Someone copied my code');
      const hours = (r) => (new Date(r.resolve_due_at) - Date.now()) / 3.6e6;
      assert.ok(hours(ncii) > 1.9 && hours(ncii) <= 2.01);
      assert.ok(hours(csam) > 35.9 && hours(csam) <= 36.01, 'CSAM: statutory 36 h (internal 2 h target is separate)');
      assert.ok(hours(copy) > 167 && hours(copy) <= 168.01);
      const target = await one(db, 'select target_due_at - created_at t from public.grievance_cases where reference = $1', [csam.reference]);
      assert.equal(target.t.hours, 2);
    });

    it('logs lawful orders with the clock starting at receipt', async () => {
      const h = await staff(db);
      await expectError(db.rpc(h, 'log_lawful_order', ['lawful_order', new Date().toISOString(), 'CO-1', false, 'Takedown order for a channel post']), /Verify the issuing authority/);
      const received = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const ord = await db.rpc(h, 'log_lawful_order', ['lawful_order', received, 'HC-123/2026', true, 'Takedown order for a channel post']);
      const due = (new Date(ord.resolve_due_at) - new Date(received)) / 3.6e6;
      assert.equal(due, 3);
      const info = await db.rpc(h, 'log_lawful_order', ['information_request', received, 'IO-9', true, 'Information order for an account']);
      assert.equal((new Date(info.resolve_due_at) - new Date(received)) / 3.6e6, 72);
    });

    it('limits automatic hiding, preserves evidence, restricts access and needs a human decision', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const msgs = [];
      for (let i = 0; i < 4; i += 1) msgs.push(await send(db, alice, general, `questionable content ${i}`));
      const outsider = await db.createUser(`go-${tag()}@teklozy.test`);
      await expectError(grievance(db, outsider, 'ncii', 'This shows me without consent', { messageId: msgs[0].id, attested: true }), /not found/i);
      const acks = [];
      for (const m of msgs) acks.push(await grievance(db, bob, 'ncii', 'This shows me without consent', { messageId: m.id, attested: true }));
      assert.deepEqual(acks.map((a) => a.hidden_pending_review), [true, true, true, false], 'at most 3 automatic hides per reporter per day');
      const view = await db.rpc(bob, 'get_messages_by_ids', [[msgs[0].id]]);
      assert.equal((Array.isArray(view) ? view : view.messages)[0].content, null);

      await expectError(db.rpc(alice, 'list_grievance_cases', [null]), /not allowed/i);
      const handler = await staff(db);
      const queue = await db.rpc(handler, 'list_grievance_cases', [null]);
      const item = queue.cases.find((c) => c.reference === acks[0].reference);
      const detail = await db.rpc(handler, 'get_grievance_case', [item.id]);
      assert.equal(detail.evidence[0].content, 'questionable content 0', 'evidence snapshot preserved');
      assert.equal(detail.tracking_token_sha256, undefined);
      await expectError(db.rpc(handler, 'update_grievance_case', [item.id, 'action_taken', 'n', true, null, null, 'remove']), /decision/);
      await db.rpc(handler, 'update_grievance_case', [item.id, 'action_taken', 'Removed', true, 'Violates NCII rule', 'We removed the content.', 'remove']);
      const outbox = (await q(db, 'select kind, reference, recipient_user_id from public.notification_outbox where reference = $1', [acks[0].reference])).rows;
      assert.deepEqual(outbox.map((o) => o.kind).sort(), ['content_actioned', 'grievance_update']);
      const status = await db.rpc(bob, 'get_grievance_status', [acks[0].reference, null]);
      assert.equal(status.decision_note, 'We removed the content.');
      assert.ok(!JSON.stringify(status).includes('Violates NCII rule'));

      // False report: restore.
      const item2 = queue.cases.find((c) => c.reference === acks[1].reference);
      await db.rpc(handler, 'update_grievance_case', [item2.id, 'no_action', 'Reviewed', true, 'Not the reporter, no violation', 'No action was needed.', 'restore']);
      const back = await db.rpc(bob, 'get_messages_by_ids', [[msgs[1].id]]);
      assert.equal((Array.isArray(back) ? back : back.messages)[0].content, 'questionable content 1');

      // Appeal by the affected author; not by an unrelated user.
      const appeal = await grievance(db, alice, 'account', 'I disagree with this removal decision', { appeal: acks[0].reference });
      assert.ok(appeal.reference);
      await expectError(grievance(db, outsider, 'account', 'I want to appeal this too', { appeal: acks[0].reference }), /only appeal/);
    });

    it('hides CSAM content even from handlers and stops a party deciding their own case', async () => {
      const alice = await makeMember(db);
      const bob = await makeMember(db);
      const general = await channelId(db, 'general');
      const m = await send(db, alice, general, 'material described as csam');
      const ack = await grievance(db, bob, 'csam', 'Reporting abuse material here', { messageId: m.id });
      const handler = await staff(db);
      const item = (await db.rpc(handler, 'list_grievance_cases', [null])).cases.find((c) => c.reference === ack.reference);
      const detail = await db.rpc(handler, 'get_grievance_case', [item.id]);
      assert.equal(detail.message.content, null);
      assert.equal(detail.evidence[0].content, null);
      await grant(db, bob, 'handle_grievances');
      await expectError(db.rpc(bob, 'update_grievance_case', [item.id, 'no_action', 'x', false, 'mine', null, null]), /party to/);
    });

    it('assigns ownership, escalates overdue cases once and queues reference-only staff alerts', async () => {
      const u = await db.createUser(`ge-${tag()}@teklozy.test`);
      const ack = await grievance(db, u, 'privacy', 'Please explain how my data is used');
      const handler = await staff(db);
      const c = await one(db, 'select id from public.grievance_cases where reference = $1', [ack.reference]);
      await expectError(db.rpc(handler, 'assign_grievance_case', [c.id, u.id]), /must be a grievance handler/);
      await db.rpc(handler, 'assign_grievance_case', [c.id, handler.id]);
      await q(db, `update public.grievance_cases set resolve_due_at = now() - interval '1 hour' where id = $1`, [c.id]);
      const first = (await one(db, 'select public.escalate_overdue_grievances() n')).n;
      const second = (await one(db, 'select public.escalate_overdue_grievances() n')).n;
      assert.ok(first >= 1);
      assert.equal(second, 0);
      const alert = await one(db, `select reference, recipient_email from public.notification_outbox where kind = 'staff_escalation' and reference = $1`, [ack.reference]);
      assert.equal(alert.reference, ack.reference);
    });

    it('retries notification delivery with backoff and marks failures visibly', async () => {
      const u = await db.createUser(`gn-${tag()}@teklozy.test`);
      await q(db, `insert into public.notification_outbox (kind, recipient_user_id, reference) values ('grievance_update', $1, 'GRV-TEST-NOTIFY')`, [u.id]);
      for (let i = 0; i < 8; i += 1) {
        await q(db, `update public.notification_outbox set next_attempt_at = now() where reference = 'GRV-TEST-NOTIFY'`);
        const claimed = (await q(db, `select * from public.claim_notifications(50) where reference = 'GRV-TEST-NOTIFY'`)).rows;
        assert.equal(claimed.length, 1);
        assert.equal(claimed[0].recipient_email, u.email, 'address resolved at send time');
        await q(db, 'select public.complete_notification($1, false, $2)', [claimed[0].id, 'no_delivery_channel']);
      }
      const row = await one(db, `select status, attempts, last_error from public.notification_outbox where reference = 'GRV-TEST-NOTIFY'`);
      assert.deepEqual(row, { status: 'failed', attempts: 8, last_error: 'no_delivery_channel' });
    });
  });

  describe('log redaction', () => {
    it('never copies message bodies, complaint text or credentials into security or access logs', async () => {
      const a = await makeMember(db);
      const general = await channelId(db, 'general');
      const secret = `SECRET-BODY-${tag()}`;
      const m = await send(db, a, general, secret);
      const b = await makeMember(db);
      await grievance(db, b, 'harassment', `COMPLAINT-TEXT-${secret}`, { messageId: m.id });
      for (const table of ['security_events', 'sensitive_access_log', 'notification_outbox', 'storage_deletion_queue', 'retention_runs']) {
        const { rows } = await q(db, `select t::text as s from public.${table} t`);
        assert.ok(rows.every((r) => !r.s.includes(secret)), `${table} contains private content`);
      }
    });
  });
});

describe('launch blockers enforced [local database, no effective policies]', () => {
  let db;
  before(async () => { db = await startDatabase({ effectivePolicies: false }); });
  after(async () => db?.stop());

  it('refuses onboarding while only draft policies exist', async () => {
    const u = await db.createUser(`d-${tag()}@teklozy.test`);
    await expectError(db.rpc(u, 'submit_club_application', [applicationPayload(CLUB)]), /policies_not_in_effect/);
    const status = await db.rpc(u, 'get_my_policy_status');
    assert.ok(status.policies.every((p) => !p.in_force && /-draft/.test(p.current_version)));
  });

  it('keeps the eligibility policy unset by default in a fresh database', async () => {
    const db2 = await startDatabase({ eligibility: null, effectivePolicies: false });
    try {
      const row = await db2.admin.query(`select value->>'mode' m from public.platform_settings where key = 'eligibility'`);
      assert.equal(row.rows[0].m, 'not_configured');
      const procs = await db2.admin.query(`select count(*)::int n from public.verification_procedures where status = 'approved'`);
      assert.equal(procs.rows[0].n, 0, 'no procedure is pre-approved');
    } finally {
      await db2.stop();
    }
  });
});
