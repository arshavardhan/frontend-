# Launch readiness — Teklozy site (hackathon-main + QA fixes)

Reviewed: `hackathon-main` `d009126` (TvrPranay/LandingPage-2), 5 Dec 2026.
Fixes: local branch `qa/hackathon-main-launch`. Payments: **Razorpay** (Cashfree removed).

## Decision

**Ready only after listed blockers are resolved.**

All checks that can run without the real services pass (below). Nothing has been tested against the hosted
Supabase project, Razorpay (Test or Live Mode), Google OAuth, Google Sheets or a Vercel deployment.

## What was run

| Check | Command | Environment | Result |
|---|---|---|---|
| Unit / integration | `npm test` | Node 22; `fetch` and Razorpay mocked | 90/90 pass (baseline 53/53, several of which asserted the insecure behaviour) |
| Database | `cd backend/supabase/tests && npm ci && npm test` (run as a non-root user) | PostgreSQL 17 (embedded), Supabase roles/auth/storage stubbed; all migrations from scratch + upgrade from `202612020003` | 22/22 pass (baseline: migrations failed on a fresh database) |
| Browser journeys | see header of `test/ui/launch_journeys.py` | Production build, Chromium, mocked Supabase + `/api`, fake Razorpay Checkout | 43/43 pass |
| Type check | `npx tsc --noEmit` | — | clean (baseline 5 errors) |
| Lint | `npx eslint .` | — | clean (baseline 74 errors) |
| Build | `npx vite build` | — | OK; bundle contains no server secrets |
| Dev parity | `npm run dev` + curl each `/api` route | local | all routes answer with the production handlers |
| Concurrency | DB test: 10 parallel transactions for one student | PostgreSQL 17 | exactly 2 places taken |

Mocked results are **not** evidence that Razorpay, Supabase or Google work in production.

## Blockers (in order)

1. **Supabase (step-by-step in `docs/qa/SUPABASE_TODO.md`, SQL in `supabase-launch/`).** Database migrations on production (needs your authorisation). Apply, in order, any of these not yet applied:
   `202612020003_clean_hackathon_registrations_columns.sql` (now safe on fresh and existing databases),
   `202612050001_launch_security_hardening.sql`, `202612050002_razorpay_payment_ledger.sql`.
   Before applying `202612050001`, check for problems it refuses to paper over:
   ```sql
   select payment_reference, count(*) from public.hackathon_registrations where payment_reference is not null group by 1 having count(*) > 1;
   select user_id, event_id, count(*) from public.hackathon_registrations where user_id is not null group by 1, 2 having count(*) > 1;
   ```
   After applying, run `select * from public.audit_launch_integrity();` (service role / SQL editor) and fix by hand:
   students over two club places, accounts that gave themselves the Mentor role at sign-up, Paid rows without a payment.
   Nothing is deleted or changed automatically.
2. **Vercel environment variables (Production and Preview).** Server only: `SUPABASE_SECRET_KEY` (`sb_secret_…`; or legacy `SUPABASE_SERVICE_ROLE_KEY`),
   `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GOOGLE_PROJECT_ID`,
   `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_HACKATHON_SHEET_ID`, `GOOGLE_CLUBS_SHEET_ID`.
   Browser: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (optional `VITE_RAZORPAY_KEY_ID`). Without the server key
   registration and club applications show "temporarily unavailable" (by design). See `.env.example`.
3. **Razorpay webhook.** Dashboard → Accounts & Settings → Webhooks → + Add New Webhook, in **Test Mode first**
   (Test and Live have separate webhooks): URL `https://<your-domain>/api/razorpay-webhook`, secret =
   `RAZORPAY_WEBHOOK_SECRET`, events `order.paid`, `payment.captured`, `payment.authorized`, `payment.failed`.
4. **Razorpay Test Mode end-to-end on a Preview deployment** (not done here — no keys): pay for teams of 2 and 4;
   cancel; fail then succeed; close the tab right after paying and reopen; pay twice from two tabs. After each, check
   `hackathon_registrations`, `hackathon_payments` and `select * from public.audit_hackathon_payments();`.
5. **Supabase Auth settings:** e-mail confirmation on; Site URL and redirect URL `https://<your-domain>/login`; Google
   provider configured and tested (not verified here).
6. **Live payments (needs your explicit go-ahead):** swap to `rzp_live_` keys and add the Live webhook only after
   step 4 passes and Razorpay has activated the account.
7. **Owner decisions:** GST treatment of the ₹150 fee (ask your CA); legal review of the Hackathon Terms (v3) — not
   done; the public contact e-mail (`teklozy@gmail.com` in the terms); whether a student may re-apply to a club after a
   rejection or withdrawal (currently not allowed); registration deadline 12 Dec 2026 23:59 IST
   (`HACKATHON_REGISTRATION_CLOSES_AT` to change); confirm the Discord community mentioned in the copy exists.

## Operating during registration

* Daily: `select * from public.audit_hackathon_payments();` — `captured_without_registration` means someone paid
  but has no Pass ID (contact them; they can reopen the hackathon page on the same device, or register them by hand);
  `account_paid_more_than_once` means refund the extra payment in the Razorpay Dashboard (fees are otherwise
  non-refundable).
* `select * from public.audit_launch_integrity();` before and after bulk changes.
* Google Sheets back-fill: `POST /api/hackathon/sync-sheets` or `/api/clubs/sync-sheets` as a management user.
* Mentor/management access: set `public.profiles.role` in the Supabase dashboard; sign-up never grants it.

## Known limitations (not launch blockers)

* Reviewer tools for club details, announcements and reviewer notes save only in the reviewer's browser.
* `contact_submissions` accepts anonymous inserts with no rate limit (spam risk).
* Event registrations for events other than the hackathon still use the earlier browser-side flow.
* The `teklozy-hackathon-landing/` folder is a separate prototype and is not deployed by this project.
* Embedded PostgreSQL tests stub Supabase's auth and storage schemas; they do not prove hosted behaviour.
