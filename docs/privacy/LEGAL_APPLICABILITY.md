# Indian legal applicability matrix

> **Status: working assessment for counsel — not legal advice and not a compliance certification.**
> Prepared 28 Nov 2026 from official texts available on that date; grievance deadlines re-verified the same day against MeitY's consolidated text — see `GRIEVANCE_DEADLINES.md`, which supersedes the deadline rows below where they differ. Every row must be confirmed by Indian counsel before public launch (see `COUNSEL_QUESTIONS.md`).

## Sources consulted (official)

| Ref | Instrument | Notes |
| --- | --- | --- |
| S1 | Digital Personal Data Protection Act, 2023 (No. 22 of 2023) | Commencement by notification G.S.R. 843(E), 13 Nov 2025 |
| S2 | DPDP Act commencement notification G.S.R. 843(E), 13 Nov 2025 | ss.1(2), 2, 18–26, 35, 38–43, 44(1),(3) in force on publication; s.6(9) and s.27(1)(d) one year later; ss.3–5, 6(1)–(8),(10), 7–17, 27 (rest), 28–34, 36, 37, 44(2) eighteen months later (≈13 May 2027) |
| S3 | Digital Personal Data Protection Rules, 2025, G.S.R. 846(E), 13 Nov 2025 (PIB release 14 Nov 2025); corrigendum G.S.R. 892(E), 10 Dec 2025 | Rules 1, 2, 17–21 immediately; Rule 4 after one year; Rules 3, 5–16, 22, 23 after eighteen months |
| S4 | DPDP (Removal of Difficulties) Order, 2026, S.O. 5458(E) dated 5 Oct 2026 (published 6 Oct 2026) | Textual corrections to s.9(1) and s.10(2)(c)(ii); **no change to commencement dates** |
| S5 | Information Technology Act, 2000 (ss.43A, 67B, 69, 69A, 70B, 79) | s.43A remains until DPDP s.44(2) commences |
| S6 | IT (Reasonable security practices and procedures and sensitive personal data or information) Rules, 2011 ("SPDI Rules") | Apply until DPDP s.44(2) commences (≈13 May 2027) |
| S7 | IT (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 — MeitY consolidated text "updated as on 10.02.2026": https://www.meity.gov.in/static/uploads/2026/03/824844a3b380467666137d39149ac47e.pdf | Includes G.S.R. 775(E) (22 Oct 2025, in force 15 Nov 2025) and G.S.R. 120(E) (10 Feb 2026, in force 20 Feb 2026); corrigendum G.S.R. 148(E), 26 Feb 2026 |
| S8 | Draft IT (Intermediary Guidelines) Second Amendment Rules, 2026 (published for comment 30 Mar 2026; comments to 29 Apr 2026) | **Notification status not confirmed.** Text with blank G.S.R. number appears in the consolidated PDF (rule 3(4), "without prejudice" qualifier) |
| S9 | CERT-In Directions under s.70B(6), 28 Apr 2022: https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf ; CERT-In FAQs 18 May 2022 | In force ≈27 Jun 2022 (60 days) |
| S10 | POCSO Act, 2012 ss.19–21; POCSO Rules, 2020 r.11; Supreme Court, *Just Rights for Children Alliance v. S. Harikrishnan* (23 Sep 2024) | Reporting duty for child sexual abuse material |
| S11 | Supabase Data Residency FAQ (v1, 6 Oct 2026), Supabase DPA cl. 6.1, Subprocessor list (updated 12 Oct 2026) | Provider documents, **not** a guarantee; used only to describe limits |

Reported proposals to shorten DPDP timelines were **not** found in any notification as of this date and are not relied on.

## Role assessment

| Question | Working view | Basis | Remaining action |
| --- | --- | --- | --- |
| Is the Teklozy operator a **Data Fiduciary**? | Yes — it decides purposes and means for account, application, event and community data. | S1 s.2(i) | Counsel to confirm; identify the legal entity (`OPERATOR_REQUEST.md`). |
| **Significant Data Fiduciary**? | No — only by Government notification under s.10; none naming Teklozy. | S1 s.10 | Monitor. |
| Is Teklozy an **intermediary**? | Likely yes for user-generated community content (it stores and transmits members' messages and files). Not for its own marketing content. | S5 s.2(1)(w), s.79 | Counsel to confirm. |
| **Social media intermediary** (r.2(1)(w))? | Arguable: the community "enables online interaction" between members, but it is an adjunct to a club/education service. Treated conservatively: SMI duties implemented where cheap (grievance timelines, periodic notices, 180-day preservation). | S7 r.2(1)(w) | **Counsel determination** (`COUNSEL_QUESTIONS.md` Q2). |
| **Significant** social media intermediary (SSMI)? | No — the threshold notified by MeitY (S.O. 942(E), 25 Feb 2021) is 50 lakh registered users in India (counsel to confirm current figure); Teklozy is far below. SSMI duties (r.4: CCO, nodal officer, resident grievance officer, monthly reports, r.4(1A) synthetic-content declarations) are **not assumed**. | S7 r.2(1)(v), r.4 | Re-assess if user numbers approach the threshold. |
| Provider of resources enabling **synthetic content** creation (r.3(3))? | No — Teklozy offers no generative tools. Only the general prohibition on deceptive synthetic content (r.3(1)(b)) applies. | S7 r.3(3) | Re-assess if AI features are added. |
| "Service provider / body corporate" for **CERT-In** Directions? | Yes — applies broadly to body corporates and intermediaries. | S9 | Designate PoC; see CERT-In section. |

## Requirement matrix

Legend — **Status column**: `Launch` = effective now; `Later (date)` = commences later; `Recommended` = good practice / readiness; `Counsel` = applicability needs counsel's determination.
**Control column** refers to code (migration `202611280008`, UI) or docs; **Remaining** lists what is not done.

### A. Notices, consent and policy publication

| Requirement | Source & provision | Effective | Status | Implemented control | Remaining |
| --- | --- | --- | --- | --- | --- |
| Publish privacy policy, rules, user agreement (English or Eighth-Schedule language) | S7 r.3(1)(a) | In force | Launch | Policy pages `#terms`, `#privacy`, `#community-guidelines`, `#cookies`, `#grievance`, `#privacy-rights`, `#children`; footer links | Legal review; fill placeholders; publish final hashes via `publish_policy_version` |
| Inform users of rules at least once every three months | S7 r.3(1)(c) as amended by G.S.R. 120(E) | 20 Feb 2026 | Launch (if intermediary) | `user_notice_deliveries`, `get_my_policy_status().periodic_notice_due`, community banner `PolicyGate` | Also send by e-mail once a provider is configured (operator decision) |
| SPDI privacy policy; consent in writing for SPDI; purpose limitation; withdrawal | S6 r.4, r.5 | In force until ≈13 May 2027 | Launch | Purpose-specific `consent_records`; withdrawal in Privacy Center; résumé optional | Counsel: does any collected item count as SPDI (passwords are handled by Supabase Auth)? |
| Notice before consent: itemised data, purposes, how to withdraw, how to complain to Board | S1 s.5; S3 r.3 | ≈13 May 2027 | Later | Layered notices in application modal, username setup, event form; Privacy Policy table | Add Data Protection Board complaint link once Board portal is live |
| Consent: free, specific, informed, unconditional, unambiguous; only necessary data; withdrawal as easy | S1 s.6(1),(4) | ≈13 May 2027 | Later (built now) | Separate Terms acceptance vs purpose consents; nothing pre-ticked; marketing separate; withdrawal toggle | Counsel review of wording |
| Consent records / evidence | S1 s.6(10) | ≈13 May 2027 | Later (built now) | Append-only `consent_records` (user, purpose, action, notice version, source, timestamp); no IP/UA/fingerprint | — |
| Consent Managers | S1 s.6(7)–(9); S3 r.4 | s.6(9) ≈13 Nov 2026; r.4 ≈13 Nov 2026 | Not applicable unless Teklozy integrates one | None | Counsel to confirm no obligation to support |

### B. Children

| Requirement | Source | Effective | Status | Control | Remaining |
| --- | --- | --- | --- | --- | --- |
| Verifiable parental consent for under-18s; no tracking/behavioural monitoring/targeted ads | S1 s.9; S3 r.10 | ≈13 May 2027 | Later — but eligibility decision needed **before launch** | `platform_settings.eligibility` defaults to `not_configured` (blocks new applications/usernames); `adults_only` or `minors_with_verified_parental_consent`; `parental_consents` verified only by `privacy_officer` with method + reference, no documents; minors: no DMs, no marketing | **Business decision** on age policy; verification process with DigiLocker token or equivalent |
| Educational-institution exemptions | S3 r.12 / Fourth Schedule | ≈13 May 2027 | Counsel | — | Teklozy is not itself an educational institution; counsel to confirm |
| CSAM removal and reporting | S10; S5 s.67B; S7 r.3(2)(a)(i) proviso | In force | Launch | `csam`: statutory 36 h removal-request limit, **internal** 2 h target; auto-quarantine; content never displayed in case view; evidence preserved; runbook | Designate reporting officer; counsel to confirm SJPU/police reporting process and evidence handling |

### C. Rights and grievances

| Requirement | Source | Effective | Status | Control | Remaining |
| --- | --- | --- | --- | --- | --- |
| Grievance Officer name and contact published | S7 r.3(2)(a) | In force | Launch | Placeholders on `#grievance` (rendered as "to be confirmed", never as links) | **Appoint officer**; fill `src/legal/operator.ts` |
| Acknowledge in 24 h; resolve in 7 days (was 15) | S7 r.3(2)(a)(i) as amended by G.S.R. 120(E) | 20 Feb 2026 | Launch | `grievance_categories` (config), `acknowledge_due_at`/`resolve_due_at`, overdue flags | Staffing roster |
| Removal requests under r.3(1)(b) resolved within 36 h (was 72), except sub-clauses (i), (iv), (xi) | Same, proviso | 20 Feb 2026 | Launch | `harassment`, `doxxing`, `unlawful_content`, `synthetic_media` = 36 h | Counsel to confirm category mapping |
| Content depicting **the complainant** (private area, nudity, sexual act) or impersonating **the complainant** in electronic form incl. morphed images: act within 2 h of complaint (was 24) | S7 r.3(2)(b) | 20 Feb 2026 | Launch | `ncii`, `impersonation` 2 h with attestation; limited auto-quarantine with evidence capture | 2-hour coverage is an operational commitment (staffing) |
| Inform user of right to appeal to GAC (30 days) | S7 r.3A | In force | Launch | Terms §6, Grievance page | — |
| Rights: access, correction, erasure, grievance, nomination | S1 ss.11–14; S3 r.14 | ≈13 May 2027 (90-day outer limit) | Later (built now) | Privacy Center: export, correction, consent, requests, nominee, deletion with cancellation window | Identity verification for off-platform requests (runbook) |
| Publish contact of person answering data questions | S3 r.9, r.3(c) | ≈13 May 2027 | Later | Placeholder `privacyContactName`, `privacyEmail` | Appoint |

### D. Content duties and lawful orders

| Requirement | Source | Effective | Status | Control | Remaining |
| --- | --- | --- | --- | --- | --- |
| Remove/disable on court order or authorised intimation within **3 hours** of actual knowledge (was 36 h) | S7 r.3(1)(d) as amended by G.S.R. 120(E); intimations from officer authorised **by order in writing**, ≥ Joint Secretary (or Director where none), police ≥ DIG specially authorised | 20 Feb 2026 | Launch | `log_lawful_order()`: refuses unverified issuers; clock starts at recorded receipt; 3 h due; legal hold; runbook | On-call; authorised signatory |
| Provide information to authorised agencies within 72 h of the order | S7 r.3(1)(j) | In force | Launch | `information_request` staff category (72 h from receipt); audited, scoped disclosure per runbook | Authorised signatory |
| Preserve removed content and associated records 180 days | S7 r.3(1)(g) | In force | Launch | `message_reports.message_snapshot`, grievance records, retention 180 d (proposed) | Approve retention |
| Retain registration info 180 days after cancellation/withdrawal | S7 r.3(1)(h) | In force | Launch (if intermediary) | `registration_retention` with `purge_after` | Counsel to confirm applicability |
| Second Amendment (r.3(4), "without prejudice" wording) | S8 | **Unconfirmed** | Counsel | None relied on | Confirm notification status and text |

### E. Security, breach and retention

| Requirement | Source | Effective | Status | Control | Remaining |
| --- | --- | --- | --- | --- | --- |
| Reasonable security practices (e.g. IS/ISO/IEC 27001 or approved code) | S6 r.8; S5 s.43A | In force | Launch | RLS everywhere, SECURITY DEFINER RPCs with fixed search_path, private buckets, audited resume/case access, rate limits, no service key in frontend | Documented ISMS; annual audit is a business decision |
| Security safeguards incl. logs retained 1 year | S3 r.6 | ≈13 May 2027 | Later | `sensitive_access_log`, `moderation_actions`, `membership_audit_log` (proposed 1 y) | Provider log retention to be confirmed |
| Breach intimation: Data Principals without delay; Board within 72 h | S1 s.8(6); S3 r.7 | ≈13/14 May 2027 | Later | `INCIDENT_RESPONSE.md` (templates, clocks) | Named owners |
| Erase when purpose served / consent withdrawn; 48-h notice before erasure for inactive users (Third Schedule classes) | S1 s.8(7); S3 r.8, Third Schedule | ≈13 May 2027 | Later / Counsel | Category retention + `run_retention` (approved categories only) | Third Schedule 3-year rule applies to large SMIs (≥2 crore users) — **not applicable** |
| CERT-In: report Annexure-I incidents within 6 h | S9 para (ii) | In force | Launch | `INCIDENT_RESPONSE.md` | **Designate PoC** and register with CERT-In |
| CERT-In: point of contact | S9 para (iii) | In force | Launch | Placeholder `certInPointOfContact` | Designate |
| CERT-In: NTP sync with NIC/NPL or traceable source | S9 para (i) | In force | Counsel / provider | Managed services (Supabase, Vercel) control clocks | Obtain provider statements; counsel on sufficiency |
| CERT-In: ICT logs 180 days rolling, **within Indian jurisdiction** | S9 para (iv); FAQ Q35 (ambiguous on copies) | In force | **Counsel** | Application audit logs in DB (region = placeholder) | Provider log retention is shorter on lower plans; if region is not India, logs are not in India — **gap** pending counsel/plan decision |
| Cross-border transfer restrictions | S1 s.16 (negative list) | ≈13 May 2027; no country notified | Later | Privacy Policy states providers and possible processing outside region; no India-only claim | Monitor notifications |

## Not applicable or not assumed

- SSMI duties (r.4), monthly compliance reports, resident officers.
- Significant Data Fiduciary duties (DPIA, audit, DPO in India).
- Third Schedule 3-year retention (≥2 crore users).
- Synthetic-content labelling for tool providers (r.3(3)).

## Date note

Sources differ by one day on publication of the DPDP notifications (dated 13 Nov 2025; PIB states 14 Nov 2025), so the one-year and eighteen-month dates are given as **13/14 Nov 2026** and **13/14 May 2027**. No amendment changing these dates was found in a search on 28 Nov 2026; the Removal of Difficulties Order (S.O. 5458(E)) changed wording only. Counsel to confirm the exact dates.
