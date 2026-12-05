# Bug fix report — hackathon-main launch QA

Branch reviewed: `hackathon-main` at `d009126` (TvrPranay/LandingPage-2), 5 Dec 2026.
Fixes are on the local branch `qa/hackathon-main-launch`. Nothing was pushed, deployed, charged or refunded.

Payment provider: **Razorpay** (Standard Checkout). The leftover Cashfree code, environment variables and wording were removed.

Severity: **P0** security / payment manipulation / data exposure · **P1** broken core journey or data loss ·
**P2** wrong state, retries, concurrency · **P3** minor.

Evidence columns name the regression test that failed before the fix (or would have) and passes now.
"unit" = `npm test` (mocked fetch/Razorpay), "db" = `backend/supabase/tests` (real PostgreSQL 17, Supabase roles
stubbed), "ui" = `test/ui/launch_journeys.py` (built site, mocked backend, fake Razorpay Checkout).

## P0

| # | Defect (before) | Root cause | Fix (after) | Files | Evidence |
|---|---|---|---|---|---|
| 1 | Anyone could create a Razorpay order for **any amount** (e.g. ₹1) and then register with it as Paid. | `/api/create-order` used the amount, currency and notes sent by the browser; `/api/create-order` had no login check; registration only checked the Checkout signature. | Order needs a login; the server sets amount = ₹150 × team size (2–4), INR, and writes `user_id`/`event_id` into the order notes. Registration re-checks with Razorpay: order belongs to this account and event, INR, amount equals the fee for the team size, payment belongs to the order and is `captured` (an `authorized` payment is captured for exactly that amount). | `backend/server/razorpayHandler.js`, `api/create-order.js`, `src/lib/razorpayCheckout.ts` | unit `razorpayIntegration` "server decides amount…", `hackathonBackendPipeline` "wrong amount", "another account", "failed or pending" |
| 2 | A signed-in student could insert or update their own `hackathon_registrations` row directly through the Supabase REST API and mark it **Paid / Confirmed**. | RLS policies allowed INSERT/UPDATE of own rows. | Browser INSERT/UPDATE/DELETE revoked; only the server (service role) writes. Students keep read access to their own row. | migration `202612050001` | db "students cannot insert or update registrations" |
| 3 | **Team members' names, e-mails and phone numbers were readable by anyone** (no login) through the unused Cashfree-era tables `hackathon_teams` / `hackathon_participants`; anyone could also insert rows; `cashfree_orders` was world-readable. | `using (true)` / `with check (true)` policies. | All browser access revoked and policies dropped; data kept. | migration `202612050001` §6 | db "legacy Cashfree tables" |
| 4 | Any student could **approve club applications** by setting `role: "management"` in their own user metadata. | `isAdminOrReviewer` trusted `user_metadata.role` (user-editable). | Role is read only from `public.profiles`. | `backend/server/clubsApplyHandler.js` | unit `launchSecurity` "role management in user_metadata cannot approve"; `clubsBackendPipeline` 5 |
| 5 | Sign-up could **self-assign the Mentor (teacher) role**, which can view and update all club applications. | `handle_new_user` accepted `requested_role = teacher`. | Every self sign-up is a student; the sign-up form no longer offers Mentor/Management. Existing self-assigned mentors are **reported, not changed** (`audit_launch_integrity()`). | migration `202612050001` §1, `src/components/pages/LoginPage.tsx`, `src/lib/supabase.ts` | db "sign-up cannot self-assign…", upgrade test; ui "sign-up shows no Mentor/Management role choice" |
| 6 | `/api/sheets/sync` accepted **anonymous** requests and wrote any row into the organisers' Google Sheets. | No authentication. | Management only; the site no longer calls it. | `api/sheets/sync.js`, `src/lib/eventsService.ts`, `src/lib/clubsService.ts` | unit `launchSecurity` "/api/sheets/sync rejects anonymous / students" |
| 7 | When the service key was configured, **anyone** could trigger the club sheet back-fill (and see application ids and Google errors); any signed-in user could trigger the hackathon back-fill. | Missing role check. | Management only. | `clubsApplyHandler.js`, `hackathonRegisterHandler.js` | unit `launchSecurity` "only management…", `hackathonBackendPipeline` Sheets retry |
| 8 | Anyone (no login) could insert club applications with any `student_id` directly via REST. | `"Anyone can submit club application"` policy + grants to `anon`. | Browser inserts revoked; server only. | migration `202612050001` §4 | db "anonymous visitors and students cannot insert applications directly" |
| 9 | Anyone could upload files anywhere in the private resume bucket, including into another student's folder. | Storage insert policy only checked the bucket, and allowed `anon`. | Signed-in students upload only to `applicants/<their id>/…`; the server rejects resume paths outside the applicant's folder. Students read their own; mentors and management read all. | migration `202612050001` §7, `clubsApplyHandler.js`, `src/lib/storageService.ts` | db "resume storage"; unit "rejects a resume path inside another student's folder" |
| 10 | Applicant text (e.g. a team name `=IMPORTXML(...)`) was written to Google Sheets as a **formula**. | `valueInputOption=USER_ENTERED` without escaping. | Values starting with `= + - @` (or tab/CR) are stored as text. | `backend/server/sheetsHandler.js` | unit "Spreadsheet formula injection" |

