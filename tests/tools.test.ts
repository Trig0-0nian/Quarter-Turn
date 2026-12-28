import { describe, expect, it } from 'vitest';
import { guests, serve, standing } from '../src/core/busy';
import { benchTools } from '../src/core/benchTools';
import { CARD_MM, fitCards, gainFrom } from '../src/core/calibrate';
import { liftsFor, reversal, Settle, slopeOf } from '../src/core/level';
import { MadeFloor, packEdits, snap, startEdits, unpackEdits, type Edit } from '../src/core/made';
import { cleanMark, padShells, plates, printedThickness, toStl } from '../src/core/pads';
import { applyMoves, applyReading, asItWas, limitsFor, onTheirFeet, planFor, rockTable, roomFromTemplate, shimRest, TEMPLATES } from '../src/core/room';
import { analyseShake, fft } from '../src/core/shake';
import { Floor } from '../src/core/floor';
import { TABLES, worldFeet } from '../src/core/table';
import { nearestStill, wobble } from '../src/core/wobble';
import { fill, LINES, TONGUES } from '../src/state/voice';
import { TableSim } from '../src/state/sim';
import { beatFor } from '../src/audio/hum';

const cafe = TABLES.cafe;
const at0 = { x: 0, y: 0, a: 0 };

describe('floors made by hand', () => {
  it('cannot beat the table without a cut', () => {
    for (let s = 0; s < 150; s++) {
      const f = new MadeFloor(startEdits('hills', s));
      const z = nearestStill((x, y) => f.h(x, y), cafe, at0, 0.0008);
      expect(z).not.toBeNull();
      expect(Math.abs(z!.a)).toBeLessThanOrEqual(Math.PI / 4 + 1e-6);
    }
  });
  it('can beat it with one', () => {
    let won = 0;
    for (let s = 0; s < 60; s++) {
      const f = new MadeFloor([...startEdits('hills', s), snap({ k: 's', x: 0.2, y: 0.1, a: 0.6, mm: 8 })]);
      if (!nearestStill((x, y) => f.h(x, y), cafe, at0, 0.0008)) won++;
    }
    expect(won).toBeGreaterThan(5);
    expect(won).toBeLessThan(50);
  });
  it('arrives through a link exactly as it left', () => {
    const cut: Edit = snap({ k: 's', x: -0.31, y: 0.22, a: 4.1, mm: 7 });
    const list = [...startEdits('hills', 5), ...startEdits('saddle', 2), cut];
    const back = unpackEdits(packEdits(list));
    expect(back).not.toBeNull();
    const a = new MadeFloor(list);
    const b = new MadeFloor(back!);
    for (const [x, y] of [[0.3, 0.3], [-0.31, 0.25], [0, 0], [0.9, -0.4]] as const) expect(b.h(x, y)).toBeCloseTo(a.h(x, y), 9);
  });
  it('keeps the high side of a cut high when it is rounded', () => {
    const raw: Edit = { k: 's', x: 0, y: 0, a: 4.0, mm: 6 };
    expect(Math.sign(new MadeFloor([snap(raw)]).h(0.05, -0.1))).toBe(Math.sign(new MadeFloor([raw]).h(0.05, -0.1)));
  });
  it('refuses links that are not floors', () => {
    for (const s of ['!!', 'AAA', 'AAAAAAA', '____________', 'x'.repeat(1300)]) expect(unpackEdits(s)).toBeNull();
    expect(unpackEdits('')).toEqual([]);
  });
});

