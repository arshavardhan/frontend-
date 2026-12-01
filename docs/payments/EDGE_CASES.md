# Hackathon registration and payment: edge cases

How each situation behaves, where it is enforced, and which automated test covers it.
"DB" = PostgreSQL rule (cannot be bypassed from the browser). Tests are in `backend/supabase/tests/`,
use a mocked Cashfree, and run against a real PostgreSQL.

## Who registers and pays

| Case | Behaviour | Enforced | Test |
|---|---|---|---|
| Visitor not signed in tries to register | Asked to sign in first; nothing saved | DB + UI | payments: "registration requires sign-in" |
| Leader types someone else's e-mail as leader | Ignored; the signed-in account's e-mail is always the leader e-mail | DB | hackathon_rules: "makes the signed-in account the team leader" |
| Teammates | Do not need accounts; leader enters their details and confirms they agreed | UI + terms | — |
| Leader registers twice | Second save updates the same registration (one per leader per event) | DB | hackathon_rules: "one registration per leader" |
| Same person in two teams (as leader or member) | Refused: "already registered in another team" | DB | hackathon_rules, payments |
| Same e-mail twice in one team | Refused | DB | hackathon_rules, payments |
| Team smaller than 2 or larger than 4 | Refused | DB | payments |
| Invalid Indian mobile number | Refused with a clear message | DB | payments |
| Account without an e-mail address | Refused: sign in with e-mail or Google | DB | — |

## Price, terms, tax

| Case | Behaviour | Enforced | Test |
|---|---|---|---|
| Browser sends a different amount | Ignored; amount = ₹150 × team size from server config | DB | payments, functions |
| Fee changed by staff after a team saved details | Amount recalculated before the next order; an already-open order keeps its own amount | DB | payments (code path), — |
| Terms not accepted | No order is created (`terms_not_accepted`) | DB + UI (two checkboxes) | hackathon_rules |
| Terms text changes (new version) | Teams must accept the new version before paying | DB | hackathon_rules |
| Team changed after accepting terms | Acceptance reset; must accept again (price may have changed) | DB | hackathon_rules |
| Tax | Price is shown and charged as "inclusive of all applicable taxes"; students never pay more than ₹150 each | Config + terms | hackathon_rules |

## Paying

| Case | Behaviour | Enforced | Test |
|---|---|---|---|
| Double-click / two tabs / retry | One open order per team; repeat clicks reuse it | DB lock + unique index + UI guard | payments, functions |
| Network failure while creating the order | Retried with the same order id and idempotency key; no double order | Edge Function + DB | functions |
| Cashfree rejects the order (4xx) | Attempt marked failed; next click starts a new order | Edge Function | functions |
| User closes the payment page / cancels | Shown as "Payment cancelled", not confirmed; retry reuses the order while active | Status page | functions |
| Payment fails | "Payment failed", not confirmed; retry allowed | Status page | functions |
| Payment still pending at the bank | "Payment pending", not confirmed; status page re-checks; reconciliation every 5 min | Status page + job | functions |
| Order expires (30 min) | Verified with Cashfree first, then a new order is allowed | DB + Edge Function | payments, functions |
| Browser closed before returning | Webhook or reconciliation confirms the payment; status visible later on any device | Webhook + job | functions |
| Webhook missed | Reconciliation job finds and applies it | Job | functions |
| Webhook delivered twice / out of order | Processed once; a late "failed" never undoes "paid" | DB | payments, functions |
| Forged or modified webhook | Rejected (signature check on the raw body) | Edge Function | functions |
| Return page opened by someone else | 404; status only for the owning leader | Edge Function | functions |
| Paid twice (e.g. old order paid after a new one) | Second payment flagged `duplicate_payment`; staff refund it (exception to non-refundable) | DB | payments, hackathon_rules |
| Amount charged ≠ order amount | Never confirms; flagged for review; staff can refund it | DB | payments, hackathon_rules |
| Sandbox order seen by production (or vice versa) | Refused (`environment_mismatch`) | DB | payments, functions |
| Merchant keys missing | "payments unavailable"; never "paid" | Edge Function | functions |
| Deadline passes | No new registrations or orders; open orders expire at the deadline at the latest | DB | hackathon_rules, payments |

## Places and confirmation

| Case | Behaviour | Enforced | Test |
|---|---|---|---|
| Saved but unpaid teams | Do not take a place; never shown as confirmed | DB | payments |
| More than 100 (or 250) teams pay | All paid teams are confirmed (`over_capacity_action = admit`) | DB | hackathon_rules |
| Team details change after payment | Locked; leader contacts organisers | DB | hackathon_rules |
| Leader wants a refund (no-show, dropout, changed mind) | Not refundable; server refuses `refunds_disabled` | DB | hackathon_rules |
| Teklozy cancels the event | Full refund to every paid team (Hackathon Terms v2 §4); operator enables refunds for that run | Terms + admin refunds | hackathon_rules |
| Teklozy postpones / moves online | Registration carries over; refund on request within 7 days of the announcement | Terms | — |
| Leader accepted Terms v1 but has not paid | Must accept v2 before checkout (version mismatch blocks order creation) | DB | hackathon_rules |
| Leader deletes their account after paying | Personal data removed; payment record kept without personal data | DB | release_scope |

## Open (needs an owner decision)

* Whether teammates should also confirm by e-mail before the team is confirmed (today the leader confirms they agreed).
