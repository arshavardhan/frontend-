# Consolidated request to the operator (one list)

Everything below was searched for in the repository, the supplied documents and the connected Supabase account on 28 Nov 2026 and **could not be established reliably**. Nothing has been invented; until each item is supplied the product keeps the related flow unavailable or shows a visible "[to be confirmed]" marker.

## What the search found

| Source | Finding |
| --- | --- |
| Repository / site | No legal entity name, registration number or postal address anywhere. Two different public addresses are published: `hello@teklozy.com` (footer) and `contact@teklozy.com` (contact modal). Neither is identified as a privacy or grievance channel, and they conflict, so neither was adopted. |
| Git history | The app was built against Supabase project ref `deiolxdlftpdulnlpero` (from a since-removed `.env.example` value). |
| Connected Supabase account | Contains one project, `mpmiwznpeefbaktwqkto` ("arshavardhan's Project", region `ap-southeast-2` Sydney), **not** the project above. Its database rejected the connector's credentials (`28P01`), it has no Edge Functions and one default branch. It cannot be confirmed as Teklozy's environment, so nothing was read from or written to it. |
| Hosting | `vercel.json` indicates Vercel; no Vercel access is connected, so region and log retention are unverified. |
| Supplied documents | No operator details, appointments, approvals or legal-review findings. |

## Please supply

| # | Item | Needed for | Where it goes | How we will verify |
|---|---|---|---|---|
| 1 | Registered legal name, entity type and registration number (CIN/LLPIN), registered office address in India | Terms, Privacy Policy, Grievance page | `src/legal/operator.ts` | Matches MCA record / incorporation certificate you provide |
| 2 | Which public support address is current (`hello@` vs `contact@`) and a **monitored** privacy inbox | Policies; off-platform rights requests | `operator.ts` (`supportEmail`, `privacyEmail`) | Test message answered from the inbox |
| 3 | **Grievance Officer**: name, designation, e-mail, postal address (IT Rules r.3(2)(a)) | Grievance page (legal requirement if an intermediary) | `operator.ts` | Written appointment |
| 4 | **CERT-In point of contact** (Directions para iii) and the person who files 6-hour reports | Incident runbook | `operator.ts`, `runbooks/INCIDENT_RESPONSE.md` | Written designation; CERT-In registration |
| 5 | Named operational owners: incident lead (+ backup), privacy officer(s), grievance handlers, policy manager | Permissions `privacy_officer`, `handle_grievances`, `manage_policies`; runbooks | `platform_user_permissions` (granted by you via SQL, see ACCESS_CONTROL) | Grants appear in `security_events` |
| 6 | **Launch age policy**: adults only (18+), or admit minors with verified parental consent (and which procedure, and a floor age) | Everything is paused until set (`not_configured`) | `set_eligibility_policy()` by a `manage_policies` holder, with a decision reference | Decision record (board/counsel) |
| 7 | If minors: which verification procedure is approved (DigiLocker virtual token / existing verified adult account) and the approval reference | `approve_verification_procedure()` | DB | Counsel opinion reference |
| 8 | **Infrastructure facts**: the production Supabase project ref and its region; Vercel project and function region; Supabase plan (backup type/retention, PITR); log retention for Supabase API/Auth/Postgres logs and Vercel logs; outbound e-mail provider | Privacy Policy §4/§6, CERT-In log assessment, erasure-ledger retention | `operator.ts` (`databaseRegion`, `hostingRegion`, `backupRetention`, `emailProvider`) | Screenshot/export of project settings, or access for the connector to the correct project |
| 9 | **Retention decisions** for each category in `RETENTION_SCHEDULE.md` (accept or change each proposed period), the 7-day deletion cancellation window and 90-day username-fingerprint hold | Automated cleanup stays off until approved | `approve_retention_policy()` by a privacy officer; `privacy_settings` | Rows show `approved` with approver |
| 10 | **Legal review findings** on the seven drafts and on `LEGAL_APPLICABILITY.md` / `COUNSEL_QUESTIONS.md`; the review reference for each version to publish | Drafts can never be "in force"; onboarding refuses to run until effective versions exist | `publish_policy_version()` with review reference and effective date | Counsel's written sign-off |
| 11 | **Deployment authorization**: whether a staging environment exists (or may be created — Supabase branching is a paid feature), and approval to apply migrations 0008–0010 and deploy `process-privacy-jobs` | Real-service tests and deployment | — | Explicit written go-ahead |
| 12 | Any cost-incurring changes you approve: log drains/retention upgrades to meet CERT-In 180-day logs; India-region hosting if counsel requires it; e-mail provider | CERT-In, notifications | — | Your approval |
