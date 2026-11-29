// deno-lint-ignore-file no-explicit-any -- provider and DB responses are untyped JSON, validated field by field below.
// Request handlers for hackathon payments. Runtime-neutral: Deno entry points
// in ../<function>/index.ts pass real dependencies; tests pass a real database
// and a scripted Cashfree.
//
// Trust model
// - The browser sends only a registration reference or order id, plus the
//   user's Supabase access token. It never sends amounts or payment state.
// - Amount and currency come from payments.event_config via begin_attempt().
// - Paid state is written only by payments.apply_provider_state(), fed from
//   Cashfree's authenticated Get Order / Get Payments APIs.
// - Webhooks are signature-checked on the exact raw body, deduplicated, then
//   used only as a trigger to fetch authoritative state.

import {
  CashfreeApiError, type CashfreeClient, type CashfreeEnvironment, sha256Hex, verifyWebhookSignature,
} from './cashfree.ts';

export interface Db {
  /** select payments.<fn>($1, ...) as r — returns r (already JSON-decoded). */
  call(fn: string, args: unknown[]): Promise<any>;
  /** Arbitrary parameterised query; returns rows. */
  query(sql: string, args: unknown[]): Promise<any[]>;
}

export interface Settings {
  environment: CashfreeEnvironment;
  /** Second switch required before PRODUCTION orders can be created. */
  productionEnabled: boolean;
  secretKey: string;
  appUrl: string;
  notifyUrl: string;
  allowedOrigins: string[];
  cronSecret: string;
  eventId: string;
}

export interface Deps {
  db: Db;
  cashfree: CashfreeClient | null;
  settings: Settings;
  /** Resolves a Supabase access token to a user id, or null. */
  authenticate(token: string): Promise<{ id: string } | null>;
  log(event: string, detail?: Record<string, unknown>): void;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function corsHeaders(req: Request, settings: Settings): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allowed = settings.allowedOrigins.includes(origin) ? origin : settings.allowedOrigins[0] ?? '';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 4096) throw new HttpError(413, 'payload_too_large');
  try {
    const value = text ? JSON.parse(text) : {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

async function requireUser(req: Request, deps: Deps): Promise<{ id: string }> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'sign_in_required');
  const user = await deps.authenticate(token);
  if (!user) throw new HttpError(401, 'sign_in_required');
  return user;
}

function browserEndpoint(handler: (req: Request, deps: Deps) => Promise<Response>) {
  return async (req: Request, deps: Deps): Promise<Response> => {
    const cors = corsHeaders(req, deps.settings);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    try {
      const res = await handler(req, deps);
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status, cors);
      deps.log('unhandled_error', { message: (error as Error).message });
      return json({ error: 'internal_error' }, 500, cors);
    }
  };
}

// ---------------------------------------------------------------------------
// Provider sync (shared by status refresh, webhook, reconciliation)
// ---------------------------------------------------------------------------

/** Fetches authoritative state from Cashfree and applies it. Returns the DB result. */
export async function syncOrderFromProvider(orderId: string, actor: string, deps: Deps): Promise<any> {
  const cashfree = deps.cashfree;
  if (!cashfree) throw new HttpError(503, 'payments_not_configured');
  let order;
  try {
    order = await cashfree.getOrder(orderId);
  } catch (error) {
    if (error instanceof CashfreeApiError && error.status === 404) {
      // The order never reached Cashfree: an interrupted create.
      await deps.db.call('mark_create_failed', [orderId, 'order not found at provider']);
      return { matched: true, notFound: true };
    }
    throw error;
  }
  const payments = await cashfree.getPayments(orderId);
  return deps.db.call('apply_provider_state', [
    orderId, cashfree.environment, order.orderStatus, order.amountMinor, order.currency, JSON.stringify(payments), actor,
  ]);
}

// ---------------------------------------------------------------------------
// POST /hackathon-create-order  { registrationReference }
// ---------------------------------------------------------------------------

