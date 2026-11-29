// Behavioural tests for 202611290002_hackathon_cashfree_hardening.sql.
// Run: cd backend/supabase/tests && npm install && npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';

const EVENT = 'teklozy-hackathon-2026';
let db;

before(async () => { db = await startDatabase(); });
after(async () => { await db?.stop(); });

let seq = 0;
function teamPayload(overrides = {}) {
  seq += 1;
  return {
    eventId: EVENT,
    teamName: `Team ${seq}`,
    challengeDomain: 'Finance',
    challengeName: 'NetPay – circular debt',
    leaderName: `Leader ${seq}`,
    leaderEmail: `leader${seq}@example.test`,
    leaderPhone: '+91 98765 43210',
    leaderCollege: 'Chalapathi Institute',
    members: [{ fullName: `Member ${seq}`, email: `member${seq}@example.test`, phone: '9876501234', college: 'CIET' }],
    ...overrides,
  };
}

async function openCheckout(extra = {}) {
  const sets = {
    capacity: 250, capacity_unit: 'participants', terms_version: 'test-terms-1',
    refund_policy_url: 'https://example.test/refunds', tax_note: 'TEST tax note',
    over_capacity_action: 'waitlist', checkout_enabled: true, environment: 'SANDBOX',
    registration_deadline: new Date(Date.now() + 7 * 864e5).toISOString(), refunds_enabled: false,
    fee_per_participant_minor: 15000, ...extra,
  };
  const keys = Object.keys(sets);
  await db.admin.query(
    `update payments.event_config set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where event_id = $1`,
    [EVENT, ...keys.map((k) => sets[k])]);
}

async function closeCheckout() {
  await db.admin.query(`update payments.event_config set capacity_unit = null, terms_version = null,
    refund_policy_url = null, tax_note = null, over_capacity_action = null, checkout_enabled = false,
    capacity = 250, fee_per_participant_minor = 15000, registration_deadline = '2026-12-12 23:59:00+05:30',
    refunds_enabled = false where event_id = $1`, [EVENT]);
}

const rpc = async (client, fn, ...args) => {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
  const { rows } = await client.query(`select public.${fn}(${placeholders}) as r`, args);
  return rows[0].r;
};
const svc = async (fn, ...args) => db.service(async (c) => {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
  const { rows } = await c.query(`select payments.${fn}(${placeholders}) as r`, args);
  return rows[0].r;
});

async function registeredUser(overrides) {
  const user = await db.createUser();
  const summary = await db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration', teamPayload(overrides)));
  return { user, summary, ref: summary.reference };
}
async function acceptTerms(user, ref, version = 'test-terms-1') {
  return db.as(user, (c) => rpc(c, 'accept_hackathon_payment_terms', ref, version));
}
async function createdOrder(user, ref) {
  const begin = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(begin.outcome, 'new', JSON.stringify(begin));
  const orderId = begin.attempt.order_id;
  await svc('record_order_created', orderId, `cf_${orderId}`, `session_${orderId}`, 'ACTIVE',
    begin.attempt.amount_minor, 'INR', begin.expiresAt);
  return { orderId, amount: begin.attempt.amount_minor };
}
const success = (id, amount, extra = {}) => ({
  cf_payment_id: id, payment_status: 'SUCCESS', amount_minor: amount, currency: 'INR',
  payment_group: 'upi', payment_time: new Date().toISOString(), ...extra,
});

