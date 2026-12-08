import { verifyRazorpayOrderAndPayment, FEE_PER_PARTICIPANT_INR } from './razorpayHandler.js';
import {
  generateRandomCode,
  getProfileRole,
  getSupabaseConfig,
  serviceHeaders,
  verifySupabaseAccessToken,
} from './supabaseAuth.js';
import { syncHackathonRegistrationToSheet } from './sheetsHandler.js';

export { verifySupabaseAccessToken };

function generateRegistrationId() {
  return `TK-EVT-2026-${generateRandomCode(8)}`;
}

function validateRegistrationPayload(body) {
  const errors = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!body || typeof body !== 'object') {
    return ['Invalid request body.'];
  }
  if (!String(body.fullName || '').trim()) errors.push('Team Leader full name is required.');
  if (!emailRegex.test(String(body.email || '').trim())) errors.push('Valid Team Leader email is required.');
  if (String(body.phone || '').replace(/\D/g, '').length < 10) errors.push('Valid 10-digit Team Leader phone number is required.');
  if (!String(body.college || '').trim()) errors.push('Team Leader college name is required.');
  if (!String(body.teamName || '').trim()) errors.push('Team name is required.');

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
    if (!emailRegex.test(String(m.email || '').trim())) errors.push(`Member ${num} valid email is required.`);
    if (String(m.phone || '').replace(/\D/g, '').length < 10) errors.push(`Member ${num} valid 10-digit phone is required.`);
    if (!String(m.college || '').trim()) errors.push(`Member ${num} college name is required.`);
  }

  return errors;
}

