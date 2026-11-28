# Reconciling legacy applications and memberships

## What changed

* Applications and memberships are owned by `auth.users.id` (`student_id`), set from the session.
* Records that exist only in a browser (`localStorage` keys `teklozy_club_applications_v2` /
  `teklozy_club_memberships_v2`) were never verified. They are deleted from the browser on the next
  visit to the clubs page and are **never imported**.
* Rows already in `public.club_applications` with `student_id is null` (e.g. submitted
  anonymously through the old REST insert) are preserved with their status and notes, but they
  cannot be approved and do not grant community access until linked to an account.

## Trusted process

Only staff with the `reconcile_records` permission (management by default) can link an
application, through `admin_link_application_user(application_id, user_id, override_reason)`:

1. Find unlinked applications:
   ```sql
   select id, club_id, email, full_name, status, created_at
   from public.club_applications where student_id is null order by created_at;
   ```
2. Ask the applicant to sign up / sign in with the **same e-mail** and confirm it.
3. Find their account id (Dashboard → Authentication → Users, or SQL as an admin):
   ```sql
   select id, email, email_confirmed_at from auth.users where lower(email) = lower('<email>');
   ```
4. Link (as a signed-in staff user via the RPC, or in the SQL editor with the staff JWT):
   ```sql
   select public.admin_link_application_user('<application id>', '<user uuid>', null);
   ```
   The function refuses when the account e-mail differs from the application e-mail or is not
   confirmed. If identity was verified another way (e.g. the student changed e-mail), pass an
   override reason of at least 10 characters describing the check; it is stored in the audit log.
5. If the application was already `Accepted` and has a membership row, the membership is linked to
   the same user. Otherwise approve normally with `review_club_application` — it creates or
   reactivates exactly one membership.
6. Every link is recorded in `public.membership_audit_log` (actor, application, user, override
   reason, timestamp).

Applicants whose identity cannot be verified should re-apply while signed in; their old row can
then be set to `Withdrawn` by a reviewer.