test('anonymous and signed-in users cannot read or write registration or payment tables directly', async () => {
  await openCheckout();
  const { user } = await registeredUser();
  const other = await db.createUser();
  for (const who of [null, user, other]) {
    if (who === null) {
      await assert.rejects(db.as(who, (c) => c.query('select * from public.hackathon_teams')), /permission denied/);
      await assert.rejects(db.as(who, (c) => c.query('select * from public.hackathon_participants')), /permission denied/);
    } else {
      // Signed-in non-staff: the staff-only policy hides every row, including their own.
      assert.equal((await db.as(who, (c) => c.query('select * from public.hackathon_teams'))).rowCount, 0);
      assert.equal((await db.as(who, (c) => c.query('select * from public.hackathon_participants'))).rowCount, 0);
    }
    await assert.rejects(db.as(who, (c) => c.query('select * from payments.order_attempts')), /permission denied/);
    await assert.rejects(db.as(who, (c) => c.query(`insert into public.hackathon_teams (registration_id, team_name, team_size,
      challenge_domain, challenge_name, leader_name, leader_email, leader_phone, leader_college, total_fee, payment_status, status)
      values ('X', 'T', 2, 'Finance', 'x', 'L', 'a@b.co', '1', 'C', 300, 'Paid', 'Confirmed')`)), /permission denied/);
    await assert.rejects(db.as(who, (c) => c.query(`update public.hackathon_teams set payment_status = 'Paid'`)), /permission denied/);
    await assert.rejects(db.as(who, (c) => c.query(`select payments.apply_provider_state('x','SANDBOX','PAID',1,'INR','[]','me')`)),
      /permission denied/);
    await assert.rejects(db.as(who, (c) => c.query(`select * from public.cashfree_orders`)), /permission denied/);
  }
  await closeCheckout();
});

test('public checkout config is readable and reports blockers until business values are set', async () => {
  await closeCheckout();
  const cfg = await db.as(null, (c) => rpc(c, 'get_hackathon_checkout_config', EVENT));
  assert.equal(cfg.feePerParticipantMinor, 15000);
  assert.equal(cfg.currency, 'INR');
  assert.equal(cfg.paymentBasis, 'team');
  assert.equal(cfg.checkoutAvailable, false);
  for (const b of ['capacity_basis', 'refund_policy', 'tax_treatment', 'over_capacity_action', 'checkout_disabled']) {
    assert.ok(cfg.blockers.includes(b), b);
  }
  assert.equal(JSON.stringify(cfg).includes('secret'), false);
  await openCheckout();
  const open = await db.as(null, (c) => rpc(c, 'get_hackathon_checkout_config', EVENT));
  assert.equal(open.checkoutAvailable, true);
  assert.deepEqual(open.blockers, []);
  await closeCheckout();
});

test('registration requires sign-in, validates input and ignores any client-supplied amount', async () => {
  await assert.rejects(db.as(null, (c) => rpc(c, 'upsert_my_hackathon_registration', teamPayload())), /permission denied/);
  const user = await db.createUser();
  const s = await db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration',
    teamPayload({ amountMinor: 1, paymentStatus: 'Paid', status: 'Confirmed' })));
  assert.equal(s.amountMinor, 30000);
  assert.equal(s.paymentStatus, 'Pending');
  assert.equal(s.registrationStatus, 'Submitted');
  assert.equal(s.view, 'not_started');
  assert.match(s.reference, /^TKH26-[0-9A-F]{10}$/);

  await assert.rejects(db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration', teamPayload({ members: [] }))), /2 to 4/);
  await assert.rejects(db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration', teamPayload({ leaderPhone: '12345' }))),
    /mobile number/);
  await assert.rejects(db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration',
    teamPayload({ leaderEmail: 'same@example.test',
      members: [{ fullName: 'Dup', email: 'SAME@example.test', phone: '9876501234', college: 'CIET' }] }))), /different email/);

  // Updating while unpaid replaces the details and recomputes the amount on the server.
  const bigger = teamPayload({ members: [1, 2, 3].map((n) => ({ fullName: `M${n}`, email: `big${seq}m${n}@example.test`,
    phone: '9876501234', college: 'CIET' })) });
  const updated = await db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration', bigger));
  assert.equal(updated.reference, s.reference);
  assert.equal(updated.teamSize, 4);
  assert.equal(updated.amountMinor, 60000);

  // Another account cannot reuse those participant emails.
  const other = await db.createUser();
  await assert.rejects(db.as(other, (c) => rpc(c, 'upsert_my_hackathon_registration',
    teamPayload({ members: [{ fullName: 'Xy', email: bigger.members[0].email, phone: '9876501234', college: 'CIET' }] }))),
  /already registered/);
  // Users only ever see their own registration.
  const mine = await db.as(other, (c) => rpc(c, 'get_my_hackathon_registration', EVENT));
  assert.equal(mine, null);
});

