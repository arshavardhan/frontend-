// Razorpay order creation, signature checks and the webhook, with mocked
// Razorpay and Supabase. No real network calls and no real payments.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  createRazorpayOrder,
  handleVerifyRazorpayPayment,
  hackathonFeePaise,
  registrationClosesAt,
} from '../backend/server/razorpayHandler.js';
import { handleRazorpayWebhook, verifyWebhookSignature } from '../backend/server/razorpayWebhookHandler.js';

const env = { RAZORPAY_KEY_ID: 'rzp_test_dummyKey123', RAZORPAY_KEY_SECRET: 'dummy_secret_key_for_hmac_tests' };
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'leader@example.com' };
const verifyUser = async (token) => (token === 'good' ? USER : null);
const noRegistration = async () => null;
const OPEN = Date.parse('2026-12-05T12:00:00+05:30');

function client(captured = []) {
  return { orders: { create: async (p) => { captured.push(p); return { id: 'order_Test123456', amount: p.amount, currency: p.currency }; } } };
}

describe('Razorpay order creation (/api/create-order)', () => {
  it('requires a login', async () => {
    const res = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: '', env, razorpayClient: client(), verifyUser, findRegistration: noRegistration, now: OPEN });
    assert.equal(res.statusCode, 401);
    const bad = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: 'Bearer nope', env, razorpayClient: client(), verifyUser, findRegistration: noRegistration, now: OPEN });
    assert.equal(bad.statusCode, 401);
  });

  it('the server decides amount and currency from the team size; browser amount, currency and notes are ignored', async () => {
    const sent = [];
    const res = await createRazorpayOrder({
      body: { teamSize: 3, amount: 100, currency: 'USD', notes: { user_id: 'someone-else' } },
      authHeader: 'Bearer good', env, razorpayClient: client(sent), verifyUser, findRegistration: noRegistration, now: OPEN,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(sent[0].amount, 45000);
    assert.equal(sent[0].currency, 'INR');
    assert.deepEqual(sent[0].notes, { event_id: 'teklozy-hackathon-2026', user_id: USER.id, team_size: '3' });
    assert.ok(sent[0].receipt.length <= 40);
    assert.equal(res.body.key_id, env.RAZORPAY_KEY_ID);
    assert.equal(res.body.key_secret, undefined);
  });

  it('rejects team sizes outside 2–4', async () => {
    for (const teamSize of [1, 5, 2.5, '3; drop', null]) {
      const res = await createRazorpayOrder({ body: { teamSize }, authHeader: 'Bearer good', env, razorpayClient: client(), verifyUser, findRegistration: noRegistration, now: OPEN });
      assert.equal(res.statusCode, 400, String(teamSize));
    }
    assert.equal(hackathonFeePaise(2), 30000);
    assert.equal(hackathonFeePaise(4), 60000);
  });

  it('refuses a second payment from an account that is already registered (409)', async () => {
    const res = await createRazorpayOrder({
      body: { teamSize: 2 }, authHeader: 'Bearer good', env, razorpayClient: client(), verifyUser,
      findRegistration: async () => ({ registration_id: 'TK-EVT-2026-ABCD1234', team_name: 'Team A' }), now: OPEN,
    });
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.existingRegistrationId, 'TK-EVT-2026-ABCD1234');
  });

  it('fails closed if the registration lookup fails (503, no order)', async () => {
    const sent = [];
    const res = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: 'Bearer good', env, razorpayClient: client(sent), verifyUser, findRegistration: async () => { throw new Error('db down'); }, now: OPEN });
    assert.equal(res.statusCode, 503);
    assert.equal(sent.length, 0);
  });

  it('is closed after 12 Dec 2026 11:59 PM IST', async () => {
    assert.equal(new Date(registrationClosesAt({})).toISOString(), '2026-12-12T18:29:59.000Z');
    const res = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: 'Bearer good', env, razorpayClient: client(), verifyUser, findRegistration: noRegistration, now: Date.parse('2026-12-13T00:00:01+05:30') });
    assert.equal(res.statusCode, 403);
  });

  it('shows a controlled "not available" message when Razorpay keys are missing (503)', async () => {
    const res = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: 'Bearer good', env: {}, verifyUser, findRegistration: noRegistration, now: OPEN });
    assert.equal(res.statusCode, 503);
    assert.doesNotMatch(res.body.error, /RAZORPAY|key|secret/i);
  });

  it('hides Razorpay error details from the browser (502)', async () => {
    const failing = { orders: { create: async () => { throw Object.assign(new Error('gateway timeout'), { statusCode: 500, error: { description: 'internal detail' } }); } } };
    const res = await createRazorpayOrder({ body: { teamSize: 2 }, authHeader: 'Bearer good', env, razorpayClient: failing, verifyUser, findRegistration: noRegistration, now: OPEN });
    assert.equal(res.statusCode, 502);
    assert.doesNotMatch(res.body.error, /internal detail|gateway/);
  });
});

