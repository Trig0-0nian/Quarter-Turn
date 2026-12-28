import { describe, expect, it } from 'vitest';
import { applyMoves, applyReading, countRoom, emptyRoom, freeSpot, limitsFor, planFor, rockTable, roomFromTemplate, shimRest, TEMPLATES, trueGap } from '../src/core/room';
import { Floor } from '../src/core/floor';
import { insideRoom, overlaps } from '../src/core/planner';
import { placed } from '../src/core/room';
import { blindUrlSchema, linkMessageSchema, phoneUrlSchema, prefsSchema, roomSchema, tableUrlSchema } from '../src/core/schema';
import { connectPacket, encodeLength, PacketReader, publishPacket } from '../src/link/mqtt';
import { MeasureSession } from '../src/state/measure';
import { TableSim } from '../src/state/sim';
import { packRoom, unpackRoom } from '../src/state/rooms';
import { href, parseHash } from '../src/state/router';
import { toMathML } from '../src/ui/MathML';
import { score } from '../src/ui/overlay';

const run = (sim: TableSim, seconds: number, fps = 60): void => {
  for (let t = 0; t < seconds; t += 1 / fps) sim.update(1 / fps);
};

describe('the live table', () => {
  it('finds the still spot by rocking and turning alone', () => {
    const sim = new TableSim('cafe', 'terrace', 11);
    expect(sim.gap).toBeGreaterThan(1.5);
    sim.seek();
    run(sim, 45);
    expect(sim.read().seek).toBe('done');
    expect(sim.gap).toBeLessThan(0.4);
  });
  it('reads the same gap on a slow screen', () => {
    for (const fps of [20, 60, 144]) {
      const sim = new TableSim('cafe', 'terrace', 11);
      sim.rock(8);
      run(sim, 7, fps);
      const r = sim.read().readings[0];
      expect(Math.abs(Math.abs(r.w) - sim.gap)).toBeLessThan(0.35);
    }
  });
  it('always comes to an end', () => {
    let good = 0;
    for (let s = 1; s <= 60; s++) {
      const sim = new TableSim('cafe', s % 2 ? 'terrace' : 'slab', s * 13);
      sim.seek();
      for (let t = 0; t < 90 && !['done', 'stuck'].includes(sim.read().seek); t += 0.05) sim.update(0.05);
      expect(['done', 'stuck']).toContain(sim.read().seek);
      if (sim.gap < 0.45) good++;
    }
    expect(good).toBeGreaterThan(56);
  });
  it('writes down that a table stands when it was rocked on purpose', () => {
    const sim = new TableSim('cafe', 'terrace', 11);
    sim.goTo({ ...sim.pose, a: sim.nearest()?.turn ?? 0 });
    run(sim, 3);
    expect(sim.isStill).toBe(true);
    expect(sim.read().readings).toHaveLength(0);
    sim.rock(6);
    run(sim, 7);
    expect(sim.read().readings.map((r) => r.w)).toEqual([0]);
  });
  it('stands on the right shim and loses it when moved', () => {
    const sim = new TableSim('cafe', 'terrace', 11);
    const foot = 'ABCD'.indexOf(sim.read().lifted ?? 'A');
    let lost = 0;
    sim.onShimLost = () => lost++;
    sim.setShim({ foot, mm: sim.gap, recipe: null });
    expect(sim.gap).toBeLessThan(1e-6);
    sim.turnBy(0.2);
    run(sim, 3);
    expect(lost).toBe(1);
    expect(sim.read().shim).toBeNull();
  });
  it('gives up politely on a floor with steps', () => {
    let stuck = 0;
    for (let s = 0; s < 40 && !stuck; s++) {
      const sim = new TableSim('cafe', 'tiles', s);
      if (sim.isStill) continue;
      sim.seek();
      run(sim, 80, 30);
      const k = sim.read().seek;
      expect(['done', 'stuck']).toContain(k);
      if (k === 'stuck') stuck++;
    }
    expect(stuck).toBe(1);
  });
});

describe('measuring with a phone', () => {
  it('goes from rocking to a reading to a guided turn to still', () => {
    const sim = new TableSim('cafe', 'terrace', 11);
    const m = new MeasureSession('cafe');
    sim.onSample = (s) => m.feed(s);
    m.onPhase = (p) => {
      if (p === 'listen') sim.rock(8);
      if (p === 'turning') sim.goTo({ ...sim.pose, a: m.read().target ?? 0 });
      if (p === 'quiet') m.acceptStill();
    };
    m.listen();
    for (let turn = 0; turn < 6 && m.read().phase !== 'still'; turn++) {
      run(sim, 14);
      if (m.read().phase === 'result') m.turn();
    }
    expect(m.read().phase).toBe('still');
    expect(sim.gap).toBeLessThan(0.45);
    // The phone's own idea of how far it was turned, against the truth.
    expect(Math.abs(m.read().turned - sim.pose.a)).toBeLessThan(0.05);
  });
  it('copes with browsers that order the axes the old way', () => {
    const read = (old: boolean): number => {
      const sim = new TableSim('cafe', 'terrace', 11);
      const m = new MeasureSession('cafe');
      sim.onSample = (s) => m.feedRaw({ t: s.t, a: old ? s.rz : s.rx, b: old ? s.rx : s.ry, g: old ? s.ry : s.rz, ax: s.ax, ay: s.ay, az: s.az });
      m.listen();
      sim.rock(8);
      run(sim, 9);
      return m.read().readings[0]?.w ?? 0;
    };
    expect(read(false)).toBeLessThan(-1.5);
    expect(read(true)).toBeCloseTo(read(false), 1);
  });
});

