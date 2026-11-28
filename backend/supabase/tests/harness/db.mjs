// Test harness: boots a throwaway PostgreSQL 17 server, applies the Supabase
// stand-in schemas plus every migration in backend/supabase/migrations, and
// offers helpers to run SQL as a specific authenticated user under RLS.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');
const stubsFile = path.resolve(here, 'supabase_stubs.sql');
const fixturesFile = path.resolve(here, '../../seed/dev_fixtures.sql');

export async function startDatabase({ port = 5600 + Math.floor(Math.random() * 300), withFixtures = false, poolMax = 250, postgresFlags = [] } = {}) {
  const dataDir = path.join(os.tmpdir(), `teklozy-pg-${process.pid}-${Date.now()}`);
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: false,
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
  if (withFixtures) await admin.query(fs.readFileSync(fixturesFile, 'utf8'));

  const pool = new pg.Pool({ ...config, max: poolMax });
  // Idle clients are terminated when the server stops; that is expected.
  pool.on('error', () => {});

  async function createUser(email, { role = 'student', confirmed = true } = {}) {
    const { rows } = await admin.query(
      `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
       values ($1, case when $2 then now() else null end, jsonb_build_object('requested_role', 'student', 'full_name', $1::text))
       returning id`,
      [email, confirmed],
    );
    const id = rows[0].id;
    if (role !== 'student') await admin.query('update public.profiles set role = $2 where id = $1', [id, role]);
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

  async function stop() {
    await pool.end().catch(() => {});
    await admin.end().catch(() => {});
    await server.stop().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  return { admin, pool, config, createUser, as, rpc, rpcRows, stop, server, dataDir };
}
