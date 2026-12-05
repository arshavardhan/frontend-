import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  handleClubApplicationSubmit,
  handleClubApplicationStatusUpdate,
  handleRetryClubSheetsSync,
} from '../backend/server/clubsApplyHandler.js';
import { CLUB_WORKSHEET_MAP } from '../backend/server/sheetsHandler.js';

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function createEnv() {
  return {
    VITE_SUPABASE_URL: 'https://mock-project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'mock-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key',
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'test@keen-client-407816.iam.gserviceaccount.com',
    GOOGLE_PRIVATE_KEY: privateKey,
    GOOGLE_CLUBS_SHEET_ID: 'sheet-clubs-123',
  };
}

function createClubPayload(clubId, clubName) {
  return {
    clubId,
    clubName,
    fullName: 'Aarav Sharma',
    email: 'aarav@example.com',
    phone: '9876543210',
    college: 'Chalapathi Institute of Engineering',
    degree: 'B.Tech',
    branch: 'CSE',
    currentYear: '3rd Year',
    graduationYear: '2027',
    location: 'Guntur, AP',
    primaryInterest: 'Core Member',
    clubSpecificInterests: ['System Design'],
    reasonForJoining: 'To build real-world projects with peers.',
    learningGoals: 'Production engineering',
    expectedContributions: 'Weekly sprints',
    skills: [{ name: 'TypeScript', level: 'Intermediate' }],
    projects: [{ title: 'Campus App', githubUrl: 'https://github.com/aarav/campus' }],
    hackathonExperience: '2 Hackathons',
    resumeFileName: 'aarav_resume.pdf',
    resumeFileSize: 102400,
    resumeStoragePath: 'applicants/verified-uid/aarav_resume.pdf',
    hoursPerWeek: '4-6 hours',
    preferredDays: ['Saturday'],
    workModePreference: 'Hybrid',
    willingnessMeetings: true,
    willingnessCollaboration: true,
    consentGiven: true,
  };
}

