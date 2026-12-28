import { describe, expect, it } from 'vitest';
import { FloorBelief } from '../src/core/belief';
import { quantile, runBench, summarise, type BenchResult } from '../src/core/bench';
import { detectAxisOrder, estimateGyro } from '../src/core/estimate';
import { Floor, type FloorKind } from '../src/core/floor';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from '../src/core/phone';
import { nextTurn, observe, overlaps } from '../src/core/planner';
import { createRng } from '../src/core/rng';
import { Rocker, stopsFor } from '../src/core/rocking';
import { describeRecipe, POCKETS, screwTurns, shimRecipes } from '../src/core/shim';
import { Glass } from '../src/core/slosh';
import { rockArm, TABLES, worldFeet } from '../src/core/table';
import { wrapDeg } from '../src/core/units';
import { brent, nearestStill, stillSpots, STILL_MM, wobble } from '../src/core/wobble';

const at = (a = 0, x = 0, y = 0) => ({ x, y, a });
const smoothKinds: FloorKind[] = ['terrace', 'slab', 'cellar'];

describe('what a table can feel', () => {
  it('is blind to slopes and bowls', () => {
    expect(wobble((x, y) => 3 + 9 * x - 4 * y, TABLES.cafe, at(0.7, 0.1, -0.2))).toBeCloseTo(0, 9);
    expect(wobble((x, y) => 30 * (x * x + y * y), TABLES.cafe, at(0.3))).toBeCloseTo(0, 9);
    expect(wobble((x, y) => 30 * (x * x + y * y), TABLES.dining, at(1.1))).toBeCloseTo(0, 9);
  });
  it('feels a saddle, with the sign of the pivot diagonal', () => {
    // High under A and C (far left, near right).
    expect(wobble((x, y) => -10 * x * y, TABLES.cafe, at())).toBeCloseTo(3.6, 9);
    expect(wobble((x, y) => 10 * x * y, TABLES.cafe, at())).toBeCloseTo(-3.6, 9);
  });
  it('changes sign after a quarter turn of a square table, on every kind of floor', () => {
    for (const k of ['terrace', 'slab', 'boards', 'cellar', 'lawn', 'tiles'] as FloorKind[]) {
      for (let s = 0; s < 20; s++) {
        const f = new Floor(k, s);
        const h = (x: number, y: number): number => f.h(x, y);
        expect(wobble(h, TABLES.cafe, at(0.2 + Math.PI / 2))).toBeCloseTo(-wobble(h, TABLES.cafe, at(0.2)), 6);
      }
    }
  });
  it('averages to zero over half a turn for a long table', () => {
    const f = new Floor('terrace', 3);
    let sum = 0;
    for (let i = 0; i < 360; i++) sum += wobble((x, y) => f.h(x, y), TABLES.dining, at((i / 360) * Math.PI));
    expect(sum / 360).toBeCloseTo(0, 6);
  });
  it('finds a still spot within the promised turn on every smooth floor', () => {
    for (const k of smoothKinds) {
      for (let s = 0; s < 60; s++) {
        const f = new Floor(k, s);
        const h = (x: number, y: number): number => f.h(x, y);
        const square = stillSpots(h, TABLES.cafe, 0, 0, 0, Math.PI / 2);
        expect(square.length % 2).toBe(1);
        expect(square.some((z) => z.left < STILL_MM)).toBe(true);
        expect(stillSpots(h, TABLES.dining, 0, 0, 0, Math.PI).length).toBeGreaterThan(0);
      }
    }
  });
  it('polishes zeros to a hair', () => {
    expect(brent((x) => x * x * x - 2, 0, 2)).toBeCloseTo(Math.cbrt(2), 6);
    expect(() => brent((x) => x * x + 1, -1, 1)).toThrow();
    const f = new Floor('slab', 5);
    const h = (x: number, y: number): number => f.h(x, y);
    const n = nearestStill(h, TABLES.cafe, at(0.4));
    expect(n).not.toBeNull();
    expect(Math.abs(wobble(h, TABLES.cafe, at(n?.a)))).toBeLessThan(1e-3);
  });
  it('gives the same floor for the same seed', () => {
    expect(new Floor('tiles', 12).h(0.31, -0.77)).toBe(new Floor('tiles', 12).h(0.31, -0.77));
    expect(new Floor('tiles', 12).h(0.31, -0.77)).not.toBe(new Floor('tiles', 13).h(0.31, -0.77));
  });
  it('has no hidden jumps on board and tile joints beyond the joint itself', () => {
    for (const k of ['boards', 'tiles'] as FloorKind[]) {
      const f = new Floor(k, 4);
      for (let x = -1; x < 1; x += 0.0001) expect(Math.abs(f.h(x + 0.0001, 0.123) - f.h(x, 0.123))).toBeLessThan(0.35);
    }
  });
});

