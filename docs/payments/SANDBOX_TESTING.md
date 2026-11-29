# Cashfree sandbox verification checklist

Run this against a **non-production** Supabase project with `CASHFREE_ENV=SANDBOX` and Cashfree **test** keys.
No real money moves in sandbox. Record the date, tester and outcome for each line; do not mark a line passed
from the mocked tests.

Test data (from Cashfree's sandbox docs, re-check before testing): UPI `testsuccess@gocash` (success),
`testfailure@gocash` (failure), `testuserdropped@gocash` (user dropped), `testdeclineuser@gocash` (declined);
test cards such as Visa `4706131211212123`, any future expiry, CVV `123`, OTP `111000`; net banking "TEST Bank".

| # | Scenario | Steps | Expected |
|---|---|---|---|
| 1 | Success | Register a 2-person team, accept terms, pay with `testsuccess@gocash` | Return page shows "Payment verified — registration confirmed"; staff view shows Paid / Confirmed; `payments.transactions` has one SUCCESS with amount 30000 |
| 2 | Failed | New team, pay with `testfailure@gocash` | Return page "Payment failed", registration not confirmed, "Try payment again" works |
| 3 | Cancelled / dropped | Close the checkout page, or use `testuserdropped@gocash` | "Payment cancelled"; retry reuses the same order while it is active |
| 4 | Expired | Set `order_ttl_minutes = 15`, start checkout, wait > 15 min, then refresh status | "Payment session expired"; a new attempt `_a2` is created on retry |
| 5 | Pending | Pay by net banking and leave the bank page open; refresh the return page | "Payment pending" and "not confirmed"; later resolves by webhook or reconcile |
| 6 | Duplicate order requests | Triple-click Pay; open two tabs and click Pay in both | One Cashfree order per registration (check dashboard and `payments.order_attempts`) |
| 7 | Duplicate webhooks | Dashboard → Logs → resend the success webhook | `webhook_events` shows duplicate ignored; no second `payment_verified` in `audit_log` |
| 8 | Invalid signature | `curl -X POST <fn>/cashfree-webhook -H 'x-webhook-timestamp: 1' -H 'x-webhook-signature: bad' -d '{}'` | HTTP 401, nothing written |
| 9 | Modified payload | Replay a captured webhook with one character changed | HTTP 401 |
| 10 | Unauthorised payment attempt | Signed in as user B, call `hackathon-create-order` with user A's reference | HTTP 404 |
| 11 | Missed webhook | Temporarily remove the dashboard webhook; use an order whose `notify_url` is unreachable, or pay then disable the function briefly; wait for the 5-minute reconcile | Registration becomes Paid/Confirmed from reconcile alone |
| 12 | Browser closed / refresh | Pay, close the tab before redirect; later open `/#hackathon-payment?order_id=…` while signed in | Correct verified state; refreshing never changes the outcome |
| 13 | Capacity race | Set `capacity = 1`, `capacity_unit = 'teams'`; two teams pay at the same time | One Confirmed, one Paid + Waitlisted + `needs_review` |
| 14 | Sandbox/production separation | With `CASHFREE_ENV=PRODUCTION` and `PAYMENTS_PRODUCTION_ENABLED=false` | create-order returns `production_payments_disabled`; no call to `api.cashfree.com` |
| 15 | Refund (only if policy approved) | `refunds_enabled = true`, staff clicks Refund | Refund row SUCCESS/PENDING; registration Refunded/Cancelled after SUCCESS; reconcile updates PENDING refunds |
| 16 | Amount/currency mismatch | Not reproducible through Cashfree's UI; covered by automated tests (`payments.test.mjs`, `functions.test.mjs`) | — |
