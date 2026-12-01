# Hackathon payments (Cashfree) — design, setup and operations

Teklozy Hackathon 2026 team registration is paid through **Cashfree Payment Gateway hosted checkout**.
Card, UPI and net-banking details are entered only on Cashfree's page. Merchant credentials live only in
Supabase Edge Function secrets.

> **Status:** code complete and tested against PostgreSQL and a contract-faithful mocked Cashfree.
> **Not yet verified against the real Cashfree sandbox** (no merchant keys were available). Paid checkout is
> **disabled** until the business values listed under [Before checkout can open](#before-checkout-can-open)
> are set.

## How it works

```
Browser                         Supabase (Postgres + Edge Functions)                 Cashfree
───────                         ────────────────────────────────────                 ────────
sign in (Supabase Auth)
upsert_my_hackathon_registration ─► validates team, computes amount from
  (RPC, no amount sent)             payments.event_config, owner = auth.uid()
accept_hackathon_payment_terms ──► records terms version
POST hackathon-create-order ─────► auth → begin_attempt() locks registration,
  { registrationReference }         checks config/deadline/capacity/terms,
                                    reuses or creates ONE open attempt ───────────► POST /pg/orders
                                                                                     (x-idempotency-key)
                         ◄────────── { paymentSessionId, mode } only
Cashfree JS SDK v3 checkout ──────────────────────────────────────────────────────► hosted checkout
                         ◄──────────────────────────────── redirect to APP_URL/#hackathon-payment?order_id=…
POST hackathon-payment-status ───► (optional refresh) GET order + payments ──────► GET /pg/orders/{id}[/payments]
                                    apply_provider_state()  ◄─── authoritative state
                                                     ▲
                                  cashfree-webhook ──┘  signature on raw body, dedupe, then GET order+payments
                                  cashfree-reconcile ─┘  every 5 min: open attempts, pending refunds
```

Key rules enforced in the database (`backend/supabase/migrations/202611290002_hackathon_cashfree_hardening.sql`):

* The browser never sends an amount. `amount_minor` (integer paise) comes from `payments.event_config`.
* Only `payments.apply_provider_state()` can mark anything paid. It is executable only by `service_role` and is fed
  only from Cashfree's authenticated API. A return URL or a webhook alone is never proof of payment.
* A `SUCCESS` is never downgraded by a late or out-of-order event. A failed attempt cannot override a paid one.
* At most one open order per registration (partial unique index + row lock): double clicks, retries and concurrent
  requests reuse the same order and session.
* Interrupted creates are resumed with the **same** `order_id` and `x-idempotency-key`.
* Order amount, currency, environment and order↔registration mapping are checked on every update. Mismatches set
  `needs_review` and never confirm.
* Capacity is decided under a per-event row lock when payment is verified. Payments that complete after the last place
  is taken become `Waitlisted` + `needs_review = 'paid_over_capacity'` (see [Over-capacity](#over-capacity-payments)).
* A second successful payment for an already-paid registration is recorded as a duplicate and flagged for refund.
* Users can read only their own safe summary (`get_my_hackathon_registration`). They cannot read other users' data,
  edit amounts or mark themselves paid. Staff (`profiles.role = 'management'`) get `admin_list_hackathon_payments`
  and `admin_hackathon_payment_audit`.
* Webhook evidence is minimal (`payments.webhook_events`: key, type, ids, status — no payload, no customer data) and
  purged after 180 days by the reconciliation job. `payments.audit_log` keeps state transitions only.

The previous migration `202611290001` allowed anonymous users to read every team's emails/phones and to insert teams
already marked `Paid`/`Confirmed`. Migration `202611290002` removes those policies. The three payment tables from
`202611290001` (`public.cashfree_orders`, `public.payment_transactions`, `public.cashfree_webhook_events`) are locked
and deprecated; drop them after confirming they are empty.

### Components

| Piece | Path |
|---|---|
| Migration (incremental) | `backend/supabase/migrations/202611290002_hackathon_cashfree_hardening.sql` |
| Rollback | `backend/supabase/rollback/202611290002_down.sql` |
| Edge Functions | `backend/supabase/functions/{hackathon-create-order,hackathon-payment-status,cashfree-webhook,cashfree-reconcile,hackathon-refund}` |
| Shared logic | `backend/supabase/functions/_shared/{payments,cashfree,money,runtime}.ts` |
| Browser client | `src/lib/hackathonPayments.ts` |
| Registration UI | `src/components/events/TeklozyHackathonRedesign.tsx` (review & pay step) |
| Return page | `src/components/events/HackathonPaymentStatusPage.tsx` → `/#hackathon-payment?order_id=…` |
| Staff view | `src/components/events/HackathonPaymentsAdmin.tsx` → `/#hackathon-admin-payments` |
| Tests | `backend/supabase/tests/{payments,functions}.test.mjs` |

## Before checkout can open

> **Update 29 Nov 2026:** migration `202611300005` sets the owner's decisions (teams, admit all paid teams,
> non-refundable, ₹150 inclusive of all applicable taxes, Hackathon Terms `hackathon-2026-v2`). The only
> remaining blocker is `checkout_disabled`; see `../../LAUNCH_TODO.md`. The table below is kept for reference.

`select public.get_hackathon_checkout_config('teklozy-hackathon-2026');` lists `blockers`. Checkout opens only when
the list is empty. Values already set from the repository: fee ₹150/participant (15000 paise), INR, teams of 2–4,
deadline 12 Dec 2026 23:59 IST, capacity 250, SANDBOX. Still required from the organisers:

| Blocker | Column(s) | Decision needed |
|---|---|---|
| `capacity_basis` | `capacity_unit` | Is 250 a number of `participants` or `teams`? |
| `refund_policy` | `terms_version`, `refund_policy_url` | Published refund/cancellation policy and its version label |
| `tax_treatment` | `tax_note` | Is ₹150 GST-inclusive, exclusive, or not applicable? Text shown to payers |
| `over_capacity_action` | `over_capacity_action` | `waitlist` (stop selling when full; late payers waitlisted for refund/admission) or `admit` |
| `checkout_disabled` | `checkout_enabled` | Final switch, set by staff |

Example (run in the Supabase SQL editor once decisions are made):

```sql
update payments.event_config set
  capacity_unit = 'participants',             -- or 'teams'
  terms_version = '2026-12-v1',
  refund_policy_url = 'https://<site>/refund-policy',
  tax_note = '<exact approved wording>',
  over_capacity_action = 'waitlist',
  support_email = '<support address>',
  checkout_enabled = true,
  updated_at = now()
where event_id = 'teklozy-hackathon-2026';
```

Refunds stay off (`refunds_enabled = false`) until a refund policy exists. The staff Refund button is refused by the
server while it is off.

## Sandbox setup

1. **Cashfree:** create or sign in to a merchant account, switch the dashboard to **Test/Sandbox**, and copy the test
   **App ID** and **Secret Key** (Developers → API Keys).
2. **Database:** apply migrations to a non-production Supabase project or branch first:
   `supabase db push --workdir backend` (review the SQL first; do not apply unreviewed migrations to production).
3. **Secrets** (never in `.env` for Vite, never committed):
   ```bash
   cp backend/supabase/functions/.env.example backend/supabase/functions/.env   # fill in TEST values
   supabase secrets set --env-file backend/supabase/functions/.env --workdir backend
   ```
4. **Deploy functions.** Cashfree and the scheduler do not send Supabase JWTs, so those two skip gateway JWT checks
   (they authenticate by signature / `x-cron-secret`):
   ```bash
   supabase functions deploy hackathon-create-order hackathon-payment-status hackathon-refund --workdir backend
   supabase functions deploy cashfree-webhook cashfree-reconcile --no-verify-jwt --workdir backend
   ```
5. **Webhook:** each order already carries `notify_url = https://<ref>.supabase.co/functions/v1/cashfree-webhook`.
   Optionally also add it in Cashfree Dashboard → Payment Gateway → Developers → Webhooks for **Payment Success,
   Payment Failed, Payment User Dropped**, version **2025-01-01**. Duplicate deliveries are harmless (deduplicated).
6. **Return URL:** `APP_URL/#hackathon-payment?order_id=<order_id>` is generated per order; set `APP_URL` to the site
   origin (for local tests `http://localhost:5173`).
7. **Reconciliation schedule** (pg_cron + pg_net, SQL editor):
   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select vault.create_secret('<same value as CRON_SECRET>', 'payments_cron_secret');
   select cron.schedule('cashfree-reconcile', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<ref>.supabase.co/functions/v1/cashfree-reconcile',
       headers := jsonb_build_object('Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_cron_secret')),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000);
   $$);
   ```
8. Open checkout in sandbox with the `update payments.event_config …` above (`environment` stays `SANDBOX`).
9. Run the manual checks in [SANDBOX_TESTING.md](./SANDBOX_TESTING.md).

## Monitoring and alerting

Run these on a schedule (or as Supabase SQL snippets / Logflare alerts) and alert when non-zero:

```sql
-- Paid but not confirmed, amount mismatches, duplicates: needs a human
select registration_id, review_reason, paid_at from public.hackathon_teams where needs_review;
-- Orders stuck in CREATING (create interrupted and not resumed)
select order_id, created_at from payments.order_attempts where status = 'CREATING' and created_at < now() - interval '15 minutes';
-- Webhooks failing processing
select event_key, order_id, error, received_at from payments.webhook_events where processing_status = 'error';
-- Reconciliation not running (no provider check in 20 minutes while orders are open)
select count(*) from payments.order_attempts
 where status = 'ACTIVE' and created_at < now() - interval '20 minutes'
   and (provider_checked_at is null or provider_checked_at < now() - interval '20 minutes');