test('checkout stays blocked until configured, terms accepted, and before the deadline', async () => {
  await closeCheckout();
  const { user, ref } = await registeredUser();
  let r = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(r.outcome, 'blocked');
  assert.equal(r.reason, 'checkout_unavailable');

  await openCheckout();
  r = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(r.reason, 'terms_not_accepted');
  await assert.rejects(acceptTerms(user, ref, 'old-terms'), /changed/);
  await acceptTerms(user, ref);

  r = await svc('begin_attempt', ref, user.id, 'PRODUCTION');
  assert.equal(r.reason, 'environment_mismatch');

  await openCheckout({ registration_deadline: new Date(Date.now() - 1000).toISOString() });
  r = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(r.reason, 'deadline_passed');
  await closeCheckout();
});

test('another user cannot start or inspect a payment for someone else’s registration', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const intruder = await db.createUser();
  const r = await svc('begin_attempt', ref, intruder.id, 'SANDBOX');
  assert.deepEqual(r, { outcome: 'blocked', reason: 'not_found' });
  await assert.rejects(acceptTerms(intruder, ref), /not found/);
  await closeCheckout();
});

test('rapid and concurrent order requests create exactly one open order, then reuse it', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const results = await Promise.all(Array.from({ length: 12 }, () => svc('begin_attempt', ref, user.id, 'SANDBOX')));
  const outcomes = results.map((x) => x.outcome).sort();
  assert.equal(outcomes.filter((o) => o === 'new').length, 1, outcomes.join(','));
  assert.ok(outcomes.every((o) => o === 'new' || o === 'in_progress'), outcomes.join(','));
  const fresh = results.find((x) => x.outcome === 'new');
  assert.equal(fresh.attempt.amount_minor, 30000);
  assert.match(fresh.attempt.order_id, /^tkh26_[0-9a-f]{10}_a1$/);

  await svc('record_order_created', fresh.attempt.order_id, 'cf1', 'session-abc', 'ACTIVE', 30000, 'INR', fresh.expiresAt);
  const again = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(again.outcome, 'reuse');
  assert.equal(again.orderId, fresh.attempt.order_id);
  assert.equal(again.paymentSessionId, 'session-abc');
  const { rows } = await db.admin.query(`select count(*)::int n from payments.order_attempts a
    join public.hackathon_teams t on t.id = a.registration_id where t.registration_id = $1`, [ref]);
  assert.equal(rows[0].n, 1);

  // Details are frozen while an order is open.
  await assert.rejects(db.as(user, (c) => rpc(c, 'upsert_my_hackathon_registration', teamPayload())), /payment is in progress/);
  await closeCheckout();
});

test('an interrupted create is resumed with the same order id and idempotency key', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const first = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  await db.admin.query(`update payments.order_attempts set created_at = now() - interval '1 minute' where order_id = $1`,
    [first.attempt.order_id]);
  const resumed = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(resumed.outcome, 'resume');
  assert.equal(resumed.attempt.order_id, first.attempt.order_id);
  assert.equal(resumed.attempt.idempotency_key, first.attempt.idempotency_key);
  await svc('mark_create_failed', first.attempt.order_id, 'network error');
  const next = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(next.outcome, 'new');
  assert.match(next.attempt.order_id, /_a2$/);
  await closeCheckout();
});

test('verified success confirms; duplicate and out-of-order events never downgrade', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const { orderId, amount } = await createdOrder(user, ref);

  // Frontend-style "I paid" has no path: the summary stays pending until the provider says so.
  let mine = await db.as(user, (c) => rpc(c, 'get_my_hackathon_registration', EVENT));
  assert.equal(mine.view, 'pending');

  const dropped = { cf_payment_id: 'p-drop', payment_status: 'USER_DROPPED', amount_minor: amount, currency: 'INR',
    payment_time: new Date(Date.now() - 60000).toISOString() };
  let r = await svc('apply_provider_state', orderId, 'SANDBOX', 'ACTIVE', amount, 'INR', JSON.stringify([dropped]), 'webhook');
  assert.equal(r.summary.view, 'cancelled');

  r = await svc('apply_provider_state', orderId, 'SANDBOX', 'PAID', amount, 'INR', JSON.stringify([dropped, success('p-ok', amount)]), 'webhook');
  assert.equal(r.summary.view, 'paid_confirmed');
  assert.equal(r.summary.paymentStatus, 'Paid');
  assert.equal(r.summary.registrationStatus, 'Confirmed');

  // Duplicate delivery and a late FAILED for the same payment id.
  await svc('apply_provider_state', orderId, 'SANDBOX', 'PAID', amount, 'INR', JSON.stringify([success('p-ok', amount)]), 'webhook');
  r = await svc('apply_provider_state', orderId, 'SANDBOX', 'ACTIVE', amount, 'INR',
    JSON.stringify([{ ...success('p-ok', amount), payment_status: 'FAILED' }]), 'webhook');
  assert.equal(r.summary.view, 'paid_confirmed');
  const { rows } = await db.admin.query(`select payment_status from payments.transactions where cf_payment_id = 'p-ok'`);
  assert.equal(rows[0].payment_status, 'SUCCESS');
  const audit = await db.admin.query(`select count(*)::int n from payments.audit_log where order_id = $1 and action = 'payment_verified'`, [orderId]);
  assert.equal(audit.rows[0].n, 1);

  const again = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(again.outcome, 'already_paid');
  mine = await db.as(user, (c) => rpc(c, 'get_my_hackathon_registration', EVENT));
  assert.equal(mine.view, 'paid_confirmed');
  await closeCheckout();
});

