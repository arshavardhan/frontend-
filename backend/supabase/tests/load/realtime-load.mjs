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
//   CONNECTIONS=100 SCENARIO=distributed|crowded|busy|reconnect|announcement DURATION_S=60 \
//   SEND_INTERVAL_MS=10000 SENDERS=20 node load/realtime-load.mjs
//
// Scenarios:
//   distributed   each client in its first club's #general (realistic spread)
//   crowded/busy  everyone in one club's #general; only SENDERS clients post
//                 (busy-channel fan-out: deliveries ≈ messages × connections)
//   reconnect     simultaneous rejoin burst
//   announcement  everyone opens one club's announcement feed; client #0
//                 (must be an owner/moderator) publishes ANNOUNCEMENTS items;
//                 measures signal delivery + authorised re-fetch latency
//
// Output includes broadcasts_received and bytes_received, i.e. the recipient
// deliveries that Supabase bills as Realtime messages (plus one per send).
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
const SENDERS = Number(process.env.SENDERS || 0); // 0 = every client sends
const ANNOUNCEMENTS = Number(process.env.ANNOUNCEMENTS || 3);
const LOAD_CLUB = process.env.LOAD_CLUB || 'dev-club';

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
const stats = { lag: [], persist: [], joinFail: 0, joined: 0, sendOk: 0, sendErr: 0, rateLimited: 0, received: 0, bytes: 0, reconnectMs: [], feedLag: [], feedFetch: [] };
const announcedAt = new Map();

async function client(account, index) {
  const sb = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: true } });
  const { data, error } = await sb.auth.signInWithPassword(account);
  if (error) throw new Error(`sign-in failed for #${index}: ${error.message}`);
  sb.realtime.setAuth(data.session.access_token);
  const { data: clubs } = await sb.rpc('list_community_clubs');
  const shared = ['crowded', 'busy', 'announcement'].includes(SCENARIO);
  const clubId = shared ? LOAD_CLUB : clubs?.[0]?.club_id;
  const { data: channels } = await sb.rpc('list_club_channels', { p_club_id: clubId, p_include_archived: false });
  const channel = channels.find((c) => c.slug === 'general');
  let ch;
  const join = async () => {
    const t0 = Date.now();
    const { data: topic, error: topicError } = SCENARIO === 'announcement'
      ? await sb.rpc('get_announcement_topic', { p_club_id: clubId })
      : await sb.rpc('get_realtime_topic', { p_channel_id: channel.id, p_conversation_id: null });
    if (topicError) throw topicError;
    ch = sb.channel(topic, { config: { private: true } });
    ch.on('broadcast', { event: '*' }, ({ event, payload }) => {
      stats.received += 1;
      stats.bytes += JSON.stringify(payload ?? {}).length;
      if (event === 'message_created') {
        const start = sentAt.get(payload.id);
        if (start && payload.author_id !== data.user.id) stats.lag.push(Date.now() - start);
      } else if (event === 'feed_changed') {
        const start = announcedAt.get(payload.announcement_id);
        if (start) stats.feedLag.push(Date.now() - start);
        const f0 = Date.now();
        // What the app does on a hint: one authorised, bounded fetch.
        void sb.rpc('list_club_announcements', { p_club_id: clubId, p_before_at: null, p_before_id: null, p_limit: 20 })
          .then(({ data: page }) => { stats.feedFetch.push(Date.now() - f0); stats.bytes += JSON.stringify(page ?? {}).length; });
      }
    });
    await new Promise((resolve) => ch.subscribe((s) => {
      if (s === 'SUBSCRIBED') { stats.joined += 1; resolve(); }
      if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { stats.joinFail += 1; resolve(); }
    }));
    return Date.now() - t0;
  };
  await join();
  return { sb, channel, clubId, rejoin: async () => { await sb.removeChannel(ch); return join(); }, close: () => sb.removeAllChannels() };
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
  if (SCENARIO === 'announcement') {
    const publisher = ready[0];
    for (let i = 0; i < ANNOUNCEMENTS; i += 1) {
      const t0 = Date.now();
      const { data, error } = await publisher.sb.rpc('publish_club_announcement', {
        p_club_id: publisher.clubId, p_title: `Load announcement ${i}`, p_content: `Load test ${t0}`, p_is_important: false,
        p_visibility: 'members', p_client_request_id: randomUUID() });
      if (error) { stats.sendErr += 1; console.error(error.message); } else { stats.sendOk += 1; stats.persist.push(Date.now() - t0); announcedAt.set(data.id, t0); }
      await sleep(Math.max(1000, (DURATION_S * 1000) / ANNOUNCEMENTS));
    }
  }
  const senders = SCENARIO === 'announcement' ? [] : SENDERS > 0 ? ready.slice(0, SENDERS) : ready;
  await Promise.all(senders.map(async (c) => {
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
    bytes_received_payload_only: stats.bytes,
    estimated_billable_realtime_messages: stats.received + stats.sendOk,
    feed_signal_lag_ms: { p50: pct(stats.feedLag, 50), p95: pct(stats.feedLag, 95), samples: stats.feedLag.length },
    feed_fetch_ms: { p50: pct(stats.feedFetch, 50), p95: pct(stats.feedFetch, 95) },
    note: 'Compare with the Realtime Messages and Peak Connections figures in the Supabase usage page for the same window.',
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
