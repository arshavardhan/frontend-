# Missing operator details and decisions

Nothing below has been invented. Until each item is supplied, the public pages show a visible "[to be confirmed: …]" marker (never a working link), and where noted the product blocks the related flow.

## Details to supply (`src/legal/operator.ts`)

| Key | What | Blocks |
| --- | --- | --- |
| `legalEntityName`, `registrationDetails`, `registeredAddress` | Operating entity | Policy publication |
| `grievanceOfficerName`, `…Designation`, `…Email`, `…Address` | Grievance Officer (IT Rules r.3(2)(a)) | Launch if Teklozy is an intermediary |
| `privacyEmail`, `privacyContactName` | Monitored privacy inbox and responsible person | Off-platform rights requests |
| `supportEmail` | General support | — |
| `databaseRegion` | Supabase project region (Project Settings → General) | Accurate Privacy Policy |
| `hostingRegion` | Vercel function region(s) | Accurate Privacy Policy |
| `emailProvider` | Custom SMTP or Supabase default | Accurate Privacy Policy |
| `backupRetention` | Plan backup/PITR window | Privacy Policy; erasure ledger retention |
| `governingLawAndJurisdiction` | Approved clause | Terms |
| `certInPointOfContact` | Designated PoC | CERT-In Directions |

## Decisions required

1. **Age policy** (`set_eligibility_policy`): adults only (18+), or admit minors with verified parental consent (and a floor age). Default is `not_configured`, which **pauses new applications and username claims**.
2. **Retention periods**: approve or change each proposed category (`RETENTION_SCHEDULE.md`).
3. **Erasure cancellation window** (default 168 h) and **username hold** (default 365 d) — `privacy_settings`.
4. **Staffing** for 2-hour and 3-hour response categories; named handlers for `handle_grievances`, `privacy_officer`, `manage_policies`.
5. **Liability cap** in the Terms (counsel).
6. **Provider agreements**: confirm the Supabase and Vercel DPAs are accepted for the account; record subprocessor review date.
7. **Log retention / CERT-In**: whether to upgrade plans or export logs to meet the 180-day, in-India log requirement (counsel first).
8. **Outbound e-mail** for acknowledgements and the quarterly rules notice.

## External configuration (not done from code)

- Apply migration `202611280008_privacy_and_grievances.sql` to the project.
- Deploy `process-privacy-jobs`; set `CRON_SECRET`; schedule it.
- Grant `privacy_officer` / `manage_policies` to named people.
- Enable MFA for all dashboard users.
- Perform and record a restore test (`runbooks/BACKUP_RESTORE.md`).
