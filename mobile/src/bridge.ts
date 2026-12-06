// Checks for everything that crosses between the game page and the app. Pure functions with no React Native imports,
// so the web tests (tests/bridge.test.ts) can run them too.

export const PRODUCT_IDS = ['everything', 'hd', 'skins', 'melodies', 'slots'];
export const STORE_KEYS = ['orbit-arena:v1', 'orbit-arena:v1:backup'];
export const FILE_TYPES = ['video/mp4', 'image/png'];

/** A whole export may be at most this big (a 1080p clip of the longest sim is well under it). */
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
/** One base64 chunk from the page (src/app/platform.ts sends 510,000 bytes, which is 680,000 characters). */
const MAX_CHUNK_CHARS = 1_000_000;
/** A saved game; the page keeps its save far smaller than this. */
const MAX_SAVE_CHARS = 4 * 1024 * 1024;

export type Message =
  | { type: 'haptic'; kind: 'light' | 'success' | 'warning' }
  | { type: 'share'; text: string; url: string }
  | { type: 'save'; key: string; value: string; rev?: number }
  | { type: 'open'; url: string }
  | { type: 'file-start'; id: string; name: string; mime: string; size: number }
  | { type: 'file-chunk'; id: string; seq: number; data: string }
  | { type: 'file-end'; id: string; chunks: number }
  | { type: 'review' }
  | { type: 'iap-init' }
  | { type: 'iap-buy'; id: string }
  | { type: 'iap-restore' }
  | { type: 'back-unhandled' };

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const int = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** An https link the app may hand to the system browser. */
export function safeExternal(url: unknown): url is string {
  if (!str(url, 2048)) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Reads one message from the page, checking every field, or returns null. Anything that isn't exactly one of the
 * messages above (wrong type, unknown product, oversized text) is dropped.
 */
export function parseMessage(data: unknown): Message | null {
  if (!str(data, MAX_SAVE_CHARS + 1000)) return null;
  let m: Record<string, unknown>;
  try {
    const v = JSON.parse(data) as unknown;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    m = v as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (m.type) {
    case 'haptic':
      return m.kind === 'light' || m.kind === 'success' || m.kind === 'warning' ? { type: 'haptic', kind: m.kind } : null;
    case 'share':
      return str(m.text, 2000) && safeExternal(m.url) ? { type: 'share', text: m.text, url: m.url } : null;
    case 'save':
      if (!str(m.key, 100) || !STORE_KEYS.includes(m.key) || !str(m.value, MAX_SAVE_CHARS)) return null;
      return { type: 'save', key: m.key, value: m.value, rev: int(m.rev, Number.MAX_SAFE_INTEGER) ? m.rev : undefined };
    case 'open':
      return safeExternal(m.url) ? { type: 'open', url: m.url } : null;
    case 'file-start':
      if (!str(m.id, 40) || !ID.test(m.id) || !str(m.name, 120) || !str(m.mime, 40) || !FILE_TYPES.includes(m.mime)) return null;
      if (!int(m.size, MAX_FILE_BYTES)) return null;
      return { type: 'file-start', id: m.id, name: m.name, mime: m.mime, size: m.size };
    case 'file-chunk':
      if (!str(m.id, 40) || !int(m.seq, 100_000) || !str(m.data, MAX_CHUNK_CHARS) || !BASE64.test(m.data)) return null;
      return { type: 'file-chunk', id: m.id, seq: m.seq, data: m.data };
    case 'file-end':
      return str(m.id, 40) && int(m.chunks, 100_000) ? { type: 'file-end', id: m.id, chunks: m.chunks } : null;
    case 'iap-buy':
      return str(m.id, 20) && PRODUCT_IDS.includes(m.id) ? { type: 'iap-buy', id: m.id } : null;
    case 'review':
    case 'iap-init':
    case 'iap-restore':
    case 'back-unhandled':
      return { type: m.type };
    default:
      return null;
  }
}

/** Bytes in a base64 string. */
export const base64Bytes = (data: string): number =>
  Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);

/**
 * Whether the web view may load `url` itself: only the game page (the app's own HTML, served as if from `base`) and
 * blank frames. Everything else is either opened in the browser (https) or blocked.
 */
export function isGameUrl(url: string, base: string): boolean {
  if (url === 'about:blank' || url === 'about:srcdoc') return true;
  // Same page, same query: a link to the website (even with a share link's ?s=...) is not the game.
  const strip = (u: string) => u.split('#')[0];
  return strip(url) === strip(base);
}

/** Whether a message came from the game page itself (same origin as `base`); other documents can't use the bridge. */
export function fromGame(url: string | undefined, base: string): boolean {
  if (!url) return false;
  if (url === 'about:blank') return true;
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
}
