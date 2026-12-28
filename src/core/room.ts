import { Floor, type FloorKind } from './floor';
import { createRng, hashSeed } from './rng';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from './phone';
import { estimateGyro } from './estimate';
import type { Observation } from './belief';
import { insideRoom, observe, overlaps, planRoom, type Move, type PlacedTable, type RoomLimits } from './planner';
import type { Room, RoomTable, StoredReading } from './schema';
import { TABLES, type FootId, type Pose, type TableKind } from './table';
import { saddleFloor, standing, type Standing } from './busy';
import { looseOf, STILL_MM, wobble } from './wobble';

export interface RoomTemplate {
  id: string;
  name: string;
  note: string;
  width: number;
  depth: number;
  floor: { kind: FloorKind; seed: number };
  tables: { kind: TableKind; x: number; y: number; a?: number }[];
}

const grid = (kind: TableKind, cols: number, rows: number, dx: number, dy: number, ox = 0, oy = 0): RoomTemplate['tables'] =>
  Array.from({ length: cols * rows }, (_, i) => ({ kind, x: ox + ((i % cols) - (cols - 1) / 2) * dx, y: oy + ((rows - 1) / 2 - Math.floor(i / cols)) * dy }));

export const TEMPLATES: readonly RoomTemplate[] = [
  { id: 'corner', name: 'Corner café', note: '14 tables on a poured floor', width: 9, depth: 6, floor: { kind: 'slab', seed: 8 }, tables: [...grid('cafe', 4, 3, 1.9, 1.75, -0.9), ...grid('bistro', 1, 2, 1, 2.4, 3.6)] },
  { id: 'terrace', name: 'Summer terrace', note: '20 tables on sloping paving', width: 12, depth: 6.6, floor: { kind: 'terrace', seed: 5 }, tables: grid('cafe', 5, 4, 2.2, 1.5) },
  { id: 'hall', name: 'Long hall', note: '10 dining tables on old boards', width: 11, depth: 5.4, floor: { kind: 'boards', seed: 3 }, tables: grid('dining', 5, 2, 2.05, 2.2) },
];

let made = 0;
export const newId = (p: string): string => `${p}${Date.now().toString(36)}${(made++).toString(36)}`;

export function roomFromTemplate(t: RoomTemplate, id = newId('r')): Room {
  return {
    version: 1,
    reports: [],
    id,
    name: t.name,
    width: t.width,
    depth: t.depth,
    floor: t.floor,
    tables: t.tables.map((q, i) => ({ id: `t${i + 1}`, label: String(i + 1), kind: q.kind, pose: { x: Number(q.x.toFixed(3)), y: Number(q.y.toFixed(3)), a: q.a ?? 0 }, status: 'new', gap: null, shim: null })),
    readings: [],
    updatedAt: Date.now(),
  };
}

export function emptyRoom(name: string, width: number, depth: number): Room {
  return { version: 1, id: newId('r'), name, width, depth, floor: null, tables: [], readings: [], reports: [], updatedAt: Date.now() };
}

export const placed = (t: RoomTable): PlacedTable => ({ id: t.id, spec: TABLES[t.kind], pose: t.pose });

export const observations = (r: Room): Observation[] => r.readings.map((q) => observe(TABLES[q.kind], q.pose, q.w, q.se));

/** What a phone on this table would report. Only for practice rooms, which have a floor to rock on. */
export function rockTable(table: RoomTable, floor: Floor, round: number): StoredReading {
  const rng = createRng(hashSeed('room', table.label, round, floor.seed, Math.round(table.pose.x * 100), Math.round(table.pose.y * 100)));
  const sensor = new PhoneSensor(BROWSER_PHONE, rng, (rng.gauss() * 4 * Math.PI) / 180);
  const spec = TABLES[table.kind];
  const e = estimateGyro(recordRocking((x, y) => floor.h(x, y), spec, table.pose, sensor, rng, 8).samples, spec);
  const got = e.state === 'reading' ? { w: e.reading.w, se: Math.max(0.02, e.reading.se) } : { w: 0, se: 0.15 };
  return { ...got, pose: table.pose, at: Date.now(), source: 'practice' };
}

/** Store a reading and say what it means for the table. */
export function applyReading(room: Room, tableId: string, r: StoredReading): Room {
  const still = Math.abs(r.w) < STILL_MM;
  const table = room.tables.find((t) => t.id === tableId);
  if (!table) return room;
  const same = (q: Room['readings'][number]): boolean => q.tableId === tableId && Math.hypot(q.pose.x - r.pose.x, q.pose.y - r.pose.y) < 0.004 && Math.abs(q.pose.a - r.pose.a) < 0.01;
  // Once a table has moved, keep its very first reading: that is how the room was.
  const mine = room.readings.filter((q) => q.tableId === tableId);
  const first = mine[0];
  const moved = mine.some((q) => !same(q));
  return {
    ...room,
    updatedAt: Date.now(),
    tables: room.tables.map((t) => (t.id === tableId ? { ...t, status: still ? 'still' : 'rocks', gap: Math.abs(r.w), shim: null } : t)),
    readings: [...room.readings.filter((q) => !same(q) || (moved && q === first)), { ...r, tableId, kind: table.kind }].slice(-400),
  };
}

