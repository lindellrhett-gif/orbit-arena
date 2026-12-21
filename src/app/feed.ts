// What to play next: three daily sims (the same for everyone on a given date) and then endless random ones.

import { feedMelodies } from '../audio/melodies';
import { makeRng, hashInt, type Rng } from '../sim/rng';
import { pickSeed, pickSeedWithin } from '../sim/seeds';
import { type Sim, dryRun } from '../sim/sim';
import { COLOR_NAMES, POPULAR_COUNTRIES, type Spec, contestants, defaultTitle, isContest } from '../sim/spec';
import dailySeeds from '../data/daily.json';
import { t } from '../i18n';

export type FeedItem = {
  spec: Spec;
  title: string;
  /** "DAILY 1/3", "SHARED SIM", "CHALLENGE" or "" */
  tag: string;
  dailyKey?: string;
  /** The dry run, so the result is known before playback (and pick options can be built). */
  preview: Sim;
  /** Now and then a random sim shows off an extra the player doesn't own: a skin and trail, or a Melody Pack tune. */
  sample?: { kind: 'skins'; skin: string; trail: string } | { kind: 'melodies' };
  /** A friend's pick that came with a share link: kept hidden until the result, then compared with yours. */
  challenge?: { key: string; label: string };
};

const DAILY = dailySeeds as Record<string, number[]>;

export function dateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function pickColors(rng: Rng, n: number): string[] {
  return rng.shuffle(COLOR_NAMES.filter((c) => c !== 'white')).slice(0, n);
}

function pickCountries(rng: Rng, n: number): string[] {
  return rng.shuffle([...POPULAR_COUNTRIES]).slice(0, n);
}

/**
 * Builds a random spec (without a seed) from an RNG. Daily sims use a date-seeded RNG, the endless feed a random one.
 * `withPack` adds the Melody Pack tunes (random feed only, for owners), `withCarols` the December carols (random
 * feed only).
 */
export function randomSpec(
  rng: Rng, kind: Spec['kind'], month: number, withPack = false, withCarols = false,
): Omit<Spec, 'seed'> {
  const melody = rng.pick(feedMelodies(month, withPack, withCarols));
  switch (kind) {
    case 'escape': {
      const rings = rng.pick([1, 1, 1, 2, 3, 4, 5, 6]);
      const spec: Omit<Spec, 'seed'> = { kind, melody, rings };
      if (rings === 1 && rng.next() < 0.3) spec.grow = rng.pick([0.6, 0.8, 1]);
      return spec;
    }
    case 'grow':
      return { kind, melody, grow: rng.pick([1.8, 2.2, 2.6]) };
    case 'multiply':
      return { kind, melody, cap: rng.pick([100, 100, 120, 150]) };
    case 'blocks':
      return { kind, melody };
    case 'breakout': {
      // Flags more often than other contests: ring escapes and country picks are the channel's two best formats.
      const rings = rng.pick([3, 3, 4]);
      const n = rng.pick([3, 4, 4, 5, 6]);
      return rng.next() < 0.6
        ? { kind, melody, rings, countries: pickCountries(rng, n) }
        : { kind, melody, rings, colors: pickColors(rng, n) };
    }
    default: {
      const flags = rng.next() < (kind === 'race' ? 0.35 : 0.4);
      const n = kind === 'battle' ? rng.pick([4, 4, 5, 6, 6, 7, 8]) : rng.pick([4, 5, 6, 6, 8]);
      return flags ? { kind, melody, countries: pickCountries(rng, n) } : { kind, melody, colors: pickColors(rng, n) };
    }
  }
}

/**
 * The three daily specs for a date: an escape (the channel's top format), a "pick the winner" kind and a
 * "guess the number" kind, in an order that varies by date.
 */
export function dailySpecs(date: string): Omit<Spec, 'seed'>[] {
  const rng = makeRng(hashInt(`daily:${date}`));
  const month = Number(date.slice(5, 7)) - 1;
  const kinds: Spec['kind'][] = [
    'escape', rng.pick(['battle', 'battle', 'race', 'orbit'] as const), rng.pick(['grow', 'multiply', 'blocks'] as const),
  ];
  return rng.shuffle(kinds).map((k) => randomSpec(rng, k, month));
}

