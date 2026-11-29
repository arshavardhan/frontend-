# Permission matrix

Roles: **anon** (not signed in) · **user** (signed in, no active membership) · **member** (active
club membership + username, not banned) · **moderator** · **owner** (club roles in
`club_memberships.community_role`) · **staff** (platform permission `moderate_community`, mapped
from the existing `management` role in `platform_role_permissions`). Bans remove all club access;
timeouts remove posting/reacting/uploading/typing in that club only.

Enforcement column: **RPC** = checked inside the `SECURITY DEFINER` function; **RLS** = row policy
for direct reads; **RT** = Realtime join policy on `realtime.messages`; **ST** = Storage policy.
The UI hides controls as a convenience only.

## Club membership and applications

| Action | anon | user | member | moderator | owner | staff / reviewer | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Submit application | ✗ | ✓ (own, once per club) | ✓ | ✓ | ✓ | ✓ | RPC `submit_club_application`, no table grants |
| Read own applications / memberships | ✗ | ✓ (by `auth.uid()`) | ✓ | ✓ | ✓ | ✓ | RLS |
| Read others' applications | ✗ | ✗ | ✗ | ✗ | own club only | ✓ (`review_applications`) | RLS |
| Approve / reject / note | ✗ | ✗ | ✗ | ✗ | own club only | ✓ | RPC `review_club_application` |
| Link legacy application to account | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (`reconcile_records`) | RPC `admin_link_application_user` |
| Publish club announcement | ✗ | ✗ | ✗ | ✗ | own club | ✓ | RPC `publish_club_announcement` |
| Upload resume | ✗ | own folder `applicants/<uid>/` | ✓ | ✓ | ✓ | ✓ | ST |
| Read resume | ✗ | own | own | own | applicants to own club | ✓ | ST |

## Identity

| Action | anon | user | member+ | Enforced by |
| --- | --- | --- | --- | --- |
| Check username availability | ✗ | ✓ (rate-limited) | ✓ | RPC |
| Claim username | ✗ | ✗ (needs approved membership) | ✓ once, immutable | RPC + unique index + trigger |
| Read public profiles (username, display name, avatar colour) | ✗ | ✗ | ✓ | RLS (column grants), RPC |
| Read private `profiles`, applications, e-mail, phone | ✗ | own only | own only | RLS (unchanged) |

## Club channels and messages

| Action | non-member | member | moderator | owner | staff | Enforced by |
| --- | --- | --- | --- | --- | --- | --- |
| List / view public channels of a club | ✗ | ✓ | ✓ | ✓ | ✓ | RPC, RLS |
| View private channel | ✗ | if added | ✓ | ✓ | ✓ | RPC, RLS |
| Read history / search / subscribe | ✗ | readable channels | ✓ | ✓ | ✓ | RPC, RLS, RT |
| Send in text channel | ✗ | ✓ unless timed out / archived | ✓ | ✓ | ✓ | RPC `send_message` |
| Post in announcement channel | ✗ | ✗ (read-only) | ✓ | ✓ | ✓ | RPC |
| Edit message | ✗ | own only | own only | own only | own only | RPC |
| Delete message | ✗ | own (tombstone) | any in club, reason required, audited | same | same | RPC |
| React | ✗ | ✓ unless timed out / archived (also in announcements) | ✓ | ✓ | ✓ | RPC |
| Typing indicator | ✗ | when allowed to post | ✓ | ✓ | ✓ | RPC (server-bound identity) |
| Upload attachment | ✗ | when allowed to post | ✓ | ✓ | ✓ | RPC + ST |
| Download attachment | ✗ | if message readable and file processed | ✓ | ✓ | ✓ | RPC + ST |
| Create / rename / reorder / archive channels | ✗ | ✗ | ✗ | ✓ | ✓ (`manage_channels`) | RPC |
| Add / remove private-channel members | ✗ | ✗ | ✓ | ✓ | ✓ | RPC |
| Timeout member | ✗ | ✗ | members only | members, moderators | anyone below staff | RPC (strict rank) |
| Ban member | ✗ | ✗ | members only | members, moderators | anyone below staff | RPC |
| Lift timeout / ban | ✗ | ✗ | timeouts | ✓ | ✓ | RPC |
| Change roles | ✗ | ✗ | ✗ | member ↔ moderator (not self, not owner) | any (`manage_club_roles`) | RPC |
| Report message / user | ✗ | ✓ (rate-limited, once per message) | ✓ | ✓ | ✓ | RPC |
| View club report queue / audit log | ✗ | ✗ | ✓ | ✓ | ✓ | RPC, RLS |

## Direct messages

| Action | Who | Enforced by |
| --- | --- | --- |
| Look up user by exact username | members with a username (rate-limited); blocked users get "not found" | RPC |
| Open / request conversation | both parties eligible, not self, no block either way; one canonical pair | RPC + unique pair constraint |
| Send | participants; requester may send one intro message until accepted; never when blocked | RPC |
| Accept / decline | recipient only | RPC |
| Read history / subscribe | the two participants only | RPC, RLS, RT |
| Block / unblock | any member; blocks apply in both directions to sending, reacting, typing, requests, notifications and lookup; existing history remains readable to both | RPC |
| Report DM message / user | participants; goes to the platform (staff) queue | RPC |

## Realtime

| Topic | Who may join | Who may send |
| --- | --- | --- |
| `ch:<channel>:<key>` | readers of the channel holding the current key | database only |
| `dm:<conversation>:<key>` | the two participants holding the current key | database only |
| `u:<user>` | that user | database only |

There is no `INSERT` policy for `authenticated` on `realtime.messages`, so client broadcasts and
client Presence are rejected.

## Club places (migration 0011)

At most `platform_settings.club_places.limit` (2) clubs per user. A place is held by an **Active** membership or a **pending** application — statuses `Submitted`, `Under Review`, `Shortlisted`, `Interview Scheduled`, `Waitlisted`. `Draft`, `Accepted` (the membership holds the place), `Rejected`, `Withdrawn`, and `Inactive`/`Alumni` memberships do not.

Enforced by BEFORE INSERT/UPDATE triggers on `club_applications` and `club_memberships` that take a per-user advisory transaction lock and count with a fresh snapshot, so submissions, approvals, reactivations, administrative inserts and imports are all covered and concurrent requests cannot exceed the limit. Error token `club_place_limit` (SQLSTATE 23514) with a hint explaining what to do. Retrying an application to the same club returns the existing one (`replayed`); a withdrawn application, or a former membership, is reopened in place; rejected applications are not reopened. `withdraw_club_application` and `leave_club` (blocked for the last owner) release places; leaving keeps the record as `Inactive`. Pre-existing users above the limit are listed in `club_place_audit` by `audit_club_places()` and never auto-removed.

Announcement publishing: platform reviewers, club reviewers, and community owners/moderators/staff of that club.
