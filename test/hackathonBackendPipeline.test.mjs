// Hackathon registration (/api/hackathon/register) with mocked Supabase,
// Razorpay and Google APIs. No real network calls.
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  handleHackathonRegistration,
  handleRetryHackathonSheetsSync,
  HACKATHON_TERMS_VERSION,
} from '../backend/server/hackathonRegisterHandler.js';

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const SECRET = 'test_razorpay_secret';
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'pranay@example.com' };
const ORDER = 'order_TestOrder001';
const PAYMENT = 'pay_TestPayment001';
const sign = (order, payment, secret = SECRET) => crypto.createHmac('sha256', secret).update(`${order}|${payment}`).digest('hex');

function env(extra = {}) {
  return {
    VITE_SUPABASE_URL: 'https://mock-project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'mock-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key',
    RAZORPAY_KEY_ID: 'rzp_test_mock',
    RAZORPAY_KEY_SECRET: SECRET,
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'test@example.iam.gserviceaccount.com',
    GOOGLE_PRIVATE_KEY: privateKey,
    GOOGLE_HACKATHON_SHEET_ID: 'sheet-hackathon-123',
    ...extra,
  };
}

function payload(overrides = {}) {
  return {
    fullName: 'Pranay Kumar',
    email: 'someone-else@example.com', // ignored: leader = signed-in account
    phone: '9876543210',
    college: 'Chalapathi Institute of Engineering',
    branch: 'CSE',
    currentYear: '3rd Year',
    teamName: 'Quantum Builders',
    teamSize: 2,
    preferredDomain: 'Medical',
    challengeTitle: 'Blood Transfusion Safety and Traceability',
    termsAccepted: true,
    termsVersion: 'hackathon-2026-v1', // ignored: server records its own version
    paymentStatus: 'Paid', // ignored
    studentId: 'spoofed-user-id', // ignored
    teamMembers: [{ name: 'Harsha Vardhan', email: 'harsha@example.com', phone: '9876543211', college: 'CIET' }],
    razorpay_order_id: ORDER,
    razorpay_payment_id: PAYMENT,
    razorpay_signature: sign(ORDER, PAYMENT),
    ...overrides,
  };
}

function razorpay({ order = {}, payment = {}, captureTo = 'captured' } = {}) {
  const calls = { capture: 0 };
  return {
    calls,
    orders: {
      fetch: async (id) => ({ id, amount: 30000, currency: 'INR', created_at: Math.floor(Date.parse('2026-12-05T10:00:00Z') / 1000), notes: { event_id: 'teklozy-hackathon-2026', user_id: USER.id, team_size: '2' }, ...order }),
    },
    payments: {
      fetch: async (id) => ({ id, order_id: ORDER, amount: 30000, currency: 'INR', status: 'captured', ...payment }),
      capture: async (id, amount) => { calls.capture += 1; return { id, order_id: ORDER, amount, currency: 'INR', status: captureTo }; },
    },
  };
}

// Mocked Supabase REST + Google Sheets. `db` holds hackathon_registrations rows.
function mockBackend({ sheetsFail = false, role = 'student' } = {}) {
  const db = { rows: [], ledger: [], appended: [] };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url));
    const method = opts.method || 'GET';
    if (u.includes('/auth/v1/user')) {
      const token = (opts.headers?.Authorization || '').replace('Bearer ', '');
      return token === 'valid-jwt' ? Response.json(USER) : new Response('{}', { status: 401 });
    }
    if (u.includes('/rest/v1/profiles')) return Response.json([{ role }]);
    if (u.includes('/rest/v1/rpc/record_hackathon_payment')) { db.ledger.push(JSON.parse(opts.body)); return new Response(null, { status: 204 }); }
    if (u.includes('/rest/v1/hackathon_registrations')) {
      if (method === 'POST') {
        const row = { id: crypto.randomUUID(), ...JSON.parse(opts.body) };
        if (db.rows.some((r) => r.user_id === row.user_id || r.payment_reference === row.payment_reference)) {
          return Response.json({ code: '23505', message: 'duplicate key' }, { status: 409 });
        }
        db.rows.push(row);
        return Response.json([row], { status: 201 });
      }
      if (method === 'PATCH') return Response.json([]);
      if (u.includes('payment_reference=eq.')) {
        const ref = u.split('payment_reference=eq.')[1].split('&')[0];
        return Response.json(db.rows.filter((r) => r.payment_reference === ref));
      }
      if (u.includes('sheets_synced=eq.false')) return Response.json(db.rows.filter((r) => !r.sheets_synced));
      if (u.includes('or=(')) return Response.json(db.rows.filter((r) => r.user_id === USER.id || r.email === USER.email));
      return Response.json([]);
    }
    if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'g-tok', expires_in: 3600 });
    if (u.includes('sheets.googleapis.com')) {
      if (sheetsFail) return Response.json({ error: { message: 'Temporary 503' } }, { status: 503 });
      if (u.includes('fields=sheets.properties.title')) return Response.json({ sheets: [{ properties: { title: 'Registrations' } }] });
      if (u.includes('A1:Z1')) return Response.json({ values: [['Registration ID']] });
      if (u.includes('A2:A')) return Response.json({ values: [] });
      if (u.includes(':append')) { db.appended.push(JSON.parse(opts.body).values[0]); return Response.json({ updates: { updatedRows: 1 } }); }
      return Response.json({});
    }
    return new Response('{}', { status: 404 });
  };
  db.restore = () => { globalThis.fetch = original; };
  return db;
}

