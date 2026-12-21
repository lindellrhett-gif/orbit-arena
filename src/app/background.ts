// Seed searches (finding a run of the right length) take from a few milliseconds to over a second on an older phone,
// and on the main thread they freeze the screen and delay taps. Here they run in a worker; the page only replays the
// one run that was found, for its preview. Where a worker can't start or stops answering, the search runs on the page
// as it used to.

import SearchWorker from './search.worker?worker&inline';
import { pickSeedWithin } from '../sim/seeds';
import { type Sim, dryRun } from '../sim/sim';
import { type Kind, type Spec, defaultTitle } from '../sim/spec';
import { type FeedItem, randomItem } from './feed';
import type { SearchJob, SearchReply } from './searchJobs';

/** Longest wait for the worker before searching on the page instead (a search is budgeted at under 2 s). */
const WORKER_TIMEOUT_MS = 8_000;

/** undefined: not started yet; null: unavailable here, so searches run on the page. */
let worker: Worker | null | undefined;
const waits = new Map<number, (reply: SearchReply | null) => void>();
let ids = 0;

function giveUpOnWorker(): void {
  worker?.terminate();
  worker = null;
  for (const done of waits.values()) done(null);
  waits.clear();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new SearchWorker();
    w.onmessage = (ev: MessageEvent<SearchReply>) => waits.get(ev.data?.id)?.(ev.data);
    w.onerror = giveUpOnWorker;
    w.onmessageerror = giveUpOnWorker;
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** The worker's answer, or null when it's unavailable, failed or took too long. */
function ask(job: SearchJob): Promise<SearchReply | null> {
  const w = getWorker();
  if (!w) return Promise.resolve(null);
  const id = ++ids;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      // A worker that stops answering is likely stuck: stop using it for the rest of the session.
      if (waits.has(id)) giveUpOnWorker();
    }, WORKER_TIMEOUT_MS);
    waits.set(id, (reply) => {
      clearTimeout(timer);
      waits.delete(id);
      resolve(reply);
    });
    try {
      w.postMessage({ ...job, id });
    } catch {
      giveUpOnWorker();
    }
  });
}

/** A random sim for the endless feed (see randomSearch in feed.ts). */
export async function findRandom(previousKind?: Kind, withPack = false): Promise<FeedItem> {
  const reply = await ask({ job: 'random', previousKind, withPack });
  if (reply?.ok) return { spec: reply.spec, title: defaultTitle(reply.spec), tag: '', preview: dryRun(reply.spec) };
  return randomItem(previousKind, withPack);
}

/** The first seed from `start` whose run fits the spec's time window, or the closest one after `ms` (pickSeedWithin). */
export async function findFitting(spec: Spec, start: number, ms: number): Promise<{ seed: number; sim: Sim; fits: boolean }> {
  const reply = await ask({ job: 'fit', spec, start, ms });
  if (reply?.ok) return { seed: reply.spec.seed, sim: dryRun(reply.spec), fits: reply.fits };
  return pickSeedWithin(spec, start, ms);
}