test('amount, currency and environment mismatches never mark a registration paid', async () => {
  await openCheckout();
  const a = await registeredUser();
  await acceptTerms(a.user, a.ref);
  const o1 = await createdOrder(a.user, a.ref);
  let r = await svc('apply_provider_state', o1.orderId, 'SANDBOX', 'PAID', o1.amount, 'INR', JSON.stringify([success('pm1', 100)]), 'webhook');
  assert.notEqual(r.summary.paymentStatus, 'Paid');
  assert.equal(r.summary.needsReview, true);

  const b = await registeredUser();
  await acceptTerms(b.user, b.ref);
  const o2 = await createdOrder(b.user, b.ref);
  r = await svc('apply_provider_state', o2.orderId, 'SANDBOX', 'PAID', 100, 'INR', JSON.stringify([success('pm2', 100)]), 'webhook');
  assert.equal(r.error, 'amount_mismatch');
  assert.equal(r.summary.view, 'needs_review');

  const c = await registeredUser();
  await acceptTerms(c.user, c.ref);
  const o3 = await createdOrder(c.user, c.ref);
  r = await svc('apply_provider_state', o3.orderId, 'SANDBOX', 'PAID', o3.amount, 'INR',
    JSON.stringify([success('pm3', o3.amount, { currency: 'USD' })]), 'webhook');
  assert.notEqual(r.summary.paymentStatus, 'Paid');
  r = await svc('apply_provider_state', o3.orderId, 'PRODUCTION', 'PAID', o3.amount, 'INR', JSON.stringify([success('pm4', o3.amount)]), 'webhook');
  assert.equal(r.error, 'environment_mismatch');
  const mine = await db.as(c.user, (cl) => rpc(cl, 'get_my_hackathon_registration', EVENT));
  assert.notEqual(mine.paymentStatus, 'Paid');

  r = await svc('apply_provider_state', 'no_such_order', 'SANDBOX', 'PAID', 1, 'INR', '[]', 'webhook');
  assert.deepEqual(r, { matched: false });
  await closeCheckout();
});

test('expired attempt is verified before retry; a late success on the old attempt is flagged, not double-applied', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const first = await createdOrder(user, ref);
  await db.admin.query(`update payments.order_attempts set order_expires_at = now() - interval '1 minute' where order_id = $1`,
    [first.orderId]);
  const v = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.deepEqual(v, { outcome: 'verify_first', orderId: first.orderId });
  let r = await svc('apply_provider_state', first.orderId, 'SANDBOX', 'EXPIRED', first.amount, 'INR', '[]', 'reconcile');
  assert.equal(r.summary.view, 'expired');

  const second = await createdOrder(user, ref);
  assert.match(second.orderId, /_a2$/);
  r = await svc('apply_provider_state', second.orderId, 'SANDBOX', 'PAID', second.amount, 'INR', JSON.stringify([success('s2', second.amount)]), 'webhook');
  assert.equal(r.summary.view, 'paid_confirmed');

  // Old order turns out to have been paid as well (e.g. paid seconds before expiry).
  r = await svc('apply_provider_state', first.orderId, 'SANDBOX', 'PAID', first.amount, 'INR', JSON.stringify([success('s1', first.amount)]), 'reconcile');
  const { rows } = await db.admin.query(`select paid_order_id, payment_status, status, needs_review, review_reason
    from public.hackathon_teams where registration_id = $1`, [ref]);
  assert.equal(rows[0].paid_order_id, second.orderId);
  assert.equal(rows[0].payment_status, 'Paid');
  assert.equal(rows[0].status, 'Confirmed');
  assert.equal(rows[0].review_reason, 'duplicate_payment');
  const dup = await db.admin.query(`select is_duplicate from payments.transactions where cf_payment_id = 's1'`);
  assert.equal(dup.rows[0].is_duplicate, true);
  await closeCheckout();
});

