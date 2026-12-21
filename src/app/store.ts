// Everything the app remembers lives on the device: score, streaks, daily history, saved sims and settings.
// Nothing is sent anywhere.

import type { SkinId, TrailId } from '../render/looks';
import { COLORS, COUNTRIES, KINDS, MELODY_IDS, type Spec } from '../sim/spec';
import { isNative, nativeSaved, readLocal, saveValue } from './platform';
import { has } from './shop';

export type Stats = {
  points: number;
  picks: number;
  wins: number;
  streak: number;
  best: number;
  /** Daily slots already played, as "YYYY-MM-DD#slot". Only the last few days are kept. */
  daily: string[];
};

/** How each daily slot went: called it, missed, just watched, or not played yet. */
export type DayMark = 'c' | 'x' | 'w' | '-';

/**
 * One day of daily sims: how many were played, called right, and the points earned. `marks` holds one DayMark per
 * slot (for the shareable day card); days saved before it existed don't have it.
 */
export type DayLog = { played: number; called: number; points: number; marks?: string };

const MARKS = /^[cxw-]{3}$/;

/** `id` is stable, so deleting a sim removes that sim even if another tab changed the list in the meantime. */
export type SavedSim = { id: string; spec: Spec; savedAt: number };

/** `skin` and `trail` only show while Skins & Trails is owned; otherwise everything draws in the classic look. */
export type Settings = { sound: boolean; reducedMotion: boolean; skin: SkinId; trail: TrailId };

/** Free sandbox slots. Unlimited Slots raises it to MAX_SLOTS; nothing else about the sandbox is limited. */
export const SANDBOX_SLOTS = 5;
/** A ceiling even with Unlimited Slots, so the save stays small. Saved sims above the free limit are kept if the
 * unlock goes away (e.g. the same save opened on the web); only new saves are blocked. */
export const MAX_SLOTS = 200;

export const slotLimit = (): number => (has('slots') ? MAX_SLOTS : SANDBOX_SLOTS);

const KEY = 'orbit-arena:v1';
/** A copy of a save that had damaged parts, kept before the repaired save replaces it. */
const BACKUP_KEY = 'orbit-arena:v1:backup';

type Saved = { stats: Stats; settings: Settings; days: Record<string, DayLog>; sims: SavedSim[] };
/** On disk a save also carries `rev`, when it was written, to pick the newer of two copies. */
type OnDisk = Saved & { rev?: number };

const defaults = (): Saved => ({
  stats: { points: 0, picks: 0, wins: 0, streak: 0, best: 0, daily: [] },
  settings: {
    sound: true,
    reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    skin: 'classic',
    trail: 'classic',
  },
  days: {},
  sims: [],
});

