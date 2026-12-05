// Boots a throwaway PostgreSQL 17 server, applies the Supabase stand-in schemas
// (auth.users, roles, auth.uid()/auth.jwt()) and every migration in
// backend/supabase/migrations in order, and runs SQL as anon/authenticated
// users under RLS exactly as PostgREST would.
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

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

export async function startDatabase({ upTo = null } = {}) {
  const port = await freePort();
  const dataDir = path.join(os.tmpdir(), `teklozy-hm-pg-${process.pid}-${Date.now()}-${port}`);
  const server = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'postgres', port, persistent: false, onLog: () => {}, onError: () => {} });
  await server.initialise();
  await server.start();
  const config = { host: 'localhost', port, user: 'postgres', password: 'postgres', database: 'postgres' };
  const admin = new pg.Client(config);
  await admin.connect();
  await admin.query(fs.readFileSync(stubsFile, 'utf8'));
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort().filter((f) => !upTo || f <= upTo);
  for (const file of files) {
    try { await admin.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8')); } catch (error) { error.message = `${file}: ${error.message}`; await admin.end(); await server.stop(); throw error; }
  }
  const pool = new pg.Pool({ ...config, max: 50 });
  pool.on('error', () => {});

  let seq = 0;
  async function createUser({ role = 'student', meta = {}, email } = {}) {
    seq += 1;
    const mail = email ?? `user${seq}-${Math.random().toString(36).slice(2, 8)}@example.test`;
    const { rows } = await admin.query(
      `insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2::jsonb) returning id`,
      [mail, JSON.stringify({ full_name: mail, ...meta })],
    );
    const id = rows[0].id;
    if (role !== 'student') await admin.query('update public.profiles set role = $2 where id = $1', [id, role]);
    return { id, email: mail };
  }

  async function as(user, fn) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      if (user) {
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user.id, role: 'authenticated', email: user.email })]);
        await client.query('set local role authenticated');
      } else {
        await client.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
        await client.query('set local role anon');
      }
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally { client.release(); }
  }

  async function stop() { await pool.end().catch(() => {}); await admin.end().catch(() => {}); await server.stop().catch(() => {}); fs.rmSync(dataDir, { recursive: true, force: true }); }
  return { admin, pool, as, createUser, stop, files };
}
