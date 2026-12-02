// The iOS and Android app: the Orbit Arena game (built from the web app into one HTML file) in a full-screen WebView,
// plus the native bits the page asks for over postMessage: haptics, the share sheet, durable storage, opening links
// and in-app purchases (StoreKit on iOS, Google Play Billing on Android, both through expo-iap).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import {
  ErrorCode, endConnection, fetchProducts, finishTransaction, getAvailablePurchases, initConnection,
  purchaseErrorListener, purchaseUpdatedListener, requestPurchase, restorePurchases,
} from 'expo-iap';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import * as StoreReview from 'expo-store-review';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, Share, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { WEB_APP_HTML } from './src/webApp';

void SplashScreen.preventAutoHideAsync();

const STORE_KEYS = ['orbit-arena:v1'];
// One-time unlocks (see src/app/shop.ts). App Store and Google Play product IDs are the prefix plus the short id.
const STORE_PREFIX = 'com.rhettlindell.orbitarena.';
const PRODUCT_IDS = ['everything', 'hd', 'skins', 'melodies', 'slots'];
// What's owned, cached so unlocks show from the first frame and work offline; StoreKit refreshes it at launch.
const OWNED_KEY = 'orbit-arena:owned';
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

type Message =
  | { type: 'haptic'; kind: 'light' | 'success' | 'warning' }
  | { type: 'share'; text: string; url: string }
  | { type: 'save'; key: string; value: string }
  | { type: 'open'; url: string }
  | { type: 'file-start'; id: string; name: string; mime: string }
  | { type: 'file-chunk'; id: string; data: string }
  | { type: 'file-end'; id: string }
  | { type: 'review' }
  | { type: 'iap-init' }
  | { type: 'iap-buy'; id: string }
  | { type: 'iap-restore' }
  | { type: 'back-unhandled' };

type BuyStatus = 'bought' | 'restored' | 'cancelled' | 'pending' | 'failed';

const UTI: Record<string, string> = { 'video/mp4': 'public.mpeg-4', 'image/png': 'public.png' };

