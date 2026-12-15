// The shareable day card: once all three daily sims are played, a short text with one square per sim, like a
// word-game result. The dailies are the same for everyone on a date, so friends can compare. No names, no data.

import { lang, t } from '../i18n';
import type { DayLog } from './store';

/** 🟩 called it, 🟥 missed, ⬜ just watched, ⬛ not played. */
const SQUARES: Record<string, string> = { c: '🟩', x: '🟥', w: '⬜', '-': '⬛' };

/** "Dec 15" for "2026-12-15" in English, "12月15日" in Japanese, and so on. */
export function shortDate(date: string): string {
  try {
    return new Intl.DateTimeFormat(lang === 'pt' ? 'pt-BR' : lang, { month: 'short', day: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${date}T12:00:00Z`));
  } catch {
    return date;
  }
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
    t('day.title', { date: shortDate(date) }),
    `${dayRow(log)}  ${t('day.score', { n: log.called })} · ★ ${log.points}`,
  ];
  if (dayStreak > 1) lines.push(t('day.streak', { n: dayStreak }));
  lines.push(t('day.invite'));
  return lines.join('\n');
}