```

Edge Function logs are structured JSON without secrets or customer data. Watch for `webhook_invalid_signature`,
`webhook_processing_failed`, `cashfree_create_failed`, `reconcile_order_failed` and `webhook_flagged`.

## Over-capacity payments

With `over_capacity_action = 'waitlist'`, new orders are refused once confirmed places reach capacity. A payment that
was already in progress can still succeed. It is recorded as paid, the registration becomes `Waitlisted`, and
`needs_review = 'paid_over_capacity'`. Staff then either admit the team (raise `capacity`, then
`update public.hackathon_teams set status = 'Confirmed', confirmed_at = now(), needs_review = false where id = …`)
or refund it from the staff view once refunds are enabled. Money is never kept silently.

## Production activation (requires explicit authorisation)

1. Cashfree account fully activated (KYC complete) and **production** keys issued.
2. Production website domain **whitelisted** in Cashfree (required for hosted checkout).
3. Business values above approved and published (refund policy page live).
4. Apply `202611290002` to production after review and a backup.
5. Set production secrets: `CASHFREE_ENV=PRODUCTION`, production `CASHFREE_APP_ID`/`CASHFREE_SECRET_KEY`,
   `APP_URL=https://<production site>`, `ALLOWED_ORIGINS`, and `PAYMENTS_PRODUCTION_ENABLED=true`.
