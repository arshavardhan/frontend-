import crypto from 'node:crypto';
import { confirmRazorpayPayment, hackathonFeePaise, recordHackathonPayment } from './razorpayHandler.js';
import { syncHackathonRegistrationToSheet } from './sheetsHandler.js';
import {
  getSupabaseConfig,
  randomPublicId,
  requireRole,
  serviceHeaders,
  serviceUnavailableIfNoServiceKey,
  verifySupabaseAccessToken,
} from './supabaseAuth.js';

export { verifySupabaseAccessToken };

function generateRegistrationId() {
  return randomPublicId('TK-EVT-2026-', 8, crypto.randomBytes);
}

// Must match src/lib/hackathonTerms.ts. The server records the version it
// knows, not whatever the browser sends.
export const HACKATHON_TERMS_VERSION = 'hackathon-2026-v3';

const LIMITS = { name: 100, teamName: 60, college: 150, text: 200, url: 300, email: 254 };
const tooLong = (value, max) => String(value || '').trim().length > max;
const phoneOk = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13 && !/[^\d\s+()-]/.test(String(value || ''));
};

function validateRegistrationPayload(body) {
  const errors = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!body || typeof body !== 'object') {
    return ['Invalid request body.'];
  }
  if (!String(body.fullName || '').trim()) errors.push('Team Leader full name is required.');
  if (!phoneOk(body.phone)) errors.push('Valid 10-digit Team Leader phone number is required.');
  if (!String(body.college || '').trim()) errors.push('Team Leader college name is required.');
  if (!String(body.teamName || '').trim()) errors.push('Team name is required.');
  if (tooLong(body.fullName, LIMITS.name) || tooLong(body.teamName, LIMITS.teamName) || tooLong(body.college, LIMITS.college)
    || tooLong(body.branch, LIMITS.text) || tooLong(body.currentYear, 20) || tooLong(body.challengeTitle, LIMITS.text)
    || tooLong(body.githubUrl, LIMITS.url) || tooLong(body.linkedinUrl, LIMITS.url)) {
    errors.push('One of the fields is too long.');
  }

  const teamSize = Number(body.teamSize);
  if (!Number.isInteger(teamSize) || teamSize < 2 || teamSize > 4) {
    errors.push('Team size must be between 2 and 4 participants.');
  }

  const domain = String(body.preferredDomain || '').trim();
  if (!['Agriculture', 'Medical', 'Finance'].includes(domain)) {
    errors.push('Please select a valid hackathon track (Agriculture, Medical, or Finance).');
  }

  if (!String(body.challengeTitle || body.motivation || '').trim()) {
    errors.push('Selected challenge is required.');
  }

  if (body.termsAccepted !== true) {
    errors.push('You must accept the Hackathon Terms & Conditions (including the Non-Refundable Fee Policy).');
  }

  const members = Array.isArray(body.teamMembers) ? body.teamMembers : [];
  if (teamSize >= 2 && members.length < teamSize - 1) {
    errors.push(`Details for all ${teamSize - 1} additional team members are required.`);
  }

  for (let i = 0; i < Math.max(0, teamSize - 1); i++) {
    const m = members[i] || {};
    const num = i + 2;
    if (!String(m.name || '').trim()) errors.push(`Member ${num} full name is required.`);
    if (!emailRegex.test(String(m.email || '').trim()) || tooLong(m.email, LIMITS.email)) errors.push(`Member ${num} valid email is required.`);
    if (!phoneOk(m.phone)) errors.push(`Member ${num} valid 10-digit phone is required.`);
    if (!String(m.college || '').trim()) errors.push(`Member ${num} college name is required.`);
    if (tooLong(m.name, LIMITS.name) || tooLong(m.college, LIMITS.college) || tooLong(m.department, LIMITS.text)
      || tooLong(m.year, 20) || tooLong(m.github, LIMITS.url) || tooLong(m.linkedin, LIMITS.url)) {
      errors.push(`Member ${num}: one of the fields is too long.`);
    }
  }

  return errors;
}

