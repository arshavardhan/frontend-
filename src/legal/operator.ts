// Operator details that the public policies depend on.
//
// Every value is `null` until the operator supplies a verified value. Policy
// pages render a null value as a visible "[to be confirmed: …]" marker and NEVER
// as a working link, so placeholder contacts cannot be mistaken for real
// support channels. See docs/privacy/MISSING_OPERATOR_DETAILS.md.

export type OperatorKey = keyof typeof OPERATOR;

export const OPERATOR = {
  /** Registered legal name of the entity operating Teklozy (e.g. "… Private Limited"). */
  legalEntityName: null as string | null,
  /** Entity type and registration number (CIN / LLPIN / other). */
  registrationDetails: null as string | null,
  /** Registered office postal address in India. */
  registeredAddress: null as string | null,
  /** Monitored e-mail for privacy requests. Must be a real, monitored inbox. */
  privacyEmail: null as string | null,
  /** Monitored e-mail for general support. */
  supportEmail: null as string | null,
  /** Grievance Officer (IT Rules 2021 r.3(2)(a)): name, designation, contact. */
  grievanceOfficerName: null as string | null,
  grievanceOfficerDesignation: null as string | null,
  grievanceOfficerEmail: null as string | null,
  grievanceOfficerAddress: null as string | null,
  /** Person who answers questions about personal data processing (DPDP Rules r.3(c) / r.9). */
  privacyContactName: null as string | null,
  /** Supabase project region as configured (check Project Settings → General). Do not guess. */
  databaseRegion: null as string | null,
  /** Vercel function / edge region(s) actually configured for this project. */
  hostingRegion: null as string | null,
  /** Transactional e-mail provider used for sign-in e-mails (custom SMTP or Supabase default). */
  emailProvider: null as string | null,
  /** How long provider backups are kept (Supabase plan / PITR window). */
  backupRetention: null as string | null,
  /** Courts / governing-law clause approved by counsel. */
  governingLawAndJurisdiction: null as string | null,
  /** CERT-In point of contact (designation + e-mail) once designated. */
  certInPointOfContact: null as string | null,
};

export const PLACEHOLDER_LABELS: Record<OperatorKey, string> = {
  legalEntityName: 'legal name of the operating entity',
  registrationDetails: 'company registration details',
  registeredAddress: 'registered office address',
  privacyEmail: 'privacy contact e-mail',
  supportEmail: 'support e-mail',
  grievanceOfficerName: 'Grievance Officer name',
  grievanceOfficerDesignation: 'Grievance Officer designation',
  grievanceOfficerEmail: 'Grievance Officer e-mail',
  grievanceOfficerAddress: 'Grievance Officer postal address',
  privacyContactName: 'privacy contact person',
  databaseRegion: 'database hosting region',
  hostingRegion: 'website hosting region',
  emailProvider: 'e-mail delivery provider',
  backupRetention: 'backup retention period',
  governingLawAndJurisdiction: 'governing law and courts',
  certInPointOfContact: 'CERT-In point of contact',
};

export const missingOperatorDetails = (): OperatorKey[] =>
  (Object.keys(OPERATOR) as OperatorKey[]).filter((key) => !OPERATOR[key]);

/**
 * Policy publication state. Pages show a "draft — not yet in effect" banner
 * until counsel has reviewed the text and the operator sets these values (and
 * publishes the matching version with publish_policy_version()).
 */
export const POLICY_PUBLICATION = {
  legallyReviewed: false,
  reviewedBy: null as string | null,
  reviewedOn: null as string | null,
};
