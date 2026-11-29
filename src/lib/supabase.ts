/**
 * Supabase client for the Teklozy site.
 *
 * The official @supabase/supabase-js client is the single owner of the auth
 * session: it persists, refreshes and broadcasts the session, and keeps the
 * Realtime connection's token in sync. Every other module must import
 * `supabase` (or the helpers below) instead of reading tokens itself.
 *
 * Never put a service-role key here or in any VITE_ variable.
 */
import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export type UserRole = 'student' | 'teacher' | 'management';
export type SupabaseUser = User;
export type SupabaseSession = Session;

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const STORAGE_KEY = 'teklozy-auth';
const PERSIST_PREF_KEY = 'teklozy-auth-persist';
const LEGACY_SESSION_KEY = 'teklozy_supabase_session';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// supabase-js consumes OAuth / recovery tokens from the URL hash asynchronously
// and then clears it, so capture what the page was opened with first.
const INITIAL_HASH = typeof window !== 'undefined' ? window.location.hash : '';
export function isPasswordRecoveryLink(): boolean {
  return INITIAL_HASH.includes('type=recovery');
}

/**
 * Errors returned to the redirect URL by Supabase Auth / the identity provider,
 * e.g. the user pressed "Cancel" on Google's consent screen (error=access_denied)
 * or an e-mail link expired (error_code=otp_expired). Read once at start-up.
 */
export function getAuthCallbackError(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(INITIAL_HASH.replace(/^#/, '') + '&' + window.location.search.replace(/^\?/, ''));
  const code = params.get('error_code') || params.get('error');
  if (!code) return null;
  if (code === 'access_denied' && !params.get('error_code')) return 'Sign-in was cancelled. You can try again or use e-mail and password.';
  if (code === 'otp_expired') return 'That e-mail link has expired or was already used. Request a new one below.';
  const description = (params.get('error_description') || '').replace(/\+/g, ' ').slice(0, 200);
  return description ? `Sign-in failed: ${description}` : 'Sign-in failed. Please try again.';
}

const authRedirectUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined);

/**
 * "Remember me" storage: the session lives in localStorage when remembered and
 * in sessionStorage otherwise. supabase-js reads/writes through this adapter.
 */
const rememberAwareStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
  },
  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    const remember = window.localStorage.getItem(PERSIST_PREF_KEY) !== 'session';
    (remember ? window.sessionStorage : window.localStorage).removeItem(key);
    (remember ? window.localStorage : window.sessionStorage).setItem(key, value);
  },
  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(key);
    window.sessionStorage.removeItem(key);
  },
};

/**
 * Bounded network calls: a stalled mobile connection must end in a clear error,
 * not a button that spins forever. File uploads get longer than API calls.
 */
export const API_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const timedFetch: typeof fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const ms = /\/storage\/v1\/object/.test(url) ? UPLOAD_TIMEOUT_MS : API_TIMEOUT_MS;
  // Works on browsers without AbortSignal.timeout/any (older iOS Safari).
  // Reported as AbortError so postgrest-js does not retry a timed-out GET three
  // more times (it retries network errors, but never aborts).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out after waiting for the server', 'AbortError')), ms);
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason);
    else outer.addEventListener('abort', () => controller.abort(outer.reason), { once: true });
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
};

function buildClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (typeof window !== 'undefined') {
    // Sessions from the previous hand-rolled client are not migrated; users sign in again once.
    window.localStorage.removeItem(LEGACY_SESSION_KEY);
    window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
  }
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storage: rememberAwareStorage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
    },
    realtime: { params: { eventsPerSecond: 10 } },
    global: { fetch: timedFetch },
  });
  // Keep Realtime authorised with the current access token after refreshes,
  // sign-in and sign-out (private channels are authorised with this JWT).
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
      client.realtime.setAuth(session?.access_token ?? null);
    }
    if (event === 'SIGNED_OUT') {
      client.removeAllChannels();
      client.realtime.setAuth(null);
    }
  });
  return client;
}

export const supabase: SupabaseClient | null = buildClient();

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
  }
  return supabase;
}

