// Things that would crash or quietly break the app on a phone rather than fail a feature test: odd specs reaching
// the engine, the stored daily seeds running out, and picking the right copy of a save in the app.

import { afterAll, describe, expect, it, vi } from 'vitest';
import dailySeeds from '../src/data/daily.json';
import { dateKey } from '../src/app/feed';
import { KINDS, type Spec } from '../src/sim/spec';
import { dryRun } from '../src/sim/sim';

describe('every kind always ends with a result', () => {
  // The builder, share links and saved sims all insist on two contestants, but a save from an older version (or
  // edited by hand) could still hold one. Before the fix, battle and orbit crashed at their time limit with no live
  // ball left, and a crash there stops the whole feed.
  it.each(['battle', 'orbit', 'race'] as const)('%s with a single contestant', (kind) => {
    for (const seed of [1, 2, 3]) {
      const sim = dryRun({ kind, seed, melody: 'canon', colors: ['red'] });
      expect(sim.result).not.toBeNull();
      expect(sim.result!.winner).toBe(0);
      expect(sim.result!.headline).toBe('RED WINS!');
    }
  });

  it.each(KINDS)('%s at the edges of what a share link allows', (kind) => {
    const extremes: Partial<Spec>[] = [
      { gravity: 0, size: 0.5, spin: 360, gap_deg: 10 },
      { gravity: 2.5, size: 1.8, spin: -360, gap_deg: 120 },
    ];
    for (const extra of extremes) {
      const spec: Spec = { kind, seed: 7, melody: 'canon', ...extra };
      if (kind === 'escape') spec.rings = 8;
      if (kind === 'multiply') spec.cap = 250;
      if (kind === 'escape' || kind === 'grow') spec.grow = 6;
      const sim = dryRun(spec);
      expect(sim.result).not.toBeNull();
      expect(Number.isFinite(sim.result!.seconds)).toBe(true);
    }
  });
});

describe('stored daily seeds', () => {
  // Past the end of src/data/daily.json, every phone searches for the daily seeds itself at launch (up to 1,200 dry
  // runs), which is slow on older phones. This fails well before that happens: run `npm run daily` and commit.
  it('reach at least 120 days ahead', () => {
    const last = Object.keys(dailySeeds as Record<string, number[]>).sort().at(-1)!;
    const soon = new Date();
    soon.setDate(soon.getDate() + 120);
    expect(last >= dateKey(soon), `daily.json ends ${last}: run npm run daily`).toBe(true);
  });

  it('have three seeds for every day, with no gaps', () => {
    const days = Object.entries(dailySeeds as Record<string, number[]>).sort(([a], [b]) => a.localeCompare(b));
    for (const [, seeds] of days) {
      expect(seeds).toHaveLength(3);
      for (const s of seeds) expect(Number.isInteger(s) && s >= 0).toBe(true);
    }
    for (let i = 1; i < days.length; i++) {
      const prev = new Date(`${days[i - 1][0]}T12:00:00Z`);
      prev.setUTCDate(prev.getUTCDate() + 1);
      expect(days[i][0]).toBe(prev.toISOString().slice(0, 10));
    }
  });
});

describe('the save in the app', () => {
  const KEY = 'orbit-arena:v1';
  const g = globalThis as Record<string, unknown>;
  const before = { window: g.window, localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };
  const disk = new Map<string, string>();
  const posted: { type: string; key?: string; value?: string; rev?: number }[] = [];

  afterAll(() => {
    g.window = before.window;
    if (before.localStorage) Object.defineProperty(globalThis, 'localStorage', before.localStorage);
    else delete g.localStorage;
    vi.resetModules();
  });

  /** Starts the page as the app would, with `nativeCopy` read from the app's storage and `webCopy` in the web view. */
  async function boot(nativeCopy: object | string | null, webCopy: object | string | null) {
    const raw = (v: object | string | null) => (v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));
    disk.clear();
    posted.length = 0;
    const web = raw(webCopy);
    if (web !== null) disk.set(KEY, web);
    const native = raw(nativeCopy);
    g.window = {
      __ORBIT_NATIVE__: { saved: native === null ? {} : { [KEY]: native } },
      ReactNativeWebView: { postMessage: (d: string) => void posted.push(JSON.parse(d)) },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => disk.get(k) ?? null,
        setItem: (k: string, v: string) => void disk.set(k, String(v)),
        removeItem: (k: string) => void disk.delete(k),
      },
    });
    vi.resetModules();
    const store = await import('../src/app/store');
    await store.loadStore();
    return store;
  }

  const save = (points: number, rev?: number) => ({ stats: { points }, ...(rev === undefined ? {} : { rev }) });

  it("uses the app's copy when neither copy says when it was written", async () => {
    const s = await boot(save(10), save(99));
    expect(s.store.stats.points).toBe(10);
  });

  it('uses whichever copy was written last', async () => {
    expect((await boot(save(10, 200), save(99, 100))).store.stats.points).toBe(10);
    expect((await boot(save(10, 100), save(99, 200))).store.stats.points).toBe(99);
  });

  it("falls back to the web view's copy when the app has none", async () => {
    expect((await boot(null, save(42, 5))).store.stats.points).toBe(42);
  });

  it('keeps a damaged save as a backup before repairing it, through the app', async () => {
    const damaged = JSON.stringify({ stats: { points: 3 }, sims: [{ spec: { kind: 'nope' } }] });
    const s = await boot(damaged, null);
    expect(s.store.stats.points).toBe(3);
    expect(posted).toContainEqual({ type: 'save', key: `${KEY}:backup`, value: damaged });
  });

  it('sends every change to the app, newer each time', async () => {
    const s = await boot(save(1, 50), null);
    s.recordPick(true, 20);
    s.recordPick(false, 0);
    const saves = posted.filter((m) => m.type === 'save' && m.key === KEY) as { value: string; rev: number }[];
    expect(saves).toHaveLength(2);
    expect(saves[1].rev).toBeGreaterThan(saves[0].rev);
    expect(saves[0].rev).toBeGreaterThan(50);
    expect(JSON.parse(saves[1].value).stats).toMatchObject({ points: 21, picks: 2, wins: 1, streak: 0, best: 1 });
  });
});
