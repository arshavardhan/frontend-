export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutParams {
  /** Team size (2–4). The server works out the fee from it. */
  teamSize: number;
  /** Supabase access token of the signed-in team leader. */
  accessToken: string;
  name?: string;
  description?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (response: { error?: { description?: string; reason?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

async function ensureRazorpayScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Razorpay Checkout is only available in the browser.');
  }
  if (window.Razorpay) {
    return;
  }

  const existing = document.querySelector<HTMLScriptElement>('script[src*="checkout.razorpay.com/v1/checkout.js"]');
  if (existing) {
    await new Promise<void>((resolve, reject) => {
      if (window.Razorpay) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout SDK.')), { once: true });
    });
    if (window.Razorpay) return;
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Unable to load Razorpay Checkout. Please check your internet connection.'));
    document.head.appendChild(script);
  });
}

export async function openRazorpayCheckout(params: RazorpayCheckoutParams): Promise<RazorpaySuccessResponse> {
  if (!params.accessToken) {
    throw new Error('Please log in before paying.');
  }

  // The server checks the login, that this account has not registered yet and
  // that registration is open, and decides the amount from the team size.
  const createRes = await fetch('/api/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${params.accessToken}` },
    body: JSON.stringify({ teamSize: params.teamSize }),
  });

  const orderData = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !orderData.order_id) {
    throw new Error(orderData.error || 'Could not start the payment. Please try again.');
  }

  const keyId = String(orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID || '').trim();
  if (!keyId) {
    throw new Error('Online payment is not available right now. Please try again later.');
  }

  await ensureRazorpayScriptLoaded();
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout could not be loaded. Please check your connection and try again.');
  }

  return new Promise<RazorpaySuccessResponse>((resolve, reject) => {
    let settled = false;
    let lastFailure = '';
    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    };

    const rzp = new window.Razorpay!({
      key: keyId,
      amount: orderData.amount,
      currency: orderData.currency || 'INR',
      order_id: orderData.order_id,
      name: params.name || 'Teklozy Hackathon 2026',
      description: params.description || 'Squad Registration Fee',
      prefill: params.prefill,
      notes: params.notes,
      theme: { color: '#071A30' },
      modal: {
        ondismiss: () => {
          finishError(lastFailure
            ? `${lastFailure} Your place is not confirmed.`
            : 'Payment cancelled. Your place is not confirmed.');
        },
      },
      // Razorpay's success callback. The payment is confirmed on the server
      // (/api/hackathon/register) before the place is confirmed.
      handler: (response: RazorpaySuccessResponse) => {
        if (settled) return;
        settled = true;
        resolve({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
    });

    // Checkout stays open after a failed attempt so the leader can retry with
    // another method; a later success must still be accepted, so a failure
    // does not end the flow. It is reported if the leader closes Checkout.
    rzp.on('payment.failed', (failure) => {
      lastFailure = failure?.error?.description || failure?.error?.reason || 'Payment failed.';
    });

    rzp.open();
  });
}
