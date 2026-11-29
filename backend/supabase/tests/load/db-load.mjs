// Database-tier load test for the community RPCs.
//
// What it measures: latency/throughput/errors of the real SQL functions (RLS,
// permission checks, rate limiter, idempotency, pagination, realtime.send
// enqueue) on a throwaway PostgreSQL 17 server, with virtual users sharing a
// bounded connection pool the way PostgREST/Supavisor would.
//
// What it does NOT measure: Supabase's Realtime WebSocket fan-out, PostgREST
// HTTP overhead, network latency, or Supabase plan quotas. Use
// load/realtime-load.mjs against a staging project for those.
//
// Usage:
//   node load/db-load.mjs                       # default: 100,500,1000 users, all scenarios
//   USERS=100,500 DURATION_S=20 POOL=60 SCENARIOS=distributed,crowded node load/db-load.mjs
import os from 'node:os';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { startDatabase } from '../harness/db.mjs';

const USERS = (process.env.USERS || '100,500,1000').split(',').map(Number);
const DURATION_S = Number(process.env.DURATION_S || 20);
// Users join over RAMP_S seconds (initial history load); steady-state ops are
// recorded only after the ramp so start-up queueing is reported separately.
const RAMP_S = Number(process.env.RAMP_S || 10);
// Reconnect burst spread: 0 = everyone at once (worst case); >0 = client jitter window.
const BURST_SPREAD_MS = Number(process.env.BURST_SPREAD_MS || 0);
const POOL = Number(process.env.POOL || 60);
const SCENARIOS = (process.env.SCENARIOS || 'distributed,crowded,reconnect,reconnect_jitter,mixed,ratelimit').split(',');
const OUT = process.env.OUT || '';
const CLUBS = ['dev-club', 'ai-data-club', 'design-creative-club', 'cyber-cloud-club', 'innovation-club'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms) => ms * (0.5 + Math.random());

function pct(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10) / 10;
}

class Recorder {
  constructor() { this.ops = {}; }
  async time(name, fn) {
    const op = (this.ops[name] ||= { lat: [], ok: 0, err: 0, errors: {} });
    const t = performance.now();
    try {
      const r = await fn();
      op.lat.push(performance.now() - t);
      op.ok += 1;
      return r;
    } catch (e) {
      op.err += 1;
      const key = (e.message || 'error').split(':')[0].slice(0, 60);
      op.errors[key] = (op.errors[key] || 0) + 1;
      return undefined;
    }
  }
  summary(seconds) {
    return Object.fromEntries(Object.entries(this.ops).map(([k, v]) => [k, {
      ok: v.ok, err: v.err, per_s: Math.round((v.ok / seconds) * 10) / 10,
      p50_ms: pct(v.lat, 50), p95_ms: pct(v.lat, 95), p99_ms: pct(v.lat, 99), max_ms: v.lat.length ? Math.round(Math.max(...v.lat)) : null,
      errors: v.errors,
    }]));
  }
}

// Host CPU counters from /proc/stat (Linux). Busy share covers Postgres and the
// load generator together; the generator's own CPU is reported separately.
function hostCpu() {
  try {
    const f = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const idle = f[3] + (f[4] || 0);
    const total = f.reduce((a, b) => a + b, 0);
    return { idle, total };
  } catch { return null; }
}