export const handleCreateOrder = browserEndpoint(async (req, deps) => {
  const user = await requireUser(req, deps);
  const body = await readJson(req);
  const reference = String(body.registrationReference ?? '');
  if (!/^TKH26-[0-9A-F]{10}$/.test(reference)) throw new HttpError(400, 'invalid_registration_reference');
  const { settings } = deps;
  if (!deps.cashfree) throw new HttpError(503, 'payments_not_configured');
  if (settings.environment === 'PRODUCTION' && !settings.productionEnabled) {
    throw new HttpError(503, 'production_payments_disabled');
  }

  for (let round = 0; round < 3; round += 1) {
    const begin = await deps.db.call('begin_attempt', [reference, user.id, settings.environment]);
    switch (begin.outcome) {
      case 'already_paid':
        return json({ status: 'already_paid', summary: begin.summary });
      case 'blocked':
        return json({ error: begin.reason, blockers: begin.blockers ?? undefined },
          begin.reason === 'not_found' ? 404 : 422);
      case 'in_progress':
        return json({ error: 'order_in_progress' }, 409);
      case 'reuse':
        return json({
          status: 'checkout', orderId: begin.orderId, paymentSessionId: begin.paymentSessionId,
          mode: begin.environment === 'PRODUCTION' ? 'production' : 'sandbox',
          amountMinor: begin.amountMinor, currency: begin.currency, reference: begin.reference,
        });
      case 'verify_first':
        await syncOrderFromProvider(begin.orderId, 'create-order', deps);
        continue;
      case 'new':
      case 'resume':
        return await createProviderOrder(begin, user.id, deps);
      default:
        throw new Error(`unexpected begin_attempt outcome ${begin.outcome}`);
    }
  }
  return json({ error: 'try_again' }, 409);
});

async function createProviderOrder(begin: any, userId: string, deps: Deps): Promise<Response> {
  const cashfree = deps.cashfree!;
  const attempt = begin.attempt;
  const orderId: string = attempt.order_id;
  const returnUrl = `${deps.settings.appUrl}/#hackathon-payment?order_id=${encodeURIComponent(orderId)}`;
  let order;
  try {
    order = await cashfree.createOrder({
      orderId,
      amountMinor: attempt.amount_minor,
      currency: 'INR',
      customerId: `u${userId.replace(/-/g, '')}`,
      customerName: begin.customer.name,
      customerEmail: begin.customer.email,
      customerPhone: begin.customer.phone,
      returnUrl,
      notifyUrl: deps.settings.notifyUrl,
      expiresAt: new Date(begin.expiresAt).toISOString(),
      note: `Teklozy Hackathon 2026 team registration ${begin.reference}`,
      tags: { registration_reference: begin.reference, event_id: deps.settings.eventId },
      idempotencyKey: attempt.idempotency_key,
    });
  } catch (error) {
    if (error instanceof CashfreeApiError && error.code === 'order_already_exists') {
      // A previous request already created it; adopt the existing order.
      order = await cashfree.getOrder(orderId);
    } else if (error instanceof CashfreeApiError && error.retryable) {
      // Outcome unknown: leave the attempt CREATING. The next request resumes it
      // with the same order id and idempotency key; reconciliation also checks it.
      deps.log('cashfree_create_retryable', { orderId, status: error.status, code: error.code });
      return json({ error: 'payment_provider_unavailable' }, 503);
    } else {
      const message = error instanceof CashfreeApiError ? `${error.status} ${error.code}: ${error.message}` : String(error);
      await deps.db.call('mark_create_failed', [orderId, message]);
      deps.log('cashfree_create_failed', { orderId, message });
      return json({ error: 'payment_order_failed' }, 502);
    }
  }
  if (order.orderId !== orderId) throw new Error('provider returned a different order id');
  const recorded = await deps.db.call('record_order_created', [
    orderId, order.cfOrderId, order.paymentSessionId, order.orderStatus, order.amountMinor, order.currency,
    order.expiresAt,
  ]);
  if (!recorded.ok) return json({ error: 'payment_needs_review' }, 409);
  if (order.orderStatus === 'PAID') {
    const synced = await syncOrderFromProvider(orderId, 'create-order', deps);
    return json({ status: 'already_paid', summary: synced.summary });
  }
  if (!order.paymentSessionId || order.orderStatus !== 'ACTIVE') {
    return json({ error: 'try_again' }, 409);
  }
  return json({
    status: 'checkout', orderId, paymentSessionId: order.paymentSessionId,
    mode: cashfree.environment === 'PRODUCTION' ? 'production' : 'sandbox',
    amountMinor: attempt.amount_minor, currency: attempt.currency, reference: begin.reference,
  });
}

// ---------------------------------------------------------------------------
// POST /hackathon-payment-status  { orderId?, refresh? }
// ---------------------------------------------------------------------------

