# Security incident and personal-data breach runbook

Applies to anything that may compromise confidentiality, integrity or availability of Teklozy systems or personal data (leaked keys, unauthorised access, data exposure via misconfigured RLS/storage, account takeover waves, malware in uploads, provider incidents).

**Nothing in this runbook is automated.** Regulatory reports and user notices are sent only by the named roles after the assessment below.

## Roles (fill in before launch)

| Role | Person | Backup |
| --- | --- | --- |
| Incident lead | _to confirm_ | _to confirm_ |
| CERT-In point of contact (Directions para iii) | _to confirm_ | |
| Privacy officer (DPDP / users) | _to confirm_ | |
| Legal counsel | _to confirm_ | |

## Timeline

| Clock | Action |
| --- | --- |
| T0 | Anyone who notices: post in the incident channel, page the incident lead. Note the time you **noticed**. |
| ≤ 1 h | Lead triages severity; contains (rotate keys via Supabase dashboard, revoke sessions, disable the affected RPC/policy with a migration, pause Edge Functions). Preserve evidence (export relevant logs; do not delete). |
| ≤ 6 h from noticing | **CERT-In**: if the incident is of a type in Annexure I of the 28 Apr 2022 Directions (e.g. compromise of systems, unauthorised access to IT systems/data, data breach, data leak, attacks on servers/applications, malicious code, identity theft/spoofing), the PoC reports to CERT-In (incident@cert-in.org.in / portal, per the current CERT-In reporting format). Partial information is acceptable; update later. |
| Without delay | **Affected users** (DPDP Rules r.7(1), from ≈13 May 2027; good practice now): plain-language description, likely consequences, mitigation, what they should do, contact. Draft from the template below; privacy officer + counsel approve. |
| ≤ 72 h | **Data Protection Board** (DPDP Rules r.7(2), from ≈13 May 2027): detailed report with facts, cause, mitigation, findings about the person responsible, remedial measures, user notifications. Counsel approves. |
| After | Post-incident review within 14 days; fix root cause; add a test; update this runbook. |

## Assessment checklist

- What data, whose, how many people, which tables/buckets (use `docs/privacy/DATA_INVENTORY.md`).
- Was it accessed or only exposed? Check Supabase API logs, `sensitive_access_log`, storage logs.
- Ongoing? Contained?
- Are children's data, résumés, DMs, grievance files or parental-consent records involved (higher harm)?
- Provider-side? Get the provider's incident statement (Supabase / Vercel status & support).

## User notice template

> Subject: Security incident affecting your Teklozy account
> On {date} we discovered {what happened}. The information involved was {data}. {What we have done}. We recommend you {steps, e.g. change your password, watch for phishing}. If you have questions, contact {privacy contact}. Reference {INC-…}.

## Logs and time

CERT-In requires ICT logs for 180 days within Indian jurisdiction and clocks synced to NIC/NPL-traceable NTP. Teklozy runs on managed services; provider log retention and region must be confirmed (see legal matrix §E). Application audit logs in Postgres use database time (UTC).
