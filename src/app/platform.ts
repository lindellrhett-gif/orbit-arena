// Native extras when running inside the iOS or Android app (an Expo app that shows this page in a WebView), web fallbacks
// otherwise. The app talks to the native side with postMessage; see mobile/App.tsx for the other end.

type NativeMessage =
  | { type: 'haptic'; kind: 'light' | 'success' | 'warning' }
  | { type: 'share'; text: string; url: string }
  | { type: 'save'; key: string; value: string }
  | { type: 'open'; url: string }
  | { type: 'file-start'; id: string; name: string; mime: string }
  | { type: 'file-chunk'; id: string; data: string }
  | { type: 'file-end'; id: string }
  | { type: 'iap-init' }
  | { type: 'iap-buy'; id: string }
  | { type: 'iap-restore' }
  | { type: 'review' };

/** Messages from the native side (in-app purchases). */
export type FromNative =
  | { type: 'iap-state'; ready: boolean; owned: string[]; prices: Record<string, string> }
  | { type: 'iap-result'; id: string; status: 'bought' | 'restored' | 'cancelled' | 'pending' | 'failed'; message?: string }
  | { type: 'file-result'; id: string; ok: boolean };

type NativeWindow = Window & {
  ReactNativeWebView?: { postMessage(data: string): void };
  /** Set by the native app before the page loads: saved values from durable storage, and purchases it knows of. */
  __ORBIT_NATIVE__?: { saved: Record<string, string>; owned?: string[]; platform?: 'ios' | 'android' };
  /** Called by the native app (through injectJavaScript) to deliver a message. */
  __orbitFromNative?: (msg: FromNative) => void;
};

const w = (typeof window === 'undefined' ? {} : window) as NativeWindow;
export const isNative = Boolean(w.__ORBIT_NATIVE__);
/** Which app the page runs in (older iOS builds didn't say, so iOS is the default), or null on the web. */
export const nativePlatform: 'ios' | 'android' | null = isNative ? (w.__ORBIT_NATIVE__?.platform ?? 'ios') : null;

function post(msg: NativeMessage): void {
  w.ReactNativeWebView?.postMessage(JSON.stringify(msg));
}

/** Purchases the native app had cached at launch, so unlocks work from the first frame and offline. */
export const bootOwned: string[] = w.__ORBIT_NATIVE__?.owned ?? [];

export function postNative(msg: Extract<NativeMessage, { type: `iap-${string}` }>): void {
  if (isNative) post(msg);
}

const handlers = new Set<(msg: FromNative) => void>();

/** Listens for messages from the native app (purchases in shop.ts, file results here). */
export function onNative(handler: (msg: FromNative) => void): void {
  handlers.add(handler);
  w.__orbitFromNative = (msg) => handlers.forEach((h) => h(msg));
}

export function tapHaptic(): void {
  if (isNative) post({ type: 'haptic', kind: 'light' });
}

/** A good moment to ask for a rating (the app decides whether to, and Apple or Google whether to show it). */
export function askForReview(): void {
  if (isNative) post({ type: 'review' });
}

export function resultHaptic(won: boolean): void {
  if (isNative) post({ type: 'haptic', kind: won ? 'success' : 'warning' });
}

/** Opens the share sheet. Returns 'shared', 'copied' or 'failed'. */
export async function shareLink(text: string, url: string): Promise<'shared' | 'copied' | 'failed'> {
  if (isNative) {
    post({ type: 'share', text, url });
    return 'shared';
  }
  try {
    if (navigator.share) {
      await navigator.share({ text, url });
      return 'shared';
    }
  } catch (err) {
    // The user closing the sheet counts as done, not as an error.
    if ((err as Error)?.name === 'AbortError') return 'shared';
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}

export async function loadValue(key: string): Promise<string | null> {
  const saved = w.__ORBIT_NATIVE__?.saved[key];
  if (saved) return saved;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveValue(key: string, value: string): void {
  if (isNative) post({ type: 'save', key, value });
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage blocked: the app still works, it just won't remember.
  }
}

export function openExternal(url: string): void {
  if (isNative) post({ type: 'open', url });
  else window.open(url, '_blank', 'noopener');
}

/** Bytes per message; a multiple of 3 so the base64 pieces join into one valid string. */
const FILE_CHUNK = 3 * 170_000;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** How long to wait for the app's answer; the share sheet can stay open a while. No answer counts as shared. */
const FILE_TIMEOUT_MS = 5 * 60_000;
const fileWaits = new Map<string, (ok: boolean) => void>();
let listeningForFiles = false;

/**
 * Sends a file (a recorded video or a picture) to the app, which saves it and opens the share sheet. Resolves
 * false when the app couldn't write or share it.
 */
export async function sendFile(blob: Blob, name: string): Promise<boolean> {
  if (!listeningForFiles) {
    listeningForFiles = true;
    onNative((msg) => msg.type === 'file-result' && fileWaits.get(msg.id)?.(msg.ok));
  }
  const id = `${Date.now()}`;
  const answer = new Promise<boolean>((done) => {
    const timer = setTimeout(() => finish(true), FILE_TIMEOUT_MS);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      fileWaits.delete(id);
      done(ok);
    };
    fileWaits.set(id, finish);
  });
  post({ type: 'file-start', id, name, mime: blob.type });
  for (let off = 0; off < blob.size; off += FILE_CHUNK) {
    const buf = new Uint8Array(await blob.slice(off, off + FILE_CHUNK).arrayBuffer());
    post({ type: 'file-chunk', id, data: toBase64(buf) });
  }
  post({ type: 'file-end', id });
  return answer;
}
