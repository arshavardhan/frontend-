// Unit tests (no network) for subscription dedup, refresh coalescing and
// read-marker batching. Fake Realtime client; Node timers are mocked.
import { describe, it, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SubscriptionRegistry } from '../src/lib/community/subscriptions.ts';
import { createCoalescedRefresher, createReadMarker } from '../src/lib/community/feed.ts';

function fakeClient() {
  const channels = [];
  return {
    channels,
    removed: [],
    channel(topic) {
      const ch = { topic, handlers: [], states: [], on(_t, _f, cb) { this.handlers.push(cb); return this; }, subscribe(cb) { this.states.push(cb); return this; },
        emit(event, payload) { this.handlers.forEach((h) => h({ event, payload })); }, setState(s) { this.states.forEach((cb) => cb(s)); } };
      channels.push(ch);
      return ch;
    },
    removeChannel(ch) { this.removed.push(ch.topic); },
  };
}
const listener = () => ({ events: [], states: [], onMessage(e, p) { this.events.push([e, p]); }, onState(s) { this.states.push(s); } });

describe('SubscriptionRegistry', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('joins a topic once for any number of listeners and fans events out locally', () => {
    const client = fakeClient();
    const reg = new SubscriptionRegistry(() => client, 1500);
    const a = listener(); const b = listener();
    reg.acquire('ch:x:k', a);
    reg.acquire('ch:x:k', b);
    assert.equal(client.channels.length, 1);
    client.channels[0].emit('message_created', { id: 1 });
    assert.equal(a.events.length, 1);
    assert.equal(b.events.length, 1);
  });

  it('survives an unmount/remount within the grace period without re-joining (React StrictMode)', async () => {
    const client = fakeClient();
    const reg = new SubscriptionRegistry(() => client, 1500);
    const first = listener();
    const release = reg.acquire('ann:c:k', first);
    client.channels[0].setState('SUBSCRIBED');
    release();
    mock.timers.tick(100);
    const second = listener();
    reg.acquire('ann:c:k', second);
    await Promise.resolve();
    assert.equal(client.channels.length, 1, 'no second join');
    assert.deepEqual(second.states, ['SUBSCRIBED'], 'late listener learns current state');
    mock.timers.tick(5000);
    assert.deepEqual(client.removed, [], 'still in use');
  });

  it('leaves the topic after the last listener is gone, and immediately on close()', () => {
    const client = fakeClient();
    const reg = new SubscriptionRegistry(() => client, 1500);
    const r1 = reg.acquire('ch:a:k', listener());
    r1();
    r1(); // double release is harmless
    mock.timers.tick(1499);
    assert.deepEqual(client.removed, []);
    mock.timers.tick(1);
    assert.deepEqual(client.removed, ['ch:a:k']);
    reg.acquire('ch:b:k', listener());
    reg.close('ch:b:k');
    assert.deepEqual(client.removed, ['ch:a:k', 'ch:b:k']);
    reg.acquire('ch:c:k', listener());
    reg.acquire('ch:d:k', listener());
    reg.closeAll();
    assert.deepEqual(reg.activeTopics, []);
    assert.equal(reg.joins, 4);
  });
});

describe('createCoalescedRefresher', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('turns a burst of hints into one fetch now and one trailing fetch', async () => {
    let now = 0;
    let runs = 0;
    const r = createCoalescedRefresher(async () => { runs += 1; }, 2000, () => now);
    for (let i = 0; i < 20; i += 1) r.request();
    mock.timers.tick(0);
    await Promise.resolve(); await Promise.resolve();
    assert.equal(runs, 1);
    for (let i = 0; i < 20; i += 1) r.request();
    now = 2000;
    mock.timers.tick(2000);
    await Promise.resolve(); await Promise.resolve();
    assert.equal(runs, 2, 'twenty more hints → one more fetch');
    r.dispose();
  });
});

describe('createReadMarker', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('sends only the newest position once after a quiet period, never an older one', async () => {
    const sent = [];
    const m = createReadMarker(async (p) => { sent.push(p.id); }, 1500);
    m.mark({ at: '2026-11-28T10:00:00+00:00', id: 'a' });
    m.mark({ at: '2026-11-28T10:01:00+00:00', id: 'b' });
    m.mark({ at: '2026-11-28T10:00:30+00:00', id: 'old' });
    mock.timers.tick(1500);
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual(sent, ['b']);
    m.mark({ at: '2026-11-28T10:01:00+00:00', id: 'b' });
    mock.timers.tick(5000);
    await Promise.resolve();
    assert.deepEqual(sent, ['b'], 'no duplicate send');
  });

  it('does not re-send a position the server already has, and retries after a failure', async () => {
    let fail = true;
    const sent = [];
    const m = createReadMarker(async (p) => { if (fail) throw new Error('offline'); sent.push(p.id); }, 100);
    m.known({ at: '2026-11-28T10:00:00+00:00', id: 'srv' });
    m.mark({ at: '2026-11-28T09:00:00+00:00', id: 'older' });
    mock.timers.tick(100);
    await Promise.resolve();
    assert.deepEqual(sent, []);
    m.mark({ at: '2026-11-28T11:00:00+00:00', id: 'new' });
    mock.timers.tick(100);
    await Promise.resolve(); await Promise.resolve();
    fail = false;
    await m.flush();
    assert.deepEqual(sent, ['new']);
  });
});

describe('subscription scope (static)', async () => {
  const fs = await import('node:fs');
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it('only the announcements panel requests the announcement topic, and only while visible', () => {
    const files = ['src/components/community/CommunityShell.tsx', 'src/components/community/ConversationView.tsx', 'src/components/community/useConversation.ts', 'src/components/community/MembersPanel.tsx'];
    for (const f of files) assert.doesNotMatch(read(f), /getAnnouncementTopic/, f);
    const panel = read('src/components/community/AnnouncementsPanel.tsx');
    assert.match(panel, /if \(!visible\) \{/);
    assert.match(panel, /getAnnouncementTopic\(clubId\)/);
  });
  it('sends typing hints only in direct messages', () => {
    assert.match(read('src/components/community/useConversation.ts'), /if \(!current \|\| !current\.conversationId\) return;/);
  });
  it('refreshes badges with one aggregate call instead of per-channel subscriptions', () => {
    const shell = read('src/components/community/CommunityShell.tsx');
    assert.match(shell, /api\.getBadges\(\)/);
    assert.doesNotMatch(shell, /visibleChannels\.map\([^)]*TopicConnection/);
  });
});
