# Access control and sensitive-data handling

## Permissions

| Permission | Grants | Assigned by default |
| --- | --- | --- |
| `review_applications` | Application review, résumé access (logged) | `management` role |
| `moderate_community`, `manage_channels`, `manage_club_roles` | Community moderation | Per earlier migrations |
| `handle_grievances` | Grievance desk, case content (logged), message removal via cases | `management` role |
| `privacy_officer` | Privacy request queue, legal holds, parental-consent verification, retention approval | **Nobody** — grant to named people only |
| `manage_policies` | Publish policy versions, set eligibility policy | **Nobody** — grant to named people only |

Every grant/revoke and profile role change is written to `security_events` by trigger. Nobody can grant themselves a permission through the API (tested). Grant: `insert into public.platform_user_permissions (user_id, permission, granted_by) values ('<uid>', 'privacy_officer', '<your uid>');` (service role / SQL editor). Review all grants quarterly; remove on role change the same day.

## Principles

- Least privilege; no shared accounts. Dashboard (service-role) access limited to named engineers with MFA enabled on Supabase and Vercel.
- `SUPABASE_SERVICE_ROLE_KEY` only in Edge Function secrets — never in `VITE_*` variables or the browser.
- Never log passwords, tokens, résumés, message bodies or grievance descriptions in application logs or analytics. Edge Functions log counts and references only.
- Sensitive reads go through audited RPCs (`authorize_resume_access`, `get_grievance_case`, `export_my_data`) which write `sensitive_access_log`.
- Exceptions to retention require a legal hold with reason and expiry; no indefinite holds.
- Keep production data out of development; use `seed/dev_fixtures.sql` for local testing.
