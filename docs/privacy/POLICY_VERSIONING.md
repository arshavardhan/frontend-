# Policy versioning, notice and re-consent

- Texts live in `src/legal/documents.ts`; every document has `version` and `effectiveDate`. Database rows in `public.policy_documents` (slug, version, effective date, SHA-256 of the published text, change class, `requires_acceptance`) are the record of what was in force; rows are never updated or deleted, so history is preserved.
- Acceptances (`policy_acceptances`) and purpose consents (`consent_records`) are append-only and reference the version.

## Classifying a change

| Change class | Examples | Effect |
| --- | --- | --- |
| `editorial` | Typos, formatting, clearer wording with same meaning, updated contact details | Publish; no re-acceptance. Mention in the next quarterly notice. |
| `material` | New obligations on users, new data categories, new recipients, longer retention, changes to rights/appeals | Notify in advance; users must accept before posting (enforced by `messages_privacy_gate`); reading stays available. |
| `new_purpose` | Using data for a purpose not covered by existing consent (e.g. analytics, AI features) | Requires a **new consent purpose** (`consent_purposes`), opt-in, off by default. Never bundled into Terms. |

## Publishing a version

1. Counsel approves the final text. Set `POLICY_PUBLICATION.legallyReviewed = true` (with reviewer/date) and the document's `version` / `effectiveDate`.
2. Compute hashes with `node scripts/policy-hashes.mjs` (SHA-256 of slug, version, title and sections).
3. As a user with `manage_policies`: `select public.publish_policy_version('terms','1.1.0','<effective date ≥ today>','<sha256>','material','First reviewed version','<counsel review reference>');` — a non-draft version is refused without a review reference and an effective date; drafts can never have one. Rows are immutable once inserted.
4. Deploy the frontend with the same version string (the `legalPolicies` test checks the seed for drafts; update it for each release).

Draft rows (1.0.0-draft from migration 0008, 1.1.0-draft from 0010) are never in force; onboarding (`assert_onboarding_allowed`) refuses with `policies_not_in_effect` until reviewed versions are effective. The Privacy Policy is **acknowledged**, Terms and Guidelines are **accepted**; only material Terms/Guidelines changes block posting.
