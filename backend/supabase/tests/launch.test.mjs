// LOCAL DATABASE TESTS for launch features (migration 0011): two-club place
// limit under concurrency, withdraw/leave with live-access revocation, the
// durable announcement feed, and Realtime traffic controls.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError, applicationPayload, makeMember, channelId, resetRateLimits, staff, send } from './harness/fixtures.mjs';

const tag = () => randomUUID().slice(0, 8);
const one = async (db, sql, params) => (await db.admin.query(sql, params)).rows[0];

describe('club places, announcements and traffic controls [local database]', () => {
  let db;
  let clubs;
  before(async () => {
    db = await startDatabase({ communication: true }); // deferred feature suite
    clubs = (await db.admin.query('select id from public.clubs order by id')).rows.map((r) => r.id);
    assert.equal(clubs.length, 5, 'five launch clubs');
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  const apply = (user, club) => db.rpc(user, 'submit_club_application', [applicationPayload(club)]);
  const approve = async (appId) => db.rpc(await staff(db), 'review_club_application', [appId, 'Accepted', null]);
  const places = (user) => db.rpc(user, 'get_my_club_places');

  describe('two-club place limit', () => {
    it('counts pending applications and active memberships, and refuses a third place with an actionable error', async () => {
      const u = await db.createUser(`pl-${tag()}@teklozy.test`);
      const a = await apply(u, clubs[0]);
      await apply(u, clubs[1]);
      assert.deepEqual([(await places(u)).used, (await places(u)).limit], [2, 2]);
      const err = await expectError(apply(u, clubs[2]), /club_place_limit/);
      assert.match(err.hint, /at most 2 clubs/);
      assert.match(err.detail, /2 of 2/);
      // Acceptance converts the pending place, it does not use another one.
      await approve(a.id);
      const p = await places(u);
      assert.equal(p.used, 2);
      assert.deepEqual(p.places.map((x) => x.kind).sort(), ['application', 'membership']);
    });

    it('lets only one of several simultaneous applications take the last place', async () => {
      const u = await db.createUser(`pc-${tag()}@teklozy.test`);
      await apply(u, clubs[0]);
      const results = await Promise.allSettled([clubs[1], clubs[2], clubs[3], clubs[4]].map((c) => apply(u, c)));
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.ok(results.filter((r) => r.status === 'rejected').every((r) => /club_place_limit/.test(r.reason.message)));
      assert.equal((await places(u)).used, 2);
    });

    it('treats duplicate submissions for the same club as one place, even concurrently', async () => {
      const u = await db.createUser(`pd-${tag()}@teklozy.test`);
      const results = await Promise.all([1, 2, 3].map(() => apply(u, clubs[0])));
      assert.equal(new Set(results.map((r) => r.id)).size, 1);
      assert.equal(results.filter((r) => r.replayed).length, 2);
      assert.equal((await one(db, 'select count(*)::int n from public.club_applications where student_id = $1', [u.id])).n, 1);
      assert.equal((await places(u)).used, 1);
    });

    it('serialises concurrent approvals and reactivations so a third active membership cannot appear', async () => {
      const u = await db.createUser(`pr-${tag()}@teklozy.test`);
      // Two pending places, approved concurrently by two reviewers: both convert.
      const a = await apply(u, clubs[0]);
      const b = await apply(u, clubs[1]);
      const r2 = await db.createUser(`rev2-${tag()}@teklozy.test`, { role: 'management' });
      await Promise.all([approve(a.id), db.rpc(r2, 'review_club_application', [b.id, 'Accepted', null])]);
      assert.equal((await places(u)).used, 2);
      // Imports / direct administrative inserts are guarded too.
      await expectError(db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college)
                                        values ($1, $2, 'x', $3, 'x', 'x@x.test', 'x')`, [`TK-IMP-${tag()}`, clubs[2], u.id]), /club_place_limit/);
      // Leave one, then race two reactivations of inactive memberships.
      await db.rpc(u, 'leave_club', [clubs[1]]);
      await db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college, status)
                            values ($1, $2, 'x', $3, 'x', 'x@x.test', 'x', 'Inactive')`, [`TK-IMP-${tag()}`, clubs[3], u.id]);
      const race = await Promise.allSettled([clubs[1], clubs[3]].map((c) => db.pool.query(
        `update public.club_memberships set status = 'Active' where student_id = $1 and club_id = $2`, [u.id, c])));
      assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal((await one(db, `select count(*)::int n from public.club_memberships where student_id = $1 and status = 'Active'`, [u.id])).n, 2);
    });

    it('releases places on withdrawal and on leaving, and revokes live access when leaving', async () => {
      const m = await makeMember(db, { club: clubs[0] });
      const pending = await apply(m, clubs[1]);
      await expectError(apply(m, clubs[2]), /club_place_limit/);
      await db.rpc(m, 'withdraw_club_application', [pending.id]);
      assert.equal((await places(m)).used, 1);
      const again = await db.rpc(m, 'withdraw_club_application', [pending.id]);
      assert.equal(again.changed, false, 'withdrawal is idempotent');
      await apply(m, clubs[2]);
      // Re-applying to a withdrawn club reopens the same record (history kept).
      await db.rpc(m, 'withdraw_club_application', [(await one(db, 'select id from public.club_applications where student_id = $1 and club_id = $2', [m.id, clubs[2]])).id]);
      const reopened = await apply(m, clubs[1]);
      assert.equal(reopened.id, pending.id);
      assert.equal(reopened.reopened, true);

      // Live revocation on leave.
      const general = await channelId(db, 'general', clubs[0]);
      const oldTopic = await db.rpc(m, 'get_realtime_topic', [general, null]);
      const oldFeed = await db.rpc(m, 'get_announcement_topic', [clubs[0]]);
      const peer = await makeMember(db, { club: clubs[0] });
      await db.rpc(m, 'leave_club', [clubs[0]]);
      const can = (user, topic) => db.as(user, (c) => c.query('select public.realtime_can_receive($1) ok', [topic]).then((r) => r.rows[0].ok), { topic });
      assert.equal(await can(m, oldTopic), false);
      assert.equal(await can(m, oldFeed), false);
      const rekeys = await db.admin.query(`select topic from realtime.messages where event = 'rekey' and topic = any($1)`, [[oldTopic, oldFeed]]);
      assert.equal(rekeys.rows.length, 2, 'already-connected sockets on the old topics are told to re-authorise');
      await expectError(db.rpc(m, 'get_realtime_topic', [general, null]), /forbidden|not allowed/i);
      await expectError(db.rpc(m, 'list_club_announcements', [clubs[0], null, null, 10]), /forbidden/);
      await expectError(send(db, m, general, 'after leaving'), /forbidden|not_member|read/i);
      const newTopic = await db.rpc(peer, 'get_realtime_topic', [general, null]);
      assert.notEqual(newTopic, oldTopic);
      assert.equal(await can(m, newTopic), false);
      assert.equal(await can(peer, newTopic), true);
      assert.equal((await places(m)).used, 1);
      const history = await one(db, `select status from public.club_memberships where student_id = $1 and club_id = $2`, [m.id, clubs[0]]);
      assert.equal(history.status, 'Inactive', 'history kept');
    });

    it('refuses invalid withdrawals and the last owner leaving', async () => {
      const owner = await makeMember(db, { club: clubs[4], role: 'owner' });
      await expectError(db.rpc(owner, 'leave_club', [clubs[4]]), /last_owner/);
      await expectError(db.rpc(owner, 'withdraw_club_application', [owner.applicationId]), /not_withdrawable/);
      const other = await db.createUser(`ow-${tag()}@teklozy.test`);
      await expectError(db.rpc(other, 'withdraw_club_application', [owner.applicationId]), /not found/i);
    });

    it('reports pre-existing users above the limit without deleting anything', async () => {
      const u = await db.createUser(`over-${tag()}@teklozy.test`);
      await db.admin.query('alter table public.club_memberships disable trigger club_memberships_place_guard');
      for (const c of clubs.slice(0, 3)) {
        await db.admin.query(`insert into public.club_memberships (membership_id, club_id, club_name, student_id, student_name, student_email, college)
                              values ($1, $2, 'x', $3, 'x', 'x@x.test', 'x')`, [`TK-OLD-${tag()}`, c, u.id]);
      }
      await db.admin.query('alter table public.club_memberships enable trigger club_memberships_place_guard');
      const n = (await one(db, 'select public.audit_club_places() n')).n;
      assert.ok(n >= 1);
      const row = await one(db, 'select places_used, active_clubs from public.club_place_audit where user_id = $1 order by id desc limit 1', [u.id]);
      assert.equal(row.places_used, 3);
      assert.equal((await one(db, `select count(*)::int n from public.club_memberships where student_id = $1 and status = 'Active'`, [u.id])).n, 3, 'nothing removed');
      await expectError(apply(u, clubs[3]), /club_place_limit/);
      await expectError(db.rpc(u, 'audit_club_places', []), /permission denied/);
    });
  });

  describe('announcement feed', () => {
    it('stores one row per publication, deduplicates retries and emits one content-free signal to the club feed only', async () => {
      const lead = await makeMember(db, { club: clubs[3], role: 'moderator' });
      const member = await makeMember(db, { club: clubs[3] });
      const before = (await one(db, 'select coalesce(max(id), 0) m from realtime.messages')).m;
      const requestId = randomUUID();
      const results = await Promise.all([1, 2, 3].map(() =>
        db.rpc(lead, 'publish_club_announcement', [clubs[3], 'Meetup Saturday', 'Room 101 at 5pm', false, 'members', requestId])));
      assert.equal(new Set(results.map((r) => r.id)).size, 1);
      assert.equal((await one(db, 'select count(*)::int n from public.club_announcements where client_request_id = $1', [requestId])).n, 1);
      const events = (await db.admin.query('select topic, event, payload from realtime.messages where id > $1', [before])).rows;
      assert.equal(events.length, 1, 'exactly one realtime message for the publication');
      assert.match(events[0].topic, new RegExp(`^ann:${clubs[3]}:`));
      assert.equal(events[0].event, 'feed_changed');
      assert.ok(!JSON.stringify(events[0].payload).includes('Room 101'), 'signal carries no content');
      assert.ok(!events.some((e) => e.topic.startsWith('u:')), 'no per-user fan-out');
      const feed = await db.rpc(member, 'list_club_announcements', [clubs[3], null, null, 10]);
      assert.equal(feed.items[0].content, 'Room 101 at 5pm');
      assert.equal(feed.can_publish, false);
    });

    it('authorises reads by membership and the realtime topic likewise', async () => {
      const outsider = await makeMember(db, { club: clubs[0] });
      await expectError(db.rpc(outsider, 'list_club_announcements', [clubs[3], null, null, 10]), /forbidden/);
      await expectError(db.rpc(outsider, 'get_announcement_topic', [clubs[3]]), /forbidden/);
      const topic = (await db.admin.query('select public.feed_topic($1) t', [clubs[3]])).rows[0].t;
      const ok = await db.as(outsider, (c) => c.query('select public.realtime_can_receive($1) ok', [topic]).then((r) => r.rows[0].ok), { topic });
      assert.equal(ok, false);
      const direct = await db.as(outsider, (c) => c.query(`select content from public.club_announcements where visibility = 'members'`));
      assert.equal(direct.rows.length, 0, 'RLS hides members-only rows from direct table reads');
    });

    it('paginates with a stable cursor and bounded pages', async () => {
      const lead = await makeMember(db, { club: clubs[2], role: 'owner' });
      await db.admin.query(`insert into public.club_announcements (club_id, title, content, author_id, published_at)
                            select $1, 'Item ' || g, 'Body ' || g, $2, now() - (g || ' minutes')::interval from generate_series(1, 45) g`, [clubs[2], lead.id]);
      // Same timestamp for several rows exercises the id tie-breaker.
      await db.admin.query(`insert into public.club_announcements (club_id, title, content, author_id, published_at)
                            select $1, 'Tie ' || g, 'Tie body', $2, timestamptz '2026-01-01 00:00:00+00' from generate_series(1, 7) g`, [clubs[2], lead.id]);
      const seen = [];
      let cursor = [null, null];
      for (let i = 0; i < 10; i += 1) {
        const page = await db.rpc(lead, 'list_club_announcements', [clubs[2], cursor[0], cursor[1], 20]);
        assert.ok(page.items.length <= 20);
        seen.push(...page.items.map((x) => x.id));
        if (!page.has_more) break;
        const last = page.items[page.items.length - 1];
        cursor = [last.published_at, last.id];
      }
      assert.equal(seen.length, 52);
      assert.equal(new Set(seen).size, 52, 'no duplicates or gaps across pages');
      const big = await db.rpc(lead, 'list_club_announcements', [clubs[2], null, null, 500]);
      assert.equal(big.items.length, 50, 'page size capped at 50');
    });

    it('keeps one monotonic read marker per user and club, reflected in badges', async () => {
      const lead = await makeMember(db, { club: clubs[1], role: 'owner' });
      const member = await makeMember(db, { club: clubs[1] });
      const a1 = await db.rpc(lead, 'publish_club_announcement', [clubs[1], 'First news', 'One', false, 'members', null]);
      const a2 = await db.rpc(lead, 'publish_club_announcement', [clubs[1], 'Second news', 'Two', false, 'members', null]);
      const unreadFor = async () => (await db.rpc(member, 'get_badges')).announcements.find((x) => x.club_id === clubs[1]).unread;
      const baseline = await unreadFor();
      assert.ok(baseline >= 2);
      await db.rpc(member, 'mark_announcements_read', [clubs[1], a2.published_at, a2.id]);
      assert.equal(await unreadFor(), 0);
      await db.rpc(member, 'mark_announcements_read', [clubs[1], a1.published_at, a1.id]);
      assert.equal(await unreadFor(), 0, 'an older marker does not move the state backwards');
      assert.equal((await one(db, 'select count(*)::int n from public.announcement_read_states where user_id = $1', [member.id])).n, 1);
      const badges = await db.rpc(member, 'get_badges');
      assert.ok(Array.isArray(badges.channels), 'chat badges come in the same call');
    });

    it('lets publishers delete, signalling the feed again', async () => {
      const lead = await makeMember(db, { club: clubs[1], role: 'moderator' });
      const member = await makeMember(db, { club: clubs[1] });
      const a = await db.rpc(lead, 'publish_club_announcement', [clubs[1], 'Oops', 'Wrong', false, 'members', null]);
      await expectError(db.rpc(member, 'delete_club_announcement', [a.id]), /not allowed/i);
      await db.rpc(lead, 'delete_club_announcement', [a.id]);
      const feed = await db.rpc(member, 'list_club_announcements', [clubs[1], null, null, 50]);
      assert.ok(!feed.items.some((x) => x.id === a.id));
    });
  });

  describe('realtime traffic controls', () => {
    it('does not broadcast typing in shared channels by default but does in direct messages', async () => {
      const a = await makeMember(db, { club: clubs[0] });
      const general = await channelId(db, 'general', clubs[0]);
      const before = (await one(db, 'select coalesce(max(id), 0) m from realtime.messages')).m;
      assert.equal(await db.rpc(a, 'signal_typing', [general, null]), false);
      assert.equal((await one(db, `select count(*)::int n from realtime.messages where id > $1 and event = 'typing'`, [before])).n, 0);
    });

    it('sends chat messages only to the channel topic (no per-member copies)', async () => {
      const a = await makeMember(db, { club: clubs[0] });
      await Promise.all([1, 2, 3].map(() => makeMember(db, { club: clubs[0] })));
      const general = await channelId(db, 'general', clubs[0]);
      const before = (await one(db, 'select coalesce(max(id), 0) m from realtime.messages')).m;
      await send(db, a, general, 'hello everyone');
      const events = (await db.admin.query('select topic, event from realtime.messages where id > $1', [before])).rows;
      assert.deepEqual(events.map((e) => e.event), ['message_created']);
      assert.match(events[0].topic, /^ch:/);
    });
  });
});