export function limitsFor(room: Room, maxSlide: number, allowTurn: boolean): RoomLimits {
  return { width: room.width, depth: room.depth, clearance: 0.5, maxSlide, maxTurn: allowTurn ? (12 * Math.PI) / 180 : 0 };
}

export function planFor(room: Room, limits: RoomLimits): Move[] {
  const rocking = new Set(room.tables.filter((t) => t.status === 'rocks').map((t) => t.id));
  return planRoom(room.tables.map(placed), rocking, observations(room), limits);
}

export function applyMoves(room: Room, moves: readonly Move[]): Room {
  const by = new Map(moves.map((m) => [m.id, m]));
  return {
    ...room,
    updatedAt: Date.now(),
    tables: room.tables.map((t) => {
      const m = by.get(t.id);
      return m ? { ...t, pose: m.to, status: 'new', gap: null, shim: null } : t;
    }),
  };
}

/** The leg to fill under when a table is left with a gap. */
export function shimFoot(room: Room, t: RoomTable): FootId {
  const last = [...room.readings].reverse().find((r) => r.tableId === t.id);
  return looseOf(last?.w ?? 1)[0];
}

export function shimRest(room: Room): Room {
  return {
    ...room,
    updatedAt: Date.now(),
    tables: room.tables.map((t) => (t.status === 'rocks' && t.gap ? { ...t, status: 'shimmed', shim: { foot: shimFoot(room, t), mm: Math.round(t.gap * 10) / 10 } } : t)),
  };
}

/** The room before anybody touched it: each table where it was first rocked. */
export function asItWas(room: Room): Room {
  return {
    ...room,
    tables: room.tables.map((t) => {
      const first = room.readings.find((r) => r.tableId === t.id);
      if (!first) return { ...t, shim: null };
      const gap = Math.abs(first.w);
      return { ...t, pose: first.pose, status: gap < STILL_MM ? 'still' : 'rocks', gap, shim: null };
    }),
  };
}

/** Every table we can say something about, on its feet, ready for a busy hour. */
export function onTheirFeet(room: Room, floor: Floor | null): Standing[] {
  return room.tables.flatMap((t) => {
    if (floor) return [standing(t.id, t.kind, t.pose, (x, y) => floor.h(x, y), t.shim)];
    if (t.status === 'new') return [];
    return [standing(t.id, t.kind, t.pose, saddleFloor(t.status === 'rocks' ? (t.gap ?? 0) : 0, TABLES[t.kind], t.pose), null)];
  });
}

export const trueGap = (floor: Floor, t: RoomTable): number => Math.abs(wobble((x, y) => floor.h(x, y), TABLES[t.kind], t.pose));

/** A free place for a new table, nearest the middle. */
export function freeSpot(room: Room, kind: TableKind): Pose | null {
  const spec = TABLES[kind];
  const others = room.tables.map(placed);
  const limits = limitsFor(room, 0, false);
  const spots: Pose[] = [];
  for (let x = -room.width / 2 + 0.5; x <= room.width / 2 - 0.5; x += 0.25) for (let y = -room.depth / 2 + 0.5; y <= room.depth / 2 - 0.5; y += 0.25) spots.push({ x, y, a: 0 });
  spots.sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
  for (const pose of spots) {
    const trial: PlacedTable = { id: '', spec, pose };
    if (insideRoom(trial, limits) && !others.some((o) => overlaps(o, trial, 0.45))) return pose;
  }
  return null;
}

export interface RoomCount {
  total: number;
  fresh: number;
  rocks: number;
  still: number;
  shimmed: number;
}
export function countRoom(r: Room): RoomCount {
  const n = (s: RoomTable['status']): number => r.tables.filter((t) => t.status === s).length;
  return { total: r.tables.length, fresh: n('new'), rocks: n('rocks'), still: n('still'), shimmed: n('shimmed') };
}

/** A pose nudged by (dx, dy) and kept inside the walls. */
export function insideAfter(room: Room, t: RoomTable, dx: number, dy: number): Pose {
  const s = TABLES[t.kind];
  const m = Math.min(s.topW, s.topD) / 2;
  const hold = (v: number, half: number): number => Math.min(half - m, Math.max(-half + m, v));
  return { ...t.pose, x: hold(t.pose.x + dx, room.width / 2), y: hold(t.pose.y + dy, room.depth / 2) };
}
