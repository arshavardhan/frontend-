# Teklozy — what you need to do before launch

Everything in the code is done and tested locally. What is left needs **your accounts, your decisions or your
legal/tax advisers**. Work top to bottom; each step says where to click, what to type and which file to edit.
Tick the boxes as you go.

> Nothing here is pushed or deployed yet. Your code is on branch `release/clubs-auth-privacy`
> (run `setup-release-branch.ps1` in the project folder if you have not yet).

---

## 0. Decisions already made (no action, recorded in the code)

- [x] Hackathon fee **₹150 per participant, inclusive of all applicable taxes**.
- [x] Fee is **non-refundable** (only duplicate or wrong-amount payments are returned).
- [x] **Only the team leader** signs up and pays for the whole team; teammates need no account.
- [x] About 100 teams expected; **more are accepted** (no hard cap; capacity counted in teams).
- [x] Leader must read and accept the **Hackathon Terms** (`/#hackathon-terms`) and tick "non-refundable" before paying.
- [x] Community chat, DMs, channels, presence and attachments are **off** for this release.

## 1. Decisions still open (please answer; I can update the code)

- [ ] **Tax:** ask your CA whether Teklozy must charge/pay GST on the fee. GST is not added on top, so students
      always pay ₹150 each; if GST applies, it comes out of the ₹150. If the CA wants the wording changed, edit
      `tax_note` (step 5.4) and `src/lib/hackathonTerms.ts`.
- [x] **If Teklozy cancels or postpones the hackathon** — *drafted in Hackathon Terms v2 (please confirm)*:
      cancelled → full refund to every paid team; postponed or moved online → registration carries over, and a team
      that cannot take part can ask for a full refund within 7 days of the announcement. If you want a different
      rule, edit section 4 of `src/lib/hackathonTerms.ts`, bump `HACKATHON_TERMS_VERSION`, and add a migration that
      sets the same `terms_version` (see `backend/supabase/migrations/202612010001_hackathon_terms_v2.sql`).
      If you ever cancel: enable refunds for that run (`refunds_enabled = true`) and refund from the admin page.
- [ ] **Age rule for club applications:** adults only (18+), or also under-18s with verified parental consent?
- [ ] **Which public e-mail is real:** `hello@teklozy.com` (footer) or `contact@teklozy.com` (contact form)?
- [ ] **Club page numbers** ("127+ active members", per-club member counts): confirm or remove in
      `src/components/clubs/ClubsLandingView.tsx`.

## 2. Supabase (new account → database, login, backend)

1. [ ] Create an account at https://supabase.com and a **new project** (pick the region closest to your students,
       for example Mumbai). Save the **database password** in a password manager.
2. [ ] Project Settings → **API**: copy the **Project URL** and the **anon / publishable key**
       (these two are safe in the website). Never copy the `service_role` key anywhere.
3. [ ] **Apply the database migrations**: Supabase CLI (recommended)
       ```bash
       npm i -g supabase
       supabase login
       cd backend
       supabase init            # only if backend/supabase/config.toml does not exist; answer No to overwrites
       supabase link --project-ref <your-project-ref>
       supabase db push         # applies backend/supabase/migrations in order
       ```
       Or paste each file in `backend/supabase/migrations/` into **SQL Editor** in filename order.
4. [ ] Authentication → **URL Configuration**
       - Site URL: `https://<your-domain>`
       - Redirect URLs: `https://<your-domain>/login` and `http://localhost:5173/**`
5. [ ] Authentication → Sign In / Providers → **Email**: keep *Confirm email* **on**, *Allow new users to sign up* **on**.
6. [ ] Authentication → **SMTP Settings**: add your own e-mail sender (the built-in one is heavily rate-limited).
7. [ ] Make yourself staff: sign up on the website once, then in SQL Editor:
       ```sql
       update public.profiles set role = 'management' where id = (select id from auth.users where email = 'YOU@example.com');
       insert into public.platform_user_permissions (user_id, permission, granted_by)
       select id, p, id from auth.users, unnest(array['manage_policies','privacy_officer']) p where email = 'YOU@example.com';
       ```
