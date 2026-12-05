import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { bearerToken, getSupabaseConfig, serviceHeaders, verifySupabaseAccessToken } from './supabaseAuth.js';

// The fee is decided here, on the server. The browser only says how many
// people are in the team; it never chooses the amount or currency.
export const HACKATHON_EVENT_ID = 'teklozy-hackathon-2026';
export const FEE_PER_PARTICIPANT_PAISE = 15000; // ₹150, inclusive of all applicable taxes
export const MIN_TEAM_SIZE = 2;
export const MAX_TEAM_SIZE = 4;

// Registration closes 12 December 2026, 11:59 PM IST (Hackathon Terms §1).
// Override with HACKATHON_REGISTRATION_CLOSES_AT (ISO 8601) if the date moves.
export const DEFAULT_REGISTRATION_CLOSES_AT = '2026-12-12T23:59:59+05:30';
export function registrationClosesAt(env = process.env) {
  const parsed = Date.parse(String(env.HACKATHON_REGISTRATION_CLOSES_AT || DEFAULT_REGISTRATION_CLOSES_AT));
  return Number.isFinite(parsed) ? parsed : Date.parse(DEFAULT_REGISTRATION_CLOSES_AT);
}
export const REGISTRATION_CLOSED_MESSAGE = 'Registration for Teklozy Hackathon 2026 is closed.';