export const store: Saved = defaults();

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
let simIds = 0;
const newSimId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${simIds++}`;

const NUM_FIELDS = ['rings', 'gap_deg', 'spin', 'grow', 'cap', 'gravity', 'size'] as const;

/** A saved sim's spec, if it's one the builder and the engine can use; anything unexpected in it is dropped. */
function validSpec(v: unknown): Spec | null {
  if (!isObj(v)) return null;
  if (!KINDS.includes(v.kind as Spec['kind']) || typeof v.seed !== 'number' || !Number.isFinite(v.seed)) return null;
  if (!(MELODY_IDS as readonly unknown[]).includes(v.melody)) return null;
  const spec: Spec = { kind: v.kind as Spec['kind'], seed: v.seed, melody: v.melody as Spec['melody'] };
  for (const k of NUM_FIELDS) {
    const n = v[k];
    if (n === undefined) continue;
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    spec[k] = n;
  }
  const list = (x: unknown, table: object) =>
    Array.isArray(x) && x.every((c) => typeof c === 'string' && Object.prototype.hasOwnProperty.call(table, c)) ? (x as string[]) : null;
  if (v.countries !== undefined) {
    const c = list(v.countries, COUNTRIES);
    if (!c) return null;
    spec.countries = c;
  }
  if (v.colors !== undefined) {
    const c = list(v.colors, COLORS);
    if (!c) return null;
    spec.colors = c;
  }
  return spec;
}

/**
 * Reads a save field by field. Anything damaged falls back to its default, and every healthy day and saved sim is
 * kept, so one bad entry never stops the app from opening.
 */
export function decodeSave(raw: string | null): Saved & { damaged: boolean; rev: number } {
  const out = { ...defaults(), damaged: false, rev: 0 };
  if (!raw) return out;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    out.damaged = true;
    return out;
  }
  if (!isObj(saved)) {
    out.damaged = true;
    return out;
  }
  out.rev = count(saved.rev);
  if (isObj(saved.stats)) {
    const st = saved.stats;
    for (const k of ['points', 'picks', 'wins', 'streak', 'best'] as const) out.stats[k] = count(st[k]);
    if (Array.isArray(st.daily)) out.stats.daily = st.daily.filter((d): d is string => typeof d === 'string' && d.length < 40);
  }
  if (isObj(saved.settings)) {
    const se = saved.settings;
    if (typeof se.sound === 'boolean') out.settings.sound = se.sound;
    if (typeof se.reducedMotion === 'boolean') out.settings.reducedMotion = se.reducedMotion;
    // Unknown look ids are cleaned later by cleanLook(), so any short string is kept as is.
    if (typeof se.skin === 'string' && se.skin.length < 40) out.settings.skin = se.skin as SkinId;
    if (typeof se.trail === 'string' && se.trail.length < 40) out.settings.trail = se.trail as TrailId;
  }
  if (isObj(saved.days)) {
    for (const [date, log] of Object.entries(saved.days)) {
      if (!DATE.test(date) || !isObj(log)) continue;
      out.days[date] = { played: count(log.played), called: count(log.called), points: count(log.points) };
      if (typeof log.marks === 'string' && MARKS.test(log.marks)) out.days[date].marks = log.marks;
    }
  }
  if (Array.isArray(saved.sims)) {
    const seen = new Set<string>();
    for (const sim of saved.sims) {
      if (out.sims.length >= MAX_SLOTS) break;
      const spec = isObj(sim) ? validSpec(sim.spec) : null;
      if (!spec || !isObj(sim)) continue;
      let id = typeof sim.id === 'string' && sim.id ? sim.id : newSimId();
      if (seen.has(id)) id = newSimId();
      seen.add(id);
      out.sims.push({ id, spec, savedAt: count(sim.savedAt) });
    }
  }
  // Anything dropped while decoding means the save was damaged, and loadStore keeps a copy of the original.
  out.damaged = !sameData(saved, out);
  return out;
}

/** Whether decoding kept everything that was in the save (only dropping nothing, defaults may be added). */
function sameData(saved: Record<string, unknown>, out: Saved): boolean {
  const days = isObj(saved.days) ? Object.keys(saved.days).length : 0;
  const sims = Array.isArray(saved.sims) ? Math.min(saved.sims.length, MAX_SLOTS) : 0;
  const daily = isObj(saved.stats) && Array.isArray(saved.stats.daily) ? saved.stats.daily.length : 0;
  return Object.keys(out.days).length === days && out.sims.length === sims && out.stats.daily.length === daily;
}

/** The save as this tab last read or wrote it, to notice when another tab has written since. */
let lastRaw: string | null = null;

function adopt(raw: string | null): void {
  const next = decodeSave(raw);
  rev = Math.max(rev, next.rev);
  store.stats = next.stats;
  store.settings = next.settings;
  store.days = next.days;
  store.sims = next.sims;
  lastRaw = raw;
}

/**
 * In the app there are two copies: the app's durable one and the web view's. The newer one wins (older saves have
 * no `rev`; then the app's copy wins, as before). A save with damaged parts is kept as a backup before the repaired
 * version is written over it.
 */
export async function loadStore(): Promise<void> {
  const local = readLocal(KEY);
  const native = nativeSaved(KEY);
  let raw = native ?? local;
  if (native && local && local !== native && decodeSave(local).rev > decodeSave(native).rev) raw = local;
  const decoded = decodeSave(raw);
  if (raw && decoded.damaged && !nativeSaved(BACKUP_KEY) && !readLocal(BACKUP_KEY)) saveValue(BACKUP_KEY, raw);
  adopt(raw);
}

/**
 * On the web several tabs can be open at once. Before each change this tab picks up whatever another tab saved, so
 * a change made here (say, turning Sound off) never writes back an old copy over a sim saved somewhere else. The app
 * has a single page, so it needs no such check.
 */
function catchUp(): boolean {
  if (isNative) return false;
  const raw = readLocal(KEY);
  if (raw === null || raw === lastRaw) return false;
  adopt(raw);
  return true;
}

/** Whether the last change reached storage (false: storage full or blocked, so it lasts only this session). */
export let lastSaveOk = true;
let rev = 0;

function write(): boolean {
  store.stats.daily = store.stats.daily.slice(-12);
  const days = Object.keys(store.days).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 90))) delete store.days[d];
  rev = Math.max(rev + 1, Date.now());
  const data: OnDisk = { ...store, rev };
  const raw = JSON.stringify(data);
  lastRaw = raw;
  lastSaveOk = saveValue(KEY, raw, rev);
  return lastSaveOk;
}

/**
 * Every change to the save goes through here: catch up with other tabs, apply the change to that latest copy, write
 * it. Returns what `change` returns.
 */
export function updateStore<T>(change: (s: Saved) => T): T {
  catchUp();
  const result = change(store);
  write();
  return result;
}

/** Runs `fn` whenever another tab saves, after the store has caught up, so the screen can show the new values. */
export function onStoreSync(fn: () => void): void {
  if (isNative || typeof window === 'undefined') return;
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY && catchUp()) fn();
  });
}

/** Records a finished daily sim (picked or just watched). */
function logDaily(dailyKey: string, mark: Exclude<DayMark, '-'>, points: number): void {
  if (store.stats.daily.includes(dailyKey)) return;
  store.stats.daily.push(dailyKey);
  const [date, slotText] = dailyKey.split('#');
  const day = (store.days[date] ??= { played: 0, called: 0, points: 0, marks: '---' });
  day.played++;
  const slot = Number(slotText);
  // A day started before marks existed has no record of its earlier slots, so it stays without marks.
  if (day.marks && Number.isInteger(slot) && slot >= 0 && slot < 3) {
    day.marks = day.marks.slice(0, slot) + mark + day.marks.slice(slot + 1);
  }
  if (mark === 'c') {
    day.called++;
    day.points += points;
  }
}

export function recordPick(won: boolean, points: number, dailyKey?: string): void {
  updateStore(({ stats: s }) => {
    s.picks++;
    if (won) {
      s.wins++;
      s.streak++;
      s.points += points;
      if (s.streak > s.best) s.best = s.streak;
    } else {
      s.streak = 0;
    }
    if (dailyKey) logDaily(dailyKey, won ? 'c' : 'x', points);
  });
}

export function recordWatch(dailyKey?: string): void {
  if (!dailyKey) return;
  updateStore(() => logDaily(dailyKey, 'w', 0));
}

export function winRate(): number {
  return store.stats.picks ? Math.round((store.stats.wins / store.stats.picks) * 100) : 0;
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Consecutive days (ending today, or yesterday if today isn't finished yet) with all three dailies played. */
export function dailyStreak(today: string): number {
  let day = (store.days[today]?.played ?? 0) >= 3 ? today : addDays(today, -1);
  let n = 0;
  while ((store.days[day]?.played ?? 0) >= 3) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

/** The last `n` days, newest first, for the daily history strip. */
export function recentDays(today: string, n: number): { date: string; log: DayLog | null }[] {
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, -i);
    return { date, log: store.days[date] ?? null };
  });
}

/** Your best daily scores (most called, then most points), for the local leaderboard. */
export function bestDays(n: number): { date: string; log: DayLog }[] {
  return Object.entries(store.days)
    .filter(([, log]) => log.played > 0)
    .sort(([da, a], [db, b]) => b.called - a.called || b.points - a.points || db.localeCompare(da))
    .slice(0, n)
    .map(([date, log]) => ({ date, log }));
}

/** `failed`: the device wouldn't store it, so it isn't listed (the draft stays open to try again). */
export function saveSim(spec: Spec): 'saved' | 'full' | 'failed' {
  const id = newSimId();
  const res = updateStore((s) => {
    if (s.sims.length >= slotLimit()) return 'full' as const;
    s.sims.unshift({ id, spec, savedAt: Date.now() });
    return 'saved' as const;
  });
  // Storage that refuses this write but holds an earlier save is full: don't list a sim that won't be there next
  // time. With no storage at all (some private windows) everything is session-only anyway, so it stays listed.
  if (res === 'saved' && !lastSaveOk && readLocal(KEY) !== null) {
    store.sims = store.sims.filter((sim) => sim.id !== id);
    return 'failed';
  }
  return res;
}

export function deleteSim(id: string): void {
  updateStore((s) => {
    s.sims = s.sims.filter((sim) => sim.id !== id);
  });
}
