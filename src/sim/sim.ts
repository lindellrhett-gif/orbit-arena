// Every sim kind, plus helpers to create and dry-run one from a spec.

import { Sim } from './base';
import { BattleSim } from './kinds/battle';
import { BlocksSim } from './kinds/blocks';
import { BreakoutSim } from './kinds/breakout';
import { EscapeSim } from './kinds/escape';
import { GrowSim } from './kinds/grow';
import { MultiplySim } from './kinds/multiply';
import { OrbitSim } from './kinds/orbit';
import { RaceSim } from './kinds/race';
import type { Spec } from './spec';

export * from './base';
export { BattleSim, BlocksSim, BreakoutSim, EscapeSim, GrowSim, MultiplySim, OrbitSim, RaceSim };
export { FINISH_Y, FLOOR_Y, RACE_LEFT, RACE_RIGHT, RACE_TOP, RAMP_TOP } from './kinds/race';
export { HOLE_R } from './kinds/orbit';

export function createSim(spec: Spec): Sim {
  switch (spec.kind) {
    case 'escape': return new EscapeSim(spec);
    case 'battle': return new BattleSim(spec);
    case 'grow': return new GrowSim(spec);
    case 'multiply': return new MultiplySim(spec);
    case 'race': return new RaceSim(spec);
    case 'orbit': return new OrbitSim(spec);
    case 'blocks': return new BlocksSim(spec);
    case 'breakout': return new BreakoutSim(spec);
  }
}

/** Runs a sim headless until it has a result (or hits its time limit). */
export function dryRun(spec: Spec): Sim {
  const sim = createSim(spec);
  while (!sim.result) sim.stepFrame();
  return sim;
}

/** Whether two specs give the same run: everything but the tune and the title must match. */
export function sameRun(a: Spec, b: Spec): boolean {
  const key = (s: Spec) => {
    const { melody: _m, title: _t, ...rest } = s;
    return JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k as keyof typeof rest]]));
  };
  return key(a) === key(b);
}

/**
 * `current` played to its result (Skip). When `preview` is that same run already finished and not stepped past its
 * result since, it is returned as is, which is instant; otherwise the rest of `current` is simulated now. The outcome
 * is the same either way, since a run depends only on its spec.
 */
export function finishedRun(current: Sim, preview: Sim | undefined): Sim {
  if (
    preview && preview !== current && preview.result && preview.frame <= preview.result.frame
    && preview.frame >= current.frame && sameRun(current.spec, preview.spec)
  ) {
    return preview;
  }
  while (!current.result) current.stepFrame();
  return current;
}
