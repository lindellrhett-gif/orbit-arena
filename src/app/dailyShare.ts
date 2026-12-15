// The shareable day card: once all three daily sims are played, a short text with one square per sim, like a
// word-game result. The dailies are the same for everyone on a date, so friends can compare. No names, no data.

import type { DayLog } from './store';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 🟩 called it, 🟥 missed, ⬜ just watched, ⬛ not played. */
const SQUARES: Record<string, string> = { c: '🟩', x: '🟥', w: '⬜', '-': '⬛' };

/** "Dec 15" for "2026-12-15", the same in every locale. */
export function shortDate(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
  return `${month} ${Number(date.slice(8, 10))}`.trim();
}

/** One square per daily slot. Days saved before marks existed show the called count first, then the rest. */
export function dayRow(log: DayLog): string {
  const marks = log.marks ?? 'c'.repeat(Math.min(3, log.called)) + 'x'.repeat(Math.max(0, Math.min(3, log.played) - log.called));
  return [...marks.padEnd(3, '-').slice(0, 3)].map((m) => SQUARES[m] ?? SQUARES['-']).join('');
}

/** Whether the day card can be shared: all three dailies of that date are played. */
export function dayComplete(log: DayLog | null | undefined): log is DayLog {
  return !!log && log.played >= 3;
}

/**
 * The text that goes in the share sheet, before the link. Ends on an invitation so the link reads as part of it
 * (the apps join text and link with a space).
 */
export function dayShareText(date: string, log: DayLog, dayStreak: number): string {
  const lines = [
    `Orbit Arena daily · ${shortDate(date)}`,
    `${dayRow(log)}  ${log.called}/3 called · ★ ${log.points}`,
  ];
  if (dayStreak > 1) lines.push(`🔥 ${dayStreak}-day streak`);
  lines.push('Everyone gets the same 3 sims each day. Can you beat me?');
  return lines.join('\n');
}
