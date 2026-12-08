import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { verifySupabaseAccessToken } from './supabaseAuth.js';

export const HACKATHON_EVENT_ID = 'teklozy-hackathon-2026';
export const DEFAULT_REGISTRATION_CLOSES_AT = '2026-12-17T23:59:59+05:30';
export const FEE_PER_PARTICIPANT_INR = 149;

function getRazorpayCredentials(env = process.env) {
  const keyId = (env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (env.RAZORPAY_KEY_SECRET || '').trim();
  return { keyId, keySecret };
}

export function isHackathonRegistrationClosed(env = process.env, now = new Date()) {
  const rawDeadline = (env.HACKATHON_REGISTRATION_CLOSES_AT || DEFAULT_REGISTRATION_CLOSES_AT).trim();
  const deadlineMs = Date.parse(rawDeadline);
  if (!Number.isFinite(deadlineMs)) return false;
  return now.getTime() > deadlineMs;
}

export function computeHackathonFeePaise(teamSize) {
  const size = Number(teamSize);
  if (!Number.isInteger(size) || size < 2 || size > 4) {
    return null;
  }
  return size * FEE_PER_PARTICIPANT_INR * 100;
}

export async function createRazorpayOrder({
  body = {},
  authHeader = '',
  env = process.env,
  razorpayClient = null,
  now = new Date(),
}) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return {
      statusCode: 401,
      body: { ok: false, error: 'Authentication required before creating a payment order.' },
    };
  }

  const verifiedUser = await verifySupabaseAccessToken(token, env);
  if (!verifiedUser) {
    return {
      statusCode: 401,
      body: { ok: false, error: 'Your login session is invalid or expired. Please log in again.' },
    };
  }

  if (isHackathonRegistrationClosed(env, now)) {
    return {
      statusCode: 400,
      body: { ok: false, error: 'Hackathon registration closed on 17 December 2026.' },
    };
  }

  // Server computes exact fee from validated teamSize (2..4 * ₹149 = 29800..59600 paise)
  const teamSize = Number(body?.teamSize);
  const amount = computeHackathonFeePaise(teamSize);
  if (!amount || amount < 100) {
    return {
      statusCode: 400,
      body: { ok: false, error: 'Team size must be between 2 and 4 participants.' },
    };
  }

  const currency = 'INR';
  const receipt = String(body?.receipt || `tk_${Date.now()}`).trim().slice(0, 40);

  const { keyId, keySecret } = getRazorpayCredentials(env);
  if (!razorpayClient && (!keyId || !keySecret)) {
    return {
      statusCode: 500,
      body: { ok: false, error: 'Payment gateway is not configured on the server.' },
    };
  }

  try {
    const client = razorpayClient || new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await client.orders.create({
      amount,
      currency,
      receipt,
      notes: {
        user_id: verifiedUser.id,
        event_id: HACKATHON_EVENT_ID,
        team_size: String(teamSize),
      },
    });

    return {
      statusCode: 200,
      body: {
        ok: true,
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        key_id: keyId,
      },
    };
  } catch (error) {
    console.error('[Razorpay Create Order Error]', error);
    const status = Number(error?.statusCode);
    if (status === 401) {
      return {
        statusCode: 502,
        body: { ok: false, error: 'Payment gateway authentication failed. Please contact support.' },
      };
    }

    return {
      statusCode: 500,
      body: { ok: false, error: 'Unable to initialize payment order. Please try again.' },
    };
  }
}

export function verifyRazorpaySignature({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  env = process.env,
}) {
  const orderId = String(razorpay_order_id || '').trim();
  const paymentId = String(razorpay_payment_id || '').trim();
  const signature = String(razorpay_signature || '').trim();

  if (!orderId || !paymentId || !signature) {
    return {
      valid: false,
      statusCode: 400,
      error: 'Missing required payment verification fields.',
    };
  }

  const { keySecret } = getRazorpayCredentials(env);
  if (!keySecret) {
    return {
      valid: false,
      statusCode: 500,
      error: 'Payment gateway secret is not configured on the server.',
    };
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const receivedBuf = Buffer.from(signature, 'utf8');
  const matches = expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);

  if (!matches) {
    return {
      valid: false,
      statusCode: 400,
      error: 'Payment signature verification failed.',
    };
  }

  return {
    valid: true,
    statusCode: 200,
  };
}

export async function verifyRazorpayOrderAndPayment({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  userId,
  teamSize,
  env = process.env,
  razorpayClient = null,
}) {
  const sigCheck = verifyRazorpaySignature({
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    env,
  });
  if (!sigCheck.valid) {
    return sigCheck;
  }

  const expectedAmountPaise = computeHackathonFeePaise(teamSize);
  if (!expectedAmountPaise) {
    return { valid: false, statusCode: 400, error: 'Invalid team size for payment verification.' };
  }

  const { keyId, keySecret } = getRazorpayCredentials(env);
  if (!razorpayClient && (!keyId || !keySecret)) {
    return { valid: false, statusCode: 500, error: 'Payment gateway is not configured.' };
  }

  try {
    const client = razorpayClient || new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await client.orders.fetch(String(razorpay_order_id).trim());
    if (!order || order.currency !== 'INR' || Number(order.amount) !== expectedAmountPaise) {
      return {
        valid: false,
        statusCode: 400,
        error: 'Payment order amount or currency does not match registration fee.',
      };
    }

    if (userId && order.notes?.user_id && order.notes.user_id !== userId) {
      return {
        valid: false,
        statusCode: 403,
        error: 'This payment order belongs to a different account.',
      };
    }

    if (order.notes?.event_id && order.notes.event_id !== HACKATHON_EVENT_ID) {
      return {
        valid: false,
        statusCode: 400,
        error: 'This payment order is not for Teklozy Hackathon 2026.',
      };
    }

    let payment = await client.payments.fetch(String(razorpay_payment_id).trim());
    if (!payment || payment.order_id !== order.id) {
      return {
        valid: false,
        statusCode: 400,
        error: 'Payment does not belong to this order.',
      };
    }

    if (payment.status === 'authorized') {
      payment = await client.payments.capture(payment.id, expectedAmountPaise, 'INR');
    }

    if (payment.status !== 'captured') {
      return {
        valid: false,
        statusCode: 400,
        error: 'Payment is not captured yet. Please complete payment or wait for confirmation.',
      };
    }

    return {
      valid: true,
      statusCode: 200,
      paymentId: payment.id,
      orderId: order.id,
      amountPaise: Number(order.amount),
    };
  } catch (error) {
    console.error('[Razorpay Order/Payment Fetch Error]', error);
    return {
      valid: false,
      statusCode: 502,
      error: 'Unable to confirm payment status with Razorpay. Please retry.',
    };
  }
}

export async function handleVerifyRazorpayPayment({ body = {}, env = process.env }) {
  const verification = verifyRazorpaySignature({
    razorpay_order_id: body?.razorpay_order_id,
    razorpay_payment_id: body?.razorpay_payment_id,
    razorpay_signature: body?.razorpay_signature,
    env,
  });

  if (!verification.valid) {
    return {
      statusCode: verification.statusCode,
      body: {
        ok: false,
        verified: false,
        error: verification.error,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      verified: true,
      order_id: String(body.razorpay_order_id).trim(),
      payment_id: String(body.razorpay_payment_id).trim(),
    },
  };
}