/** What a StoreKit error means for the buyer. The same error can arrive both as the rejected requestPurchase and
 * through purchaseErrorListener, so both paths use this and whichever comes first reports it. */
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
  const incoming = useRef<{ id: string; file: File; mime: string; ok: boolean } | null>(null);
  const web = useRef<WebView>(null);
  const iap = useRef({ ready: false, owned: [] as string[], prices: {} as Record<string, string>, buying: null as string | null });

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
    sendResult(id, status);
  };
  const setOwned = (owned: string[]) => {
    iap.current.owned = [...new Set(owned)];
    void AsyncStorage.setItem(OWNED_KEY, JSON.stringify(iap.current.owned)).catch(() => {});
    sendState();
  };
  /** Non-consumables the store still holds for this account (StoreKit 2 verifies them on the device; Google Play
   * lists only purchases that are paid, not pending or refunded). */
  const refreshOwned = async () => {
    const purchases = await getAvailablePurchases({ onlyIncludeActiveItemsIOS: true });
    const owned = purchases.filter((p) => p.purchaseState === 'purchased');
    // Google Play refunds a purchase that isn't acknowledged within 3 days. One that completed while the app was
    // closed (a pending payment that cleared) may only show up here, so acknowledge it now.
    for (const p of owned) {
      if (Platform.OS === 'android' && 'isAcknowledgedAndroid' in p && p.isAcknowledgedAndroid === false) {
        void finishTransaction({ purchase: p, isConsumable: false }).catch(() => {});
      }
    }
    const ids = owned.map((p) => shortId(p.productId)).filter((id): id is string => id !== null);
    // An empty answer while the cache says otherwise is more likely a store hiccup (account sync, Play services
    // restarting) than every purchase being refunded at once: keep the cache rather than lock out a buyer.
    // A refund still drops an item whenever the store lists anything else.
    if (ids.length === 0 && iap.current.owned.length > 0) {
      sendState();
      return;
    }
    setOwned(ids);
  };
  const connectStore = async () => {
    if (!iap.current.ready) {
      try {
        await initConnection();
        const products = await fetchProducts({ skus: PRODUCT_IDS.map((id) => STORE_PREFIX + id), type: 'in-app' });
        const prices: Record<string, string> = {};
        for (const p of products ?? []) {
          const id = shortId(p.id);
          if (id) prices[id] = p.displayPrice;
        }
        iap.current.prices = prices;
        iap.current.ready = Object.keys(prices).length > 0;
        await refreshOwned();
      } catch {
        // Offline or the store is unavailable: cached purchases still apply, and buying waits for next time.
      }
    }
    sendState();
  };

  /**
   * Reads what the page needs before it loads: saved values and cached purchases. Runs at launch and again when iOS
   * kills the web view's process (the page then reloads with fresh values; `gen` remounts the WebView).
   */
  const loadBoot = () =>
    AsyncStorage.multiGet([...STORE_KEYS, OWNED_KEY])
      .then((pairs) => {
        const saved: Record<string, string> = {};
        let owned: string[] = [];
        for (const [k, v] of pairs) {
          if (v === null) continue;
          if (k !== OWNED_KEY) saved[k] = v;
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
      void finishTransaction({ purchase, isConsumable: false }).catch(() => {});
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
      web.current?.injectJavaScript(
        "if (!(window.__orbitBack && window.__orbitBack())) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'back-unhandled' })); true;",
      );
      return true;
    });
    // If the App Store couldn't be reached at launch, try again whenever the app comes back to the foreground.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !iap.current.ready) void connectStore();
    });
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
    if (!PRODUCT_IDS.includes(id) || iap.current.buying) {
      sendResult(id, 'failed');
      return;
    }
    iap.current.buying = id;
    try {
      if (!iap.current.ready) await connectStore();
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
    try {
      await restorePurchases();
    } catch {
      // Fall through: the entitlements read below decides the result.
    }
    try {
      await refreshOwned();
      sendResult('restore', 'restored');
    } catch {
      sendResult('restore', 'failed');
    }
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let msg: Message;
    try {
      msg = JSON.parse(event.nativeEvent.data) as Message;
    } catch {
      return;
    }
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
        if (STORE_KEYS.includes(msg.key)) void AsyncStorage.setItem(msg.key, msg.value);
        break;
      case 'open':
        if (/^https:\/\//.test(msg.url)) void Linking.openURL(msg.url);
        break;
      case 'file-start': {
        const safe = msg.name.replace(/[^A-Za-z0-9._-]/g, '_');
        const file = new File(Paths.cache, safe);
        let ok = true;
        try {
          if (file.exists) file.delete();
          file.create();
        } catch {
          ok = false;
        }
        incoming.current = { id: msg.id, file, mime: msg.mime, ok };
        break;
      }
      case 'file-chunk': {
        const cur = incoming.current;
        if (cur?.id !== msg.id || !cur.ok) break;
        try {
          cur.file.write(msg.data, { encoding: 'base64', append: true });
        } catch {
          cur.ok = false; // Device full, say: the page hears about it at file-end.
        }
        break;
      }
      case 'file-end': {
        const done = incoming.current;
        incoming.current = null;
        // Tells the page whether the file was saved and shared (sendFile in src/app/platform.ts waits for this).
        const answer = (ok: boolean) => toPage({ type: 'file-result', id: msg.id, ok });
        if (done?.id !== msg.id || !done.ok) {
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
    const data = JSON.stringify({ saved: boot.saved, owned: boot.owned, platform: Platform.OS }).replace(/</g, '\\u003c');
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
        onLoadEnd={() => void SplashScreen.hideAsync()}
        // iOS can kill the web view's process (memory pressure, long in the background), which leaves a blank
        // screen: load the game again with what was saved. A purchase in progress still lands through StoreKit.
        onContentProcessDidTerminate={() => {
          iap.current.buying = null;
          void loadBoot();
        }}
        // Tapped links (socials, privacy) open in the browser instead of replacing the game. iOS says which loads
        // are taps; Android doesn't, so there every web page other than the game itself opens outside.
        onShouldStartLoadWithRequest={(req) => {
          const external =
            Platform.OS === 'ios' ? req.navigationType === 'click' : /^https?:/.test(req.url) && req.url !== BASE_URL;
          if (!external) return true;
          void Linking.openURL(req.url);
          return false;
        }}
        // Links with target="_blank" ask for a new window on Android.
        onOpenWindow={(e) => {
          if (/^https:\/\//.test(e.nativeEvent.targetUrl)) void Linking.openURL(e.nativeEvent.targetUrl);
        }}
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
