import { CARD_MM, fitCards, type CardReading } from './calibrate';
import { estimateGyro } from './estimate';
import { Floor, type FloorKind } from './floor';
import { liftsFor, reversal, slopeOf, type Slope } from './level';
import { MadeFloor, snap, startEdits } from './made';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from './phone';
import { createRng, hashSeed } from './rng';
import { analyseShake, machineSamples } from './shake';
import { stopsFor } from './rocking';
import { FOOT_IDS, TABLES, worldFeet, type TableKind } from './table';
import { nearestStill, wobble } from './wobble';
import { quantile } from './bench';

const DEG = Math.PI / 180;
const KINDS: readonly FloorKind[] = ['terrace', 'slab', 'cellar', 'boards'];

/** How flat the four feet end up after winding, with and without turning the phone round. Millimetres between lowest and highest. */
export function levelTrial(seed: number, table: TableKind): { twice: number; once: number; start: number } {
  const r = createRng(hashSeed('level', seed));
  const spec = TABLES[table];
  const floor = new Floor(KINDS[seed % KINDS.length], seed);
  const pose = { x: 0, y: 0, a: 0 };
  const h = (x: number, y: number): number => floor.h(x, y);
  const k = stopsFor(h, spec, pose);
  const s = Math.abs(k.s2) > Math.abs(k.s1) ? k.s2 : k.s1;
  const up = FOOT_IDS[s === k.s1 ? k.q2 : k.q1];
  const gap = (k.s2 - k.s1) * k.arm * 1000;
  const top: Slope = { x: k.t * k.ux + s * 1000 * k.nx, y: k.t * k.uy + s * 1000 * k.ny };
  const own = { x: r.gauss() * 5, y: r.gauss() * 5 };
  // A phone's angle hardly trembles, so rounding to 0.1° does not average out. That is counted here.
  const read = (flip: 1 | -1): Slope => {
    // Nobody lays a phone down perfectly square.
    const yaw = r.gauss() * 2 * DEG;
    const x = flip * (top.x * Math.cos(yaw) + top.y * Math.sin(yaw)) + own.x;
    const y = flip * (-top.x * Math.sin(yaw) + top.y * Math.cos(yaw)) + own.y;
    let sx = 0;
    let sy = 0;
    const n = 60;
    for (let i = 0; i < n; i++) {
      const round = (v: number): number => Math.round((v + r.gauss() * 0.01) * 10) / 10;
      const q = slopeOf(round(Math.atan(y / 1000) / DEG), round(-Math.atan(x / 1000) / DEG));
      sx += q.x / n;
      sy += q.y / n;
    }
    return { x: sx, y: sy };
  };
  const a = read(1);
  const b = read(-1);
  const open = gap > 0.3 ? { foot: up, mm: gap + r.gauss() * 0.1 } : null;
  const feet = worldFeet(spec, pose).map((f) => h(f.x, f.y));
  const spread = (lift: readonly number[]): number => {
    const z = feet.map((v, i) => v + lift[i]);
    return Math.max(...z) - Math.min(...z);
  };
  return { twice: spread(liftsFor(spec, reversal(a, b).slope, open).mm), once: spread(liftsFor(spec, a, open).mm), start: spread([0, 0, 0, 0]) };
}

/** One check with none, one, two and three cards. */
export function cardTrial(seed: number): { miss: number; scaleOff: number } | null {
  const r = createRng(hashSeed('cards', seed));
  const spec = TABLES.cafe;
  const pose = { x: 0, y: 0, a: 0 };
  let floor = new Floor('slab', seed);
  let h = (x: number, y: number): number => floor.h(x, y);
  // Use a table that rocks a little to begin with, as the app asks.
  for (let i = 1; i < 60 && !(wobble(h, spec, pose) > 0.5 && wobble(h, spec, pose) < 1.8); i++) {
    floor = new Floor('slab', hashSeed(seed, i) % 100000);
    const now = floor;
    h = (x, y) => now.h(x, y);
  }
  const sensor = new PhoneSensor(BROWSER_PHONE, r, r.gauss() * 4 * DEG);
  const list: CardReading[] = [];
  const f = worldFeet(spec, pose)[0];
  for (let c = 0; c < 4; c++) {
    const lifted = (x: number, y: number): number => h(x, y) + (Math.hypot(x - f.x, y - f.y) < 0.03 ? c * CARD_MM : 0);
    const e = estimateGyro(recordRocking(lifted, spec, pose, sensor, r, 8).samples, spec);
    if (e.state !== 'reading') return null;
    list.push({ cards: c, w: e.reading.w, se: e.reading.se });
  }
  const fit = fitCards(list);
  return fit ? { miss: fit.miss, scaleOff: Math.abs(fit.scale - 1) } : null;
}

