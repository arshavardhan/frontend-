// Integration tests: real Edge Function handlers + real PostgreSQL (all
// migrations) + a scripted Cashfree that follows the documented API contract.
// These are MOCKED-provider tests; they do not contact Cashfree. Actual sandbox
// verification is a separate manual step (docs/payments/SANDBOX_TESTING.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';
import { createCashfreeClient, computeWebhookSignature } from '../functions/_shared/cashfree.ts';
import {
  handleCreateOrder, handlePaymentStatus, handleWebhook, handleReconcile, handleRefund,
} from '../functions/_shared/payments.ts';
import { toMinorUnits, toDecimalString, toCashfreeAmount } from '../functions/_shared/money.ts';

const EVENT = 'teklozy-hackathon-2026';
const SECRET = 'test_secret_key_not_real';
let db;

// ---------------------------------------------------------------- fake Cashfree
function fakeCashfree() {
  const orders = new Map();
  const idem = new Map();
  const calls = [];
  let failNextCreate = null;
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/pg/, '');
    const headers = init.headers ?? {};
    calls.push({ method: init.method, path, headers, body: init.body ? JSON.parse(init.body) : null, host: u.host });
    if (headers['x-client-secret'] !== SECRET) return reply(401, { type: 'authentication_error', code: 'auth', message: 'bad' });
    if (init.method === 'POST' && path === '/orders') {
      if (failNextCreate) { const f = failNextCreate; failNextCreate = null; if (f === 'network') throw new TypeError('fetch failed'); return reply(f, { code: 'x', type: 'api_error', message: 'boom' }); }
      const body = JSON.parse(init.body);
      const key = headers['x-idempotency-key'];
      if (key && idem.has(key)) {
        if (idem.get(key).raw !== init.body) return reply(422, { type: 'idempotency_error', code: 'request_invalid', message: 'mismatch' });
        return reply(200, idem.get(key).response);
      }
      if (orders.has(body.order_id)) return reply(409, { type: 'invalid_request_error', code: 'order_already_exists', message: 'order with same id is already present' });
      assert.match(body.order_id, /^[A-Za-z0-9_-]{3,45}$/);
      assert.match(body.customer_details.customer_id, /^[A-Za-z0-9]{3,50}$/);
      assert.match(body.customer_details.customer_phone, /^\d{10}$/);
      assert.ok(body.order_meta.notify_url.startsWith('https://'));
      assert.ok(body.order_meta.return_url.length <= 250);
      const order = {
        cf_order_id: Math.floor(Math.random() * 1e12), order_id: body.order_id, order_amount: body.order_amount,
        order_currency: body.order_currency, order_status: 'ACTIVE', order_expiry_time: body.order_expiry_time,
        payment_session_id: `session_${body.order_id}`, payments: [], refunds: [],
      };
      orders.set(body.order_id, order);
      const response = { ...order, payments: undefined, refunds: undefined };
      if (key) idem.set(key, { raw: init.body, response });
      return reply(200, response);
    }
    let m = /^\/orders\/([^/]+)$/.exec(path);
    if (init.method === 'GET' && m) {
      const o = orders.get(decodeURIComponent(m[1]));
      if (!o) return reply(404, { code: 'order_not_found', type: 'invalid_request_error', message: 'not found' });
      return reply(200, { ...o, payments: undefined, refunds: undefined });
    }
    m = /^\/orders\/([^/]+)\/payments$/.exec(path);
    if (init.method === 'GET' && m) {
      const o = orders.get(decodeURIComponent(m[1]));
      return o ? reply(200, o.payments) : reply(404, { code: 'order_not_found', message: 'nf' });
    }
    m = /^\/orders\/([^/]+)\/refunds$/.exec(path);
    if (init.method === 'POST' && m) {
      const o = orders.get(decodeURIComponent(m[1]));
      const body = JSON.parse(init.body);
      const r = { cf_refund_id: `cfr_${body.refund_id}`, refund_id: body.refund_id, refund_amount: body.refund_amount, refund_status: 'SUCCESS' };
      o.refunds.push(r);
      return reply(200, r);
    }
    m = /^\/orders\/([^/]+)\/refunds\/([^/]+)$/.exec(path);
    if (init.method === 'GET' && m) {
      const o = orders.get(decodeURIComponent(m[1]));
      const r = o?.refunds.find((x) => x.refund_id === decodeURIComponent(m[2]));
      return r ? reply(200, r) : reply(404, { code: 'refund_not_found', message: 'nf' });
    }
    return reply(404, { code: 'route', message: `no route ${init.method} ${path}` });
  }
  return {
    fetchImpl, calls, orders,
    failNextCreate(kind) { failNextCreate = kind; },
    pay(orderId, { status = 'SUCCESS', amount, currency = 'INR', id } = {}) {
      const o = orders.get(orderId);
      const p = {
        cf_payment_id: id ?? Math.floor(Math.random() * 1e12), order_id: orderId, payment_status: status,
        payment_amount: amount ?? o.order_amount, payment_currency: currency, payment_group: 'upi',
        payment_time: new Date().toISOString(), payment_completion_time: new Date().toISOString(),
      };
      o.payments.push(p);
      if (status === 'SUCCESS') o.order_status = 'PAID';
      return p;
    },
    expire(orderId) { orders.get(orderId).order_status = 'EXPIRED'; },
  };
}

