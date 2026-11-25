import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../lib/api';

/**
 * One shared copy of each level's overview, so the page and the sidebar show the same progress
 * from one request. Opening a level always revalidates it; actions call `reload` afterwards.
 */
const store = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

function entry(n) {
  if (!store.has(n)) store.set(n, { data: null, error: '', loading: false, seq: 0 });
  return store.get(n);
}

export async function loadLevelOverview(n) {
  const e = entry(n);
  const seq = e.seq + 1;
  store.set(n, { ...e, loading: true, error: '', seq });
  notify();
  try {
    const data = await api.get('levels/overview', { number: n });
    if (store.get(n).seq === seq) store.set(n, { data, error: '', loading: false, seq });
    return data;
  } catch (error) {
    if (store.get(n).seq === seq) store.set(n, { ...store.get(n), error: errorMessage(error), loading: false });
    return null;
  } finally {
    notify();
  }
}

/** Clears every cached level, e.g. after signing out. */
export function resetLevelOverviews() {
  store.clear();
  notify();
}

export default function useLevelOverview(n, { revalidate = true } = {}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  useEffect(() => {
    if (!n) return;
    const current = entry(n);
    if (revalidate || (!current.data && !current.loading)) loadLevelOverview(n);
  }, [n, revalidate]);
  const reload = useCallback(() => (n ? loadLevelOverview(n) : Promise.resolve(null)), [n]);
  const state = n ? entry(n) : { data: null, error: '', loading: false };
  return { data: state.data, error: state.error, loading: state.loading, reload };
}
