# Supabase — what needs to be done before launch

For the Teklozy site on `hackathon-main` + QA fixes (Razorpay). Work through it top to bottom.
The SQL files are in the `supabase-launch/` folder next to this repository's `README.md`.

Do everything on a **staging / test project first** if you have one, then repeat on production.
Nothing here has been run on your Supabase project yet.

---

## A. Choose your path

| Your situation | Do |
|---|---|
| **New, empty Supabase project** (new account) | Section B, then C → H. Skip `01`/`02`. |
| **Existing project that already has Teklozy data** | Section B (only if keys changed), then C2 → H. Never run `00`. |

## B. Create the project and copy the keys

1. [ ] supabase.com → **New project**. Region: **Mumbai (ap-south-1)** is closest to your users. Save the database
   password in a password manager.
2. [ ] **Project Settings → API Keys**. Copy:
   * **Publishable key** (`sb_publishable_…`) → Vercel `VITE_SUPABASE_ANON_KEY` (safe in the browser).
   * **Secret key** (`sb_secret_…`) → Vercel `SUPABASE_SECRET_KEY` (**server only** — never a `VITE_` variable,
     never in code, never in chat). Older projects may only have the legacy `service_role` key: put that in
     `SUPABASE_SERVICE_ROLE_KEY` instead. Set only one of the two.
   * **Project URL** (`https://<project-ref>.supabase.co`) → Vercel `VITE_SUPABASE_URL`.
   * Note: the code sends the secret key in both the `apikey` and `Authorization` headers, which is what new
     `sb_secret_…` keys require.

## C. Database

### C1. New, empty project
1. [ ] **SQL Editor → New query** → paste all of `supabase-launch/00_new_project_all_migrations.sql` → **Run**.
   It creates every table, policy, trigger, the 5 clubs and the private `club-resumes` bucket in one transaction.
2. [ ] Run the queries in `supabase-launch/03_after_checks.sql` (section E).

### C2. Existing project with data
1. [ ] **Back up first:** Database → Backups (note the time, or download a backup).
2. [ ] Run `supabase-launch/01_precheck.sql` (read-only). It lists:
   * `FIX FIRST` — must be fixed by hand before step 3 (the same payment used by two registrations, or one account
     with two registrations). Decide which row is real; change or remove the other yourself.
   * `REVIEW` — Paid rows without a payment id; accounts that made themselves Mentor/Management at sign-up (if
     they are not real staff: `update public.profiles set role = 'student' where id = '<id>';`); students holding
     more than two club places (ask them which to keep, then withdraw the others).
3. [ ] Run `supabase-launch/02_apply_launch_updates.sql` (one transaction; safe to run again; deletes no data).
   If it stops with "launch_hardening: …", go back to step 2.
4. [ ] Run the queries in `supabase-launch/03_after_checks.sql` (section E).

Applying to **production** needs the project owner's go-ahead.

## D. Authentication settings

1. [ ] **Authentication → URL Configuration**
   * Site URL: `https://<your-domain>`
   * Redirect URLs: `https://<your-domain>/login` and, for Vercel previews, `https://*-<your-team>.vercel.app/login`
     (and `http://localhost:5599/login` for local development).
2. [ ] **Authentication → Sign In / Providers → Email:** keep **Confirm email** ON (club applications and
   registrations rely on the account e-mail being real).
3. [ ] **Google sign-in**
   * Google Cloud Console → APIs & Services → Credentials → **Create OAuth client ID** (Web application).
     Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`. Set up the OAuth consent
     screen (app name, support e-mail, your domain).
   * Supabase → Authentication → Sign In / Providers → **Google**: enable, paste Client ID and Client Secret.
   * Test: sign in with Google, cancel once, sign in with an e-mail that already has a password account.
4. [ ] (GitHub sign-in appears on the login page: either configure the GitHub provider the same way or ask for the
   button to be removed.)
5. [ ] **E-mail sending:** Supabase's built-in mailer has a low hourly limit meant for testing. Before launch set up
   custom SMTP (Authentication → Emails → SMTP settings) with a provider you control, and edit the confirmation and
   password-reset e-mail templates to say "Teklozy".

## E. Checks after the database step (`03_after_checks.sql`)

Run each query on its own:

| Query | Expected |
|---|---|
| 3a `audit_launch_integrity()` | no rows (fix any by hand) |
| 3b `audit_hackathon_payments()` | no rows before launch |
| 3c grants | nothing for `anon`; `authenticated`: SELECT (plus UPDATE on `club_applications`, limited by RLS to staff) |
| 3d policies | no "Anyone can…"/"Allow anonymous…" policies; resume policies mention `applicants` |
| 3e triggers | 2 rows (two-club rule) |
| 3f roles | only real staff are `teacher`/`management` |

## F. Staff accounts

1. [ ] Each mentor / manager signs up normally (they become `student`).
2. [ ] Give the role in **SQL Editor** (only for real staff):
   ```sql
   update public.profiles set role = 'teacher'    where id = (select id from auth.users where email = 'mentor@example.com');
   update public.profiles set role = 'management' where id = (select id from auth.users where email = 'admin@example.com');
   ```
   `teacher` = club reviewer (sees and reviews applications and resumes). `management` = everything, including the
   Google Sheets back-fill and the reports.
3. [ ] They sign out and in again; "Open reviewer portal" appears on the Clubs page.

## G. Storage

1. [ ] **Storage → club-resumes** exists and is **Private** (created by the SQL). PDF only, 5 MB.
2. [ ] Test on staging: a student uploads a résumé while applying; a mentor can open it; another student cannot.

## H. While registration is open (daily)

```sql
select * from public.audit_hackathon_payments();
```
* `captured_without_registration` — someone paid but has no Pass ID. Ask them to reopen the hackathon page on the
  same device (it finishes automatically), or register them by hand.
* `account_paid_more_than_once` — refund the extra payment in the Razorpay Dashboard.

```sql
select * from public.audit_launch_integrity();
```
* Should stay empty.

## I. Not in Supabase but needed for it to work

* Vercel env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable), `SUPABASE_SECRET_KEY`, the Razorpay
  and Google variables (see `.env.example`). Redeploy after changing them.
* Razorpay webhook → `https://<your-domain>/api/razorpay-webhook` (see `LAUNCH_READINESS.md`).
* Never paste the secret key, the database password or Razorpay secrets into the browser, GitHub, chat or e-mail.
  If one leaks: Project Settings → API Keys → create a new secret key, update Vercel, then delete the old one.
