import crypto from 'node:crypto';

let cachedToken = null;
let cachedTokenExpiresAt = 0;

function base64UrlEncode(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function getServiceAccountConfig(env = process.env) {
  const clientEmail = (env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKey = (env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (!clientEmail || !privateKey) {
    throw new Error('Google Service Account credentials (GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_PRIVATE_KEY) are not configured.');
  }
  return { clientEmail, privateKey };
}

export async function getGoogleAccessToken(env = process.env) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedTokenExpiresAt > nowSec + 60) {
    return cachedToken;
  }

  const { clientEmail, privateKey } = getServiceAccountConfig(env);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Failed to obtain Google OAuth access token.');
  }

  cachedToken = tokenData.access_token;
  cachedTokenExpiresAt = nowSec + (tokenData.expires_in || 3600);
  return cachedToken;
}

export async function createGoogleSpreadsheet(title, headers, tabName = 'Registrations', env = process.env) {
  const accessToken = await getGoogleAccessToken(env);

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: {
            title: tabName,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  const created = await createRes.json();
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(created.error?.message || 'Failed to create Google Spreadsheet.');
  }

  const spreadsheetId = created.spreadsheetId;
  const sheetId = created.sheets?.[0]?.properties?.sheetId ?? 0;

  // Write headers + format header row
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:append?valueInputOption=USER_ENTERED`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [headers] }),
    }
  );

  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.027, green: 0.102, blue: 0.188 },
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
      ],
    }),
  });

  return {
    spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
  };
}

export async function ensureSheetHeaders(spreadsheetId, headers, tabName = 'Registrations', env = process.env) {
  const accessToken = await getGoogleAccessToken(env);
  // Check if A1:Z1 is empty (if tabName doesn't exist, fall back to first sheet via A1:Z1)
  const checkRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:Z1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (checkRes.ok) {
    const checkData = await checkRes.json();
    if (Array.isArray(checkData.values) && checkData.values.length > 0 && checkData.values[0].length > 0) {
      return tabName;
    }
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:append?valueInputOption=USER_ENTERED`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [headers] }),
      }
    );
    return tabName;
  }

  // Fallback to default Sheet1 if custom tabName wasn't found
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (metaRes.ok) {
    const meta = await metaRes.json();
    const firstTab = meta.sheets?.[0]?.properties?.title || 'Sheet1';
    const fallbackCheck = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(firstTab)}!A1:Z1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const fallbackData = await fallbackCheck.json().catch(() => ({}));
    if (!Array.isArray(fallbackData.values) || fallbackData.values.length === 0) {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(firstTab)}!A1:append?valueInputOption=USER_ENTERED`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [headers] }),
        }
      );
    }
    return firstTab;
  }
  return tabName;
}

export async function hasRecordIdInSheet(spreadsheetId, recordId, tabName = 'Registrations', env = process.env) {
  if (!spreadsheetId || !recordId) return false;
  const accessToken = await getGoogleAccessToken(env);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A2:A`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) return false;
  const data = await res.json();
  const values = Array.isArray(data.values) ? data.values : [];
  return values.some((row) => Array.isArray(row) && String(row[0] || '').trim() === String(recordId).trim());
}

// Text typed by applicants is written with valueInputOption=USER_ENTERED, so a
// value starting with = + - @ (or a tab/CR) would run as a spreadsheet formula
// (e.g. =IMPORTXML to leak the sheet). Prefix such values with an apostrophe
// so Sheets stores them as plain text.
export function sheetCell(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export async function appendGoogleSheetRow(spreadsheetId, rowValues, tabName = 'Registrations', env = process.env, headers = null, deduplicateId = null) {
  if (!spreadsheetId) {
    throw new Error('Missing spreadsheetId for Google Sheets append.');
  }
  const accessToken = await getGoogleAccessToken(env);
  const resolvedTab = headers
    ? await ensureSheetHeaders(spreadsheetId, headers, tabName, env)
    : tabName;

  if (deduplicateId) {
    const exists = await hasRecordIdInSheet(spreadsheetId, deduplicateId, resolvedTab, env);
    if (exists) {
      return { skipped: true, duplicate: true, recordId: deduplicateId, tab: resolvedTab };
    }
  }

  const range = `${resolvedTab}!A1`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [rowValues.map(sheetCell)],
      }),
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || 'Failed to append row to Google Sheet.');
  }
  return data;
}

