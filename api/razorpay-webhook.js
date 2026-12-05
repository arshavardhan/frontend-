import { handleRazorpayWebhook } from '../backend/server/razorpayWebhookHandler.js';

// Web-standard handler so the exact raw body is available for the
// X-Razorpay-Signature check (no automatic JSON parsing).
export async function POST(request) {
  try {
    const rawBody = await request.text();
    const result = await handleRazorpayWebhook({ rawBody, headers: request.headers, env: process.env });
    return Response.json(result.body, { status: result.statusCode });
  } catch (error) {
    console.error('[Teklozy Webhook] unexpected error', error instanceof Error ? error.message : '');
    return Response.json({ ok: false }, { status: 500 });
  }
}
