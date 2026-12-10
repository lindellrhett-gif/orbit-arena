// The iOS and Android app: the Orbit Arena game (built from the web app into one HTML file) in a full-screen WebView,
// plus the native bits the page asks for over postMessage: haptics, the share sheet, durable storage, opening links
// and in-app purchases (StoreKit on iOS, Google Play Billing on Android, both through expo-iap).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import {
  ErrorCode, type Purchase, endConnection, fetchProducts, finishTransaction, getAvailablePurchases, initConnection,
  purchaseErrorListener, purchaseUpdatedListener, requestPurchase, restorePurchases,
} from 'expo-iap';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import * as StoreReview from 'expo-store-review';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, Share, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  MAX_FILE_BYTES, PRODUCT_IDS, STORE_KEYS, base64Bytes, fromGame, isGameUrl, parseMessage, safeExternal,
} from './src/bridge';
import { WEB_APP_HTML } from './src/webApp';

void SplashScreen.preventAutoHideAsync();

// One-time unlocks (see src/app/shop.ts). App Store and Google Play product IDs are the prefix plus the short id.
const STORE_PREFIX = 'com.rhettlindell.orbitarena.';
// What's owned, cached so unlocks show from the first frame and work offline; StoreKit refreshes it at launch.
const OWNED_KEY = 'orbit-arena:owned';
// When the store first answered "nothing owned" while the cache still listed purchases (see refreshOwned).
const OWNED_EMPTY_KEY = 'orbit-arena:owned-empty-since';
/** How long the store must keep answering "nothing owned" before a cached purchase is dropped without a Restore. */
const EMPTY_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
/** The page gives up on a purchase after 5 minutes (src/app/shop.ts); the app stops waiting a little sooner. */
const BUY_TIMEOUT_MS = 4 * 60_000;
/** At most this often, ask the store again for prices that didn't load. */
const PRICE_RETRY_MS = 30_000;
// Phone backups (Google's Auto Backup, iCloud) copy AsyncStorage, so the purchase cache can come back on a reinstall
// or another phone, maybe signed in to another account. Neither backs up the cache folder, so a random token kept in
// both places tells a cache written by this install from a restored one, which only counts once the store agrees.
const OWNED_TOKEN_KEY = 'orbit-arena:owned-install';
const installToken = (): string => {
  const file = new File(Paths.cache, 'install-token');
  try {
    if (file.exists) return file.textSync();
  } catch {
    // Unreadable: make a new one below.
  }
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  try {
    if (!file.exists) file.create();
    file.write(token);
  } catch {
    // The cache counts as restored at the next launch, which is safe.
  }
  return token;
};
// Pages load as if from the website, so share links and the privacy page resolve to the live site.
const BASE_URL = 'https://lindellrhett-gif.github.io/orbit-arena/';
const BG = '#07080e';
// When the rating prompt was last asked for. Apple and Google also cap how often the prompt really shows.
const REVIEW_KEY = 'orbit-arena:review-asked';
const REVIEW_EVERY_MS = 120 * 24 * 60 * 60 * 1000;

// Asks Apple or Google to show their rating prompt, at most every 120 days. The page asks at good moments.
async function askForReview() {
  try {
    const last = Number(await AsyncStorage.getItem(REVIEW_KEY)) || 0;
    if (Date.now() - last < REVIEW_EVERY_MS) return;
    if (!(await StoreReview.hasAction())) return;
    await AsyncStorage.setItem(REVIEW_KEY, String(Date.now()));
    await StoreReview.requestReview();
  } catch {
    // No prompt is fine.
  }
}

type BuyStatus = 'bought' | 'restored' | 'cancelled' | 'pending' | 'failed' | 'unknown';

/**
 * Exports go to their own cache folder under names the app picks. Files older than an hour are removed (the share
 * sheet has long finished with them), and only the newest few are kept.
 */
