import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { contestReady, switchKind, tidySpec } from '../src/app/builder';
import { bundleAdds, bundleSaving, owns, shop } from '../src/app/shop';
import { decodeSave, deleteSim, loadStore, saveSim, store, updateStore } from '../src/app/store';
import type { Spec } from '../src/sim/spec';

const KEY = 'orbit-arena:v1';

// A browser's localStorage, shared by every "tab" in these tests.
const disk = new Map<string, string>();
const g = globalThis as { localStorage?: unknown };
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, String(v)),
    removeItem: (k: string) => void disk.delete(k),
  },
});
afterAll(() => {
  if (had) Object.defineProperty(globalThis, 'localStorage', had);
  else delete g.localStorage;
});

const spec = (seed: number): Spec => ({ kind: 'escape', seed, melody: 'canon' });

describe('saves shared between tabs (BUG-1)', () => {
  beforeEach(async () => {
    disk.clear();
    shop.owned.clear();
    await loadStore();
  });

  it('a settings change in an older tab keeps a sim another tab saved', () => {
    // This tab opened with an empty save. Another tab then saves a sim.
    const other = decodeSave(null);
    other.sims.push({ id: 'from-other-tab', spec: spec(7), savedAt: 1 });
    other.stats.points = 40;
    disk.set(KEY, JSON.stringify(other));
    // Back here, toggle Sound.
    updateStore((s) => (s.settings.sound = !s.settings.sound));
    const saved = JSON.parse(disk.get(KEY)!);
    expect(saved.sims).toHaveLength(1);
    expect(saved.sims[0].id).toBe('from-other-tab');
    expect(saved.stats.points).toBe(40);
    expect(saved.settings.sound).toBe(false);
    expect(store.sims).toHaveLength(1);
  });

  it('saving here adds to the sims saved elsewhere instead of replacing them', () => {
    expect(saveSim(spec(1))).toBe('saved');
    const other = JSON.parse(disk.get(KEY)!);
    other.sims.unshift({ id: 'b', spec: spec(2), savedAt: 2 });
    disk.set(KEY, JSON.stringify(other));
    expect(saveSim(spec(3))).toBe('saved');
    expect(JSON.parse(disk.get(KEY)!).sims.map((s: { spec: Spec }) => s.spec.seed)).toEqual([3, 2, 1]);
  });

  it('deletes the sim that was tapped even if the list changed in another tab', () => {
    saveSim(spec(1));
    saveSim(spec(2));
    const target = store.sims.find((s) => s.spec.seed === 1)!.id;
    const other = JSON.parse(disk.get(KEY)!);
    other.sims.unshift({ id: 'new', spec: spec(9), savedAt: 3 });
    disk.set(KEY, JSON.stringify(other));
    deleteSim(target);
    expect(store.sims.map((s) => s.spec.seed)).toEqual([9, 2]);
  });

  it('gives saves from older versions stable ids and keeps their sims', () => {
    disk.set(KEY, JSON.stringify({ sims: [{ spec: spec(1), savedAt: 5 }, { spec: spec(2), savedAt: 6 }] }));
    const s = decodeSave(disk.get(KEY)!);
    expect(s.sims).toHaveLength(2);
    expect(new Set(s.sims.map((x) => x.id)).size).toBe(2);
  });

  it('keeps the healthy parts of a damaged save', () => {
    const s = decodeSave(JSON.stringify({
      stats: { points: 12, daily: 'oops' },
      settings: { sound: 'no' },
      days: { '2026-12-01': { played: 3, called: 1, points: 10 }, bad: 4, '2026-12-02': null },
      sims: [{ spec: spec(1) }, null, { spec: { kind: 'nope' } }, 'x'],
    }));
    expect(s.stats.points).toBe(12);
    expect(s.stats.daily).toEqual([]);
    expect(s.settings.sound).toBe(true);
    expect(Object.keys(s.days)).toEqual(['2026-12-01']);
    expect(s.sims).toHaveLength(1);
    expect(decodeSave('[1,2]').sims).toEqual([]);
  });
});

