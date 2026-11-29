# Grievance and order deadlines — verified against the notified text

**Source:** MeitY consolidated *Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021*, "updated as on 10.02.2026": https://www.meity.gov.in/static/uploads/2026/03/824844a3b380467666137d39149ac47e.pdf (re-read 28 Nov 2026). Amendments relied on: G.S.R. 794(E) of 28.10.2022; G.S.R. 275(E) of 6.4.2023; G.S.R. 775(E) of 22.10.2025 (w.e.f. 15.11.2025); **G.S.R. 120(E) of 10.02.2026 (in force 20.02.2026)**.

**Platform classification assumed:** *intermediary* (stores and transmits members' messages). Rules 3(1) and 3(2) apply to **every** intermediary; none of the deadlines below depends on social-media-intermediary or significant-SMI status. SSMI duties (r.4) are **not** applied. Whether Teklozy is an intermediary at all is a counsel question (Q2).

Configured in `public.grievance_categories` (migration 0009). `resolve_hours` is the statutory outer limit; `internal_target_hours` is a faster target of our own, never presented as law.

| # | Category (code) | Who may complain / what triggers | Clock starts | Required action | Provision | Escalation & evidence |
|---|---|---|---|---|---|---|
| 1 | Intimate content of the complainant — exposes private area, full/partial nudity, sexual act, **or impersonation in electronic form incl. artificially morphed images of that individual** (`ncii`, `impersonation`) | The individual depicted, or a person on their behalf (UI requires attestation) | Receipt of the complaint | "All reasonable and practicable measures to remove or disable access" within **2 hours** | r.3(2)(b), "two hours" substituted by G.S.R. 120(E) (was 24 h) | Auto-quarantine of the referenced message (signed-in reporter who can see it, attestation, ≤3/day), evidence snapshot first; urgent unassigned > 1 h or past due → auto-escalation + staff alert |
| 2 | Removal request for content under r.3(1)(b) **other than** sub-clauses (i), (iv), (xi) — harassment, privacy-invasive/doxxing, obscene/paedophilic, harmful to children (incl. CSAM), impersonation of *someone else*, deceptive/synthetic content, unlawful content (`harassment`, `doxxing`, `unlawful_content`, `synthetic_media`, `csam`) | Any user or victim | Receipt ("of such reporting") | Act as expeditiously as possible and **resolve within 36 hours** | r.3(2)(a)(i) proviso; "thirty-six hours" by G.S.R. 120(E) (was 72 h); "(xi)" by G.S.R. 275(E) | CSAM: internal target 2 h, content never displayed to handlers, POCSO reporting runbook; evidence preserved before removal |
| 3 | All other complaints incl. r.3(1)(b)(i) (belongs to another), (iv) (patent/trademark/copyright), (xi); account, privacy, appeals (`copyright`, `privacy`, `account`, `parental_request`, `other`) | Any user or person | Receipt | **Acknowledge within 24 hours; resolve within 7 days** | r.3(2)(a)(i); "seven days" by G.S.R. 120(E) (was 15 days); 24 h by G.S.R. 794(E) | Reference shown immediately = acknowledgement; past due → escalation |
| 4 | Court order, or written intimation from the Appropriate Government's officer **authorised by order in writing**, not below Joint Secretary (Director where no JS), or police not below **DIG**, specially authorised (`lawful_order`, staff intake) | Court / authorised officer only — "actual knowledge" arises only this way | **Receipt of the order/intimation** (`clock_started_at` = recorded receipt time, not log time) | Remove or disable access within **3 hours** | r.3(1)(d), substituted by G.S.R. 775(E) w.e.f. 15.11.2025; "three hours" by G.S.R. 120(E) (was 36 h) | Intake refused unless issuer verified; legal hold; preservation 180 days |
| 5 | Order for information/assistance from an authorised agency (`information_request`, staff intake) | Lawfully authorised agency, in writing | Receipt of the order | As soon as possible, **not later than 72 hours** | r.3(1)(j) | Disclose only what is ordered; record in case |
| 6 | Preservation after removal | — | Removal / disabling | Preserve the information and associated records **180 days** (longer if required by court/agency) | r.3(1)(g) | `grievance_evidence`, `message_reports` snapshot; retention floor enforced at 180 days |
| 7 | Registration information after account cancellation | — | Cancellation / withdrawal of registration | Retain **180 days** | r.3(1)(h) | `registration_retention.purge_after` |
| 8 | Periodic notice of rules to users | — | — | At least **once every three months** | r.3(1)(c), substituted by G.S.R. 120(E) (was once a year) | `user_notice_deliveries` + community banner |
| 9 | Appeal | Complainant dissatisfied with Grievance Officer's decision | Receipt of the decision | Appeal to Grievance Appellate Committee within 30 days | r.3A | Stated in Terms §6 and decision notes |

## Corrections made in this revision

- **CSAM** had been configured with a 2-hour statutory deadline. No provision imposes 2 hours for CSAM reported by a third party; r.3(2)(b) applies only when the complainant is the person depicted. It is now **36 hours statutory** (row 2) with a **2-hour internal target**, plus the separate POCSO reporting duty.
- **Impersonation** of *another* person (r.3(1)(b)(vi)) is a 36-hour removal request; only impersonation of the complainant in electronic form falls under the 2-hour rule (row 1). The category was split accordingly and requires attestation.
- Information orders (r.3(1)(j), 72 h) were previously only in documentation; they now have their own staff-only category with the clock starting at receipt.
- The 2-hour categories still carry the general 24-hour acknowledgement (the immediate on-screen reference satisfies it).

## Not relied on (unconfirmed)

The consolidated PDF shows text inserted by "G.S.R. ____, dated __.__.2026" with a blank number — the "without prejudice to any requirement relating to the preservation or retention of information" qualifier in r.3(1)(g)/(h) and a new r.3(4) (compliance with MeitY clarifications/SOPs). These match the draft Second Amendment of 30.03.2026. **Notification not confirmed**; the underlying 180-day duties in r.3(1)(g)/(h) pre-date it and are applied. Counsel Q3.

## DPDP overlay

DPDP Rules r.14(3) (grievance response within 90 days) commences with the main obligations on **13/14 May 2027** (publication dates in sources differ by one day — G.S.R. 846(E) dated 13.11.2025, published 14.11.2025 per PIB; counsel to confirm). The shorter IT Rules limits above continue to apply to privacy complaints.