export const HACKATHON_SHEET_HEADERS = [
  'Registration ID',
  'Registration Date',
  'Team Name',
  'Team Leader',
  'Participant 1',
  'Participant 1 Email',
  'Participant 1 Phone',
  'Participant 2',
  'Participant 2 Email',
  'Participant 2 Phone',
  'Participant 3',
  'Participant 3 Email',
  'Participant 3 Phone',
  'Participant 4',
  'Participant 4 Email',
  'Participant 4 Phone',
  'College',
  'Track',
  'Team Size',
  'Payment Status',
  'Payment Reference',
  'Registration Status',
  'GitHub URL',
  'LinkedIn URL',
];

export const CLUB_WORKSHEET_MAP = Object.freeze({
  'dev-club': 'Development Club',
  'ai-data-club': 'Artificial Intelligence & Data Science Club',
  'design-creative-club': 'Design & Creative Club',
  'cyber-cloud-club': 'Cybersecurity & Cloud Club',
  'innovation-club': 'Innovation & Entrepreneurship Club',
});

export function resolveClubWorksheetName(clubId) {
  const worksheet = CLUB_WORKSHEET_MAP[String(clubId || '').trim()];
  if (!worksheet) {
    throw new Error(`Unsupported or unrecognized club ID: "${clubId}". Cannot map to a club worksheet.`);
  }
  return worksheet;
}

export const CLUBS_SHEET_HEADERS = [
  'Application ID',
  'Application Timestamp',
  'Status',
  'Club Name',
  'Student Name',
  'Email',
  'Phone',
  'College',
  'Degree',
  'Branch / Department',
  'Academic Year',
  'Graduation Year',
  'Location',
  'Primary Interest / Position',
  'Club Specific Interests',
  'Skills',
  'Projects / GitHub / Portfolio URLs',
  'Previous Experience',
  'Motivation',
  'Learning Goals',
  'Expected Contributions',
  'Resume File / Storage Path',
  'Hours / Week',
  'Work Mode',
  'Membership ID',
];

export async function syncHackathonRegistrationToSheet(registration, env = process.env) {
  const spreadsheetId = (env.GOOGLE_HACKATHON_SHEET_ID || '').trim();
  const members = Array.isArray(registration.teamMembers) ? registration.teamMembers : [];
  const p2 = members[0] || {};
  const p3 = members[1] || {};
  const p4 = members[2] || {};
  const trackLabel = registration.challengeTitle
    ? `${registration.preferredDomain || ''} — ${registration.challengeTitle}`
    : (registration.preferredDomain || '');

  const row = [
    registration.id,
    registration.createdAt || new Date().toISOString(),
    registration.teamName || '',
    registration.fullName || '',
    registration.fullName || '',
    registration.email || '',
    registration.phone || '',
    p2.name || '',
    p2.email || '',
    p2.phone || '',
    p3.name || '',
    p3.email || '',
    p3.phone || '',
    p4.name || '',
    p4.email || '',
    p4.phone || '',
    registration.college || '',
    trackLabel,
    registration.teamSize || 1,
    registration.paymentStatus || 'Pending',
    registration.paymentReference || registration.orderId || '',
    registration.status || 'Submitted',
    registration.githubUrl || '',
    registration.linkedinUrl || '',
  ];

  return appendGoogleSheetRow(spreadsheetId, row, 'Registrations', env, HACKATHON_SHEET_HEADERS, registration.id);
}