// ---------------------------------------------------------------- wiring
const tokens = new Map();
function makeDeps(cf, overrides = {}) {
  const settings = {
    environment: 'SANDBOX', productionEnabled: false, secretKey: SECRET,
    appUrl: 'https://teklozy.example', notifyUrl: 'https://proj.supabase.co/functions/v1/cashfree-webhook',
    allowedOrigins: ['https://teklozy.example'], cronSecret: 'cron-secret-123', eventId: EVENT, ...overrides,
  };
  const logs = [];
  return {
    logs,
    settings,
    cashfree: createCashfreeClient({ environment: settings.environment, appId: 'app', secretKey: SECRET, apiVersion: '2025-01-01' }, cf.fetchImpl),
    db: {
      async call(fn, args) {
        const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
        const { rows } = await db.pool.query(`select payments.${fn}(${placeholders}) as r`, args);
        return rows[0].r;
      },
      async query(sql, args) { return (await db.pool.query(sql, args)).rows; },
    },
    async authenticate(token) { return tokens.get(token) ?? null; },
    log(event, detail) { logs.push({ event, ...detail }); if (process.env.DEBUG_LOG) console.error("LOG", event, JSON.stringify(detail)); },
  };
}
const post = (body, token, headers = {}) => new Request('https://fn.local/x', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', origin: 'https://teklozy.example', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
});
const call = async (handler, deps, body, token, headers) => {
  const res = await handler(post(body, token, headers), deps);
  return { status: res.status, body: await res.json() };
};

async function openCheckout(extra = {}) {
  const sets = {
    capacity: 250, capacity_unit: 'participants', terms_version: 'v1', refund_policy_url: 'https://teklozy.example/refunds',
    tax_note: 'TEST', over_capacity_action: 'waitlist', checkout_enabled: true, environment: 'SANDBOX', refunds_enabled: false,
    registration_deadline: new Date(Date.now() + 7 * 864e5).toISOString(), ...extra,
  };
  const keys = Object.keys(sets);
  await db.admin.query(`update payments.event_config set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where event_id = $1`,
    [EVENT, ...keys.map((k) => sets[k])]);
}

