// Test harness: creates a throwaway PostgreSQL database, applies the Supabase
// stand-ins plus every migration in backend/supabase/migrations, and offers
// helpers to run SQL as a specific signed-in user under RLS.
//
// By default it boots embedded-postgres (works on Windows/macOS/Linux as a
// normal user). Set PG_TEST_URL=postgres://user@host:port/postgres to use an
// existing local server instead (needed when running as root, which initdb
// refuses). Never point PG_TEST_URL at a real Supabase project.
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');
const stubsFile = path.resolve(here, 'supabase_stubs.sql');

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export async function startDatabase() {
  let server = null;
  let base;
  if (process.env.PG_TEST_URL) {
    base = process.env.PG_TEST_URL;
  } else {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const port = await freePort();
    server = new EmbeddedPostgres({
      databaseDir: path.join(os.tmpdir(), `teklozy-pay-${process.pid}-${Date.now()}`),
      user: 'postgres', password: 'postgres', port, persistent: false,
      onLog: () => {}, onError: () => {},
    });
    await server.initialise();
    await server.start();
    base = `postgres://postgres:postgres@localhost:${port}/postgres`;
  }
  const dbName = `pay_${crypto.randomBytes(4).toString('hex')}`;
  const root = new pg.Client({ connectionString: base });
  await root.connect();
  await root.query(`create database ${dbName}`);
  await root.end();
  const url = new URL(base);
  url.pathname = `/${dbName}`;
  const connectionString = url.toString();

  const admin = new pg.Client({ connectionString });
  await admin.connect();
  await admin.query(fs.readFileSync(stubsFile, 'utf8'));
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await admin.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    } catch (error) {
      error.message = `${file}: ${error.message}`;
      throw error;
    }
  }
  const pool = new pg.Pool({ connectionString, max: 30 });

  async function stop() {
    await pool.end();
    await admin.end();
    const r = new pg.Client({ connectionString: base });
    await r.connect();
    await r.query(`drop database if exists ${dbName} with (force)`);
    await r.end();
    if (server) await server.stop();
  }

  async function createUser({ email, role = 'student' } = {}) {
    const id = crypto.randomUUID();
    const mail = email ?? `${id.slice(0, 8)}@example.test`;
    await admin.query('insert into auth.users (id, email) values ($1, $2)', [id, mail]);
    if (role !== 'student') await admin.query('update public.profiles set role = $2 where id = $1', [id, role]);
    return { id, email: mail };
  }

  // Runs fn(client) inside a transaction as `role` with the given JWT subject,
  // like PostgREST does for a signed-in (or anonymous) browser request.
  async function as(user, fn, role = user ? 'authenticated' : 'anon') {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(`select set_config('request.jwt.claim.sub', $1, true),
                                 set_config('request.jwt.claim.role', $2, true),
                                 set_config('request.jwt.claims', $3, true)`,
        [user?.id ?? '', role, JSON.stringify(user ? { sub: user.id, email: user.email, role } : { role })]);
      await client.query(`set local role ${role}`);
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

  // Service-role access, as an Edge Function would have.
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

  return { admin, pool, as, service, createUser, stop };
}
