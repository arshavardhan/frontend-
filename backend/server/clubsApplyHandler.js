import crypto from 'node:crypto';
import {
  bearerToken,
  getProfileRole,
  getSupabaseConfig,
  randomPublicId,
  requireRole,
  serviceHeaders,
  serviceUnavailableIfNoServiceKey,
  verifySupabaseAccessToken,
} from './supabaseAuth.js';
import {
  CLUB_WORKSHEET_MAP,
  resolveClubWorksheetName,
  syncClubApplicationToSheet,
  updateClubApplicationSheetStatus,
} from './sheetsHandler.js';

// Statuses that hold one of a student's two club places (see migration
// 202612050001, public.club_application_occupies_place).
export const PLACE_STATUSES = ['Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Waitlisted', 'Accepted'];
export const REVIEWER_ROLES = ['management', 'teacher'];

function generateClubApplicationId() {
  return randomPublicId('TK-CLB-2026-', 8, crypto.randomBytes);
}

function generateMembershipId() {
  return randomPublicId('TK-MBR-2026-', 8, crypto.randomBytes);
}

// Maps database rule violations to clear messages for the student.
function placeRuleError(errBody) {
  const text = `${errBody?.message || ''} ${errBody?.hint || ''}`;
  if (/club_limit_reached|at most two club places|two club places/i.test(text)) {
    return { statusCode: 409, body: { ok: false, error: 'You can hold at most two club places (applications in progress or memberships). Withdraw an application to apply to another club.', code: 'club_limit_reached' } };
  }
  if (/club_applications_email_club_unique/.test(`${text} ${errBody?.details || ''}`)) {
    return { statusCode: 409, body: { ok: false, error: 'You have applied to this club before. Each account can apply to a club once; please contact the club team if you want to apply again.', code: 'club_already_applied' } };
  }
  if (errBody?.code === '23505' || /club_duplicate|already have an active application/i.test(text)) {
    return { statusCode: 409, body: { ok: false, error: 'You already have an active application or membership for this club.', code: 'club_duplicate' } };
  }
  return null;
}

// A resume may only point into the applicant's own private folder.
export function isOwnResumePath(path, userId) {
  if (!path) return true;
  const value = String(path);
  return value.startsWith(`applicants/${userId}/`) && !value.includes('..') && value.length <= 300;
}

function validateClubApplicationPayload(body) {
  const errors = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!body || typeof body !== 'object') {
    return ['Invalid application payload.'];
  }
  const clubId = String(body.clubId || '').trim();
  if (!CLUB_WORKSHEET_MAP[clubId]) {
    errors.push(`Unsupported clubId "${clubId}".`);
  }
  if (!String(body.fullName || '').trim()) errors.push('Full Name is required.');
  if (!emailRegex.test(String(body.email || '').trim())) errors.push('Valid email address is required.');
  if (String(body.phone || '').replace(/\D/g, '').length < 10) errors.push('Valid 10-digit phone number is required.');
  if (!String(body.college || '').trim()) errors.push('College / Institution is required.');
  if (!String(body.degree || '').trim()) errors.push('Degree is required.');
  if (!String(body.branch || '').trim()) errors.push('Branch / Department is required.');
  if (!String(body.currentYear || '').trim()) errors.push('Academic year is required.');
  if (!String(body.graduationYear || '').trim()) errors.push('Graduation year is required.');
  if (!String(body.location || '').trim()) errors.push('Location is required.');
  if (!String(body.primaryInterest || '').trim()) errors.push('Primary interest / position is required.');
  if (!String(body.reasonForJoining || '').trim()) errors.push('Motivation / reason for joining is required.');
  if (!Array.isArray(body.skills) || body.skills.length === 0) errors.push('At least one skill is required.');
  if (body.consentGiven !== true) errors.push('Consent is required to submit a club application.');

  for (const [field, max] of [['fullName', 100], ['phone', 20], ['college', 150], ['reasonForJoining', 3000], ['learningGoals', 3000], ['expectedContributions', 3000], ['availabilityNotes', 1000], ['academicProjectsSummary', 3000]]) {
    if (String(body[field] || '').length > max) errors.push('One of the fields is too long.');
  }

  return errors;
}

