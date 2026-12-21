import { describe, expect, it } from 'vitest';
import { challengeFrom, challengeItem, challengeLine, pickCode, pickOptions, winningKey } from '../src/app/feed';
import { dryRun } from '../src/sim/sim';
import { type Spec, paramsToSpec, specToParams } from '../src/sim/spec';

const battle: Spec = { kind: 'battle', seed: 42, melody: 'fur_elise', colors: ['red', 'blue', 'green', 'yellow'] };
const escape: Spec = { kind: 'escape', seed: 7, melody: 'fur_elise', rings: 1 };

describe('challenge links', () => {
  it("takes the friend's pick only when it is one of the sim's options", () => {
    const sim = dryRun(battle);
    expect(challengeFrom(sim, pickCode(battle, 'blue'))).toEqual({ key: 'blue', label: pickOptions(sim).find((o) => o.key === 'blue')!.label });
    expect(challengeFrom(sim, pickCode(battle, 'purple'))).toBeUndefined();
    expect(challengeFrom(sim, '<script>')).toBeUndefined();
    expect(challengeFrom(sim, null)).toBeUndefined();
    const esc = dryRun(escape);
    expect(challengeFrom(esc, pickCode(escape, 'over'))?.key).toBe('over');
    expect(challengeFrom(esc, pickCode(escape, 'red'))).toBeUndefined();
  });

  it('round-trips through a share link and tags the sim', () => {
    const params = specToParams(battle);
    params.set('p', pickCode(battle, 'green'));
    const spec = paramsToSpec(new URLSearchParams(params.toString()))!;
    const item = challengeItem(spec, params.get('p'));
    expect(item.tag).toBe('CHALLENGE');
    expect(item.challenge?.key).toBe('green');
    expect(challengeItem(spec, 'nope').tag).toBe('SHARED SIM');
    expect(challengeItem(spec, null).challenge).toBeUndefined();
  });

  it("doesn't show the pick in the link", () => {
    const keys = ['red', 'blue', 'green', 'yellow'];
    const codes = keys.map((k) => pickCode(battle, k));
    expect(new Set(codes).size).toBe(4);
    for (const [i, c] of codes.entries()) {
      expect(c).toMatch(/^[0-9a-z]+$/);
      expect(c).not.toContain(keys[i]);
      expect(pickCode({ ...battle, seed: 43 }, keys[i])).not.toBe(c);
    }
    // The plain key is no longer accepted either.
    expect(challengeFrom(dryRun(battle), 'blue')).toBeUndefined();
  });

  it('compares your pick with the friend\'s', () => {
    const f = { key: 'red', label: 'RED' };
    expect(challengeLine(f, 'red', 'red')).toBe('You both called it 🤝');
    expect(challengeLine(f, 'blue', 'blue')).toContain('You beat your friend');
    expect(challengeLine(f, 'blue', 'red')).toContain('Your friend called it with RED');
    expect(challengeLine(f, 'blue', 'green')).toContain('Neither of you');
    expect(challengeLine(f, null, 'red')).toBe('Your friend picked RED and called it.');
    expect(challengeLine(f, null, 'blue')).toBe('Your friend picked RED and missed.');
    expect(winningKey(dryRun(battle))).toBeTruthy();
  });
});
