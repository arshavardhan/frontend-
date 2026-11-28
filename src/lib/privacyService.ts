// Typed wrappers for the privacy, consent, rights and grievance RPCs
// (migration 202611280008). Every call surfaces server errors; nothing reports
// success unless the database confirmed it.
import { requireSupabase, isSupabaseConfigured } from './supabase';

export type EligibilityMode = 'not_configured' | 'adults_only' | 'minors_with_verified_parental_consent';
export type EligibilityDenial =
  | 'eligibility_policy_not_configured'
  | 'age_declaration_required'
  | 'below_minimum_age'
  | 'verified_parental_consent_required'
  | null;

export interface Eligibility {
  mode: EligibilityMode;
  minimum_age: number | null;
  declared: boolean;
  is_minor: boolean;
  denial: EligibilityDenial;
  parental_consent_status: 'pending' | 'guardian_confirmed' | 'verified' | 'rejected' | 'withdrawn' | null;
}

export interface PolicyStatus {
  policies: Array<{
    slug: string;
    current_version: string;
    effective_date: string | null;
    in_force: boolean;
    response_kind: 'accept' | 'acknowledge' | 'notice';
    requires_acceptance: boolean;
    accepted_current: boolean;
    last_accepted_version: string | null;
  }>;
  periodic_notice_due: boolean;
}

export interface ConsentState {
  purpose: 'club_application' | 'resume_processing' | 'community_participation' | 'marketing_updates';
  title: string;
  description: string;
  required_for: string | null;
  granted: boolean;
  history: Array<{ action: 'granted' | 'withdrawn'; notice_version: string; source: string; at: string }>;
}

export interface PrivacyRequest {
  id: string;
  reference: string;
  request_type: 'access' | 'correction' | 'erasure' | 'consent_help' | 'nomination' | 'other';
  status: 'submitted' | 'in_progress' | 'scheduled' | 'on_hold' | 'awaiting_external' | 'completed' | 'rejected' | 'cancelled';
  details: string | null;
  scheduled_for: string | null;
  due_at: string;
  resolution: string | null;
  created_at: string;
  completed_at: string | null;
  events?: Array<{ event: string; note: string | null; at: string }>;
}

export interface GrievanceAck {
  reference: string;
  /** Shown once; only its hash is stored. Needed (with the reference) to check status without signing in. */
  tracking_token: string;
  hidden_pending_review: boolean;
  category: string;
  status: string;
  acknowledge_due_at: string;
  resolve_due_at: string;
}

export interface GrievanceStatus {
  reference: string;
  status: string;
  created_at: string;
  resolve_due_at: string;
  resolved_at: string | null;
  decision_note: string | null;
  events: Array<{ event: string; note: string | null; at: string }>;
}

export interface GrievanceCategory {
  key: string;
  label: string;
  acknowledge_hours: number;
  resolve_hours: number;
  priority: 'urgent' | 'high' | 'normal';
  provision?: string | null;
  clock_event?: string | null;
  internal_target_hours?: number | null;
  requires_subject_attestation?: boolean;
}

export class PrivacyError extends Error {
  code?: string;
  token?: string;
  constructor(message: string, code?: string, token?: string) {
    super(message);
    this.name = 'PrivacyError';
    this.code = code;
    this.token = token;
  }
}

const TOKEN_MESSAGES: Record<string, string> = {
  eligibility_policy_not_configured: 'New sign-ups are paused while Teklozy finalises its eligibility policy.',
  policies_not_in_effect: 'New sign-ups are paused until Teklozy publishes reviewed, effective Terms and Privacy Policy.',
  privacy_notice_acknowledgement_required: 'Please read the Privacy Policy and confirm you have read it.',
  age_declaration_required: 'Confirm your date of birth to continue.',
  below_minimum_age: 'You do not meet the minimum age to use this service.',
  verified_parental_consent_required: 'A parent or lawful guardian must complete verification first.',
  policy_acceptance_required: 'Please review and accept the current Terms, Privacy Policy and Community Guidelines.',
  consent_required: 'This needs your consent. You can give it below.',
  username_reserved: 'That username is reserved.',
};

