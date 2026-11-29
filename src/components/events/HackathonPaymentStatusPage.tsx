import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, RefreshCw, ShieldCheck, XCircle, AlertTriangle } from 'lucide-react';
import {
  type CheckoutConfig,
  type RegistrationSummary,
  createPaymentOrder,
  formatInr,
  friendlyPaymentError,
  getCheckoutConfig,
  getPaymentStatus,
  isSignedIn,
  openHostedCheckout,
  rememberReturnAfterLogin,
} from '../../lib/hackathonPayments';
import '../../styles/hackathon-payments.css';

/**
 * Return page for Cashfree hosted checkout: #hackathon-payment?order_id=...
 * Arriving here proves nothing. The page asks the server, which asks Cashfree,
 * and shows only what the server has verified.
 */
function orderIdFromHash(): string | null {
  const hash = window.location.hash;
  const q = hash.indexOf('?');
  if (q === -1) return null;
  const id = new URLSearchParams(hash.slice(q + 1)).get('order_id');
  return id && /^[A-Za-z0-9_-]{3,45}$/.test(id) ? id : null;
}

const POLL_DELAYS_MS = [0, 3000, 5000, 8000, 12000, 20000];

export const HackathonPaymentStatusPage: React.FC<{ onBackToHackathon: () => void; onOpenLogin: () => void }> = ({
  onBackToHackathon,
  onOpenLogin,
}) => {
  const [orderId] = useState<string | null>(() => orderIdFromHash());
  const [summary, setSummary] = useState<RegistrationSummary | null>(null);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const pollIndex = useRef(0);
  const timer = useRef<number | null>(null);
  const retryLock = useRef(false);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    setError('');
    try {
      const result = await getPaymentStatus(orderId, refresh);
      setSummary(result.summary);
      return result.summary;
    } catch (err) {
      setError(friendlyPaymentError(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    let cancelled = false;
    getCheckoutConfig().then((c) => !cancelled && setConfig(c)).catch(() => {});
    isSignedIn().then((ok) => {
      if (cancelled) return;
      setSignedIn(ok);
      if (!ok) {
        setLoading(false);
        return;
      }
      // Poll while the payment is still pending (webhook may arrive a few seconds after the redirect).
      const tick = async () => {
        const s = await load(true);
        if (cancelled) return;
        pollIndex.current += 1;
        if (s && s.view === 'pending' && pollIndex.current < POLL_DELAYS_MS.length) {
          timer.current = window.setTimeout(tick, POLL_DELAYS_MS[pollIndex.current]);
        }
      };
      tick();
    });
    return () => {
      cancelled = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [load]);

  const retry = async () => {
    if (!summary || retryLock.current) return;
    retryLock.current = true;
    setRetrying(true);
    setError('');
    let redirecting = false;
    try {
      const order = await createPaymentOrder(summary.reference);
      if (order.status === 'already_paid') {
        setSummary(order.summary);
        return;
      }
      redirecting = true;
      await openHostedCheckout(order.paymentSessionId, order.mode);
    } catch (err) {
      redirecting = false;
      setError(friendlyPaymentError(err));
    } finally {
      if (!redirecting) {
        retryLock.current = false;
        setRetrying(false);
      }
    }
  };

  const supportEmail = config?.supportEmail || null;
  const view = summary?.view;

  const content = (() => {
    if (signedIn === false) {
      return {
        icon: <ShieldCheck />, tone: 'info', title: 'Sign in to see your payment',
        body: 'For your privacy, payment status is shown only to the team leader’s account. Sign in with the same account you registered with.',
      };
    }
    if (!summary) {
      return loading
        ? { icon: <Clock />, tone: 'info', title: 'Checking your payment…', body: 'Confirming the status directly with Cashfree. This usually takes a few seconds.' }
        : { icon: <AlertTriangle />, tone: 'warn', title: 'We could not load this payment', body: error || 'Please refresh, or contact support with your order reference.' };
    }
    switch (view) {
      case 'paid_confirmed':
        return { icon: <CheckCircle2 />, tone: 'ok', title: 'Payment verified — registration confirmed', body: `Your team “${summary.teamName}” is confirmed for Teklozy Hackathon 2026. Keep your reference for check-in at Chalapathi Institute, Guntur on 19 December 2026, 9:00 AM IST.` };
      case 'paid_waitlisted':
        return { icon: <Clock />, tone: 'warn', title: 'Payment received — on the waitlist', body: 'Your payment is verified, but all places were filled at the moment it completed. You are NOT confirmed yet. Our team will contact the team leader about a place or a refund.' };
      case 'paid_review':
        return { icon: <Clock />, tone: 'warn', title: 'Payment received — under review', body: 'Your payment is verified and our team is reviewing the registration. You are not confirmed yet; we will email the team leader.' };
      case 'refunded':
        return { icon: <XCircle />, tone: 'info', title: 'Payment refunded', body: 'This registration was cancelled and the payment refunded.' };
      case 'needs_review':
        return { icon: <AlertTriangle />, tone: 'warn', title: 'Payment needs a manual check', body: 'Something about this payment did not match our records, so it has not been applied. Please do not pay again; contact support with your reference.' };
      case 'failed':
        return { icon: <XCircle />, tone: 'bad', title: 'Payment failed', body: 'No money was confirmed for this attempt. You can try again; if money left your account, it will be refunded by your bank or confirmed here shortly.' };
      case 'cancelled':
        return { icon: <XCircle />, tone: 'bad', title: 'Payment cancelled', body: 'The payment was not completed. Your registration is saved but NOT confirmed. You can try again.' };
      case 'expired':
        return { icon: <Clock />, tone: 'bad', title: 'Payment session expired', body: 'The payment window closed before payment completed. Your registration is saved but NOT confirmed. Start a new payment below.' };
      case 'not_started':
        return config && !config.checkoutAvailable
          ? { icon: <Clock />, tone: 'info', title: 'Payment is not available yet', body: 'Your details are saved. Payment is not available yet. Your place is not confirmed.' }
          : { icon: <Clock />, tone: 'info', title: 'Awaiting payment', body: 'Your details are saved, but your place is NOT confirmed until payment is completed and verified.' };
      default:
        return { icon: <Clock />, tone: 'info', title: 'Payment pending', body: 'We have not received confirmation from Cashfree yet. Your registration is NOT confirmed until it does. If you completed payment, this can take a minute — use “Refresh status”. Please do not pay twice.' };
    }
  })();

  const canRetry = summary && ['failed', 'cancelled', 'expired', 'not_started', 'pending'].includes(view ?? '')
    && summary.paymentStatus !== 'Paid' && config?.checkoutAvailable;

  return (
    <div className="tk-paystatus">
      <div className="tk-paystatus-card" aria-live="polite">
        <button type="button" className="tk-paystatus-back" onClick={onBackToHackathon}>
          <ArrowLeft size={16} /> Back to Teklozy Hackathon 2026
        </button>
        <div className={`tk-paystatus-icon tone-${content.tone}`}>{content.icon}</div>
        <h1>{content.title}</h1>
        <p>{content.body}</p>

        {summary && (
          <dl className="tk-paystatus-facts">
            <div><dt>Registration reference</dt><dd>{summary.reference}</dd></div>
            <div><dt>Team</dt><dd>{summary.teamName} · {summary.teamSize} participants</dd></div>
            <div><dt>Amount</dt><dd>{formatInr(summary.attempt?.amountMinor ?? summary.amountMinor)} (one payment for the team)</dd></div>
            <div><dt>Payment</dt><dd>{summary.paymentStatus === 'Paid' ? 'Verified by Cashfree' : 'Not verified yet'}</dd></div>
            <div><dt>Registration</dt><dd>{summary.registrationStatus === 'Confirmed' ? 'Confirmed' : summary.registrationStatus === 'Waitlisted' ? 'Waitlisted' : 'Not confirmed'}</dd></div>
            {summary.attempt && <div><dt>Order reference</dt><dd className="mono">{summary.attempt.orderId}</dd></div>}
            {summary.attempt?.environment === 'SANDBOX' && <div><dt>Mode</dt><dd>TEST (sandbox) — no real money</dd></div>}
          </dl>
        )}

        {error && summary && <div className="tk-paystatus-error" role="alert">{error}</div>}

        <div className="tk-paystatus-actions">
          {signedIn === false ? (
            <button
              type="button"
              className="tk-paystatus-btn primary"
              onClick={() => { rememberReturnAfterLogin(window.location.hash); onOpenLogin(); }}
            >
              Sign in
            </button>
          ) : (
            <>
              {summary && summary.paymentStatus !== 'Paid' && (
                <button type="button" className="tk-paystatus-btn" onClick={() => load(true)} disabled={loading}>
                  <RefreshCw size={15} className={loading ? 'spin' : ''} /> {loading ? 'Checking…' : 'Refresh status'}
                </button>
              )}
              {canRetry && (
                <button type="button" className="tk-paystatus-btn primary" onClick={retry} disabled={retrying || loading}>
                  {retrying ? 'Opening payment…' : view === 'pending' ? 'Continue payment' : 'Try payment again'}
                </button>
              )}
            </>
          )}
        </div>

        <p className="tk-paystatus-support">
          Need help?{' '}
          {supportEmail ? <>Email <a href={`mailto:${supportEmail}`}>{supportEmail}</a></> : 'Use the Contact us form on the Teklozy site'}
          {summary ? <> with reference <b>{summary.reference}</b></> : null}. Never share card details, OTPs or UPI PINs with anyone.
        </p>
      </div>
    </div>
  );
};
