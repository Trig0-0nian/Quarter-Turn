import type { BlindBest } from './schema';

/** A calendar day as one number, 20261228. */
export const dayNumber = (d: Date = new Date()): number => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

export function daysBefore(n: number, from: Date = new Date()): Date {
  return new Date(from.getFullYear(), from.getMonth(), from.getDate() - n);
}

export interface Round {
  /** Was this the floor of the day, on its own day? Only that counts toward days. */
  today: boolean;
  still: boolean;
  rocks: number;
}

/** The record after one more round. */
export function record(best: BlindBest, r: Round, now: Date = new Date()): BlindBest {
  const day = dayNumber(now);
  const first = r.today && best.lastDay !== String(day);
  const followsOn = best.lastDay === String(dayNumber(daysBefore(1, now)));
  return {
    played: best.played + 1,
    best: r.still ? Math.min(best.best, r.rocks) : best.best,
    streak: first ? (r.still ? (followsOn ? best.streak + 1 : 1) : 0) : best.streak,
    lastDay: first ? String(day) : best.lastDay,
    // Only the first try at each day's floor is kept, a week of them.
    week: first ? [...best.week.filter((w) => w.day !== day), { day, rocks: r.rocks, still: r.still }].slice(-7) : best.week,
  };
}

/** Days in a row that still stand: a missed day ends the run. */
export function running(best: BlindBest, now: Date = new Date()): number {
  const live = best.lastDay === String(dayNumber(now)) || best.lastDay === String(dayNumber(daysBefore(1, now)));
  return live ? best.streak : 0;
}

/** The last seven days, oldest first, with what happened on each. */
export function lastWeek(best: BlindBest, now: Date = new Date()): { date: Date; round: BlindBest['week'][number] | null }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = daysBefore(6 - i, now);
    return { date, round: best.week.find((w) => w.day === dayNumber(date)) ?? null };
  });
}