async function seedUsers(db, n) {
  // Fast bulk seeding of approved members with usernames (test-only).
  const { rows } = await db.admin.query(
    `insert into auth.users (email, email_confirmed_at)
       select 'load' || g || '-' || $2 || '@load.test', now() from generate_series(1, $1) g
     returning id, email`, [n, randomUUID().slice(0, 6)]);
  const users = rows.map((r, i) => ({ id: r.id, email: r.email, club: CLUBS[i % CLUBS.length] }));
  await db.admin.query(
    `insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college, status)
     select 'LOAD-' || u.id, u.club, u.club, u.id::uuid, 'Load', u.email, 'Load College', 'Active'
       from jsonb_to_recordset($1::jsonb) as u(id text, club text, email text)`, [JSON.stringify(users)]);
  await db.admin.query(
    `insert into public.community_profiles (user_id, username)
     select u.id::uuid, 'ld_' || substr(replace(u.id, '-', ''), 1, 20) from jsonb_to_recordset($1::jsonb) as u(id text)`, [JSON.stringify(users)]);
  // Onboarding records the privacy gates require (adult, current policies, consent).
  await db.admin.query(
    `insert into public.age_declarations (user_id, birth_date) select u.id::uuid, date '2000-01-01' from jsonb_to_recordset($1::jsonb) as u(id text);
     insert into public.policy_acceptances (user_id, policy_slug, policy_version, context, action)
       select u.id::uuid, s, public.current_policy_version(s), 'application', case when s = 'privacy' then 'acknowledged' else 'accepted' end
         from jsonb_to_recordset($1::jsonb) as u(id text), unnest(array['terms','privacy','community_guidelines']) s;
     insert into public.consent_records (user_id, purpose_key, action, notice_slug, notice_version, source)
       select u.id::uuid, 'community_participation', 'granted', 'privacy', public.current_policy_version('privacy'), 'application'
         from jsonb_to_recordset($1::jsonb) as u(id text);`.replace(/\$1/g, `'${JSON.stringify(users).replace(/'/g, "''")}'`));
  return users;
}

async function channelIds(db) {
  const { rows } = await db.admin.query(`select id, club_id, slug from public.community_channels`);
  return rows;
}

async function relaxLimits(db, relaxed) {
  // The scenarios model ordinary activity well under the per-user limits, but
  // the history/mark_read limits are per-user and we want them in effect.
  if (relaxed) await db.admin.query(`update public.rate_limit_policies set max_count = max_count * 10 where action in ('presence','typing')`);
  else await db.admin.query(`update public.rate_limit_policies set max_count = max_count / 10 where action in ('presence','typing')`);
}