// Looks up the account's existing registration for the hackathon (server
// side, service role). Returns the row or null; throws if the lookup fails so
// a database outage never lets a second payment through.
export async function findHackathonRegistration(userId, email, env = process.env) {
  const { supabaseUrl, serviceRoleKey } = getSupabaseConfig(env);
  if (!serviceRoleKey) throw new Error('SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not configured.');
  const url = new URL(`${supabaseUrl}/rest/v1/hackathon_registrations`);
  url.searchParams.set('select', 'id,registration_id,team_name,payment_status,payment_reference,user_id');
  const filters = [`user_id.eq.${userId}`];
  if (email) filters.push(`email.eq.${JSON.stringify(String(email).toLowerCase())}`);
  url.searchParams.set('or', `(${filters.join(',')})`);
  url.searchParams.set('event_id', `eq.${HACKATHON_EVENT_ID}`);
  url.searchParams.set('limit', '1');
  const res = await fetch(url.toString(), { headers: serviceHeaders(env) });
  if (!res.ok) throw new Error(`registration lookup failed (${res.status})`);
  const rows = await res.json();
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

// Writes a payment into public.hackathon_payments (status only moves
// forward; see migration 202612050002). Never throws: the ledger is for
// reconciliation and must not block a registration.
export async function recordHackathonPayment(entry, env = process.env) {
  try {
    const { supabaseUrl, serviceRoleKey } = getSupabaseConfig(env);
    if (!serviceRoleKey) return false;
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/record_hackathon_payment`, {
      method: 'POST',
      headers: serviceHeaders(env),
      body: JSON.stringify({
        p_payment_id: entry.paymentId,
        p_order_id: entry.orderId,
        p_user_id: entry.userId || null,
        p_amount_paise: Number(entry.amountPaise),
        p_currency: entry.currency || 'INR',
        p_status: entry.status,
        p_event: entry.event,
        p_registration_id: entry.registrationId || null,
      }),
    });
    if (!res.ok) console.error('[Teklozy Razorpay] ledger write failed', entry.paymentId, res.status);
    return res.ok;
  } catch (error) {
    console.error('[Teklozy Razorpay] ledger write failed', entry.paymentId, error instanceof Error ? error.message : '');
    return false;
  }
}

export function hackathonFeePaise(teamSize) {
  const size = Number(teamSize);
  if (!Number.isInteger(size) || size < MIN_TEAM_SIZE || size > MAX_TEAM_SIZE) return null;
  return size * FEE_PER_PARTICIPANT_PAISE;
}

function getRazorpayCredentials(env = process.env) {
  const keyId = (env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (env.RAZORPAY_KEY_SECRET || '').trim();
  return { keyId, keySecret };
}

function getClient(env, razorpayClient) {
  if (razorpayClient) return razorpayClient;
  const { keyId, keySecret } = getRazorpayCredentials(env);
  if (!keyId || !keySecret) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

const providerMessage = (error, fallback) => error?.error?.description || fallback;

export async function createRazorpayOrder({
  body = {},
  authHeader = '',
  env = process.env,
  razorpayClient = null,
  verifyUser = verifySupabaseAccessToken,
  findRegistration = findHackathonRegistration,
  now = Date.now(),
}) {
  const token = bearerToken(authHeader);
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Please log in before paying.' } };
  }
  const user = await verifyUser(token, env);
  if (!user?.id) {
    return { statusCode: 401, body: { ok: false, error: 'Your login session is invalid or expired. Please log in again.' } };
  }

  if (now > registrationClosesAt(env)) {
    return { statusCode: 403, body: { ok: false, error: REGISTRATION_CLOSED_MESSAGE } };
  }

  const amount = hackathonFeePaise(body?.teamSize);
  if (amount === null) {
    return { statusCode: 400, body: { ok: false, error: `Team size must be between ${MIN_TEAM_SIZE} and ${MAX_TEAM_SIZE} participants.` } };
  }

  const client = getClient(env, razorpayClient);
  if (!client) {
    console.error('[Teklozy Razorpay] RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured.');
    return { statusCode: 503, body: { ok: false, error: 'Online payment is not available right now. Please try again later.' } };
  }

  // One registration per account and e-mail: refuse to take a second payment.
  let existing;
  try {
    existing = await findRegistration(user.id, user.email, env);
  } catch (error) {
    console.error('[Teklozy Razorpay] registration lookup failed before order', error instanceof Error ? error.message : '');
    return { statusCode: 503, body: { ok: false, error: 'Online payment is not available right now. Please try again later.' } };
  }
  if (existing) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        error: `You already have a hackathon registration (${existing.registration_id || existing.id}) for team "${existing.team_name}".`,
        existingRegistrationId: existing.registration_id || existing.id,
      },
    };
  }

  try {
    const order = await client.orders.create({
      amount,
      currency: 'INR',
      receipt: `tkh26_${user.id.replace(/-/g, '').slice(0, 12)}_${Date.now().toString(36)}`.slice(0, 40),
      notes: { event_id: HACKATHON_EVENT_ID, user_id: user.id, team_size: String(Number(body.teamSize)) },
    });
    return {
      statusCode: 200,
      body: { ok: true, order_id: order.id, amount: order.amount, currency: order.currency, key_id: getRazorpayCredentials(env).keyId || undefined },
    };
  } catch (error) {
    console.error('[Teklozy Razorpay] order create failed', Number(error?.statusCode) || '', providerMessage(error, error instanceof Error ? error.message : ''));
    return { statusCode: 502, body: { ok: false, error: 'Could not start the payment. Please try again.' } };
  }
}

export function verifyRazorpaySignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature, env = process.env }) {
  const orderId = String(razorpay_order_id || '').trim();
  const paymentId = String(razorpay_payment_id || '').trim();
  const signature = String(razorpay_signature || '').trim();

  if (!orderId || !paymentId || !signature) {
    return { valid: false, statusCode: 400, error: 'Missing required fields: razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.' };
  }
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(orderId) || !/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return { valid: false, statusCode: 400, error: 'Payment signature verification failed.' };
  }

  const { keySecret } = getRazorpayCredentials(env);
  if (!keySecret) {
    return { valid: false, statusCode: 503, error: 'Online payment is not available right now.' };
  }

  const expected = Buffer.from(crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex'), 'utf8');
  const received = Buffer.from(signature.toLowerCase(), 'utf8');
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return { valid: false, statusCode: 400, error: 'Payment signature verification failed.' };
  }
  return { valid: true, statusCode: 200, orderId, paymentId };
}

// Signature check only (no state change). Kept for the checkout UI; the
// registration endpoint repeats the full verification below.
export async function handleVerifyRazorpayPayment({ body = {}, env = process.env }) {
  const verification = verifyRazorpaySignature({ ...body, env });
  if (!verification.valid) {
    return { statusCode: verification.statusCode, body: { ok: false, verified: false, error: verification.error } };
  }
  return { statusCode: 200, body: { ok: true, verified: true, order_id: verification.orderId, payment_id: verification.paymentId } };
}

// Full server-side confirmation used before a registration is marked Paid:
//  1. the Checkout signature is genuine;
//  2. Razorpay's own records show the order belongs to THIS account, is for
//     the hackathon, is in INR and is for exactly the fee of THIS team size;
//  3. the payment belongs to that order and is captured (an authorised but
//     uncaptured payment is captured here for exactly the expected amount).
// Returns { ok: true, orderId, paymentId, amountPaise } or { ok: false, statusCode, error }.
export async function confirmRazorpayPayment({ body = {}, userId, teamSize, env = process.env, razorpayClient = null, record = recordHackathonPayment }) {
  const sig = verifyRazorpaySignature({ ...body, env });
  if (!sig.valid) return { ok: false, statusCode: sig.statusCode, error: sig.error };

  const expected = hackathonFeePaise(teamSize);
  if (expected === null) return { ok: false, statusCode: 400, error: 'Invalid team size.' };

  const client = getClient(env, razorpayClient);
  if (!client) return { ok: false, statusCode: 503, error: 'Online payment is not available right now.' };

  let order;
  let payment;
  try {
    order = await client.orders.fetch(sig.orderId);
    payment = await client.payments.fetch(sig.paymentId);
  } catch (error) {
    console.error('[Teklozy Razorpay] fetch failed', sig.orderId, sig.paymentId, providerMessage(error, error instanceof Error ? error.message : ''));
    return { ok: false, statusCode: 502, error: `We could not confirm your payment with Razorpay yet. Please retry in a minute. Payment ID: ${sig.paymentId}` };
  }

  const notes = order?.notes || {};
  if (order?.id !== sig.orderId || payment?.order_id !== sig.orderId) {
    return { ok: false, statusCode: 400, error: 'This payment does not belong to this order.' };
  }
  if (notes.user_id !== userId || notes.event_id !== HACKATHON_EVENT_ID) {
    return { ok: false, statusCode: 403, error: 'This payment was made from a different account or for a different event.' };
  }
  // A payment started before registration closed may still be confirmed
  // after the deadline (order.created_at is Razorpay's own Unix time).
  if (Number(order.created_at) * 1000 > registrationClosesAt(env)) {
    return { ok: false, statusCode: 403, error: `${REGISTRATION_CLOSED_MESSAGE} Payment ID: ${sig.paymentId}. Please contact the organisers.` };
  }
  if (order.currency !== 'INR' || Number(order.amount) !== expected || payment.currency !== 'INR' || Number(payment.amount) !== expected) {
    return { ok: false, statusCode: 400, error: `The amount paid does not match the fee for a team of ${Number(teamSize)}. Payment ID: ${sig.paymentId}. Please contact the organisers.` };
  }

  if (payment.status === 'authorized') {
    try {
      payment = await client.payments.capture(sig.paymentId, expected, 'INR');
    } catch (error) {
      console.error('[Teklozy Razorpay] capture failed', sig.paymentId, providerMessage(error, ''));
      return { ok: false, statusCode: 502, error: `Your payment is authorised but not yet completed. Please retry in a minute. Payment ID: ${sig.paymentId}` };
    }
  }
  if (payment.status !== 'captured') {
    return { ok: false, statusCode: 402, error: `Payment is not complete (status: ${payment.status}). Your place is not confirmed.` };
  }
  await record({ paymentId: sig.paymentId, orderId: sig.orderId, userId, amountPaise: expected, currency: 'INR', status: 'captured', event: 'register.confirmed' }, env);
  return { ok: true, orderId: sig.orderId, paymentId: sig.paymentId, amountPaise: expected };
}