describe('rocking', () => {
  const f = new Floor('terrace', 11);
  const h = (x: number, y: number): number => f.h(x, y);
  it('swings by gap over lever', () => {
    const k = stopsFor(h, TABLES.cafe, at());
    expect((k.s2 - k.s1) * rockArm(TABLES.cafe) * 1000).toBeCloseTo(Math.abs(wobble(h, TABLES.cafe, at())), 9);
  });
  it('puts the right feet on the floor at each stop', () => {
    for (const spec of Object.values(TABLES)) {
      for (const a of [0, 0.4, 1.3]) {
        const r = new Rocker(spec, stopsFor(h, spec, at(a, 0.05, -0.1)));
        const feet = worldFeet(spec, at(a, 0.05, -0.1));
        for (const s of [r.stops.s1, r.stops.s2]) {
          r.s = s;
          const gaps = feet.map((p) => r.plane(p.x - 0.05, p.y + 0.1) - h(p.x, p.y));
          expect(Math.min(...gaps)).toBeGreaterThan(-1e-6);
          expect(gaps.filter((g) => Math.abs(g) < 1e-6).length).toBe(3);
        }
      }
    }
  });
  it('knocks and comes to rest', () => {
    const r = new Rocker(TABLES.cafe, stopsFor(h, TABLES.cafe, at()));
    let knocks = 0;
    const dir = r.s === r.stops.s2 ? -1 : 1;
    for (let i = 0; i < 60; i++) r.step(1 / 60, i < 20 ? dir * 14 : 0, () => knocks++);
    for (let i = 0; i < 180; i++) r.step(1 / 60, 0);
    expect(knocks).toBeGreaterThan(0);
    expect(r.resting).toBe(true);
  });
  it('does not depend on the frame rate', () => {
    const run = (fps: number): number => {
      const r = new Rocker(TABLES.cafe, stopsFor(h, TABLES.cafe, at()));
      for (let i = 0; i < fps * 0.1; i++) r.step(1 / fps, r.stops.s2 > 0 ? -8 : 8);
      return r.s;
    };
    expect(run(20)).toBeCloseTo(run(200), 5);
  });
  it('spills only when it is shaken', () => {
    const g = new Glass();
    for (let i = 0; i < 200; i++) g.step(1 / 60, 0, 0);
    expect(g.spilled).toBe(0);
    for (let i = 0; i < 200; i++) g.step(1 / 60, 0.12 * Math.sin((g.omega * i) / 60), 0);
    expect(g.spilled).toBeGreaterThan(0);
  });
});

describe('reading the phone', () => {
  it('is within a third of a millimetre 19 times out of 20 and never picks the wrong legs', () => {
    const errors: number[] = [];
    let inside = 0;
    for (let s = 0; s < 240; s++) {
      const f = new Floor(smoothKinds[s % 3], 700 + s);
      const h = (x: number, y: number): number => f.h(x, y);
      const w = wobble(h, TABLES.cafe, at());
      if (Math.abs(w) < 0.5) continue;
      const rng = createRng(s);
      const e = estimateGyro(recordRocking(h, TABLES.cafe, at(), new PhoneSensor(BROWSER_PHONE, rng, rng.gauss() * 0.07), rng).samples, TABLES.cafe);
      expect(e.state).toBe('reading');
      if (e.state !== 'reading') continue;
      expect(Math.sign(e.reading.w)).toBe(Math.sign(w));
      const err = Math.abs(e.reading.gap - Math.abs(w));
      errors.push(err);
      if (err < 2 * e.reading.se) inside++;
    }
    expect(quantile(errors, 0.5)).toBeLessThan(0.13);
    expect(quantile(errors, 0.95)).toBeLessThan(0.42);
    expect(inside / errors.length).toBeGreaterThan(0.82);
  });
  it('names the leg that is up at the end', () => {
    let right = 0;
    let n = 0;
    for (let s = 0; s < 80; s++) {
      const f = new Floor('terrace', 40 + s);
      const h = (x: number, y: number): number => f.h(x, y);
      if (Math.abs(wobble(h, TABLES.cafe, at())) < 0.8) continue;
      const rng = createRng(s);
      const rec = recordRocking(h, TABLES.cafe, at(), new PhoneSensor(BROWSER_PHONE, rng), rng);
      const e = estimateGyro(rec.samples, TABLES.cafe);
      if (e.state !== 'reading') continue;
      if (rec.lifted === null) continue;
      n++;
      if ('ABCD'.indexOf(e.reading.lifted) === rec.lifted) right++;
    }
    expect(n).toBeGreaterThan(40);
    expect(right / n).toBeGreaterThan(0.95);
  });
  it('says still for a table that stands', () => {
    const rng = createRng(1);
    const e = estimateGyro(recordRocking((x) => 4 * x, TABLES.cafe, at(), new PhoneSensor(BROWSER_PHONE, rng), rng).samples, TABLES.cafe);
    expect(e.state).toBe('still');
  });
  it('waits when there is too little to go on', () => {
    expect(estimateGyro([], TABLES.cafe).state).toBe('waiting');
  });
  it('works out which channel is vertical', () => {
    const spec = Array.from({ length: 60 }, (_, i) => ({ a: 5 * Math.sin(i), b: 5 * Math.sin(i), g: 0.1 }));
    expect(detectAxisOrder(spec)).toBe('xyz');
    expect(detectAxisOrder(spec.map((s) => ({ a: s.g, b: s.a, g: s.b })))).toBe('zxy');
  });
});

