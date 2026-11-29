import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, channelId, send, resetRateLimits, staff, CLUB } from './harness/fixtures.mjs';

// Mirrors how Supabase Realtime authorises a private-channel join: it evaluates
// the SELECT policy on realtime.messages with realtime.topic() set to the topic.
async function canJoin(db, user, topic) {
  try {
    return await db.as(user, async (c) => {
      const { rows } = await c.query(`select public.realtime_can_receive(realtime.topic()) as ok`);
      return rows[0].ok;
    }, { topic });
  } catch (error) {
    if (/permission denied/.test(error.message)) return false; // anon cannot even evaluate
    throw error;
  }
}

async function eventsOn(db, topic) {
  const { rows } = await db.admin.query('select event, payload from realtime.messages where topic = $1 order by id', [topic]);
  return rows;
}

describe('realtime authorization, revocation and moderation', () => {
  let db;
  let owner;
  let mod;
  let alice;
  let bob;
  let general;
  before(async () => {
    db = await startDatabase({ communication: true }); // deferred feature suite
    owner = await makeMember(db, { username: 'owner_1', role: 'owner' });
    mod = await makeMember(db, { username: 'mod_1', role: 'moderator' });
    alice = await makeMember(db, { username: 'alice_rt' });
    bob = await makeMember(db, { username: 'bob_rt' });
    general = await channelId(db, 'general');
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  it('authorises joins only for current members on the current topic key', async () => {
    const topic = await db.rpc(alice, 'get_realtime_topic', [general, null]);
    assert.match(topic, /^ch:[0-9a-f-]{36}:[0-9a-f]{32}$/);
    assert.equal(await canJoin(db, alice, topic), true);
    const outsider = await db.createUser('rt-outsider@teklozy.test');
    assert.equal(await canJoin(db, outsider, topic), false);
    assert.equal(await canJoin(db, alice, topic.replace(/:[0-9a-f]{32}$/, ':' + '0'.repeat(32))), false, 'guessing a key fails');
    assert.equal(await canJoin(db, alice, `u:${alice.id}`), true);
    assert.equal(await canJoin(db, alice, `u:${bob.id}`), false, 'personal topics are private');
    assert.equal(await canJoin(db, null, topic), false);
  });

  it('cuts off an already-connected banned member: rekey + new topic unobtainable', async () => {
    const victim = await makeMember(db, { username: 'to_be_banned' });
    const oldTopic = await db.rpc(victim, 'get_realtime_topic', [general, null]);
    assert.equal(await canJoin(db, victim, oldTopic), true);

    await db.rpc(mod, 'ban_member', [CLUB, victim.id, 'spamming links']);

    const oldEvents = await eventsOn(db, oldTopic);
    assert.equal(oldEvents.at(-1).event, 'rekey', 'old topic receives a content-free rekey notice');
    assert.deepEqual(Object.keys(oldEvents.at(-1).payload).sort(), ['channel_id', 'reason']);

    const newTopic = await db.rpc(alice, 'get_realtime_topic', [general, null]);
    assert.notEqual(newTopic, oldTopic);
    await expectError(db.rpc(victim, 'get_realtime_topic', [general, null]), /forbidden/);
    assert.equal(await canJoin(db, victim, newTopic), false);
    assert.equal(await canJoin(db, victim, oldTopic), false, 'old key no longer authorises a (re)join');

    // New content flows only to the new topic; the stale socket receives nothing.
    const before = (await eventsOn(db, oldTopic)).length;
    const msg = await send(db, alice, general, 'after the ban');
    assert.equal((await eventsOn(db, oldTopic)).length, before);
    assert.ok((await eventsOn(db, newTopic)).some((e) => e.payload.id === msg.id));
    // And HTTP paths are closed too.
    await expectError(db.rpc(victim, 'get_messages_by_ids', [[msg.id]]).then((r) => { if (r.length === 0) throw new Error('forbidden-empty'); }), /forbidden-empty/);
    await expectError(send(db, victim, general, 'still here?'), /forbidden/);
  });

  it('revokes access when a membership ends or a private-channel member is removed', async () => {
    const leaver = await makeMember(db, { username: 'leaver' });
    const t1 = await db.rpc(leaver, 'get_realtime_topic', [general, null]);
    await db.admin.query(`update public.club_memberships set status = 'Inactive' where student_id = $1`, [leaver.id]);
    assert.equal(await canJoin(db, leaver, t1), false);
    assert.equal((await eventsOn(db, t1)).at(-1).event, 'rekey');
    assert.ok((await eventsOn(db, `u:${leaver.id}`)).some((e) => e.event === 'access_changed'));

    const s = await staff(db);
    const priv = await db.rpc(s, 'create_channel', [CLUB, 'inner-circle', 'inner-circle', 'text', true, null]);
    await db.rpc(mod, 'set_private_channel_member', [priv.id, bob.id, true]);
    const t2 = await db.rpc(bob, 'get_realtime_topic', [priv.id, null]);
    assert.equal(await canJoin(db, bob, t2), true);
    const aliceTopicBefore = await db.rpc(alice, 'get_realtime_topic', [general, null]);
    await db.rpc(mod, 'set_private_channel_member', [priv.id, bob.id, false]);
    assert.equal(await canJoin(db, bob, t2), false);
    await expectError(db.rpc(bob, 'get_realtime_topic', [priv.id, null]), /forbidden/);
    assert.equal(await db.rpc(alice, 'get_realtime_topic', [general, null]), aliceTopicBefore, 'unrelated channels keep their topic');
  });

  it('prevents unauthorized role changes and escalation', async () => {
    await expectError(db.rpc(alice, 'set_member_role', [CLUB, bob.id, 'moderator']), /forbidden/);
    await expectError(db.rpc(mod, 'set_member_role', [CLUB, bob.id, 'moderator']), /forbidden/);
    await expectError(db.rpc(owner, 'set_member_role', [CLUB, bob.id, 'owner']), /forbidden/);
    await expectError(db.rpc(owner, 'set_member_role', [CLUB, owner.id, 'member']), /own role/);
    await db.rpc(owner, 'set_member_role', [CLUB, bob.id, 'moderator']);
    await db.rpc(owner, 'set_member_role', [CLUB, bob.id, 'member']);
    const audit = await db.admin.query(`select action, metadata from public.moderation_actions where target_user_id = $1 and action = 'set_role' order by id`, [bob.id]);
    assert.deepEqual(audit.rows.map((r) => r.metadata.to), ['moderator', 'member']);
  });

  it('enforces timeouts on every write path and respects role hierarchy', async () => {
    const target = await makeMember(db, { username: 'noisy' });
    const msg = await send(db, alice, general, 'react here');
    await expectError(db.rpc(alice, 'timeout_member', [CLUB, target.id, 10, 'not a mod']), /forbidden/);
    await expectError(db.rpc(mod, 'timeout_member', [CLUB, owner.id, 10, 'nope']), /below your role/);
    await expectError(db.rpc(mod, 'timeout_member', [CLUB, mod.id, 10, 'self']), /yourself/);
    await db.rpc(mod, 'timeout_member', [CLUB, target.id, 10, 'cool down']);
    await expectError(send(db, target, general, 'can I talk?'), /timed_out/);
    await expectError(db.rpc(target, 'set_reaction', [msg.id, '👍', true]), /timed_out/);
    assert.equal(await db.rpc(target, 'signal_typing', [general, null]), false);
    await expectError(db.rpc(target, 'create_attachment_upload', ['a.png', 'image/png', 100, general, null]), /timed_out/);
    // Still allowed to read.
    const page = await db.rpc(target, 'get_messages', [general, null, null, null, null, null, 5]);
    assert.ok(page.messages.length > 0);
    // Expired timeouts stop applying.
    await db.admin.query(`update public.member_sanctions set expires_at = now() - interval '1 second' where user_id = $1`, [target.id]);
    await send(db, target, general, 'back again');
  });

  it('lets moderators remove messages with a reason and records an audit trail', async () => {
    const msg = await send(db, bob, general, 'rule-breaking content');
    await expectError(db.rpc(alice, 'delete_message', [msg.id, 'I dislike it']), /cannot delete/);
    await expectError(db.rpc(mod, 'delete_message', [msg.id, null]), /reason is required/);
    const removed = await db.rpc(mod, 'delete_message', [msg.id, 'Breaks rule 3']);
    assert.equal(removed.deletion_kind, 'moderator');
    assert.equal(removed.content, null);
    const audit = await db.admin.query(`select actor_id, action, club_id, target_user_id, reason, created_at from public.moderation_actions where target_message_id = $1`, [msg.id]);
    assert.equal(audit.rows[0].actor_id, mod.id);
    assert.equal(audit.rows[0].action, 'remove_message');
    assert.equal(audit.rows[0].target_user_id, bob.id);
    assert.equal(audit.rows[0].reason, 'Breaks rule 3');
    const updates = await db.admin.query(`select event, payload from realtime.messages where payload->>'id' = $1 and event = 'message_deleted'`, [msg.id]);
    assert.equal(updates.rows[0].payload.content, null, 'tombstone broadcast carries no content');
  });

  it('restricts the report queue to club moderators and staff', async () => {
    const msg = await send(db, bob, general, 'questionable');
    const reportId = await db.rpc(alice, 'report_message', [msg.id, 'harassment', 'not cool']);
    await expectError(db.rpc(alice, 'report_message', [msg.id, 'spam', null]), /already reported/);
    await expectError(db.rpc(bob, 'report_message', [msg.id, 'spam', null]), /own message/);
    await expectError(db.rpc(alice, 'list_reports', [CLUB, 'open', 50]), /forbidden/);
    const queue = await db.rpc(mod, 'list_reports', [CLUB, 'open', 50]);
    const entry = queue.find((r) => r.id === reportId);
    assert.equal(entry.message_snapshot, 'questionable');
    assert.equal(entry.reporter.username, 'alice_rt');
    assert.doesNotMatch(JSON.stringify(entry), /@teklozy\.test/);
    await expectError(db.rpc(mod, 'list_reports', [null, 'open', 50]), /forbidden/, 'platform queue needs platform permission');
    await db.rpc(mod, 'resolve_report', [reportId, 'resolved', 'Warned user']);
    const direct = await db.as(alice, (c) => c.query('select id, status from public.message_reports'));
    assert.deepEqual(direct.rows.map((r) => r.status), ['resolved'], 'reporters see their own report status only');
    const otherClubMod = await makeMember(db, { club: 'ai-data-club', role: 'moderator' });
    await expectError(db.rpc(otherClubMod, 'list_reports', [CLUB, 'open', 50]), /forbidden/);
  });

  it('only owners and staff can lift bans', async () => {
    const target = await makeMember(db, { username: 'banned_then_freed' });
    const ban = await db.rpc(mod, 'ban_member', [CLUB, target.id, 'temporary ban']);
    await expectError(db.rpc(mod, 'revoke_sanction', [ban.id, 'appeal']), /owners or staff/);
    await db.rpc(owner, 'revoke_sanction', [ban.id, 'appeal accepted']);
    await send(db, target, general, 'thanks');
  });
});