function toRegistrationResponse(saved, body = {}, fallbackMembers = []) {
  const [domainPart, challengePart] = String(saved.track || '').split(' — ');
  return {
    id: saved.registration_id || saved.id,
    dbId: saved.id,
    eventId: saved.event_id || 'teklozy-hackathon-2026',
    eventTitle: saved.event_title || 'Teklozy Hackathon 2026',
    studentId: saved.user_id,
    fullName: saved.team_leader_name,
    email: saved.email,
    phone: saved.phone,
    college: saved.college,
    degree: body.degree || 'B.Tech / Undergraduate',
    branch: saved.leader_department || body.branch || '',
    currentYear: saved.leader_year || body.currentYear || '',
    location: 'Chalapathi Institute of Engineering and Technology, Guntur',
    participationType: 'Team',
    teamName: saved.team_name,
    teamSize: saved.team_size,
    teamMembers: saved.participants || fallbackMembers,
    preferredDomain: domainPart || '',
    challengeTitle: challengePart || '',
    technicalSkills: Array.isArray(body.technicalSkills) ? body.technicalSkills : [],
    experienceLevel: body.experienceLevel || 'Intermediate',
    githubUrl: saved.leader_github || undefined,
    linkedinUrl: saved.leader_linkedin || undefined,
    motivation: `Selected Challenge: ${challengePart || ''} (${domainPart || ''})`,
    paymentAmount: Number(saved.total_fee),
    paymentStatus: saved.payment_status,
    paymentReference: saved.payment_reference || undefined,
    status: saved.registration_status || 'Submitted',
    createdAt: saved.created_at,
    updatedAt: saved.updated_at,
  };
}