let n = 0;
async function newTeam() {
  n += 1;
  const user = await db.createUser();
  const token = `tok_${user.id}`;
  tokens.set(token, { id: user.id });
  const summary = await db.as(user, async (c) => (await c.query('select public.upsert_my_hackathon_registration($1) r', [{
    eventId: EVENT, teamName: `Fn Team ${n}`, challengeDomain: 'Medical', challengeName: 'ClaimCare AI',
    leaderName: `Leader Fn ${n}`, leaderEmail: `fnlead${n}@example.test`, leaderPhone: '9876543210', leaderCollege: 'CIET',
    members: [{ fullName: `Mem ${n}`, email: `fnmem${n}@example.test`, phone: '9123456789', college: 'CIET' }],
  }])).rows[0].r);
  await db.as(user, (c) => c.query('select public.accept_hackathon_payment_terms($1, $2)', [summary.reference, 'v1']));
  return { user, token, ref: summary.reference };
}
async function signedWebhook(deps, payload, { tamper = false, key } = {}) {
  const raw = JSON.stringify(payload);
  const ts = String(Date.now());
  const sig = await computeWebhookSignature(raw, ts, SECRET);
  const body = tamper ? raw.replace('"SUCCESS"', '"FAILED"') : raw;
  return call(handleWebhook, deps, body, null, { 'x-webhook-timestamp': ts, 'x-webhook-signature': sig, ...(key ? { 'x-idempotency-key': key } : {}) });
}
const webhookPayload = (orderId, status = 'SUCCESS', amount = 300) => ({
  type: status === 'SUCCESS' ? 'PAYMENT_SUCCESS_WEBHOOK' : status === 'USER_DROPPED' ? 'PAYMENT_USER_DROPPED_WEBHOOK' : 'PAYMENT_FAILED_WEBHOOK',
  event_time: new Date().toISOString(),
  data: {
    order: { order_id: orderId, order_amount: amount, order_currency: 'INR' },
    payment: { cf_payment_id: 555, payment_status: status, payment_amount: amount, payment_currency: 'INR' },
    customer_details: { customer_email: 'redact@example.test' },
  },
});

before(async () => { db = await startDatabase(); await openCheckout(); });
after(async () => { await db?.stop(); });

// ---------------------------------------------------------------- tests
test('money conversion is exact', () => {
  assert.equal(toMinorUnits(300), 30000);
  assert.equal(toMinorUnits('300.5'), 30050);
  assert.equal(toMinorUnits(4.35), 435);
  assert.equal(toMinorUnits('0.07'), 7);
  assert.throws(() => toMinorUnits(1.005));
  assert.throws(() => toMinorUnits('1e3'));
  assert.throws(() => toMinorUnits(-1));
  assert.equal(toDecimalString(60000), '600.00');
  assert.equal(toCashfreeAmount(435), 4.35);
  assert.equal(JSON.stringify({ a: toCashfreeAmount(45000) }), '{"a":450}');
});

test('create-order: authenticated owner gets a hosted-checkout session; amount comes from the server', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  assert.equal((await call(handleCreateOrder, deps, { registrationReference: t.ref })).status, 401);
  const res = await call(handleCreateOrder, deps, { registrationReference: t.ref, amountMinor: 1, amount: 1 }, t.token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'checkout');
  assert.equal(res.body.mode, 'sandbox');
  assert.equal(res.body.amountMinor, 30000);
  assert.ok(res.body.paymentSessionId.startsWith('session_'));
  const sent = cf.calls.find((c) => c.method === 'POST');
  assert.equal(sent.host, 'sandbox.cashfree.com');
  assert.equal(sent.body.order_amount, 300);
  assert.equal(sent.body.order_currency, 'INR');
  assert.equal(sent.headers['x-api-version'], '2025-01-01');
  assert.match(sent.headers['x-idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.ok(sent.body.order_meta.return_url.includes(encodeURIComponent(res.body.orderId)));
  assert.equal(JSON.stringify(res.body).includes(SECRET), false);

  const other = await newTeam();
  const denied = await call(handleCreateOrder, deps, { registrationReference: t.ref }, other.token);
  assert.equal(denied.status, 404);
});

test('create-order: rapid double clicks and retries produce a single Cashfree order', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  const results = await Promise.all(Array.from({ length: 6 }, () => call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token)));
  const ok = results.filter((r) => r.status === 200);
  assert.ok(ok.length >= 1);
  assert.ok(results.every((r) => r.status === 200 || (r.status === 409 && r.body.error === 'order_in_progress')), JSON.stringify(results));
  assert.equal(cf.calls.filter((c) => c.method === 'POST').length, 1);
  const again = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(again.body.paymentSessionId, ok[0].body.paymentSessionId);
  assert.equal(cf.calls.filter((c) => c.method === 'POST').length, 1);
});