export async function handleHackathonRegistration({ body, authHeader, env = process.env }) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Authentication required. Please log in with Google, GitHub, or email first.' } };
  }

  const verifiedUser = await verifySupabaseAccessToken(token, env);
  if (!verifiedUser) {
    return { statusCode: 401, body: { ok: false, error: 'Your login session is invalid or expired. Please log in again.' } };
  }

  const { supabaseUrl, anonKey, serviceRoleKey } = getSupabaseConfig(env);
  const dbHeaders = serviceRoleKey ? serviceHeaders(env) : {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (body?.checkDuplicateOnly === true) {
    const checkEmail = String(body.email || verifiedUser.email || '').trim().toLowerCase();
    const dupUrl = new URL(`${supabaseUrl}/rest/v1/hackathon_registrations`);
    dupUrl.searchParams.set('select', 'id,registration_id,email,team_name,registration_status');
    dupUrl.searchParams.set(
      'or',
      checkEmail ? `(user_id.eq.${verifiedUser.id},email.eq.${checkEmail})` : `(user_id.eq.${verifiedUser.id})`
    );
    dupUrl.searchParams.set('limit', '1');

    const dupRes = await fetch(dupUrl.toString(), { headers: dbHeaders });
    if (dupRes.ok) {
      const existingRows = await dupRes.json();
      if (Array.isArray(existingRows) && existingRows.length > 0) {
        const existingRegId = existingRows[0].registration_id || existingRows[0].id;
        return {
          statusCode: 409,
          body: {
            ok: false,
            error: `You already have a hackathon registration (${existingRegId}) for team "${existingRows[0].team_name}".`,
            existingRegistrationId: existingRegId,
          },
        };
      }
    }
    return { statusCode: 200, body: { ok: true, eligible: true } };
  }

  const validationErrors = validateRegistrationPayload(body);
  if (validationErrors.length > 0) {
    return { statusCode: 400, body: { ok: false, error: validationErrors[0], errors: validationErrors } };
  }

  const leaderEmail = String(verifiedUser.email || body.email).trim().toLowerCase();
  const teamSize = Number(body.teamSize);
  const totalFee = teamSize * FEE_PER_PARTICIPANT_INR;

  // 1. Duplicate registration check in Supabase (retry-safe for same Razorpay payment)
  const dupUrl = new URL(`${supabaseUrl}/rest/v1/hackathon_registrations`);
  dupUrl.searchParams.set('select', '*');
  dupUrl.searchParams.set('or', `(user_id.eq.${verifiedUser.id},email.eq.${leaderEmail})`);
  dupUrl.searchParams.set('limit', '1');

  const dupRes = await fetch(dupUrl.toString(), { headers: dbHeaders });
  if (dupRes.ok) {
    const existingRows = await dupRes.json();
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      const existing = existingRows[0];
      const existingRegId = existing.registration_id || existing.id;
      const incomingPayId = String(body.razorpay_payment_id || '').trim();
      if (incomingPayId && existing.user_id === verifiedUser.id && existing.payment_reference === incomingPayId) {
        return {
          statusCode: 200,
          body: {
            ok: true,
            idempotent: true,
            registration: {
              id: existingRegId,
              dbId: existing.id,
              eventId: existing.event_id || 'teklozy-hackathon-2026',
              eventTitle: existing.event_title || 'Teklozy Hackathon 2026',
              studentId: existing.user_id,
              fullName: existing.team_leader_name,
              email: existing.email,
              phone: existing.phone,
              college: existing.college,
              degree: body.degree || 'B.Tech / Undergraduate',
              branch: existing.leader_department || body.branch || '',
              currentYear: existing.leader_year || body.currentYear || '',
              location: 'Chalapathi Institute of Engineering and Technology, Guntur',
              participationType: 'Team',
              teamName: existing.team_name,
              teamSize: existing.team_size,
              teamMembers: existing.participants || [],
              preferredDomain: String(body.preferredDomain || ''),
              challengeTitle: String(body.challengeTitle || ''),
              motivation: String(body.motivation || ''),
              paymentAmount: existing.total_fee,
              paymentStatus: existing.payment_status,
              paymentReference: existing.payment_reference || undefined,
              status: existing.registration_status || 'Confirmed',
              createdAt: existing.created_at,
              updatedAt: existing.updated_at,
            },
          },
        };
      }
      return {
        statusCode: 409,
        body: {
          ok: false,
          error: `You already have a hackathon registration (${existingRegId}) for team "${existing.team_name}".`,
          existingRegistrationId: existingRegId,
        },
      };
    }
  }

  // 2. Trusted server-side payment verification (never trust frontend payment-success claims)
  let paymentStatus = 'Pending';
  let registrationStatus = 'Submitted';
  let paymentReference = body.orderId ? String(body.orderId).trim() : null;

  const hasRazorpayServerKeys = Boolean((env.RAZORPAY_KEY_ID || '').trim() && (env.RAZORPAY_KEY_SECRET || '').trim());
  if (!hasRazorpayServerKeys) {
    return {
      statusCode: 503,
      body: { ok: false, error: 'Online payment is not available right now.' },
    };
  }
  if (hasRazorpayServerKeys) {
    if (!body.razorpay_order_id || !body.razorpay_payment_id || !body.razorpay_signature) {
      return {
        statusCode: 400,
        body: { ok: false, error: 'Verified Razorpay payment is required to complete registration.' },
      };
    }
    const rzpCheck = await verifyRazorpayOrderAndPayment({
      razorpay_order_id: body.razorpay_order_id,
      razorpay_payment_id: body.razorpay_payment_id,
      razorpay_signature: body.razorpay_signature,
      userId: verifiedUser.id,
      teamSize,
      env,
    });
    if (!rzpCheck.valid) {
      return {
        statusCode: rzpCheck.statusCode || 400,
        body: { ok: false, error: rzpCheck.error || 'Invalid Razorpay payment.' },
      };
    }
    paymentStatus = 'Paid';
    registrationStatus = 'Confirmed';
    paymentReference = rzpCheck.paymentId;
  }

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
    registration_status: registrationStatus,
    terms_version: String(body.termsVersion || 'hackathon-2026-v2'),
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
    return {
      statusCode: insertRes.status >= 400 ? insertRes.status : 500,
      body: {
        ok: false,
        error: errBody.message || errBody.hint || 'Failed to save hackathon registration to Supabase.',
        code: errBody.code,
      },
    };
  }

  const insertedRows = await insertRes.json().catch(() => [dbRow]);
  const saved = Array.isArray(insertedRows) && insertedRows[0] ? insertedRows[0] : dbRow;

  const registrationResponse = {
    id: saved.registration_id || registrationId || saved.id,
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
    teamMembers: saved.participants || normalizedMembers,
    preferredDomain: trackDomain,
    challengeTitle: trackChallenge,
    technicalSkills: Array.isArray(body.technicalSkills) ? body.technicalSkills : [],
    experienceLevel: body.experienceLevel || 'Intermediate',
    githubUrl: saved.leader_github || undefined,
    linkedinUrl: saved.leader_linkedin || undefined,
    motivation: `Selected Challenge: ${trackChallenge} (${trackDomain})`,
    paymentAmount: saved.total_fee,
    paymentStatus: saved.payment_status,
    paymentReference: saved.payment_reference || undefined,
    status: saved.registration_status || registrationStatus,
    createdAt: saved.created_at,
    updatedAt: saved.updated_at,
  };

  // 4. Sync to Google Sheet ("Hackathon - 19-20/2026" -> "Registrations") non-destructively
  let sheetsSync = { synced: false, error: null };
  try {
    if (!env.GOOGLE_HACKATHON_SHEET_ID) {
      throw new Error('GOOGLE_HACKATHON_SHEET_ID is not configured.');
    }
    const sheetRes = await syncHackathonRegistrationToSheet(registrationResponse, env);
    sheetsSync = { synced: true, error: null, details: sheetRes };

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
    sheetsSync = { synced: false, error: msg };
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
  const { supabaseUrl, anonKey, serviceRoleKey } = getSupabaseConfig(env);
  const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Authentication required to sync pending registrations.' } };
  }
  const user = await verifySupabaseAccessToken(token, env);
  if (!user) {
    return { statusCode: 401, body: { ok: false, error: 'Invalid or expired access token.' } };
  }
  const role = await getProfileRole(user.id, token, env);
  if (role !== 'management' && role !== 'admin') {
    return { statusCode: 403, body: { ok: false, error: 'Management permissions are required to trigger Sheets backfill.' } };
  }
  if (!env.GOOGLE_HACKATHON_SHEET_ID) {
    return { statusCode: 400, body: { ok: false, error: 'GOOGLE_HACKATHON_SHEET_ID is not configured.' } };
  }

  const dbHeaders = serviceRoleKey ? serviceHeaders(env) : {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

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
