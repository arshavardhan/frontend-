# Authentication setup (Supabase Auth + Google)

Teklozy uses Supabase Auth through the official `@supabase/supabase-js` client, which is the **single session
owner** (`src/lib/supabase.ts`). No other module reads or stores tokens.

Status at the time of writing: e-mail/password sign-up, verification, login, logout, password recovery and
session refresh are implemented and covered by unit/database tests. **Google sign-in code is implemented but has
not been verified end to end**, because no Google OAuth client exists yet for this project.

## What the code does

| Flow | Behaviour |
|---|---|
| Sign up (`/#signup` or "Sign up (students)" tab) | `auth.signUp` with `emailRedirectTo = <origin>/login`. With confirmation on, no session is issued; the page says "check your e-mail" and offers "Resend verification e-mail" (`auth.resend`). |
| Profile creation | Database trigger `handle_new_user` (migration `202611300003`) always creates a **student** profile. Sign-up metadata such as `requested_role` is ignored. Mentor and management roles are assigned only by staff. |
| Log in | `signInWithPassword`; "Remember me" stores the session in localStorage, otherwise sessionStorage. "Email not confirmed" shows a resend link. |
| Google / GitHub | `await auth.signInWithOAuth({ provider, options: { redirectTo: <origin>/login } })`. Errors (provider disabled, misconfiguration) are shown; the button is disabled while redirecting. |
| OAuth callback | supabase-js reads the tokens from the URL (`detectSessionInUrl`). Provider errors in the callback (`error=access_denied` when the user cancels, `otp_expired` for old e-mail links) are shown on the login page. |
| Return after login | Pages store an **allow-listed** internal route (`src/lib/returnTo.ts`: clubs, hackathon, payment status, Privacy Center, grievance pages); anything else goes home. |
| Session refresh / expiry | `autoRefreshToken`; if refresh fails, supabase-js emits `SIGNED_OUT` and the header switches back to "Log in". Server calls re-check the JWT. |
| Log out | Header "Sign out" (`auth.signOut`, falls back to local sign-out if offline). |
| Password recovery | `resetPasswordForEmail` with `redirectTo = <origin>/login`; the recovery link opens the "New password" form. |
| Onboarding | Applying to a club walks the student through date of birth (age policy), Terms acceptance, Privacy Policy acknowledgement and the separate `club_application` consent. The database enforces each step. |

## Supabase Dashboard (project owner)

1. **Authentication → URL Configuration**
   * The Site URL is used as the default redirect when code doesn't pass `redirectTo`, and Supabase calls it critical for email confirmations and password resets, so set it to the production origin (e.g. `https://teklozy.example`).
   * **Redirect URLs**: any URL passed as `redirectTo` must match an entry in this list. Add:
     * `https://<production-domain>/login`
     * `http://localhost:5173/**` (local Vite dev; remove later if you prefer)
     * `https://*-<vercel-team-or-account-slug>.vercel.app/**` for Vercel previews, if used. Supabase recommends `**` patterns for local and preview URLs, but an exact path for the production URL.
2. **Authentication → Sign In / Providers → Email**: keep **Confirm email** on. Keep "Allow new users to sign up" on (students self-register).
3. **E-mail templates** (Confirm signup, Reset password): when you use `redirectTo`, Supabase says to replace `{{ .SiteURL }}` with `{{ .RedirectTo }}` in the templates. Configure a custom SMTP sender before launch; the default sender is rate-limited.

## Google Cloud (project owner)

1. In Google Cloud, create (or choose) a project, then open **Google Auth Platform** and configure **Audience** (who can sign in), **Data Access (Scopes)** and **Branding**.
2. **Scopes**: add `openid` manually; `userinfo.email` and `userinfo.profile` are included by default. Do not add sensitive or restricted scopes: they can trigger a lengthy Google verification.
3. **Branding** (recommended): add the Teklozy logo and app name. Supabase suggests a custom domain such as `auth.example.com`, so users don't see `<project-id>.supabase.co` on the consent screen. Brand verification is not instant and may take a few business days.
4. **Clients → Create client → Web application**:
   * **Authorized JavaScript origins**: `https://<production-domain>`, plus `http://localhost:5173` while developing; remove the localhost entry before production.
   * **Authorized redirect URIs**: the Supabase callback URL, copied from the Google provider page in the Supabase Dashboard (it has the form `https://<project-ref>.supabase.co/auth/v1/callback`). For a local Supabase stack the callback is `http://127.0.0.1:54321/auth/v1/callback`.
   * Create, then copy the **Client ID** and **Client Secret**.
5. In the Supabase Dashboard, open **Authentication → Providers → Google**, paste the Client ID and Client Secret, and enable the provider.

The Client Secret goes only into the Supabase Dashboard. It must never go into `.env`, `VITE_` variables or the repository.

## Manual end-to-end checks (cannot be automated here)

1. Sign up with a real address → verification e-mail arrives → link opens `/login` signed in → profile role is `student`.
2. Log out → log in → "Remember me" off keeps the session only for the tab.
3. Forgot password → e-mail → new password works; the old one does not.
4. Google: new Google account → student profile created with name; existing e-mail account + Google with the same verified e-mail → Supabase links the identities (default behaviour; check **Authentication → Users**).
5. Google: press **Cancel** on the consent screen → back on the login page with "Sign-in was cancelled".
6. Open `/#clubs`, click Apply while signed out → sign in → you return to the clubs page.
7. Leave a tab open past the access-token lifetime → actions still work (token refreshed) or the header shows "Log in".

Sources: https://supabase.com/docs/guides/auth/social-login/auth-google ,
https://supabase.com/docs/guides/auth/redirect-urls