test('create-order: a network failure leaves the attempt resumable with the same idempotency key', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  cf.failNextCreate('network');
  const first = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(first.status, 503);
  const busy = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(busy.status, 409);
  await db.admin.query(`update payments.order_attempts a set created_at = now() - interval '1 minute'
    from public.hackathon_teams t where t.id = a.registration_id and t.registration_id = $1`, [t.ref]);
  const resumed = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(resumed.status, 200, JSON.stringify(resumed.body));
  const posts = cf.calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].headers['x-idempotency-key'], posts[1].headers['x-idempotency-key']);
  assert.equal(posts[0].body.order_id, posts[1].body.order_id);
});

test('create-order: provider 4xx marks the attempt failed so the user can retry cleanly', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  cf.failNextCreate(400);
  assert.equal((await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token)).status, 502);
  const retry = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(retry.status, 200, JSON.stringify(retry.body) + JSON.stringify(deps.logs));
  assert.match(retry.body.orderId, /_a2$/);
});

test('production is refused unless explicitly enabled; sandbox orders never hit the production host', async () => {
  const cf = fakeCashfree();
  const t = await newTeam();
  const prod = makeDeps(cf, { environment: 'PRODUCTION', productionEnabled: false });
  const res = await call(handleCreateOrder, prod, { registrationReference: t.ref }, t.token);
  assert.equal(res.status, 503);
  assert.equal(res.body.error, 'production_payments_disabled');
  const prodOn = makeDeps(cf, { environment: 'PRODUCTION', productionEnabled: true });
  const mismatch = await call(handleCreateOrder, prodOn, { registrationReference: t.ref }, t.token);
  assert.equal(mismatch.status, 422);
  assert.equal(mismatch.body.error, 'environment_mismatch');
  assert.equal(cf.calls.length, 0);
});