export const handlePaymentStatus = browserEndpoint(async (req, deps) => {
  const user = await requireUser(req, deps);
  const body = await readJson(req);
  const orderId = body.orderId == null || body.orderId === '' ? null : String(body.orderId);
  if (orderId !== null && !/^[A-Za-z0-9_-]{3,45}$/.test(orderId)) throw new HttpError(400, 'invalid_order_id');

  const rows = orderId
    ? await deps.db.query(
      `select t.id, a.order_id, a.status, a.provider_checked_at
         from payments.order_attempts a join public.hackathon_teams t on t.id = a.registration_id
        where a.order_id = $1 and t.owner_user_id = $2`, [orderId, user.id])
    : await deps.db.query(
      `select t.id, a.order_id, a.status, a.provider_checked_at
         from public.hackathon_teams t
         left join lateral (select * from payments.order_attempts x where x.registration_id = t.id
                            order by x.attempt_no desc limit 1) a on true
        where t.owner_user_id = $1 and t.event_id = $2 and t.status <> 'Cancelled'`, [user.id, deps.settings.eventId]);
  if (rows.length === 0) throw new HttpError(404, 'not_found');
  const row = rows[0];

  const open = row.order_id && ['CREATING', 'ACTIVE', 'SUPERSEDED'].includes(row.status);
  const stale = !row.provider_checked_at || Date.now() - new Date(row.provider_checked_at).getTime() > 10_000;
  let refreshed = false;
  if (body.refresh === true && open && stale && deps.cashfree) {
    try {
      await syncOrderFromProvider(row.order_id, `user:${user.id}`, deps);
      refreshed = true;
    } catch (error) {
      deps.log('status_refresh_failed', { orderId: row.order_id, message: (error as Error).message });
    }
  }
  const summary = await deps.db.call('registration_summary', [row.id, row.order_id ?? null]);
  return json({ summary, refreshed });
});

// ---------------------------------------------------------------------------
// POST /cashfree-webhook  (Cashfree → us; no user JWT)
// ---------------------------------------------------------------------------

export async function handleWebhook(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const raw = await req.text(); // exact raw body: never re-serialise before verifying
  if (raw.length > 64 * 1024) return json({ error: 'payload_too_large' }, 413);
  const timestamp = req.headers.get('x-webhook-timestamp');
  const signature = req.headers.get('x-webhook-signature');
  const valid = await verifyWebhookSignature(raw, timestamp, signature, deps.settings.secretKey);
  if (!valid) {
    deps.log('webhook_invalid_signature', { hasSignature: Boolean(signature), hasTimestamp: Boolean(timestamp) });
    return json({ error: 'invalid_signature' }, 401);
  }
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return json({ error: 'invalid_json' }, 400); }

  const type = String(payload?.type ?? '');
  const orderId = payload?.data?.order?.order_id != null ? String(payload.data.order.order_id) : null;
  const cfPaymentId = payload?.data?.payment?.cf_payment_id != null ? String(payload.data.payment.cf_payment_id) : null;
  const paymentStatus = payload?.data?.payment?.payment_status ?? null;
  const key = req.headers.get('x-idempotency-key') ?? req.headers.get('x-idempotency-header') ?? `sha256:${await sha256Hex(raw)}`;

  const fresh = await deps.db.call('record_webhook', [
    key.slice(0, 200), type.slice(0, 80), orderId, cfPaymentId, paymentStatus, timestamp, deps.settings.environment,
  ]);
  if (!fresh) return json({ ok: true, duplicate: true });

  if (!type.startsWith('PAYMENT_') || !orderId || type === 'PAYMENT_CHARGES_WEBHOOK') {
    await deps.db.call('finish_webhook', [key.slice(0, 200), 'ignored', null]);
    return json({ ok: true, ignored: true });
  }
  const known = await deps.db.query('select 1 from payments.order_attempts where order_id = $1', [orderId]);
  if (known.length === 0) {
    // Not ours (another integration on the same account, or a deleted test order).
    await deps.db.call('finish_webhook', [key.slice(0, 200), 'unmatched', null]);
    return json({ ok: true, unmatched: true });
  }
  try {
    const result = await syncOrderFromProvider(orderId, 'webhook', deps);
    const status = !result.matched ? 'unmatched' : result.error ? 'error' : 'processed';
    await deps.db.call('finish_webhook', [key.slice(0, 200), status === 'error' ? 'processed' : status, result.error ?? null]);
    if (result.error) deps.log('webhook_flagged', { orderId, error: result.error });
    return json({ ok: true });
  } catch (error) {
    await deps.db.call('finish_webhook', [key.slice(0, 200), 'error', (error as Error).message]);
    deps.log('webhook_processing_failed', { orderId, message: (error as Error).message });
    // Non-2xx makes Cashfree retry; reconciliation is the backstop.
    return json({ error: 'processing_failed' }, 500);
  }
}

// ---------------------------------------------------------------------------
// POST /cashfree-reconcile  (scheduler; header x-cron-secret)
// ---------------------------------------------------------------------------

