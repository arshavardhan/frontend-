# Verification matrix — hackathon-main launch QA (5 Dec 2026)

Environments used (none of them is production, Razorpay or the hosted Supabase project):

* **unit** — `npm test` (Node 22, mocked `fetch`, mocked Razorpay client). 90 tests.
* **db** — `backend/supabase/tests` (`npm test`): every migration applied to a throwaway PostgreSQL 17; Supabase
  roles, `auth.uid()` and `storage.objects` are stand-ins. 22 tests.
* **ui** — `test/ui/launch_journeys.py`: production build served by `vite preview`, Chromium (Playwright), mocked
  Supabase REST and `/api`, fake Razorpay Checkout script. 43 checks.
* **static** — `npx tsc --noEmit`, `npx eslint .`, `npx vite build`, bundle scan.
* **dev** — `npm run dev` with curl against each `/api` route.

"Not verified" means it needs a real environment (see LAUNCH_READINESS.md).

| Feature | Expected behavior | Test performed | Result | Evidence | Severity | Remaining action |
|---|---|---|---|---|---|---|
| Public routes | Home, login, team, events, hackathon, clubs, opportunities, contact render; deep links and reload work | ui: visit each route by URL | Pass | 16 checks, no page errors | — | — |
| Deferred communication | No in-app chat/DM/community links | Code search + ui text | Pass | none exposed | P3 | Confirm Discord mentions in copy |
| Cashfree removed | No Cashfree code, text or variables | unit + ui text on every route | Pass | `launchSecurity` "no Cashfree" | P3 | — |
| Sign-up | Creates a student account only | db trigger with teacher/management metadata; ui sign-up form | Pass | db + ui | P0 fixed | Not verified on hosted Supabase |
| Login / logout / reset / session expiry | Supabase Auth flows | Code review only | Not verified | — | — | Test on staging |
| Google OAuth | Redirects to Supabase authorize, returns to `/login` | Code review only | Not verified | — | — | Configure provider + redirect URLs, test |
| Role assignment | Role only from `profiles`; students cannot change it | db update as student refused; unit metadata-role cannot approve | Pass | db, unit | P0 fixed | Run `audit_launch_integrity()` on production |
| Hackathon: anonymous | "Register now" asks to log in | ui | Pass | ui | — | — |
| Hackathon: leader identity | Leader = signed-in account; e-mail read-only; server ignores typed e-mail and `studentId` | ui + unit | Pass | ui, unit "server-decided values" | P1 fixed | — |
| Hackathon: order amount | Server sets ₹150 × size (2–4), INR; browser amount ignored | unit | Pass | `razorpayIntegration` | P0 fixed | Real Test Mode payment |
| Hackathon: order ownership | Order notes carry user and event; other account's order refused | unit | Pass | `hackathonBackendPipeline` | P0 fixed | — |
| Hackathon: payment confirmation | Signature + Razorpay fetch; exact amount; captured; authorised → captured | unit | Pass | 7 tests | P0 fixed | Real Test Mode payment |
| Hackathon: browser "Paid" claim | Ignored; direct DB write refused | unit 402; db permission denied | Pass | unit, db | P0 fixed | — |
| Hackathon: cancelled / failed / pending | Distinct messages; no registration | ui dismiss, fail-then-dismiss; unit 402 | Pass | ui, unit | — | — |
| Hackathon: failed then succeeded in Checkout | Registers | ui | Pass | ui | P1 fixed | — |
| Hackathon: lost response / closed tab after paying | Retries, resumes on reopen, no second Checkout | ui (502 ×3, reload) + unit replay | Pass | ui, unit | P1 fixed | — |
| Hackathon: duplicate prevention | One registration per account/e-mail; second order refused; second payment flagged for refund | unit + db unique indexes | Pass | unit, db | P1 | Refund duplicates by hand from the audit |
| Hackathon: capacity | No cap (owner: ~100 teams expected, more accepted) | — | As designed | — | — | — |
| Hackathon: deadline | No new orders after 12 Dec 2026 23:59 IST | unit | Pass | unit | P1 fixed | Confirm date |
| Razorpay webhook | Raw-body HMAC; wrong/missing signature 401; duplicates and out-of-order safe; non-hackathon ignored; retry on failure | unit + db ledger | Pass | 8 unit, 4 db | P1 | Configure in Razorpay Test Mode and send a test event |
| Reconciliation | Paid-but-unregistered and double payments listed | db `audit_hackathon_payments()` | Pass | db | P1 | Organisers run it daily during registration |
| Refunds | No refund code; non-refundable except duplicates/wrong amount, done manually in Razorpay | Code review | As designed | — | — | Owner process |
| Razorpay not configured | 503 "not available", no details | unit | Pass | unit | — | — |
| Google Sheets sync | Rows appended; failure keeps the DB row; retry management-only; formulas neutralised | unit | Pass | unit | P0 fixed | Test with real sheet |
| Club discovery / detail | Renders | ui | Pass | ui | — | — |
| Club application | Login; account e-mail/id; resume in own folder; clubs seeded | unit + db | Pass | unit, db | P0/P1 fixed | Real upload on staging |
| Two-club limit | Max two places; duplicates don't take a place; rejected/withdrawn free a place; memberships count; concurrent requests safe; admin paths enforced | db (incl. 10 parallel transactions) + unit 409 mapping | Pass | db, unit | P2 fixed | Run audit on production; fix over-limit students by hand |
| Withdraw / leave | Student withdraws own only; frees place | unit + ui | Pass | unit, ui | P2 fixed | — |
| Review / approval | Mentor/management only; membership id issued; concurrent change 409 | unit | Pass | unit | P0 fixed | Reviewer walkthrough on staging |
| Approved member | Membership card shown | ui screenshot | Pass | ui | — | — |
| Suspended / banned user | — | No such feature in hackathon-main | Not applicable | — | — | Owner decision |
| Resume privacy | Owner + reviewers only | db storage tests | Pass | db | P0 fixed | Verify on hosted storage |
| Data of other students | Not readable (registrations, applications, legacy tables) | db | Pass | db | P0 fixed | — |
| Contact form | Insert-only for anon | Code review | As designed | — | P3 | Consider spam protection |
| Policies / consent | Hackathon terms must be accepted; club consent not pre-ticked; terms version recorded by server | ui + unit + code | Pass | ui, unit | — | Legal review (not done) |
| Privacy export / deletion / grievance | — | Not present in hackathon-main | Not applicable | — | — | Owner decision |
| Mobile layout | No horizontal overflow on a 390 px phone | ui | Pass | ui screenshot | — | Spot-check real devices |
| Secrets | No secrets in bundle or browser code | static scan + unit | Pass | — | — | Set server-only env vars on Vercel |
| Migrations from scratch | Apply cleanly | db | Pass (baseline failed) | db | P1 fixed | — |
| Migration upgrade | Existing data kept; stops on reused payment reference | db upgrade test | Pass | db | — | Run audits before applying |
| Type check / lint / build | Clean | static | Pass (baseline: 5 TS errors, 74 lint errors) | — | P3 fixed | — |
