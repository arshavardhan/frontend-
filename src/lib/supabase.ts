/**
 * Small, dependency-free Supabase client for this landing page.
 * Uses Supabase Auth and PostgREST over HTTPS. Never put a service-role key here.
 */
export type UserRole = 'student' | 'teacher' | 'management';

export interface SupabaseUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}

export interface SupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
  user: SupabaseUser;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';
const SESSION_KEY = 'teklozy_supabase_session';
const LOCAL_USERS_KEY = 'teklozy_local_users_v1';
export const AUTH_CHANGE_EVENT = 'teklozy-auth-change';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
// The browser-only demo login (accounts kept in localStorage) is for local
// development without a backend. A production build without Supabase settings
// must not silently let people "sign up" into this browser.
const LOCAL_DEMO_AUTH = !isSupabaseConfigured && Boolean(import.meta.env.DEV);

interface LocalUserRecord {
  id: string;
  email: string;
  password: string;
  role: UserRole;
  fullName: string;
  college?: string;
  phone?: string;
  teklozyId: string;
  createdAt: string;
}

export function generateTeklozyUserId(seed?: string): string {
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    const num = 10000 + (hash % 90000);
    return `TK-STU-2026-${num}`;
  }
  const num = Math.floor(10000 + Math.random() * 90000);
  return `TK-STU-2026-${num}`;
}

function getLocalUsers(): LocalUserRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? (JSON.parse(raw) as LocalUserRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalUsers(users: LocalUserRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // ignore storage quota errors
  }
}

function ensureConfigured() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
  }
}

function getSession(): SupabaseSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY) || window.sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) as SupabaseSession : null;
  } catch {
    return null;
  }
}

export function getCurrentSessionSync(): SupabaseSession | null {
  const session = getSession();
  if (!session) return null;
  if (session.expires_at && session.expires_at <= Date.now() / 1000) {
    return null;
  }
  return session;
}

function saveSession(session: SupabaseSession | null, remember = true) {
  if (typeof window === 'undefined') return;
  if (session) {
    const expiresAt = session.expires_at || (Date.now() / 1000 + (session.expires_in || 3600));
    const serialized = JSON.stringify({ ...session, expires_at: expiresAt });
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
    (remember ? window.localStorage : window.sessionStorage).setItem(SESSION_KEY, serialized);
  } else {
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
}

async function parseResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body.msg || body.message || body.error_description || body.error || 'The request could not be completed.';
    throw new Error(String(message));
  }
  return body as T;
}

async function authRequest<T>(path: string, payload?: unknown): Promise<T> {
  ensureConfigured();
  const response = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  return parseResponse<T>(response);
}

async function refreshSession(): Promise<SupabaseSession | null> {
  const current = getSession();
  if (!current?.refresh_token) return null;
  try {
    const refreshed = await authRequest<SupabaseSession>('/token?grant_type=refresh_token', {
      refresh_token: current.refresh_token,
    });
    saveSession(refreshed, Boolean(window.localStorage.getItem(SESSION_KEY)));
    return refreshed;
  } catch {
    saveSession(null);
    return null;
  }
}

export async function getValidSession(): Promise<SupabaseSession | null> {
  const current = getSession();
  if (!current) return null;
  if (current.expires_at && current.expires_at > Date.now() / 1000 + 60) return current;
  if (!isSupabaseConfigured) {
    saveSession(null);
    return null;
  }
  return refreshSession();
}

export async function signIn(email: string, password: string, remember = true) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isSupabaseConfigured && !LOCAL_DEMO_AUTH) ensureConfigured();
  if (LOCAL_DEMO_AUTH) {
    const users = getLocalUsers();
    const matched = users.find((u) => u.email === normalizedEmail && u.password === password);
    if (!matched) {
      throw new Error('Invalid email or password. If you are new, please create an account first.');
    }
    const session: SupabaseSession = {
      access_token: `local_${matched.id}`,
      refresh_token: `local_refresh_${matched.id}`,
      expires_in: 60 * 60 * 24 * 7,
      token_type: 'bearer',
      user: {
        id: matched.id,
        email: matched.email,
        user_metadata: {
          full_name: matched.fullName,
          role: matched.role,
          college: matched.college,
          phone: matched.phone,
          teklozy_id: matched.teklozyId,
        },
      },
    };
    saveSession(session, remember);
    return session;
  }

  const result = await authRequest<SupabaseSession>('/token?grant_type=password', {
    email: normalizedEmail,
    password,
  });
  saveSession(result, remember);
  return result;
}