test('capacity: concurrent successful payments for the last seats confirm up to capacity, the rest are waitlisted for resolution', async () => {
  await db.admin.query(`update public.hackathon_teams set status = 'Cancelled' where event_id = $1`, [EVENT]);
  await openCheckout({ capacity: 2, capacity_unit: 'teams', over_capacity_action: 'waitlist' });
  const teams = [];
  for (let i = 0; i < 4; i += 1) {
    const t = await registeredUser();
    await acceptTerms(t.user, t.ref);
    teams.push({ ...t, ...(await createdOrder(t.user, t.ref)) });
  }
  const results = await Promise.all(teams.map((t, i) =>
    svc('apply_provider_state', t.orderId, 'SANDBOX', 'PAID', t.amount, 'INR', JSON.stringify([success(`cap${i}`, t.amount)]), 'webhook')));
  const views = results.map((r) => r.summary.view).sort();
  assert.deepEqual(views, ['paid_confirmed', 'paid_confirmed', 'paid_waitlisted', 'paid_waitlisted']);

  // No new orders once full.
  const late = await registeredUser();
  await acceptTerms(late.user, late.ref);
  const blocked = await svc('begin_attempt', late.ref, late.user.id, 'SANDBOX');
  assert.equal(blocked.reason, 'capacity_full');

  const staff = await db.createUser({ role: 'management' });
  const list = await db.as(staff, (c) => rpc(c, 'admin_list_hackathon_payments', EVENT));
  assert.equal(list.filter((x) => x.reviewReason === 'paid_over_capacity').length, 2);
  await db.admin.query(`update public.hackathon_teams set status = 'Cancelled' where event_id = $1`, [EVENT]);
  await closeCheckout();
});

test('webhook receipts deduplicate by key and allow retry after a processing error', async () => {
  const k = `evt-${Date.now()}`;
  assert.equal(await svc('record_webhook', k, 'PAYMENT_SUCCESS_WEBHOOK', 'o', 'p', 'SUCCESS', '1', 'SANDBOX'), true);
  assert.equal(await svc('record_webhook', k, 'PAYMENT_SUCCESS_WEBHOOK', 'o', 'p', 'SUCCESS', '1', 'SANDBOX'), false);
  await svc('finish_webhook', k, 'error', 'db down');
  assert.equal(await svc('record_webhook', k, 'PAYMENT_SUCCESS_WEBHOOK', 'o', 'p', 'SUCCESS', '1', 'SANDBOX'), true);
  await svc('finish_webhook', k, 'processed', null);
  assert.equal(await svc('record_webhook', k, 'PAYMENT_SUCCESS_WEBHOOK', 'o', 'p', 'SUCCESS', '1', 'SANDBOX'), false);
  const cols = await db.admin.query(`select column_name from information_schema.columns
    where table_schema = 'payments' and table_name = 'webhook_events'`);
  assert.equal(cols.rows.some((c) => /payload|email|phone/.test(c.column_name)), false);
});

test('reconciliation picks up open attempts that missed their webhook', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const o = await createdOrder(user, ref);
  let rows = (await db.service((c) => c.query(`select * from payments.attempts_to_reconcile('SANDBOX', 200)`))).rows;
  assert.equal(rows.some((x) => x.order_id === o.orderId), false, 'too new to reconcile');
  await db.admin.query(`update payments.order_attempts set created_at = now() - interval '10 minutes' where order_id = $1`, [o.orderId]);
  rows = (await db.service((c) => c.query(`select * from payments.attempts_to_reconcile('SANDBOX', 200)`))).rows;
  assert.equal(rows.some((x) => x.order_id === o.orderId), true);
  await svc('apply_provider_state', o.orderId, 'SANDBOX', 'PAID', o.amount, 'INR', JSON.stringify([success('rec1', o.amount)]), 'reconcile');
  rows = (await db.service((c) => c.query(`select * from payments.attempts_to_reconcile('SANDBOX', 200)`))).rows;
  assert.equal(rows.some((x) => x.order_id === o.orderId), false);
  await closeCheckout();
});