describe('Everything bundle (PAY-1)', () => {
  const prices = { everything: '$3.99', hd: '$1.99', skins: '$1.99', melodies: '$0.99', slots: '$0.99' };
  beforeEach(() => shop.owned.clear());

  it('is not offered when all four extras were bought one by one', () => {
    for (const id of ['hd', 'skins', 'melodies', 'slots'] as const) shop.owned.add(id);
    expect(bundleAdds()).toEqual([]);
    expect(owns('everything')).toBe(true);
    expect(bundleSaving(prices, bundleAdds())).toBeNull();
  });

  it('compares a partial owner with buying only what is missing', () => {
    shop.owned.add('hd');
    shop.owned.add('skins');
    expect(owns('everything')).toBe(false);
    expect(bundleAdds()).toEqual(['melodies', 'slots']);
    // $3.99 for $1.98 of remaining extras saves nothing.
    expect(bundleSaving(prices, bundleAdds())).toBeNull();
    shop.owned.clear();
    expect(bundleSaving(prices, bundleAdds())).toBe(33);
  });
});

describe('builder contestants (BUG-2)', () => {
  it('keeps countries through a detour via a kind without contestants', () => {
    let d: Spec = { kind: 'battle', seed: 0, melody: 'canon', countries: ['no', 'se', 'fi'] };
    d = switchKind(d, 'escape', true);
    expect(d.countries).toBeUndefined();
    d = switchKind(d, 'battle', true);
    expect(d.countries).toEqual(['no', 'se', 'fi']);
    expect(d.colors).toBeUndefined();
    expect(contestReady(d, true)).toBe(true);
    expect(tidySpec(d).countries).toEqual(['no', 'se', 'fi']);
  });

  it('switching modes and back keeps each list', () => {
    let d: Spec = { kind: 'race', seed: 0, melody: 'canon', colors: ['red', 'blue', 'pink'] };
    d = switchKind(d, 'race', true);
    expect(d.countries?.length).toBeGreaterThanOrEqual(2);
    d = switchKind(d, 'race', false);
    expect(d.colors).toEqual(['red', 'blue', 'pink']);
  });

  it('will not start a contest with fewer than two different contestants', () => {
    const one: Spec = { kind: 'battle', seed: 0, melody: 'canon', countries: ['no'] };
    expect(contestReady(one, true)).toBe(false);
    expect(contestReady({ ...one, countries: ['no', 'no'] }, true)).toBe(false);
    expect(contestReady({ ...one, countries: [] }, true)).toBe(false);
    expect(contestReady({ kind: 'battle', seed: 0, melody: 'canon', colors: ['red'] }, false)).toBe(false);
    expect(contestReady({ kind: 'escape', seed: 0, melody: 'canon' })).toBe(true);
  });
});