export async function getValidSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = await getValidSession();
  return session?.user ?? null;
}

export function onAuthChange(listener: (session: Session | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => listener(session));
  return () => data.subscription.unsubscribe();
}

export async function signIn(email: string, password: string, remember = true) {
  const client = requireSupabase();
  window.localStorage.setItem(PERSIST_PREF_KEY, remember ? 'local' : 'session');
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.session) throw new Error(error?.message || 'Sign-in failed.');
  return data.session;
}

export async function getUserRole(userId: string, _legacyAccessToken?: string): Promise<UserRole> {
  const client = requireSupabase();
  const { data, error } = await client.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.role) throw new Error('Your account profile is not ready yet. Please try again in a moment.');
  return data.role as UserRole;
}

export async function updatePassword(newPassword: string) {
  const client = requireSupabase();
  const session = await getValidSession();
  if (!session) throw new Error('Your password reset session has expired. Request a new reset email.');
  const { data, error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new Error(error.message);
  return data.user;
}

export async function requestPasswordReset(email: string) {
  const client = requireSupabase();
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: authRedirectUrl() });
  if (error) throw new Error(error.message);
  return {};
}

/**
 * Student self-registration. The account always starts as a `student`: the
 * database ignores any role in sign-up metadata (migration 202611300003).
 * When e-mail confirmation is on (recommended), no session is returned and the
 * user must open the verification link first.
 */
export async function signUpStudent(input: { fullName: string; email: string; password: string }): Promise<{ needsVerification: boolean }> {
  const client = requireSupabase();
  const fullName = input.fullName.trim().slice(0, 120);
  if (fullName.length < 2) throw new Error('Enter your full name.');
  if (input.password.length < 8) throw new Error('Use a password of at least 8 characters.');
  window.localStorage.setItem(PERSIST_PREF_KEY, 'local');
  const { data, error } = await client.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: { emailRedirectTo: authRedirectUrl(), data: { full_name: fullName } },
  });
  if (error) throw new Error(error.message);
  // With confirmation on, an existing address returns a user without
  // identities and no session (Supabase hides whether it exists); either way
  // the right next step is "check your e-mail".
  return { needsVerification: !data.session };
}

export async function resendVerificationEmail(email: string) {
  const client = requireSupabase();
  const { error } = await client.auth.resend({ type: 'signup', email: email.trim().toLowerCase(), options: { emailRedirectTo: authRedirectUrl() } });
  if (error) throw new Error(error.message);
}

/** Starts Google/GitHub sign-in. Resolves just before the browser leaves for the provider. */
export async function signInWithOAuth(provider: 'google' | 'github'): Promise<void> {
  const client = requireSupabase();
  window.localStorage.setItem(PERSIST_PREF_KEY, 'local');
  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: authRedirectUrl() } });
  if (error) {
    throw new Error(/provider is not enabled|Unsupported provider/i.test(error.message)
      ? `${provider === 'google' ? 'Google' : 'GitHub'} sign-in is not enabled yet. Please use e-mail and password.`
      : error.message);
  }
}

/**
 * supabase-js consumes OAuth/recovery tokens from the URL automatically
 * (detectSessionInUrl). This resolves once that has happened and reports
 * whether the page load was an OAuth callback.
 */
export async function completeOAuthCallback(): Promise<boolean> {
  if (typeof window === 'undefined' || !supabase) return false;
  const hadToken = INITIAL_HASH.includes('access_token=');
  if (!hadToken) return false;
  const session = await getValidSession();
  if (!session) return false;
  if (!isPasswordRecoveryLink()) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#login`);
  }
  return true;
}

export async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    // Clear local state even if the network call failed.
    await supabase.auth.signOut({ scope: 'local' });
  }
}

export async function submitContactMessage(input: {
  fullName: string;
  email: string;
  topic: string;
  message: string;
}) {
  const client = requireSupabase();
  const { error } = await client.from('contact_submissions').insert({
    full_name: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    topic: input.topic,
    message: input.message.trim(),
    source: 'landing_page',
  });
  if (error) throw new Error(error.message);
}
