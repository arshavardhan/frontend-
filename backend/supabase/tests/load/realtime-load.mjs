// End-to-end Realtime load test against a STAGING Supabase project.
//
// NOT run as part of CI and never against production. It signs in N pre-made
// test accounts (approved members with usernames), opens one private channel
// subscription per client, sends messages through the send_message RPC, and
// measures delivery lag (send start → broadcast received by other clients),
// connection/join failures, reconnect-burst recovery and rate limiting.
//
// Prerequisites (see docs/community/LOAD_TESTING.md):
//   * a staging project with all migrations applied
//   * LOAD_ACCOUNTS_FILE: JSON array of {"email","password"} for approved,
//     username-claimed test members (create with scripts in that doc)
//   * plan quotas large enough for the chosen CONNECTIONS (Free: 200, Pro: 500
//     concurrent; raising beyond that needs spend-cap off or Team/Enterprise)
//
// Usage:
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... LOAD_ACCOUNTS_FILE=accounts.json \
//   CONNECTIONS=100 SCENARIO=distributed|crowded|reconnect DURATION_S=60 \
//   SEND_INTERVAL_MS=10000 node load/realtime-load.mjs
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const CONNECTIONS = Number(process.env.CONNECTIONS || 100);
const SCENARIO = process.env.SCENARIO || 'distributed';
const DURATION_S = Number(process.env.DURATION_S || 60);
const SEND_INTERVAL_MS = Number(process.env.SEND_INTERVAL_MS || 10000);
const RAMP_MS = Number(process.env.RAMP_MS || 20000);

if (!URL || !ANON || !process.env.LOAD_ACCOUNTS_FILE) {
  console.error('Set SUPABASE_URL, SUPABASE_ANON_KEY and LOAD_ACCOUNTS_FILE. Refusing to run.');
  process.exit(2);
}
if (/prod/i.test(URL) && process.env.I_UNDERSTAND_THIS_IS_PRODUCTION !== 'yes') {
  console.error('URL looks like production. Use a staging project.');
  process.exit(2);
}

const accounts = JSON.parse(fs.readFileSync(process.env.LOAD_ACCOUNTS_FILE, 'utf8')).slice(0, CONNECTIONS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (v, p) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.ceil((p / 100) * v.length) - 1)] : null);

const sentAt = new Map(); // message id -> send start (ms)
const stats = { lag: [], persist: [], joinFail: 0, joined: 0, sendOk: 0, sendErr: 0, rateLimited: 0, received: 0, reconnectMs: [] };

async function client(account, index) {
  const sb = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: true } });
  const { data, error } = await sb.auth.signInWithPassword(account);
  if (error) throw new Error(`sign-in failed for #${index}: ${error.message}`);
  sb.realtime.setAuth(data.session.access_token);
  const { data: clubs } = await sb.rpc('list_community_clubs');
  const clubId = SCENARIO === 'crowded' ? 'dev-club' : clubs?.[0]?.club_id;
  const { data: channels } = await sb.rpc('list_club_channels', { p_club_id: clubId, p_include_archived: false });
  const channel = channels.find((c) => c.slug === 'general');
  let ch;
  const join = async () => {
    const t0 = Date.now();
    const { data: topic, error: topicError } = await sb.rpc('get_realtime_topic', { p_channel_id: channel.id, p_conversation_id: null });
    if (topicError) throw topicError;
    ch = sb.channel(topic, { config: { private: true } });
    ch.on('broadcast', { event: 'message_created' }, ({ payload }) => {
      stats.received += 1;
      const start = sentAt.get(payload.id);
      if (start && payload.author_id !== data.user.id) stats.lag.push(Date.now() - start);
    });
    await new Promise((resolve) => ch.subscribe((s) => {
      if (s === 'SUBSCRIBED') { stats.joined += 1; resolve(); }
      if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { stats.joinFail += 1; resolve(); }
    }));
    return Date.now() - t0;
  };
  await join();
  return { sb, channel, rejoin: async () => { await sb.removeChannel(ch); return join(); }, close: () => sb.removeAllChannels() };
}

async function main() {
  console.log({ URL: URL.replace(/\/\/([^.]+)/, '//***'), CONNECTIONS, SCENARIO, DURATION_S, SEND_INTERVAL_MS });
  const clients = [];
  for (let i = 0; i < accounts.length; i += 1) {
    clients.push(client(accounts[i], i).catch((e) => { stats.joinFail += 1; console.error(e.message); return null; }));
    await sleep(RAMP_MS / accounts.length);
  }
  const ready = (await Promise.all(clients)).filter(Boolean);
  console.log(`connected ${ready.length}/${accounts.length}`);

  if (SCENARIO === 'reconnect') {
    const times = await Promise.all(ready.map((c) => c.rejoin().catch(() => null)));
    stats.reconnectMs = times.filter((t) => t !== null);
  }

  const deadline = Date.now() + DURATION_S * 1000;
  await Promise.all(ready.map(async (c) => {
    await sleep(Math.random() * SEND_INTERVAL_MS);
    while (Date.now() < deadline) {
      const t0 = Date.now();
      const id = randomUUID();
      const { data, error } = await c.sb.rpc('send_message', { p_client_request_id: id, p_content: `load ${t0}`, p_channel_id: c.channel.id, p_conversation_id: null, p_reply_to_id: null, p_attachment_ids: [] });
      if (error) { stats.sendErr += 1; if (/rate_limited/.test(error.message)) stats.rateLimited += 1; }
      else { stats.sendOk += 1; stats.persist.push(Date.now() - t0); sentAt.set(data.id, t0); }
      await sleep(SEND_INTERVAL_MS * (0.5 + Math.random()));
    }
  }));
  await sleep(3000);
  ready.forEach((c) => c.close());
  console.log(JSON.stringify({
    scenario: SCENARIO, connections: ready.length, joined: stats.joined, join_failures: stats.joinFail,
    sends_ok: stats.sendOk, send_errors: stats.sendErr, rate_limited: stats.rateLimited,
    persist_ms: { p50: pct(stats.persist, 50), p95: pct(stats.persist, 95), p99: pct(stats.persist, 99) },
    delivery_lag_ms: { p50: pct(stats.lag, 50), p95: pct(stats.lag, 95), p99: pct(stats.lag, 99), samples: stats.lag.length },
    reconnect_ms: { p50: pct(stats.reconnectMs, 50), p95: pct(stats.reconnectMs, 95) },
    broadcasts_received: stats.received,
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
