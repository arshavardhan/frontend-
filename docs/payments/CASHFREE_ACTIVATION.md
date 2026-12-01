# Cashfree activation guide

**Live payments are OFF.** Paid checkout is disabled in the database (`payments.event_config.checkout_enabled = false`,
plus missing business values) and in the Edge Functions (no merchant keys). Production additionally needs
`PAYMENTS_PRODUCTION_ENABLED=true`. Without credentials every payment endpoint answers `payments_not_configured`;
nothing is ever reported as paid. Design and operations detail: [PAYMENTS.md](PAYMENTS.md).

## 1. Merchant account prerequisites
* Cashfree Payments merchant account for the operating entity, with KYC/business verification completed for production.
* Payment Gateway product enabled; payment methods chosen (cards, UPI, net banking).
* Production website domain approved/whitelisted by Cashfree for hosted checkout.

## 2. Sandbox credentials (Edge Function secrets only)
Use the **Test** App ID and Secret Key from Cashfree Dashboard → Developers → API Keys:
```
CASHFREE_ENV=SANDBOX
CASHFREE_APP_ID=…            # test key
CASHFREE_SECRET_KEY=…        # test secret — never in .env / VITE_ / git
CASHFREE_API_VERSION=2025-01-01
PAYMENTS_PRODUCTION_ENABLED=false
APP_URL=https://<site>
ALLOWED_ORIGINS=https://<site>
CRON_SECRET=<openssl rand -hex 32>
```
`supabase secrets set --env-file backend/supabase/functions/.env --workdir backend` (template:
`backend/supabase/functions/.env.example`).

## 3. Domain and return URL
* Return URL is generated per order: `APP_URL/#hackathon-payment?order_id=<order_id>`. Arriving there proves nothing;
  the page asks the server, which asks Cashfree.
* Add the production domain to Cashfree's domain whitelist and to Supabase Auth redirect URLs.

## 4. Webhook
* Every order carries `notify_url = https://<project-ref>.supabase.co/functions/v1/cashfree-webhook`.
* Optionally also register it in Cashfree Dashboard → Payment Gateway → Developers → Webhooks for
  **Payment Success, Payment Failed, Payment User Dropped**, version 2025-01-01. Duplicates are harmless.
* Signatures are verified on the exact raw body (HMAC-SHA256 of timestamp + body, base64, with the secret key).

## 5. Migrations and functions
* Migrations (in order): `202611290001`, `202611290002` (payments), and for this release also
  `202611300001` … `202611300004`. Review, apply to staging, then production after a backup.
* Functions:
  ```
  supabase functions deploy hackathon-create-order hackathon-payment-status hackathon-refund --workdir backend
  supabase functions deploy cashfree-webhook cashfree-reconcile --no-verify-jwt --workdir backend
  ```

## 6. Reconciliation schedule
Every 5 minutes via pg_cron + pg_net, authenticated with `x-cron-secret` (stored in Vault). SQL in
[PAYMENTS.md → Sandbox setup step 7](PAYMENTS.md#sandbox-setup). It re-checks open orders, expires abandoned
ones, syncs pending refunds and purges webhook receipts older than 180 days.

## 7. Real sandbox test checklist
Run every line of [SANDBOX_TESTING.md](SANDBOX_TESTING.md) with test keys and record date, tester and outcome.
**None of it has been run yet**: no merchant credentials exist. Local evidence so far is mocked-provider tests only
(`backend/supabase/tests/payments.test.mjs`, `functions.test.mjs`).

## 8. Outstanding business decisions
Decided and configured by migration `202611300005`: teams, admit all paid teams, non-refundable,
₹150 inclusive of all applicable taxes, Hackathon Terms `hackathon-2026-v2` at `/#hackathon-terms` (migration `202612010001`: cancelled → full refund;
postponed → carries over, refund on request within 7 days). Still open: GST liability (CA), support address, financial-record
retention ([../RELEASE_DECISIONS.md](../RELEASE_DECISIONS.md)). The only remaining switch:
```sql
update payments.event_config set checkout_enabled = true
where event_id = 'teklozy-hackathon-2026';   -- environment stays 'SANDBOX' for testing
```

## 9. Production activation and rollback
Activation (only with explicit authorisation): production keys, `CASHFREE_ENV=PRODUCTION`,
`PAYMENTS_PRODUCTION_ENABLED=true`, `APP_URL` = production origin,
`update payments.event_config set environment = 'PRODUCTION'`, production webhook registered, one low-value live
payment by staff verified end to end and refunded.

Rollback: `update payments.event_config set checkout_enabled = false;` and/or
`supabase secrets set PAYMENTS_PRODUCTION_ENABLED=false`. Open orders keep reconciling and no data is deleted.
Schema rollback: `backend/supabase/rollback/202611290002_down.sql` (export first).

## 10. Confirmation
As delivered: no merchant credentials are configured, `checkout_enabled = false`, environment `SANDBOX`,
`PAYMENTS_PRODUCTION_ENABLED` unset. **Live payments remain off**, and the hackathon page tells students:
"Your details are saved. Payment is not available yet. Your place is not confirmed."