/** Seed search start for a daily slot, so the search is the same on every device and in the build script. */
export function dailySeedStart(date: string, slot: number): number {
  return hashInt(`seed:${date}:${slot}`) % 1_000_000;
}

export function dailyItems(date: string): FeedItem[] {
  const specs = dailySpecs(date);
  const stored = DAILY[date];
  return specs.map((base, slot) => {
    let spec: Spec;
    let preview: Sim;
    if (stored) {
      spec = { ...base, seed: stored[slot] };
      preview = dryRun(spec);
    } else {
      const found = pickSeed({ ...base, seed: 0 }, dailySeedStart(date, slot));
      spec = { ...base, seed: found ? found.seed : dailySeedStart(date, slot) };
      preview = found ? found.sim : dryRun(spec);
    }
    return { spec, title: defaultTitle(spec), tag: t('tag.daily', { n: slot + 1 }), dailyKey: `${date}#${slot}`, preview };
  });
}

/**
 * A random sim for the endless feed: a random kind and spec, and a seed whose run fits the kind's time window. Also
 * returns that run. This is the slow part (up to three seed searches of 600 ms each), which is why the app runs it in
 * a worker (src/app/background.ts). The UI layer may use Math.random; the sim itself never does.
 */
export function randomSearch(previousKind?: Spec['kind'], withPack = false): { spec: Spec; sim: Sim } {
  const rng = makeRng(Math.floor(Math.random() * 2 ** 31));
  const kinds: Spec['kind'][] = ['escape', 'escape', 'breakout', 'battle', 'battle', 'race', 'orbit', 'grow', 'multiply', 'blocks'];
  let kind = rng.pick(kinds);
  if (kind === previousKind) kind = rng.pick(kinds);
  let base = randomSpec(rng, kind, new Date().getMonth(), withPack, true);
  let found = pickSeedWithin({ ...base, seed: 0 }, rng.int(1_000_000), 600);
  // A run that only times out ends at the time limit, which makes its over/under easy to call: try other kinds
  // (battle, race and orbit always end with a winner) before settling for it.
  for (let i = 0; i < 2 && found.sim.result?.completed === false; i++) {
    kind = rng.pick(['battle', 'race', 'orbit'] as const);
    base = randomSpec(rng, kind, new Date().getMonth(), withPack, true);
    found = pickSeedWithin({ ...base, seed: 0 }, rng.int(1_000_000), 600);
  }
  return { spec: { ...base, seed: found.seed }, sim: found.sim };
}

/** Random sims for the endless feed, found right here (see randomSearch). */
export function randomItem(previousKind?: Spec['kind'], withPack = false): FeedItem {
  const { spec, sim } = randomSearch(previousKind, withPack);
  return { spec, title: defaultTitle(spec), tag: '', preview: sim };
}

export function sharedItem(spec: Spec, tag = t('tag.shared')): FeedItem {
  return { spec, title: defaultTitle(spec), tag, preview: dryRun(spec) };
}

// ---- Picks -------------------------------------------------------------------------------------------------

export type PickOption = { key: string; label: string; color: string; flag?: string };

/**
 * For kinds without contestants, viewers guess over or under a line. The line sits 4-14% above or below the real
 * result, on a side chosen by the seed: always a close call, and a fair 50/50.
 */
export type GuessLine = { value: number; line: number; text: string };

export function guessLine(sim: Sim): GuessLine | null {
  const r = sim.result;
  if (!r || isContest(sim.spec.kind)) return null;
  const rng = makeRng(sim.spec.seed, 2);
  const sign = rng.next() < 0.5 ? -1 : 1;
  const offset = rng.range(0.04, 0.14);
  if (sim.spec.kind === 'grow') {
    let line = Math.round(r.bounces * (1 + sign * offset));
    if (line === r.bounces) line += sign;
    return { value: r.bounces, line, text: t('h.bounces', { n: line }) };
  }
  let line = Math.round(r.seconds * (1 + sign * offset) * 10) / 10;
  if (line === r.seconds) line = Math.round((line + sign * 0.1) * 10) / 10;
  return { value: r.seconds, line, text: `${line.toFixed(1)} s` };
}

