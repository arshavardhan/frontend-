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
2. Compute the hash of the rendered text, e.g. `node -e "const d=require('crypto').createHash('sha256');…"` over `JSON.stringify(doc.sections)`.
3. As a user with `manage_policies`: `select public.publish_policy_version('terms','1.0.0','2027-01-15','<sha256>','initial','First reviewed version');`
4. Deploy the frontend with the same version string (the `legalPolicies` test checks the seed for drafts; update it for each release).

The `-draft` rows seeded by migration 0008 exist so acceptance can be tested before review; users who accepted drafts will be asked to accept the first reviewed version because it is published with change class `initial` (requires acceptance).
