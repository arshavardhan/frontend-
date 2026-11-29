// RELEASE CONFIGURATION TESTS (communication deferred, migration 202611300001).
// Proves the deferred features are off at the database and that the active
// club journey works without any community profile, channel or username.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError, applicationPayload, resetRateLimits, staff } from './harness/fixtures.mjs';

const tag = () => randomUUID().slice(0, 8);

describe('release scope: communication deferred', () => {
  let db;
  let clubs;
  before(async () => {
    db = await startDatabase(); // release configuration
    clubs = (await db.admin.query('select id from public.clubs order by id')).rows.map((r) => r.id);
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  const apply = (user, club) => db.rpc(user, 'submit_club_application', [applicationPayload(club)]);
  const review = async (appId, status) => db.rpc(await staff(db), 'review_club_application', [appId, status, null]);
  const places = (user) => db.rpc(user, 'get_my_club_places');

  describe('communication is switched off server-side', () => {
    it('reports communication disabled and makes Realtime emits no-ops', async () => {
      const { rows } = await db.admin.query(`select public.communication_enabled() on_, value from public.platform_settings where key = 'communication'`);
      assert.deepEqual(rows[0], { on_: false, value: { enabled: false } });
      await db.admin.query('truncate realtime.messages');
      await db.admin.query(`select public.emit_realtime('u:test', 'access_changed', '{}'::jsonb)`);
      assert.equal((await db.admin.query('select count(*)::int n from realtime.messages')).rows[0].n, 0);
    });

    it('refuses every chat, DM, presence, channel, attachment and feed RPC to signed-in users and visitors', async () => {
      const u = await db.createUser(`gate-${tag()}@teklozy.test`);
      const calls = [
        ['claim_username', ["'someone'", 'null', 'null']],
        ['get_my_community_state', []],
        ['list_community_clubs', []],
        ['send_message', ["gen_random_uuid()", "'hi'", 'null', 'null', 'null', 'null']],
        ['presence_heartbeat', ['gen_random_uuid()']],
        ['signal_typing', ['null', 'null']],
        ['open_direct_conversation', ['gen_random_uuid()']],
        ['create_attachment_upload', ["'a.png'", "'image/png'", '10', 'null', 'null']],
        ['list_club_announcements', ["'dev-club'", 'null', 'null', '10']],
        ['publish_club_announcement', ["'dev-club'", "'t'", "'b'", 'false', "'members'", 'null']],
        ['get_badges', []],
        ['report_client_metrics', ["'{}'::jsonb"]],
      ];
      for (const who of [u, null]) {
        for (const [fn, args] of calls) {
          await expectError(db.as(who, (c) => c.query(`select public.${fn}(${args.join(', ')})`)), /permission denied for function/);
        }
      }
      const policies = (await db.admin.query(`select policyname from pg_policies where policyname in
        ('teklozy community receive', 'community attachments read', 'community attachments upload')`)).rows;
      assert.deepEqual(policies, []);
      await expectError(db.as(u, (c) => c.query('select * from public.channel_members')), /permission denied/);
    });

    it('can be switched back on by the enable script (deferred code is preserved)', async () => {
      const db2 = await startDatabase({ communication: true });
      try {
        const { rows } = await db2.admin.query(`select public.communication_enabled() on_,
          has_function_privilege('authenticated', 'public.send_message(uuid,text,uuid,uuid,uuid,uuid[])', 'execute') send`);
        assert.deepEqual(rows[0], { on_: true, send: true });
      } finally {
        await db2.stop();
      }
    });
  });

  describe('club journey without any community step', () => {
    it('applies, is reviewed and becomes a member with no username, community profile or guidelines acceptance', async () => {
      const u = await db.createUser(`journey-${tag()}@teklozy.test`);
      await db.admin.query(`delete from public.policy_acceptances where user_id = $1 and policy_slug = 'community_guidelines'`, [u.id]);
      await db.admin.query(`delete from public.consent_records where user_id = $1 and purpose_key = 'community_participation'`, [u.id]);
      assert.equal((await db.admin.query('select count(*)::int n from public.community_profiles where user_id = $1', [u.id])).rows[0].n, 0);
      const app = await apply(u, clubs[0]);
      assert.equal(app.status, 'Submitted');
      assert.equal((await places(u)).used, 1);
      // Another student cannot see it.
      const other = await db.createUser(`journey-other-${tag()}@teklozy.test`);
      const leak = await db.as(other, (c) => c.query('select id from public.club_applications where id = $1', [app.id]));
      assert.equal(leak.rowCount, 0);
      await review(app.id, 'Accepted');
      const mine = await db.as(u, (c) => c.query(`select m.status from public.club_memberships m where m.student_id = $1`, [u.id]));
      assert.deepEqual(mine.rows.map((r) => r.status), ['Active']);
      assert.equal((await places(u)).used, 1, 'approval converts the place, it does not add one');
      assert.equal((await db.admin.query('select count(*)::int n from public.community_profiles where user_id = $1', [u.id])).rows[0].n, 0);
      // Audit trail of the decision.
      const audit = await db.admin.query(`select action from public.membership_audit_log where application_id = $1 order by created_at`, [app.id]);
      assert.ok(audit.rows.some((r) => /accept|approve|review/i.test(r.action)), JSON.stringify(audit.rows));
    });

    it('rejected and withdrawn applications free their place; a third reservation is refused with a clear message', async () => {
      const u = await db.createUser(`places-${tag()}@teklozy.test`);
      const a = await apply(u, clubs[0]);
      const b = await apply(u, clubs[1]);
      const err = await expectError(apply(u, clubs[2]), /club_place_limit/);
      assert.match(err.hint, /at most 2 clubs/);
      await review(a.id, 'Rejected');
      assert.equal((await places(u)).used, 1);
      await db.rpc(u, 'withdraw_club_application', [b.id]);
      assert.equal((await places(u)).used, 0);
      await apply(u, clubs[2]);
      await apply(u, clubs[3]);
      assert.equal((await places(u)).used, 2);
      // History stays visible to the student.
      const history = await db.as(u, (c) => c.query('select status from public.club_applications where student_id = $1 order by created_at', [u.id]));
      assert.deepEqual(history.rows.map((r) => r.status), ['Rejected', 'Withdrawn', 'Submitted', 'Submitted']);
    });

    it('enforces two places on administrative membership creation and imported applications', async () => {
      const u = await db.createUser(`admin-${tag()}@teklozy.test`);
      await apply(u, clubs[0]);
      await apply(u, clubs[1]);
      // Direct back-office insert of a membership for a third club.
      await expectError(db.admin.query(
        `insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college, status)
         values ($1, $2, 'X', $3, 'X', 'x@example.test', 'C', 'Active')`, [`MBR-${tag()}`, clubs[2], u.id]), /club_place_limit/);
      // Imported pending application for a third club.
      const cols = ['id', 'club_id', 'club_name', 'student_id', 'full_name', 'email', 'phone', 'college', 'degree', 'branch', 'current_year',
        'graduation_year', 'location', 'current_course', 'specialization', 'relevant_coursework', 'academic_projects_summary',
        'certifications', 'primary_interest', 'reason_for_joining', 'learning_goals', 'expected_contributions', 'hackathon_experience',
        'hours_per_week', 'work_mode_preference', 'status'];
      const vals = [`IMP-${tag()}`, clubs[2], 'X', u.id, 'X', 'x@example.test', '1', 'C', 'B', 'B', '1', '2028', 'L', 'C', 'S', 'R', 'A',
        'C', 'P', 'R', 'L', 'E', 'H', '4', 'Remote', 'Submitted'];
      await expectError(db.admin.query(`insert into public.club_applications (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals),
        /club_place_limit/);
      const { rows } = await db.admin.query(`select count(*)::int n from public.club_applications where student_id = $1 and club_id = $2`, [u.id, clubs[2]]);
      assert.equal(rows[0].n, 0);
    });

    it('lets students leave a club and see membership history; leaving frees the place', async () => {
      const u = await db.createUser(`leave-${tag()}@teklozy.test`);
      const a = await apply(u, clubs[4]);
      await review(a.id, 'Accepted');
      await db.rpc(u, 'leave_club', [clubs[4]]);
      assert.equal((await places(u)).used, 0);
      const m = await db.as(u, (c) => c.query('select status from public.club_memberships where student_id = $1', [u.id]));
      assert.deepEqual(m.rows.map((r) => r.status), ['Inactive']);
    });

    it('reports existing over-limit users without deleting anything', async () => {
      // Simulate a legacy violation (inserted before the guard existed) by bypassing triggers.
      const u = await db.createUser(`legacy-${tag()}@teklozy.test`);
      await db.admin.query('set session_replication_role = replica');
      try {
        for (const club of clubs.slice(0, 3)) {
          await db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college, status)
            values ($1, $2, 'X', $3, 'X', 'x@example.test', 'C', 'Active')`, [`LEG-${tag()}`, club, u.id]);
        }
      } finally {
        await db.admin.query('set session_replication_role = origin');
      }
      const before = (await db.admin.query('select count(*)::int n from public.club_memberships where student_id = $1', [u.id])).rows[0].n;
      await db.admin.query('select public.audit_club_places()');
      const flagged = await db.admin.query('select places_used from public.club_place_audit where user_id = $1', [u.id]);
      assert.equal(flagged.rows.at(-1).places_used, 3);
      const after = (await db.admin.query('select count(*)::int n from public.club_memberships where student_id = $1', [u.id])).rows[0].n;
      assert.equal(after, before, 'nothing deleted');
    });
  });

  describe('privacy covers the active release features', () => {
    let n = 0;
    const team = async (user) => {
      n += 1;
      return db.as(user, async (c) => (await c.query('select public.upsert_my_hackathon_registration($1) r', [{
        eventId: 'teklozy-hackathon-2026', teamName: `Privacy Team ${n}`, challengeDomain: 'Finance', challengeName: 'NetPay',
        leaderName: `Leader ${n}`, leaderEmail: user.email, leaderPhone: '9876543210', leaderCollege: 'CIET',
        members: [{ fullName: `Mate ${n}`, email: `mate${n}-${tag()}@example.test`, phone: '9123456789', college: 'CIET' }],
      }])).rows[0].r);
    };
    const openCheckout = () => db.admin.query(`update payments.event_config set capacity_unit = 'participants', terms_version = 'v1',
      refund_policy_url = 'https://example.test/r', tax_note = 'TEST', over_capacity_action = 'waitlist', checkout_enabled = true,
      registration_deadline = now() + interval '7 days' where event_id = 'teklozy-hackathon-2026'`);
    const closeCheckout = () => db.admin.query(`update payments.event_config set capacity_unit = null, terms_version = null,
      refund_policy_url = null, tax_note = null, over_capacity_action = null, checkout_enabled = false where event_id = 'teklozy-hackathon-2026'`);

    it('exports the requester\'s applications, hackathon team and payments, and nothing of other users', async () => {
      const alice = await db.createUser(`exp-a-${tag()}@teklozy.test`);
      const bob = await db.createUser(`exp-b-${tag()}@teklozy.test`);
      await apply(alice, clubs[0]);
      const t = await team(alice);
      await team(bob);
      await openCheckout();
      try {
        await db.as(alice, (c) => c.query('select public.accept_hackathon_payment_terms($1, $2)', [t.reference, 'v1']));
        const begin = (await db.service((c) => c.query(`select payments.begin_attempt($1, $2, 'SANDBOX') r`, [t.reference, alice.id]))).rows[0].r;
        assert.equal(begin.outcome, 'new');
      } finally {
        await closeCheckout();
      }
      const exp = await db.rpc(alice, 'export_my_data_v3');
      const text = JSON.stringify(exp);
      assert.equal(exp.hackathon_registrations.length, 1);
      assert.equal(exp.hackathon_registrations[0].reference, t.reference);
      assert.equal(exp.hackathon_registrations[0].payment_attempts.length, 1);
      assert.ok(text.includes(clubs[0]), 'club application included');
      assert.ok(!text.includes(bob.email), 'no other user data');
      assert.ok(!/payment_session_id|idempotency_key/.test(text), 'no checkout secrets');
      await expectError(db.as(null, (c) => c.query('select public.export_my_data_v3()')), /permission denied/);
    });

    it('erasure deletes unpaid registrations and strips personal data from registrations with payment records', async () => {
      const unpaidUser = await db.createUser(`er-u-${tag()}@teklozy.test`);
      const paidUser = await db.createUser(`er-p-${tag()}@teklozy.test`);
      const unpaid = await team(unpaidUser);
      const paid = await team(paidUser);
      await openCheckout();
      let orderId;
      try {
        await db.as(paidUser, (c) => c.query('select public.accept_hackathon_payment_terms($1, $2)', [paid.reference, 'v1']));
        const begin = (await db.service((c) => c.query(`select payments.begin_attempt($1, $2, 'SANDBOX') r`, [paid.reference, paidUser.id]))).rows[0].r;
        orderId = begin.attempt.order_id;
        await db.service((c) => c.query(`select payments.record_order_created($1, 'cf1', 's1', 'ACTIVE', 30000, 'INR', null)`, [orderId]));
        await db.service((c) => c.query(`select payments.apply_provider_state($1, 'SANDBOX', 'PAID', 30000, 'INR', $2, 'test')`,
          [orderId, JSON.stringify([{ cf_payment_id: `p-${tag()}`, payment_status: 'SUCCESS', amount_minor: 30000, currency: 'INR' }])]));
      } finally {
        await closeCheckout();
      }
      for (const u of [unpaidUser, paidUser]) await db.admin.query('select public.perform_account_erasure($1, $2)', [u.id, 'TEST-ERASE']);
      const gone = await db.admin.query('select count(*)::int n from public.hackathon_teams where registration_id = $1', [unpaid.reference]);
      assert.equal(gone.rows[0].n, 0);
      const kept = (await db.admin.query('select * from public.hackathon_teams where registration_id = $1', [paid.reference])).rows[0];
      assert.equal(kept.payment_status, 'Paid');
      assert.equal(kept.leader_name, '[erased]');
      assert.match(kept.leader_email, /@invalid\.teklozy$/);
      assert.equal(kept.owner_user_id, null);
      assert.equal((await db.admin.query('select count(*)::int n from public.hackathon_participants where team_id = $1', [kept.id])).rows[0].n, 0);
      assert.equal((await db.admin.query('select count(*)::int n from payments.transactions where order_id = $1', [orderId])).rows[0].n, 1);
      const actors = (await db.admin.query('select distinct actor from payments.audit_log where registration_id = $1', [kept.id])).rows.map((r) => r.actor);
      assert.ok(!actors.some((a) => a.includes(paidUser.id)));
    });

    it('withdrawing application consent ends club applications and memberships (no community involvement)', async () => {
      const u = await db.createUser(`consent-${tag()}@teklozy.test`);
      const a = await apply(u, clubs[1]);
      await review(a.id, 'Accepted');
      await db.rpc(u, 'set_consent', ['club_application', false, 'privacy_center']);
      const left = await db.admin.query(`select status from public.club_memberships where student_id = $1`, [u.id]);
      assert.ok(left.rows.every((r) => r.status !== 'Active'));
      await expectError(apply(u, clubs[2]), /consent_required/);
    });
  });
});