function mapDbRowToClubApplication(r) {
  return {
    id: r.id,
    clubId: r.club_id,
    clubName: r.club_name,
    studentId: r.student_id,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone,
    dateOfBirth: r.date_of_birth || undefined,
    college: r.college,
    degree: r.degree,
    branch: r.branch,
    currentYear: r.current_year,
    graduationYear: r.graduation_year,
    location: r.location,
    currentCourse: r.current_course,
    specialization: r.specialization,
    relevantCoursework: r.relevant_coursework,
    cgpaOrPercentage: r.cgpa_or_percentage || undefined,
    academicProjectsSummary: r.academic_projects_summary,
    certifications: r.certifications,
    clubSpecificInterests: r.club_specific_interests || [],
    primaryInterest: r.primary_interest,
    secondaryInterests: r.secondary_interests || [],
    reasonForJoining: r.reason_for_joining,
    learningGoals: r.learning_goals,
    expectedContributions: r.expected_contributions,
    skills: r.skills || [],
    projects: r.projects || [],
    hackathonExperience: r.hackathon_experience,
    communityExperience: r.community_experience || undefined,
    leadershipExperience: r.leadership_experience || undefined,
    resumeFileName: r.resume_file_name || undefined,
    resumeFileSize: r.resume_file_size || undefined,
    resumeStoragePath: r.resume_storage_path || undefined,
    hoursPerWeek: r.hours_per_week,
    preferredDays: r.preferred_days || [],
    workModePreference: r.work_mode_preference,
    willingnessMeetings: Boolean(r.willingness_meetings),
    willingnessCollaboration: Boolean(r.willingness_collaboration),
    availabilityNotes: r.availability_notes || undefined,
    status: r.status,
    consentGiven: Boolean(r.consent_given),
    reviewerNotes: r.reviewer_notes || [],
    membershipId: r.membership_id || undefined,
    membershipIssuedAt: r.membership_issued_at || undefined,
    sheetsSynced: Boolean(r.sheets_synced),
    sheetsSyncError: r.sheets_sync_error || undefined,
    sheetsSyncedAt: r.sheets_synced_at || undefined,
    sheetsWorksheetName: r.sheets_worksheet_name || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function handleClubApplicationSubmit({ body, authHeader, env = process.env }) {
  const token = bearerToken(authHeader);
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Authentication required. Please log in before applying to a club.' } };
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

  // The applicant is always the signed-in account; the e-mail typed in the
  // form is replaced with the account e-mail.
  const validationErrors = validateClubApplicationPayload({ ...body, email: accountEmail });
  if (validationErrors.length > 0) {
    return { statusCode: 400, body: { ok: false, error: validationErrors[0], errors: validationErrors } };
  }
  if (!isOwnResumePath(body.resumeStoragePath, verifiedUser.id)) {
    return { statusCode: 400, body: { ok: false, error: 'Invalid resume file. Please upload your resume again.' } };
  }

  const clubId = String(body.clubId).trim();
  const worksheetName = resolveClubWorksheetName(clubId);
  const email = accountEmail;

  const { supabaseUrl } = getSupabaseConfig(env);
  const dbHeaders = serviceHeaders(env);

  // Friendly early answer for a repeat application to the same club. The
  // database trigger is the real guard (it also enforces the two-place rule
  // under concurrent requests).
  const dupUrl = new URL(`${supabaseUrl}/rest/v1/club_applications`);
  dupUrl.searchParams.set('select', 'id,club_name,status');
  dupUrl.searchParams.set('club_id', `eq.${clubId}`);
  dupUrl.searchParams.set('student_id', `eq.${verifiedUser.id}`);
  dupUrl.searchParams.set('status', `in.(${PLACE_STATUSES.map((v) => `"${v}"`).join(',')})`);
  dupUrl.searchParams.set('limit', '1');

  const dupRes = await fetch(dupUrl.toString(), { headers: dbHeaders });
  if (dupRes.ok) {
    const existingRows = await dupRes.json();
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          error: `You have already applied to ${worksheetName}. Application ID: ${existingRows[0].id}.`,
          existingApplicationId: existingRows[0].id,
        },
      };
    }
  }

  const id = generateClubApplicationId();
  const now = new Date().toISOString();

  const dbRow = {
    id,
    club_id: clubId,
    club_name: worksheetName,
    student_id: verifiedUser.id,
    full_name: String(body.fullName).trim(),
    email,
    phone: String(body.phone).trim(),
    date_of_birth: body.dateOfBirth ? String(body.dateOfBirth).trim() : null,
    college: String(body.college).trim(),
    degree: String(body.degree).trim(),
    branch: String(body.branch).trim(),
    current_year: String(body.currentYear).trim(),
    graduation_year: String(body.graduationYear).trim(),
    location: String(body.location).trim(),
    current_course: String(body.currentCourse || body.degree).trim(),
    specialization: String(body.specialization || body.branch).trim(),
    relevant_coursework: String(body.relevantCoursework || '').trim(),
    cgpa_or_percentage: body.cgpaOrPercentage ? String(body.cgpaOrPercentage).trim() : null,
    academic_projects_summary: String(body.academicProjectsSummary || '').trim(),
    certifications: String(body.certifications || '').trim(),
    club_specific_interests: Array.isArray(body.clubSpecificInterests) ? body.clubSpecificInterests : [],
    primary_interest: String(body.primaryInterest).trim(),
    secondary_interests: Array.isArray(body.secondaryInterests) ? body.secondaryInterests : [],
    reason_for_joining: String(body.reasonForJoining).trim(),
    learning_goals: String(body.learningGoals || '').trim(),
    expected_contributions: String(body.expectedContributions || '').trim(),
    skills: Array.isArray(body.skills) ? body.skills : [],
    projects: Array.isArray(body.projects) ? body.projects : [],
    hackathon_experience: String(body.hackathonExperience || 'None').trim(),
    community_experience: body.communityExperience ? String(body.communityExperience).trim() : null,
    leadership_experience: body.leadershipExperience ? String(body.leadershipExperience).trim() : null,
    resume_file_name: body.resumeFileName ? String(body.resumeFileName).trim() : null,
    resume_file_size: body.resumeFileSize ? Number(body.resumeFileSize) : null,
    resume_storage_path: body.resumeStoragePath ? String(body.resumeStoragePath).trim() : null,
    hours_per_week: String(body.hoursPerWeek || '4-6 hours').trim(),
    preferred_days: Array.isArray(body.preferredDays) ? body.preferredDays : [],
    work_mode_preference: String(body.workModePreference || 'Hybrid').trim(),
    willingness_meetings: body.willingnessMeetings !== false,
    willingness_collaboration: body.willingnessCollaboration !== false,
    availability_notes: body.availabilityNotes ? String(body.availabilityNotes).trim() : null,
    status: 'Submitted',
    consent_given: true,
    reviewer_notes: [],
    sheets_synced: false,
    sheets_worksheet_name: worksheetName,
    created_at: now,
    updated_at: now,
  };

  const insertRes = await fetch(`${supabaseUrl}/rest/v1/club_applications`, {
    method: 'POST',
    headers: { ...dbHeaders, Prefer: 'return=representation' },
    body: JSON.stringify(dbRow),
  });

  if (!insertRes.ok) {
    const errBody = await insertRes.json().catch(() => ({}));
    const ruleError = placeRuleError(errBody);
    if (ruleError) return ruleError;
    console.error('[Teklozy Clubs] application insert failed', verifiedUser.id, clubId, errBody.code, errBody.message);
    return { statusCode: 500, body: { ok: false, error: 'Could not save your application. Please try again.' } };
  }

  const insertedRows = await insertRes.json().catch(() => [dbRow]);
  const savedRow = Array.isArray(insertedRows) && insertedRows[0] ? insertedRows[0] : dbRow;
  let application = mapDbRowToClubApplication(savedRow);

  // Sync to the club's dedicated worksheet in "Teklozy – Club Registrations 2026"
  let sheetsSync;
  try {
    const sheetRes = await syncClubApplicationToSheet(application, env);
    const syncedAt = new Date().toISOString();
    sheetsSync = { synced: Boolean(sheetRes), worksheet: worksheetName, error: null };
    application = {
      ...application,
      sheetsSynced: true,
      sheetsSyncedAt: syncedAt,
      sheetsWorksheetName: worksheetName,
    };

    await fetch(`${supabaseUrl}/rest/v1/club_applications?id=eq.${encodeURIComponent(application.id)}`, {
      method: 'PATCH',
      headers: dbHeaders,
      body: JSON.stringify({
        sheets_synced: true,
        sheets_sync_error: null,
        sheets_synced_at: syncedAt,
        sheets_worksheet_name: worksheetName,
      }),
    }).catch(() => undefined);
  } catch (sheetErr) {
    const msg = sheetErr instanceof Error ? sheetErr.message : 'Google Sheets sync failed.';
    sheetsSync = { synced: false, worksheet: worksheetName, error: null };
    application = { ...application, sheetsSynced: false, sheetsWorksheetName: worksheetName };
    console.error('[Teklozy Club Sheets Sync Error]', application.id, msg);

    await fetch(`${supabaseUrl}/rest/v1/club_applications?id=eq.${encodeURIComponent(application.id)}`, {
      method: 'PATCH',
      headers: dbHeaders,
      body: JSON.stringify({
        sheets_synced: false,
        sheets_sync_error: msg,
        sheets_worksheet_name: worksheetName,
      }),
    }).catch(() => undefined);
  }

  return {
    statusCode: 201,
    body: { ok: true, application, sheetsSync },
  };
}

