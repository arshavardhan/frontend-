# Personal data inventory

Built from the code on branch `privacy-compliance` (28 Nov 2026). Locations are **not** inferred from provider marketing: where the operator has not confirmed a setting, it is marked _to confirm_.

Legend — **Req**: R = required for the feature, O = optional, A = generated automatically. **Basis** (DPDP terms; SPDI Rules apply until ≈13 May 2027): C = consent for a specific purpose, LU = legitimate use (s.7) / legal obligation.

| # | Data | Purpose | Req | Source → recipients | Visible to | Basis | Store (provider / region) | Retention category | Access owner |
|---|------|---------|-----|---------------------|------------|-------|---------------------------|--------------------|--------------|
| 1 | Auth account: e-mail, hashed password or OAuth identity, sign-in timestamps | Account, security | R | User / Google / GitHub → Supabase Auth | User; staff with project admin | C (account) + LU (security) | Supabase Auth, project region _to confirm_ | Until erasure; registration retention 180 d after | Engineering lead |
| 2 | `profiles`: full name, institution, role | Account, staff routing | R | Sign-up metadata | User; staff | C | Supabase Postgres | Until erasure | Engineering lead |
| 3 | `age_declarations.birth_date` | Eligibility | R (to apply/join) | User | User; privacy officer | C / LU | Postgres | Until erasure | Privacy officer |
| 4 | `parental_consents`: guardian name, e-mail, relationship, verification method & reference (no documents) | Verifiable parental consent | R (minors only) | Child + verification out of band | Privacy officer | LU (s.9) | Postgres | Until erasure / withdrawal | Privacy officer |
| 5 | `club_applications` (+ skills, projects): name, e-mail, phone, college, course, interests, skills, projects, availability, answers | Admission review, membership | R | Applicant → reviewers of that club, staff with `review_applications` | Applicant; reviewers | C (`club_application`) | Postgres | `applications_closed` | Club leads / staff |
| 6 | Résumé file (`club-resumes` bucket, `applicants/<uid>/…`) | Review | O | Applicant → reviewers via logged 5-min grant | Applicant; reviewers (logged) | C (`resume_processing`) | Supabase Storage (private) | `resumes_after_decision` | Club leads |
| 7 | `club_memberships`: name, e-mail, college, role, status | Membership, community eligibility | R | Review decision | Member; staff; moderators see username only | C | Postgres | Until erasure | Staff |
| 8 | `event_registrations`: name, e-mail, phone, college, degree, branch, year, location, team members' names/details, links, motivation | Event operations | R | Registrant (incl. third-party teammate data) → event staff | Registrant; event staff | C | Postgres (no longer cached in browser) | `event_registrations` | Events team |
| 9 | `contact_submissions`: name, e-mail, topic, message | Answer enquiries | R | Visitor → staff | Staff | C | Postgres | `contact_submissions` | Support |
| 10 | `community_profiles`: username, display name, avatar colour | Identity in community | R | Member | Club members; DM partners | C (`community_participation`) | Postgres | Until erasure; username held 365 d (proposed) | Moderation |
| 11 | `messages` (+ mentions, reactions, read states) | Communication | O (user's choice) | Member → channel members / DM partner | Channel/DM members; moderators & grievance handlers | C | Postgres; realtime via Supabase Realtime | Until deleted / erasure (tombstoned) | Moderation |
| 12 | `message_attachments` (`community-attachments` bucket) | File sharing | O | Member → same audience as message | Same as message | C | Supabase Storage (private, signed URLs) | Removed with message; cleanup job | Moderation |
| 13 | Presence / typing (ephemeral broadcast), `channel_presence` | Activity indicators | A | Client → channel members | Channel members | C | Postgres / Realtime | Overwritten; erased with account | Engineering |
| 14 | `user_blocks`, `direct_conversations` | Safety, DM requests | A | Member | Parties | C | Postgres | Declined requests `declined_dm_requests` | Moderation |
| 15 | `message_reports` (+ snapshot), `member_sanctions`, `moderation_actions` | Safety | A | Members, moderators | Moderators/staff; reporter's own | LU | Postgres | `message_reports_resolved`, `expired_sanctions`, `moderation_actions` | Moderation |
| 16 | `grievance_cases` (+ events): reporter name/e-mail (non-users), description, location, referenced message | Grievance redress | R (to complain) | Complainant (may be non-user) | `handle_grievances` staff (logged) | LU (IT Rules) | Postgres | `grievance_cases_closed` | Grievance Officer |
| 17 | `privacy_requests` (+ events), `nominees` | Rights handling | R / O | User | User; `privacy_officer` | LU | Postgres | `privacy_requests_closed`; nominee until erasure | Privacy officer |
| 18 | `consent_records`, `policy_acceptances`, `user_notice_deliveries` | Evidence of consent/notice | A | User actions | User; privacy officer | LU (s.6(10)) | Postgres | `consent_and_acceptance_records` | Privacy officer |
| 19 | `legal_holds` | Preservation | A | Privacy officer | Privacy officer | LU | Postgres | `legal_holds_released` | Privacy officer |
| 20 | `sensitive_access_log`, `membership_audit_log` | Accountability | A | System | Privacy officer / engineering | LU (r.6) | Postgres | 1 y (proposed) | Engineering lead |
| 21 | `registration_retention`, `erasure_ledger` | Legal retention after erasure; restore re-application | A | Erasure job | Service role only | LU (r.3(1)(h)) | Postgres | `purge_after` (180 d); ledger 400 d (proposed) | Privacy officer |
| 22 | `rate_limit_counters` (user id or hashed e-mail key) | Abuse prevention | A | System | Service role | LU | Postgres | Housekeeping (window-based) | Engineering |
| 23 | `community_client_metrics` (no user id since 0008) | Reliability | A | Client | Engineering | LU | Postgres | `client_metrics` 30 d | Engineering |
| 24 | Provider logs: IP addresses, user agents, API/auth logs | Hosting, security | A | Browser → Supabase, Vercel | Engineering via provider dashboards | LU | Supabase & Vercel — retention per plan _to confirm_ | Provider-defined | Engineering lead |
| 25 | Browser storage (see Cookie notice) | Session, caches, drafts | A | App | User's device only | Strictly necessary | User's browser | Per notice | Engineering |

## Third parties and locations

| Recipient | Role | Data | Location | Status |
| --- | --- | --- | --- | --- |
| Supabase | Processor (DB, Auth, Storage, Realtime, Edge Functions, backups) | 1–23 | Project region **to confirm** (Project Settings → General). DPA cl. 6.1 permits processing where facilities exist; residency FAQ lists categories processed outside region. | DPA acceptance **to confirm** |
| Vercel | Processor (hosting, CDN, request logs) | 24 + page delivery | Region **to confirm** | DPA **to confirm** |
| Google / GitHub | Independent (OAuth identity providers) | 1 (only if chosen) | Their policies | — |
| E-mail provider | Processor (auth e-mails) | e-mail address | **SMTP not configured**; Supabase default sender in use for auth e-mails — **to confirm** | — |
| Google Fonts | Removed (fonts self-hosted since this branch) | — | — | Done |

No analytics, advertising SDKs, fingerprinting or AI training pipelines exist in the codebase.

## Changes made on this branch that affect the inventory

- Event registrations are no longer persisted in `localStorage` (they included phone numbers and teammates' details) and the admin portal no longer caches all registrants in the browser; legacy key `teklozy_event_registrations_v2` is deleted on load.
- Client metrics no longer store `user_id`.
- Résumé access requires a logged, 5-minute grant per reviewer (`authorize_resume_access`). The admin portal now requests the grant only when a reviewer clicks “View Resume”.
- Fonts are self-hosted (no request to Google on page load).

## Added by migration 0009 (audit hardening)

| # | Data | Purpose | Visible to | Store | Retention category |
|---|------|---------|------------|-------|--------------------|
| 26 | `security_events`: event type, actor id, subject id, object reference, small details (no content, no credentials, no IP) | Security accountability, CERT-In | Service role / engineers | Postgres | `security_events` (≥180 d) |
| 27 | `community_access_blocks` (user id, reason) | Enforce consent withdrawal / eligibility on every read path | Service role | Postgres | Removed when cause ends or on erasure |
| 28 | `storage_deletion_queue` (bucket, path, owner id) | Retryable deletion of files | Service role | Postgres | `storage_deletion_queue` |
| 29 | `notification_outbox` (kind, recipient user id or complainant e-mail, reference — no content) | Reference-only notices | Service role | Postgres | `notification_outbox`; pending rows of erased users deleted |
| 30 | `grievance_evidence` (message snapshot, attachment paths, author id) | Preservation under IT Rules r.3(1)(g) | Grievance handlers via logged case view (never for CSAM) | Postgres + private storage | `grievance_evidence` (≥180 d after closure) |
| 31 | `parental_consents` additions: guardian user id, **hash** of guardian code, procedure id, evidence reference | Verifiable parental consent | Privacy officer; guardian sees own | Postgres | Until erasure / withdrawal |
| 32 | `verification_procedures`, `restore_test_runs` | Governance records | Policy managers / service role | Postgres | Not personal data (restore runs hold an operator name) |
| 33 | `username_holds` now stores only a SHA-256 of the username | Anti-impersonation | Service role | Postgres | 90 d (proposed) |
| 34 | Grievance `tracking_token_sha256` (hash only) | Status lookup without e-mail | — | Postgres | With case |

## Added by migration 0011 (community launch)

| # | Data | Purpose | Visible to | Retention |
|---|------|---------|------------|-----------|
| 35 | `club_announcements.author_id`, `client_request_id`, `visibility` | Attribute and deduplicate announcements; members-only by default | Club members (members-only) or everyone (`public`) | Club content; soft-deleted rows kept until a retention category is approved |
| 36 | `announcement_read_states` (user, club, last read position) | Unread badges | The user only (via RPC) | Deleted with the account (FK cascade) |
| 37 | `club_place_audit` (user id, club ids over the limit) | Remediation report for users above two clubs | Service role | Deleted with the account; resolve rows manually |
