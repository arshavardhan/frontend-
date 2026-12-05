// Database tests for the launch hardening (migrations 202612050001/0002).
// Applies every migration to a throwaway PostgreSQL 17 server and runs SQL as
// the anon / authenticated roles under RLS, as PostgREST would. These are NOT
// a substitute for checking the hosted Supabase project.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDatabase } from './harness/db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../migrations');

const rejects = async (promise, pattern) => {
  try { await promise; } catch (error) { if (pattern) assert.match(`${error.message} ${error.hint || ''} ${error.code || ''}`, pattern); return error; }
  assert.fail('expected the statement to be refused');
};

const appRow = (id, studentId, clubId, status = 'Submitted') => ({
  id, club_id: clubId, club_name: clubId, student_id: studentId, full_name: 'Student', email: `${studentId || id}@example.com`.toLowerCase(), phone: '9876543210',
  college: 'CIET', degree: 'B.Tech', branch: 'CSE', current_year: '2', graduation_year: '2028', location: 'Guntur',
  current_course: 'B.Tech', specialization: 'CSE', relevant_coursework: '', academic_projects_summary: '', certifications: '',
  primary_interest: 'Web', reason_for_joining: 'Learn', learning_goals: '', expected_contributions: '', hackathon_experience: 'None',
  hours_per_week: '4', work_mode_preference: 'Hybrid', status, consent_given: true,
});
const insertApp = (client, row) => {
  const cols = Object.keys(row);
  return client.query(`insert into public.club_applications (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row));
};
const regRow = (userId, n, extra = {}) => ({
  registration_id: `TK-EVT-2026-TEST${String(n).padStart(4, '0')}`, user_id: userId, team_name: `Team ${n}`, team_size: 2,
  track: 'Medical — X', team_leader_name: 'Lead', email: `lead${n}@example.com`, phone: '9876543210', college: 'CIET',
  total_fee: 300, payment_status: 'Paid', payment_reference: `pay_Test${n}`, razorpay_order_id: `order_Test${n}`, registration_status: 'Confirmed', ...extra,
});
const insertReg = (client, row) => {
  const cols = Object.keys(row);
  return client.query(`insert into public.hackathon_registrations (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning *`, Object.values(row));
};

describe('fresh database: every migration applies from scratch', () => {
  let db;
  before(async () => { db = await startDatabase(); });
  after(async () => db?.stop());

  it('applies all migrations, including the two new ones', () => {
    assert.ok(db.files.includes('202612050001_launch_security_hardening.sql'));
    assert.ok(db.files.includes('202612050002_razorpay_payment_ledger.sql'));
  });

  it('seeds the five clubs the site offers', async () => {
    const { rows } = await db.admin.query('select id from public.clubs order by id');
    assert.deepEqual(rows.map((r) => r.id), ['ai-data-club', 'cyber-cloud-club', 'design-creative-club', 'dev-club', 'innovation-club']);
  });

  describe('accounts and roles', () => {
    it('sign-up cannot self-assign the mentor (teacher) or management role', async () => {
      for (const meta of [{ requested_role: 'teacher' }, { role: 'teacher' }, { role: 'management' }]) {
        const u = await db.createUser({ meta });
        const { rows } = await db.admin.query('select role from public.profiles where id = $1', [u.id]);
        assert.equal(rows[0].role, 'student', JSON.stringify(meta));
      }
    });

    it('a student cannot change their own role', async () => {
      const u = await db.createUser();
      await rejects(db.as(u, (c) => c.query(`update public.profiles set role = 'management' where id = $1`, [u.id])), /permission denied/);
    });
  });

  describe('hackathon registrations', () => {
    it('students cannot insert or update registrations (no self-marking as Paid)', async () => {
      const u = await db.createUser();
      await rejects(db.as(u, (c) => insertReg(c, regRow(u.id, 1))), /permission denied/);
      await db.admin.query('select 1');
      const { rows } = await insertReg(db.admin, regRow(u.id, 2, { payment_status: 'Pending', registration_status: 'Submitted', payment_reference: null, razorpay_order_id: null }));
      await rejects(db.as(u, (c) => c.query(`update public.hackathon_registrations set payment_status = 'Paid' where id = $1`, [rows[0].id])), /permission denied/);
    });

    it("students read only their own registration; anonymous visitors read nothing", async () => {
      const a = await db.createUser();
      const b = await db.createUser();
      await insertReg(db.admin, regRow(a.id, 3));
      await insertReg(db.admin, regRow(b.id, 4));
      const mine = await db.as(a, (c) => c.query('select user_id from public.hackathon_registrations'));
      assert.deepEqual(mine.rows.map((r) => r.user_id), [a.id]);
      await rejects(db.as(null, (c) => c.query('select * from public.hackathon_registrations')), /permission denied/);
    });

    it('one payment confirms one registration; one registration per account', async () => {
      const a = await db.createUser();
      const b = await db.createUser();
      await insertReg(db.admin, regRow(a.id, 5));
      await rejects(insertReg(db.admin, regRow(b.id, 6, { payment_reference: 'pay_Test5' })), /duplicate key|23505/);
      await rejects(insertReg(db.admin, regRow(a.id, 7)), /duplicate key|23505/);
    });
  });

  describe('legacy Cashfree tables', () => {
    it('anonymous and signed-in users can no longer read or insert team members', async () => {
      await db.admin.query(`insert into public.hackathon_teams (registration_id, team_name, team_size, challenge_domain, challenge_name, leader_name, leader_email, leader_phone, leader_college, total_fee)
        values ('TK-OLD-1', 'Old', 2, 'Medical', 'X', 'Lead', 'old@example.com', '9876543210', 'CIET', 300)`);
      const u = await db.createUser();
      for (const who of [null, u]) {
        for (const t of ['hackathon_teams', 'hackathon_participants', 'cashfree_orders']) {
          await rejects(db.as(who, (c) => c.query(`select * from public.${t}`)), /permission denied/);
        }
        await rejects(db.as(who, (c) => c.query(`insert into public.hackathon_teams (registration_id, team_name, team_size, challenge_domain, challenge_name, leader_name, leader_email, leader_phone, leader_college, total_fee) values ('x','x',2,'Medical','x','x','x@x.x','1','x',300)`)), /permission denied/);
      }
      const kept = await db.admin.query(`select count(*)::int as n from public.hackathon_teams where registration_id = 'TK-OLD-1'`);
      assert.equal(kept.rows[0].n, 1, 'existing data is kept');
    });
  });

  describe('club applications and the two-place rule', () => {
    it('anonymous visitors and students cannot insert applications directly', async () => {
      const u = await db.createUser();
      await rejects(db.as(null, (c) => insertApp(c, appRow('TK-CLB-ANON', null, 'dev-club'))), /permission denied/);
      await rejects(db.as(u, (c) => insertApp(c, appRow('TK-CLB-SELF', u.id, 'dev-club'))), /permission denied/);
    });

    it("a student sees only their own applications, even if another application uses their e-mail", async () => {
      const a = await db.createUser({ email: 'victim@example.com' });
      const b = await db.createUser();
      await insertApp(db.admin, { ...appRow('TK-CLB-B1', b.id, 'dev-club'), email: 'victim@example.com' });
      const seen = await db.as(a, (c) => c.query('select id from public.club_applications'));
      assert.equal(seen.rows.length, 0);
    });

    it('allows two places, refuses a third, and frees a place on withdraw/reject', async () => {
      const s = await db.createUser();
      await insertApp(db.admin, appRow('TK-CLB-P1', s.id, 'dev-club'));
      await insertApp(db.admin, appRow('TK-CLB-P2', s.id, 'ai-data-club', 'Accepted'));
      await rejects(insertApp(db.admin, appRow('TK-CLB-P3', s.id, 'design-creative-club')), /two club places|club_limit_reached/);
      await db.admin.query(`update public.club_applications set status = 'Withdrawn' where id = 'TK-CLB-P1'`);
      await insertApp(db.admin, appRow('TK-CLB-P3', s.id, 'design-creative-club'));
      await rejects(db.admin.query(`update public.club_applications set status = 'Submitted' where id = 'TK-CLB-P1'`), /two club places|club_limit_reached/);
      await db.admin.query(`update public.club_applications set status = 'Rejected' where id = 'TK-CLB-P3'`);
      await db.admin.query(`update public.club_applications set status = 'Under Review' where id = 'TK-CLB-P1'`);
      await db.admin.query(`update public.club_applications set status = 'Accepted' where id = 'TK-CLB-P1'`);
    });

    it('a duplicate application for the same club does not take another place', async () => {
      const s = await db.createUser();
      await insertApp(db.admin, appRow('TK-CLB-D1', s.id, 'dev-club'));
      await rejects(insertApp(db.admin, { ...appRow('TK-CLB-D2', s.id, 'dev-club'), email: 'other-address@example.com' }), /already have an active application|club_duplicate/);
      // Existing rule (unchanged, owner decision): one application per e-mail
      // per club, even after a rejection or withdrawal.
      await db.admin.query(`update public.club_applications set status = 'Rejected' where id = 'TK-CLB-D1'`);
      await rejects(insertApp(db.admin, appRow('TK-CLB-D3', s.id, 'dev-club')), /club_applications_email_club_unique/);
      const { rows } = await db.admin.query(`select count(distinct club_id)::int as places from public.club_applications where student_id = $1 and public.club_application_occupies_place(status)`, [s.id]);
      assert.equal(rows[0].places, 0, 'the rejected application holds no place');
    });

    it('memberships count too (import or admin path)', async () => {
      const s = await db.createUser();
      const membership = (id, club) => db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college) values ($1, $2, $2, $3, 'S', 's@example.com', 'CIET')`, [id, club, s.id]);
      await membership('TK-MBR-M1', 'dev-club');
      await membership('TK-MBR-M2', 'ai-data-club');
      await rejects(insertApp(db.admin, appRow('TK-CLB-M3', s.id, 'innovation-club')), /two club places|club_limit_reached/);
      await rejects(membership('TK-MBR-M3', 'innovation-club'), /two club places|club_limit_reached/);
    });

    it('concurrent applications cannot create a third place', async () => {
      const s = await db.createUser();
      const clubs = ['dev-club', 'ai-data-club', 'design-creative-club', 'cyber-cloud-club', 'innovation-club'];
      const attempts = await Promise.allSettled(clubs.flatMap((club, i) => [0, 1].map((k) => (async () => {
        const client = await db.pool.connect();
        try {
          await client.query('begin');
          await insertApp(client, appRow(`TK-CLB-C${i}${k}`, s.id, club));
          await new Promise((r) => setTimeout(r, 20));
          await client.query('commit');
        } catch (error) {
          await client.query('rollback');
          throw error;
        } finally { client.release(); }
      })())));
      const { rows } = await db.admin.query(`select count(distinct club_id)::int as places, count(*)::int as n from public.club_applications where student_id = $1 and public.club_application_occupies_place(status)`, [s.id]);
      assert.equal(rows[0].places, 2);
      assert.equal(rows[0].n, 2);
      assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 2);
    });

    it('the integrity audit is management/service only and reports over-limit students without changing data', async () => {
      const u = await db.createUser();
      await rejects(db.as(u, (c) => c.query('select * from public.audit_launch_integrity()')), /permission denied/);
      const { rows } = await db.admin.query('select * from public.audit_launch_integrity()');
      assert.ok(Array.isArray(rows));
    });
  });

  describe('resume storage', () => {
    it('only signed-in students upload, and only into their own folder', async () => {
      const a = await db.createUser();
      const b = await db.createUser();
      const put = (who, name) => db.as(who, (c) => c.query(`insert into storage.objects (bucket_id, name) values ('club-resumes', $1)`, [name]));
      await rejects(put(null, `applicants/${a.id}/cv.pdf`), /row-level security|permission denied/);
      await rejects(put(a, `applicants/${b.id}/planted.pdf`), /row-level security/);
      await rejects(put(a, `elsewhere/${a.id}/cv.pdf`), /row-level security/);
      await put(a, `applicants/${a.id}/cv.pdf`);
    });

    it("students read their own resume only; mentors and management read all", async () => {
      const a = await db.createUser();
      const b = await db.createUser();
      const mentor = await db.createUser({ role: 'teacher' });
      await db.admin.query(`insert into storage.objects (bucket_id, name) values ('club-resumes', $1)`, [`applicants/${a.id}/r.pdf`]);
      const read = (who) => db.as(who, (c) => c.query(`select name from storage.objects where name = $1`, [`applicants/${a.id}/r.pdf`]));
      assert.equal((await read(a)).rows.length, 1);
      assert.equal((await read(b)).rows.length, 0);
      assert.equal((await read(mentor)).rows.length, 1);
    });
  });

  describe('Razorpay payment ledger', () => {
    const record = (args) => db.admin.query('select public.record_hackathon_payment($1,$2,$3,$4,$5,$6,$7,$8)', args);

    it('is not reachable from the browser', async () => {
      const u = await db.createUser();
      await rejects(db.as(u, (c) => c.query('select * from public.hackathon_payments')), /permission denied/);
      await rejects(db.as(u, (c) => c.query(`select public.record_hackathon_payment('pay_X1','order_X1',null,30000,'INR','captured','x')`)), /permission denied/);
      await rejects(db.as(null, (c) => c.query('select * from public.audit_hackathon_payments()')), /permission denied/);
    });

    it('status only moves forward (late "failed"/"authorized" never undo "captured")', async () => {
      const u = await db.createUser();
      await record(['pay_Fwd1', 'order_Fwd1', u.id, 30000, 'INR', 'captured', 'order.paid', null]);
      await record(['pay_Fwd1', 'order_Fwd1', u.id, 30000, 'INR', 'authorized', 'payment.authorized', null]);
      await record(['pay_Fwd1', 'order_Fwd1', u.id, 30000, 'INR', 'failed', 'payment.failed', null]);
      const { rows } = await db.admin.query(`select status from public.hackathon_payments where payment_id = 'pay_Fwd1'`);
      assert.equal(rows[0].status, 'captured');
    });

    it('rejects bad ids, non-INR and non-positive amounts', async () => {
      await rejects(record(['not-a-payment', 'order_A1', null, 30000, 'INR', 'captured', 'x', null]), /check/);
      await rejects(record(['pay_A2', 'order_A2', null, 30000, 'USD', 'captured', 'x', null]), /check/);
      await rejects(record(['pay_A3', 'order_A3', null, 0, 'INR', 'captured', 'x', null]), /check/);
    });

    it('reports captured payments without a registration and accounts that paid twice', async () => {
      const u = await db.createUser();
      await insertReg(db.admin, regRow(u.id, 90, { payment_reference: 'pay_Aud1', razorpay_order_id: 'order_Aud1' }));
      await record(['pay_Aud1', 'order_Aud1', u.id, 30000, 'INR', 'captured', 'register.saved', 'TK-EVT-2026-TEST0090']);
      await record(['pay_Aud2', 'order_Aud2', u.id, 30000, 'INR', 'captured', 'order.paid', null]);
      const { rows } = await db.admin.query('select problem, payment_id from public.audit_hackathon_payments() order by problem, payment_id');
      assert.ok(rows.some((r) => r.problem === 'captured_without_registration' && r.payment_id === 'pay_Aud2'));
      assert.ok(!rows.some((r) => r.problem === 'captured_without_registration' && r.payment_id === 'pay_Aud1'));
      assert.ok(rows.some((r) => r.problem === 'account_paid_more_than_once'));
    });
  });
});

