// Seed searches the app runs off the main thread (see background.ts and search.worker.ts). Only plain data crosses
// to and from the worker: it answers with a spec, and the page runs that one sim again for its preview, which gives
// the same run because the engine is deterministic.

import { pickSeedWithin } from '../sim/seeds';
import type { Kind, Spec } from '../sim/spec';
import { randomSearch } from './feed';

export type SearchJob =
  | { job: 'random'; previousKind?: Kind; withPack: boolean }
  | { job: 'fit'; spec: Spec; start: number; ms: number };

export type SearchRequest = SearchJob & { id: number };

/** `fits`: the run lands in the kind's time window (always true for random sims, which keep the best they found). */
export type SearchReply = { id: number; ok: true; spec: Spec; fits: boolean } | { id: number; ok: false };

export function runSearch(req: SearchRequest): SearchReply {
  try {
    if (req.job === 'random') {
      const { spec } = randomSearch(req.previousKind, req.withPack);
      return { id: req.id, ok: true, spec, fits: true };
    }
    const found = pickSeedWithin(req.spec, req.start, req.ms);
    return { id: req.id, ok: true, spec: { ...req.spec, seed: found.seed }, fits: found.fits };
  } catch {
    return { id: req.id, ok: false };
  }
}