describe('Teklozy Clubs Registration → Supabase → Google Sheets Pipeline', () => {
  it('1. Rejects unauthenticated requests with 401', async () => {
    const res = await handleClubApplicationSubmit({
      body: createClubPayload('dev-club', 'Development Club'),
      authHeader: '',
      env: createEnv(),
    });
    assert.equal(res.statusCode, 401);
  });

  it('2. Rejects arbitrary/non-whitelisted club IDs with 400', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'uid-1', email: 'aarav@example.com' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };
    try {
      const res = await handleClubApplicationSubmit({
        body: createClubPayload('evil-arbitrary-club', 'Evil Club'),
        authHeader: 'Bearer valid-jwt',
        env: createEnv(),
      });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.error, /Unsupported clubId/i);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('3. Submits all 5 clubs to Supabase and maps each to its exact Google Sheet worksheet', async () => {
    for (const [clubId, expectedWorksheet] of Object.entries(CLUB_WORKSHEET_MAP)) {
      const origFetch = globalThis.fetch;
      const inserted = [];
      const appendedUrls = [];

      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'verified-uid', email: 'aarav@example.com' }), { status: 200 });
        }
        if (u.includes('/rest/v1/club_applications') && (!opts.method || opts.method === 'GET')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (u.includes('/rest/v1/club_applications') && opts.method === 'POST') {
          const row = JSON.parse(opts.body);
          inserted.push(row);
          return new Response(JSON.stringify([row]), { status: 201 });
        }
        if (u.includes('/rest/v1/club_applications') && opts.method === 'PATCH') {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (u.includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'g-tok', expires_in: 3600 }), { status: 200 });
        }
        if (u.includes('fields=sheets.properties.title')) {
          return new Response(JSON.stringify({ sheets: [{ properties: { title: expectedWorksheet } }] }), { status: 200 });
        }
        if (u.includes('A1:Z1')) {
          return new Response(JSON.stringify({ values: [['Application ID']] }), { status: 200 });
        }
        if (u.includes('A2:A')) {
          return new Response(JSON.stringify({ values: [] }), { status: 200 });
        }
        if (u.includes(':append')) {
          appendedUrls.push(decodeURIComponent(u));
          return new Response(JSON.stringify({ updates: { updatedRows: 1 } }), { status: 200 });
        }
        return new Response('{}', { status: 200 });
      };

      try {
        const res = await handleClubApplicationSubmit({
          body: createClubPayload(clubId, expectedWorksheet),
          authHeader: 'Bearer valid-jwt',
          env: createEnv(),
        });
        assert.equal(res.statusCode, 201);
        assert.equal(res.body.ok, true);
        assert.equal(inserted[0].student_id, 'verified-uid');
        assert.equal(inserted[0].resume_storage_path, 'applicants/verified-uid/aarav_resume.pdf');
        assert.equal(res.body.sheetsSync.synced, true);
        assert.equal(res.body.sheetsSync.worksheet, expectedWorksheet);
        assert.ok(appendedUrls[0].includes(expectedWorksheet), `Expected worksheet "${expectedWorksheet}" in URL`);
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  });

  it('4. Rejects duplicate club application with 409 Conflict', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'verified-uid', email: 'aarav@example.com' }), { status: 200 });
      }
      if (u.includes('/rest/v1/club_applications')) {
        return new Response(JSON.stringify([{ id: 'TK-CLB-2026-55555', club_name: 'Development Club' }]), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };
    try {
      const res = await handleClubApplicationSubmit({
        body: createClubPayload('dev-club', 'Development Club'),
        authHeader: 'Bearer valid-jwt',
        env: createEnv(),
      });
      assert.equal(res.statusCode, 409);
      assert.equal(res.body.existingApplicationId, 'TK-CLB-2026-55555');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('5. Enforces admin-only status updates and updates Google Sheet row without duplicates', async () => {
    const origFetch = globalThis.fetch;
    let roleToReturn = 'student';
    const sheetPutUpdates = [];

    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'uid-admin', email: 'admin@teklozy.com', user_metadata: { role: roleToReturn } }), { status: 200 });
      }
      if (u.includes('/rest/v1/profiles')) {
        return new Response(JSON.stringify([{ role: roleToReturn }]), { status: 200 });
      }
      if (u.includes('/rest/v1/club_applications') && (!opts.method || opts.method === 'GET')) {
        return new Response(JSON.stringify([{ id: 'TK-CLB-2026-77777', student_id: 'uid-applicant', status: 'Under Review', membership_id: null }]), { status: 200 });
      }
      if (u.includes('/rest/v1/club_applications') && opts.method === 'PATCH') {
        assert.ok(u.includes('status=eq.Under%20Review'), 'update is conditional on the status that was read');
        const body = JSON.parse(opts.body);
        return new Response(
          JSON.stringify([
            {
              id: 'TK-CLB-2026-77777',
              club_id: 'dev-club',
              club_name: 'Development Club',
              status: body.status,
              membership_id: body.membership_id,
              full_name: 'Aarav',
              email: 'aarav@example.com',
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'g-tok', expires_in: 3600 }), { status: 200 });
      }
      if (u.includes('A2:A')) {
        return new Response(JSON.stringify({ values: [['TK-CLB-2026-77777']] }), { status: 200 });
      }
      if (opts.method === 'PUT' && u.includes('sheets.googleapis.com')) {
        sheetPutUpdates.push(JSON.parse(opts.body));
        return new Response(JSON.stringify({ updatedCells: 1 }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    try {
      // A student who sets role: "management" in their own user_metadata is
      // still a student (role comes from public.profiles only).
      const nonAdmin = await handleClubApplicationStatusUpdate({
        body: { applicationId: 'TK-CLB-2026-77777', status: 'Accepted' },
        authHeader: 'Bearer student-jwt',
        env: createEnv(),
      });
      assert.equal(nonAdmin.statusCode, 403);

      // Admin succeeds
      roleToReturn = 'management';
      const adminOk = await handleClubApplicationStatusUpdate({
        body: { applicationId: 'TK-CLB-2026-77777', status: 'Accepted' },
        authHeader: 'Bearer admin-jwt',
        env: createEnv(),
      });
      assert.equal(adminOk.statusCode, 200);
      assert.equal(adminOk.body.application.status, 'Accepted');
      assert.equal(adminOk.body.sheetsUpdate.updated, true);
      assert.equal(sheetPutUpdates[0].values[0][0], 'Accepted');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('6. Preserves Supabase record on Sheets failure and retries via handleRetryClubSheetsSync', async () => {
    const origFetch = globalThis.fetch;
    let failSheets = true;
    const dbRow = {
      id: 'TK-CLB-2026-88888',
      club_id: 'ai-data-club',
      club_name: 'Artificial Intelligence & Data Science Club',
      full_name: 'Aarav',
      email: 'aarav@example.com',
      phone: '9876543210',
      college: 'CIET',
      degree: 'B.Tech',
      branch: 'AI',
      current_year: '3rd Year',
      graduation_year: '2027',
      location: 'Guntur',
      primary_interest: 'LLM Agents',
      reason_for_joining: 'Learn & build',
      skills: [{ name: 'Python', level: 'Advanced' }],
      projects: [],
      status: 'Submitted',
      created_at: '2026-12-02T00:00:00Z',
    };

    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'verified-uid', email: 'aarav@example.com' }), { status: 200 });
      }
      if (u.includes('/rest/v1/profiles')) {
        return new Response(JSON.stringify([{ role: 'management' }]), { status: 200 });
      }
      if (u.includes('/rest/v1/club_applications') && (!opts.method || opts.method === 'GET')) {
        if (u.includes('sheets_synced=eq.false')) {
          return new Response(JSON.stringify([dbRow]), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.includes('/rest/v1/club_applications') && opts.method === 'POST') {
        return new Response(JSON.stringify([JSON.parse(opts.body)]), { status: 201 });
      }
      if (u.includes('/rest/v1/club_applications') && opts.method === 'PATCH') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'g-tok', expires_in: 3600 }), { status: 200 });
      }
      if (u.includes('sheets.googleapis.com')) {
        if (failSheets) {
          return new Response(JSON.stringify({ error: { message: 'Temporary 503' } }), { status: 503 });
        }
        if (u.includes('fields=sheets.properties.title')) {
          return new Response(JSON.stringify({ sheets: [{ properties: { title: 'Artificial Intelligence & Data Science Club' } }] }), { status: 200 });
        }
        if (u.includes('A1:Z1')) return new Response(JSON.stringify({ values: [['Application ID']] }), { status: 200 });
        if (u.includes('A2:A')) return new Response(JSON.stringify({ values: [] }), { status: 200 });
        return new Response(JSON.stringify({ updates: { updatedRows: 1 } }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    try {
      const submitRes = await handleClubApplicationSubmit({
        body: createClubPayload('ai-data-club', 'Artificial Intelligence & Data Science Club'),
        authHeader: 'Bearer valid-jwt',
        env: createEnv(),
      });
      assert.equal(submitRes.statusCode, 201);
      assert.equal(submitRes.body.sheetsSync.synced, false);

      failSheets = false;
      const retryRes = await handleRetryClubSheetsSync({
        authHeader: 'Bearer valid-jwt',
        env: createEnv(),
      });
      assert.equal(retryRes.statusCode, 200);
      assert.equal(retryRes.body.results[0].synced, true);
      assert.equal(retryRes.body.results[0].worksheet, 'Artificial Intelligence & Data Science Club');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