describe('native bridge checks (SEC-1, BUG-6)', async () => {
  const { fromGame, isGameUrl, parseMessage, safeExternal } = await import('../mobile/src/bridge');
  const { cleanFromNative } = await import('../src/app/platform');
  const BASE = 'https://lindellrhett-gif.github.io/orbit-arena/';
  const msg = (m: object) => parseMessage(JSON.stringify(m));

  it('accepts the messages the page sends', () => {
    expect(msg({ type: 'haptic', kind: 'light' })).toEqual({ type: 'haptic', kind: 'light' });
    expect(msg({ type: 'iap-buy', id: 'hd' })).toEqual({ type: 'iap-buy', id: 'hd' });
    expect(msg({ type: 'save', key: 'orbit-arena:v1', value: '{}', rev: 5 })?.type).toBe('save');
    expect(msg({ type: 'open', url: 'https://example.com/x' })?.type).toBe('open');
    expect(msg({ type: 'file-start', id: 'abc-1', name: 'a.mp4', mime: 'video/mp4', size: 10 })?.type).toBe('file-start');
    expect(msg({ type: 'file-chunk', id: 'abc-1', seq: 0, data: 'QUJD' })?.type).toBe('file-chunk');
  });

  it('drops anything else', () => {
    expect(parseMessage('not json')).toBeNull();
    expect(msg({ type: 'haptic', kind: 'boom' })).toBeNull();
    expect(msg({ type: 'iap-buy', id: 'free-stuff' })).toBeNull();
    expect(msg({ type: 'save', key: 'other-key', value: '{}' })).toBeNull();
    expect(msg({ type: 'open', url: 'javascript:alert(1)' })).toBeNull();
    expect(msg({ type: 'open', url: 'http://example.com' })).toBeNull();
    expect(msg({ type: 'file-start', id: 'a', name: 'x', mime: 'text/html', size: 1 })).toBeNull();
    expect(msg({ type: 'file-chunk', id: 'a', seq: 0, data: '<script>' })).toBeNull();
    expect(msg({ type: 'nope' })).toBeNull();
    expect(safeExternal('https://ok.example')).toBe(true);
    expect(safeExternal('file:///etc/passwd')).toBe(false);
  });

  it('only lets the game page load in the web view and use the bridge', () => {
    expect(isGameUrl(BASE, BASE)).toBe(true);
    expect(isGameUrl(`${BASE}#x`, BASE)).toBe(true);
    expect(isGameUrl(`${BASE}?s=1`, BASE)).toBe(false);
    expect(isGameUrl('https://evil.example/', BASE)).toBe(false);
    expect(fromGame(BASE, BASE)).toBe(true);
    expect(fromGame('https://evil.example/', BASE)).toBe(false);
    expect(fromGame(undefined, BASE)).toBe(false);
  });

  it('checks what the app sends back', () => {
    expect(cleanFromNative({ type: 'iap-state', ready: true, owned: ['hd', 5], prices: { hd: '$1', x: 3 } })).toEqual({
      type: 'iap-state', ready: true, owned: ['hd'], prices: { hd: '$1' },
    });
    expect(cleanFromNative({ type: 'iap-result', id: 'hd', status: 'weird' })).toBeNull();
    expect(cleanFromNative({ type: 'file-result', id: 'a', ok: 'yes' })).toBeNull();
    expect(cleanFromNative('<img>')).toBeNull();
  });
});

describe('smaller fixes', () => {
  it('quotes country codes in the submitted YAML, so Norway stays "no" (BUG-11)', async () => {
    const { specToYaml } = await import('../src/app/submit');
    const yaml = specToYaml({ kind: 'battle', seed: 1, melody: 'canon', countries: ['no', 'se'] }, '', 'x');
    expect(yaml).toContain('countries: ["no", "se"]');
    expect(yaml).toMatch(/target_seconds: \[\d+, \d+\]/);
  });

  it('drops saved sims with damaged specs and keeps the rest (BUG-3)', () => {
    const s = decodeSave(JSON.stringify({
      sims: [
        { spec: { kind: 'battle', seed: 1, melody: 'canon', countries: ['us', 'br'] } },
        { spec: { kind: 'battle', seed: 1, melody: 'canon', countries: 'us' } },
        { spec: { kind: 'escape', seed: 1, melody: 'not-a-tune' } },
        { spec: { kind: 'escape', seed: 1, melody: 'canon', rings: '3' } },
      ],
    }));
    expect(s.sims).toHaveLength(1);
    expect(s.damaged).toBe(true);
    expect(decodeSave(JSON.stringify({ sims: [{ spec: spec(1), savedAt: 1 }] })).damaged).toBe(false);
  });
});

describe('a save the browser refuses (BUG-4)', () => {
  it('is reported and not listed as saved', async () => {
    disk.clear();
    shop.owned.clear();
    await loadStore();
    expect(saveSim(spec(1))).toBe('saved');
    const ls = globalThis.localStorage as { setItem: (k: string, v: string) => void };
    const real = ls.setItem;
    ls.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    try {
      expect(saveSim(spec(2))).toBe('failed');
      expect(store.sims.map((s) => s.spec.seed)).toEqual([1]);
    } finally {
      ls.setItem = real;
    }
  });
});