const exportsDir = () => new Directory(Paths.cache, 'exports');
const pruneExports = (keep = 2) => {
  try {
    const dir = exportsDir();
    if (!dir.exists) return;
    const files = dir.list().filter((f): f is File => f instanceof File);
    files.sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
    const now = Date.now();
    files.forEach((f, i) => {
      if (i >= keep || now - (f.modificationTime ?? 0) > 60 * 60_000) f.delete();
    });
  } catch {
    // The system clears the cache folder itself when space runs low.
  }
};

const UTI: Record<string, string> = { 'video/mp4': 'public.mpeg-4', 'image/png': 'public.png' };

/** What a StoreKit error means for the buyer. The same error can arrive both as the rejected requestPurchase and
 * through purchaseErrorListener, so both paths use this and whichever comes first reports it. */
const EXTRAS = PRODUCT_IDS.filter((id) => id !== 'everything');
/** Whether `owned` already gives everything product `id` unlocks. */
const alreadyHas = (owned: string[], id: string): boolean =>
  owned.includes(id) || owned.includes('everything') || (id === 'everything' && EXTRAS.every((e) => owned.includes(e)));

const statusFor = (error: unknown): BuyStatus => {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === ErrorCode.UserCancelled) return 'cancelled';
  if (code === ErrorCode.DeferredPayment || code === ErrorCode.Pending) return 'pending';
  return 'failed';
};

type Boot = { saved: Record<string, string>; owned: string[]; gen: number };

const shortId = (sku: string): string | null => {
  const id = sku.startsWith(STORE_PREFIX) ? sku.slice(STORE_PREFIX.length) : '';
  return PRODUCT_IDS.includes(id) ? id : null;
};

