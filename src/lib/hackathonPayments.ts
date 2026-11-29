// Browser client for hackathon registration and Cashfree payments.
//
// The browser only ever sends: the user's Supabase access token, registration
// details, and a registration reference / order id. Amounts, payment state and
// Cashfree credentials live exclusively on the server (Postgres + Edge
// Functions). Nothing here is trusted for confirming a payment.

import { getValidSession, isSupabaseConfigured } from './supabase';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const HACKATHON_EVENT_ID = 'teklozy-hackathon-2026';
/** Shown only if staff have not configured a support email; taken from the site's existing contact address. */
export const FALLBACK_SUPPORT_EMAIL = 'contact@teklozy.com';

export interface CheckoutConfig {
  eventId: string;
  feePerParticipantMinor: number | null;
  currency: 'INR';
  minTeamSize: number;
  maxTeamSize: number;
  paymentBasis: 'team';
  registrationDeadline: string | null;
  termsVersion: string | null;
  refundPolicyUrl: string | null;
  taxNote: string | null;
  supportEmail: string | null;
  environment: 'SANDBOX' | 'PRODUCTION';
  checkoutAvailable: boolean;
  blockers: string[];
}

export type PaymentView =
  | 'not_started' | 'pending' | 'failed' | 'cancelled' | 'expired' | 'needs_review'
  | 'paid_confirmed' | 'paid_waitlisted' | 'paid_review' | 'refunded';

export interface RegistrationSummary {
  registrationId: string;
  reference: string;
  eventId: string;
  teamName: string;
  teamSize: number;
  challengeDomain: string;
  challengeName: string;
  leaderName: string;
  leaderEmail: string;
  members: Array<{ fullName: string; email: string }>;
  registrationStatus: 'Submitted' | 'Confirmed' | 'Waitlisted' | 'Cancelled';
  paymentStatus: 'Pending' | 'Paid' | 'Failed' | 'Refunded';
  amountMinor: number;
  currency: 'INR';
  termsAccepted: boolean;
  paidAt: string | null;
  confirmedAt: string | null;
  needsReview: boolean;
  view: PaymentView;
  attempt: null | {
    orderId: string;
    status: string;
    amountMinor: number;
    currency: string;
    environment: 'SANDBOX' | 'PRODUCTION';
    lastPaymentStatus: string | null;
    expiresAt: string | null;
    createdAt: string;
  };
}

export interface RegistrationInput {
  teamName: string;
  challengeDomain: 'Agriculture' | 'Medical' | 'Finance';
  challengeName: string;
  leaderName: string;
  leaderEmail: string;
  leaderPhone: string;
  leaderCollege: string;
  leaderDepartment?: string;
  leaderYear?: string;
  leaderGithub?: string;
  leaderLinkedin?: string;
  members: Array<{
    fullName: string; email: string; phone: string; college: string;
    department?: string; year?: string; github?: string; linkedin?: string;
  }>;
}

export class PaymentError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const FRIENDLY: Record<string, string> = {
  sign_in_required: 'Please sign in to continue.',
  checkout_unavailable: 'Online payment is not open yet. Your registration details are saved.',
  terms_not_accepted: 'Please accept the payment and refund terms to continue.',
  deadline_passed: 'Registration has closed.',
  capacity_full: 'All places have been filled. Please contact us to join the waitlist.',
  order_in_progress: 'Your payment is being prepared. Please wait a moment and try again.',
  payment_provider_unavailable: 'The payment provider is not responding. Please try again in a minute.',
  payment_order_failed: 'We could not start the payment. Please try again.',
  payment_needs_review: 'Your payment needs a manual check. Our team will contact you.',
  production_payments_disabled: 'Online payment is not open yet.',
  payments_not_configured: 'Online payment is not open yet.',
  environment_mismatch: 'Online payment is not open yet.',
  too_many_attempts: 'Too many payment attempts. Please contact support.',
  not_found: 'We could not find that registration for your account.',
  refunded: 'This registration has been refunded.',
  try_again: 'Please try again.',
  network: 'Network error. Check your connection and try again.',
  not_configured: 'Registration is temporarily unavailable.',
};

export function friendlyPaymentError(error: unknown): string {
  if (error instanceof PaymentError) return FRIENDLY[error.code] ?? error.message;
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function formatInr(minor: number | null | undefined): string {
  if (minor == null) return '—';
  const rupees = Math.floor(minor / 100);
  const paise = minor % 100;
  return `₹${rupees.toLocaleString('en-IN')}${paise ? `.${String(paise).padStart(2, '0')}` : ''}`;
}

async function accessToken(): Promise<string> {
  const session = await getValidSession();
  if (!session?.access_token) throw new PaymentError('sign_in_required', FRIENDLY.sign_in_required, 401);
  return session.access_token;
}

export async function isSignedIn(): Promise<boolean> {
  return Boolean((await getValidSession())?.access_token);
}

async function rpc<T>(fn: string, args: Record<string, unknown>, auth: boolean): Promise<T> {
  if (!isSupabaseConfigured) throw new PaymentError('not_configured', FRIENDLY.not_configured);
  const token = auth ? await accessToken() : SUPABASE_ANON_KEY;
  let response: Response;
  try {
    response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch {
    throw new PaymentError('network', FRIENDLY.network);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (data && (data.message as string)) || 'Request failed.';
    throw new PaymentError(response.status === 401 ? 'sign_in_required' : 'rpc_error', message, response.status);
  }
  return data as T;
}

async function fn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  if (!isSupabaseConfigured) throw new PaymentError('not_configured', FRIENDLY.not_configured);
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new PaymentError('network', FRIENDLY.network);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = String(data?.error ?? 'try_again');
    throw new PaymentError(code, FRIENDLY[code] ?? 'Please try again.', response.status);
  }
  return data as T;
}

