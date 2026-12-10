// Native extras when running inside the iOS or Android app (an Expo app that shows this page in a WebView), web fallbacks
// otherwise. The app talks to the native side with postMessage; see mobile/App.tsx for the other end.

type NativeMessage =
  | { type: 'haptic'; kind: 'light' | 'success' | 'warning' }
  | { type: 'share'; text: string; url: string }
  | { type: 'save'; key: string; value: string; rev?: number }
  | { type: 'open'; url: string }
  | { type: 'file-start'; id: string; name: string; mime: string; size: number }
  | { type: 'file-chunk'; id: string; seq: number; data: string }
  | { type: 'file-end'; id: string; chunks: number }
  | { type: 'iap-init' }
  | { type: 'iap-buy'; id: string }
  | { type: 'iap-restore' }
  | { type: 'review' };

/** Messages from the native side (in-app purchases). */
export type FromNative =
  | { type: 'iap-state'; ready: boolean; owned: string[]; prices: Record<string, string> }
  | { type: 'iap-result'; id: string; status: NativeBuyStatus }
  | { type: 'file-result'; id: string; ok: boolean }
  | { type: 'save-result'; key: string; rev?: number; ok: boolean };

const BUY_STATUSES = ['bought', 'restored', 'cancelled', 'pending', 'failed', 'unknown'] as const;
type NativeBuyStatus = (typeof BUY_STATUSES)[number];

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Checks a message from the app field by field (it arrives as plain JavaScript), or returns null. */
export function cleanFromNative(raw: unknown): FromNative | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'iap-state': {
      if (typeof m.ready !== 'boolean' || !Array.isArray(m.owned) || typeof m.prices !== 'object' || m.prices === null) return null;
      const owned = m.owned.filter((id): id is string => isStr(id, 20)).slice(0, 10);
      const prices = Object.fromEntries(
        Object.entries(m.prices as Record<string, unknown>).filter((e): e is [string, string] => isStr(e[0], 20) && isStr(e[1], 32)).slice(0, 10),
      );
      return { type: 'iap-state', ready: m.ready, owned, prices };
    }
    case 'iap-result':
      return isStr(m.id, 20) && BUY_STATUSES.includes(m.status as NativeBuyStatus)
        ? { type: 'iap-result', id: m.id, status: m.status as NativeBuyStatus }
        : null;
    case 'file-result':
      return isStr(m.id, 40) && typeof m.ok === 'boolean' ? { type: 'file-result', id: m.id, ok: m.ok } : null;
    case 'save-result':
      return isStr(m.key, 100) && typeof m.ok === 'boolean'
        ? { type: 'save-result', key: m.key, ok: m.ok, rev: typeof m.rev === 'number' ? m.rev : undefined }
        : null;
    default:
      return null;
  }
}

type NativeWindow = Window & {
  ReactNativeWebView?: { postMessage(data: string): void };
  /** Set by the native app before the page loads: saved values from durable storage, and purchases it knows of. */
  __ORBIT_NATIVE__?: {
    saved: Record<string, string>;
    owned?: string[];
    platform?: 'ios' | 'android';
    /** An iPad on iPadOS 26+, where a windowed app has window buttons over its top-left corner. */
    windowButtons?: boolean;
  };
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
/** See `__ORBIT_NATIVE__.windowButtons`. */
export const hasWindowButtons = Boolean(w.__ORBIT_NATIVE__?.windowButtons);

export function postNative(msg: Extract<NativeMessage, { type: `iap-${string}` }>): void {
  if (isNative) post(msg);
}

const handlers = new Set<(msg: FromNative) => void>();

/** Listens for messages from the native app (purchases in shop.ts, file results here). */
export function onNative(handler: (msg: FromNative) => void): void {
  handlers.add(handler);
  w.__orbitFromNative = (raw) => {
    const msg = cleanFromNative(raw);
    if (msg) handlers.forEach((h) => h(msg));
  };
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

/** The copy the app read from its durable storage at launch (null on the web). */
export function nativeSaved(key: string): string | null {
  const v = w.__ORBIT_NATIVE__?.saved?.[key];
  return typeof v === 'string' && v ? v : null;
}

export async function loadValue(key: string): Promise<string | null> {
  return nativeSaved(key) ?? readLocal(key);
}

/** The browser's copy only (never the app's boot copy), so a tab can see what another tab saved since it opened. */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Returns false when the browser refused to store it (private mode, storage blocked or full). */
export function saveValue(key: string, value: string, rev?: number): boolean {
  if (isNative) post({ type: 'save', key, value, rev });
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // The app still works, it just won't remember.
    return false;
  }
}

export function openExternal(url: string): void {
  if (!/^https:\/\//.test(url)) return;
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

/** How long to wait for the app's answer; the share sheet can stay open a while. */
const FILE_TIMEOUT_MS = 5 * 60_000;
const fileWaits = new Map<string, (ok: boolean | null) => void>();
let listeningForFiles = false;
/** One transfer at a time: the next waits for the previous one's answer. */
let fileQueue: Promise<unknown> = Promise.resolve();
let fileIds = 0;

/**
 * Sends a file (a recorded video or a picture) to the app, which saves it and opens the share sheet. Resolves true
 * when the app confirmed it, false when it couldn't write or share it, and null when no answer came (unknown).
 */
export function sendFile(blob: Blob, name: string): Promise<boolean | null> {
  const run = fileQueue.then(() => transfer(blob, name));
  fileQueue = run.catch(() => null);
  return run;
}

async function transfer(blob: Blob, name: string): Promise<boolean | null> {
  if (!listeningForFiles) {
    listeningForFiles = true;
    onNative((msg) => msg.type === 'file-result' && fileWaits.get(msg.id)?.(msg.ok));
  }
  const id = `${Date.now().toString(36)}-${fileIds++}`;
  const answer = new Promise<boolean | null>((done) => {
    const timer = setTimeout(() => finish(null), FILE_TIMEOUT_MS);
    const finish = (ok: boolean | null) => {
      clearTimeout(timer);
      fileWaits.delete(id);
      done(ok);
    };
    fileWaits.set(id, finish);
  });
  post({ type: 'file-start', id, name, mime: blob.type, size: blob.size });
  let seq = 0;
  for (let off = 0; off < blob.size; off += FILE_CHUNK) {
    const buf = new Uint8Array(await blob.slice(off, off + FILE_CHUNK).arrayBuffer());
    post({ type: 'file-chunk', id, seq: seq++, data: toBase64(buf) });
  }
  post({ type: 'file-end', id, chunks: seq });
  return answer;
}

const saveFailed = new Set<() => void>();
/** Runs when the app reports that a save didn't reach its storage (device full, say). */
export function onSaveFailed(fn: () => void): void {
  if (saveFailed.size === 0) {
    onNative((msg) => {
      if (msg.type === 'save-result' && !msg.ok) saveFailed.forEach((f) => f());
    });
  }
  saveFailed.add(fn);
}
