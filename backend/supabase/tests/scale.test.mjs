// LOCAL DATABASE SCALE TEST — 1,000 distinct fixture users, 1,000 distinct
// persisted messages, 5 clubs, two-club limit, busy channel, pagination and
// badge queries, with measurements written to load/results/.
// Isolated embedded PostgreSQL only. Never point this at production.
//
// Measures database-side latency and the number of Realtime messages the
// database EMITS. Recipient deliveries depend on how many sockets are
// subscribed; those are derived from the subscription policy and stated
// assumptions in docs/community/LAUNCH_COST_MODEL.md, not measured here.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { applicationPayload, expectError } from './harness/fixtures.mjs';

const USERS = Number(process.env.SCALE_USERS || 1000);
const CONCURRENCY = Number(process.env.SCALE_CONCURRENCY || 25);
const BUSY_SHARE = 0.3; // 30% of messages go to one busy channel

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(2) : null; };
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
async function timed(fn) { const t = performance.now(); try { const r = await fn(); return { ok: true, ms: performance.now() - t, r }; } catch (e) { return { ok: false, ms: performance.now() - t, e }; } }

describe(`scale: ${USERS} users, ${USERS} messages [local database]`, () => {
  let db;
  const results = { started_at: new Date().toISOString(), environment: 'embedded PostgreSQL 17 (local), single process', users: USERS, concurrency: CONCURRENCY };
  let users;
  let clubs;
  before(async () => { db = await startDatabase({ poolMax: CONCURRENCY + 5, communication: true }); });
  after(async () => {
    results.finished_at = new Date().toISOString();
    const dir = new URL('./load/results/', import.meta.url);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(new URL(`scale-${results.started_at.slice(0, 10)}.json`, dir), JSON.stringify(results, null, 2));
    await db?.stop();
  });

  it('creates 1,000 distinct registered users with onboarding records', async () => {
    const t = performance.now();
    users = await pool(Array.from({ length: USERS }, (_, i) => i), CONCURRENCY, (i) => db.createUser(`scale-${i}-${randomUUID().slice(0, 6)}@teklozy.test`));
    results.create_users_s = +((performance.now() - t) / 1000).toFixed(1);
    assert.equal(new Set(users.map((u) => u.id)).size, USERS);
    clubs = (await db.admin.query('select id from public.clubs order by id')).rows.map((r) => r.id);
  });

  it('enrols everyone in two clubs and refuses every third place', async () => {
    // Direct (import-style) inserts still pass through the place guard.
    await pool(users, CONCURRENCY, async (u, i) => {
      for (const c of [clubs[i % 5], clubs[(i + 1) % 5]]) {
        await db.pool.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college)
                             values ($1, $2, 'club', $3, 'Scale User', $4, 'College')`, [`TK-SCL-${randomUUID().slice(0, 12)}`, c, u.id, u.email]);
      }
      await db.pool.query(`insert into public.community_profiles (user_id, username, avatar_color) values ($1, $2, 'sky')`, [u.id, `scale_${i}`]);
    });
    const third = await pool(users.slice(0, 200), CONCURRENCY, (u, i) => timed(() => db.rpc(u, 'submit_club_application', [applicationPayload(clubs[(i + 2) % 5])])));
    assert.ok(third.every((r) => !r.ok && /club_place_limit/.test(r.e.message)), 'no third place');
    results.third_place_attempt_ms = { p50: pct(third.map((r) => r.ms), 50), p95: pct(third.map((r) => r.ms), 95) };
    const over = await db.admin.query(`select count(*)::int n from (select student_id from public.club_memberships where status = 'Active' group by 1 having count(*) > 2) x`);
    assert.equal(over.rows[0].n, 0);
    results.memberships_per_club = (await db.admin.query(`select club_id, count(*)::int n from public.club_memberships where status = 'Active' group by 1 order by 1`)).rows;
  });

  it('persists 1,000 distinct messages from 1,000 distinct senders (30% into one busy channel)', async () => {
    const channels = Object.fromEntries((await db.admin.query(`select club_id, id from public.community_channels where slug = 'general'`)).rows.map((r) => [r.club_id, r.id]));
    const busyClub = clubs[0];
    const statsBefore = (await db.admin.query('select xact_commit, tup_inserted, blks_hit, blks_read from pg_stat_database where datname = current_database()')).rows[0];
    const rtBefore = (await db.admin.query('select coalesce(max(id), 0) m from realtime.messages')).rows[0].m;
    const t = performance.now();
    const sends = await pool(users, CONCURRENCY, (u, i) => {
      // Members of clubs[0] are users with i%5 in {0, 4} (40%); 75% of them post
      // there, so ~30% of all messages land in one busy channel.
      const memberOfBusy = i % 5 === 0 || i % 5 === 4;
      const club = memberOfBusy && (i * 7919) % 100 < (BUSY_SHARE / 0.4) * 100 ? busyClub : clubs[i % 5];
      return timed(() => db.rpc(u, 'send_message', [randomUUID(), `scale message ${i} ${randomUUID()}`, channels[club], null, null, []]));
    });
    const wall = (performance.now() - t) / 1000;
    const failed = sends.filter((s) => !s.ok);
    assert.equal(failed.length, 0, failed[0]?.e?.message);
    const statsAfter = (await db.admin.query('select xact_commit, tup_inserted, blks_hit, blks_read from pg_stat_database where datname = current_database()')).rows[0];
    const count = (await db.admin.query(`select count(*)::int n, count(distinct author_id)::int a from public.messages where content like 'scale message %'`)).rows[0];
    assert.equal(count.n, USERS);
    assert.equal(count.a, USERS);
    const emitted = (await db.admin.query(`select event, count(*)::int n from realtime.messages where id > $1 group by 1`, [rtBefore])).rows;
    const perChannel = (await db.admin.query(`select c.club_id, count(*)::int n from public.messages m join public.community_channels c on c.id = m.channel_id
                                              where m.content like 'scale message %' group by 1 order by 1`)).rows;
    results.send = {
      messages: USERS, errors: failed.length, wall_s: +wall.toFixed(2), throughput_per_s: +(USERS / wall).toFixed(1),
      persisted_latency_ms: { p50: pct(sends.map((s) => s.ms), 50), p95: pct(sends.map((s) => s.ms), 95), p99: pct(sends.map((s) => s.ms), 99) },
      db_transactions: Number(statsAfter.xact_commit) - Number(statsBefore.xact_commit),
      db_rows_inserted: Number(statsAfter.tup_inserted) - Number(statsBefore.tup_inserted),
      buffer_reads_from_disk: Number(statsAfter.blks_read) - Number(statsBefore.blks_read),
      realtime_messages_emitted_by_db: emitted,
      messages_per_club_general: perChannel,
    };
    results.storage = (await db.admin.query(`select pg_total_relation_size('public.messages')::bigint total_bytes,
                                              (pg_total_relation_size('public.messages') / greatest((select count(*) from public.messages), 1))::int bytes_per_message`)).rows[0];
    assert.deepEqual(emitted.map((e) => e.event), ['message_created'], 'one emit per message, to the channel topic only');
  });

  it('pages the busy channel completely with a stable cursor and measures response sizes', async () => {
    const reader = users[0];
    const general = (await db.admin.query(`select id from public.community_channels where slug = 'general' and club_id = $1`, [clubs[0]])).rows[0].id;
    const ids = [];
    const pageMs = [];
    const pageBytes = [];
    let cursor = null;
    for (let i = 0; i < 100; i += 1) {
      const r = await timed(() => db.rpc(reader, 'get_messages', [general, null, cursor?.created_at ?? null, cursor?.id ?? null, null, null, 50]));
      assert.ok(r.ok, r.e?.message);
      pageMs.push(r.ms);
      pageBytes.push(Buffer.byteLength(JSON.stringify(r.r)));
      const msgs = r.r.messages;
      ids.push(...msgs.map((m) => m.id));
      if (!r.r.has_more) break;
      const oldest = msgs[0];
      cursor = { created_at: oldest.created_at, id: oldest.id };
    }
    const total = (await db.admin.query('select count(*)::int n from public.messages where channel_id = $1', [general])).rows[0].n;
    assert.equal(ids.length, total);
    assert.equal(new Set(ids).size, total);
    const plan = (await db.admin.query(`explain select id from public.messages where channel_id = $1 and (created_at, id) < (now(), gen_random_uuid())
                                        order by created_at desc, id desc limit 51`, [general])).rows.map((r) => r['QUERY PLAN']).join('\n');
    assert.match(plan, /messages_channel_page_idx/);
    results.history = { busy_channel_messages: total, pages: pageMs.length, page_size: 50,
      page_latency_ms: { p50: pct(pageMs, 50), p95: pct(pageMs, 95) }, page_bytes: { p50: pct(pageBytes, 50), max: Math.max(...pageBytes) }, index_used: 'messages_channel_page_idx' };
  });

  it('serves badges and the announcement feed within bounded cost', async () => {
    const lead = users[5];
    await db.admin.query(`update public.club_memberships set community_role = 'owner' where student_id = $1 and club_id = $2`, [lead.id, clubs[0]]);
    const before = (await db.admin.query('select coalesce(max(id), 0) m from realtime.messages')).rows[0].m;
    await db.rpc(lead, 'publish_club_announcement', [clubs[0], 'Scale announcement', 'Read me once', true, 'members', randomUUID()]);
    const ann = (await db.admin.query('select count(*)::int n from realtime.messages where id > $1', [before])).rows[0].n;
    const members = (await db.admin.query(`select count(*)::int n from public.club_memberships where club_id = $1 and status = 'Active'`, [clubs[0]])).rows[0].n;
    const badge = await pool(users.slice(0, 200), CONCURRENCY, (u) => timed(() => db.rpc(u, 'get_badges')));
    assert.ok(badge.every((b) => b.ok));
    const feed = await pool(users.filter((_, i) => i % 5 === 0).slice(0, 100), CONCURRENCY, (u) => timed(() => db.rpc(u, 'list_club_announcements', [clubs[0], null, null, 20])));
    assert.ok(feed.every((f) => f.ok));
    results.announcement = { club_members: members, realtime_messages_emitted_by_db: ann, stored_rows: 1,
      feed_fetch_ms: { p50: pct(feed.map((f) => f.ms), 50), p95: pct(feed.map((f) => f.ms), 95) },
      feed_response_bytes: Buffer.byteLength(JSON.stringify(feed[0].r)) };
    results.badges_ms = { p50: pct(badge.map((b) => b.ms), 50), p95: pct(badge.map((b) => b.ms), 95), response_bytes: Buffer.byteLength(JSON.stringify(badge[0].r)) };
    assert.equal(ann, 1);
  });

  it('still rejects unauthorised reads at scale', async () => {
    const u = users[1]; // clubs[1], clubs[2]
    const foreign = (await db.admin.query(`select id from public.community_channels where slug = 'general' and club_id = $1`, [clubs[0]])).rows[0].id;
    await expectError(db.rpc(u, 'get_messages', [foreign, null, null, null, null, null, 10]), /forbidden/);
  });
});
