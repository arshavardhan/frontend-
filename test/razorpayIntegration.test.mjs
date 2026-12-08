import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  createRazorpayOrder,
  handleVerifyRazorpayPayment,
  verifyRazorpayOrderAndPayment,
  isHackathonRegistrationClosed,
  computeHackathonFeePaise,
  FEE_PER_PARTICIPANT_INR,
} from '../backend/server/razorpayHandler.js';
import { sanitizeSheetCell } from '../backend/server/sheetsHandler.js';
import { handleManualSheetsSync } from '../api/sheets/sync.js';

describe('Razorpay Standard Checkout & Launch Security Integration', () => {
  const testEnv = {
    VITE_SUPABASE_URL: 'https://mock-project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'mock-anon-key',
    RAZORPAY_KEY_ID: 'rzp_test_dummyKey123',
    RAZORPAY_KEY_SECRET: 'dummy_secret_key_for_hmac_tests',
    HACKATHON_REGISTRATION_CLOSES_AT: '2026-12-17T23:59:59+05:30',
  };

  function withMockAuthFetch(userId = 'auth-user-1', profileRole = 'student', fn) {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: userId, email: 'student@example.com' }), { status: 200 });
      }
      if (u.includes('/rest/v1/profiles')) {
        return new Response(JSON.stringify([{ role: profileRole }]), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };
    return Promise.resolve()
      .then(fn)
      .finally(() => {
        globalThis.fetch = origFetch;
      });
  }

  it('1. Rejects unauthenticated create-order requests with 401', async () => {
    const res = await createRazorpayOrder({
      body: { teamSize: 2 },
      authHeader: '',
      env: testEnv,
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
  });

  it('2. Rejects invalid teamSize with 400', async () => {
    await withMockAuthFetch('user-1', 'student', async () => {
      const res = await createRazorpayOrder({
        body: { teamSize: 1, amount: 100 },
        authHeader: 'Bearer valid-token',
        env: testEnv,
        now: new Date('2026-12-05T12:00:00+05:30'),
      });
      assert.equal(res.statusCode, 400);
      assert.equal(res.body.ok, false);
    });
  });

  it('3. Server computes fee (teamSize * 14900 paise) and ignores spoofed client amount', async () => {
    await withMockAuthFetch('user-99', 'student', async () => {
      let capturedPayload = null;
      const mockClient = {
        orders: {
          create: async (payload) => {
            capturedPayload = payload;
            return {
              id: 'order_Test123456',
              amount: payload.amount,
              currency: payload.currency,
            };
          },
        },
      };
      const res = await createRazorpayOrder({
        body: { teamSize: 3, amount: 100, currency: 'USD', receipt: 'rcpt_3' },
        authHeader: 'Bearer valid-token',
        env: testEnv,
        razorpayClient: mockClient,
        now: new Date('2026-12-05T12:00:00+05:30'),
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.order_id, 'order_Test123456');
      assert.equal(res.body.amount, 44700);
      assert.equal(res.body.currency, 'INR');
      assert.equal(capturedPayload.notes.user_id, 'user-99');
      assert.equal(capturedPayload.notes.event_id, 'teklozy-hackathon-2026');
    });
  });

  it('4. Refuses create-order after 17 Dec 2026 registration deadline (400)', async () => {
    await withMockAuthFetch('user-1', 'student', async () => {
      const res = await createRazorpayOrder({
        body: { teamSize: 2 },
        authHeader: 'Bearer valid-token',
        env: testEnv,
        now: new Date('2026-12-18T00:01:00+05:30'),
      });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.error, /closed/i);
    });
  });

  it('5. Handles Razorpay API errors cleanly with 500 without leaking internals', async () => {
    await withMockAuthFetch('user-1', 'student', async () => {
      const failingClient = {
        orders: {
          create: async () => {
            throw new Error('Internal secret socket hangup');
          },
        },
      };
      const res = await createRazorpayOrder({
        body: { teamSize: 2 },
        authHeader: 'Bearer valid-token',
        env: testEnv,
        razorpayClient: failingClient,
        now: new Date('2026-12-05T12:00:00+05:30'),
      });
      assert.equal(res.statusCode, 500);
      assert.equal(res.body.ok, false);
      assert.equal(res.body.error.includes('socket'), false);
    });
  });

  it('6. Rejects verify-payment on missing fields or HMAC-SHA256 mismatch (400)', async () => {
    const missing = await handleVerifyRazorpayPayment({
      body: { razorpay_order_id: 'order_1' },
      env: testEnv,
    });
    assert.equal(missing.statusCode, 400);
    assert.equal(missing.body.verified, false);

    const mismatch = await handleVerifyRazorpayPayment({
      body: {
        razorpay_order_id: 'order_Test123',
        razorpay_payment_id: 'pay_Test456',
        razorpay_signature: 'invalid_signature_hex',
      },
      env: testEnv,
    });
    assert.equal(mismatch.statusCode, 400);
    assert.equal(mismatch.body.verified, false);
  });

  it('7. Verifies valid HMAC-SHA256 signature and captures authorized payment for exact amount', async () => {
    const orderId = 'order_Test123';
    const paymentId = 'pay_Test456';
    const validSig = crypto
      .createHmac('sha256', testEnv.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const sigRes = await handleVerifyRazorpayPayment({
      body: {
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: validSig,
      },
      env: testEnv,
    });
    assert.equal(sigRes.statusCode, 200);
    assert.equal(sigRes.body.verified, true);

    let capturedAmount = 0;
    const mockClient = {
      orders: {
        fetch: async () => ({
          id: orderId,
          amount: 29800,
          currency: 'INR',
          notes: { user_id: 'user-1', event_id: 'teklozy-hackathon-2026' },
        }),
      },
      payments: {
        fetch: async () => ({ id: paymentId, order_id: orderId, status: 'authorized' }),
        capture: async (_id, amt) => {
          capturedAmount = amt;
          return { id: paymentId, order_id: orderId, status: 'captured' };
        },
      },
    };
    const fullRes = await verifyRazorpayOrderAndPayment({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSig,
      userId: 'user-1',
      teamSize: 2,
      env: testEnv,
      razorpayClient: mockClient,
    });
    assert.equal(fullRes.valid, true);
    assert.equal(capturedAmount, 29800);
  });

  it('8. Escapes spreadsheet formula injection (=, +, -, @) as plain text', () => {
    assert.equal(sanitizeSheetCell('=IMPORTXML("http://evil")'), "'=IMPORTXML(\"http://evil\")");
    assert.equal(sanitizeSheetCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(sanitizeSheetCell('-1+1'), "'-1+1");
    assert.equal(sanitizeSheetCell('@cmd'), "'@cmd");
    assert.equal(sanitizeSheetCell('Quantum Builders'), 'Quantum Builders');
  });

  it('9. /api/sheets/sync rejects anonymous (401) and student (403) callers', async () => {
    const anon = await handleManualSheetsSync({ body: { type: 'hackathon', payload: {} }, authHeader: '', env: testEnv });
    assert.equal(anon.statusCode, 401);

    await withMockAuthFetch('student-1', 'student', async () => {
      const student = await handleManualSheetsSync({
        body: { type: 'hackathon', payload: {} },
        authHeader: 'Bearer valid-token',
        env: testEnv,
      });
      assert.equal(student.statusCode, 403);
    });
  });

  it('10. Default deadline is 17 Dec 2026 11:59 PM IST and fee is ₹149 per participant', () => {
    assert.equal(isHackathonRegistrationClosed({}, new Date('2026-12-17T23:00:00+05:30')), false);
    assert.equal(isHackathonRegistrationClosed({}, new Date('2026-12-18T00:00:01+05:30')), true);
    assert.equal(FEE_PER_PARTICIPANT_INR, 149);
    assert.equal(computeHackathonFeePaise(2), 29800);
    assert.equal(computeHackathonFeePaise(4), 59600);
  });
});
