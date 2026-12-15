// Work moved off the moments that need to be smooth: Skip reuses the run the feed already finished, and the synth
// builds a melody's notes ahead of play.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { MELODIES } from '../src/audio/melodies';
import { createSim, dryRun, finishedRun, sameRun } from '../src/sim/sim';
import type { Spec } from '../src/sim/spec';

const battle: Spec = { kind: 'battle', seed: 31, melody: 'canon', colors: ['red', 'blue', 'green'] };

describe('Skip', () => {
  it('uses the finished preview of the same run, which ends exactly like playing it out', () => {
    const preview = dryRun(battle);
    const playing = createSim({ ...battle, melody: 'twinkle' }); // a melody sample keeps the same run
    for (let i = 0; i < 100; i++) playing.stepFrame();
    const skipped = finishedRun(playing, preview);
    expect(skipped).toBe(preview);
    const played = createSim(battle);
    while (!played.result) played.stepFrame();
    expect(skipped.fingerprint()).toBe(played.fingerprint());
    expect(skipped.result).toEqual(played.result);
  });

  it('plays the rest out when the preview is a different run or was already stepped on', () => {
    const playing = createSim(battle);
    expect(finishedRun(playing, dryRun({ ...battle, seed: 32 }))).toBe(playing);
    expect(playing.result).not.toBeNull();

    const used = dryRun(battle);
    used.stepFrame(); // the outro after a previous Skip moved it on
    used.stepFrame();
    const again = createSim(battle);
    expect(finishedRun(again, used)).toBe(again);
    expect(again.fingerprint()).toBe(dryRun(battle).fingerprint());
    expect(finishedRun(createSim(battle), undefined).result).not.toBeNull();
  });

  it('compares everything that shapes a run, and nothing else', () => {
    expect(sameRun(battle, { ...battle, melody: 'twinkle', title: 'x' })).toBe(true);
    expect(sameRun(battle, { ...battle, gravity: 1.2 })).toBe(false);
    expect(sameRun(battle, { ...battle, colors: ['blue', 'red', 'green'] })).toBe(false);
    // Key order doesn't matter.
    const { kind, seed, ...rest } = battle;
    expect(sameRun(battle, { ...rest, seed, kind })).toBe(true);
  });
});

describe('melody notes', () => {
  const g = globalThis as Record<string, unknown>;
  const before = g.window;
  afterAll(() => {
    g.window = before;
  });

  const node = () => ({ connect: (n: unknown) => n ?? node(), gain: { value: 0, setTargetAtTime() {} }, threshold: { value: 0 }, ratio: { value: 0 } });
  let buffersMade = 0;
  class FakeContext {
    sampleRate = 8000;
    state = 'running';
    currentTime = 0;
    destination = node();
    createDynamicsCompressor = node;
    createGain = node;
    createConvolver = () => ({ ...node(), buffer: null });
    createBuffer(channels: number, length: number) {
      buffersMade++;
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: (c: number) => data[c] };
    }
    createBufferSource = () => ({ ...node(), buffer: null, start() {} });
    resume() {
      return Promise.resolve();
    }
  }

  it('are built ahead of play, and only once each', async () => {
    vi.useFakeTimers();
    g.window = { AudioContext: FakeContext };
    const { Synth } = await import('../src/audio/synth');
    const synth = new Synth();
    synth.unlock();
    const afterUnlock = buffersMade;
    await vi.runAllTimersAsync();
    const furElise = new Set(MELODIES.fur_elise.notes).size;
    // Every note of the default tune, plus the chord and the thud (some may coincide with tune notes).
    expect(buffersMade - afterUnlock).toBeGreaterThanOrEqual(furElise);
    const made = buffersMade;
    synth.setMelody('fur_elise');
    await vi.runAllTimersAsync();
    expect(buffersMade).toBe(made);
    // Bounces then play from the cache.
    for (let i = 0; i < 30; i++) synth.bounce(i, 500);
    expect(buffersMade).toBe(made);
    vi.useRealTimers();
  });
});
