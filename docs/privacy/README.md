# Privacy, terms, community safety and Indian regulatory readiness

Branch: `privacy-compliance` (built on `clubs-communication`).

> **Nothing here certifies legal compliance.** The policies are drafts awaiting Indian legal review, several operator details and business decisions are missing, and some obligations depend on external configuration. Obtain Indian legal review of the final policies and the applicability assessment before public launch.

## Documents

| File | Contents |
| --- | --- |
| `LEGAL_APPLICABILITY.md` | Official sources with dates; role assessment; requirement → provision → effective date → control → remaining action |
| `DATA_INVENTORY.md` | Every personal-data item: purpose, required/optional, source/recipients, visibility, basis, store, retention, owner |
| `RETENTION_SCHEDULE.md` | Category-specific retention and how the purge job is approved and run |
| `POLICY_VERSIONING.md` | Version numbers, change classes, notice vs. re-consent |
| `MISSING_OPERATOR_DETAILS.md` | Details and decisions only the operator can supply |
| `COUNSEL_QUESTIONS.md` | Questions for Indian counsel |
| `runbooks/` | Incident & CERT-In, grievance handling, CSAM/NCII, lawful requests, backup/restore, privacy jobs, access control |

## Status by item

Legend: **Drafted** = text written · **Implemented** = code exists · **Tested** = automated tests pass locally against PostgreSQL 17 with Supabase stand-ins (not a live Supabase project) · **External** = requires configuration outside the repo · **Legal review** = reviewed by counsel.

| Item | Drafted | Implemented | Tested | External | Legal review |
| --- | --- | --- | --- | --- | --- |
| Terms, Privacy Policy, Community Guidelines, Cookie notice, Grievance page, Privacy Rights, Young-users notice (`#terms` … `#children`) | ✅ | ✅ pages, footer links, print, responsive | ✅ static checks (`test/legalPolicies.test.mjs`) | Fill operator details | ❌ |
| Versioned policy acceptance, material-change re-acceptance gate | — | ✅ `policy_documents`, `policy_acceptances`, `messages_privacy_gate`, `PolicyGate` banner | ✅ | Publish reviewed versions | ❌ |
| Purpose consents (separate from Terms, none pre-ticked, marketing separate, withdrawal) | — | ✅ `consent_records`, Privacy Center toggles, application & username flows | ✅ | — | ❌ |
| Layered notices before application, résumé and event data | ✅ | ✅ | ✅ (consent-order test) | — | ❌ |
| Résumé optional, consent before upload, audited reviewer access | — | ✅ `authorize_resume_access`, admin "View Resume" on click | ✅ | — | — |
| Eligibility / age policy (configurable, defaults to paused) | — | ✅ `platform_settings`, `age_declarations`, gates on applications/usernames | ✅ | **Decision needed** | ❌ |
| Verified parental consent (no documents) & minor safeguards | — | ✅ `parental_consents`, officer verification, no DMs/marketing for minors | ✅ | Verification process | ❌ |
| Privacy Center: access/export, correction, consents, requests & tracking, nominee, deletion | — | ✅ `#privacy-center` | ✅ DB; UI build/lint | — | ❌ |
| Account erasure (cooling-off, all records, storage + auth, shared history, username hold, legal holds) | ✅ | ✅ `perform_account_erasure`, `run_due_erasures`, `process-privacy-jobs` | ✅ DB; Edge Function not executed | Deploy + schedule | ❌ |
| Restore re-application | ✅ runbook | ✅ `erasure_ledger`, `reapply_erasures_after_restore` | ✅ simulated | **Restore test not performed** | — |
| Retention schedule + automated purge (approved categories only, dry run, holds respected) | ✅ | ✅ `retention_policies`, `run_retention`, `retention_runs` | ✅ | **Approve periods**, schedule job | ❌ |
| Grievance intake (users and non-users), reference, status lookup, category deadlines | ✅ | ✅ `#grievance`, `submit_grievance`, `get_grievance_status` | ✅ | Appoint Grievance Officer | ❌ |
| Restricted case management, human decisions, audit trail, auto-quarantine (NCII/CSAM) | ✅ runbook | ✅ `#grievance-desk`, `grievance_cases`/events, `sensitive_access_log` | ✅ | Staffing | ❌ |
| Lawful orders, evidence preservation, disclosures | ✅ runbook | ✅ `legal_holds`, `lawful_order` category | ✅ holds | Authorised signatory | ❌ |
| Incident response, CERT-In 6 h, breach notices | ✅ runbook | — (deliberately manual) | — | **PoC, log retention, NTP statements** | ❌ |
| Quarterly rules notice | — | ✅ delivery tracking + banner | ✅ (status flag) | E-mail channel (optional) | ❌ |
| Self-hosted fonts (no Google Fonts request) | — | ✅ | ✅ | — | — |
| Event registrations no longer stored in browser; server errors surfaced | — | ✅ | ✅ static | — | — |
| Client metrics without user id | — | ✅ | ✅ | — | — |
| Access control (new least-privilege permissions) | ✅ runbook | ✅ `handle_grievances`, `privacy_officer`, `manage_policies` | ✅ | Grant to named people; MFA | — |

## Tests

```bash
cd backend/supabase/tests && npm test      # 75 database tests (21 privacy)
cd ../../.. && npm test                     # 48 frontend/static tests
```

## Known limitations

- The Edge Function `process-privacy-jobs` has not been run against a real project (no deployment was made).
- In-app message reports (`report_message`) remain the community moderation path; only reports filed through the Grievance page get statutory timers and auto-quarantine. Moderators should convert urgent in-app reports into grievance cases (see grievance runbook).
- Acknowledgements are shown on screen; no e-mail is sent until an e-mail provider is configured.
- The Privacy Policy describes provider processing locations as "to be confirmed" until the operator checks the project settings.
