import { describe, expect, it } from 'vitest';
import { ownMelody, tidySpec } from '../src/app/builder';
import { pickPrompt } from '../src/app/feed';
import { dryRun } from '../src/sim/sim';
import { contestants, paramsToSpec, shortCountryName } from '../src/sim/spec';

describe('share links', () => {
  it('ignore Object.prototype names instead of crashing', () => {
    const s = paramsToSpec(new URLSearchParams('k=battle&s=1&countries=constructor,toString,__proto__'))!;
    expect(s.countries).toBeUndefined();
    expect(() => dryRun(s)).not.toThrow();
    const c = paramsToSpec(new URLSearchParams('k=battle&s=1&colors=constructor,valueOf,red'))!;
    expect(contestants(c).every((x) => typeof x.color === 'string')).toBe(true);
    expect(shortCountryName('constructor')).toBe('CONSTRUCTOR');
  });

  it('list each contestant once', () => {
    expect(paramsToSpec(new URLSearchParams('k=battle&s=1&countries=us,us,br'))!.countries).toEqual(['us', 'br']);
    expect(paramsToSpec(new URLSearchParams('k=race&s=1&colors=red,red,blue'))!.colors).toEqual(['red', 'blue']);
    // One country after de-duplicating isn't a contest: falls back to the default colors.
    expect(paramsToSpec(new URLSearchParams('k=battle&s=1&countries=us,us'))!.countries).toBeUndefined();
  });
});

describe('Melody Pack in your own sims', () => {
  it('switches a pack tune to a free one without the pack', () => {
    expect(ownMelody('blue_danube')).toBe('canon');
    expect(ownMelody('fur_elise')).toBe('fur_elise');
    expect(tidySpec({ kind: 'escape', seed: 1, melody: 'symphony_40' }).melody).toBe('canon');
  });
});

describe('guess prompts', () => {
  it('ask when a timed-out run ends, not when it escapes', () => {
    // Eight rings with the smallest gap and no spin: the ball can't get out before the time limit.
    const sim = dryRun({ kind: 'escape', seed: 1, melody: 'canon', rings: 8, gap_deg: 10, spin: 0 });
    expect(sim.result?.completed).toBe(false);
    expect(pickPrompt(sim)).toMatch(/^Ends in over or under/);
  });
});
