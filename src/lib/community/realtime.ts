// Private Realtime subscriptions with reconnect, revocation and catch-up.
//
// * Topics are obtained from the server (get_realtime_topic), which re-checks
//   access on every (re)join. Topic keys rotate when someone loses access; the
//   server then sends a content-free `rekey` on the old topic and we rejoin.
// * Events are hints, not the source of truth: after every (re)subscribe the
//   owner runs onResync() to fetch anything missed from PostgreSQL history.
// * Browsers never broadcast; every event originates from the database.
import { isSupabaseConfigured, onAuthChange, requireSupabase } from '../supabase';
import { SubscriptionRegistry, type ClientLike } from './subscriptions';
import { toCommunityError } from './errors';
import { logEvent, recordDisconnect, recordJoinFailure } from './metrics';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'revoked';

export interface ConnectionHandlers {
  onEvent: (event: string, payload: Record<string, unknown>) => void;
  onStatus?: (status: ConnectionStatus, detail?: string) => void;
  /** Called after each successful (re)subscribe; fetch missed history here. */
  onResync?: () => Promise<void> | void;
}

const MAX_BACKOFF_MS = 30000;
const REKEY_JITTER_MS = 5000;
const VISIBLE_RESYNC_MIN_MS = 30000;

/** Shared per-tab registry: one Realtime channel per topic. */
export const subscriptions = new SubscriptionRegistry(() => requireSupabase() as unknown as ClientLike);
if (isSupabaseConfigured) {
  // Signing out (or the session ending) drops every subscription at once.
  onAuthChange((session) => { if (!session) subscriptions.closeAll(); });
}

export class TopicConnection {
  private release: (() => void) | null = null;
  private topic: string | null = null;
  private stopped = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private status: ConnectionStatus = 'connecting';
  private readonly onOnline = () => {
    if (this.status !== 'live' && !this.stopped) this.restart();
  };
  private readonly onOffline = () => this.setStatus('offline');
  private lastResync = 0;
  // A backgrounded tab may have been throttled or suspended by the browser:
  // reconcile from the database when it becomes visible again (at most every 30 s).
  private readonly onVisible = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible' || this.stopped) return;
    if (this.status !== 'live') { this.restart(); return; }
    if (Date.now() - this.lastResync < VISIBLE_RESYNC_MIN_MS) return;
    this.lastResync = Date.now();
    void Promise.resolve(this.handlers.onResync?.()).catch(() => undefined);
  };

  constructor(
    private readonly resolveTopic: () => Promise<string>,
    private readonly handlers: ConnectionHandlers,
    private readonly label: string,
  ) {}

  start() {
    this.stopped = false;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
      document.addEventListener('visibilitychange', this.onVisible);
    }
    void this.connect();
  }

  stop() {
    this.stopped = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.teardown();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
      document.removeEventListener('visibilitychange', this.onVisible);
    }
  }

  restart() {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.teardown();
    void this.connect();
  }

  private setStatus(status: ConnectionStatus, detail?: string) {
    this.status = status;
    this.handlers.onStatus?.(status, detail);
  }

  private teardown(force = false) {
    if (this.release) {
      this.release();
      this.release = null;
    }
    // On rekey / errors the shared channel itself is stale: close it now.
    if (force && this.topic) subscriptions.close(this.topic);
    this.topic = null;
  }

  private async connect() {
    const generation = ++this.generation;
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    let topic: string;
    try {
      topic = await this.resolveTopic();
    } catch (error) {
      if (generation !== this.generation || this.stopped) return;
      const classified = toCommunityError(error);
      if (classified.kind === 'forbidden') {
        // Access was removed: stop for good and tell the UI.
        logEvent('warn', 'realtime_revoked', 'Access to a realtime topic was revoked', { scope: this.label });
        this.setStatus('revoked', classified.message);
        this.stop();
        return;
      }
      this.scheduleRetry(classified.message);
      return;
    }
    if (generation !== this.generation || this.stopped) return;

    this.topic = topic;
    this.release = subscriptions.acquire(topic, {
      onMessage: (event, payload) => {
        if (generation !== this.generation) return;
        if (event === 'rekey') {
          // Topic key rotated (someone lost access). Re-authorise and rejoin after
          // a random delay so a crowded channel does not reconnect all at once.
          this.teardown(true);
          if (this.retryTimer) clearTimeout(this.retryTimer);
          this.setStatus('reconnecting', 'rekey');
          this.retryTimer = setTimeout(() => this.restart(), Math.floor(Math.random() * REKEY_JITTER_MS));
          return;
        }
        this.handlers.onEvent(event, payload);
      },
      onState: (state, err) => {
        if (generation !== this.generation || this.stopped) return;
        if (state === 'SUBSCRIBED') {
          if (this.status === 'live') return;
          this.attempt = 0;
          this.setStatus('live');
          this.lastResync = Date.now();
          void Promise.resolve(this.handlers.onResync?.()).catch((error) =>
            logEvent('warn', 'resync_failed', 'History catch-up failed', { scope: this.label, reason: String((error as Error)?.message) }),
          );
        } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          recordJoinFailure();
          logEvent('warn', 'realtime_join_failed', 'Realtime subscription failed', { scope: this.label, state, reason: err?.message });
          this.scheduleRetry(err?.message, true);
        } else if (state === 'CLOSED') {
          recordDisconnect();
          this.scheduleRetry('closed', true);
        }
      },
    });
  }

  private scheduleRetry(reason?: string, force = false) {
    this.teardown(force);
    if (this.stopped) return;
    this.attempt += 1;
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(this.attempt, 5)) + Math.floor(Math.random() * 750);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.setStatus(offline ? 'offline' : 'reconnecting', reason);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }
}
