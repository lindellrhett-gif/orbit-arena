import { beforeEach, describe, expect, it } from 'vitest';
import { dayComplete, dayRow, dayShareText, shortDate } from '../src/app/dailyShare';
import { decodeSave, recordPick, recordWatch, store } from '../src/app/store';

describe('daily share card', () => {
  beforeEach(() => {
    store.stats = { points: 0, picks: 0, wins: 0, streak: 0, best: 0, daily: [] };
    store.days = {};
  });

  it('marks each slot where it was played, in any order', () => {
    recordWatch('2026-12-15#2');
    expect(store.days['2026-12-15'].marks).toBe('--w');
    recordPick(true, 30, '2026-12-15#0');
    recordPick(false, 20, '2026-12-15#1');
    expect(store.days['2026-12-15']).toEqual({ played: 3, called: 1, points: 30, marks: 'cxw' });
    expect(dayRow(store.days['2026-12-15'])).toBe('🟩🟥⬜');
  });

  it("leaves a day started before marks without them, and falls back to the counts", () => {
    store.days['2026-12-14'] = { played: 1, called: 1, points: 20 };
    recordPick(false, 20, '2026-12-14#1');
    recordPick(true, 20, '2026-12-14#2');
    expect(store.days['2026-12-14'].marks).toBeUndefined();
    expect(dayRow(store.days['2026-12-14'])).toBe('🟩🟩🟥');
    expect(dayRow({ played: 1, called: 0, points: 0 })).toBe('🟥⬛⬛');
  });

  it('only shares a finished day', () => {
    expect(dayComplete(undefined)).toBe(false);
    expect(dayComplete({ played: 2, called: 2, points: 40, marks: 'cc-' })).toBe(false);
    expect(dayComplete({ played: 3, called: 0, points: 0, marks: 'www' })).toBe(true);
  });

  it('writes a short text with the squares, score and day streak', () => {
    const log = { played: 3, called: 2, points: 50, marks: 'cxc' };
    expect(shortDate('2026-12-05')).toBe('Dec 5');
    expect(dayShareText('2026-12-05', log, 4)).toBe(
      'Orbit Arena daily · Dec 5\n🟩🟥🟩  2/3 called · ★ 50\n🔥 4-day streak\nEveryone gets the same 3 sims each day. Can you beat me?',
    );
    expect(dayShareText('2026-12-05', log, 1)).not.toContain('streak');
  });

  it('keeps valid marks from a save and drops bad ones', () => {
    const s = decodeSave(JSON.stringify({
      days: {
        '2026-12-01': { played: 3, called: 1, points: 10, marks: 'cxw' },
        '2026-12-02': { played: 1, called: 0, points: 0, marks: '<b>' },
        '2026-12-03': { played: 1, called: 0, points: 0, marks: 'cx' },
      },
    }));
    expect(s.days['2026-12-01'].marks).toBe('cxw');
    expect(s.days['2026-12-02'].marks).toBeUndefined();
    expect(s.days['2026-12-03'].marks).toBeUndefined();
  });
});