export async function signUp(input: {
  fullName: string;
  email: string;
  password: string;
  role?: UserRole;
  college?: string;
  phone?: string;
  remember?: boolean;
}): Promise<{ session: SupabaseSession | null; needsEmailConfirmation: boolean }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const role: UserRole = input.role || 'student';
  const teklozyId = generateTeklozyUserId(normalizedEmail);

  if (!isSupabaseConfigured && !LOCAL_DEMO_AUTH) ensureConfigured();
  if (LOCAL_DEMO_AUTH) {
    const users = getLocalUsers();
    if (users.some((u) => u.email === normalizedEmail)) {
      throw new Error('An account with this email already exists. Please log in instead.');
    }
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const newUser: LocalUserRecord = {
      id,
      email: normalizedEmail,
      password: input.password,
      role,
      fullName: input.fullName.trim(),
      college: input.college?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      teklozyId,
      createdAt: new Date().toISOString(),
    };
    users.push(newUser);
    saveLocalUsers(users);

    const session: SupabaseSession = {
      access_token: `local_${id}`,
      refresh_token: `local_refresh_${id}`,
      expires_in: 60 * 60 * 24 * 7,
      token_type: 'bearer',
      user: {
        id,
        email: normalizedEmail,
        user_metadata: {
          full_name: newUser.fullName,
          role,
          college: newUser.college,
          phone: newUser.phone,
          teklozy_id: teklozyId,
        },
      },
    };
    saveSession(session, input.remember ?? true);
    return { session, needsEmailConfirmation: false };
  }

  const result = await authRequest<Partial<SupabaseSession> & { user?: SupabaseUser }>('/signup', {
    email: normalizedEmail,
    password: input.password,
    data: {
      full_name: input.fullName.trim(),
      // Ignored by the database (every self sign-up is a student); kept for
      // compatibility with older profile code.
      role: 'student',
      requested_role: 'student',
      college: input.college?.trim() || undefined,
      institution_name: input.college?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      teklozy_id: teklozyId,
    },
  });

  if (result.access_token && result.refresh_token && result.user) {
    const session = result as SupabaseSession;
    saveSession(session, input.remember ?? true);
    return { session, needsEmailConfirmation: false };
  }
  return { session: null, needsEmailConfirmation: true };
}

export async function getUserRole(userId: string, accessToken: string): Promise<UserRole> {
  if (!isSupabaseConfigured) {
    const session = getSession();
    const metaRole = session?.user?.user_metadata?.role as UserRole | undefined;
    if (metaRole) return metaRole;
    const localUser = getLocalUsers().find((u) => u.id === userId);
    if (localUser) return localUser.role;
    return 'student';
  }
  ensureConfigured();
  try {
    const url = new URL(`${SUPABASE_URL}/rest/v1/profiles`);
    url.searchParams.set('select', 'role');
    url.searchParams.set('id', `eq.${userId}`);
    url.searchParams.set('limit', '1');
    const response = await fetch(url.toString(), {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
    });
    if (response.ok) {
      const rows = (await response.json()) as Array<{ role: UserRole }>;
      if (rows[0]?.role) return rows[0].role;
    }
  } catch {
    // fall through
  }
  // The role comes from public.profiles only: user_metadata can be edited by
  // the user, so it never grants mentor or management screens.
  return 'student';
}

export async function updatePassword(newPassword: string) {
  const session = await getValidSession();
  if (!session) throw new Error('Your password reset session has expired. Request a new reset email.');
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: newPassword }),
  });
  return parseResponse<SupabaseUser>(response);
}