8. [ ] **Edge Functions** (from the `backend` folder):
       ```bash
       supabase functions deploy hackathon-create-order hackathon-payment-status hackathon-refund
       # called by schedulers / Cashfree (they check x-cron-secret or a signature instead of a user login):
       supabase functions deploy process-privacy-jobs cleanup-attachments cashfree-webhook cashfree-reconcile --no-verify-jwt
       ```
       Do **not** deploy `finalize-attachment` (chat attachments are off).
9. [ ] Edge Function **secrets**: copy `backend/supabase/functions/.env.example` to `backend/supabase/functions/.env`,
       fill it in (Cashfree values come in step 4), then `supabase secrets set --env-file supabase/functions/.env`.
       Never commit `.env`.
10. [ ] Schedules (SQL Editor; replace `<ref>` and the secret):
       ```sql
       create extension if not exists pg_cron;  create extension if not exists pg_net;
       select vault.create_secret('<same value as CRON_SECRET>', 'payments_cron_secret');
       select cron.schedule('process-privacy-jobs', '*/15 * * * *', $$ select net.http_post(
         url := 'https://<ref>.supabase.co/functions/v1/process-privacy-jobs',
         headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name='payments_cron_secret')),
         body := '{}'::jsonb) $$);
       ```
       Schedule `cleanup-attachments` the same way once a day. Add `cashfree-reconcile` every 5 minutes **after**
       Cashfree is set up (docs/payments/PAYMENTS.md, step 7). All three use the same `CRON_SECRET`.

## 3. Google Cloud Console (Google sign-in)

1. [ ] https://console.cloud.google.com → create a project "Teklozy".
2. [ ] **Google Auth Platform** → Branding (app name, logo, support e-mail), Audience (**External**), Data access
       (`openid`, `email`, `profile` only).
3. [ ] **Clients → Create client → Web application**
       - Authorized JavaScript origins: `https://<your-domain>` (and `http://localhost:5173` while testing)
       - Authorized redirect URI: the **Callback URL** shown in Supabase → Authentication → Providers → Google
         (looks like `https://<ref>.supabase.co/auth/v1/callback`)
4. [ ] Copy the **Client ID** and **Client secret** into Supabase → Authentication → Providers → **Google** → Enable.
5. [ ] **Publish** the app (testing mode only allows listed test users).
6. [ ] Test: sign up with Google, cancel once, and sign in with an existing e-mail (see docs/AUTH_SETUP.md).

## 4. Cashfree (payments: sandbox first)

1. [ ] Create a merchant account at https://www.cashfree.com and complete **KYC** (business documents, bank account).
2. [ ] Dashboard → switch to **Test/Sandbox** → Developers → **API Keys**: copy the test **App ID** and **Secret Key**.
3. [ ] Put them in `backend/supabase/functions/.env` (never in the website or git):
       ```
       CASHFREE_ENV=SANDBOX
       CASHFREE_APP_ID=<test app id>
       CASHFREE_SECRET_KEY=<test secret>
       CASHFREE_API_VERSION=2025-01-01
       PAYMENTS_PRODUCTION_ENABLED=false
       APP_URL=https://<your-domain>
       ALLOWED_ORIGINS=https://<your-domain>,http://localhost:5173
       CRON_SECRET=<long random value: openssl rand -hex 32>
       ```
       then `supabase secrets set --env-file supabase/functions/.env`.
4. [ ] Developers → **Webhooks** → add `https://<ref>.supabase.co/functions/v1/cashfree-webhook`
       (Payment Success, Payment Failed, Payment User Dropped; version 2025-01-01).
5. [ ] Ask Cashfree to **whitelist your domain** (required for hosted checkout in production).
6. [ ] Turn on sandbox checkout (SQL Editor):
       ```sql
       update payments.event_config set checkout_enabled = true where event_id = 'teklozy-hackathon-2026';
       ```
7. [ ] Run every test in `docs/payments/SANDBOX_TESTING.md` with test cards/UPI. Write down date and result.
8. [ ] Only after that and with your explicit go-ahead: production keys, `CASHFREE_ENV=PRODUCTION`,
       `PAYMENTS_PRODUCTION_ENABLED=true`,
       `update payments.event_config set environment = 'PRODUCTION' where event_id = 'teklozy-hackathon-2026';`,
       then one small real payment by staff (see docs/payments/CASHFREE_ACTIVATION.md).

## 5. Website hosting (Vercel) and settings