export function pickPrompt(sim: Sim): string {
  const g = guessLine(sim);
  // A run that times out never escapes, fills or clears, so the question is only about when it ends.
  if (g && sim.result?.completed === false) {
    return sim.spec.kind === 'grow' ? t('p.ou', { line: g.text.toLowerCase() }) : t('p.endsOU', { line: g.text });
  }
  if (g) {
    switch (sim.spec.kind) {
      case 'escape': return t('p.escapeOU', { line: g.text });
      case 'grow': return t('p.growOU', { line: g.text.toLowerCase() });
      case 'multiply': return t('p.multiplyOU', { cap: sim.spec.cap ?? '', line: g.text });
      case 'blocks': return t('p.blocksOU', { line: g.text });
    }
    return t('p.ou', { line: g.text });
  }
  if (sim.spec.countries?.length) return t('p.country');
  return sim.spec.kind === 'race' ? t('p.marble') : t('p.color');
}

/** Pick options; `sim` is a finished dry run of the sim about to play (FeedItem.preview). */
export function pickOptions(sim: Sim): PickOption[] {
  const g = guessLine(sim);
  if (g) {
    return [
      { key: 'under', label: t('p.under', { line: g.text }), color: '#22e5ff' },
      { key: 'over', label: t('p.over', { line: g.text }), color: '#ff4fd8' },
    ];
  }
  return contestants(sim.spec).map((c) => ({ key: c.key, label: c.name, color: c.color, flag: c.flag }));
}

/** The option key that matches how the run actually ended. */
export function winningKey(sim: Sim): string | null {
  const r = sim.result;
  if (!r) return null;
  const g = guessLine(sim);
  if (g) return g.value < g.line ? 'under' : 'over';
  return r.winner >= 0 ? sim.teams[r.winner].key : null;
}

/** Points for a correct pick: more options, more points. Points are only a score; they can't be spent or bought. */
export function pointsFor(sim: Sim): number {
  return isContest(sim.spec.kind) ? 10 * (sim.teams.length - 1) : 20;
}

// ---- Challenges ------------------------------------------------------------------------------------------------

/** Share links carry the sharer's pick in this parameter, so whoever opens the link can try to beat it. */
export const CHALLENGE_PARAM = 'p';

/**
 * A pick as it appears in a share link: a short code that differs from sim to sim, so reading the link doesn't give
 * the pick away (FNV-1a over the seed and the option key). It hides the pick from a glance, not from someone who
 * works it out.
 */
export function pickCode(spec: Spec, key: string): string {
  let h = 0x811c9dc5;
  for (const ch of `${spec.kind}:${spec.seed}:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * The friend's pick from a share link, if its code is one of this sim's options (anything else is ignored, so a link
 * can never put arbitrary text on screen). `sim` is the finished dry run of the shared sim.
 */
export function challengeFrom(sim: Sim, raw: string | null): FeedItem['challenge'] {
  if (!raw) return undefined;
  const opt = pickOptions(sim).find((o) => pickCode(sim.spec, o.key) === raw);
  return opt ? { key: opt.key, label: opt.label } : undefined;
}

/** A shared sim, with the sharer's pick when the link carries a valid one. */
export function challengeItem(spec: Spec, raw: string | null): FeedItem {
  const item = sharedItem(spec);
  const challenge = challengeFrom(item.preview, raw);
  return challenge ? { ...item, tag: t('tag.challenge'), challenge } : item;
}

/** The result line for a challenge: how your pick (null if you just watched) did against your friend's. */
export function challengeLine(friend: { key: string; label: string }, mine: string | null, winner: string | null): string {
  const friendRight = friend.key === winner;
  const name = friend.label;
  if (mine === null) return t(friendRight ? 'ch.watched' : 'ch.watchedMissed', { name });
  const meRight = mine === winner;
  if (meRight && friendRight) return t('ch.both');
  if (meRight) return t('ch.beat', { name });
  if (friendRight) return t('ch.lost', { name });
  return t('ch.neither', { name });
}
