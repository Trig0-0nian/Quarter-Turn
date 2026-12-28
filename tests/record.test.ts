import { describe, expect, it } from 'vitest';
import { dayNumber, daysBefore, lastWeek, record, running } from '../src/core/record';
import { blindBestSchema, type BlindBest } from '../src/core/schema';

const start: BlindBest = { played: 0, best: 99, streak: 0, lastDay: '', week: [] };
const on = (d: number): Date => new Date(2026, 11, d, 12);
const won = { today: true, still: true, rocks: 3 };

describe('the daily record', () => {
  it('counts days that follow each other', () => {
    const a = record(start, won, on(30));
    const b = record(a, won, on(31));
    const c = record(b, won, new Date(2027, 0, 1, 12));
    expect([a.streak, b.streak, c.streak]).toEqual([1, 2, 3]);
  });
  it('starts again after a missed day', () => {
    const a = record(record(start, won, on(1)), won, on(2));
    expect(running(a, on(3))).toBe(2);
    expect(running(a, on(4))).toBe(0);
    expect(record(a, won, on(4)).streak).toBe(1);
  });
  it('keeps only the first try at a day, and ignores other floors', () => {
    const a = record(start, { today: true, still: false, rocks: 5 }, on(5));
    const b = record(a, won, on(5));
    expect(b.streak).toBe(0);
    expect(b.week).toEqual([{ day: 20261205, rocks: 5, still: false }]);
    expect(b.played).toBe(2);
    expect(b.best).toBe(3);
    const c = record(b, { today: false, still: true, rocks: 1 }, on(6));
    expect(c.week).toHaveLength(1);
    expect(c.lastDay).toBe('20261205');
  });
  it('lays out seven days ending today', () => {
    const w = lastWeek(record(start, won, on(27)), on(28));
    expect(w).toHaveLength(7);
    expect(dayNumber(w[6].date)).toBe(20261228);
    expect(w[5].round?.rocks).toBe(3);
    expect(w[6].round).toBeNull();
    expect(dayNumber(daysBefore(28, on(28)))).toBe(20261130);
  });
  it('reads a record saved before there was a week', () => {
    expect(blindBestSchema.parse({ played: 2, best: 3, streak: 1, lastDay: '20261227' }).week).toEqual([]);
  });
});