describe('level', () => {
  it('reads beta and gamma the way browsers mean them', () => {
    expect(slopeOf(1, 0).y).toBeCloseTo(17.455, 2);
    expect(slopeOf(0, 1).x).toBeCloseTo(-17.455, 2);
  });
  it('takes the phone out of the answer', () => {
    const r = reversal({ x: 13, y: -10 }, { x: 5, y: 4 });
    expect(r.slope).toEqual({ x: 4, y: -7 });
    expect(r.own).toEqual({ x: 9, y: -3 });
  });
  it('makes the top level and closes the gap in one go', () => {
    const sim = new TableSim('washer', 'terrace', 31);
    const t = sim.read();
    const k = sim.rocker.stops;
    const slope = { x: k.t * k.ux + sim.rocker.s * 1000 * k.nx, y: k.t * k.uy + sim.rocker.s * 1000 * k.ny };
    const l = liftsFor(sim.spec, slope, t.lifted ? { foot: t.lifted, mm: t.gap } : null);
    expect(Math.min(...l.mm)).toBe(0);
    sim.setFeet(l.mm);
    expect(sim.gap).toBeLessThan(0.001);
    const n = sim.rocker.stops;
    expect(Math.hypot(n.t, sim.rocker.s * 1000)).toBeLessThan(0.01);
  });
  it('waits until the phone lies still', () => {
    const s = new Settle(1);
    let got = null;
    for (let i = 0; i < 20; i++) got = s.feed(i * 0.05, { x: i * 3, y: 0 });
    expect(got).toBeNull();
    for (let i = 20; i < 60 && !got; i++) got = s.feed(i * 0.05, { x: 12, y: -4 });
    expect(got).toEqual({ x: 12, y: -4 });
  });
});

describe('shake', () => {
  it('has a transform that finds a pure tone', () => {
    const n = 64;
    const re = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const im = new Float64Array(n);
    fft(re, im);
    expect(re[5]).toBeCloseTo(32, 6);
    expect(Math.hypot(re[6], im[6])).toBeLessThan(1e-9);
  });
  it('gives the speed of a known shake', () => {
    // 2 m/s² at 15 beats a second is a speed of 2 / (2π·15) / √2 metres a second.
    const list = Array.from({ length: 600 }, (_, i) => ({ t: i / 60, ax: 2 * Math.sin((2 * Math.PI * 15 * i) / 60), ay: 0, az: 9.81 }));
    const r = analyseShake(list);
    expect(r?.speed).toBeCloseTo((2 / (2 * Math.PI * 15) / Math.SQRT2) * 1000, 0);
    expect(r?.beat).toBeCloseTo(900, 0);
  });
  it('does not invent a beat where there is none', () => {
    const list = Array.from({ length: 600 }, (_, i) => ({ t: i / 60, ax: 0, ay: 0, az: 9.8 }));
    expect(analyseShake(list)?.beat).toBeNull();
    expect(analyseShake(list.slice(0, 30))).toBeNull();
  });
});

describe('bank cards', () => {
  it('finds the floor, the scale and the miss', () => {
    const f = fitCards([0, 1, 2, 3].map((cards) => ({ cards, w: 0.8 + 1.1 * CARD_MM * cards, se: 0.05 })));
    expect(f?.scale).toBeCloseTo(1.1, 6);
    expect(f?.floor).toBeCloseTo(0.8, 6);
    expect(gainFrom(f!)).toBeCloseTo(1 / 1.1, 3);
  });
  it('leaves a good phone alone', () => {
    const f = fitCards([0, 1, 2, 3].map((cards, i) => ({ cards, w: 0.8 + CARD_MM * cards + [0.05, -0.06, 0.04, -0.02][i], se: 0.08 })));
    expect(gainFrom(f!)).toBe(1);
    expect(fitCards([{ cards: 1, w: 1, se: 0.1 }])).toBeNull();
  });
});

describe('foot pads', () => {
  it('are closed on every side and face outward', () => {
    for (const gap of [0.4, 1.4, 7.3])
      for (const shell of padShells({ gap, foot: 28, mark: '12B' })) {
        const edges = new Map<string, number>();
        const key = (p: readonly number[]): string => p.map((v) => v.toFixed(5)).join();
        let volume = 0;
        for (const [a, b, c] of shell) {
          for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
            edges.set(`${key(p)}>${key(q)}`, (edges.get(`${key(p)}>${key(q)}`) ?? 0) + 1);
            edges.set(`${key(q)}>${key(p)}`, (edges.get(`${key(q)}>${key(p)}`) ?? 0) - 1);
          }
          volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        }
        expect([...edges.values()].every((v) => v === 0)).toBe(true);
        expect(volume).toBeGreaterThan(0);
      }
  });
  it('fill a file of the right length, and another bed when one is full', () => {
    const shells = padShells({ gap: 1.4, foot: 30, mark: '7A' });
    expect(toStl(shells).byteLength).toBe(84 + 50 * shells.reduce((a, s) => a + s.length, 0));
    expect(plates(Array.from({ length: 30 }, (_, i) => ({ gap: 1, foot: 30, mark: `${i}A` }))).length).toBeGreaterThan(1);
    expect(printedThickness(1.37)).toBeCloseTo(1.4, 9);
    expect(cleanMark('bar 12b')).toBe('BA12B');
  });
});

