# Privacy, terms, community safety and Indian regulatory readiness

Branch: `privacy-compliance` (on top of `clubs-communication`).

> **No compliance claim.** Policies are version **1.1.0-draft**, not legally reviewed and not in force. Onboarding refuses to run until reviewed, effective versions are published. Nothing has been deployed. Final legal sign-off must come from qualified Indian counsel.

Start with:

| File | Contents |
| --- | --- |
| `COMPLETION_MATRIX.md` | Every requirement: implementation, test evidence, deployment evidence, blocker |
| `OPERATOR_REQUEST.md` | The single consolidated list of facts, appointments and approvals needed |
| `GRIEVANCE_DEADLINES.md` | Each deadline: classification, trigger, clock start, action, provision, escalation/evidence |
| `LEGAL_APPLICABILITY.md` | Sources with dates; role assessment; requirement matrix |
| `COUNSEL_QUESTIONS.md` | Open legal interpretations |
| `DATA_INVENTORY.md`, `RETENTION_SCHEDULE.md`, `POLICY_VERSIONING.md` | Data map, retention (with statutory floors and necessity review), versioning |
| `runbooks/` | Incident & CERT-In, grievances, CSAM/NCII, lawful orders, backup/restore, privacy jobs, access control |

## Tests

| Suite | Kind | Command | Result (28 Nov 2026) |
| --- | --- | --- | --- |
| Database (8 files, 87 tests incl. 32 privacy + 1 restore) | **Local database** (embedded PostgreSQL 17 + Supabase stand-ins) | `cd backend/supabase/tests && npm test` | 87/87 pass |
| Frontend/static (52 tests) | Static + unit | `npm test` | 52/52 pass |
| UI smoke (36 + 14 checks) | **Mocked** Supabase, real production build in Chromium | see `test/ui/README.md` | 50/50 pass |
| Real Supabase | — | — | **Not run: no authorized access to the intended project** |

Type check, lint and production build: clean.