1. [ ] Vercel → your project → Settings → **Environment Variables** (Production and Preview):
       - `VITE_SUPABASE_URL` = Project URL from step 2.2
       - `VITE_SUPABASE_ANON_KEY` = anon key from step 2.2
       - leave `VITE_FEATURE_COMMUNICATION` **unset** (chat stays off)
2. [ ] Add your domain in Vercel and use the same domain everywhere above.
3. [ ] Redeploy after setting the variables.
4. [ ] Payment settings you can change later (SQL Editor):
       ```sql
       update payments.event_config set
         support_email = 'support@<your-domain>',      -- shown to payers; optional
         tax_note = 'The fee is ₹150 per participant, inclusive of all applicable taxes, and is non-refundable.'
       where event_id = 'teklozy-hackathon-2026';
       ```

## 6. Legal and privacy (needed before students can apply to clubs)

Club applications are **blocked by the database** until steps 6.2–6.4 are done (on purpose).

1. [ ] Fill in **`src/legal/operator.ts`**: legal entity name, registration number, registered address, privacy e-mail,
       support e-mail, Grievance Officer (name, designation, e-mail, address), privacy contact person, database region,
       hosting region, e-mail provider, backup retention, governing law, CERT-In contact.
2. [ ] Lawyer reviews the drafts in `src/legal/documents.ts` (Terms, Privacy, Cookies, Grievance, Children,
       Privacy Rights) and `src/lib/hackathonTerms.ts`.
3. [ ] Publish the reviewed versions: in `src/legal/documents.ts` change `VERSION` from `'1.2.1-draft'` to e.g.
       `'1.2.1'`, set `POLICY_PUBLICATION.legallyReviewed = true`, run `node scripts/policy-hashes.mjs`, then for each
       policy, signed in as a `manage_policies` user (SQL Editor snippet below):
       ```sql
       begin;
       select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email='YOU@example.com'), 'role','authenticated')::text, true);
       select public.publish_policy_version('terms', '1.2.1', current_date, '<sha256 from the script>', 'material',
              'First reviewed version', '<lawyer review reference>');
       -- repeat for 'privacy' and the other policies
       commit;
       ```
       Update `test/legalPolicies.test.mjs` (it currently expects drafts).
4. [ ] Set the **age rule** (same snippet style, then):
       ```sql
       select public.set_eligibility_policy('adults_only', 18, 'Board decision <date/reference>');
       ```
5. [ ] Approve retention periods in `docs/privacy/RETENTION_SCHEDULE.md` (`approve_retention_policy`).
6. [ ] Read `docs/privacy/OPERATOR_REQUEST.md` for the remaining operator items (CERT-In, named officers).

## 7. Final checks before going live

- [ ] `npm ci && npm test && npm run lint && npm run build` pass.
- [ ] `cd backend/supabase/tests && npm ci && npm test` pass (run as a normal user).
- [ ] On the live site: sign up → verify e-mail → apply to a club → staff approves → member card shows
      "1 of 2 club places used" → apply to a 2nd club → 3rd club is refused.
- [ ] Hackathon: register a team → accept terms → (sandbox) pay with a test UPI → page shows
      "Payment verified — registration confirmed"; staff view at `/#hackathon-admin-payments` shows it.
- [ ] Before Cashfree is set up, the hackathon page says: "Your details are saved. Payment is not available yet.
      Your place is not confirmed."

## Files you may need to edit (summary)

| File | What to add |
|---|---|
| `src/legal/operator.ts` | Your company, contact, Grievance Officer and hosting details (step 6.1) |
| `src/legal/documents.ts` | Final policy version after legal review (step 6.3) |
| `src/lib/hackathonTerms.ts` | Hackathon Terms (v2). Confirm the cancellation/postponement rule; bump the version and add a matching `terms_version` migration if any text changes |
| `backend/supabase/functions/.env` (do not commit) | Cashfree keys, APP_URL, ALLOWED_ORIGINS, CRON_SECRET (steps 2.9, 4.3) |
| Vercel environment variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (step 5.1) |
| `src/components/clubs/ClubsLandingView.tsx` | Real member numbers, or remove them (step 1) |

More detail: `docs/RELEASE_DECISIONS.md`, `docs/AUTH_SETUP.md`, `docs/payments/CASHFREE_ACTIVATION.md`,
`docs/payments/EDGE_CASES.md`, `docs/payments/SANDBOX_TESTING.md`.