export async function ensureWhitelistedClubTab(spreadsheetId, tabName, env = process.env) {
  const allowedTabs = Object.values(CLUB_WORKSHEET_MAP);
  if (!allowedTabs.includes(tabName)) {
    throw new Error(`Refusing to create non-whitelisted worksheet tab: ${tabName}`);
  }
  const accessToken = await getGoogleAccessToken(env);
  const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!metaRes.ok) {
    const err = await metaRes.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Failed to read spreadsheet metadata.');
  }
  const meta = await metaRes.json();
  const existingTitles = (meta.sheets || []).map((s) => s.properties?.title);
  if (!existingTitles.includes(tabName)) {
    const addRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabName,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          },
        ],
      }),
    });
    if (!addRes.ok) {
      const addErr = await addRes.json().catch(() => ({}));
      throw new Error(addErr.error?.message || `Failed to create worksheet tab "${tabName}".`);
    }
  }
  return ensureSheetHeaders(spreadsheetId, CLUBS_SHEET_HEADERS, tabName, env);
}

export async function syncClubApplicationToSheet(application, env = process.env) {
  const spreadsheetId = (env.GOOGLE_CLUBS_SHEET_ID || '').trim();
  if (!spreadsheetId) {
    throw new Error('GOOGLE_CLUBS_SHEET_ID is not configured.');
  }

  const tabName = resolveClubWorksheetName(application.clubId);
  await ensureWhitelistedClubTab(spreadsheetId, tabName, env);

  const skillsText = Array.isArray(application.skills)
    ? application.skills.map((s) => (typeof s === 'string' ? s : `${s.name} (${s.level || ''})`)).join(', ')
    : '';

  const projectsText = Array.isArray(application.projects)
    ? application.projects
        .map((p) => {
          const links = [p.githubUrl, p.liveUrl].filter(Boolean).join(' | ');
          return `${p.title || 'Project'}${links ? ` (${links})` : ''}`;
        })
        .join('; ')
    : '';

  const experienceText = [
    application.hackathonExperience ? `Hackathons: ${application.hackathonExperience}` : '',
    application.communityExperience ? `Community: ${application.communityExperience}` : '',
    application.leadershipExperience ? `Leadership: ${application.leadershipExperience}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const resumeRef = application.resumeStoragePath || application.resumeFileName || '';

  const row = [
    application.id,
    application.createdAt || new Date().toISOString(),
    application.status || 'Submitted',
    tabName,
    application.fullName || '',
    application.email || '',
    application.phone || '',
    application.college || '',
    application.degree || '',
    application.branch || '',
    application.currentYear || '',
    application.graduationYear || '',
    application.location || '',
    application.primaryInterest || '',
    Array.isArray(application.clubSpecificInterests) ? application.clubSpecificInterests.join(', ') : '',
    skillsText,
    projectsText,
    experienceText,
    application.reasonForJoining || '',
    application.learningGoals || '',
    application.expectedContributions || '',
    resumeRef,
    application.hoursPerWeek || '',
    application.workModePreference || '',
    application.membershipId || '',
  ];

  const appendResult = await appendGoogleSheetRow(
    spreadsheetId,
    row,
    tabName,
    env,
    CLUBS_SHEET_HEADERS,
    application.id
  );
  return { ...appendResult, worksheet: tabName };
}

export async function updateClubApplicationSheetStatus(application, env = process.env) {
  const spreadsheetId = (env.GOOGLE_CLUBS_SHEET_ID || '').trim();
  if (!spreadsheetId) {
    throw new Error('GOOGLE_CLUBS_SHEET_ID is not configured.');
  }
  const tabName = resolveClubWorksheetName(application.clubId);
  const accessToken = await getGoogleAccessToken(env);

  const idsRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A2:A`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!idsRes.ok) {
    return { updated: false, reason: `Worksheet "${tabName}" not readable.` };
  }
  const idsData = await idsRes.json();
  const rows = Array.isArray(idsData.values) ? idsData.values : [];
  const rowIndex = rows.findIndex((r) => Array.isArray(r) && String(r[0] || '').trim() === String(application.id).trim());
  if (rowIndex === -1) {
    const synced = await syncClubApplicationToSheet(application, env);
    return { updated: true, inserted: true, worksheet: tabName, synced };
  }

  const sheetRowNumber = rowIndex + 2;
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!C${sheetRowNumber}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [[sheetCell(application.status)]] }),
    }
  );
  if (application.membershipId) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!Y${sheetRowNumber}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [[sheetCell(application.membershipId)]] }),
      }
    );
  }
  return { updated: true, rowNumber: sheetRowNumber, worksheet: tabName };
}
