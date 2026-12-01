// Owner decisions for hackathon payments (migrations 202611300005, 202612010001) and the
// registration/payment edge cases. Mocked provider state; no Cashfree calls.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError } from './harness/fixtures.mjs';

const EVENT = 'teklozy-hackathon-2026';
const tag = () => randomUUID().slice(0, 8);

describe('hackathon business rules and edge cases', () => {
  let db;
  before(async () => { db = await startDatabase(); });
  after(async () => db?.stop());

  const svc = async (fn, ...args) => db.service(async (c) =>
    (await c.query(`select payments.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).rows[0].r);
  const save = (user, overrides = {}) => db.as(user, async (c) => (await c.query('select public.upsert_my_hackathon_registration($1) r', [{
    eventId: EVENT, teamName: `Team ${tag()}`, challengeDomain: 'Agriculture', challengeName: 'AquaShare',
    leaderName: 'Leader Person', leaderEmail: 'someone-else@example.test', leaderPhone: '9876543210', leaderCollege: 'CIET',
    members: [{ fullName: 'Mate One', email: `mate-${tag()}@example.test`, phone: '9123456789', college: 'CIET' }],
    ...overrides,
  }])).rows[0].r);
  const accept = (user, ref, v = 'hackathon-2026-v2') => db.as(user, (c) => c.query('select public.accept_hackathon_payment_terms($1, $2)', [ref, v]));
  const open = () => db.admin.query(`update payments.event_config set checkout_enabled = true, registration_deadline = now() + interval '7 days' where event_id = $1`, [EVENT]);
  const close = () => db.admin.query(`update payments.event_config set checkout_enabled = false where event_id = $1`, [EVENT]);
  const order = async (user, ref) => {
    const begin = await svc('begin_attempt', ref, user.id, 'SANDBOX');
    assert.equal(begin.outcome, 'new', JSON.stringify(begin));
    const id = begin.attempt.order_id;
    await svc('record_order_created', id, `cf-${tag()}`, `s-${tag()}`, 'ACTIVE', begin.attempt.amount_minor, 'INR', null);
    return { id, amount: begin.attempt.amount_minor };
  };
  const pay = (id, amount, extra = {}) => svc('apply_provider_state', id, 'SANDBOX', 'PAID', amount, 'INR',
    JSON.stringify([{ cf_payment_id: `p-${tag()}`, payment_status: 'SUCCESS', amount_minor: amount, currency: 'INR', ...extra }]), 'test');
  const staffUser = async () => db.createUser({ role: 'management' });

  it('ships the owner decisions; only the final checkout switch remains off', async () => {
    const cfg = await db.as(null, async (c) => (await c.query('select public.get_hackathon_checkout_config($1) r', [EVENT])).rows[0].r);
    assert.deepEqual(cfg.blockers, ['checkout_disabled']);
    assert.equal(cfg.checkoutAvailable, false);
    assert.equal(cfg.feePerParticipantMinor, 15000);
    assert.equal(cfg.termsVersion, 'hackathon-2026-v2');
    assert.equal(cfg.refundPolicyUrl, '/#hackathon-terms');
    assert.match(cfg.taxNote, /inclusive of all applicable taxes.*non-refundable/);
    const row = (await db.admin.query('select capacity_unit, over_capacity_action, refunds_enabled from payments.event_config where event_id = $1', [EVENT])).rows[0];
    assert.deepEqual(row, { capacity_unit: 'teams', over_capacity_action: 'admit', refunds_enabled: false });
  });

  it('makes the signed-in account the team leader, whatever e-mail the browser sends', async () => {
    const leader = await db.createUser({});
    const s = await save(leader);
    assert.equal(s.leaderEmail, leader.email.toLowerCase());
    // A second leader cannot register someone else's account as leader either.
    const other = await db.createUser({});
    const s2 = await save(other, { leaderEmail: leader.email });
    assert.equal(s2.leaderEmail, other.email.toLowerCase());
    await expectError(db.as(null, (c) => c.query('select public.upsert_my_hackathon_registration($1)', [{}])), /permission denied/);
  });

  it('keeps one registration per leader (saving again updates it) and refuses a leader listed as a member elsewhere', async () => {
    const leader = await db.createUser({});
    const a = await save(leader);
    const b = await save(leader, { teamName: 'Renamed Team' });
    assert.equal(a.reference, b.reference);
    assert.equal(b.teamName, 'Renamed Team');
    const other = await db.createUser({});
    await expectError(save(other, { members: [{ fullName: 'Taken', email: leader.email, phone: '9123456789', college: 'CIET' }] }), /already registered/);
    await expectError(save(other, { members: [{ fullName: 'Me Again', email: other.email, phone: '9123456789', college: 'CIET' }] }), /different email/);
  });

  it('requires accepting the current terms, and again after the team changes', async () => {
    await open();
    try {
      const leader = await db.createUser({});
      const s = await save(leader);
      assert.equal((await svc('begin_attempt', s.reference, leader.id, 'SANDBOX')).reason, 'terms_not_accepted');
      await expectError(accept(leader, s.reference, 'old-version'), /changed/);
      await accept(leader, s.reference);
      await save(leader, { members: [
        { fullName: 'Mate A', email: `a-${tag()}@example.test`, phone: '9123456789', college: 'CIET' },
        { fullName: 'Mate B', email: `b-${tag()}@example.test`, phone: '9123456788', college: 'CIET' }] });
      const again = await svc('begin_attempt', s.reference, leader.id, 'SANDBOX');
      assert.equal(again.reason, 'terms_not_accepted', 'team change resets acceptance');
      await accept(leader, s.reference);
      const ok = await svc('begin_attempt', s.reference, leader.id, 'SANDBOX');
      assert.equal(ok.outcome, 'new');
      assert.equal(ok.attempt.amount_minor, 45000, '3 participants × ₹150');
    } finally { await close(); }
  });

  it('refuses the superseded v1 terms and makes an earlier v1 acceptance stop counting (terms v2)', async () => {
    await open();
    try {
      const leader = await db.createUser({});
      const s = await save(leader);
      await expectError(accept(leader, s.reference, 'hackathon-2026-v1'), /changed/);
      // Simulate a leader who accepted v1 before migration 202612010001 shipped.
      await db.admin.query(`update public.hackathon_teams set terms_version_accepted = 'hackathon-2026-v1', terms_accepted_at = now() where registration_id = $1`, [s.reference]);
      assert.equal((await svc('begin_attempt', s.reference, leader.id, 'SANDBOX')).reason, 'terms_not_accepted');
      await accept(leader, s.reference);
      assert.equal((await svc('begin_attempt', s.reference, leader.id, 'SANDBOX')).outcome, 'new');
    } finally { await close(); }
  });

  it('accepts more teams than the planning figure: paid teams are always confirmed', async () => {
    await db.admin.query(`update public.hackathon_teams set status = 'Cancelled' where event_id = $1`, [EVENT]);
    await db.admin.query(`update payments.event_config set capacity = 1 where event_id = $1`, [EVENT]);
    await open();
    try {
      const views = [];
      for (let i = 0; i < 3; i += 1) {
        const leader = await db.createUser({});
        const s = await save(leader);
        await accept(leader, s.reference);
        const o = await order(leader, s.reference);
        views.push((await pay(o.id, o.amount)).summary.view);
      }
      assert.deepEqual(views, ['paid_confirmed', 'paid_confirmed', 'paid_confirmed']);
    } finally {
      await close();
      await db.admin.query(`update payments.event_config set capacity = 250 where event_id = $1`, [EVENT]);
    }
  });

  it('is non-refundable, but duplicate and wrong-amount payments can still be refunded by staff', async () => {
    await open();
    try {
      const staff = await staffUser();
      const leader = await db.createUser({});
      const s = await save(leader);
      await accept(leader, s.reference);
      const first = await order(leader, s.reference);
      await db.admin.query(`update payments.order_attempts set order_expires_at = now() - interval '1 minute' where order_id = $1`, [first.id]);
      await svc('apply_provider_state', first.id, 'SANDBOX', 'EXPIRED', first.amount, 'INR', '[]', 'test');
      const second = await order(leader, s.reference);
      await pay(second.id, second.amount);
      // Late success on the first (expired) order = duplicate payment.
      await pay(first.id, first.amount);
      const regId = (await db.admin.query('select id from public.hackathon_teams where registration_id = $1', [s.reference])).rows[0].id;

      let r = await svc('begin_refund', regId, staff.id, second.amount, 'Changed mind', 'SANDBOX', null);
      assert.equal(r.reason, 'refunds_disabled', 'the paid registration fee is not refundable');
      r = await svc('begin_refund', regId, leader.id, first.amount, 'Duplicate', 'SANDBOX', first.id);
      assert.equal(r.reason, 'forbidden', 'only staff');
      r = await svc('begin_refund', regId, staff.id, first.amount + 1, 'Duplicate', 'SANDBOX', first.id);
      assert.equal(r.reason, 'amount_exceeds_paid');
      r = await svc('begin_refund', regId, staff.id, first.amount, 'Duplicate payment', 'SANDBOX', first.id);
      assert.equal(r.ok, true);
      assert.equal(r.exception, true);
      await svc('record_refund_result', r.refund.refund_id, 'SUCCESS', 'cfr', null, 'test');
      const team = (await db.admin.query('select payment_status, status from public.hackathon_teams where id = $1', [regId])).rows[0];
      assert.deepEqual(team, { payment_status: 'Paid', status: 'Confirmed' }, 'refunding the duplicate keeps the registration');

      // Wrong amount charged on an order: never confirms, and the money can be returned.
      const l2 = await db.createUser({});
      const s2 = await save(l2);
      await accept(l2, s2.reference);
      const o2 = await order(l2, s2.reference);
      await svc('apply_provider_state', o2.id, 'SANDBOX', 'PAID', o2.amount, 'INR',
        JSON.stringify([{ cf_payment_id: `p-${tag()}`, payment_status: 'SUCCESS', amount_minor: 100, currency: 'INR' }]), 'test');
      const reg2 = (await db.admin.query('select id, payment_status from public.hackathon_teams where registration_id = $1', [s2.reference])).rows[0];
      assert.equal(reg2.payment_status, 'Pending');
      await db.admin.query(`update payments.order_attempts set status = 'AMOUNT_MISMATCH' where order_id = $1`, [o2.id]);
      r = await svc('begin_refund', reg2.id, staff.id, 100, 'Wrong amount charged', 'SANDBOX', o2.id);
      assert.equal(r.ok, true);
    } finally { await close(); }
  });

  it('locks team details once paid and refuses registration after the deadline', async () => {
    await open();
    try {
      const leader = await db.createUser({});
      const s = await save(leader);
      await accept(leader, s.reference);
      const o = await order(leader, s.reference);
      await expectError(save(leader, { teamName: 'Changed While Paying' }), /payment is in progress/);
      await pay(o.id, o.amount);
      await expectError(save(leader, { teamName: 'Changed After Paying' }), /already paid/);
      await db.admin.query(`update payments.event_config set registration_deadline = now() - interval '1 minute' where event_id = $1`, [EVENT]);
      await expectError(save(await db.createUser({})), /Registration has closed/);
    } finally {
      await db.admin.query(`update payments.event_config set registration_deadline = '2026-12-12 23:59:00+05:30' where event_id = $1`, [EVENT]);
      await close();
    }
  });
});
