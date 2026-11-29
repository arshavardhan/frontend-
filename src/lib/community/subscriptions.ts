// One Realtime channel per topic, shared by every listener in this tab.
//
// * Two components (or a React StrictMode double-mount) asking for the same
//   topic share one socket channel instead of joining twice.
// * Releasing the last listener tears the channel down after a short grace
//   period, so an unmount immediately followed by a remount (StrictMode,
//   quick navigation) does not leave and re-join the topic.
// * The registry never broadcasts: browsers only receive.
export interface ChannelLike {
  on(type: 'broadcast', filter: { event: string }, cb: (msg: { event: string; payload: Record<string, unknown> }) => void): ChannelLike;
  subscribe(cb: (state: string, err?: Error) => void): unknown;
}
export interface ClientLike {
  channel(topic: string, opts: { config: { private: boolean } }): ChannelLike;
  removeChannel(channel: ChannelLike): unknown;
}
export interface Listener {
  onMessage: (event: string, payload: Record<string, unknown>) => void;
  onState: (state: string, err?: Error) => void;
}

interface Entry {
  channel: ChannelLike;
  listeners: Set<Listener>;
  lastState: { state: string; err?: Error } | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

export class SubscriptionRegistry {
  private entries = new Map<string, Entry>();
  joins = 0;
  leaves = 0;

  private readonly getClient: () => ClientLike;
  private readonly graceMs: number;

  constructor(getClient: () => ClientLike, graceMs = 1500) {
    this.getClient = getClient;
    this.graceMs = graceMs;
  }

  acquire(topic: string, listener: Listener): () => void {
    let entry = this.entries.get(topic);
    if (!entry) {
      const client = this.getClient();
      const channel = client.channel(topic, { config: { private: true } });
      const created: Entry = { channel, listeners: new Set(), lastState: null, closeTimer: null };
      channel.on('broadcast', { event: '*' }, (msg) => {
        for (const l of [...created.listeners]) l.onMessage(msg.event, msg.payload ?? {});
      });
      channel.subscribe((state, err) => {
        created.lastState = { state, err };
        for (const l of [...created.listeners]) l.onState(state, err);
      });
      this.joins += 1;
      this.entries.set(topic, created);
      entry = created;
    }
    if (entry.closeTimer) {
      clearTimeout(entry.closeTimer);
      entry.closeTimer = null;
    }
    entry.listeners.add(listener);
    // Late joiners learn the current state (e.g. already SUBSCRIBED).
    if (entry.lastState) {
      const { state, err } = entry.lastState;
      queueMicrotask(() => { if (entry!.listeners.has(listener)) listener.onState(state, err); });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = this.entries.get(topic);
      if (!current) return;
      current.listeners.delete(listener);
      if (current.listeners.size === 0 && !current.closeTimer) {
        current.closeTimer = setTimeout(() => this.close(topic), this.graceMs);
      }
    };
  }

  /** Immediate teardown (rekey, revoked access, sign-out). */
  close(topic: string) {
    const entry = this.entries.get(topic);
    if (!entry) return;
    if (entry.closeTimer) clearTimeout(entry.closeTimer);
    this.entries.delete(topic);
    this.leaves += 1;
    void this.getClient().removeChannel(entry.channel);
  }

  closeAll() {
    for (const topic of [...this.entries.keys()]) this.close(topic);
  }

  get activeTopics(): string[] {
    return [...this.entries.keys()];
  }
}