export function getCheckoutConfig(eventId = HACKATHON_EVENT_ID): Promise<CheckoutConfig | null> {
  return rpc<CheckoutConfig | null>('get_hackathon_checkout_config', { p_event_id: eventId }, false);
}

export function saveMyRegistration(input: RegistrationInput): Promise<RegistrationSummary> {
  return rpc<RegistrationSummary>('upsert_my_hackathon_registration', { p: { eventId: HACKATHON_EVENT_ID, ...input } }, true);
}

export function acceptPaymentTerms(reference: string, termsVersion: string): Promise<RegistrationSummary> {
  return rpc<RegistrationSummary>('accept_hackathon_payment_terms',
    { p_registration_reference: reference, p_terms_version: termsVersion }, true);
}

export function getMyRegistration(eventId = HACKATHON_EVENT_ID): Promise<RegistrationSummary | null> {
  return rpc<RegistrationSummary | null>('get_my_hackathon_registration', { p_event_id: eventId }, true);
}

export type CreateOrderResult =
  | { status: 'checkout'; orderId: string; paymentSessionId: string; mode: 'sandbox' | 'production'; amountMinor: number; currency: string; reference: string }
  | { status: 'already_paid'; summary: RegistrationSummary };

export function createPaymentOrder(registrationReference: string): Promise<CreateOrderResult> {
  return fn<CreateOrderResult>('hackathon-create-order', { registrationReference });
}

export function getPaymentStatus(orderId: string | null, refresh: boolean): Promise<{ summary: RegistrationSummary; refreshed: boolean }> {
  return fn('hackathon-payment-status', { orderId, refresh });
}

export function requestRefund(registrationId: string, amountMinor: number, reason: string) {
  return fn<{ refund: { refund_id: string; status: string } }>('hackathon-refund', { registrationId, amountMinor, reason });
}

export interface AdminPaymentRow {
  registrationId: string;
  reference: string;
  teamName: string;
  teamSize: number;
  leaderName: string;
  leaderEmail: string;
  status: string;
  paymentStatus: string;
  amountMinor: number | null;
  currency: string;
  paidOrderId: string | null;
  paidAt: string | null;
  confirmedAt: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  createdAt: string;
  attempts: Array<{
    orderId: string; cfOrderId: string | null; status: string; environment: string; amountMinor: number;
    lastPaymentStatus: string | null; createdAt: string; providerCheckedAt: string | null;
    payments: Array<{ cfPaymentId: string; status: string; amountMinor: number; group: string | null; time: string | null; duplicate: boolean }>;
    refunds: Array<{ refundId: string; status: string; amountMinor: number; createdAt: string }>;
  }>;
}

export function adminListPayments(eventId = HACKATHON_EVENT_ID): Promise<AdminPaymentRow[]> {
  return rpc<AdminPaymentRow[]>('admin_list_hackathon_payments', { p_event_id: eventId }, true);
}

export function adminPaymentAudit(registrationId: string) {
  return rpc<Array<{ at: string; actor: string; action: string; orderId: string | null; detail: Record<string, unknown> }>>(
    'admin_hackathon_payment_audit', { p_registration_id: registrationId }, true);
}

// ---------------------------------------------------------------------------
// Cashfree hosted checkout (JS SDK v3). Card/UPI details are entered on
// Cashfree's page, never in Teklozy's application.
// ---------------------------------------------------------------------------

const CASHFREE_SDK_URL = 'https://sdk.cashfree.com/js/v3/cashfree.js';
type CashfreeFactory = (opts: { mode: 'sandbox' | 'production' }) => {
  checkout: (opts: { paymentSessionId: string; redirectTarget?: '_self' | '_blank' | '_top' | '_modal' }) => Promise<unknown>;
};
let sdkPromise: Promise<CashfreeFactory> | null = null;

function loadCashfreeSdk(): Promise<CashfreeFactory> {
  const existing = (window as unknown as { Cashfree?: CashfreeFactory }).Cashfree;
  if (existing) return Promise.resolve(existing);
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = CASHFREE_SDK_URL;
      script.async = true;
      script.onload = () => {
        const factory = (window as unknown as { Cashfree?: CashfreeFactory }).Cashfree;
        if (factory) resolve(factory);
        else reject(new PaymentError('sdk', 'Payment page failed to load.'));
      };
      script.onerror = () => {
        sdkPromise = null;
        reject(new PaymentError('sdk', 'Payment page failed to load. Check your connection and try again.'));
      };
      document.head.appendChild(script);
    });
  }
  return sdkPromise;
}

/** Redirects the browser to Cashfree's hosted checkout. Returns to #hackathon-payment?order_id=… afterwards. */
export async function openHostedCheckout(paymentSessionId: string, mode: 'sandbox' | 'production'): Promise<void> {
  const Cashfree = await loadCashfreeSdk();
  await Cashfree({ mode }).checkout({ paymentSessionId, redirectTarget: '_self' });
}

// ---------------------------------------------------------------------------
// Return-after-sign-in helper (stores only an allow-listed in-app route).
// ---------------------------------------------------------------------------

const RETURN_KEY = 'teklozy_return_after_login';
const ALLOWED_RETURNS = ['#events/teklozy-hackathon-2026', '#hackathon-payment'];

export function rememberReturnAfterLogin(hash: string) {
  try {
    if (ALLOWED_RETURNS.some((h) => hash.startsWith(h))) window.sessionStorage.setItem(RETURN_KEY, hash);
  } catch { /* storage unavailable: user simply lands on the home page */ }
}

export function takeReturnAfterLogin(): string | null {
  try {
    const value = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    return value && ALLOWED_RETURNS.some((h) => value.startsWith(h)) ? value : null;
  } catch {
    return null;
  }
}