async function runScenario(db, name, users, channels) {
  const rec = new Recorder();
  const general = Object.fromEntries(channels.filter((c) => c.slug === 'general').map((c) => [c.club_id, c.id]));
  const crowdedChannel = general['dev-club'];
  if (name === 'crowded') {
    // Everyone joins dev-club for the crowded-channel case.
    await db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college, status)
      select 'LOADX-' || u, 'dev-club', 'dev', u::uuid, 'Load', 'x', 'c', 'Active' from unnest($1::text[]) u
      on conflict (club_id, student_id) where student_id is not null do nothing`, [users.map((u) => u.id)]);
  }
  const rampEnd = Date.now() + RAMP_S * 1000;
  const deadline = rampEnd + DURATION_S * 1000;
  const cpu0 = hostCpu();
  const nodeCpu0 = process.cpuUsage();
  const started = performance.now();

  const vu = async (u, i) => {
    const channel = name === 'crowded' ? crowdedChannel : general[u.club];
    if (name === 'reconnect' || name === 'reconnect_jitter') {
      // Burst: everyone reconnects (topic auth, join check, catch-up). `reconnect`
      // is the worst case (all within 200 ms); `reconnect_jitter` uses the
      // client's 5 s rekey jitter window.
      await sleep(Math.random() * (name === 'reconnect_jitter' ? (BURST_SPREAD_MS || 5000) : 200));
      const topic = await rec.time('get_realtime_topic', () => db.rpc(u, 'get_realtime_topic', [channel, null]));
      await rec.time('realtime_join_auth', () => db.as(u, async (c) => (await c.query('select public.realtime_can_receive(realtime.topic()) ok')).rows[0].ok, { topic }));
      await rec.time('catchup_get_messages', () => db.rpc(u, 'get_messages', [channel, null, null, null, new Date(Date.now() - 3600e3).toISOString(), '00000000-0000-0000-0000-000000000000', 100]));
      await rec.time('unread_summary', () => db.rpc(u, 'get_unread_summary', []));
      return;
    }
    if (name === 'ratelimit') {
      if (i > 0) return; // one abusive user hammering sends
      while (Date.now() < deadline) {
        await rec.time('send_message', () => db.rpc(u, 'send_message', [randomUUID(), 'spam', channel, null, null, []]));
      }
      return;
    }
    // distributed / crowded / mixed: ordinary activity
    await sleep(Math.random() * RAMP_S * 1000);
    await rec.time('ramp:get_messages_initial', () => db.rpc(u, 'get_messages', [channel, null, null, null, null, null, 50]));
    // Spread first steady-state actions across one full pacing interval.
    await sleep(Math.max(0, rampEnd - Date.now()) + Math.random() * (name === 'mixed' ? 5000 : 10000));
    while (Date.now() < deadline) {
      const roll = Math.random();
      if (name === 'mixed' ? roll < 0.5 : roll < 0.35) {
        const saved = await rec.time('send_message', () => db.rpc(u, 'send_message', [randomUUID(), `hello from ${u.id.slice(0, 6)} ${Date.now()}`, channel, null, null, []]));
        if (saved && Math.random() < 0.3) await rec.time('mark_read', () => db.rpc(u, 'mark_read', [saved.id]));
      } else if (roll < 0.8) {
        await rec.time('get_messages_page', () => db.rpc(u, 'get_messages', [channel, null, null, null, null, null, 50]));
      } else if (roll < 0.9) {
        await rec.time('signal_typing', () => db.rpc(u, 'signal_typing', [channel, null]));
      } else {
        await rec.time('list_club_channels', () => db.rpc(u, 'list_club_channels', [name === 'crowded' ? 'dev-club' : u.club, false]));
      }
      // Ordinary pacing: one action every ~10s per user on average (~5s in mixed).
      await sleep(Math.min(jitter(name === 'mixed' ? 5000 : 10000), Math.max(0, deadline - Date.now())));
    }
  };

  await Promise.all(users.map((u, i) => vu(u, i)));
  const seconds = name.startsWith('reconnect') || name === 'ratelimit' ? (performance.now() - started) / 1000 : DURATION_S;
  const cpu1 = hostCpu();
  const nodeCpu = process.cpuUsage(nodeCpu0);
  const { rows: [counts] } = await db.admin.query(`select (select count(*) from public.messages)::int messages, (select count(*) from realtime.messages)::int realtime_events`);
  return {
    scenario: name,
    users: users.length,
    seconds: Math.round(seconds * 10) / 10,
    ops: rec.summary(seconds),
    host_cpu_busy_pct: cpu0 && cpu1 ? Math.round((1 - (cpu1.idle - cpu0.idle) / (cpu1.total - cpu0.total)) * 1000) / 10 : null,
    peak_rss_mb_generator: Math.round(process.memoryUsage().rss / 2 ** 20),
    load_generator_cpu_seconds: Math.round(((nodeCpu.user + nodeCpu.system) / 1e6) * 10) / 10,
    totals_after: counts,
  };
}

async function main() {
  const results = [];
  const env = {
    host: `${os.cpus().length} vCPU (${os.cpus()[0]?.model?.trim()}), ${Math.round(os.totalmem() / 2 ** 30)} GiB RAM`,
    postgres: 'embedded PostgreSQL 17.12, default config + max_connections=300',
    pool: POOL,
    duration_s: DURATION_S,
    node: process.version,
  };
  console.log('environment', env);
  for (const n of USERS) {
    for (const scenario of SCENARIOS) {
      const db = await startDatabase({ poolMax: POOL, communication: true });
      try {
        await relaxLimits(db, true);
        const users = await seedUsers(db, n);
        const channels = await channelIds(db);
        // Pre-populate history so pages are realistic.
        await db.admin.query(`insert into public.messages (channel_id, author_id, client_request_id, content, content_hash, created_at)
          select ch.id, $1::uuid, gen_random_uuid(), 'seed ' || g, 'seed', now() - make_interval(secs => g)
          from public.community_channels ch, generate_series(1, 200) g where ch.slug = 'general'`, [users[0].id]);
        const r = await runScenario(db, scenario, users, channels);
        results.push(r);
        console.log(JSON.stringify(r));
      } finally {
        await db.stop();
      }
    }
  }
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ env, results }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