export function toPrivacyError(error: unknown): PrivacyError {
  if (error instanceof PrivacyError) return error;
  const e = (error ?? {}) as { message?: string; code?: string; hint?: string };
  const message = e.message || 'Something went wrong. Please try again.';
  const token = message.split(/[\s:]/)[0];
  if (e.code === 'P0429' || /rate_limited/.test(message)) {
    return new PrivacyError(e.hint || 'Too many attempts. Please wait a little and try again.', e.code, 'rate_limited');
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return new PrivacyError('You appear to be offline. Nothing was changed.', e.code, 'offline');
  }
  if (TOKEN_MESSAGES[token]) return new PrivacyError(e.hint || TOKEN_MESSAGES[token], e.code, token);
  return new PrivacyError(message, e.code);
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isSupabaseConfigured) throw new PrivacyError('The privacy service is not configured in this environment.', undefined, 'not_configured');
  const { data, error } = await requireSupabase().rpc(fn, args);
  if (error) throw toPrivacyError(error);
  return data as T;
}

// Policies and notices ---------------------------------------------------------
export const getPolicyStatus = () => rpc<PolicyStatus>('get_my_policy_status');
export const acceptPolicies = (slugs: string[], context: 'application' | 'community_onboarding' | 'reacceptance' | 'settings') =>
  rpc<PolicyStatus>('accept_policies', { p_slugs: slugs, p_context: context });
export const acknowledgePeriodicNotice = () => rpc<void>('acknowledge_periodic_notice');

// Consent ------------------------------------------------------------------------
export const getConsents = () => rpc<ConsentState[]>('get_my_consents');
export const setConsent = (purpose: ConsentState['purpose'], granted: boolean, source: 'application' | 'resume_upload' | 'community_onboarding' | 'privacy_center') =>
  rpc<ConsentState[]>('set_consent', { p_purpose: purpose, p_granted: granted, p_source: source });

// Eligibility ----------------------------------------------------------------------
export const getEligibility = () => rpc<Eligibility>('get_my_eligibility');
export const declareBirthDate = (isoDate: string) => rpc<Eligibility>('declare_birth_date', { p_birth_date: isoDate });
export const requestParentalConsent = (guardianName: string, guardianEmail: string, relationship: 'parent' | 'lawful_guardian') =>
  rpc<{ id: string; guardian_code: string }>('request_parental_consent', { p_guardian_name: guardianName, p_guardian_email: guardianEmail, p_relationship: relationship });
export const confirmParentalConsent = (code: string, relationship: 'parent' | 'lawful_guardian') =>
  rpc<{ id: string; status: string }>('confirm_parental_consent', { p_guardian_code: code, p_relationship: relationship });
export const withdrawParentalConsent = (id: string) => rpc<void>('withdraw_parental_consent', { p_id: id });
export const listMyGuardianConsents = () =>
  rpc<Array<{ id: string; status: string; confirmed_at: string | null; verified_at: string | null; relationship: string }>>('list_my_guardian_consents');

// Rights -----------------------------------------------------------------------------
export const listMyRequests = () => rpc<PrivacyRequest[]>('list_my_privacy_requests');
export const submitPrivacyRequest = (type: Exclude<PrivacyRequest['request_type'], 'erasure'>, details: string) =>
  rpc<PrivacyRequest>('submit_privacy_request', { p_type: type, p_details: details });
export const requestErasure = (reason: string | null) => rpc<PrivacyRequest>('request_account_erasure', { p_reason: reason });
export const cancelRequest = (id: string) => rpc<PrivacyRequest>('cancel_privacy_request', { p_request_id: id });
export const exportMyData = () => rpc<Record<string, unknown>>('export_my_data_v2');
export const correctDetails = (fullName: string, institution: string) =>
  rpc<{ full_name: string; institution_name: string }>('correct_my_personal_details', { p_full_name: fullName, p_institution_name: institution });
export const setNominee = (name: string | null, relationship: string, email: string) =>
  rpc<{ nominee_name: string; relationship: string; contact_email: string } | null>('set_my_nominee', { p_name: name, p_relationship: relationship, p_email: email });