function secretMatches(given: string, expected: string): boolean {
  if (!expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export async function handleReconcile(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!secretMatches(req.headers.get('x-cron-secret') ?? '', deps.settings.cronSecret)) {
    return json({ error: 'forbidden' }, 403);
  }
  if (!deps.cashfree) return json({ error: 'payments_not_configured' }, 503);
  const due = await deps.db.query('select * from payments.attempts_to_reconcile($1, $2)', [deps.settings.environment, 50]);
  const outcome = { checked: 0, changed: 0, failed: 0, refundsChecked: 0, webhooksPurged: 0 };
  for (const row of due) {
    try {
      const result = await syncOrderFromProvider(row.order_id, 'reconcile', deps);
      outcome.checked += 1;
      if (result?.summary?.attempt?.status && result.summary.attempt.status !== row.status) outcome.changed += 1;
    } catch (error) {
      outcome.failed += 1;
      deps.log('reconcile_order_failed', { orderId: row.order_id, message: (error as Error).message });
    }
  }
  const refunds = await deps.db.query(
    `select r.refund_id, r.order_id from payments.refunds r join payments.order_attempts a on a.order_id = r.order_id
      where a.environment = $1 and r.status in ('PENDING', 'PENDING_APPROVAL', 'ONHOLD')
        and r.updated_at < now() - interval '2 minutes' limit 50`, [deps.settings.environment]);
  for (const r of refunds) {
    try {
      const state = await deps.cashfree.getRefund(r.order_id, r.refund_id);
      await deps.db.call('record_refund_result', [r.refund_id, state.status, state.cfRefundId, null, 'reconcile']);
      outcome.refundsChecked += 1;
    } catch (error) {
      deps.log('reconcile_refund_failed', { refundId: r.refund_id, message: (error as Error).message });
    }
  }
  outcome.webhooksPurged = await deps.db.call('purge_webhook_events', [180]);
  deps.log('reconcile_done', outcome);
  return json(outcome, outcome.failed > 0 ? 207 : 200);
}

// ---------------------------------------------------------------------------
// POST /hackathon-refund  { registrationId, amountMinor, reason }  (staff)
// ---------------------------------------------------------------------------

const REFUND_STATUSES = new Set(['SUCCESS', 'PENDING', 'PENDING_APPROVAL', 'CANCELLED', 'ONHOLD', 'REJECTED']);

export const handleRefund = browserEndpoint(async (req, deps) => {
  const user = await requireUser(req, deps);
  const body = await readJson(req);
  const registrationId = String(body.registrationId ?? '');
  const amountMinor = Number(body.amountMinor);
  const reason = String(body.reason ?? '').trim();
  const orderId = body.orderId == null || body.orderId === '' ? null : String(body.orderId);
  if (orderId !== null && !/^[A-Za-z0-9_-]{3,45}$/.test(orderId)) throw new HttpError(400, 'invalid_order_id');
  if (!/^[0-9a-f-]{36}$/.test(registrationId) || !Number.isSafeInteger(amountMinor) || amountMinor <= 0
      || reason.length < 3 || reason.length > 100) {
    throw new HttpError(400, 'invalid_request');
  }
  if (!deps.cashfree) throw new HttpError(503, 'payments_not_configured');
  if (deps.settings.environment === 'PRODUCTION' && !deps.settings.productionEnabled) {
    throw new HttpError(503, 'production_payments_disabled');
  }
  // Fees are non-refundable; the database only allows duplicate or wrong-amount
  // payments to be refunded unless refunds_enabled is switched on.
  const begin = await deps.db.call('begin_refund', [registrationId, user.id, amountMinor, reason, deps.settings.environment, orderId]);
  if (!begin.ok) return json({ error: begin.reason }, begin.reason === 'forbidden' ? 403 : 422);
  const refund = begin.refund;
  try {
    const result = await deps.cashfree.createRefund(begin.orderId, refund.refund_id, refund.amount_minor, refund.reason,
      refund.idempotency_key);
    const status = REFUND_STATUSES.has(result.status) ? result.status : 'PENDING';
    const recorded = await deps.db.call('record_refund_result', [refund.refund_id, status, result.cfRefundId, null, `staff:${user.id}`]);
    return json({ refund: recorded.refund });
  } catch (error) {
    if (error instanceof CashfreeApiError && error.retryable) {
      return json({ error: 'payment_provider_unavailable', refundId: refund.refund_id }, 503);
    }
    const message = error instanceof CashfreeApiError ? `${error.status} ${error.code}: ${error.message}` : String(error);
    await deps.db.call('record_refund_result', [refund.refund_id, 'CREATE_FAILED', null, message, `staff:${user.id}`]);
    return json({ error: 'refund_failed' }, 502);
  }
});