test('webhook: valid signature triggers provider verification and confirms; tampering, duplicates and late failures are handled', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  const { body: order } = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);

  // A correctly signed webhook alone does not mark paid: the provider must agree.
  let r = await signedWebhook(deps, webhookPayload(order.orderId), { key: 'early-1' });
  assert.equal(r.status, 200);
  let s = await call(handlePaymentStatus, deps, { orderId: order.orderId }, t.token);
  assert.equal(s.body.summary.paymentStatus, 'Pending');

  // Invalid / modified payloads are rejected and write nothing.
  const before = await db.admin.query('select count(*)::int n from payments.webhook_events');
  r = await signedWebhook(deps, webhookPayload(order.orderId), { tamper: true });
  assert.equal(r.status, 401);
  r = await call(handleWebhook, deps, JSON.stringify(webhookPayload(order.orderId)), null,
    { 'x-webhook-timestamp': '1', 'x-webhook-signature': 'AAAA' });
  assert.equal(r.status, 401);
  r = await call(handleWebhook, deps, JSON.stringify(webhookPayload(order.orderId)), null, {});
  assert.equal(r.status, 401);
  const afterBad = await db.admin.query('select count(*)::int n from payments.webhook_events');
  assert.equal(afterBad.rows[0].n, before.rows[0].n);

  cf.pay(order.orderId, { id: 9001 });
  r = await signedWebhook(deps, webhookPayload(order.orderId), { key: 'evt-success-1' });
  assert.equal(r.status, 200);
  s = await call(handlePaymentStatus, deps, { orderId: order.orderId }, t.token);
  assert.equal(s.body.summary.view, 'paid_confirmed');

  r = await signedWebhook(deps, webhookPayload(order.orderId), { key: 'evt-success-1' });
  assert.deepEqual(r.body, { ok: true, duplicate: true });

  // Out-of-order failure for a different (earlier) payment does not downgrade.
  cf.orders.get(order.orderId).payments.unshift({ cf_payment_id: 9000, payment_status: 'FAILED', payment_amount: 300,
    payment_currency: 'INR', payment_time: new Date(Date.now() - 600000).toISOString() });
  r = await signedWebhook(deps, webhookPayload(order.orderId, 'FAILED'), { key: 'evt-fail-late' });
  assert.equal(r.status, 200);
  s = await call(handlePaymentStatus, deps, { orderId: order.orderId }, t.token);
  assert.equal(s.body.summary.view, 'paid_confirmed');

  // Webhook evidence is minimal: no customer details stored.
  const stored = await db.admin.query(`select * from payments.webhook_events where event_key = 'evt-success-1'`);
  assert.equal(JSON.stringify(stored.rows[0]).includes('redact@example.test'), false);

  r = await signedWebhook(deps, webhookPayload('tkh26_unknown_a1'), { key: 'evt-unknown' });
  assert.equal(r.status, 200);
  const unk = await db.admin.query(`select processing_status from payments.webhook_events where event_key = 'evt-unknown'`);
  assert.equal(unk.rows[0].processing_status, 'unmatched');
});

test('webhook: provider amount mismatch is flagged for review and never confirms', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  const { body: order } = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  cf.orders.get(order.orderId).order_amount = 1;
  cf.pay(order.orderId, { amount: 1 });
  await signedWebhook(deps, webhookPayload(order.orderId, 'SUCCESS', 1), { key: `mm-${order.orderId}` });
  const s = await call(handlePaymentStatus, deps, { orderId: order.orderId }, t.token);
  assert.equal(s.body.summary.paymentStatus, 'Pending');
  assert.equal(s.body.summary.view, 'needs_review');
});

test('status: browser return without a webhook is resolved by a provider refresh; others cannot read it', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  const { body: order } = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  let s = await call(handlePaymentStatus, deps, { orderId: order.orderId, refresh: true }, t.token);
  assert.equal(s.body.summary.view, 'pending');
  cf.pay(order.orderId, { status: 'USER_DROPPED', id: 7001 });
  await db.admin.query(`update payments.order_attempts set provider_checked_at = null where order_id = $1`, [order.orderId]);
  s = await call(handlePaymentStatus, deps, { orderId: order.orderId, refresh: true }, t.token);
  assert.equal(s.body.summary.view, 'cancelled');
  // Retry reuses the still-active order and session.
  const retry = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(retry.body.orderId, order.orderId);
  cf.pay(order.orderId, { id: 7002 });
  await db.admin.query(`update payments.order_attempts set provider_checked_at = null where order_id = $1`, [order.orderId]);
  s = await call(handlePaymentStatus, deps, { orderId: order.orderId, refresh: true }, t.token);
  assert.equal(s.body.summary.view, 'paid_confirmed');
  assert.equal(s.body.summary.registrationStatus, 'Confirmed');
  const other = await newTeam();
  assert.equal((await call(handlePaymentStatus, deps, { orderId: order.orderId }, other.token)).status, 404);
});

