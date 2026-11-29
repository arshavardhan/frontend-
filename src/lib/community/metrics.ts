// Client-side operational metrics and an error-monitoring hook.
//
// Collected (aggregated, no message bodies, tokens or URLs):
//   * persistence latency: send RPC round-trip (ms)
//   * delivery lag: Realtime receive time minus server created_at (ms)
//   * Realtime disconnects / join failures, authorization failures, rate limits
//   * messages recovered by reconnect catch-up
// Flushed once a minute through the rate-limited report_client_metrics RPC.

type MonitoringHook = (event: { type: string; message: string; context?: Record<string, unknown> }) => void;

let monitoringHook: MonitoringHook | null = null;

/** Plug in Sentry or another error tracker: setMonitoringHook((e) => Sentry.captureMessage(...)). */
export function setMonitoringHook(hook: MonitoringHook | null) {
  monitoringHook = hook;
}

const SENSITIVE_KEYS = /token|authorization|content|body|email|password|apikey|signed/i;

function scrub(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    out[key] = SENSITIVE_KEYS.test(key) ? '[redacted]' : value;
  }
  return out;
}

/** Structured log line. Never pass message bodies or tokens; sensitive keys are redacted anyway. */
export function logEvent(level: 'info' | 'warn' | 'error', type: string, message: string, context?: Record<string, unknown>) {
  const safe = scrub(context);
  const line = { ts: new Date().toISOString(), level, type, message, ...safe };
  if (level === 'error') console.error('[community]', line);
  else if (level === 'warn') console.warn('[community]', line);
  else if (import.meta.env?.DEV) console.info('[community]', line);
  if (level !== 'info') monitoringHook?.({ type, message, context: safe });
}

interface Window {
  persist: number[];
  lag: number[];
  sends: number;
  sendFailures: number;
  disconnects: number;
  joinFailures: number;
  authFailures: number;
  rateLimited: number;
  recovered: number;
  startedAt: number;
}

const fresh = (): Window => ({
  persist: [],
  lag: [],
  sends: 0,
  sendFailures: 0,
  disconnects: 0,
  joinFailures: 0,
  authFailures: 0,
  rateLimited: 0,
  recovered: 0,
  startedAt: Date.now(),
});

let current = fresh();

export const recordSend = (ms: number, ok: boolean) => {
  current.sends += 1;
  if (ok) current.persist.push(ms);
  else current.sendFailures += 1;
};
export const recordDeliveryLag = (ms: number) => {
  if (ms >= 0 && ms < 600000) current.lag.push(ms);
};
export const recordDisconnect = () => { current.disconnects += 1; };
export const recordJoinFailure = () => { current.joinFailures += 1; };
export const recordAuthorizationFailure = () => { current.authFailures += 1; };
export const recordRateLimited = () => { current.rateLimited += 1; };
export const recordRecovered = (n: number) => { current.recovered += n; };

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export function takeMetricsSnapshot(): Record<string, number | null> | null {
  const w = current;
  current = fresh();
  const empty = w.sends + w.lag.length + w.disconnects + w.joinFailures + w.authFailures + w.rateLimited + w.recovered === 0;
  if (empty) return null;
  return {
    window_seconds: Math.max(1, Math.round((Date.now() - w.startedAt) / 1000)),
    send_count: w.sends,
    send_failures: w.sendFailures,
    persist_ms_p50: percentile(w.persist, 50),
    persist_ms_p95: percentile(w.persist, 95),
    delivery_lag_ms_p50: percentile(w.lag, 50),
    delivery_lag_ms_p95: percentile(w.lag, 95),
    realtime_disconnects: w.disconnects,
    realtime_join_failures: w.joinFailures,
    authorization_failures: w.authFailures,
    rate_limited: w.rateLimited,
    recovered_messages: w.recovered,
  };
}