describe('learning the floor', () => {
  const f = new Floor('terrace', 21);
  const h = (x: number, y: number): number => f.h(x, y);
  it('agrees with its own readings and is surer where it has them', () => {
    const poses = [at(0), at(0.6), at(-0.5), at(0, 0.3, 0.1)];
    const b = new FloorBelief(poses.map((p) => observe(TABLES.cafe, p, wobble(h, TABLES.cafe, p), 0.05)));
    for (const p of poses) {
      const q = b.predict(TABLES.cafe, p);
      expect(Math.abs(q.mean - wobble(h, TABLES.cafe, p))).toBeLessThan(0.25);
      expect(q.sd).toBeLessThan(0.3);
    }
    expect(b.predict(TABLES.cafe, at(0, 4, 4)).sd).toBeGreaterThan(2);
  });
  it('knows the quarter-turn rule without being told', () => {
    const w = 3;
    const b = new FloorBelief([observe(TABLES.cafe, at(0), w, 0.05)]);
    expect(b.predict(TABLES.cafe, at(Math.PI / 2)).mean).toBeCloseTo(-w, 0);
  });
  it('draws a surface that explains the readings', () => {
    const b = new FloorBelief([observe(TABLES.cafe, at(0.2), 2.5, 0.05)]);
    expect(wobble((x, y) => b.height(x, y), TABLES.cafe, at(0.2))).toBeCloseTo(b.predict(TABLES.cafe, at(0.2)).mean, 6);
  });
  it('steadies most tables on smooth floors in three turns', () => {
    const it = runBench({ seed: 5, floors: 240, table: 'cafe' });
    let s = it.next();
    while (!s.done) s = it.next();
    const sum = summarise(s.value as BenchResult);
    for (const k of smoothKinds) expect(sum.still[k].after[2]).toBeGreaterThan(0.85);
    expect(sum.sideRight).toBeGreaterThan(0.99);
    expect(sum.gyroMedian).toBeLessThan(sum.tiltMedian / 2);
  });
  it('never advises standing still on a table that rocks', () => {
    for (let s = 0; s < 40; s++) {
      const g = new Floor('slab', s);
      const w = wobble((x, y) => g.h(x, y), TABLES.cafe, at());
      if (Math.abs(w) < STILL_MM) continue;
      expect(Math.abs(nextTurn(TABLES.cafe, at(), [observe(TABLES.cafe, at(), w, 0.08)]).turn)).toBeGreaterThan(0.01);
    }
  });
});

describe('fixes', () => {
  it('builds stacks close to the gap', () => {
    for (const items of Object.values(POCKETS)) {
      for (let g = 0.3; g < 8; g += 0.1) {
        const r = shimRecipes(g, items.items)[0];
        expect(r).toBeDefined();
        expect(Math.abs(r.error)).toBeLessThan(0.35);
      }
    }
  });
  it('says what to do in words', () => {
    const r = shimRecipes(1.16, POCKETS.none.items)[0];
    expect(describeRecipe(r)).toBe('1 bank card and a sheet of paper folded twice');
    expect(shimRecipes(0, POCKETS.none.items)).toEqual([]);
  });
  it('turns gaps into turns of a screw', () => {
    expect(screwTurns(2.5, 1.25).label).toBe('2');
    expect(screwTurns(1.7, 1.25).label).toBe('1 3/8');
    expect(screwTurns(0.3, 1.25).label).toBe('1/4');
  });
  it('knows when tables touch', () => {
    const t = (x: number, y: number, a = 0) => ({ id: '', spec: TABLES.cafe, pose: { x, y, a } });
    expect(overlaps(t(0, 0), t(0.69, 0), 0)).toBe(true);
    expect(overlaps(t(0, 0), t(0.71, 0), 0)).toBe(false);
    expect(overlaps(t(0, 0), t(0.8, 0, Math.PI / 4), 0)).toBe(true);
    expect(overlaps(t(0, 0), t(0.71, 0), 0.1)).toBe(true);
  });
  it('wraps angles', () => {
    expect(wrapDeg(190)).toBe(-170);
    expect(wrapDeg(-180)).toBe(180);
  });
});