test('reconcile: requires the cron secret, recovers missed webhooks and expires abandoned orders', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  assert.equal((await call(handleReconcile, deps, {}, null, { 'x-cron-secret': 'nope' })).status, 403);
  const paid = await newTeam();
  const gone = await newTeam();
  const { body: o1 } = await call(handleCreateOrder, deps, { registrationReference: paid.ref }, paid.token);
  const { body: o2 } = await call(handleCreateOrder, deps, { registrationReference: gone.ref }, gone.token);
  cf.pay(o1.orderId);
  cf.expire(o2.orderId);
  await db.admin.query(`update payments.order_attempts set created_at = now() - interval '10 minutes', provider_checked_at = null
    where order_id = any($1)`, [[o1.orderId, o2.orderId]]);
  const r = await call(handleReconcile, deps, {}, null, { 'x-cron-secret': 'cron-secret-123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.checked >= 2);
  const s1 = await call(handlePaymentStatus, deps, { orderId: o1.orderId }, paid.token);
  assert.equal(s1.body.summary.view, 'paid_confirmed');
  const s2 = await call(handlePaymentStatus, deps, { orderId: o2.orderId }, gone.token);
  assert.equal(s2.body.summary.view, 'expired');
  // The expired team can start a fresh attempt.
  const fresh = await call(handleCreateOrder, deps, { registrationReference: gone.ref }, gone.token);
  assert.equal(fresh.status, 200);
  assert.match(fresh.body.orderId, /_a2$/);
});

test('refund: staff-only, disabled until configured, records provider confirmation', async () => {
  const cf = fakeCashfree();
  const deps = makeDeps(cf);
  const t = await newTeam();
  const { body: order } = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  cf.pay(order.orderId);
  await call(handlePaymentStatus, deps, { orderId: order.orderId, refresh: true }, t.token);
  const { rows } = await db.admin.query('select id from public.hackathon_teams where registration_id = $1', [t.ref]);
  const staff = await db.createUser({ role: 'management' });
  tokens.set('staff-token', { id: staff.id });
  const req = { registrationId: rows[0].id, amountMinor: 30000, reason: 'Test refund' };
  const disabled = await call(handleRefund, deps, req, 'staff-token');
  assert.equal(disabled.status, 422);
  assert.equal(disabled.body.error, 'refunds_disabled');
  await openCheckout({ refunds_enabled: true });
  assert.equal((await call(handleRefund, deps, req, t.token)).status, 403);
  const ok = await call(handleRefund, deps, req, 'staff-token');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.refund.status, 'SUCCESS');
  const team = await db.admin.query('select payment_status, status from public.hackathon_teams where id = $1', [rows[0].id]);
  assert.deepEqual(team.rows[0], { payment_status: 'Refunded', status: 'Cancelled' });
  await openCheckout({ refunds_enabled: false });
});

test('missing merchant credentials give a controlled "payments unavailable" state, never a paid result', async () => {
  const cf = fakeCashfree();
  const deps = { ...makeDeps(cf), cashfree: null };
  const t = await newTeam();
  const create = await call(handleCreateOrder, deps, { registrationReference: t.ref }, t.token);
  assert.equal(create.status, 503);
  assert.equal(create.body.error, 'payments_not_configured');
  const status = await call(handlePaymentStatus, deps, { refresh: true }, t.token);
  assert.equal(status.status, 200);
  assert.equal(status.body.summary.paymentStatus, 'Pending');
  assert.notEqual(status.body.summary.view, 'paid_confirmed');
  const reconcile = await call(handleReconcile, deps, {}, null, { 'x-cron-secret': 'cron-secret-123' });
  assert.equal(reconcile.status, 503);
  // A webhook cannot be accepted without the secret used to verify it.
  const noSecret = { ...deps, settings: { ...deps.settings, secretKey: '' } };
  const raw = JSON.stringify(webhookPayload('tkh26_x_a1'));
  const forged = await call(handleWebhook, noSecret, raw, null, { 'x-webhook-timestamp': '1', 'x-webhook-signature': 'Zm9yZ2Vk' });
  assert.equal(forged.status, 401);
  assert.equal(cf.calls.length, 0);
});