export async function handleHackathonRegistration({ body, authHeader, env = process.env, razorpayClient = null }) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Authentication required. Please log in with Google, GitHub, or email first.' } };
  }

  const unavailable = serviceUnavailableIfNoServiceKey(env);
  if (unavailable) return unavailable;

  const verifiedUser = await verifySupabaseAccessToken(token, env);
  if (!verifiedUser) {
    return { statusCode: 401, body: { ok: false, error: 'Your login session is invalid or expired. Please log in again.' } };
  }
  const accountEmail = String(verifiedUser.email || '').trim().toLowerCase();
  if (!accountEmail) {
    return { statusCode: 400, body: { ok: false, error: 'Your account has no verified e-mail address.' } };
  }

  const { supabaseUrl } = getSupabaseConfig(env);
  // Writes are server-only (RLS denies students), so use the service role.
  const dbHeaders = serviceHeaders(env);

  // The team leader is always the signed-in account; the e-mail sent by the
  // browser is ignored.
  const findExisting = async () => {
    const dupUrl = new URL(`${supabaseUrl}/rest/v1/hackathon_registrations`);
    dupUrl.searchParams.set('select', 'id,registration_id,email,team_name,registration_status,payment_status,payment_reference,user_id');
    dupUrl.searchParams.set('or', `(user_id.eq.${verifiedUser.id},email.eq.${JSON.stringify(accountEmail)})`);
    dupUrl.searchParams.set('event_id', 'eq.teklozy-hackathon-2026');
    dupUrl.searchParams.set('limit', '1');
    const dupRes = await fetch(dupUrl.toString(), { headers: dbHeaders });
    if (!dupRes.ok) throw new Error('Could not check existing registrations.');
    const rows = await dupRes.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  };
  const duplicateResponse = (row) => ({
    statusCode: 409,
    body: {
      ok: false,
      error: `You already have a hackathon registration (${row.registration_id || row.id}) for team "${row.team_name}".`,
      existingRegistrationId: row.registration_id || row.id,
    },
  });

  if (body?.checkDuplicateOnly === true) {
    const existing = await findExisting();
    if (existing) return duplicateResponse(existing);
    return { statusCode: 200, body: { ok: true, eligible: true } };
  }

  const validationErrors = validateRegistrationPayload(body);
  if (validationErrors.length > 0) {
    return { statusCode: 400, body: { ok: false, error: validationErrors[0], errors: validationErrors } };
  }

  const leaderEmail = accountEmail;
  const teamSize = Number(body.teamSize);
  const totalFee = hackathonFeePaise(teamSize) / 100;

  // 1. Payment is required, and is confirmed with Razorpay on the server
  //    (signature, order owner, amount for this team size, captured). The
  //    browser's own claims about payment are ignored.
  if (!body.razorpay_order_id || !body.razorpay_payment_id || !body.razorpay_signature) {
    return { statusCode: 402, body: { ok: false, error: 'Payment is required to register. Your place is not confirmed.' } };
  }
  const paymentId = String(body.razorpay_payment_id).trim();

  // Retry-safe: if this exact payment already created a registration for this
  // account (e.g. the browser lost the first response), return it again.
  const byPayment = await fetch(
    `${supabaseUrl}/rest/v1/hackathon_registrations?select=*&payment_reference=eq.${encodeURIComponent(paymentId)}&limit=1`,
    { headers: dbHeaders },
  );
  if (byPayment.ok) {
    const rows = await byPayment.json().catch(() => []);
    if (Array.isArray(rows) && rows[0]) {
      if (rows[0].user_id !== verifiedUser.id) {
        return { statusCode: 409, body: { ok: false, error: 'This payment has already been used for another registration.' } };
      }
      return { statusCode: 200, body: { ok: true, registration: toRegistrationResponse(rows[0], body), sheetsSync: { synced: Boolean(rows[0].sheets_synced), error: null }, replayed: true } };
    }
  }

  const existing = await findExisting();
  if (existing) {
    const dup = duplicateResponse(existing);
    dup.body.error += ` If you were charged again, keep your payment ID (${paymentId}) and contact the organisers for a refund of the duplicate payment.`;
    return dup;
  }

  const confirmation = await confirmRazorpayPayment({ body, userId: verifiedUser.id, teamSize, env, razorpayClient });
  if (!confirmation.ok) {
    return { statusCode: confirmation.statusCode, body: { ok: false, error: confirmation.error } };
  }
  const paymentStatus = 'Paid';
  const registrationStatus = 'Confirmed';
  const paymentReference = confirmation.paymentId;

  // 3. Build record & insert into public.hackathon_registrations
  const registrationId = generateRegistrationId();
  const now = new Date().toISOString();
  const normalizedMembers = (body.teamMembers || []).slice(0, teamSize - 1).map((m, idx) => ({
    name: String(m.name || '').trim(),
    email: String(m.email || '').trim().toLowerCase(),
    phone: String(m.phone || '').trim(),
    college: String(m.college || '').trim(),
    department: String(m.department || '').trim(),
    year: String(m.year || '').trim(),
    github: String(m.github || '').trim(),
    linkedin: String(m.linkedin || '').trim(),
    role: m.role || `Member ${idx + 2}`,
  }));

  const trackDomain = String(body.preferredDomain).trim();
  const trackChallenge = String(body.challengeTitle || body.motivation || '').trim();
  const combinedTrack = trackChallenge ? `${trackDomain} — ${trackChallenge}` : trackDomain;

  const dbRow = {
    registration_id: registrationId,
    user_id: verifiedUser.id,
    event_id: 'teklozy-hackathon-2026',
    event_title: 'Teklozy Hackathon 2026',
    team_name: String(body.teamName).trim(),
    team_size: teamSize,
    track: combinedTrack,
    team_leader_name: String(body.fullName).trim(),
    email: leaderEmail,
    phone: String(body.phone).trim(),
    college: String(body.college).trim(),
    leader_department: String(body.branch || '').trim() || null,
    leader_year: String(body.currentYear || '').trim() || null,
    leader_github: String(body.githubUrl || '').trim() || null,
    leader_linkedin: String(body.linkedinUrl || '').trim() || null,
    participants: normalizedMembers,
    total_fee: totalFee,
    payment_status: paymentStatus,
    payment_reference: paymentReference,
    razorpay_order_id: confirmation.orderId,
    registration_status: registrationStatus,
    terms_version: HACKATHON_TERMS_VERSION,
    sheets_synced: false,
    created_at: now,
    updated_at: now,
  };

  const insertRes = await fetch(`${supabaseUrl}/rest/v1/hackathon_registrations`, {
    method: 'POST',
    headers: {
      ...dbHeaders,
      Prefer: 'return=representation',
    },
    body: JSON.stringify(dbRow),
  });

  if (!insertRes.ok) {
    const errBody = await insertRes.json().catch(() => ({}));
    console.error('[Teklozy Registration] insert failed after payment', paymentReference, verifiedUser.id, errBody.code, errBody.message);
    if (errBody.code === '23505') {
      return { statusCode: 409, body: { ok: false, error: `A registration already exists for this account or payment. Your payment ID is ${paymentReference}; contact the organisers if you were charged twice.` } };
    }
    return {
      statusCode: 500,
      body: { ok: false, error: `Your payment was received (payment ID ${paymentReference}) but we could not save the registration. Please retry; if it keeps failing, contact the organisers with this payment ID.` },
    };
  }

  const insertedRows = await insertRes.json().catch(() => [dbRow]);
  const saved = Array.isArray(insertedRows) && insertedRows[0] ? insertedRows[0] : dbRow;
  await recordHackathonPayment({
    paymentId: paymentReference,
    orderId: confirmation.orderId,
    userId: verifiedUser.id,
    amountPaise: confirmation.amountPaise,
    status: 'captured',
    event: 'register.saved',
    registrationId: saved.registration_id || registrationId,
  }, env);

  const registrationResponse = toRegistrationResponse(saved, body, normalizedMembers);

  // 4. Sync to Google Sheet ("Hackathon - 19-20/2026" -> "Registrations") non-destructively
  let sheetsSync;
  try {
    if (!env.GOOGLE_HACKATHON_SHEET_ID) {
      throw new Error('GOOGLE_HACKATHON_SHEET_ID is not configured.');
    }
    const sheetRes = await syncHackathonRegistrationToSheet(registrationResponse, env);
    sheetsSync = { synced: Boolean(sheetRes), error: null };

    await fetch(`${supabaseUrl}/rest/v1/hackathon_registrations?id=eq.${encodeURIComponent(saved.id || registrationId)}`, {
      method: 'PATCH',
      headers: dbHeaders,
      body: JSON.stringify({
        sheets_synced: true,
        sheets_sync_error: null,
        sheets_synced_at: new Date().toISOString(),
      }),
    }).catch(() => undefined);
  } catch (sheetErr) {
    const msg = sheetErr instanceof Error ? sheetErr.message : 'Google Sheets sync failed.';
    // The sheet error stays on the server (it can contain Google API details).
    sheetsSync = { synced: false, error: null };
    console.error('[Teklozy Sheets Sync Error]', saved.id, msg);

    await fetch(`${supabaseUrl}/rest/v1/hackathon_registrations?id=eq.${encodeURIComponent(saved.id || registrationId)}`, {
      method: 'PATCH',
      headers: dbHeaders,
      body: JSON.stringify({
        sheets_synced: false,
        sheets_sync_error: msg,
      }),
    }).catch(() => undefined);
  }

  return {
    statusCode: 201,
    body: {
      ok: true,
      registration: registrationResponse,
      sheetsSync,
    },
  };
}

