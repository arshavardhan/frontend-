// Account creation and role safety (release scope 2026-12).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';

describe('student accounts', () => {
  let db;
  before(async () => { db = await startDatabase(); });
  after(async () => { await db?.stop(); });

  const signUp = async (email, meta) => (await db.admin.query(
    `insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2::jsonb) returning id`,
    [email, JSON.stringify(meta)])).rows[0].id;

  it('creates an ordinary student profile for e-mail and Google sign-ups', async () => {
    const a = await signUp('plain@example.test', { full_name: '  Asha Rao  ' });
    const g = await signUp('google@example.test', { name: 'Google Person', avatar_url: 'https://x', iss: 'https://accounts.google.com' });
    const rows = (await db.admin.query('select id, full_name, role from public.profiles where id = any($1)', [[a, g]])).rows;
    assert.deepEqual(rows.map((r) => [r.full_name, r.role]).sort(), [['Asha Rao', 'student'], ['Google Person', 'student']]);
  });

  it('never derives mentor or management roles from user-controlled sign-up metadata', async () => {
    for (const requested of ['teacher', 'management', 'admin']) {
      const id = await signUp(`${requested}@example.test`, { requested_role: requested, role: requested, full_name: 'X' });
      const { rows } = await db.admin.query('select role from public.profiles where id = $1', [id]);
      assert.equal(rows[0].role, 'student', requested);
    }
  });

  it('does not let a signed-in user change their own role or anyone else\'s profile', async () => {
    const u = await db.createUser({});
    const other = await db.createUser({});
    await assert.rejects(db.as(u, (c) => c.query(`update public.profiles set role = 'management' where id = $1`, [u.id])), /permission denied/);
    const { rows } = await db.as(u, (c) => c.query('select id from public.profiles'));
    assert.deepEqual(rows.map((r) => r.id), [u.id]);
    assert.equal((await db.as(u, (c) => c.query('select public.is_management() m'))).rows[0].m, false);
    void other;
  });

  it('reports pre-existing self-assigned roles for staff review without changing them', async () => {
    const legacy = (await db.admin.query(`insert into auth.users (email, raw_user_meta_data) values ('old@example.test', '{"requested_role":"teacher"}') returning id`)).rows[0].id;
    await db.admin.query(`update public.profiles set role = 'teacher' where id = $1`, [legacy]);
    const rows = (await db.service((c) => c.query('select * from public.audit_self_assigned_roles()'))).rows;
    assert.ok(rows.some((r) => r.user_id === legacy && r.role === 'teacher'));
    await assert.rejects(db.as(await db.createUser({}), (c) => c.query('select * from public.audit_self_assigned_roles()')), /permission denied/);
  });
});