test('refunds: disabled by default, staff-only, bounded by the paid amount, idempotent', async () => {
  await openCheckout();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const o = await createdOrder(user, ref);
  await svc('apply_provider_state', o.orderId, 'SANDBOX', 'PAID', o.amount, 'INR', JSON.stringify([success('rf1', o.amount)]), 'webhook');
  const { rows } = await db.admin.query(`select id from public.hackathon_teams where registration_id = $1`, [ref]);
  const regId = rows[0].id;
  const staff = await db.createUser({ role: 'management' });

  let r = await svc('begin_refund', regId, staff.id, o.amount, 'test refund', 'SANDBOX');
  assert.equal(r.reason, 'refunds_disabled');
  await openCheckout({ refunds_enabled: true });
  r = await svc('begin_refund', regId, user.id, o.amount, 'test refund', 'SANDBOX');
  assert.equal(r.reason, 'forbidden');
  r = await svc('begin_refund', regId, staff.id, o.amount + 1, 'too much', 'SANDBOX');
  assert.equal(r.reason, 'amount_exceeds_paid');
  r = await svc('begin_refund', regId, staff.id, o.amount, 'test refund', 'SANDBOX');
  assert.equal(r.ok, true);
  const again = await svc('begin_refund', regId, staff.id, o.amount, 'test refund', 'SANDBOX');
  assert.equal(again.refund.refund_id, r.refund.refund_id, 'in-flight refund is reused');
  assert.match(r.refund.refund_id, /^[A-Za-z0-9]{3,40}$/);
  await svc('record_refund_result', r.refund.refund_id, 'SUCCESS', 'cfr1', null, 'staff');
  const mine = await db.as(user, (c) => rpc(c, 'get_my_hackathon_registration', EVENT));
  assert.equal(mine, null, 'fully refunded registration is cancelled');
  const t = await db.admin.query(`select payment_status, status from public.hackathon_teams where id = $1`, [regId]);
  assert.deepEqual(t.rows[0], { payment_status: 'Refunded', status: 'Cancelled' });
  await closeCheckout();
});

test('staff views are restricted to management', async () => {
  const student = await db.createUser();
  await assert.rejects(db.as(student, (c) => rpc(c, 'admin_list_hackathon_payments', EVENT)), /Staff access only/);
  await assert.rejects(db.as(null, (c) => rpc(c, 'admin_list_hackathon_payments', EVENT)), /permission denied/);
  const staff = await db.createUser({ role: 'management' });
  const list = await db.as(staff, (c) => rpc(c, 'admin_list_hackathon_payments', EVENT));
  assert.ok(Array.isArray(list));
  const teams = await db.as(staff, (c) => c.query('select count(*) from public.hackathon_teams'));
  assert.ok(Number(teams.rows[0].count) > 0);
});

test('saved-but-unpaid registrations never reserve capacity', async () => {
  await db.admin.query(`update public.hackathon_teams set status = 'Cancelled' where event_id = $1`, [EVENT]);
  await openCheckout({ capacity: 1, capacity_unit: 'teams', over_capacity_action: 'waitlist' });
  // Several teams save details but never pay.
  for (let i = 0; i < 3; i += 1) await registeredUser();
  const { user, ref } = await registeredUser();
  await acceptTerms(user, ref);
  const begin = await svc('begin_attempt', ref, user.id, 'SANDBOX');
  assert.equal(begin.outcome, 'new', 'unpaid saved teams do not count toward the one available place');
  const cfg = await db.as(null, (c) => rpc(c, 'get_hackathon_checkout_config', EVENT));
  assert.equal(cfg.checkoutAvailable, true);
  await db.admin.query(`update public.hackathon_teams set status = 'Cancelled' where event_id = $1`, [EVENT]);
  await closeCheckout();
});
