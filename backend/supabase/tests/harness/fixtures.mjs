// Shared test helpers: build approved members with usernames, expect errors.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export const CLUB = 'dev-club';
export const OTHER_CLUB = 'ai-data-club';

export async function expectError(promise, pattern) {
  try {
    await promise;
  } catch (error) {
    const text = `${error.code ?? ''} ${error.message ?? ''} ${error.hint ?? ''}`;
    if (pattern) assert.match(text, pattern, `unexpected error: ${text}`);
    return error;
  }
  assert.fail(`expected an error matching ${pattern}`);
}

export function applicationPayload(clubId, overrides = {}) {
  return {
    clubId,
    fullName: 'Test Student',
    email: 'spoofed@evil.test',
    phone: '+91 90000 00000',
    college: 'Test College',
    degree: 'B.Tech',
    branch: 'CSE',
    currentYear: '2',
    graduationYear: '2028',
    location: 'Hyderabad',
    currentCourse: 'B.Tech CSE',
    specialization: 'Systems',
    relevantCoursework: 'DSA',
    academicProjectsSummary: 'Projects',
    certifications: 'None',
    clubSpecificInterests: ['Web'],
    primaryInterest: 'Web',
    secondaryInterests: [],
    reasonForJoining: 'Learn',
    learningGoals: 'Ship things',
    expectedContributions: 'Code',
    skills: [{ name: 'React', proficiency: 'Beginner' }],
    projects: [],
    hackathonExperience: 'None',
    hoursPerWeek: '4-6',
    preferredDays: ['Sat'],
    workModePreference: 'Remote',
    willingnessMeetings: true,
    willingnessCollaboration: true,
    consentGiven: true,
    ...overrides,
  };
}

let reviewerCache = new WeakMap();
async function reviewer(db) {
  if (!reviewerCache.has(db)) {
    reviewerCache.set(db, await db.createUser(`reviewer-${randomUUID().slice(0, 8)}@teklozy.test`, { role: 'management' }));
  }
  return reviewerCache.get(db);
}

// Creates a user, submits + approves an application, optionally sets a role
// and claims a username. Returns { id, email, username }.
export async function makeMember(db, { club = CLUB, username, role = 'member', withProfile = true } = {}) {
  const tag = randomUUID().slice(0, 8);
  const user = await db.createUser(`m-${tag}@teklozy.test`);
  const app = await db.rpc(user, 'submit_club_application', [applicationPayload(club)]);
  const rev = await reviewer(db);
  await db.rpc(rev, 'review_club_application', [app.id, 'Accepted', null]);
  if (role !== 'member') {
    await db.admin.query('update public.club_memberships set community_role = $3 where club_id = $1 and student_id = $2', [club, user.id, role]);
  }
  const name = username ?? `u_${tag}`;
  if (withProfile) await db.rpc(user, 'claim_username', [name, null, 'sky']);
  return { ...user, username: name, applicationId: app.id };
}

export async function addMembership(db, user, club) {
  const app = await db.rpc(user, 'submit_club_application', [applicationPayload(club)]);
  await db.rpc(await reviewer(db), 'review_club_application', [app.id, 'Accepted', null]);
}

export async function staff(db) {
  return reviewer(db);
}

export async function channelId(db, slug, club = CLUB) {
  const { rows } = await db.admin.query('select id from public.community_channels where club_id = $1 and slug = $2', [club, slug]);
  return rows[0].id;
}

export async function send(db, user, channel, content, extra = {}) {
  return db.rpc(user, 'send_message', [
    extra.requestId ?? randomUUID(), content, channel, extra.conversation ?? null, extra.replyTo ?? null, extra.attachments ?? [],
  ]);
}

export async function sendDm(db, user, conversation, content, extra = {}) {
  return db.rpc(user, 'send_message', [extra.requestId ?? randomUUID(), content, null, conversation, extra.replyTo ?? null, extra.attachments ?? []]);
}

export async function resetRateLimits(db) {
  await db.admin.query('delete from public.rate_limit_counters');
}