// Reviewers (management/teacher, from public.profiles only) may set any
// status. A student may only withdraw their own application (or leave the
// club once accepted); that releases the club place.
export async function handleClubApplicationStatusUpdate({ body, authHeader, env = process.env }) {
  const token = bearerToken(authHeader);
  if (!token) {
    return { statusCode: 401, body: { ok: false, error: 'Authentication required.' } };
  }
  const unavailable = serviceUnavailableIfNoServiceKey(env);
  if (unavailable) return unavailable;
  const verifiedUser = await verifySupabaseAccessToken(token, env);
  if (!verifiedUser) {
    return { statusCode: 401, body: { ok: false, error: 'Invalid or expired access token.' } };
  }

  const applicationId = String(body?.applicationId || '').trim();
  const newStatus = String(body?.status || '').trim();
  const validStatuses = ['Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Accepted', 'Waitlisted', 'Rejected', 'Withdrawn'];
  if (!applicationId || applicationId.length > 40 || !validStatuses.includes(newStatus)) {
    return { statusCode: 400, body: { ok: false, error: 'Valid applicationId and status are required.' } };
  }

  const role = await getProfileRole(verifiedUser.id, env);
  const isReviewer = REVIEWER_ROLES.includes(role);
  const { supabaseUrl } = getSupabaseConfig(env);
  const dbHeaders = serviceHeaders(env);

  const currentRes = await fetch(`${supabaseUrl}/rest/v1/club_applications?select=id,student_id,status,membership_id&id=eq.${encodeURIComponent(applicationId)}&limit=1`, { headers: dbHeaders });
  const currentRows = currentRes.ok ? await currentRes.json().catch(() => []) : [];
  const current = Array.isArray(currentRows) ? currentRows[0] : null;
  if (!current) {
    return { statusCode: 404, body: { ok: false, error: 'Application not found.' } };
  }

  if (!isReviewer) {
    const ownsIt = current.student_id && current.student_id === verifiedUser.id;
    const canWithdraw = newStatus === 'Withdrawn' && PLACE_STATUSES.includes(current.status);
    if (!ownsIt || !canWithdraw) {
      return { statusCode: 403, body: { ok: false, error: 'Forbidden: admin or reviewer permissions required.' } };
    }
  }

  const now = new Date().toISOString();
  const patchBody = { status: newStatus, updated_at: now };
  if (newStatus === 'Accepted' && !current.membership_id) {
    patchBody.membership_id = generateMembershipId();
    patchBody.membership_issued_at = now;
  }

  // Only update if the status has not changed since it was read (two
  // reviewers acting at once).
  const patchRes = await fetch(`${supabaseUrl}/rest/v1/club_applications?id=eq.${encodeURIComponent(applicationId)}&status=eq.${encodeURIComponent(current.status)}`, {
    method: 'PATCH',
    headers: { ...dbHeaders, Prefer: 'return=representation' },
    body: JSON.stringify(patchBody),
  });

  if (!patchRes.ok) {
    const err = await patchRes.json().catch(() => ({}));
    const ruleError = placeRuleError(err);
    if (ruleError) {
      ruleError.body.error = ruleError.body.code === 'club_limit_reached'
        ? 'This student already holds two club places, so this application cannot move back into review or be accepted.'
        : ruleError.body.error;
      return ruleError;
    }
    console.error('[Teklozy Clubs] status update failed', applicationId, err.code, err.message);
    return { statusCode: 500, body: { ok: false, error: 'Failed to update application status.' } };
  }

  const updatedRows = await patchRes.json();
  if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
    return { statusCode: 409, body: { ok: false, error: 'This application was changed by someone else. Refresh and try again.' } };
  }

  const updatedApp = mapDbRowToClubApplication(updatedRows[0]);
  let sheetsUpdate;
  try {
    sheetsUpdate = await updateClubApplicationSheetStatus(updatedApp, env);
  } catch (err) {
    console.error('[Teklozy Clubs] sheet status update failed', applicationId, err instanceof Error ? err.message : '');
    sheetsUpdate = { updated: false };
  }

  return {
    statusCode: 200,
    body: { ok: true, application: isReviewer ? updatedApp : { id: updatedApp.id, status: updatedApp.status }, sheetsUpdate: { updated: Boolean(sheetsUpdate?.updated) } },
  };
}

