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

  it('finishes at every ring count the builder offers', () => {
    // The gap angle that suits 3 rings was too narrow for the ball on the small inner ring of 5 or more.
    const colors = ['red', 'blue', 'green', 'yellow'];
    for (let rings = 1; rings <= 8; rings++) {
      for (let seed = 1; seed <= 4; seed++) {
        const r = dryRun({ kind: 'breakout', seed, melody: 'canon', rings, colors }).result!;
        expect(r.completed, `${rings} rings, seed ${seed}`).toBe(true);
      }
    }
  });

  it('opens every gap wide enough for the balls', () => {
    for (const size of [0.5, 1, 1.8]) {
      for (let rings = 1; rings <= 8; rings++) {
        const sim = createSim({ kind: 'breakout', seed: 1, melody: 'canon', rings, gap_deg: 10, size, colors: ['red', 'blue'] }) as BreakoutSim;
        for (const ring of sim.rings) {
          const opening = 2 * ring.r * Math.sin(ring.gapHalf) - ring.w;
          expect(opening, `${rings} rings, size ${size}`).toBeGreaterThan(2 * sim.balls[0].r);
        }
      }
    }
  });

  it('starts a full ring of big balls without overlaps', () => {
    const all = ['us', 'gb', 'fr', 'br', 'ar', 'cn', 'mx', 'ca', 'jp', 'kr', 'de', 'it'];
    for (const n of [2, 3, 4, 5, 6, 8, 12]) for (const [rings, size] of [[1, 1.8], [3, 1.8], [6, 1.6], [8, 1.8]]) {
      const countries = all.slice(0, n);
      for (let seed = 1; seed <= 400; seed++) {
        const sim = createSim({ kind: 'breakout', seed, melody: 'canon', rings, size, spin: 0, countries }) as BreakoutSim;
        let closest = Infinity;
        sim.balls.forEach((a, i) => sim.balls.slice(i + 1).forEach((b) => {
          closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
        }));
        expect(closest, `${n} balls, ${rings} rings, size ${size}, seed ${seed}`).toBeGreaterThan(0);
        sim.stepFrame();
        expect(sim.breakers.length, `${n} balls, ${rings} rings, size ${size}, seed ${seed}`).toBe(0);
      }
    }
  });

  it('notes in the submit spec that orbit.py has no breakout yet', () => {
    const yaml = specToYaml(spec, '', 'https://example.test/');
    expect(yaml).toContain('# app kind: breakout');
    expect(yaml).toMatch(/^kind: escape$/m);
    expect(yaml).not.toMatch(/^kind: breakout$/m);
    expect(yaml).toContain('rings: 3');
  });
});
