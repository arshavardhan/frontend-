import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from './harness/db.mjs';
import { expectError, makeMember, channelId, send, sendDm, resetRateLimits, OTHER_CLUB } from './harness/fixtures.mjs';

describe('direct messages, blocking and private attachments', () => {
  let db;
  let ana;
  let ben;
  let cam;
  before(async () => {
    db = await startDatabase({ communication: true }); // deferred feature suite
    ana = await makeMember(db, { username: 'ana_dm' });
    ben = await makeMember(db, { username: 'ben_dm', club: OTHER_CLUB }); // DMs work across clubs
    cam = await makeMember(db, { username: 'cam_dm' });
  });
  after(async () => db?.stop());
  beforeEach(async () => resetRateLimits(db));

  it('finds users by exact username only and returns public identity', async () => {
    const found = await db.rpc(ana, 'find_user_by_username', ['BEN_DM']);
    assert.deepEqual(Object.keys(found).sort(), ['avatar_color', 'display_name', 'user_id', 'username']);
    assert.equal(found.user_id, ben.id);
    assert.equal(await db.rpc(ana, 'find_user_by_username', ['ben_d']), null, 'no prefix matching');
    const outsider = await db.createUser('dm-outsider@teklozy.test');
    await expectError(db.rpc(outsider, 'find_user_by_username', ['ben_dm']), /forbidden/);
  });

  it('creates one canonical conversation per pair, even under concurrency, and never with self', async () => {
    await expectError(db.rpc(ana, 'open_direct_conversation', [ana.id]), /yourself/);
    const results = await Promise.all([
      db.rpc(ana, 'open_direct_conversation', [ben.id]),
      db.rpc(ben, 'open_direct_conversation', [ana.id]),
      db.rpc(ana, 'open_direct_conversation', [ben.id]),
    ]);
    assert.equal(new Set(results.map((r) => r.id)).size, 1);
    const { rows } = await db.admin.query('select count(*)::int n from public.direct_conversations');
    assert.equal(rows[0].n, 1);
  });

  it('requires recipient acceptance before a conversation opens fully', async () => {
    const conv = await db.rpc(ana, 'open_direct_conversation', [cam.id]);
    assert.equal(conv.status, 'pending');
    await sendDm(db, ana, conv.id, 'hi cam, intro message');
    await expectError(sendDm(db, ana, conv.id, 'second before accept'), /request_pending/);
    await expectError(sendDm(db, cam, conv.id, 'reply before accept'), /request_pending_accept/);
    await expectError(db.rpc(ana, 'respond_direct_request', [conv.id, true]), /Only the recipient/);
    const accepted = await db.rpc(cam, 'respond_direct_request', [conv.id, true]);
    assert.equal(accepted.status, 'accepted');
    await sendDm(db, cam, conv.id, 'welcome!');
    await sendDm(db, ana, conv.id, 'thanks');
  });

  it('isolates conversations to their two participants across every path', async () => {
    const conv = await db.rpc(ana, 'open_direct_conversation', [cam.id]);
    const msg = await sendDm(db, cam, conv.id, 'private to ana');
    for (const intruder of [ben, await makeMember(db)]) {
      await expectError(db.rpc(intruder, 'get_messages', [null, conv.id, null, null, null, null, 10]), /forbidden/);
      await expectError(sendDm(db, intruder, conv.id, 'hijack'), /forbidden/);
      await expectError(db.rpc(intruder, 'get_realtime_topic', [null, conv.id]), /forbidden/);
      assert.deepEqual(await db.rpc(intruder, 'get_messages_by_ids', [[msg.id]]), []);
      const direct = await db.as(intruder, (c) => c.query('select id from public.messages where conversation_id = $1', [conv.id]));
      assert.equal(direct.rows.length, 0);
      const convs = await db.as(intruder, (c) => c.query('select id from public.direct_conversations where id = $1', [conv.id]));
      assert.equal(convs.rows.length, 0);
      await expectError(db.rpc(intruder, 'report_message', [msg.id, 'spam', null]), /forbidden/);
    }
    const list = await db.rpc(ana, 'list_direct_conversations', []);
    const entry = list.find((c) => c.id === conv.id);
    assert.equal(entry.other.username, 'cam_dm');
    assert.doesNotMatch(JSON.stringify(list), /@teklozy\.test|Test Student/);
    assert.equal(entry.unread_count, 2, "cam's 'welcome!' from the previous test plus this message");
    await db.rpc(ana, 'mark_read', [msg.id]);
    assert.equal((await db.rpc(ana, 'list_direct_conversations', [])).find((c) => c.id === conv.id).unread_count, 0);
  });

  it('enforces blocks on sending, requests, lookup, typing and notifications; keeps history readable', async () => {
    const conv = await db.rpc(ana, 'open_direct_conversation', [cam.id]);
    const before = await sendDm(db, cam, conv.id, 'before the block');
    await db.rpc(ana, 'set_user_block', [cam.id, true]);
    await expectError(sendDm(db, cam, conv.id, 'are you there?'), /blocked/);
    await expectError(sendDm(db, ana, conv.id, 'I blocked you'), /blocked/);
    assert.equal(await db.rpc(cam, 'signal_typing', [null, conv.id]), false);
    assert.equal(await db.rpc(cam, 'find_user_by_username', ['ana_dm']), null, 'blocked user cannot find blocker');
    await expectError(db.rpc(cam, 'open_direct_conversation', [ana.id]), /cannot receive messages/);
    await expectError(db.rpc(cam, 'set_reaction', [before.id, '👍', true]), /blocked/);
    const history = await db.rpc(ana, 'get_messages', [null, conv.id, null, null, null, null, 50]);
    assert.ok(history.messages.some((m) => m.id === before.id), 'history stays readable for evidence');
    // Mentions in shared club channels do not notify across a block.
    const general = await channelId(db, 'general');
    const mention = await send(db, cam, general, 'ping @ana_dm');
    const notes = await db.admin.query(`select 1 from realtime.messages where topic = $1 and payload->>'message_id' = $2`, [`u:${ana.id}`, mention.id]);
    assert.equal(notes.rows.length, 0);
    await db.rpc(ana, 'set_user_block', [cam.id, false]);
    await sendDm(db, cam, conv.id, 'unblocked now');
  });

  it('keeps attachments private until processed, attached and authorized', async () => {
    const general = await channelId(db, 'general');
    const up = await db.rpc(ana, 'create_attachment_upload', ['../../etc/passwd.png', 'image/png', 1024, general, null]);
    assert.match(up.path, new RegExp(`^${ana.id}/[0-9a-f-]{36}/\\.\\._\\.\\._etc_passwd\\.png$`));
    await expectError(db.rpc(ana, 'create_attachment_upload', ['x.svg', 'image/svg+xml', 10, general, null]), /supported/);
    await expectError(db.rpc(ana, 'create_attachment_upload', ['x.pdf', 'application/pdf', 6 * 1024 * 1024, general, null]), /5 MB/);

    // Storage RLS: only the uploader may write the exact pending path.
    await db.as(ana, (c) => c.query(`insert into storage.objects (bucket_id, name, owner) values ('community-attachments', $1, $2)`, [up.path, ana.id]));
    await expectError(
      db.as(cam, (c) => c.query(`insert into storage.objects (bucket_id, name, owner) values ('community-attachments', $1, $2)`, [`${cam.id}/forged/evil.png`, cam.id])),
      /row-level security/,
    );

    // Pending files cannot be attached or read.
    await expectError(send(db, ana, general, 'see pic', { attachments: [up.id] }), /processed uploads/);
    const pendingRead = await db.as(ana, (c) => c.query(`select name from storage.objects where bucket_id = 'community-attachments'`));
    assert.equal(pendingRead.rows.length, 0);

    // Browsers cannot mark files as processed; only the service role can.
    await expectError(db.rpc(ana, 'mark_attachment_processed', [up.id, true, 'image/png', 1024, null]), /permission denied/);
    await db.admin.query(`select public.mark_attachment_processed($1, true, 'image/png', 1024, null)`, [up.id]);

    // Someone else's ready upload cannot be attached.
    await expectError(send(db, cam, general, 'stealing', { attachments: [up.id] }), /processed uploads/);
    const msg = await send(db, ana, general, 'see pic', { attachments: [up.id] });
    assert.equal(msg.attachments.length, 1);
    assert.equal(msg.attachments[0].mime, 'image/png');

    const forCam = await db.rpc(cam, 'get_attachment_download', [up.id]);
    assert.equal(forCam.path, up.path);
    const camRead = await db.as(cam, (c) => c.query(`select name from storage.objects where bucket_id = 'community-attachments'`));
    assert.deepEqual(camRead.rows.map((r) => r.name), [up.path]);
    await expectError(db.rpc(ben, 'get_attachment_download', [up.id]), /forbidden/, 'other club');
    const benRead = await db.as(ben, (c) => c.query(`select name from storage.objects where bucket_id = 'community-attachments'`));
    assert.equal(benRead.rows.length, 0);

    // Deleting the message revokes access to the file.
    await db.rpc(ana, 'delete_message', [msg.id, null]);
    await expectError(db.rpc(cam, 'get_attachment_download', [up.id]), /forbidden/);
    const cleanup = await db.admin.query('select id from public.list_attachments_for_cleanup(100)');
    assert.ok(cleanup.rows.some((r) => r.id === up.id));
  });

  it('lists abandoned uploads for cleanup', async () => {
    const general = await channelId(db, 'general');
    const up = await db.rpc(cam, 'create_attachment_upload', ['old.pdf', 'application/pdf', 2048, general, null]);
    await db.admin.query(`update public.message_attachments set created_at = now() - interval '2 days' where id = $1`, [up.id]);
    const { rows } = await db.admin.query('select id from public.list_attachments_for_cleanup(100)');
    assert.ok(rows.some((r) => r.id === up.id));
    const forgotten = await db.admin.query('select public.forget_attachments($1) n', [[up.id]]);
    assert.equal(forgotten.rows[0].n, 1);
  });
});
