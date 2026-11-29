// Test harness: boots a throwaway PostgreSQL 17 server, applies the Supabase
// stand-in schemas plus every migration in backend/supabase/migrations, and
// offers helpers to run SQL as a specific authenticated user under RLS.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');
const stubsFile = path.resolve(here, 'supabase_stubs.sql');
const fixturesFile = path.resolve(here, '../../seed/dev_fixtures.sql');

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// communication: false (default) tests the release configuration, where chat,
// DMs, presence, channels, attachments and the announcement feed are switched
// off by migration 202611300001. Suites for those deferred features pass
// communication: true, which applies the re-enable script after the migrations.
const enableCommunicationFile = path.resolve(here, '../../rollback/202611300001_enable_communication.sql');

export async function startDatabase({ port: requestedPort, withFixtures = false, eligibility = { mode: 'adults_only', minimum_age: 18 }, effectivePolicies = true, poolMax = 250, postgresFlags = [], communication = false } = {}) {
  const port = requestedPort ?? await freePort();
  const dataDir = path.join(os.tmpdir(), `teklozy-pg-${process.pid}-${Date.now()}-${port}`);
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true, // stop() removes the directory itself; restore tests need it to survive restarts
    onLog: () => {},
    onError: () => {},
    postgresFlags: ['-c', 'max_connections=300', ...postgresFlags],
  });
  await server.initialise();
  await server.start();
  const config = { host: 'localhost', port, user: 'postgres', password: 'postgres', database: 'postgres' };
  const admin = new pg.Client(config);
  await admin.connect();
  await admin.query(fs.readFileSync(stubsFile, 'utf8'));
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    try {
      await admin.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    } catch (error) {
      error.message = `${file}: ${error.message}`;
      throw error;
    }
  }
  if (communication) await admin.query(fs.readFileSync(enableCommunicationFile, 'utf8'));
  if (withFixtures) await admin.query(fs.readFileSync(fixturesFile, 'utf8'));
  // The migrations ship with the eligibility policy deliberately unset (new
  // sign-ups blocked). Feature tests run under an adults-only policy; privacy
  // tests switch modes explicitly.
  // Real policy versions only become effective after legal review. Tests that
  // exercise onboarding publish clearly-labelled TEST versions instead.
  if (effectivePolicies) {
    await admin.query(`insert into public.policy_documents (slug, version, effective_date, content_sha256, change_class, requires_acceptance, response_kind, legal_review_reference, summary_of_changes)
      values ('terms', '9.9.9-test', current_date, repeat('0', 64), 'initial', true, 'accept', 'TEST-FIXTURE-NOT-A-REVIEW', 'test fixture'),
             ('privacy', '9.9.9-test', current_date, repeat('0', 64), 'initial', true, 'acknowledge', 'TEST-FIXTURE-NOT-A-REVIEW', 'test fixture'),
             ('community_guidelines', '9.9.9-test', current_date, repeat('0', 64), 'initial', true, 'accept', 'TEST-FIXTURE-NOT-A-REVIEW', 'test fixture')`);
  }
  if (eligibility) {
    await admin.query(`update public.platform_settings set value = $1::jsonb where key = 'eligibility'`, [JSON.stringify(eligibility)]);
  }

  const pool = new pg.Pool({ ...config, max: poolMax });
  // Idle clients are terminated when the server stops; that is expected.
  pool.on('error', () => {});

  // onboard=true simulates a user who completed the age, policy and consent
  // steps (inserted directly; the flows themselves are covered by privacy tests).
  let userSeq = 0;
  async function createUser(emailOrOptions, maybeOptions = {}) {
    // Accepts createUser('a@b.test', { role }) or createUser({ role }) (email generated).
    const options = typeof emailOrOptions === 'object' && emailOrOptions !== null ? emailOrOptions : maybeOptions;
    userSeq += 1;
    const email = typeof emailOrOptions === 'string'
      ? emailOrOptions
      : options.email ?? `user${userSeq}-${Math.random().toString(36).slice(2, 8)}@example.test`;
    const { role = 'student', confirmed = true, onboard = true, birthDate = '2000-01-01' } = options;
    const { rows } = await admin.query(
      `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
       values ($1, case when $2 then now() else null end, jsonb_build_object('requested_role', 'student', 'full_name', $1::text))
       returning id`,
      [email, confirmed],
    );
    const id = rows[0].id;
    if (role !== 'student') await admin.query('update public.profiles set role = $2 where id = $1', [id, role]);
    if (onboard) {
      await admin.query(
        `insert into public.age_declarations (user_id, birth_date) values ($1, $2);
         insert into public.policy_acceptances (user_id, policy_slug, policy_version, context, action)
           select $1, s, public.current_policy_version(s), 'application', case when s = 'privacy' then 'acknowledged' else 'accepted' end
             from unnest(array['terms','privacy','community_guidelines']) s;
         insert into public.consent_records (user_id, purpose_key, action, notice_slug, notice_version, source)
           select $1, p, 'granted', 'privacy', public.current_policy_version('privacy'), 'application'
             from unnest(array['club_application','resume_processing','community_participation']) p;`.replace(/\$1/g, `'${id}'`).replace(/\$2/g, `'${birthDate}'`),
      );
    }
    return { id, email };
  }

  // Runs fn(client) inside a transaction with the given user's JWT claims and the
  // `authenticated` role, exactly as PostgREST does. Pass user=null for anon.
  async function as(user, fn, { topic } = {}) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      if (user) {
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ sub: user.id, role: 'authenticated', email: user.email }),
        ]);
        await client.query('set local role authenticated');
      } else {
        await client.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
        await client.query('set local role anon');
      }
      if (topic) await client.query(`select set_config('realtime.topic', $1, true)`, [topic]);
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Convenience: call an RPC as a user and return the first column of the first row.
  async function rpc(user, fnName, args = []) {
    const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
    return as(user, async (c) => {
      // `select * from f() r` expands composite results into columns and names
      // scalar results `r`, so both shapes come back usefully.
      const { rows, fields } = await c.query(`select * from public.${fnName}(${placeholders}) r`, args);
      if (!rows.length) return undefined;
      if (fields.length === 1 && fields[0].name === 'r') return rows[0].r;
      return rows[0];
    });
  }

  async function rpcRows(user, fnName, args = []) {
    const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
    return as(user, async (c) => (await c.query(`select * from public.${fnName}(${placeholders})`, args)).rows);
  }

  // Runs fn(client) as service_role (what Edge Functions use), in a transaction.
  async function service(fn) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('set local role service_role');
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function stop() {
    await pool.end().catch(() => {});
    await admin.end().catch(() => {});
    await server.stop().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  return { admin, pool, config, createUser, as, rpc, rpcRows, service, stop, server, dataDir, enableCommunication: () => admin.query(fs.readFileSync(enableCommunicationFile, 'utf8')) };
}