export async function requestPasswordReset(email: string) {
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
  return authRequest<{ message?: string }>(`/recover${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`, {
    email: email.trim().toLowerCase(),
  });
}

export function signInWithOAuth(provider: 'google' | 'github') {
  ensureConfigured();
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : '';
  window.location.assign(
    `${SUPABASE_URL}/auth/v1/authorize?provider=${provider}&redirect_to=${encodeURIComponent(redirectTo)}`
  );
}


export async function completeOAuthCallback(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  const oauthError = hashParams.get('error_description') || searchParams.get('error_description');
  if (oauthError) {
    throw new Error(oauthError);
  }
  if (!window.location.hash.includes('access_token=')) return false;

  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');
  if (!accessToken || !refreshToken) return false;
  ensureConfigured();
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
  });
  const user = await parseResponse<SupabaseUser>(response);
  const existingMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const enrichedUser: SupabaseUser = {
    ...user,
    user_metadata: {
      ...existingMeta,
      role: existingMeta.role || 'student',
      teklozy_id: existingMeta.teklozy_id || generateTeklozyUserId(user.email || user.id),
    },
  };
  const session: SupabaseSession = {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: Number(hashParams.get('expires_in') || 3600),
    token_type: hashParams.get('token_type') || 'bearer',
    user: enrichedUser,
  };
  saveSession(session);
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#login`);
  return true;
}

export async function signOut() {
  const session = await getValidSession();
  if (session && isSupabaseConfigured) {
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
    }).catch(() => undefined);
  }
  saveSession(null);
}

export interface UserProfileData {
  fullName: string;
  phone: string;
  college: string;
  degree: string;
  branch: string;
  year: string;
  location: string;
  githubUrl: string;
  linkedinUrl: string;
  portfolioUrl: string;
  bio: string;
  avatarUrl?: string;
}

const PROFILE_STORAGE_PREFIX = 'teklozy_profile_v1_';

export function getSavedProfile(userId: string): Partial<UserProfileData> {
  if (typeof window === 'undefined' || !userId) return {};
  try {
    const raw = window.localStorage.getItem(`${PROFILE_STORAGE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as Partial<UserProfileData>) : {};
  } catch {
    return {};
  }
}

export async function updateUserProfile(profile: UserProfileData): Promise<SupabaseSession | null> {
  const session = await getValidSession();
  if (!session) throw new Error('Please sign in to update your profile.');

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${PROFILE_STORAGE_PREFIX}${session.user.id}`, JSON.stringify(profile));
    } catch {
      // ignore storage quota errors
    }
  }

  const nextMeta: Record<string, unknown> = {
    ...(session.user.user_metadata || {}),
    full_name: profile.fullName.trim(),
    phone: profile.phone.trim(),
    college: profile.college.trim(),
    degree: profile.degree.trim(),
    branch: profile.branch.trim(),
    year: profile.year.trim(),
    location: profile.location.trim(),
    github_url: profile.githubUrl.trim(),
    linkedin_url: profile.linkedinUrl.trim(),
    portfolio_url: profile.portfolioUrl.trim(),
    bio: profile.bio.trim(),
  };

  if (isSupabaseConfigured) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ data: nextMeta }),
      });
    } catch {
      // keep local profile saved even if remote metadata sync fails
    }
  }

  const updatedSession: SupabaseSession = {
    ...session,
    user: {
      ...session.user,
      user_metadata: nextMeta,
    },
  };
  const isRemembered = typeof window !== 'undefined' && Boolean(window.localStorage.getItem(SESSION_KEY));
  saveSession(updatedSession, isRemembered);
  return updatedSession;
}

export async function submitContactMessage(input: {
  fullName: string;
  email: string;
  topic: string;
  message: string;
}) {
  ensureConfigured();
  const session = await getValidSession();
  const response = await fetch(`${SUPABASE_URL}/rest/v1/contact_submissions`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session?.access_token || SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({
      full_name: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      topic: input.topic,
      message: input.message.trim(),
      source: 'landing_page',
    }),
  });
  await parseResponse<unknown>(response);
}