export async function handleRetryHackathonSheetsSync({ authHeader, env = process.env }) {
  const auth = await requireRole(authHeader, ['management'], env);
  if (auth.error) return auth.error;
  if (!env.GOOGLE_HACKATHON_SHEET_ID) {
    return { statusCode: 400, body: { ok: false, error: 'GOOGLE_HACKATHON_SHEET_ID is not configured.' } };
  }
  const { supabaseUrl } = getSupabaseConfig(env);
  const dbHeaders = serviceHeaders(env);

  const fetchUrl = `${supabaseUrl}/rest/v1/hackathon_registrations?sheets_synced=eq.false&order=created_at.asc`;
  const res = await fetch(fetchUrl, { headers: dbHeaders });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return { statusCode: res.status, body: { ok: false, error: err.message || 'Failed to read unsynced registrations.' } };
  }

  const rows = await res.json();
  const results = [];
  for (const r of rows) {
    const [domainPart, challengePart] = String(r.track || '').split(' — ');
    const regObj = {
      id: r.registration_id || r.id,
      createdAt: r.created_at,
      teamName: r.team_name,
      fullName: r.team_leader_name || r.leader_name,
      email: r.email || r.leader_email,
      phone: r.phone || r.leader_phone,
      college: r.college || r.leader_college,
      preferredDomain: domainPart || r.challenge_domain || '',
      challengeTitle: challengePart || r.challenge_name || '',
      teamSize: r.team_size,
      teamMembers: r.participants || [],
      paymentStatus: r.payment_status,
      paymentReference: r.payment_reference || '',
      status: r.registration_status || r.status || 'Submitted',
      githubUrl: r.leader_github || '',
      linkedinUrl: r.leader_linkedin || '',
    };
    try {
      const sheetRes = await syncHackathonRegistrationToSheet(regObj, env);
      await fetch(`${supabaseUrl}/rest/v1/hackathon_registrations?id=eq.${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        headers: dbHeaders,
        body: JSON.stringify({
          sheets_synced: true,
          sheets_sync_error: null,
          sheets_synced_at: new Date().toISOString(),
        }),
      });
      results.push({ id: r.id, synced: true, duplicate: Boolean(sheetRes?.duplicate) });
    } catch (err) {
      results.push({ id: r.id, synced: false, error: err instanceof Error ? err.message : 'Sync failed' });
    }
  }

  return { statusCode: 200, body: { ok: true, count: rows.length, results } };
}
