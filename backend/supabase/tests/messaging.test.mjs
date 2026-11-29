import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, channelId, send, resetRateLimits, staff, CLUB, OTHER_CLUB } from './harness/fixtures.mjs';

describe('club channels and durable messaging', () => {
  let db;
  let alice;
  let bob;
  let carol; // member of a different club
  let general;
  let announcements;
  let welcome;
  before(async () => {
    db = await startDatabase({ communication: true }); // deferred feature suite
    alice = await makeMember(db, { username: 'alice' });
    bob = await makeMember(db, { username: 'bob' });
    carol = await makeMember(db, { club: OTHER_CLUB, username: 'carol' });
    general = await channelId(db, 'general');
    announcements = await channelId(db, 'announcements');
    welcome = await channelId(db, 'welcome');
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  it('persists a message and returns the canonical saved record', async () => {
    const requestId = randomUUID();
    const saved = await send(db, alice, general, '  hello <b>world</b>\u0007  ', { requestId });
    assert.equal(saved.author_id, alice.id);
    assert.equal(saved.content, '  hello <b>world</b>', 'control chars and trailing space stripped; HTML kept as text');
    assert.equal(saved.client_request_id, requestId);
    assert.equal(saved.replayed, false);
    const fromDb = await db.admin.query('select author_id, content from public.messages where id = $1', [saved.id]);
    assert.equal(fromDb.rows[0].author_id, alice.id);
  });

  it('blocks cross-club reads, writes and topic lookups', async () => {
    await expectError(send(db, carol, general, 'sneaking in'), /forbidden/);
    await expectError(db.rpc(carol, 'get_messages', [general, null, null, null, null, null, 50]), /forbidden/);
    await expectError(db.rpc(carol, 'list_club_channels', [CLUB, false]), /forbidden/);
    await expectError(db.rpc(carol, 'get_realtime_topic', [general, null]), /forbidden/);
    const direct = await db.as(carol, (c) => c.query('select id from public.messages where channel_id = $1', [general]));
    assert.equal(direct.rows.length, 0, 'RLS hides other clubs’ messages from direct selects');
    const channels = await db.as(carol, (c) => c.query('select id from public.community_channels where club_id = $1', [CLUB]));
    assert.equal(channels.rows.length, 0);
  });

  it('prevents sender impersonation and direct table writes', async () => {
    await expectError(
      db.as(bob, (c) => c.query(`insert into public.messages (channel_id, author_id, client_request_id, content, content_hash) values ($1, $2, gen_random_uuid(), 'fake', 'x')`, [general, alice.id])),
      /permission denied/,
    );
    await expectError(db.as(bob, (c) => c.query(`update public.messages set content = 'pwned' where author_id = $1`, [alice.id])), /permission denied/);
    // Realtime: browsers cannot broadcast (no INSERT policy on realtime.messages).
    const topic = await db.rpc(bob, 'get_realtime_topic', [general, null]);
    await expectError(
      db.as(bob, (c) => c.query(`insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'message_created', '{"author_id":"x"}')`, [topic]), { topic }),
      /row-level security|permission denied/,
    );
    const saved = await send(db, bob, general, 'from bob');
    assert.equal(saved.author_id, bob.id);
  });

  it('deduplicates retries and rejects a reused key with different content', async () => {
    const requestId = randomUUID();
    const first = await send(db, bob, general, 'exactly once', { requestId });
    const retries = await Promise.all(Array.from({ length: 6 }, () => send(db, bob, general, 'exactly once', { requestId })));
    for (const r of retries) {
      assert.equal(r.id, first.id);
      assert.equal(r.replayed, true);
    }
    const { rows } = await db.admin.query('select count(*)::int n from public.messages where client_request_id = $1', [requestId]);
    assert.equal(rows[0].n, 1);
    await expectError(send(db, bob, general, 'different content', { requestId }), /idempotency_key_reused/);
    // Another user may legitimately use the same UUID (scoped to sender).
    const other = await send(db, alice, general, 'same key, other sender', { requestId });
    assert.notEqual(other.id, first.id);
  });

  it('deduplicates concurrent first attempts with the same key', async () => {
    const requestId = randomUUID();
    const results = await Promise.all(Array.from({ length: 8 }, () => send(db, alice, general, 'race', { requestId })));
    assert.equal(new Set(results.map((r) => r.id)).size, 1);
    assert.equal(results.filter((r) => r.replayed === false).length, 1);
  });

  it('paginates with stable cursors across equal timestamps and bounds page sizes', async () => {
    const ch = await channelId(db, 'resources');
    const ts = '2026-01-01T00:00:00Z';
    for (let i = 0; i < 25; i += 1) {
      await db.admin.query(
        `insert into public.messages (channel_id, author_id, client_request_id, content, content_hash, created_at) values ($1, $2, gen_random_uuid(), $3, 'h', $4)`,
        [ch, alice.id, `same-ts-${i}`, ts],
      );
    }
    const seen = [];
    let cursor = [null, null];
    let pages = 0;
    for (;;) {
      const page = await db.rpc(bob, 'get_messages', [ch, null, cursor[0], cursor[1], null, null, 7]);
      pages += 1;
      assert.ok(page.messages.length <= 7);
      seen.unshift(...page.messages.map((m) => m.id));
      if (!page.has_more) break;
      const oldest = page.messages[0];
      cursor = [oldest.created_at, oldest.id];
    }
    assert.equal(pages, 4);
    assert.equal(seen.length, 25);
    assert.equal(new Set(seen).size, 25, 'no duplicates or gaps at equal timestamps');
    const ordered = [...seen].sort();
    assert.deepEqual(seen, ordered, 'ties broken by id ascending');
    // Forward catch-up from a cursor returns exactly the newer messages.
    const mid = await db.admin.query('select created_at, id from public.messages where id = $1', [seen[9]]);
    const forward = await db.rpc(bob, 'get_messages', [ch, null, null, null, mid.rows[0].created_at, mid.rows[0].id, 100]);
    assert.deepEqual(forward.messages.map((m) => m.id), seen.slice(10));
    const big = await db.rpc(bob, 'get_messages', [ch, null, null, null, null, null, 100000]);
    assert.ok(big.messages.length <= 100);
    await expectError(db.rpc(bob, 'get_messages', [ch, null, ts, null, null, null, 10]), /Cursor requires both/);
  });

  it('only allows authors to edit and keeps an edited timestamp', async () => {
    const msg = await send(db, alice, general, 'original');
    await expectError(db.rpc(bob, 'edit_message', [msg.id, 'hijack']), /Only the author/);
    const edited = await db.rpc(alice, 'edit_message', [msg.id, 'revised']);
    assert.equal(edited.content, 'revised');
    assert.ok(edited.edited_at);
  });

  it('tombstones deletions and keeps reply references intact', async () => {
    const parent = await send(db, alice, general, 'parent');
    const reply = await send(db, bob, general, 'child', { replyTo: parent.id });
    assert.equal(reply.reply_to.id, parent.id);
    await expectError(db.rpc(bob, 'delete_message', [parent.id, null]), /cannot delete/);
    const deleted = await db.rpc(alice, 'delete_message', [parent.id, null]);
    assert.equal(deleted.content, null);
    assert.ok(deleted.deleted_at);
    assert.equal(deleted.deletion_kind, 'author');
    const again = await db.rpc(bob, 'get_messages_by_ids', [[reply.id]]);
    assert.equal(again[0].reply_to.deleted, true);
    assert.equal(again[0].reply_to.excerpt, null);
    await expectError(db.rpc(alice, 'edit_message', [parent.id, 'zombie']), /cannot be edited/);
    // Replies must stay in the same conversation.
    const otherChannel = await channelId(db, 'help');
    await expectError(send(db, alice, otherChannel, 'cross reply', { replyTo: reply.id }), /Reply target/);
  });

  it('enforces read-only announcement channels and content limits', async () => {
    // #announcements is archived in favour of the announcement feed (migration 0011); #welcome stays read-only.
    await expectError(send(db, bob, announcements, 'archived'), /channel_archived/);
    await expectError(send(db, bob, welcome, 'not allowed'), /read_only_channel/);
    await expectError(send(db, bob, general, 'x'.repeat(4001)), /message_too_long/);
    await expectError(send(db, bob, general, '   '), /message_empty/);
    const mod = await makeMember(db, { role: 'moderator' });
    const ok = await send(db, mod, welcome, 'Official update');
    assert.equal(ok.channel_id, welcome);
  });

  it('enforces reactions uniqueness and allowed emoji', async () => {
    const msg = await send(db, alice, general, 'react to me');
    await db.rpc(bob, 'set_reaction', [msg.id, '👍', true]);
    await db.rpc(bob, 'set_reaction', [msg.id, '👍', true]);
    const view = await db.rpc(alice, 'set_reaction', [msg.id, '👍', true]);
    assert.deepEqual(view.reactions, [{ emoji: '👍', count: 2, me: true }]);
    await expectError(db.rpc(bob, 'set_reaction', [msg.id, '<script>', true]), /check constraint/);
    await expectError(db.rpc(carol, 'set_reaction', [msg.id, '👍', true]), /forbidden/);
  });

  it('binds mentions to UUIDs of users who can read the channel', async () => {
    const msg = await send(db, alice, general, 'hey @BOB and @carol and @nobody_here');
    assert.deepEqual(msg.mentions, [bob.id], 'carol is in another club so is not mentioned');
    const notes = await db.admin.query(`select topic, event from realtime.messages where payload->>'message_id' = $1`, [msg.id]);
    assert.deepEqual(notes.rows, [{ topic: `u:${bob.id}`, event: 'mention' }]);
  });

  it('broadcasts saved messages only on the private channel topic, from the database', async () => {
    const msg = await send(db, alice, general, 'broadcast me');
    const topic = await db.rpc(alice, 'get_realtime_topic', [general, null]);
    const { rows } = await db.admin.query(`select topic, event, payload from realtime.messages where payload->>'id' = $1`, [msg.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].topic, topic);
    assert.equal(rows[0].event, 'message_created');
    assert.equal(rows[0].payload.author_id, alice.id);
    assert.equal(rows[0].payload.content, 'broadcast me');
  });

  it('keeps read state monotonic and computes unread counts', async () => {
    const ch = await channelId(db, 'introductions');
    const m1 = await send(db, alice, ch, 'one');
    const m2 = await send(db, alice, ch, 'two');
    const m3 = await send(db, alice, ch, 'three');
    let channels = await db.rpc(bob, 'list_club_channels', [CLUB, false]);
    assert.equal(channels.find((c) => c.id === ch).unread_count, 3);
    await db.rpc(bob, 'mark_read', [m3.id]);
    const back = await db.rpc(bob, 'mark_read', [m1.id]);
    assert.equal(back.last_read_message_id, m3.id, 'older acknowledgement does not move the marker back');
    channels = await db.rpc(bob, 'list_club_channels', [CLUB, false]);
    assert.equal(channels.find((c) => c.id === ch).unread_count, 0);
    await expectError(db.rpc(carol, 'mark_read', [m2.id]), /forbidden/);
  });

  it('rate-limits sends with a shared server-side counter', async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => send(db, bob, general, `burst ${i}`)));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const limited = results.filter((r) => r.status === 'rejected' && /rate_limited/.test(r.reason.message)).length;
    assert.equal(ok, 12);
    assert.equal(limited, 8);
  });

  it('searches only channels the caller can read', async () => {
    const mod = await makeMember(db, { role: 'moderator' });
    const priv = await db.rpc(await staff(db), 'create_channel', [CLUB, 'core-team', 'core-team', 'text', true, null]);
    await send(db, mod, priv.id, 'secretphrase in private');
    await send(db, alice, general, 'secretphrase in public');
    const asBob = await db.rpc(bob, 'search_messages', [CLUB, 'secretphrase', 20]);
    assert.deepEqual(asBob.map((m) => m.content), ['secretphrase in public']);
    const asMod = await db.rpc(mod, 'search_messages', [CLUB, 'secretphrase', 20]);
    assert.equal(asMod.length, 2);
    await expectError(db.rpc(carol, 'search_messages', [CLUB, 'secretphrase', 20]), /forbidden/);
  });

  it('enforces private channel membership for history, sending and listing', async () => {
    const s = await staff(db);
    const priv = await db.rpc(s, 'create_channel', [CLUB, 'project-x', 'project-x', 'text', true, null]);
    await expectError(send(db, bob, priv.id, 'let me in'), /forbidden/);
    let channels = await db.rpc(bob, 'list_club_channels', [CLUB, false]);
    assert.ok(!channels.some((c) => c.id === priv.id));
    await db.rpc(s, 'set_private_channel_member', [priv.id, bob.id, true]);
    channels = await db.rpc(bob, 'list_club_channels', [CLUB, false]);
    assert.ok(channels.some((c) => c.id === priv.id));
    await send(db, bob, priv.id, 'thanks');
    await expectError(db.rpc(bob, 'set_private_channel_member', [priv.id, alice.id, true]), /forbidden/);
  });

  it('respects archiving: readable history, no new posts', async () => {
    const s = await staff(db);
    const ch = await db.rpc(s, 'create_channel', [CLUB, 'old-stuff', 'old-stuff', 'text', false, null]);
    await send(db, alice, ch.id, 'before archive');
    await db.rpc(s, 'update_channel', [ch.id, null, null, null, true, null, null]);
    await expectError(send(db, alice, ch.id, 'after archive'), /channel_archived/);
    const page = await db.rpc(alice, 'get_messages', [ch.id, null, null, null, null, null, 10]);
    assert.equal(page.messages.length, 1);
    await expectError(db.rpc(alice, 'update_channel', [ch.id, 'hacked', null, null, false, null, null]), /forbidden/);
  });
});