describe('Hackathon registration: payment confirmed on the server', () => {
  let db;
  beforeEach(() => { db = mockBackend(); });
  afterEach(() => db.restore());

  it('rejects requests without a login (401)', async () => {
    const res = await handleHackathonRegistration({ body: payload(), authHeader: '', env: env() });
    assert.equal(res.statusCode, 401);
  });

  it('returns a controlled 503 when the server is missing its Supabase service key', async () => {
    const res = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env({ SUPABASE_SERVICE_ROLE_KEY: '' }) });
    assert.equal(res.statusCode, 503);
    assert.doesNotMatch(res.body.error, /SERVICE_ROLE|supabase/i, 'no configuration details in the message');
  });

  it('rejects unaccepted terms and over-long fields (400)', async () => {
    const r1 = await handleHackathonRegistration({ body: payload({ termsAccepted: false }), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    assert.equal(r1.statusCode, 400);
    const r2 = await handleHackathonRegistration({ body: payload({ teamName: 'x'.repeat(500) }), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    assert.equal(r2.statusCode, 400);
  });

  it('refuses to register without payment proof (402) — a browser "Paid" claim is not enough', async () => {
    const res = await handleHackathonRegistration({
      body: payload({ razorpay_order_id: undefined, razorpay_payment_id: undefined, razorpay_signature: undefined }),
      authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay(),
    });
    assert.equal(res.statusCode, 402);
    assert.equal(db.rows.length, 0);
  });

  it('rejects a forged signature (400) and saves nothing', async () => {
    const res = await handleHackathonRegistration({
      body: payload({ razorpay_signature: sign(ORDER, PAYMENT, 'wrong-secret') }),
      authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay(),
    });
    assert.equal(res.statusCode, 400);
    assert.equal(db.rows.length, 0);
  });

  it('rejects an order created for another account (403)', async () => {
    const res = await handleHackathonRegistration({
      body: payload(), authHeader: 'Bearer valid-jwt', env: env(),
      razorpayClient: razorpay({ order: { notes: { event_id: 'teklozy-hackathon-2026', user_id: '22222222-2222-4222-8222-222222222222' } } }),
    });
    assert.equal(res.statusCode, 403);
    assert.equal(db.rows.length, 0);
  });

  it('rejects a payment for the wrong amount (paid for 2, registering 4)', async () => {
    const res = await handleHackathonRegistration({
      body: payload({ teamSize: 4, teamMembers: [1, 2, 3].map((i) => ({ name: `M${i}`, email: `m${i}@example.com`, phone: '9876500000', college: 'CIET' })) }),
      authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay(),
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /amount paid does not match/i);
    assert.equal(db.rows.length, 0);
  });

  it('does not confirm a failed or pending payment (402)', async () => {
    for (const status of ['failed', 'created']) {
      const res = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay({ payment: { status } }) });
      assert.equal(res.statusCode, 402, status);
    }
    assert.equal(db.rows.length, 0);
  });

  it('captures an authorised payment for exactly the fee, then confirms', async () => {
    const rz = razorpay({ payment: { status: 'authorized' } });
    const res = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: rz });
    assert.equal(res.statusCode, 201);
    assert.equal(rz.calls.capture, 1);
  });

  it('saves a confirmed registration with server-decided values and syncs the sheet', async () => {
    const res = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    assert.equal(res.statusCode, 201);
    const row = db.rows[0];
    assert.equal(row.user_id, USER.id, 'owner = verified account, not the studentId sent');
    assert.equal(row.email, USER.email, 'leader e-mail = account e-mail');
    assert.equal(row.payment_status, 'Paid');
    assert.equal(row.registration_status, 'Confirmed');
    assert.equal(row.payment_reference, PAYMENT);
    assert.equal(row.razorpay_order_id, ORDER);
    assert.equal(Number(row.total_fee), 300);
    assert.equal(row.terms_version, HACKATHON_TERMS_VERSION);
    assert.match(row.registration_id, /^TK-EVT-2026-[0-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(res.body.sheetsSync.synced, true);
    assert.equal(db.appended.length, 1);
    assert.ok(db.ledger.some((l) => l.p_payment_id === PAYMENT && l.p_status === 'captured' && l.p_registration_id === row.registration_id));
  });

  it('is retry-safe: sending the same payment again returns the same registration', async () => {
    const first = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    const again = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    assert.equal(again.statusCode, 200);
    assert.equal(again.body.replayed, true);
    assert.equal(again.body.registration.id, first.body.registration.id);
    assert.equal(db.rows.length, 1);
  });

  it('refuses a second registration for the same account and mentions refund for a second payment (409)', async () => {
    await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    const second = await handleHackathonRegistration({
      body: payload({ razorpay_payment_id: 'pay_SecondPay002', razorpay_signature: sign(ORDER, 'pay_SecondPay002') }),
      authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay(),
    });
    assert.equal(second.statusCode, 409);
    assert.match(second.body.error, /pay_SecondPay002/);
    assert.equal(db.rows.length, 1);
  });

  it('checkDuplicateOnly reports an existing registration before payment', async () => {
    const before = await handleHackathonRegistration({ body: { checkDuplicateOnly: true }, authHeader: 'Bearer valid-jwt', env: env() });
    assert.equal(before.statusCode, 200);
    await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
    const after = await handleHackathonRegistration({ body: { checkDuplicateOnly: true }, authHeader: 'Bearer valid-jwt', env: env() });
    assert.equal(after.statusCode, 409);
  });

  it('refuses payments for orders created after registration closed', async () => {
    const res = await handleHackathonRegistration({
      body: payload(), authHeader: 'Bearer valid-jwt', env: env(),
      razorpayClient: razorpay({ order: { created_at: Math.floor(Date.parse('2026-12-13T00:00:00+05:30') / 1000) } }),
    });
    assert.equal(res.statusCode, 403);
    assert.equal(db.rows.length, 0);
  });
});

describe('Hackathon registration: Google Sheets failure and retry', () => {
  it('keeps the registration when Sheets fails, without leaking the Google error; only management can retry', async () => {
    const db = mockBackend({ sheetsFail: true });
    try {
      const res = await handleHackathonRegistration({ body: payload(), authHeader: 'Bearer valid-jwt', env: env(), razorpayClient: razorpay() });
      assert.equal(res.statusCode, 201);
      assert.equal(res.body.sheetsSync.synced, false);
      assert.equal(res.body.sheetsSync.error, null);
      assert.equal(db.rows.length, 1);

      const student = await handleRetryHackathonSheetsSync({ authHeader: 'Bearer valid-jwt', env: env() });
      assert.equal(student.statusCode, 403);
    } finally {
      db.restore();
    }

    const db2 = mockBackend({ role: 'management' });
    try {
      db2.rows.push({ id: 'r1', registration_id: 'TK-EVT-2026-AAAA1111', user_id: USER.id, team_name: 'T', track: 'Medical — X', participants: [], sheets_synced: false, payment_status: 'Paid' });
      const retry = await handleRetryHackathonSheetsSync({ authHeader: 'Bearer valid-jwt', env: env() });
      assert.equal(retry.statusCode, 200);
      assert.equal(retry.body.results[0].synced, true);
    } finally {
      db2.restore();
    }
  });
});