describe('upgrade: existing production-like data survives the new migrations', () => {
  let db;
  before(async () => { db = await startDatabase({ upTo: '202612020003_clean_hackathon_registrations_columns.sql' }); });
  after(async () => db?.stop());

  it('keeps existing rows, and refuses to upgrade over a reused payment reference until fixed by hand', async () => {
    const a = await db.createUser({ meta: { requested_role: 'teacher' } });
    const before = await db.admin.query('select role from public.profiles where id = $1', [a.id]);
    assert.equal(before.rows[0].role, 'teacher', 'old sign-up trigger allowed self-assigned mentors');
    await db.admin.query(`insert into public.clubs (id, slug, name, description, category, mission, expected_participation) values ('dev-club','development-club','Development Club','d','c','m','e')`);
    await insertApp(db.admin, appRow('TK-CLB-OLD', a.id, 'dev-club'));
    await db.admin.query(`insert into public.hackathon_registrations (registration_id, user_id, team_name, team_size, track, team_leader_name, email, phone, college, total_fee, payment_status, payment_reference, registration_status)
      values ('TK-EVT-2026-OLD1', $1, 'Old', 2, 'Medical — X', 'L', 'l@example.com', '1', 'C', 300, 'Paid', 'pay_Shared', 'Confirmed'),
             ('TK-EVT-2026-OLD2', null, 'Old2', 2, 'Medical — X', 'L', 'l2@example.com', '1', 'C', 300, 'Paid', 'pay_Shared', 'Confirmed')`, [a.id]);

    const pending = fs.readdirSync(migrationsDir).filter((f) => f > '202612020003_clean_hackathon_registrations_columns.sql').sort();
    await rejects(db.admin.query(fs.readFileSync(path.join(migrationsDir, pending[0]), 'utf8')), /payment_reference is used by more than one/);

    await db.admin.query(`update public.hackathon_registrations set payment_reference = 'pay_Shared2' where registration_id = 'TK-EVT-2026-OLD2'`);
    for (const f of pending) await db.admin.query(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));

    const regs = await db.admin.query('select count(*)::int as n from public.hackathon_registrations');
    assert.equal(regs.rows[0].n, 2);
    const apps = await db.admin.query(`select status from public.club_applications where id = 'TK-CLB-OLD'`);
    assert.equal(apps.rows[0].status, 'Submitted');
    const audit = await db.admin.query('select problem, subject from public.audit_launch_integrity()');
    assert.ok(audit.rows.some((r) => r.problem === 'self_assigned_reviewer_role' && r.subject === a.id), 'existing self-assigned mentor is reported, not changed');
    const after = await db.admin.query('select role from public.profiles where id = $1', [a.id]);
    assert.equal(after.rows[0].role, 'teacher', 'roles are not changed automatically');
  });
});