describe('the busy hour', () => {
  it('is calmer after the work than before, with the same guests', () => {
    let room = roomFromTemplate(TEMPLATES[0], 'r');
    const f = new Floor(room.floor!.kind, room.floor!.seed);
    const leans = guests(room.tables, 7);
    expect(guests(room.tables, 7)).toEqual(leans);
    const first = serve(onTheirFeet(room, f), leans);
    for (let k = 0; k < 4; k++) {
      for (const t of room.tables) if (t.status === 'new') room = applyReading(room, t.id, rockTable(t, f, k));
      if (k < 3) room = applyMoves(room, planFor(room, limitsFor(room, 0.2, false)));
    }
    room = shimRest(room);
    const was = serve(onTheirFeet(asItWas(room), f), leans);
    expect(was).toEqual(first);
    const now = serve(onTheirFeet(room, f), leans);
    expect(now.knocks).toBeLessThan(first.knocks * 0.3);
    expect(now.spills).toBeLessThan(Math.max(1, first.spills * 0.2));
  });
  it('leaves a table alone that has nothing to rock on', () => {
    const s = standing('a', 'cafe', at0, () => 0, null);
    expect(serve([s], guests([{ id: 'a' }], 1))).toMatchObject({ knocks: 0, spills: 0 });
  });
});

describe('small things', () => {
  it('stands on four screw feet that move with it', () => {
    const sim = new TableSim('cafe', 'slab', 3);
    const f = worldFeet(sim.spec, sim.pose).map((p) => sim.h(p.x, p.y));
    const top = Math.max(...f);
    sim.setFeet(f.map((z) => top - z));
    expect(sim.gap).toBeLessThan(1e-6);
    sim.turnBy(0.5);
    for (let i = 0; i < 200; i++) sim.update(1 / 60);
    expect(sim.feet).not.toBeNull();
  });
  it('beats slower as the gap closes and not at all when it is still', () => {
    expect(beatFor(0.2)).toBe(0);
    expect(beatFor(1)).toBeLessThan(beatFor(2));
    expect(beatFor(50)).toBeLessThanOrEqual(14);
  });
  it('has every spoken line in every language', () => {
    for (const { id } of TONGUES) {
      expect(Object.keys(LINES[id]).sort()).toEqual(Object.keys(LINES.en).sort());
      expect(fill(id, 'gap', 1.4, 'B')).toContain('1.4');
      expect(fill(id, 'gap', 1.4, 'B')).toContain('B');
      expect(fill(id, 'left', 12)).toContain('12');
      expect(fill(id, 'right', 12)).not.toMatch(/[{}]/);
    }
  });
  it('slows the world without changing what happens in it', () => {
    const a = new TableSim('cafe', 'terrace', 11);
    const b = new TableSim('cafe', 'terrace', 11);
    b.rate = 0.25;
    a.rock(6);
    b.rock(6);
    for (let i = 0; i < 60 * 8; i++) a.update(1 / 60);
    for (let i = 0; i < 60 * 32; i++) b.update(1 / 60);
    const ga = a.read().phone;
    const gb = b.read().phone;
    expect(ga.state).toBe('reading');
    expect(gb.state).toBe('reading');
    if (ga.state === 'reading' && gb.state === 'reading') expect(gb.reading.gap).toBeCloseTo(ga.reading.gap, 0);
  });
  it('holds the numbers quoted in the notes', () => {
    const t = benchTools(2026, 300);
    expect(t.made.stuck).toBe(0);
    expect(t.level.median).toBeLessThan(0.25);
    expect(t.level.once).toBeGreaterThan(t.level.start);
    expect(t.cards.median).toBeLessThan(0.25);
    expect(Math.abs(wobble(() => 1, cafe, at0))).toBe(0);
  });
});
