import { describe, expect, it } from 'vitest';
import { pickOptions, pointsFor, randomSpec, winningKey } from '../src/app/feed';
import { specToYaml } from '../src/app/submit';
import { makeRng } from '../src/sim/rng';
import { BreakoutSim, createSim, dryRun } from '../src/sim/sim';
import { type Spec, isContest, paramsToSpec, specToParams } from '../src/sim/spec';

const spec: Spec = { kind: 'breakout', seed: 11, melody: 'fur_elise', rings: 3, countries: ['us', 'br', 'jp', 'mx'] };

describe('breakout', () => {
  it('is a contest with one ball per country, inside the innermost ring', () => {
    const sim = createSim(spec) as BreakoutSim;
    expect(sim).toBeInstanceOf(BreakoutSim);
    expect(isContest('breakout')).toBe(true);
    expect(sim.balls.map((b) => b.team)).toEqual([0, 1, 2, 3]);
    const inner = sim.rings[0];
    for (const b of sim.balls) expect(Math.hypot(b.x - inner.cx, b.y - inner.cy) + b.r).toBeLessThan(inner.r);
    expect(pickOptions(dryRun(spec)).map((o) => o.key)).toEqual(['us', 'br', 'jp', 'mx']);
    expect(pointsFor(dryRun(spec))).toBe(30);
  });

  it('is deterministic and the winner breaks the last ring', () => {
    const a = dryRun(spec), b = dryRun(spec);
    expect(a.fingerprint()).toBe(b.fingerprint());
    const sim = a as BreakoutSim;
    if (sim.result!.completed) {
      expect(sim.breakers).toHaveLength(3);
      expect(sim.breakers.at(-1)).toBe(sim.result!.winner);
      expect(sim.rings.every((r) => !r.alive)).toBe(true);
    }
    expect(winningKey(a)).toBe(spec.countries![a.result!.winner]);
  });

  it('round-trips through a share link and random specs have rings and contestants', () => {
    expect(paramsToSpec(specToParams(spec))).toEqual(spec);
    const r = randomSpec(makeRng(5), 'breakout', 11);
    expect(r.rings).toBeGreaterThanOrEqual(3);
    expect((r.countries ?? r.colors)!.length).toBeGreaterThanOrEqual(3);
  });

  it('notes in the submit spec that orbit.py has no breakout yet', () => {
    const yaml = specToYaml(spec, '', 'https://example.test/');
    expect(yaml).toContain('# app kind: breakout');
    expect(yaml).toMatch(/^kind: escape$/m);
    expect(yaml).not.toMatch(/^kind: breakout$/m);
    expect(yaml).toContain('rings: 3');
  });
});