6. `update payments.event_config set environment = 'PRODUCTION' where event_id = 'teklozy-hackathon-2026';`
   (sandbox attempts are kept and are never matched against production).
7. Webhook endpoint registered in the production dashboard, schedule active, monitoring queries in place.
8. One low-value live payment by staff, verified end to end, then refunded.

## Rollback

* **Stop taking payments immediately:** `update payments.event_config set checkout_enabled = false;`, and/or
  `supabase secrets set PAYMENTS_PRODUCTION_ENABLED=false`. Existing orders still reconcile; nothing is deleted.
* **Code:** redeploy the previous functions / frontend build.
* **Schema:** `backend/supabase/rollback/202611290002_down.sql` drops the `payments` schema. Export it first. It does
  not restore the unsafe `202611290001` policies.

## Tests

```bash
npm test                                   # frontend source checks
cd backend/supabase/tests && npm install && npm test   # database + function handler tests
# If running as root (initdb refuses root), point at a local server instead:
#   PG_TEST_URL=postgres://postgres@localhost:5432/postgres npm test
```

The handler tests use a scripted Cashfree that enforces the documented request rules (order id charset/length,
10-digit phone, HTTPS notify URL, idempotency replay/422, `order_already_exists` 409). They are **mocked-provider**
tests, not sandbox verification.