export async function handleRetryClubSheetsSync({ authHeader, env = process.env }) {
  const auth = await requireRole(authHeader, ['management'], env);
  if (auth.error) return auth.error;
  if (!env.GOOGLE_CLUBS_SHEET_ID) {
    return { statusCode: 400, body: { ok: false, error: 'GOOGLE_CLUBS_SHEET_ID is not configured.' } };
  }
  const { supabaseUrl } = getSupabaseConfig(env);
  const dbHeaders = serviceHeaders(env);

  const res = await fetch(`${supabaseUrl}/rest/v1/club_applications?sheets_synced=eq.false&order=created_at.asc`, {
    headers: dbHeaders,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return { statusCode: res.status, body: { ok: false, error: err.message || 'Failed to query unsynced applications.' } };
  }

  const rows = await res.json();
  const results = [];
  for (const r of rows) {
    const app = mapDbRowToClubApplication(r);
    try {
      const sheetRes = await syncClubApplicationToSheet(app, env);
      await fetch(`${supabaseUrl}/rest/v1/club_applications?id=eq.${encodeURIComponent(app.id)}`, {
        method: 'PATCH',
        headers: dbHeaders,
        body: JSON.stringify({
          sheets_synced: true,
          sheets_sync_error: null,
          sheets_synced_at: new Date().toISOString(),
          sheets_worksheet_name: sheetRes.worksheet,
        }),
      });
      results.push({ id: app.id, clubId: app.clubId, worksheet: sheetRes.worksheet, synced: true });
    } catch (err) {
      results.push({ id: app.id, clubId: app.clubId, synced: false, error: err instanceof Error ? err.message : 'Sync failed' });
    }
  }

  return { statusCode: 200, body: { ok: true, count: rows.length, results } };
}