/** Spin speed of a machine that stands firm: how many turns a minute the reading is out by. */
export function spinTrial(seed: number): number | null {
  const r = createRng(hashSeed('spin', seed));
  const hz = r.range(8, 24);
  const to = machineSamples(TABLES.washer, hz);
  const list = [];
  let t = 0;
  for (let i = 0; i < 480; i++) {
    t += 1 / 60 + r.gauss() * 0.001;
    const s = to({ t, rx: r.gauss() * 0.05, ry: r.gauss() * 0.05, rz: 0, ax: 0, ay: 0, az: 9.81 });
    list.push({ ...s, ax: s.ax + r.gauss() * 0.02, ay: s.ay + r.gauss() * 0.02 });
  }
  const got = analyseShake(list);
  return got?.beat ? Math.abs(got.beat - hz * 60) : null;
}

/** A hand-made floor: how far the café table had to turn, and whether one careless cut beats it. */
export function madeTrial(seed: number): { deg: number | null; cutWins: boolean } {
  const r = createRng(hashSeed('made-trial', seed));
  const hills = startEdits('hills', seed);
  const find = (f: MadeFloor): number | null => {
    const z = nearestStill((x, y) => f.h(x, y), TABLES.cafe, { x: 0, y: 0, a: 0 }, 0.0008);
    return z ? Math.abs(z.a) / DEG : null;
  };
  const cut = snap({ k: 's', x: r.range(-0.5, 0.5), y: r.range(-0.5, 0.5), a: r.range(0, Math.PI), mm: r.range(4, 9) });
  return { deg: find(new MadeFloor(hills)), cutWins: find(new MadeFloor([...hills, cut])) === null };
}

export interface ToolsSummary {
  level: { median: number; p95: number; once: number; start: number };
  cards: { median: number; p95: number; scale: number };
  spin: { median: number; p95: number };
  made: { n: number; stuck: number; furthest: number; cutWins: number };
}

export function benchTools(seed: number, n: number): ToolsSummary {
  const level = Array.from({ length: n }, (_, i) => levelTrial(hashSeed(seed, 'l', i) % 1000000, 'washer'));
  const cards = Array.from({ length: Math.ceil(n / 3) }, (_, i) => cardTrial(hashSeed(seed, 'c', i) % 1000000)).filter((c) => c !== null);
  const spin = Array.from({ length: Math.ceil(n / 3) }, (_, i) => spinTrial(hashSeed(seed, 's', i))).filter((s) => s !== null);
  const made = Array.from({ length: n }, (_, i) => madeTrial(hashSeed(seed, 'm', i) % 1000000));
  const deg = made.flatMap((m) => (m.deg === null ? [] : [m.deg]));
  return {
    level: { median: quantile(level.map((l) => l.twice), 0.5), p95: quantile(level.map((l) => l.twice), 0.95), once: quantile(level.map((l) => l.once), 0.5), start: quantile(level.map((l) => l.start), 0.5) },
    cards: { median: quantile(cards.map((c) => c.miss), 0.5), p95: quantile(cards.map((c) => c.miss), 0.95), scale: quantile(cards.map((c) => c.scaleOff), 0.5) },
    spin: { median: quantile(spin, 0.5), p95: quantile(spin, 0.95) },
    made: { n: made.length, stuck: made.length - deg.length, furthest: Math.max(...deg), cutWins: made.filter((m) => m.cutWins).length / made.length },
  };
}
