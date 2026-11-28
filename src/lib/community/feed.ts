// Small, dependency-free helpers for economical refreshes.

/**
 * Coalesces bursts of refresh requests: at most one call in flight, at most
 * one trailing call queued, and calls no closer than `minIntervalMs`.
 * Ten "feed changed" hints in a second therefore cause one or two fetches.
 */
export function createCoalescedRefresher(run: () => Promise<void>, minIntervalMs: number, now: () => number = Date.now) {
  let inFlight = false;
  let queued = false;
  let lastStart = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let calls = 0;

  const start = async () => {
    timer = null;
    if (disposed) return;
    inFlight = true;
    queued = false;
    lastStart = now();
    calls += 1;
    try {
      await run();
    } finally {
      inFlight = false;
      if (queued && !disposed) schedule();
    }
  };
  const schedule = () => {
    if (timer || inFlight) { queued = true; return; }
    const wait = Math.max(0, lastStart + minIntervalMs - now());
    timer = setTimeout(() => void start(), wait);
  };
  return {
    request: schedule,
    dispose() { disposed = true; if (timer) clearTimeout(timer); timer = null; },
    get runs() { return calls; },
  };
}

/**
 * Batches read markers: only the newest position is sent, after `delayMs` of
 * quiet, and never one that is not newer than what the server already has.
 */
export function createReadMarker<T extends { at: string; id: string }>(send: (pos: T) => Promise<unknown>, delayMs: number) {
  let latest: T | null = null;
  let sent: T | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sends = 0;
  const newer = (a: T, b: T | null) => !b || a.at > b.at || (a.at === b.at && a.id > b.id);
  const flush = async () => {
    timer = null;
    if (!latest || !newer(latest, sent)) return;
    const pos = latest;
    try {
      sends += 1;
      await send(pos);
      if (newer(pos, sent)) sent = pos;
    } catch {
      // keep `latest`; the next mark (or visibility change) retries
    }
  };
  return {
    mark(pos: T) {
      if (!newer(pos, latest)) return;
      latest = pos;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    /** Server state known from a fetch (avoids re-sending an old marker). */
    known(pos: T | null) { if (pos && newer(pos, sent)) sent = pos; },
    flush,
    dispose() { if (timer) clearTimeout(timer); timer = null; },
    get sends() { return sends; },
  };
}
