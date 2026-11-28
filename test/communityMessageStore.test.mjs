// Behavioral tests for client-side reconciliation: realtime events may be
// duplicated, reordered or missed; the store must converge on server truth.
// Runs the real TypeScript module through Node's built-in type stripping.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addPending,
  applyReactions,
  emptyMessageList,
  mergeMessages,
  newestCursor,
  oldestCursor,
  orderedMessages,
  setHistoryPage,
  updatePending,
} from '../src/lib/community/messageStore.ts';
import { toCommunityError } from '../src/lib/community/errors.ts';
import { percentile } from '../src/lib/community/metrics.ts';

const msg = (id, created_at, extra = {}) => ({
  id,
  channel_id: 'c1',
  conversation_id: null,
  author_id: 'u1',
  content: `m-${id}`,
  created_at,
  edited_at: null,
  deleted_at: null,
  deletion_kind: null,
  mentions: [],
  ...extra,
});

describe('community message store', () => {
  it('deduplicates repeated realtime deliveries and keeps stable (created_at, id) order', () => {
    let s = emptyMessageList();
    const a = msg('a', '2026-11-28T10:00:00.000001Z');
    const b = msg('b', '2026-11-28T10:00:00.000001Z'); // equal timestamp, tie-broken by id
    const c = msg('c', '2026-11-28T10:00:01Z');
    s = mergeMessages(s, [c, a]);
    s = mergeMessages(s, [b, a, c, b]);
    assert.deepEqual(orderedMessages(s).map((m) => m.id), ['a', 'b', 'c']);
  });

  it('recovers missed messages from a catch-up page after reconnect without duplicates', () => {
    let s = setHistoryPage(emptyMessageList(), [msg('1', '2026-11-28T10:00:00Z'), msg('2', '2026-11-28T10:00:01Z')], true);
    // Live event for #4 arrived, #3 was missed while disconnected.
    s = mergeMessages(s, [msg('4', '2026-11-28T10:00:03Z')]);
    // Catch-up from the newest cursor we held *before* the gap returns 3 and 4.
    s = mergeMessages(s, [msg('3', '2026-11-28T10:00:02Z'), msg('4', '2026-11-28T10:00:03Z')]);
    assert.deepEqual(orderedMessages(s).map((m) => m.id), ['1', '2', '3', '4']);
    assert.deepEqual(newestCursor(s), { created_at: '2026-11-28T10:00:03Z', id: '4' });
    assert.deepEqual(oldestCursor(s), { created_at: '2026-11-28T10:00:00Z', id: '1' });
    assert.equal(s.hasMoreBefore, true);
  });

  it('never lets a stale event resurrect deleted content or roll back an edit', () => {
    let s = mergeMessages(emptyMessageList(), [msg('x', '2026-11-28T10:00:00Z')]);
    s = mergeMessages(s, [msg('x', '2026-11-28T10:00:00Z', { content: 'edited', edited_at: '2026-11-28T10:05:00Z' })]);
    s = mergeMessages(s, [msg('x', '2026-11-28T10:00:00Z')]); // late duplicate of the original insert
    assert.equal(s.byId.x.content, 'edited');
    s = mergeMessages(s, [msg('x', '2026-11-28T10:00:00Z', { content: null, deleted_at: '2026-11-28T10:06:00Z', deletion_kind: 'author' })]);
    s = mergeMessages(s, [msg('x', '2026-11-28T10:00:00Z', { content: 'edited', edited_at: '2026-11-28T10:05:00Z' })]);
    assert.equal(s.byId.x.content, null);
    assert.equal(s.byId.x.deletion_kind, 'author');
  });

  it('reconciles optimistic sends by client request id (pending → sent, failed → retry)', () => {
    let s = addPending(emptyMessageList(), { clientRequestId: 'req-1', content: 'hi', replyToId: null, attachmentIds: [], status: 'pending', createdLocalAt: 1 });
    s = addPending(s, { clientRequestId: 'req-1', content: 'hi', replyToId: null, attachmentIds: [], status: 'pending', createdLocalAt: 2 });
    assert.equal(s.pending.length, 1, 'same request id is never queued twice');
    s = updatePending(s, 'req-1', { status: 'failed', error: 'offline' });
    assert.equal(s.pending[0].status, 'failed');
    // The realtime echo of the saved record arrives before the RPC response.
    s = mergeMessages(s, [msg('srv-1', '2026-11-28T10:00:00Z', { client_request_id: 'req-1', content: 'hi' })]);
    assert.equal(s.pending.length, 0);
    assert.equal(orderedMessages(s).length, 1);
  });

  it('keeps per-user reaction flags when applying aggregate reaction events', () => {
    let s = mergeMessages(emptyMessageList(), [msg('r', '2026-11-28T10:00:00Z', { reactions: [{ emoji: '👍', count: 1, me: true }] })]);
    s = applyReactions(s, 'r', [{ emoji: '👍', count: 2 }, { emoji: '🎉', count: 1 }]);
    assert.deepEqual(s.byId.r.reactions, [{ emoji: '👍', count: 2, me: true }, { emoji: '🎉', count: 1, me: false }]);
  });
});

describe('community error classification', () => {
  it('maps server errors to actionable kinds', () => {
    assert.equal(toCommunityError({ message: 'rate_limited:message_send:10', code: 'P0429', hint: 'Slow down' }).kind, 'rate_limited');
    assert.equal(toCommunityError({ message: 'timed_out', code: 'P0403' }).kind, 'timed_out');
    assert.equal(toCommunityError({ message: 'forbidden', code: '42501' }).kind, 'forbidden');
    assert.equal(toCommunityError({ message: 'JWT expired', code: 'PGRST301' }).kind, 'session_expired');
    assert.equal(toCommunityError({ message: 'TypeError: Failed to fetch' }).kind, 'offline');
    assert.equal(toCommunityError({ message: 'username_taken', code: '23505' }).message, 'That username is already taken.');
    assert.equal(toCommunityError({ message: 'idempotency_key_reused', code: 'P0409' }).kind, 'conflict');
  });

  it('computes percentiles for latency metrics', () => {
    assert.equal(percentile([], 50), null);
    assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
    assert.equal(percentile([5, 1, 3, 2, 4], 95), 5);
  });
});
