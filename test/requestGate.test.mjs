// Generic read-refresh de-duplication (recovered from the local backup branch;
// its realtime half targeted code that was never committed and is deferred).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequestGate } from '../src/lib/requestGate.ts';

describe('budget read refresh gate', () => {
  it('shares concurrent work and reuses a recent successful result', async () => {
    let calls = 0;
    const read = createRequestGate(async () => ++calls);
    assert.deepEqual(await Promise.all([read(), read(), read()]), [1, 1, 1]);
    assert.equal(await read(), 1);
    assert.equal(calls, 1);
  });
  it('does not cache failures or retain them as pending work', async () => {
    let calls = 0;
    const read = createRequestGate(async () => {
      if (++calls === 1) throw new Error('temporary');
      return calls;
    });
    await assert.rejects(read(), /temporary/);
    assert.equal(await read(), 2);
  });
  it('refreshes after the cooldown', async () => {
    let calls = 0;
    const read = createRequestGate(async () => ++calls, 0);
    assert.equal(await read(), 1);
    assert.equal(await read(), 2);
  });
});
