// Server-side Supabase helpers shared by the /api handlers.
// The service-role key is read from server environment variables only and is
// never sent to the browser.

export function getSupabaseConfig(env = process.env) {
  const supabaseUrl = (env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
  const anonKey = (env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim();
  // SUPABASE_SECRET_KEY (sb_secret_...) or the legacy SUPABASE_SERVICE_ROLE_KEY.
  const serviceRoleKey = (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !anonKey) {
    throw new Error('Supabase URL or Anon Key is not configured on the server.');
  }
  return { supabaseUrl, anonKey, serviceRoleKey };
}

// Database writes are server-only (migration 202612050001), so every write
// handler needs the service-role key. Returns a ready-to-send 503 when absent.
export function serviceUnavailableIfNoServiceKey(env = process.env) {
  const { serviceRoleKey } = getSupabaseConfig(env);
  if (serviceRoleKey) return null;
  console.error('[Teklozy] SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not configured on the server.');
  return { statusCode: 503, body: { ok: false, error: 'This service is temporarily unavailable. Please try again later.' } };
}

// The same key goes in both headers. This works with the legacy JWT
// service_role key and with the new secret keys (sb_secret_...), which
// Supabase accepts in Authorization only when it equals the apikey header.
export function serviceHeaders(env = process.env) {
  const { serviceRoleKey } = getSupabaseConfig(env);
  return { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' };
}

export async function verifySupabaseAccessToken(accessToken, env = process.env) {
  if (!accessToken) return null;
  const { supabaseUrl, anonKey } = getSupabaseConfig(env);
  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const user = await res.json();
  if (!user?.id) return null;
  return user;
}

export const bearerToken = (authHeader) => String(authHeader || '').replace(/^Bearer\s+/i, '').trim();

// Role comes ONLY from public.profiles (not from user_metadata, which the
// user can change). Requires the service-role key.
export async function getProfileRole(userId, env = process.env) {
  const { supabaseUrl, serviceRoleKey } = getSupabaseConfig(env);
  if (!serviceRoleKey || !userId) return null;
  const url = new URL(`${supabaseUrl}/rest/v1/profiles`);
  url.searchParams.set('select', 'role');
  url.searchParams.set('id', `eq.${userId}`);
  url.searchParams.set('limit', '1');
  const res = await fetch(url.toString(), { headers: serviceHeaders(env) });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => []);
  return String(rows?.[0]?.role || '').toLowerCase() || null;
}

// Verifies the bearer token and requires one of the given profile roles.
// Returns { user } or { error: { statusCode, body } }.
export async function requireRole(authHeader, roles, env = process.env) {
  const token = bearerToken(authHeader);
  if (!token) return { error: { statusCode: 401, body: { ok: false, error: 'Authentication required.' } } };
  const unavailable = serviceUnavailableIfNoServiceKey(env);
  if (unavailable) return { error: unavailable };
  const user = await verifySupabaseAccessToken(token, env);
  if (!user) return { error: { statusCode: 401, body: { ok: false, error: 'Invalid or expired access token.' } } };
  const role = await getProfileRole(user.id, env);
  if (!roles.includes(role)) return { error: { statusCode: 403, body: { ok: false, error: 'Forbidden.' } } };
  return { user, role };
}

// Unguessable public identifiers (TK-EVT-2026-XXXXXXXX). Crockford base32
// without I, L, O, U so IDs read clearly on passes.
const ID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function randomPublicId(prefix, length = 8, randomBytes) {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ID_ALPHABET[bytes[i] % 32];
  return `${prefix}${out}`;
}