// Grievances ---------------------------------------------------------------------------
export async function listGrievanceCategories(): Promise<GrievanceCategory[]> {
  if (!isSupabaseConfigured) throw new PrivacyError('The complaint service is not configured in this environment.', undefined, 'not_configured');
  const { data, error } = await requireSupabase()
    .from('grievance_categories')
    .select('key, label, acknowledge_hours, resolve_hours, priority, provision, clock_event, internal_target_hours, requires_subject_attestation')
    .eq('staff_only', false)
    .order('acknowledge_hours', { ascending: true });
  if (error) throw toPrivacyError(error);
  return (data ?? []) as GrievanceCategory[];
}
export const submitGrievance = (input: {
  category: string;
  description: string;
  messageId?: string | null;
  contentLocation?: string | null;
  subjectUsername?: string | null;
  reporterName?: string | null;
  reporterEmail?: string | null;
  subjectAttested?: boolean;
  appealReference?: string | null;
}) =>
  rpc<GrievanceAck>('submit_grievance', {
    p_category: input.category,
    p_description: input.description,
    p_message_id: input.messageId ?? null,
    p_content_location: input.contentLocation ?? null,
    p_subject_username: input.subjectUsername ?? null,
    p_reporter_name: input.reporterName ?? null,
    p_reporter_email: input.reporterEmail ?? null,
    p_subject_attested: input.subjectAttested ?? false,
    p_appeal_reference: input.appealReference ?? null,
  });
export const getGrievanceStatus = (reference: string, trackingToken: string | null) =>
  rpc<GrievanceStatus | null>('get_grievance_status', { p_reference: reference, p_tracking_token: trackingToken });
export const listMyGrievances = () => rpc<Array<Omit<GrievanceStatus, 'events' | 'resolved_at'>>>('list_my_grievances');

// Staff (permission-checked on the server) -------------------------------------------------
export interface GrievanceQueueItem {
  id: string;
  reference: string;
  category: string;
  priority: 'urgent' | 'high' | 'normal';
  status: string;
  created_at: string;
  clock_started_at: string;
  acknowledge_due_at: string;
  resolve_due_at: string;
  target_due_at: string | null;
  overdue: boolean;
  escalated: boolean;
  assigned: boolean;
  assigned_to_me: boolean;
  has_message: boolean;
  is_appeal: boolean;
}
export const listGrievanceCases = (status: string | null = null) =>
  rpc<{ cases: GrievanceQueueItem[]; undelivered_notifications: number }>('list_grievance_cases', { p_status: status });
export const assignGrievanceCase = (id: string, assignee: string | null) => rpc<void>('assign_grievance_case', { p_case_id: id, p_assignee: assignee });
export const getGrievanceCase = (id: string) => rpc<Record<string, unknown>>('get_grievance_case', { p_case_id: id });
export const updateGrievanceCase = (input: {
  id: string;
  status: 'in_review' | 'action_taken' | 'no_action' | 'escalated' | 'closed';
  note: string;
  visibleToReporter: boolean;
  decision?: string | null;
  publicNote?: string | null;
  messageAction?: 'remove' | 'restore' | null;
}) =>
  rpc<void>('update_grievance_case', {
    p_case_id: input.id,
    p_status: input.status,
    p_note: input.note,
    p_visible_to_reporter: input.visibleToReporter,
    p_decision: input.decision ?? null,
    p_public_note: input.publicNote ?? null,
    p_message_action: input.messageAction ?? null,
  });
export const listPrivacyRequestsQueue = (status: string | null = null) =>
  rpc<Array<PrivacyRequest & { user_id: string | null; overdue: boolean; legal_hold: boolean }>>('list_privacy_requests', { p_status: status });
export const updatePrivacyRequest = (id: string, status: 'in_progress' | 'completed' | 'rejected', note: string, visible = true) =>
  rpc<void>('update_privacy_request', { p_request_id: id, p_status: status, p_note: note, p_visible_to_requester: visible });