describe('Razorpay Checkout signature check (/api/verify-payment)', () => {
  const sign = (o, p, secret = env.RAZORPAY_KEY_SECRET) => crypto.createHmac('sha256', secret).update(`${o}|${p}`).digest('hex');

  it('rejects missing fields and malformed IDs (400)', async () => {
    assert.equal((await handleVerifyRazorpayPayment({ body: { razorpay_order_id: 'order_1' }, env })).statusCode, 400);
    const res = await handleVerifyRazorpayPayment({ body: { razorpay_order_id: 'order_ABC123|x', razorpay_payment_id: 'pay_ABC123', razorpay_signature: sign('order_ABC123|x', 'pay_ABC123') }, env });
    assert.equal(res.statusCode, 400);
  });

  it('accepts a valid signature and rejects a tampered one', async () => {
    const ok = await handleVerifyRazorpayPayment({ body: { razorpay_order_id: 'order_ABC123', razorpay_payment_id: 'pay_XYZ789', razorpay_signature: sign('order_ABC123', 'pay_XYZ789') }, env });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.verified, true);
    const bad = await handleVerifyRazorpayPayment({ body: { razorpay_order_id: 'order_ABC123', razorpay_payment_id: 'pay_XYZ789', razorpay_signature: sign('order_ABC123', 'pay_OTHER1') }, env });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.body.verified, false);
  });

  it('returns 503 (not configured) without the secret', async () => {
    const res = await handleVerifyRazorpayPayment({ body: { razorpay_order_id: 'order_ABC123', razorpay_payment_id: 'pay_XYZ789', razorpay_signature: 'a'.repeat(64) }, env: {} });
    assert.equal(res.statusCode, 503);
  });
});

describe('Razorpay webhook (/api/razorpay-webhook)', () => {
  const WEBHOOK_SECRET = 'whsec_test';
  const wenv = { RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
  const event = (type, notes = { event_id: 'teklozy-hackathon-2026', user_id: USER.id }) => JSON.stringify({
    event: type,
    payload: {
      payment: { entity: { id: 'pay_Hook0001', order_id: 'order_Hook0001', amount: 30000, currency: 'INR', status: type === 'payment.failed' ? 'failed' : 'captured', notes: { user_id: 'browser-supplied' } } },
      order: { entity: { id: 'order_Hook0001', amount: 30000, amount_paid: 30000, currency: 'INR', notes } },
    },
  });
  const hmac = (body, secret = WEBHOOK_SECRET) => crypto.createHmac('sha256', secret).update(body).digest('hex');
  const run = async (body, sig, extra = {}) => {
    const recorded = [];
    const seen = new Set();
    const res = await handleRazorpayWebhook({
      rawBody: body,
      headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'evt_1' },
      env: wenv,
      record: async (e) => { recorded.push(e); return true; },
      seen: async (id) => { const fresh = !seen.has(id); seen.add(id); return fresh; },
      ...extra,
    });
    return { res, recorded };
  };

  it('verifies the signature over the exact raw body', () => {
    const body = event('order.paid');
    assert.equal(verifyWebhookSignature(body, hmac(body), WEBHOOK_SECRET), true);
    assert.equal(verifyWebhookSignature(`${body} `, hmac(body), WEBHOOK_SECRET), false, 'one extra byte fails');
    assert.equal(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 2), hmac(body), WEBHOOK_SECRET), false, 're-serialised JSON fails');
  });

  it('rejects unsigned or wrongly signed deliveries (401) and records nothing', async () => {
    const body = event('order.paid');
    for (const sig of ['', 'deadbeef', hmac(body, 'other-secret')]) {
      const { res, recorded } = await run(body, sig);
      assert.equal(res.statusCode, 401);
      assert.equal(recorded.length, 0);
    }
  });

  it('answers 503 when the webhook secret is not configured', async () => {
    const res = await handleRazorpayWebhook({ rawBody: '{}', headers: {}, env: {} });
    assert.equal(res.statusCode, 503);
  });

  it('records a captured hackathon payment using the trusted order notes (not payment notes)', async () => {
    const body = event('order.paid');
    const { res, recorded } = await run(body, hmac(body));
    assert.equal(res.statusCode, 200);
    assert.deepEqual(recorded[0], { paymentId: 'pay_Hook0001', orderId: 'order_Hook0001', userId: USER.id, amountPaise: 30000, currency: 'INR', status: 'captured', event: 'order.paid' });
  });

  it('records failed payments as failed', async () => {
    const body = event('payment.failed');
    const { recorded } = await run(body, hmac(body));
    assert.equal(recorded[0].status, 'failed');
  });

  it('ignores payments that are not for the hackathon and unknown event types', async () => {
    const other = event('order.paid', { event_id: 'something-else' });
    const r1 = await run(other, hmac(other));
    assert.equal(r1.res.statusCode, 200);
    assert.equal(r1.recorded.length, 0);
    const unknown = JSON.stringify({ event: 'refund.created', payload: {} });
    const r2 = await run(unknown, hmac(unknown));
    assert.equal(r2.recorded.length, 0);
  });

  it('asks Razorpay to retry (500) if the ledger write fails', async () => {
    const body = event('order.paid');
    const { res } = await run(body, hmac(body), { record: async () => false });
    assert.equal(res.statusCode, 500);
  });
});