export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  // Exported videos arrive from the page in base64 chunks, are written to the cache, then shared.
  const incoming = useRef<{ id: string; file: File; mime: string; ok: boolean; size: number; bytes: number; seq: number } | null>(null);
  /** The page is loaded and answering (false while the web view is (re)loading or after its renderer died). */
  const pageAlive = useRef(false);
  const web = useRef<WebView>(null);
  const iap = useRef({
    ready: false, owned: [] as string[], prices: {} as Record<string, string>, buying: null as string | null,
    /** The cached purchases were written by this install, not restored from a backup. */
    verified: true,
    /** Connected to the store, and every product has a price. */
    connected: false,
    complete: false,
    lastFetch: 0,
    /** Stops waiting for the purchase in progress (see BUY_TIMEOUT_MS). */
    buyTimer: null as ReturnType<typeof setTimeout> | null,
    /** Android purchases still to acknowledge, retried until Google Play confirms. */
    unacked: new Map<string, { purchase: Purchase; tries: number }>(),
  });
  const token = useMemo(installToken, []);

  /** Delivers a message to the page (see onNative in src/app/platform.ts). */
  const toPage = (msg: object) => {
    web.current?.injectJavaScript(`window.__orbitFromNative && window.__orbitFromNative(${JSON.stringify(msg)}); true;`);
  };
  const sendState = () => {
    const { ready, owned, prices } = iap.current;
    toPage({ type: 'iap-state', ready, owned, prices });
  };
  const sendResult = (id: string, status: BuyStatus) => toPage({ type: 'iap-result', id, status });
  /** Ends the purchase in progress (if it is still `id`) and tells the page how it went. */
  const settle = (id: string, status: BuyStatus) => {
    if (iap.current.buying !== id) return;
    iap.current.buying = null;
    if (iap.current.buyTimer) clearTimeout(iap.current.buyTimer);
    iap.current.buyTimer = null;
    sendResult(id, status);
  };
  const setOwned = (owned: string[]) => {
    iap.current.owned = [...new Set(owned)];
    iap.current.verified = true;
    void AsyncStorage.multiSet([[OWNED_KEY, JSON.stringify(iap.current.owned)], [OWNED_TOKEN_KEY, token]]).catch(() => {});
    sendState();
  };
  /**
   * Google Play refunds a purchase that isn't acknowledged within 3 days, so every completed one is acknowledged, and
   * a failed attempt is tried again with growing pauses (and again on every return to the foreground).
   */
  const acknowledge = (purchase: Purchase) => {
    const key = purchase.purchaseToken ?? purchase.id ?? purchase.productId;
    const entry = iap.current.unacked.get(key) ?? { purchase, tries: 0 };
    iap.current.unacked.set(key, entry);
    finishTransaction({ purchase, isConsumable: false }).then(
      () => iap.current.unacked.delete(key),
      () => {
        entry.tries++;
        if (entry.tries < 6) setTimeout(() => iap.current.unacked.has(key) && acknowledge(entry.purchase), 2000 * 4 ** (entry.tries - 1));
      },
    );
  };

  /**
   * Non-consumables the store still holds for this account (StoreKit 2 verifies them on the device; Google Play
   * lists only purchases that are paid, not pending or refunded). `authoritative` is for an explicit Restore that
   * reached the store: then its answer, even "nothing", replaces the cache.
   */
  const refreshOwned = async (authoritative = false) => {
    const purchases = await getAvailablePurchases({ onlyIncludeActiveItemsIOS: true });
    const owned = purchases.filter((p) => p.purchaseState === 'purchased');
    // A purchase that completed while the app was closed (a pending payment that cleared) may only show up here.
    for (const p of owned) {
      if (Platform.OS === 'android' && 'isAcknowledgedAndroid' in p && p.isAcknowledgedAndroid === false) acknowledge(p);
    }
    const ids = owned.map((p) => shortId(p.productId)).filter((id): id is string => id !== null);
    if (ids.length === 0 && iap.current.owned.length > 0 && iap.current.verified && !authoritative) {
      // An empty answer while the cache says otherwise is more likely a store hiccup (account sync, Play services
      // restarting) than every purchase being refunded at once, so the cache stays for a few days. If the store
      // keeps saying "nothing" that long (a refund, another account), the cache goes. Restore decides at once.
      const since = Number(await AsyncStorage.getItem(OWNED_EMPTY_KEY).catch(() => null)) || 0;
      if (!since) void AsyncStorage.setItem(OWNED_EMPTY_KEY, String(Date.now())).catch(() => {});
      if (!since || Date.now() - since < EMPTY_GRACE_MS) {
        sendState();
        return;
      }
    }
    void AsyncStorage.removeItem(OWNED_EMPTY_KEY).catch(() => {});
    setOwned(ids);
  };
  /** Prices for every product; a partial answer is asked for again (at most every PRICE_RETRY_MS). */
  const loadPrices = async () => {
    if (iap.current.complete || Date.now() - iap.current.lastFetch < PRICE_RETRY_MS) return;
    iap.current.lastFetch = Date.now();
    const products = await fetchProducts({ skus: PRODUCT_IDS.map((id) => STORE_PREFIX + id), type: 'in-app' });
    const prices: Record<string, string> = { ...iap.current.prices };
    for (const p of products ?? []) {
      const id = shortId(p.id);
      if (id && typeof p.displayPrice === 'string') prices[id] = p.displayPrice;
    }
    iap.current.prices = prices;
    iap.current.ready = Object.keys(prices).length > 0;
    iap.current.complete = PRODUCT_IDS.every((id) => prices[id]);
  };
  /** Connects if needed, fills in missing prices, and reads what's owned again. Runs at launch, when Extras opens and
   * whenever the app returns to the foreground, so a missed acknowledgement or a cleared payment is picked up. */
  const connectStore = async () => {
    try {
      if (!iap.current.connected) {
        await initConnection();
        iap.current.connected = true;
      }
      await loadPrices().catch(() => {});
      // Also finds Android purchases whose acknowledgement failed earlier, and acknowledges them again.
      await refreshOwned();
    } catch {
      // Offline or the store is unavailable: cached purchases still apply, and buying waits for next time.
      iap.current.connected = false;
    }
    sendState();
  };

  /**
   * Reads what the page needs before it loads: saved values and cached purchases. Runs at launch and again when iOS
   * kills the web view's process (the page then reloads with fresh values; `gen` remounts the WebView).
   */
  const loadBoot = () =>
    AsyncStorage.multiGet([...STORE_KEYS, OWNED_KEY, OWNED_TOKEN_KEY])
      .then((pairs) => {
        const saved: Record<string, string> = {};
        let owned: string[] = [];
        for (const [k, v] of pairs) {
          if (v === null) continue;
          // Caches from before the token existed were written on this phone, so they still count.
          if (k === OWNED_TOKEN_KEY) iap.current.verified = v === token;
          else if (k !== OWNED_KEY) saved[k] = v;
          else {
            try {
              owned = (JSON.parse(v) as string[]).filter((id) => PRODUCT_IDS.includes(id));
            } catch {
              owned = [];
            }
          }
        }
        // StoreKit may already have replayed a purchase while storage was being read: keep it.
        iap.current.owned = [...new Set([...owned, ...iap.current.owned])];
        setBoot((prev) => ({ saved, owned: iap.current.owned, gen: (prev?.gen ?? 0) + 1 }));
      })
      .catch(() => setBoot((prev) => ({ saved: {}, owned: iap.current.owned, gen: (prev?.gen ?? 0) + 1 })));

  useEffect(() => {
    // Play bounce notes even with the silent switch on, mixed with any music the user is playing.
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
    void loadBoot();

    // Purchases, including ones approved later through Ask to Buy (StoreKit replays unfinished ones at launch).
    const bought = purchaseUpdatedListener((purchase) => {
      const id = shortId(purchase.productId);
      if (!id) return;
      if (purchase.purchaseState === 'pending') {
        // Waiting for approval (Ask to Buy): this purchase is no longer in progress; it arrives later as purchased.
        settle(id, 'pending');
        return;
      }
      // Only a completed purchase unlocks anything.
      if (purchase.purchaseState !== 'purchased') return;
      // Purchases arriving here can be late (after the page stopped waiting), replayed or repeated: adding an id
      // that's already owned changes nothing.
      acknowledge(purchase);
      setOwned([...iap.current.owned, id]);
      settle(id, 'bought');
    });
    const failed = purchaseErrorListener((error) => {
      const id = iap.current.buying;
      if (id) settle(id, statusFor(error));
    });
    // Android's back button closes the page's top screen first (window.__orbitBack in src/main.ts); with nothing
    // open the page answers back-unhandled and the app closes as usual.
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      // A page that isn't running can't answer: let Android handle Back as usual.
      if (!pageAlive.current) return false;
      web.current?.injectJavaScript(
        "if (!(window.__orbitBack && window.__orbitBack())) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'back-unhandled' })); true;",
      );
      return true;
    });
    // If the App Store couldn't be reached at launch, try again whenever the app comes back to the foreground.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void connectStore();
    });
    pruneExports(0);
    return () => {
      bought.remove();
      failed.remove();
      foreground.remove();
      back.remove();
      void endConnection().catch(() => {});
    };
  }, []);

  const buy = async (id: string) => {
    // The page waits for an answer to every request, so never return without one.
    // Never start a purchase that would add nothing, e.g. Everything when all four extras were bought one by one.
    if (!PRODUCT_IDS.includes(id) || iap.current.buying || alreadyHas(iap.current.owned, id)) {
      sendResult(id, 'failed');
      return;
    }
    iap.current.buying = id;
    // If the store never answers, stop waiting (so another purchase can start) and tell the page the outcome is
    // unknown. A purchase that completes later still unlocks through purchaseUpdatedListener.
    iap.current.buyTimer = setTimeout(() => {
      void refreshOwned().catch(() => {});
      settle(id, 'unknown');
    }, BUY_TIMEOUT_MS);
    try {
      // Catch up with the store first, so an earlier purchase that went through isn't bought twice.
      await connectStore();
      if (alreadyHas(iap.current.owned, id)) {
        settle(id, 'bought');
        return;
      }
      // The outcome arrives through the listeners above.
      const sku = STORE_PREFIX + id;
      await requestPurchase({ request: { apple: { sku }, google: { skus: [sku] } }, type: 'in-app' });
    } catch (error) {
      settle(id, statusFor(error));
    }
  };

  /**
   * StoreKit 2 already keeps non-consumables on the device (Transaction.currentEntitlements), so restoring is
   * mostly reading them again. AppStore.sync() (restorePurchases) is only a best-effort extra: it asks for the
   * Apple ID and often fails in TestFlight or when the sign-in sheet is dismissed, and that must not hide
   * purchases StoreKit already holds.
   */
  const restore = async () => {
    if (!iap.current.ready) await connectStore();
    let synced = false;
    try {
      await restorePurchases();
      synced = true;
    } catch {
      // Fall through: the entitlements read below decides the result.
    }
    try {
      await refreshOwned(synced);
      sendResult('restore', 'restored');
    } catch {
      sendResult('restore', 'failed');
    }
  };

  /** The one way the app opens anything outside: https links only, in the system browser. */
  const openOutside = (url: string) => {
    if (safeExternal(url)) void Linking.openURL(url).catch(() => {});
  };

  const onMessage = (event: WebViewMessageEvent) => {
    // Only the game page itself may use the bridge, and only with messages that check out field by field.
    const { url, isTopFrame } = event.nativeEvent as { url?: string; isTopFrame?: boolean };
    if (isTopFrame === false || !fromGame(url, BASE_URL)) return;
    const msg = parseMessage(event.nativeEvent.data);
    if (!msg) return;
    switch (msg.type) {
      case 'haptic':
        if (msg.kind === 'light') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        else {
          void Haptics.notificationAsync(
            msg.kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
          );
        }
        break;
      case 'share':
        void Share.share({ message: `${msg.text} ${msg.url}` }).catch(() => {});
        break;
      case 'save':
        // The page hears back, so a save that didn't reach the device's storage isn't shown as saved.
        AsyncStorage.setItem(msg.key, msg.value).then(
          () => toPage({ type: 'save-result', key: msg.key, rev: msg.rev, ok: true }),
          () => toPage({ type: 'save-result', key: msg.key, rev: msg.rev, ok: false }),
        );
        break;
      case 'open':
        openOutside(msg.url);
        break;
      case 'file-start': {
        // One export at a time: a new one replaces an unfinished one, whose file is removed.
        const old = incoming.current;
        if (old) {
          try {
            if (old.file.exists) old.file.delete();
          } catch {}
          toPage({ type: 'file-result', id: old.id, ok: false });
        }
        pruneExports();
        const ext = msg.mime === 'video/mp4' ? 'mp4' : 'png';
        const base = msg.name.replace(/\.[A-Za-z0-9]+$/, '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'orbit-arena';
        let ok = true;
        let file: File;
        try {
          const dir = exportsDir();
          if (!dir.exists) dir.create({ intermediates: true });
          file = new File(dir, `${base}-${Date.now().toString(36)}.${ext}`);
          file.create();
        } catch {
          ok = false;
          file = new File(Paths.cache, 'unused');
        }
        incoming.current = { id: msg.id, file, mime: msg.mime, ok, size: msg.size, bytes: 0, seq: 0 };
        break;
      }
      case 'file-chunk': {
        const cur = incoming.current;
        if (cur?.id !== msg.id || !cur.ok) break;
        // Chunks must arrive in order and add up to no more than the size announced at the start.
        cur.bytes += base64Bytes(msg.data);
        if (msg.seq !== cur.seq++ || cur.bytes > cur.size || cur.bytes > MAX_FILE_BYTES) {
          cur.ok = false;
          break;
        }
        try {
          cur.file.write(msg.data, { encoding: 'base64', append: true });
        } catch {
          cur.ok = false; // Device full, say: the page hears about it at file-end.
        }
        break;
      }
      case 'file-end': {
        const done = incoming.current;
        // Tells the page whether the file was saved and shared (sendFile in src/app/platform.ts waits for this).
        const answer = (ok: boolean) => toPage({ type: 'file-result', id: msg.id, ok });
        if (done?.id !== msg.id) {
          answer(false);
          break;
        }
        incoming.current = null;
        if (!done.ok || done.seq !== msg.chunks || done.bytes !== done.size) {
          try {
            if (done.file.exists) done.file.delete();
          } catch {}
          answer(false);
          break;
        }
        Sharing.shareAsync(done.file.uri, { mimeType: done.mime, UTI: UTI[done.mime] }).then(
          () => answer(true),
          () => answer(false),
        );
        break;
      }
      case 'iap-init':
        void connectStore();
        break;
      case 'iap-buy':
        void buy(msg.id);
        break;
      case 'iap-restore':
        void restore();
        break;
      case 'review':
        void askForReview();
        break;
      case 'back-unhandled':
        BackHandler.exitApp();
        break;
    }
  };

  // The page decides at startup whether it runs in the app (src/app/platform.ts), so the boot values go into the
  // HTML itself as its first script. injectedJavaScriptBeforeContentLoaded sometimes ran too late on Android cold
  // starts, and the game then booted as the website (no store, no saved progress). `<` is escaped so a saved value
  // can't close the script tag.
  const html = useMemo(() => {
    if (!boot) return '';
    // iPadOS 26 and later can run apps in windows with the close/minimize buttons over the top-left corner.
    const windowButtons = Platform.OS === 'ios' && Platform.isPad && parseInt(String(Platform.Version), 10) >= 26;
    const data = JSON.stringify({ saved: boot.saved, owned: boot.owned, platform: Platform.OS, windowButtons })
      .replace(/</g, '\\u003c');
    // A function replacer, so `$&` or `$'` inside a saved value isn't read as a replacement pattern.
    return WEB_APP_HTML.replace('<head>', () => `<head><script>window.__ORBIT_NATIVE__ = ${data};</script>`);
  }, [boot]);

  if (!boot) return <View style={styles.root} />;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <WebView
        key={boot.gen}
        ref={web}
        style={styles.web}
        source={{ html, baseUrl: BASE_URL }}
        originWhitelist={['*']}
        onMessage={onMessage}
        onLoadStart={() => (pageAlive.current = false)}
        onLoadEnd={() => {
          pageAlive.current = true;
          void SplashScreen.hideAsync();
        }}
        // iOS can kill the web view's process (memory pressure, long in the background), which leaves a blank
        // screen: load the game again with what was saved. A purchase in progress still lands through StoreKit.
        onContentProcessDidTerminate={() => {
          pageAlive.current = false;
          // The reloaded page isn't waiting for the old purchase; its result still arrives through iap-state.
          settle(iap.current.buying ?? '', 'unknown');
          void loadBoot();
        }}
        // Android can reclaim the web view's renderer while the app keeps running, which would leave a blank game:
        // load it again with what was saved, the same way.
        onRenderProcessGone={() => {
          pageAlive.current = false;
          settle(iap.current.buying ?? '', 'unknown');
          void loadBoot();
        }}
        // The web view only ever shows the game. Any other page (a tapped social or privacy link) opens in the
        // browser if it's https, and anything else is blocked.
        onShouldStartLoadWithRequest={(req) => {
          if (isGameUrl(req.url, BASE_URL)) return true;
          openOutside(req.url);
          return false;
        }}
        // Links with target="_blank" ask for a new window on Android.
        onOpenWindow={(e) => openOutside(e.nativeEvent.targetUrl)}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        bounces={false}
        scrollEnabled={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        allowsBackForwardNavigationGestures={false}
        // Not textInteractionEnabled={false}: on iOS that also stops text fields (country search, the Submit
        // nickname) from taking focus, so nothing could be typed. The page's CSS already turns off text selection.
        webviewDebuggingEnabled={__DEV__}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
});
