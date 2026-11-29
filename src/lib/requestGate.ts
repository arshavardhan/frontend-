// Collapse bursts of read-only refreshes. Never use for writes or across users.
export function createRequestGate<T>(task: () => Promise<T>, cooldownMs = 2000) {
  let pending: Promise<T> | undefined;
  let lastSuccess = -Infinity;
  let value: T;
  return (): Promise<T> => {
    if (pending) return pending;
    if (Date.now() - lastSuccess < cooldownMs) return Promise.resolve(value);
    pending = Promise.resolve().then(task).then((result) => {
      value = result;
      lastSuccess = Date.now();
      return result;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
