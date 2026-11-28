// Classifies server errors so the UI can show actionable states.

export type CommunityErrorKind =
  | 'offline'
  | 'session_expired'
  | 'forbidden'
  | 'rate_limited'
  | 'timed_out'
  | 'read_only'
  | 'blocked'
  | 'validation'
  | 'conflict'
  | 'not_configured'
  | 'server';

export class CommunityError extends Error {
  kind: CommunityErrorKind;
  code?: string;
  retryable: boolean;

  constructor(kind: CommunityErrorKind, message: string, code?: string) {
    super(message);
    this.name = 'CommunityError';
    this.kind = kind;
    this.code = code;
    this.retryable = kind === 'offline' || kind === 'server' || kind === 'rate_limited';
  }
}

const FRIENDLY: Record<string, string> = {
  forbidden: 'You do not have access to this conversation.',
  timed_out: 'You are timed out in this club and cannot post right now.',
  read_only_channel: 'Only club leads can post in this channel.',
  channel_archived: 'This channel is archived.',
  blocked: 'Messaging is unavailable because one of you has blocked the other.',
  request_pending: 'Your message request was sent. You can send more once it is accepted.',
  request_pending_accept: 'Accept this message request to reply.',
  request_declined: 'This message request was declined.',
  message_too_long: 'Messages are limited to 4000 characters.',
  message_empty: 'Write a message first.',
  idempotency_key_reused: 'This message conflicts with one already sent. Please retry as a new message.',
  username_taken: 'That username is already taken.',
  username_reserved: 'That username is reserved.',
  username_already_set: 'You have already chosen a username.',
  invalid_username_format: 'Use 3–24 letters, numbers or underscores.',
};

const PRIVACY_GATES: Record<string, string> = {
  policy_acceptance_required: 'Review and accept the updated Terms and Community Guidelines (banner above) to keep posting.',
  consent_required: 'You withdrew consent to community participation. Re-enable it in the Privacy Center to post.',
  eligibility_policy_not_configured: 'New community sign-ups are paused while Teklozy finalises its eligibility policy.',
  age_declaration_required: 'Confirm your date of birth in the Privacy Center to continue.',
  below_minimum_age: 'You do not meet the minimum age to use the community.',
  verified_parental_consent_required: 'A parent or guardian must complete verification before you can join.',
  username_reserved: 'That username is reserved.',
};

export function toCommunityError(error: unknown, fallback = 'Something went wrong. Please try again.'): CommunityError {
  if (error instanceof CommunityError) return error;
  const e = (error ?? {}) as { message?: string; code?: string; hint?: string; status?: number; name?: string };
  const message = e.message || '';
  const code = e.code;

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) {
    return new CommunityError('offline', 'You appear to be offline. We will keep your draft and retry when you reconnect.', code);
  }
  if (code === 'PGRST301' || code === '28000' || /JWT expired|invalid JWT|not authenticated|Auth session missing/i.test(message) || e.status === 401) {
    return new CommunityError('session_expired', 'Your session has expired. Please sign in again.', code);
  }
  if (/rate_limited/.test(message) || code === 'P0429') {
    return new CommunityError('rate_limited', e.hint || 'You are doing that too quickly. Please wait a few seconds.', code);
  }
  const token = message.split(/[\s:]/)[0];
  // Privacy gates raised by the server carry an actionable hint.
  if (PRIVACY_GATES[token]) return new CommunityError('forbidden', e.hint || PRIVACY_GATES[token], code);
  if (FRIENDLY[token]) {
    const kind: CommunityErrorKind =
      token === 'timed_out' ? 'timed_out'
        : token === 'read_only_channel' ? 'read_only'
        : token === 'blocked' ? 'blocked'
        : token === 'forbidden' ? 'forbidden'
        : token === 'idempotency_key_reused' ? 'conflict'
        : token.startsWith('request_') || token === 'channel_archived' ? 'forbidden'
        : 'validation';
    return new CommunityError(kind, FRIENDLY[token], code);
  }
  if (code === '42501' || /permission denied/i.test(message)) {
    return new CommunityError('forbidden', message && !/permission denied/i.test(message) ? message : FRIENDLY.forbidden, code);
  }
  if (code === 'P0403') return new CommunityError('forbidden', message || FRIENDLY.forbidden, code);
  if (code && /^(22|23)/.test(code)) return new CommunityError('validation', message || fallback, code);
  if (/not configured/i.test(message)) return new CommunityError('not_configured', message, code);
  return new CommunityError('server', message || fallback, code);
}
