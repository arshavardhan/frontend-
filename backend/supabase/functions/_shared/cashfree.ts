// deno-lint-ignore-file no-explicit-any -- provider and DB responses are untyped JSON, validated field by field below.
// Minimal Cashfree Payment Gateway client (server-side only).
// Docs: https://www.cashfree.com/docs/api-reference/payments/latest/orders/create
//       https://www.cashfree.com/docs/api-reference/payments/latest/webhooks/signature-verification
// Uses only fetch and WebCrypto, so it runs on Supabase Edge (Deno) and Node 22.

import { toCashfreeAmount, toMinorUnits } from './money.ts';

export type CashfreeEnvironment = 'SANDBOX' | 'PRODUCTION';

export interface CashfreeConfig {
  environment: CashfreeEnvironment;
  appId: string;
  secretKey: string;
  apiVersion: string;
}

export const CASHFREE_BASE_URL: Record<CashfreeEnvironment, string> = {
  SANDBOX: 'https://sandbox.cashfree.com/pg',
  PRODUCTION: 'https://api.cashfree.com/pg',
};

// 2025-01-01 is the first version whose webhooks carry an idempotency header;
// 2026-01-01 (latest at time of writing) has no breaking changes for the
// endpoints used here, so either works. Set CASHFREE_API_VERSION to change.
export const DEFAULT_API_VERSION = '2025-01-01';

export class CashfreeApiError extends Error {
  status: number;
  code: string;
  type: string;
  constructor(status: number, code: string, type: string, message: string) {
    super(message);
    this.name = 'CashfreeApiError';
    this.status = status;
    this.code = code;
    this.type = type;
  }
  /** Worth retrying later with the same idempotency key. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface CreateOrderInput {
  orderId: string;
  amountMinor: number;
  currency: 'INR';
  customerId: string;
  customerName?: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string;
  notifyUrl: string;
  expiresAt: string;
  note: string;
  tags: Record<string, string>;
  idempotencyKey: string;
}

export interface ProviderPayment {
  cf_payment_id: string;
  payment_status: string;
  amount_minor: number;
  currency: string;
  payment_group: string | null;
  payment_time: string | null;
  bank_reference: string | null;
}

export interface ProviderOrder {
  cfOrderId: string | null;
  orderId: string;
  orderStatus: string;
  amountMinor: number;
  currency: string;
  paymentSessionId: string | null;
  expiresAt: string | null;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function createCashfreeClient(config: CashfreeConfig, fetchImpl: FetchLike = fetch) {
  if (!config.appId || !config.secretKey) throw new Error('Cashfree credentials are not configured');
  const base = CASHFREE_BASE_URL[config.environment];
  if (!base) throw new Error(`Unknown Cashfree environment ${config.environment}`);

  async function call(method: string, path: string, body?: unknown, idempotencyKey?: string) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-api-version': config.apiVersion,
      'x-client-id': config.appId,
      'x-client-secret': config.secretKey,
      'x-request-id': crypto.randomUUID(),
    };
    if (idempotencyKey) headers['x-idempotency-key'] = idempotencyKey;
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      throw new CashfreeApiError(0, 'network_error', 'network_error', (error as Error).message);
    }
    const text = await response.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) {
      throw new CashfreeApiError(response.status, data?.code ?? 'unknown', data?.type ?? 'unknown',
        String(data?.message ?? `Cashfree HTTP ${response.status}`).slice(0, 300));
    }
    return data;
  }

  function mapOrder(data: any): ProviderOrder {
    return {
      cfOrderId: data?.cf_order_id != null ? String(data.cf_order_id) : null,
      orderId: String(data?.order_id),
      orderStatus: String(data?.order_status),
      amountMinor: toMinorUnits(data?.order_amount),
      currency: String(data?.order_currency),
      paymentSessionId: data?.payment_session_id ?? null,
      expiresAt: data?.order_expiry_time ?? null,
    };
  }

  return {
    environment: config.environment,

    async createOrder(input: CreateOrderInput): Promise<ProviderOrder> {
      const customer: Record<string, string> = {
        customer_id: input.customerId,
        customer_email: input.customerEmail,
        customer_phone: input.customerPhone,
      };
      if (input.customerName && input.customerName.length >= 3) customer.customer_name = input.customerName.slice(0, 100);
      const data = await call('POST', '/orders', {
        order_id: input.orderId,
        order_amount: toCashfreeAmount(input.amountMinor),
        order_currency: input.currency,
        customer_details: customer,
        order_meta: { return_url: input.returnUrl, notify_url: input.notifyUrl },
        order_expiry_time: input.expiresAt,
        order_note: input.note.slice(0, 200),
        order_tags: input.tags,
      }, input.idempotencyKey);
      return mapOrder(data);
    },

    async getOrder(orderId: string): Promise<ProviderOrder> {
      return mapOrder(await call('GET', `/orders/${encodeURIComponent(orderId)}`));
    },

    async getPayments(orderId: string): Promise<ProviderPayment[]> {
      const data = await call('GET', `/orders/${encodeURIComponent(orderId)}/payments`);
      if (!Array.isArray(data)) return [];
      return data.map((p: any) => ({
        cf_payment_id: String(p.cf_payment_id),
        payment_status: String(p.payment_status),
        amount_minor: toMinorUnits(p.payment_amount),
        currency: String(p.payment_currency ?? p.order_currency ?? ''),
        payment_group: p.payment_group ?? null,
        payment_time: p.payment_completion_time ?? p.payment_time ?? null,
        bank_reference: p.bank_reference ?? null,
      }));
    },

    async createRefund(orderId: string, refundId: string, amountMinor: number, note: string, idempotencyKey: string) {
      const data = await call('POST', `/orders/${encodeURIComponent(orderId)}/refunds`, {
        refund_amount: toCashfreeAmount(amountMinor),
        refund_id: refundId,
        refund_note: note.slice(0, 100),
        refund_speed: 'STANDARD',
      }, idempotencyKey);
      return { cfRefundId: data?.cf_refund_id != null ? String(data.cf_refund_id) : null, status: String(data?.refund_status) };
    },

    async getRefund(orderId: string, refundId: string) {
      const data = await call('GET', `/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`);
      return { cfRefundId: data?.cf_refund_id != null ? String(data.cf_refund_id) : null, status: String(data?.refund_status) };
    },
  };
}

export type CashfreeClient = ReturnType<typeof createCashfreeClient>;

function base64(bytes: ArrayBuffer): string {
  let binary = '';
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]);
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i += 1) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** HMAC-SHA256(secret, timestamp + rawBody), base64 — Cashfree's documented webhook signature. */
export async function computeWebhookSignature(rawBody: string, timestamp: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']);
  return base64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + rawBody)));
}

export async function verifyWebhookSignature(rawBody: string, timestamp: string | null, signature: string | null,
  secret: string): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  return constantTimeEqual(await computeWebhookSignature(rawBody, timestamp, secret), signature);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
