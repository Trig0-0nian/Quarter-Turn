import { describe, expect, it } from 'vitest';
import { clockWords, hunt, reach, type Answer } from '../src/core/byhand';
import { Floor, type FloorKind } from '../src/core/floor';
import { TABLES, type TableKind } from '../src/core/table';
import { STILL_MM, wobble } from '../src/core/wobble';

/** Answer every question truthfully, as a person at a real table would. */
function play(kind: TableKind, floor: Floor): { gap0: number; end: string; gap: number; looks: number } | null {
  const spec = TABLES[kind];
  const square = spec.footW === spec.footD;
  const w = (deg: number): number => wobble((x, y) => floor.h(x, y), spec, { x: 0, y: 0, a: (deg * Math.PI) / 180 });
  const start = w(0);
  if (Math.abs(start) < STILL_MM) return null;
  const answers: Answer[] = [];
  let h = hunt(answers, reach(square));
  while (h.state.k === 'turn') {
    const v = w(h.state.to);
    answers.push(Math.abs(v) < STILL_MM ? 'none' : Math.sign(v) === Math.sign(start) ? 'mark' : 'next');
    h = hunt(answers, reach(square));
    if (answers.length > 20) throw new Error('did not finish');
  }
  const at = h.state.k === 'close' ? h.state.to : h.at;
  return { gap0: Math.abs(start), end: h.state.k, gap: Math.abs(w(at)), looks: answers.length };
}

function many(kind: TableKind) {
  const floors: FloorKind[] = ['slab', 'terrace', 'cellar'];
  const out = [];
  for (const f of floors)
    for (let seed = 1; seed <= 150; seed++) {
      const r = play(kind, new Floor(f, seed));
      if (r) out.push(r);
    }
  return out;
}

describe('by hand, with no sensor', () => {
  it('always ends on a still spot or right beside one for legs in a square', () => {
    const all = many('cafe');
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((r) => r.end === 'lost')).toHaveLength(0);
    for (const r of all) expect(r.gap).toBeLessThan(0.6);
    expect(Math.max(...all.map((r) => r.looks))).toBeLessThanOrEqual(9);
    expect(all.filter((r) => r.end === 'still').length / all.length).toBeGreaterThan(0.97);
  });

  it('works for longer tables too, within half a turn', () => {
    const all = many('dining');
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((r) => r.end === 'lost').length / all.length).toBeLessThan(0.02);
    for (const r of all.filter((x) => x.end !== 'lost')) expect(r.gap).toBeLessThan(0.8);
  });

  it('takes a turn back when the other corners take over', () => {
    const first = hunt([], 90);
    expect(first.state).toEqual({ k: 'turn', to: 30 });
    const past = hunt(['next'], 90);
    expect(past.state).toEqual({ k: 'turn', to: 15 });
    expect(hunt(['mark'], 90).state).toEqual({ k: 'turn', to: 60 });
  });

  it('forgets the last answer when it is taken back', () => {
    const a: Answer[] = ['mark', 'next', 'mark'];
    expect(hunt(a.slice(0, 2), 90)).toEqual(hunt(['mark', 'next'], 90));
  });

  it('gives up honestly when nothing ever changes', () => {
    expect(hunt(['mark', 'mark', 'mark'], 90).state).toEqual({ k: 'lost' });
  });

  it('stops halving at what hands can do', () => {
    const answers: Answer[] = ['next', 'mark', 'next', 'mark', 'next', 'mark', 'next'];
    let n = 1;
    while (hunt(answers.slice(0, n), 90).state.k === 'turn' && n < answers.length) n++;
    const end = hunt(answers.slice(0, n), 90).state;
    expect(end.k).toBe('close');
    if (end.k === 'close') expect(end.within).toBeLessThanOrEqual(1);
  });

  it('puts turns in words', () => {
    expect(clockWords(30)).toBe('5 minutes on a clock face');
    expect(clockWords(-6)).toBe('one minute on a clock face');
    expect(clockWords(0.5)).toBe('a tiny nudge');
  });
});
