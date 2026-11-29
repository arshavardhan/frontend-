# Grievance and content-report handling

Who: people with the `handle_grievances` permission (granted to the `management` role and to named users). Desk: `/#grievance-desk`. Every case open is logged in `sensitive_access_log`.

## Intake

- Complaints arrive from the public form (`submit_grievance`, signed-in or with an e-mail), in-app reports (`message_reports`), e-mail to the Grievance Officer, or lawful orders (logged by staff only, category `lawful_order`).
- E-mailed complaints: create the case in the desk on the complainant's behalf (or ask them to use the form) so timers apply.
- The reference number shown on screen is the acknowledgement. If a provider for outbound e-mail is configured later, send the same reference by e-mail.

## Ownership and escalation

- Take a case with **Assign to me** (`assign_grievance_case`); only grievance handlers can be assignees. Handlers cannot decide cases they are party to.
- `escalate_overdue_grievances` (every job run) marks overdue cases, and urgent cases unassigned after 1 hour, as escalated once and queues a staff alert containing only the reference.
- Notifications to complainants/affected users carry only the reference and a pointer to the Grievance page. If delivery fails, the desk shows the count; the complainant can still check status with reference + tracking code.

## Timers (configured in `grievance_categories`; see `GRIEVANCE_DEADLINES.md`)

| Category | Action within | Notes |
| --- | --- | --- |
| `ncii`, `impersonation` (complainant depicted / impersonated; attestation required) | 2 h from receipt | NCII may be auto-hidden (max 3 per reporter per day); check, then remove or restore |
| `csam` | 36 h statutory; **2 h internal target** | Follow `CSAM_AND_NCII.md`; content is never shown in the desk |
| `lawful_order` / `information_request` | 3 h / 72 h from receipt of the order | Staff intake via `log_lawful_order`; follow `LAWFUL_REQUESTS.md` |
| `harassment`, `doxxing`, `unlawful_content`, `synthetic_media` | 36 h | |
| `copyright`, `privacy`, `account`, `parental_request`, `other` | Ack 24 h; resolve 7 days | Privacy complaints that need data changes → also file in the privacy queue |

Overdue cases are flagged in the desk; the on-call lead checks the queue at least every 2 hours during staffed hours. **Do not promise 24/7 coverage** unless a roster exists — if the 2-hour categories cannot be staffed around the clock, raise this with counsel before launch.

## Deciding

1. Open the case; read the description and the referenced message (if any).
2. Decide against the Community Guidelines and the law. A person decides; record **decision and reason** (required for `action_taken` / `no_action`).
3. Message actions: `remove` (tombstones the message, removes attachments) or `restore` (un-hides an auto-quarantined message).
4. Account actions (timeouts/bans) are taken in the club moderation panel; note them in the case.
5. Write the complainant note (what was done; for decisions against them, the right to appeal to the Grievance Appellate Committee within 30 days: https://gac.gov.in). Tick "show to complainant".
6. If you acted on someone's content or account, tell them what was done and how to ask for review (unless law or safety prevents it).

## Escalation

Escalate (`escalated`) to the Grievance Officer for: legal threats, public figures, self-harm risk (also signpost Tele-MANAS 14416), police involvement, data breaches (→ incident runbook), disagreements between moderators.

## Records

Removed content and case records are preserved per the retention schedule (180 days minimum for removed content). Place a legal hold if an investigation or order requires longer.