describe('rooms', () => {
  it('has fewer rocking tables after every kind of help, and keeps them apart', () => {
    for (const t of TEMPLATES) {
      let room = roomFromTemplate(t, 'x');
      expect(roomSchema.safeParse(room).success).toBe(true);
      const floor = new Floor(t.floor.kind, t.floor.seed);
      const rockAll = (n: number): void => {
        for (const q of room.tables) if (q.status === 'new') room = applyReading(room, q.id, rockTable(q, floor, n));
      };
      rockAll(0);
      const before = countRoom(room).rocks;
      for (let n = 1; n < 4; n++) {
        room = applyMoves(room, planFor(room, limitsFor(room, 0.2, false)));
        rockAll(n);
      }
      expect(countRoom(room).rocks).toBeLessThan(before);
      const all = room.tables.map(placed);
      const lim = limitsFor(room, 0.2, false);
      all.forEach((a, i) => {
        expect(insideRoom(a, lim)).toBe(true);
        all.slice(i + 1).forEach((b) => expect(overlaps(a, b, 0)).toBe(false));
      });
      for (const q of room.tables.filter((v) => v.status === 'still')) expect(trueGap(floor, q)).toBeLessThan(0.7);
      room = shimRest(room);
      expect(countRoom(room).rocks).toBe(0);
    }
  });
  it('travels inside a link', async () => {
    const room = roomFromTemplate(TEMPLATES[0], 'r1');
    const packed = await packRoom(room);
    expect(packed.length).toBeLessThan(3000);
    const back = await unpackRoom(packed);
    expect(back.tables).toEqual(room.tables);
    await expect(unpackRoom('1AAAA')).rejects.toThrow();
  });
  it('finds space for a new table until there is none', () => {
    let room = emptyRoom('Tiny', 2, 2);
    const p = freeSpot(room, 'cafe');
    expect(p).not.toBeNull();
    if (p) room = { ...room, tables: [{ id: 'a', label: '1', kind: 'cafe', pose: p, status: 'new', gap: null, shim: null }] };
    expect(freeSpot(room, 'dining')).toBeNull();
  });
});

describe('edges', () => {
  it('survives any address', () => {
    expect(tableUrlSchema.parse({ t: 'sofa', f: '', s: 'abc', x: '99', a: 'NaN' })).toEqual({ t: 'cafe', f: 'terrace', s: 7, x: 0, y: 0, a: 0 });
    expect(blindUrlSchema.parse({ s: '-4' }).s).toBe(0);
    expect(phoneUrlSchema.parse({ link: 'short' }).link).toBeUndefined();
    expect(parseHash('#/nowhere?x=1').route).toBe('table');
    expect(parseHash(href('notes', undefined, 'turn'))).toMatchObject({ route: 'notes', section: 'turn' });
  });
  it('repairs damaged settings one by one', () => {
    expect(prefsSchema.parse({ theme: 'plaid', units: 'in' })).toMatchObject({ theme: 'auto', units: 'in', sound: true });
  });
  it('rejects messages that do not fit', () => {
    expect(linkMessageSchema.safeParse({ type: 'motion', id: 'a', n: 1, samples: [[1, 2, 3]] }).success).toBe(false);
    expect(linkMessageSchema.safeParse({ type: 'cmd', id: 'a', n: 1, do: 'explode' }).success).toBe(false);
    expect(linkMessageSchema.safeParse({ type: 'hello', id: 'a', n: 1, from: 'phone' }).success).toBe(true);
  });
  it('speaks MQTT', () => {
    expect([...connectPacket('ab')]).toEqual([0x10, 14, 0, 4, 77, 81, 84, 84, 4, 2, 0, 40, 0, 2, 97, 98]);
    expect(encodeLength(321)).toEqual([193, 2]);
    const body = new Uint8Array(400).fill(7);
    const wire = publishPacket('t/x', body);
    const r = new PacketReader();
    const got = [];
    for (let i = 0; i < wire.length; i += 37) got.push(...r.push(wire.slice(i, i + 37)));
    expect(got).toHaveLength(1);
    expect(got[0].body.slice(5)).toEqual(body);
  });
  it('writes formulas and ranks commands', () => {
    expect(toMathML('frac(a;b)')).toContain('<mfrac>');
    expect(toMathML('x_1^2')).toContain('<msubsup>');
    expect(score('fss', 'Find the still spot')).toBeGreaterThan(0);
    expect(score('zzz', 'Find the still spot')).toBe(0);
  });
});
