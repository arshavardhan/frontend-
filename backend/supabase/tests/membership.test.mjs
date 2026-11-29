import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';
import { applicationPayload, expectError, CLUB, OTHER_CLUB, resetRateLimits } from './harness/fixtures.mjs';

describe('membership integrity', () => {
  let db;
  let reviewer;
  before(async () => {
    db = await startDatabase();
    reviewer = await db.createUser('reviewer@teklozy.test', { role: 'management' });
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  it('keeps the five existing clubs without duplicates and seeds default channels', async () => {
    const { rows } = await db.admin.query('select id from public.clubs order by id');
    assert.deepEqual(rows.map((r) => r.id), ['ai-data-club', 'cyber-cloud-club', 'design-creative-club', 'dev-club', 'innovation-club']);
    const ch = await db.admin.query(`select club_id, array_agg(slug order by position) s from public.community_channels group by club_id`);
    assert.equal(ch.rows.length, 5);
    for (const r of ch.rows) assert.deepEqual(r.s, ['welcome', 'announcements', 'general', 'introductions', 'help', 'resources', 'showcase']);
  });

  it('requires authentication to submit and rejects direct anonymous inserts', async () => {
    await expectError(db.rpc(null, 'submit_club_application', [applicationPayload(CLUB)]), /permission denied|Sign in/);
    await expectError(
      db.as(null, (c) => c.query(`insert into public.club_applications (id, club_id, club_name, full_name, email, phone, college, degree, branch, current_year, graduation_year, location, current_course, specialization, relevant_coursework, academic_projects_summary, certifications, primary_interest, reason_for_joining, learning_goals, expected_contributions, hackathon_experience, hours_per_week, work_mode_preference) values ('X','dev-club','x','Anon','a@b.co','1','c','d','b','1','2028','l','c','s','r','a','c','p','r','l','e','h','4','r')`)),
      /permission denied/,
    );
  });

  it('binds ownership to auth.uid() and ignores the client-supplied e-mail', async () => {
    const student = await db.createUser('owner@teklozy.test');
    const app = await db.rpc(student, 'submit_club_application', [applicationPayload(CLUB, { email: 'victim@other.test', studentId: '00000000-0000-0000-0000-000000000001' })]);
    assert.equal(app.student_id, student.id);
    assert.equal(app.email, 'owner@teklozy.test');
    // A retry for the same club is idempotent: same application, no new place.
    const again = await db.rpc(student, 'submit_club_application', [applicationPayload(CLUB)]);
    assert.equal(again.id, app.id);
    assert.equal(again.replayed, true);
  });

  it('only shows students their own applications (by user id, not e-mail)', async () => {
    const a = await db.createUser('reader-a@teklozy.test');
    const b = await db.createUser('reader-b@teklozy.test');
    await db.rpc(a, 'submit_club_application', [applicationPayload(CLUB)]);
    // A legacy row carrying b's e-mail but no user id must NOT be visible to b.
    await db.admin.query(`insert into public.club_applications (id, club_id, club_name, full_name, email, phone, college, degree, branch, current_year, graduation_year, location, current_course, specialization, relevant_coursework, academic_projects_summary, certifications, primary_interest, reason_for_joining, learning_goals, expected_contributions, hackathon_experience, hours_per_week, work_mode_preference) values ('LEGACY-1','ai-data-club','AI','Legacy','reader-b@teklozy.test','1','c','d','b','1','2028','l','c','s','r','a','c','p','r','l','e','h','4','r')`);
    const seenByB = await db.as(b, (c) => c.query('select id from public.club_applications'));
    assert.equal(seenByB.rows.length, 0);
    const seenByA = await db.as(a, (c) => c.query('select id, student_id from public.club_applications'));
    assert.equal(seenByA.rows.length, 1);
    assert.equal(seenByA.rows[0].student_id, a.id);
  });

  it('approves atomically and idempotently under concurrent requests', async () => {
    const student = await db.createUser('concurrent@teklozy.test');
    const app = await db.rpc(student, 'submit_club_application', [applicationPayload(OTHER_CLUB)]);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => db.rpc(reviewer, 'review_club_application', [app.id, 'Accepted', null])),
    );
    assert.ok(results.every((r) => r.status === 'fulfilled'), JSON.stringify(results.filter((r) => r.status === 'rejected').map((r) => r.reason.message)));
    const memberships = await db.admin.query('select * from public.club_memberships where student_id = $1', [student.id]);
    assert.equal(memberships.rows.length, 1);
    assert.equal(memberships.rows[0].status, 'Active');
    const membershipIds = new Set(results.map((r) => r.value.membership.membership_id));
    assert.equal(membershipIds.size, 1);
    assert.equal(results.filter((r) => r.value.changed).length, 1, 'exactly one request changes the status');
    const { rows } = await db.admin.query('select status, membership_id from public.club_applications where id = $1', [app.id]);
    assert.equal(rows[0].status, 'Accepted');
    assert.equal(rows[0].membership_id, memberships.rows[0].membership_id);
  });

  it('enforces one membership per user per club at the database level', async () => {
    const student = await db.createUser('dupe@teklozy.test');
    await db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college) values ('M-1','dev-club','Dev',$1,'n','dupe@teklozy.test','c')`, [student.id]);
    await expectError(
      db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college) values ('M-2','dev-club','Dev',$1,'n','dupe@teklozy.test','c')`, [student.id]),
      /duplicate key/,
    );
  });

  it('reactivates instead of duplicating, and rejecting later deactivates access', async () => {
    const student = await db.createUser('reactivate@teklozy.test');
    const app = await db.rpc(student, 'submit_club_application', [applicationPayload(CLUB)]);
    await db.rpc(reviewer, 'review_club_application', [app.id, 'Accepted', 'Welcome']);
    await db.rpc(reviewer, 'review_club_application', [app.id, 'Rejected', 'Conduct']);
    let m = await db.admin.query('select status from public.club_memberships where student_id = $1', [student.id]);
    assert.deepEqual(m.rows.map((r) => r.status), ['Inactive']);
    await db.rpc(reviewer, 'review_club_application', [app.id, 'Accepted', null]);
    m = await db.admin.query('select status from public.club_memberships where student_id = $1', [student.id]);
    assert.deepEqual(m.rows.map((r) => r.status), ['Active']);
    const notes = await db.rpcRows(reviewer, 'list_application_notes', [app.id]);
    assert.deepEqual(notes.map((n) => n.note), ['Welcome', 'Conduct']);
  });

  it('rejects reviews from unauthorized users and blocks direct membership or role writes', async () => {
    const student = await db.createUser('sneaky@teklozy.test');
    const app = await db.rpc(student, 'submit_club_application', [applicationPayload(CLUB)]);
    await expectError(db.rpc(student, 'review_club_application', [app.id, 'Accepted', null]), /not allowed/);
    await expectError(db.as(student, (c) => c.query(`update public.club_applications set status = 'Accepted' where id = $1`, [app.id])), /permission denied/);
    await expectError(
      db.as(student, (c) => c.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college) values ('X','dev-club','d',$1,'n','e','c')`, [student.id])),
      /permission denied/,
    );
    await db.rpc(reviewer, 'review_club_application', [app.id, 'Accepted', null]);
    await expectError(db.as(student, (c) => c.query(`update public.club_memberships set community_role = 'owner' where student_id = $1`, [student.id])), /permission denied/);
    await expectError(db.as(student, (c) => c.query(`update public.profiles set role = 'management' where id = $1`, [student.id])), /permission denied/);
  });

  it('lets a club owner review only their own club', async () => {
    const owner = await db.createUser('clubowner@teklozy.test');
    const ownerApp = await db.rpc(owner, 'submit_club_application', [applicationPayload('cyber-cloud-club')]);
    await db.rpc(reviewer, 'review_club_application', [ownerApp.id, 'Accepted', null]);
    await db.admin.query(`update public.club_memberships set community_role = 'owner' where student_id = $1`, [owner.id]);
    const applicant = await db.createUser('applicant-cyber@teklozy.test');
    const app1 = await db.rpc(applicant, 'submit_club_application', [applicationPayload('cyber-cloud-club')]);
    const app2 = await db.rpc(applicant, 'submit_club_application', [applicationPayload('innovation-club')]);
    const ok = await db.rpc(owner, 'review_club_application', [app1.id, 'Shortlisted', null]);
    assert.equal(ok.application.status, 'Shortlisted');
    await expectError(db.rpc(owner, 'review_club_application', [app2.id, 'Accepted', null]), /not allowed/);
  });

  it('refuses to approve legacy applications without a user and reconciles them through a trusted, audited path', async () => {
    await db.admin.query(`insert into public.club_applications (id, club_id, club_name, full_name, email, phone, college, degree, branch, current_year, graduation_year, location, current_course, specialization, relevant_coursework, academic_projects_summary, certifications, primary_interest, reason_for_joining, learning_goals, expected_contributions, hackathon_experience, hours_per_week, work_mode_preference) values ('LEGACY-2','design-creative-club','Design','Legacy','legacy@teklozy.test','1','c','d','b','1','2028','l','c','s','r','a','c','p','r','l','e','h','4','r')`);
    await expectError(db.rpc(reviewer, 'review_club_application', ['LEGACY-2', 'Accepted', null]), /not linked/);
    const legacyUser = await db.createUser('legacy@teklozy.test');
    const otherUser = await db.createUser('someone-else@teklozy.test');
    const student = await db.createUser('not-staff@teklozy.test');
    await expectError(db.rpc(student, 'admin_link_application_user', ['LEGACY-2', legacyUser.id, null]), /Not allowed/);
    await expectError(db.rpc(reviewer, 'admin_link_application_user', ['LEGACY-2', otherUser.id, null]), /does not match/);
    await db.rpc(reviewer, 'admin_link_application_user', ['LEGACY-2', legacyUser.id, null]);
    const res = await db.rpc(reviewer, 'review_club_application', ['LEGACY-2', 'Accepted', null]);
    assert.equal(res.membership.student_id, legacyUser.id);
    const audit = await db.admin.query(`select action from public.membership_audit_log where application_id = 'LEGACY-2' order by id`);
    assert.deepEqual(audit.rows.map((r) => r.action), ['link_application_user', 'review_application']);
  });

  it('rate-limits application submissions server-side', async () => {
    const spammer = await db.createUser('spam@teklozy.test');
    await db.admin.query(`update public.rate_limit_policies set max_count = 2 where action = 'submit_application'`);
    try {
      await db.rpc(spammer, 'submit_club_application', [applicationPayload('dev-club')]);
      await db.rpc(spammer, 'submit_club_application', [applicationPayload('ai-data-club')]);
      await expectError(db.rpc(spammer, 'submit_club_application', [applicationPayload('innovation-club')]), /rate_limited/);
    } finally {
      await db.admin.query(`update public.rate_limit_policies set max_count = 5 where action = 'submit_application'`);
    }
  });

  it('no longer exposes the membership roster to anonymous visitors', async () => {
    await expectError(db.as(null, (c) => c.query('select * from public.club_memberships')), /permission denied/);
  });

  it('restricts resume uploads to the applicant folder and reads to owner and reviewers', async () => {
    const student = await db.createUser('resume-owner@teklozy.test');
    const other = await db.createUser('resume-other@teklozy.test');
    const own = `applicants/${student.id}/1_cv.pdf`;
    await db.as(student, (c) => c.query(`insert into storage.objects (bucket_id, name, owner) values ('club-resumes', $1, $2)`, [own, student.id]));
    await expectError(
      db.as(student, (c) => c.query(`insert into storage.objects (bucket_id, name, owner) values ('club-resumes', $1, $2)`, [`applicants/${other.id}/x.pdf`, student.id])),
      /row-level security/,
    );
    await expectError(
      db.as(null, (c) => c.query(`insert into storage.objects (bucket_id, name) values ('club-resumes', 'applicants/anon/x.pdf')`)),
      /row-level security|permission denied/,
    );
    const seenByOther = await db.as(other, (c) => c.query(`select name from storage.objects where bucket_id = 'club-resumes'`));
    assert.equal(seenByOther.rows.length, 0);
    // Reviewers need a short-lived, audited grant tied to an application.
    const readAsReviewer = () => db.as(reviewer, (c) => c.query(`select name from storage.objects where bucket_id = 'club-resumes' and name = $1`, [own]));
    assert.equal((await readAsReviewer()).rows.length, 0);
    const withResume = await db.rpc(student, 'submit_club_application', [applicationPayload('dev-club', { resumeStoragePath: own })]);
    assert.equal(withResume.resume_storage_path, own);
    await expectError(db.rpc(other, 'authorize_resume_access', [withResume.id]), /not allowed/i);
    await db.rpc(reviewer, 'authorize_resume_access', [withResume.id]);
    assert.equal((await readAsReviewer()).rows.length, 1);
    const log = await db.admin.query(`select purpose from public.sensitive_access_log where resource_type = 'resume' and resource_id = $1 and actor_id = $2`, [withResume.id, reviewer.id]);
    assert.deepEqual(log.rows.map((r) => r.purpose), ['application_review']);
    // Submitting with someone else's resume path drops the path.
    const app = await db.rpc(student, 'submit_club_application', [applicationPayload('innovation-club', { resumeStoragePath: `applicants/${other.id}/x.pdf` })]);
    assert.equal(app.resume_storage_path, null);
  });

  it('persists announcements only for authorized publishers; members-only by default, public only when chosen', async () => {
    // The announcement feed is deferred with communication; exercise it with the feature re-enabled.
    await db.enableCommunication();
    const student = await db.createUser('announce-student@teklozy.test');
    await expectError(db.rpc(student, 'publish_club_announcement', ['dev-club', 'Hello world', 'Body text', false, 'members', null]), /not allowed/);
    const row = await db.rpc(reviewer, 'publish_club_announcement', ['dev-club', 'Kickoff', 'Meet on Saturday', true, 'members', null]);
    assert.equal(row.title, 'Kickoff');
    const anonView = await db.as(null, (c) => c.query(`select title from public.club_announcements where title = 'Kickoff'`));
    assert.equal(anonView.rows.length, 0, 'members-only announcement is not publicly readable');
    const { rows } = await db.admin.query(`select announcements::text a from public.clubs where id = 'dev-club'`);
    assert.ok(!rows[0].a.includes('Kickoff'), 'members-only content is not copied into the public catalog');
    await db.rpc(reviewer, 'publish_club_announcement', ['dev-club', 'Open day', 'Visitors welcome', false, 'public', null]);
    const pub = await db.as(null, (c) => c.query(`select title from public.club_announcements where title = 'Open day'`));
    assert.equal(pub.rows.length, 1);
  });
});