## P1

| # | Defect (before) | Root cause | Fix (after) | Files | Evidence |
|---|---|---|---|---|---|
| 11 | **Paid but not registered**: if the tab closed or the network dropped after paying, the payment proof was lost and the leader had no way to finish; a retry could create a second payment. | Registration happened only in the browser callback, once. | Paid registrations are kept in the browser until the server confirms; the request is retried (3×) and resumed automatically when the page is opened again. The server is retry-safe (same payment returns the same registration). A signed **Razorpay webhook** records every hackathon payment in a server-only ledger; `audit_hackathon_payments()` lists paid-but-unregistered and double payments for the organisers. | `src/lib/eventsService.ts`, `TeklozyHackathonRedesign.tsx`, `backend/server/razorpayWebhookHandler.js`, `api/razorpay-webhook.js`, migration `202612050002` | ui "server failure after payment…", "reopening the page finishes the registration"; unit "retry-safe", webhook tests; db ledger tests |
| 12 | A failed attempt inside Razorpay Checkout (e.g. card declined, then UPI succeeds) ended the flow; the later success was **ignored** → charged but not registered. | `payment.failed` rejected the promise while Checkout stayed open. | Failures are remembered; only closing Checkout ends the flow. | `src/lib/razorpayCheckout.ts` | ui "a retry inside Checkout after a failed attempt still confirms" |
| 13 | The database could not be rebuilt from the repository (staging, disaster recovery). | Migration `202612020003` referenced columns created by hand on the hosted project. | Columns are created if missing (no-op on the hosted project). | migration `202612020003` | db "fresh database" suite (baseline: migration failed) |
| 14 | Club applications fail on a fresh database. | `club_applications.club_id` references `clubs`, which no migration seeded. | The five clubs are inserted if missing (existing rows untouched). The site keeps its own club descriptions. | migration `202612050001` §9 | db "seeds the five clubs" |
| 15 | Resumes never reached reviewers. | The upload path was not sent with the application; failed uploads silently fell back to browser-only storage. | The stored path is sent; with a backend, an upload failure asks the student to retry. | `ClubApplicationMultiStepModal.tsx`, `storageService.ts` | code review; db storage tests |
| 16 | Reviewer actions appeared to succeed even when the server refused them (e.g. two-place rule). | Local copy updated first; server errors ignored. | Server first; the UI shows the server's answer. | `src/lib/clubsService.ts` | unit `launchSecurity` reviewer tests |
| 17 | Payment started after the registration deadline was accepted. | No deadline check on the server. | Orders refused after 12 Dec 2026 11:59 PM IST (Hackathon Terms §1; `HACKATHON_REGISTRATION_CLOSES_AT` to change). A payment whose order was created before the deadline can still be confirmed. | `razorpayHandler.js` | unit "is closed after 12 Dec…", "orders created after registration closed" |
| 18 | A production build without Supabase settings let visitors "sign up" into browser storage (passwords in localStorage) and register for the hackathon without paying. | Demo fallback always on. | Demo login only in `npm run dev`; hackathon registration requires the backend. | `src/lib/supabase.ts`, `src/lib/eventsService.ts` | bundle check (demo flag compiled to `false`) |

