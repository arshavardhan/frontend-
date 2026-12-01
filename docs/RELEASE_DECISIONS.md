# Open decisions and external dependencies (release 2026-12)

Step-by-step owner checklist: [`../LAUNCH_TODO.md`](../LAUNCH_TODO.md).

This is the single list of things the code **cannot** decide or verify. Nothing below has been invented in the
product. Until each item is resolved, the related flow stays unavailable or shows a visible
"[to be confirmed]" marker. Operator, legal and privacy details are expanded in
[`docs/privacy/OPERATOR_REQUEST.md`](privacy/OPERATOR_REQUEST.md).

## Blocks students from applying to clubs

| # | Decision / dependency | Effect today | Where it is set |
|---|---|---|---|
| 1 | **Legal review and publication of Terms of Use and Privacy Policy.** Drafts `1.2.1-draft` are never in force (1.2.1 adds the Terms of Use "Paid events" section). | `submit_club_application` refuses with `policies_not_in_effect` | `publish_policy_version(...)` with a review reference (docs/privacy/POLICY_VERSIONING.md) |
| 2 | **Approved age-eligibility policy**: adults only, or minors with verified parental consent (procedure + floor age) | Refuses with `eligibility_policy_not_configured` | `set_eligibility_policy(...)` |
| 3 | Staff who review applications (`profiles.role = 'management'` or club owners) | Nobody can approve | SQL by the owner (docs/privacy/runbooks/ACCESS_CONTROL.md) |

## Hackathon payments (checkout stays off until all are set)

| # | Decision | Column in `payments.event_config` |
|---|---|---|
| 4 | ~~Capacity unit~~ **Decided 29 Nov:** teams; ~100 expected, more accepted | `capacity_unit = teams` |
| 5 | ~~Refund policy~~ **Decided:** non-refundable (duplicate/wrong-amount payments returned). Event cancelled by Teklozy → full refund; postponed → carries over, refund on request within 7 days (drafted, owner to confirm) | `/#hackathon-terms`, `terms_version = hackathon-2026-v2` |
| 6 | ~~Tax wording~~ **Decided:** ₹150 inclusive of all applicable taxes. Still open: GST liability (ask your CA) | `tax_note` |
| 7 | ~~Over capacity~~ **Decided:** `admit` (all paid teams confirmed) | `over_capacity_action` |
| 8 | Support address for payment questions (optional; pages point to the Contact form meanwhile) | `support_email` |
| 9 | How long payment records are kept after account erasure (personal data is already stripped) | retention schedule |
| 10 | Whether hackathon registration should require the same age/policy steps as club applications (today: sign-in + Hackathon Terms) | product decision |
| 11 | Cashfree merchant account, KYC activation, sandbox and production keys, domain approval | see [payments/CASHFREE_ACTIVATION.md](payments/CASHFREE_ACTIVATION.md) |

Fee (₹150 per participant), INR, team size 2–4, deadline 12 Dec 2026 23:59 IST and capacity 250 come from the existing
event page and FAQ and are already configured.

## Authentication

| # | Dependency |
|---|---|
| 12 | Google OAuth client (Google Cloud) and Supabase provider configuration (docs/AUTH_SETUP.md). Google sign-in is **not verified end to end**. |
| 13 | Supabase Site URL / Redirect URLs for the production domain; custom SMTP sender for verification and reset e-mails |
| 14 | Whether mentor (`teacher`) accounts are needed and who assigns them (sign-up can no longer self-assign it). Accounts that self-assigned it before can be listed with `audit_self_assigned_roles()`. |

## Content and operator facts

| # | Item |
|---|---|
| 15 | Operator legal name, registration, address, Grievance Officer, privacy contact, CERT-In contact (`src/legal/operator.ts`) |
| 16 | Which public address is current: `hello@teklozy.com` (footer) vs `contact@teklozy.com` (contact modal). Neither is used as a support channel until confirmed. |
| 17 | Club page statistics ("127+ active members", per-club member counts) come from the clubs redesign and are not backed by data in the repository. Confirm or replace them with live counts. |
| 18 | Retention approvals (`approve_retention_policy`) — automated cleanup stays in dry-run until approved |

## Infrastructure and authorisation

| # | Item |
|---|---|
| 19 | Production Supabase project ref and region, Vercel project/region, backup/PITR plan |
| 20 | Authorisation to apply migrations `202611280001`…`202612010002` to staging, then production |
| 21 | Schedules: `process-privacy-jobs` (privacy/erasure/retention), `cleanup-attachments` (storage hygiene), `cashfree-reconcile` (only once Cashfree is configured) |
| 22 | When to re-enable communication (chat, DMs, presence, channels, attachments, announcement feed): moderation staffing, Realtime budget, attachment scanning, community policy review |
