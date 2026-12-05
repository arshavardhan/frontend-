import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { HACKATHON_EVENT_ID, recordHackathonPayment } from './razorpayHandler.js';
import { getSupabaseConfig, serviceHeaders } from './supabaseAuth.js';

// Razorpay webhook receiver (order.paid, payment.captured, payment.failed).
//
// It never confirms a registration by itself (the team details are only sent
// by the leader's browser). It records every hackathon payment in
// public.hackathon_payments so that payments which never became a
// registration (browser closed after paying, a second payment) show up in
// public.audit_hackathon_payments() for the organisers to confirm or refund.
//
// Security: the X-Razorpay-Signature header is an HMAC-SHA256 (hex) of the
// exact raw request body with RAZORPAY_WEBHOOK_SECRET. The body is verified
// before it is parsed. Duplicate deliveries (same x-razorpay-event-id) are
// safe to process again and are noted; out-of-order events are safe because
// the ledger status only moves forward.

const HANDLED = new Set(['order.paid', 'payment.captured', 'payment.authorized', 'payment.failed']);

export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!secret || !signature || typeof rawBody !== 'string') return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex'), 'utf8');
  const received = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

async function markEventSeen(eventId, eventType, env) {
  // Returns true if this delivery is new, false if it was already processed.
  // With resolution=ignore-duplicates PostgREST returns only inserted rows.
  const { supabaseUrl } = getSupabaseConfig(env);
  const res = await fetch(`${supabaseUrl}/rest/v1/razorpay_webhook_events`, {
    method: 'POST',
    headers: { ...serviceHeaders(env), Prefer: 'return=representation,resolution=ignore-duplicates' },
    body: JSON.stringify({ event_id: eventId, event_type: eventType }),
  });
  if (!res.ok) throw new Error(`webhook event store failed (${res.status})`);
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

async function trustedOrder(orderId, env, client) {
  // Order notes are set by our server when the order is created, so they are
  // the trusted source of user_id / event_id (payment notes come from the
  // browser and are ignored).
  try {
    const rz = client || new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
    return await rz.orders.fetch(orderId);
  } catch (error) {
    console.error('[Teklozy Webhook] order fetch failed', orderId, error?.error?.description || (error instanceof Error ? error.message : ''));
    return null;
  }
}

export async function handleRazorpayWebhook({ rawBody, headers = {}, env = process.env, razorpayClient = null, record = recordHackathonPayment, seen = markEventSeen }) {
  const header = (name) => headers[name] ?? headers[name.toLowerCase()] ?? (typeof headers.get === 'function' ? headers.get(name) : undefined);
  const secret = String(env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    console.error('[Teklozy Webhook] RAZORPAY_WEBHOOK_SECRET is not configured.');
    return { statusCode: 503, body: { ok: false } };
  }
  if (!verifyWebhookSignature(rawBody, header('x-razorpay-signature'), secret)) {
    return { statusCode: 401, body: { ok: false } };
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { statusCode: 400, body: { ok: false } };
  }
  const type = String(event?.event || '');
  if (!HANDLED.has(type)) return { statusCode: 200, body: { ok: true, ignored: true } };

  const eventId = String(header('x-razorpay-event-id') || '').slice(0, 100);

  const payment = event?.payload?.payment?.entity || {};
  const orderEntity = event?.payload?.order?.entity || null;
  const paymentId = String(payment.id || '');
  const orderId = String(payment.order_id || orderEntity?.id || '');
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^order_[A-Za-z0-9]+$/.test(orderId)) {
    return { statusCode: 200, body: { ok: true, ignored: true } };
  }

  const order = orderEntity && orderEntity.id === orderId ? orderEntity : await trustedOrder(orderId, env, razorpayClient);
  if (!order) return { statusCode: 500, body: { ok: false } }; // retry later
  if (order?.notes?.event_id !== HACKATHON_EVENT_ID) {
    return { statusCode: 200, body: { ok: true, ignored: true } }; // not a hackathon payment
  }

  const status = type === 'payment.failed' ? 'failed'
    : type === 'payment.authorized' ? 'authorized'
    : 'captured';
  const ok = await record({
    paymentId,
    orderId,
    userId: /^[0-9a-f-]{36}$/i.test(String(order.notes.user_id || '')) ? order.notes.user_id : null,
    amountPaise: Number(payment.amount || order.amount_paid || order.amount),
    currency: payment.currency || order.currency || 'INR',
    status,
    event: type,
  }, env);
  if (!ok) return { statusCode: 500, body: { ok: false } }; // Razorpay retries
  // Remember the delivery only after it was processed, so a failed attempt is
  // retried in full. Re-processing a duplicate is harmless (forward-only).
  let duplicate = false;
  if (eventId) duplicate = !(await seen(eventId, type, env).catch(() => true));
  return { statusCode: 200, body: { ok: true, duplicate } };
}
