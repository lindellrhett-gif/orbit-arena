// The page's side of in-app purchases (src/app/shop.ts), run as it runs inside the app: a fake native side records
// what the page posts and answers the way mobile/App.tsx does, through window.__orbitFromNative.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

type Sent = { type: string; id?: string };
const sent: Sent[] = [];
const win = {
  __ORBIT_NATIVE__: { saved: {}, owned: ['hd', 'not-a-product'], platform: 'android' as const },
  ReactNativeWebView: { postMessage: (data: string) => void sent.push(JSON.parse(data) as Sent) },
  __orbitFromNative: undefined as undefined | ((msg: unknown) => void),
};
const g = globalThis as Record<string, unknown>;
const before = { window: g.window, location: g.location };

let shopMod: typeof import('../src/app/shop');

/** A message from the app, exactly as App.tsx's toPage delivers it. */
const fromApp = (msg: unknown) => win.__orbitFromNative?.(msg);
const lastSent = () => sent[sent.length - 1];

beforeAll(async () => {
  g.window = win;
  g.location = { search: '' };
  vi.resetModules();
  shopMod = await import('../src/app/shop');
  shopMod.initShop();
});

afterAll(() => {
  g.window = before.window;
  g.location = before.location;
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('extras in the app', () => {
  it('starts from the purchases the app cached, dropping ids it does not sell', () => {
    expect([...shopMod.shop.owned]).toEqual(['hd']);
    expect(shopMod.has('hd')).toBe(true);
    expect(shopMod.has('skins')).toBe(false);
    expect(shopMod.STORE.name).toBe('Google Play');
  });

  it('asks the store for prices and purchases at launch', () => {
    expect(sent).toContainEqual({ type: 'iap-init' });
  });

  it("takes prices and purchases from the app's iap-state, keeping only known products", () => {
    const changes = vi.fn();
    const stop = shopMod.onShopChange(changes);
    fromApp({ type: 'iap-state', ready: true, owned: ['skins', 'bogus'], prices: { hd: '$2.99', bogus: '$0', everything: '$4.99' } });
    stop();
    expect(changes).toHaveBeenCalledTimes(1);
    expect(shopMod.shop.ready).toBe(true);
    // The store's answer replaces the boot cache: hd isn't listed any more.
    expect([...shopMod.shop.owned]).toEqual(['skins']);
    expect(shopMod.shop.prices).toEqual({ hd: '$2.99', everything: '$4.99' });
  });

  it('ignores malformed messages from the app', () => {
    const owned = [...shopMod.shop.owned];
    fromApp({ type: 'iap-state', ready: 'yes', owned: ['everything'], prices: {} });
    fromApp({ type: 'iap-state', ready: true, owned: 'everything', prices: {} });
    fromApp('<script>');
    fromApp(null);
    expect([...shopMod.shop.owned]).toEqual(owned);
  });

  it('a purchase resolves with the result for that product only', async () => {
    const result = shopMod.buy('melodies');
    expect(lastSent()).toEqual({ type: 'iap-buy', id: 'melodies' });
    // Results for another product (a late or replayed one) don't end this purchase.
    fromApp({ type: 'iap-result', id: 'hd', status: 'bought' });
    // Nor does a result with a status the page doesn't know.
    fromApp({ type: 'iap-result', id: 'melodies', status: 'free' });
    fromApp({ type: 'iap-result', id: 'melodies', status: 'pending' });
    await expect(result).resolves.toBe('pending');
  });

  it('runs one store request at a time', async () => {
    const first = shopMod.buy('slots');
    const count = sent.length;
    // A second tap (or Restore) while the first is open doesn't reach the store.
    await expect(shopMod.buy('skins')).resolves.toBe('unavailable');
    await expect(shopMod.restore()).resolves.toBe('unavailable');
    expect(sent.length).toBe(count);
    fromApp({ type: 'iap-result', id: 'slots', status: 'cancelled' });
    await expect(first).resolves.toBe('cancelled');
    // And once it's answered, the next one can start.
    const next = shopMod.restore();
    expect(lastSent()).toEqual({ type: 'iap-restore' });
    fromApp({ type: 'iap-result', id: 'restore', status: 'restored' });
    await expect(next).resolves.toBe('restored');
  });

  it('stops waiting when the app never answers, and a late answer changes nothing', async () => {
    vi.useFakeTimers();
    const result = shopMod.buy('everything');
    vi.advanceTimersByTime(5 * 60_000 + 1);
    await expect(result).resolves.toBe('unavailable');
    // The answer that finally arrives is for a purchase nobody waits on any more: it's dropped, and the next
    // purchase isn't resolved by it.
    const next = shopMod.buy('hd');
    fromApp({ type: 'iap-result', id: 'everything', status: 'bought' });
    fromApp({ type: 'iap-result', id: 'hd', status: 'failed' });
    await expect(next).resolves.toBe('failed');
  });

  it('gives Restore a shorter wait than a purchase', async () => {
    vi.useFakeTimers();
    const result = shopMod.restore();
    vi.advanceTimersByTime(90_000 + 1);
    await expect(result).resolves.toBe('unavailable');
  });

  it('Everything counts as every extra, and is never offered once all four are owned', () => {
    fromApp({ type: 'iap-state', ready: true, owned: ['everything'], prices: {} });
    for (const u of shopMod.EXTRAS) expect(shopMod.has(u)).toBe(true);
    expect(shopMod.owns('everything')).toBe(true);
    fromApp({ type: 'iap-state', ready: true, owned: ['hd', 'skins', 'melodies', 'slots'], prices: {} });
    expect(shopMod.owns('everything')).toBe(true);
    expect(shopMod.bundleAdds()).toEqual([]);
    fromApp({ type: 'iap-state', ready: true, owned: ['hd'], prices: {} });
    expect(shopMod.owns('everything')).toBe(false);
    expect(shopMod.bundleAdds()).toEqual(['skins', 'melodies', 'slots']);
    // An empty answer (a refund, another account) takes the unlocks away again.
    fromApp({ type: 'iap-state', ready: true, owned: [], prices: {} });
    expect(shopMod.has('hd')).toBe(false);
  });

  it('asks the app again for prices when Extras opens', () => {
    shopMod.refreshShop();
    expect(lastSent()).toEqual({ type: 'iap-init' });
  });
});
