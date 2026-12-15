// Seed searches off the main thread (src/app/background.ts, searchJobs.ts): the worker only hands back a spec, so the
// page's replay of that spec must be the very run the worker found, and the page must cope without a worker.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSearch, type SearchRequest } from '../src/app/searchJobs';
import { isGoodRun, pickSeedWithin } from '../src/sim/seeds';
import { dryRun } from '../src/sim/sim';
import type { Spec } from '../src/sim/spec';

/** A copy as it would arrive from a worker: structured clone keeps plain data only. */
const viaWorker = <T>(v: T): T => structuredClone(v);

describe('search jobs', () => {
  it('a random sim replays exactly from the spec the worker sends back', () => {
    for (let i = 0; i < 25; i++) {
      const reply = viaWorker(runSearch({ id: i, job: 'random', withPack: i % 2 === 0 }));
      if (!reply.ok) throw new Error('search failed');
      const replay = dryRun(reply.spec);
      expect(replay.result).not.toBeNull();
      // Same run as a search done on the page: replaying again gives the same fingerprint.
      expect(dryRun(viaWorker(reply.spec)).fingerprint()).toBe(replay.fingerprint());
    }
  });

  it('a fitted sim matches the same search on the page', () => {
    const spec: Spec = { kind: 'battle', seed: 0, melody: 'canon', colors: ['red', 'blue', 'green'] };
    const reply = viaWorker(runSearch({ id: 1, job: 'fit', spec, start: 4242, ms: 5_000 }));
    if (!reply.ok) throw new Error('search failed');
    const local = pickSeedWithin(spec, 4242, 5_000);
    expect(reply.spec.seed).toBe(local.seed);
    expect(reply.fits).toBe(local.fits);
    expect(dryRun(reply.spec).fingerprint()).toBe(local.sim.fingerprint());
    if (reply.fits) expect(isGoodRun(dryRun(reply.spec))).toBe(true);
    // The rest of the spec comes back as sent.
    expect({ ...reply.spec, seed: 0 }).toEqual(spec);
  });

  it('answers a broken request with a failure instead of throwing', () => {
    const bad = { id: 9, job: 'fit', spec: { kind: 'nope' }, start: 0, ms: 10 } as unknown as SearchRequest;
    expect(runSearch(bad)).toEqual({ id: 9, ok: false });
  });
});

describe('searching in the background', () => {
  const g = globalThis as Record<string, unknown>;
  const realWorker = g.Worker;

  afterEach(() => {
    g.Worker = realWorker;
    vi.useRealTimers();
    vi.resetModules();
  });

  /** A stand-in Worker that runs the jobs the way search.worker.ts does, or misbehaves as told. */
  function fakeWorker(mode: 'ok' | 'silent' | 'crash') {
    const made: FakeWorker[] = [];
    class FakeWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      jobs = 0;
      constructor() {
        made.push(this);
      }
      postMessage(req: SearchRequest) {
        this.jobs++;
        if (mode === 'silent') return;
        setTimeout(() => {
          if (mode === 'crash') this.onerror?.();
          else this.onmessage?.({ data: viaWorker(runSearch(viaWorker(req))) });
        }, 0);
      }
      terminate() {
        this.terminated = true;
      }
      addEventListener() {}
      removeEventListener() {}
    }
    g.Worker = FakeWorker;
    return made;
  }

  it('uses the worker and replays its run for the preview', async () => {
    const made = fakeWorker('ok');
    const { findFitting, findRandom } = await import('../src/app/background');
    const item = await findRandom('escape', false);
    expect(made).toHaveLength(1);
    expect(made[0].jobs).toBe(1);
    expect(item.preview.result).not.toBeNull();
    expect(item.preview.fingerprint()).toBe(dryRun(item.spec).fingerprint());
    expect(item.tag).toBe('');
    const spec: Spec = { kind: 'escape', seed: 0, melody: 'canon', rings: 2 };
    const fit = await findFitting(spec, 77, 3_000);
    expect(made).toHaveLength(1);
    expect(fit.sim.fingerprint()).toBe(pickSeedWithin(spec, 77, 3_000).sim.fingerprint());
  });

  it('searches on the page when no worker can start', async () => {
    g.Worker = undefined;
    const { findFitting, findRandom } = await import('../src/app/background');
    const item = await findRandom(undefined, true);
    expect(item.preview.result).not.toBeNull();
    const spec: Spec = { kind: 'grow', seed: 0, melody: 'canon' };
    expect((await findFitting(spec, 5, 3_000)).seed).toBe(pickSeedWithin(spec, 5, 3_000).seed);
  });

  it('falls back to the page, for good, when the worker crashes', async () => {
    const made = fakeWorker('crash');
    const { findRandom } = await import('../src/app/background');
    const first = await findRandom();
    expect(first.preview.result).not.toBeNull();
    expect(made[0].terminated).toBe(true);
    await findRandom();
    expect(made).toHaveLength(1);
    expect(made[0].jobs).toBe(1);
  });

  it('stops waiting for a worker that never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const made = fakeWorker('silent');
    const { findRandom } = await import('../src/app/background');
    const pending = findRandom();
    await vi.advanceTimersByTimeAsync(8_001);
    const item = await pending;
    expect(item.preview.result).not.toBeNull();
    expect(made[0].terminated).toBe(true);
  });
});