## P2

| # | Defect | Fix | Files | Evidence |
|---|---|---|---|---|
| 19 | Two-club rule not enforced; concurrent requests could exceed it. | Database triggers (per-student advisory lock) on applications and memberships; Submitted/Under Review/Shortlisted/Interview Scheduled/Waitlisted/Accepted and Active memberships count; Draft/Rejected/Withdrawn do not; clear 409 messages. | migration `202612050001` §5, `clubsApplyHandler.js` | db "allows two places…", "concurrent applications cannot create a third place", "memberships count too" |
| 20 | No way for a student to withdraw or leave a club (a student with two pending applications was stuck). | "Withdraw application" / "Leave club" for the student's own record; places counter. | `clubsApplyHandler.js`, `StudentClubsDashboardView.tsx`, `ClubsPage.tsx` | unit withdraw tests; ui "after withdrawing, the place is freed (1 of 2)" |
| 21 | "My applications" only showed applications made in this browser. | Loaded from the server (own rows). | `clubsService.ts`, `ClubsPage.tsx` | ui places counter test |
| 22 | Club applications could be read by anyone whose account e-mail matched a typed e-mail. | Owner by account id only; the server uses the account e-mail. | migration §8, `clubsApplyHandler.js` | db "sees only their own applications…" |
| 23 | Guessable 5-digit IDs (collisions likely at ~300 records). | 8-character random IDs (`TK-EVT-2026-XXXXXXXX`, `TK-CLB-…`, `TK-MBR-…`). | `supabaseAuth.js`, handlers | unit ID format asserts |
| 24 | Internal error details (database, Google, Razorpay messages) returned to the browser. | Generic messages; details logged on the server only. | `api/*.js`, handlers | unit "hides … errors" |
| 25 | Two reviewers changing the same application at once could overwrite each other. | Update is conditional on the status that was read (409 otherwise). | `clubsApplyHandler.js` | unit "concurrent change returns 409" |
| 26 | Reviewer portal unreachable; a metadata role could unlock reviewer screens. | "Open reviewer portal" only for `profiles.role` mentor/management. | `ClubsPage.tsx`, `src/lib/supabase.ts` | ui "students do not see the reviewer portal" |
| 27 | Local dev server called the order endpoint without the login header and differed from production. | Dev server now runs the same `api/*.js` files. | `vite.config.js` | manual curl check of every route |

## P3

| # | Defect | Fix |
|---|---|---|
| 28 | "Secure Cashfree checkout" on the hackathon page; unused Cashfree handler and modal; Cashfree variables in `.env.example`. | Razorpay wording; dead code removed; `.env.example` rewritten. |
| 29 | 5 TypeScript errors and 74 ESLint errors (Node files linted as browser code). | Types fixed; ESLint uses Node globals for server files and ignores the separate prototype folder. |
| 30 | Leader e-mail field was editable although the server uses the account e-mail. | Read-only, filled from the account. |
| 31 | Hackathon Terms said confirmation happens on "signature verification". | Terms v3: confirmation after Teklozy confirms the payment with Razorpay; what to do if charged without a Pass ID. |

## Found, not changed (needs an owner decision)

* An existing unique rule allows **one application per e-mail per club, ever** — a student who was rejected or withdrew cannot re-apply to the same club. Kept as is; the error message now says so.
* Event and club copy mention a Discord community and "Hybrid (Online Discord …)". No in-app chat is exposed; confirm the Discord links/claims are real before launch.
* Several reviewer tools (club edits, announcements, reviewer notes) still save only in the reviewer's browser.
