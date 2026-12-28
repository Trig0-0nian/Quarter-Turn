import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Floor } from '../core/floor';
import type { Room, RoomTable } from '../core/schema';
import type { Move } from '../core/planner';
import { cup, LEAN_TAIL, press, saddleFloor, type Lean } from '../core/busy';
import { Rocker, stopsFor } from '../core/rocking';
import type { Glass } from '../core/slosh';
import { FOOT_IDS, TABLES, worldFeet, type Pose, type TableKind, type TableSpec } from '../core/table';
import type { HeightFn } from '../core/wobble';
import { addRipple, ageRipples, floorMaterial, floorUniforms, HeightMap, lookOf, wallMaterial } from './floorLook';
import { buildTable, slab, tableMaterials, type TableMaterials } from './models';

interface Standee {
  t: RoomTable;
  spec: TableSpec;
  rocker: Rocker;
  cup: Glass;
  pose: Pose;
  goal: Pose;
  wait: number;
  lean: { l: Lean; t: number } | null;
  hand: number;
  puddle: number;
  wet: number;
  jolt: number;
  tag: HTMLSpanElement;
}

interface Part {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

const css = (name: string, d: string): THREE.Color => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || d);
const PART_KEYS = ['position', 'normal', 'uv'] as const;

/** Flatten a group into one geometry for each material, so a whole room of tables is a handful of draw calls. */
function parts(g: THREE.Object3D): Part[] {
  g.updateMatrixWorld(true);
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (m: THREE.Material, geo: THREE.BufferGeometry): void => {
    const l = by.get(m) ?? [];
    l.push(geo);
    by.set(m, l);
  };
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.geometry as THREE.BufferGeometry;
    const flat = src.index ? src.toNonIndexed() : src.clone();
    flat.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(flat.attributes)) if (!(PART_KEYS as readonly string[]).includes(k)) flat.deleteAttribute(k);
    if (Array.isArray(o.material)) {
      const mats = o.material as THREE.Material[];
      for (const r of src.groups) {
        const piece = new THREE.BufferGeometry();
        for (const k of PART_KEYS) {
          const a = flat.attributes[k];
          piece.setAttribute(k, new THREE.BufferAttribute((a.array as Float32Array).slice(r.start * a.itemSize, (r.start + r.count) * a.itemSize), a.itemSize));
        }
        put(mats[r.materialIndex ?? 0], piece);
      }
    } else {
      flat.clearGroups();
      put(o.material as THREE.Material, flat);
    }
  });
  return [...by].map(([mat, list]) => ({ mat, geo: mergeGeometries(list) as THREE.BufferGeometry }));
}

/** A plain café chair, facing −z, standing on y = 0. */
function buildChair(m: TableMaterials): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, rx = 0): void => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.rotation.x = rx;
    g.add(o);
  };
  add(slab(0.37, 0.36, 0.022, 0.05, 0.003), [m.wood, m.edge], 0, 0.46, 0);
  for (const x of [-0.155, 0.155]) {
    add(new THREE.CylinderGeometry(0.0105, 0.009, 0.44, 8), m.frame, x, 0.22, -0.15);
    add(new THREE.CylinderGeometry(0.0105, 0.009, 0.84, 8), m.frame, x, 0.42, 0.17, 0.05);
  }
  add(slab(0.35, 0.14, 0.014, 0.03, 0.003), [m.wood, m.edge], 0, 0.76, 0.188, Math.PI / 2 + 0.05);
  return g;
}

function buildCup(): { china: THREE.BufferGeometry; coffee: THREE.BufferGeometry } {
  const V = (x: number, y: number): THREE.Vector2 => new THREE.Vector2(x, y);
  const china = new THREE.LatheGeometry([V(0, 0.002), V(0.05, 0.004), V(0.078, 0.012), V(0.078, 0.014), V(0.05, 0.008), V(0.026, 0.008), V(0.03, 0.02), V(0.044, 0.062), V(0.045, 0.078), V(0.042, 0.078), V(0.04, 0.064), V(0.0, 0.02)], 28);
  const coffee = new THREE.CircleGeometry(0.041, 28);
  coffee.rotateX(-Math.PI / 2);
  return { china, coffee };
}

function frameGeometry(w: number, d: number, round: boolean, line: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const h = new THREE.Path();
  if (round) {
    s.absarc(0, 0, w / 2 + line, 0, Math.PI * 2, false);
    h.absarc(0, 0, w / 2, 0, Math.PI * 2, true);
  } else {
    const a = w / 2;
    const b = d / 2;
    s.moveTo(-a - line, -b - line).lineTo(a + line, -b - line).lineTo(a + line, b + line).lineTo(-a - line, b + line).closePath();
    h.moveTo(-a, -b).lineTo(-a, b).lineTo(a, b).lineTo(a, -b).closePath();
  }
  s.holes.push(h);
  const g = new THREE.ShapeGeometry(s, 40);
  g.rotateX(-Math.PI / 2);
  return g;
}

export interface HourTick {
  minute: number;
  done: number;
}

/** The whole room in three dimensions: every table rocks on its own four feet. */
export class RoomStage {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.5, 90);
  private readonly u = floorUniforms();
  private readonly mats = tableMaterials();
  private readonly key: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly tags: HTMLDivElement;
  private ground: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private skirt: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private heights: HeightMap | null = null;
  private heightsDirty = true;
  private readonly kinds = new Map<TableKind, THREE.InstancedMesh[]>();
  private readonly chairs: THREE.InstancedMesh[] = [];
  private readonly china: THREE.InstancedMesh;
  private readonly coffee: THREE.InstancedMesh;
  private readonly spill: THREE.InstancedMesh;
  private readonly shims: THREE.InstancedMesh;
  private readonly marks = new THREE.Group();
  private readonly blue = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false });
  private readonly ink = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false });
  private list: Standee[] = [];
  private room: Room;
  private h: HeightFn = () => 0;
  private floorKey = '';
  private mid = 0;
  private raf = 0;
  private running = false;
  private disposed = false;
  private last = 0;
  private az = -0.5;
  private el = 0.62;
  private dist = 14;
  private azGoal = -0.5;
  private elGoal = 0.62;
  private distGoal = 14;
  private fit = 14;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private slow = 0;
  private opening = -1;
  private stillGoal = 0;
  private hour: { leans: readonly Lean[]; spills: readonly boolean[]; next: number; t: number; seconds: number; tick: (t: HourTick) => void; end: () => void } | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private drag: { id: number; mode: 'table' | 'orbit'; x: number; y: number; s: Standee | null; dx: number; dy: number; moved: boolean } | null = null;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private marksFor = '';
  /** Tables that are about to move, first one first. */
  order: readonly string[] = [];
  selected: string | null = null;
  reduced = false;
  exaggeration = 14;
  onSelect: ((id: string | null) => void) | null = null;
  onMove: ((id: string, p: Pose) => void) | null = null;
  /** Keeps a dragged table inside the room. */
  hold: ((t: RoomTable, dx: number, dy: number) => Pose) | null = null;
  onKnock: ((speed: number, foot: number) => void) | null = null;

  constructor(host: HTMLElement, room: Room) {
    this.room = room;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'stage-canvas';
    host.prepend(this.canvas);
    this.tags = document.createElement('div');
    this.tags.className = 'stage-labels';
    this.tags.setAttribute('aria-hidden', 'true');
    host.append(this.tags);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.06).texture;
    pm.dispose();
    this.hemi = new THREE.HemisphereLight('#ffffff', '#aab4ac', 0.85);
    this.key = new THREE.DirectionalLight('#fff6e8', 2.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    const fill = new THREE.DirectionalLight('#dfe9ff', 0.5);
    fill.position.set(6, 4, 5);
    this.scene.add(this.hemi, this.key, this.key.target, fill, this.marks);

    const c = buildCup();
    const many = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = false): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geo, mat, 80);
      m.count = 0;
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.china = many(c.china, new THREE.MeshStandardMaterial({ color: '#f4f5f2', roughness: 0.35, side: THREE.DoubleSide }), true);
    this.coffee = many(c.coffee, new THREE.MeshStandardMaterial({ color: '#4a2c18', roughness: 0.15 }));
    const pool = new THREE.CircleGeometry(0.1, 30);
    pool.rotateX(-Math.PI / 2);
    this.spill = many(pool, new THREE.MeshStandardMaterial({ color: '#5a3620', roughness: 0.12, transparent: true, opacity: 0.85, depthWrite: false }));
    this.shims = many(new THREE.BoxGeometry(0.07, 1, 0.06), new THREE.MeshStandardMaterial({ color: '#f3f4ef', roughness: 0.8 }), true);
    for (const p of parts(buildChair(this.mats))) {
      const m = new THREE.InstancedMesh(p.geo, p.mat, 330);
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.chairs.push(m);
      this.scene.add(m);
    }
    this.theme();
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.canvas.addEventListener('webglcontextlost', this.lost);
    this.canvas.addEventListener('webglcontextrestored', this.restored);
    document.addEventListener('visibilitychange', this.seen);
  }

  theme(): void {
    const dark = document.documentElement.dataset.theme === 'dark';
    this.u.uInk.value.copy(css('--text-primary', '#12201d'));
    this.u.uBlue.value.copy(css('--accent-primary', '#17408b'));
    this.blue.color.copy(this.u.uBlue.value);
    this.ink.color.copy(this.u.uInk.value);
    const f = css('--stage-floor', '#bfc7c1');
    this.ground?.material.color.copy(f);
    this.skirt?.material.color.copy(f);
    this.hemi.intensity = dark ? 0.55 : 0.85;
    this.key.intensity = dark ? 2.1 : 2.4;
    this.scene.environmentIntensity = dark ? 0.34 : 0.42;
    this.invalidate();
  }

  // ---- the floor -------------------------------------------------------------

  private buildFloor(): void {
    for (const m of [this.ground, this.skirt]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    const { width: W, depth: D } = this.room;
    const cell = Math.max(0.05, Math.sqrt((W * D) / 26000));
    const nx = Math.ceil(W / cell);
    const ny = Math.ceil(D / cell);
    const n = (nx + 1) * (ny + 1);
    const pos = new Float32Array(n * 3);
    const idx = new Uint32Array(nx * ny * 6);
    let k = 0;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const v = j * (nx + 1) + i;
        pos[v * 3] = (i / nx - 0.5) * W;
        pos[v * 3 + 2] = -(j / ny - 0.5) * D;
        if (i < nx && j < ny) {
          idx.set([v, v + 1, v + nx + 1, v + nx + 1, v + 1, v + nx + 2], k);
          k += 6;
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    for (const [name, size] of [['aH', 1], ['aP', 1], ['aG', 2], ['aPG', 2]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.ground = new THREE.Mesh(g, floorMaterial(this.u));
    this.ground.receiveShadow = true;
    this.ground.frustumCulled = false;

    const rim: [number, number, number, number, number][] = [];
    let run = 0;
    const side = (x0: number, y0: number, x1: number, y1: number, nxx: number, nyy: number, m: number): void => {
      for (let i = 0; i <= m; i++) {
        const f = i / m;
        rim.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, nxx, nyy, run + Math.hypot(x1 - x0, y1 - y0) * f]);
      }
      run += Math.hypot(x1 - x0, y1 - y0);
    };
    side(-W / 2, -D / 2, W / 2, -D / 2, 0, -1, nx);
    side(W / 2, -D / 2, W / 2, D / 2, 1, 0, ny);
    side(W / 2, D / 2, -W / 2, D / 2, 0, 1, nx);
    side(-W / 2, D / 2, -W / 2, -D / 2, -1, 0, ny);
    const r = rim.length;
    const wp = new Float32Array(r * 6);
    const wn = new Float32Array(r * 6);
    const wt = new Float32Array(r * 2);
    const ws = new Float32Array(r * 2);
    const wi: number[] = [];
    rim.forEach(([x, y, a, b, s], i) => {
      for (let q = 0; q < 2; q++) {
        const v = i * 2 + q;
        wp.set([x, 0, -y], v * 3);
        wn.set([a, 0, -b], v * 3);
        wt[v] = q ? 0 : 1;
        ws[v] = s;
      }
      if (i < r - 1) wi.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(wp, 3));
    wg.setAttribute('normal', new THREE.BufferAttribute(wn, 3));
    wg.setAttribute('aTop', new THREE.BufferAttribute(wt, 1));
    wg.setAttribute('aS', new THREE.BufferAttribute(ws, 1));
    wg.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(r * 2), 1));
    wg.setAttribute('aP', new THREE.BufferAttribute(new Float32Array(r * 2), 1));
    wg.setIndex(wi);
    this.skirt = new THREE.Mesh(wg, wallMaterial(this.u));
    this.skirt.frustumCulled = false;
    this.scene.add(this.ground, this.skirt);

    const half = Math.max(W, D) / 2;
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -half * 1.25;
    sc.right = sc.top = half * 1.25;
    sc.near = 0.5;
    sc.far = half * 6;
    sc.updateProjectionMatrix();
    this.key.position.set(-half * 1.1, half * 1.9, half * 0.7);
    this.u.uReach.value = Math.hypot(W, D) / 2;
    this.heights?.tex.dispose();
    const per = 0.045;
    this.heights = new HeightMap(this.renderer, Math.min(512, Math.ceil((W + 1.6) / per)), Math.min(512, Math.ceil((D + 1.6) / per)), W / 2 + 0.8, D / 2 + 0.8);
    this.u.uMap.value = this.heights.tex;
    this.u.uHalf.value.set(W / 2 + 0.8, D / 2 + 0.8);
    this.applySize();
    this.theme();
  }

  /** Heights for the picture and for the feet. A made-up floor for practice rooms, the learned one for real rooms. */
  private shape(h: HeightFn, look: number): void {
    if (!this.ground || !this.skirt) return;
    this.h = h;
    this.u.uLook.value = look;
    this.heightsDirty = true;
    const { width: W, depth: D } = this.room;
    let sum = 0;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) sum += h(((i + 0.5) / 12 - 0.5) * W, ((j + 0.5) / 12 - 0.5) * D);
    this.mid = sum / 144;
    const g = this.ground.geometry;
    const p = g.attributes.position as THREE.BufferAttribute;
    const aH = g.attributes.aH as THREE.BufferAttribute;
    const aG = g.attributes.aG as THREE.BufferAttribute;
    const e = 0.012;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = -p.getZ(i);
      aH.setX(i, h(x, y) - this.mid);
      aG.setXY(i, (h(x + e, y) - h(x - e, y)) / (2 * e), (h(x, y + e) - h(x, y - e)) / (2 * e));
    }
    aH.needsUpdate = aG.needsUpdate = true;
    const w = this.skirt.geometry;
    const wp = w.attributes.position as THREE.BufferAttribute;
    const wh = w.attributes.aH as THREE.BufferAttribute;
    let low = 0;
    for (let i = 0; i < wp.count; i++) {
      const v = h(wp.getX(i), -wp.getZ(i)) - this.mid;
      low = Math.min(low, v);
      wh.setX(i, v);
    }
    wh.needsUpdate = true;
    this.u.uBase.value = Math.min(-0.16, (low * this.exaggeration) / 1000 - 0.08);
  }

  // ---- state in ----------------------------------------------------------------

  setRoom(room: Room, floor: Floor | null, learned: HeightFn | null): void {
    const size = `${room.id}:${room.width}:${room.depth}`;
    const fresh = !this.floorKey.startsWith(size);
    this.room = room;
    if (fresh) this.buildFloor();
    const key = `${size}|${floor ? `${floor.kind}${floor.seed}` : `r${room.readings.length}`}`;
    if (key !== this.floorKey) {
      this.floorKey = key;
      if (floor) this.shape((x, y) => floor.h(x, y), lookOf(floor));
      else this.shape(learned ?? (() => 0), 0);
      this.list.forEach((s) => s.rocker.move(this.stops(s.t, s.pose)));
    }
    const old = new Map(this.list.map((s) => [s.t.id, s]));
    this.list = room.tables.map((t) => {
      const was = old.get(t.id);
      if (was && was.t.kind === t.kind) {
        old.delete(t.id);
        const slid = Math.hypot(was.goal.x - t.pose.x, was.goal.y - t.pose.y) + Math.abs(was.goal.a - t.pose.a) > 1e-6;
        const dry = was.t.shim !== t.shim || was.t.status !== t.status;
        was.t = t;
        was.goal = t.pose;
        if (slid) was.wait = Math.max(0, this.order.indexOf(t.id)) * 0.06;
        if (this.reduced) was.pose = t.pose;
        if (dry || slid) was.rocker.move(this.stops(t, was.pose));
        return was;
      }
      const spec = TABLES[t.kind];
      const tag = document.createElement('span');
      tag.className = 'room-tag';
      this.tags.append(tag);
      return { t, spec, rocker: new Rocker(spec, this.stops(t, t.pose)), cup: cup(), pose: t.pose, goal: t.pose, wait: 0, lean: null, hand: 0, puddle: 0, wet: 0, jolt: 0, tag };
    });
    old.forEach((s) => s.tag.remove());
    for (const s of this.list) {
      if (s.tag.textContent !== s.t.label) s.tag.textContent = s.t.label;
      s.tag.dataset.status = s.t.status;
      s.tag.dataset.said = String(room.reports.some((r) => r.table === s.t.label));
    }
    this.count();
    if (fresh) {
      this.fit = this.fitDistance();
      this.dist = this.distGoal = this.fit;
      if (!this.reduced) {
        this.opening = 0;
        this.u.uGrow.value = 0;
      }
    }
    this.marksFor = '';
    this.invalidate();
  }

  private stops(t: RoomTable, p: Pose): ReturnType<typeof stopsFor> {
    const spec = TABLES[t.kind];
    const lift = [0, 0, 0, 0];
    if (this.room.floor) {
      if (t.shim) lift[FOOT_IDS.indexOf(t.shim.foot)] = t.shim.mm;
      return stopsFor(this.h, spec, p, lift);
    }
    // Nobody knows the real floor, so the table rocks by what was measured on it.
    const sign = Math.sign([...this.room.readings].reverse().find((r) => r.tableId === t.id)?.w ?? 1) || 1;
    const w = t.status === 'rocks' ? sign * (t.gap ?? 0) : 0;
    const base = this.h;
    const f = worldFeet(spec, p);
    const now = base(f[0].x, f[0].y) + base(f[2].x, f[2].y) - base(f[1].x, f[1].y) - base(f[3].x, f[3].y);
    const extra = saddleFloor(w - now, spec, p);
    return stopsFor((x, y) => base(x, y) + extra(x, y), spec, p);
  }

  private count(): void {
    const need = new Map<TableKind, number>();
    for (const s of this.list) need.set(s.t.kind, (need.get(s.t.kind) ?? 0) + 1);
    for (const [kind] of need) {
      if (this.kinds.has(kind)) continue;
      const made = parts(buildTable(TABLES[kind], this.mats)).map((p) => {
        const m = new THREE.InstancedMesh(p.geo, p.mat, 80);
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        this.scene.add(m);
        return m;
      });
      this.kinds.set(kind, made);
    }
    this.kinds.forEach((ms, kind) => ms.forEach((m) => (m.count = need.get(kind) ?? 0)));
  }

  setMoves(moves: readonly Move[]): void {
    const key = `${this.selected}|${moves.map((m) => `${m.id}${m.to.x.toFixed(3)}${m.to.y.toFixed(3)}${m.to.a.toFixed(3)}`).join()}`;
    if (key === this.marksFor) return;
    this.marksFor = key;
    this.marks.children.slice().forEach((o) => {
      this.marks.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    });
    const lay = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, a: number, up = 0.03): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, this.y(x, y) + up, -y);
      m.rotation.y = a;
      m.renderOrder = 4;
      this.marks.add(m);
    };
    for (const m of moves) {
      const s = this.list.find((q) => q.t.id === m.id);
      if (!s) continue;
      lay(frameGeometry(s.spec.topW, s.spec.topD, s.spec.round, 0.035), this.blue, m.to.x, m.to.y, m.to.a);
      const dx = m.to.x - s.pose.x;
      const dy = m.to.y - s.pose.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.03) {
        const bar = new THREE.PlaneGeometry(len, 0.03);
        bar.rotateX(-Math.PI / 2);
        lay(bar, this.blue, s.pose.x + dx / 2, s.pose.y + dy / 2, Math.atan2(dy, dx), 0.035);
      }
    }
    const sel = this.list.find((q) => q.t.id === this.selected);
    if (sel) lay(frameGeometry(sel.spec.topW + 0.1, sel.spec.topD + 0.1, sel.spec.round, 0.03), this.ink, sel.goal.x, sel.goal.y, sel.goal.a, 0.026);
    this.invalidate();
  }

  setStillLines(on: boolean): void {
    this.stillGoal = on ? 1 : 0;
    this.invalidate();
  }

  /** Rock one table, as somebody with a phone would. */
  shake(id: string, seconds = 0.9): void {
    const s = this.list.find((q) => q.t.id === id);
    if (!s) return;
    if (this.reduced) return;
    s.hand = seconds;
    this.invalidate();
  }

  /** An hour of guests in a few seconds. Every lean still happens at its real speed. */
  playHour(leans: readonly Lean[], spills: readonly boolean[], seconds: number, tick: (t: HourTick) => void, end: () => void): void {
    this.stopHour();
    this.list.forEach((s) => {
      s.wet = 0;
      s.puddle = 0;
      s.cup.refill();
    });
    if (this.reduced) {
      this.list.forEach((s) => {
        s.wet = leans.some((l, i) => l.table === s.t.id && spills[i]) ? 1 : 0;
        s.puddle = s.wet;
      });
      tick({ minute: 60, done: leans.length });
      end();
      this.invalidate();
      return;
    }
    this.hour = { leans, spills, next: 0, t: 0, seconds, tick, end };
    this.invalidate();
  }
  stopHour(): void {
    const h = this.hour;
    this.hour = null;
    h?.end();
  }

  // ---- loop ------------------------------------------------------------------------

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.ratio = this.slow < 0 ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.applySize();
    const f = this.fitDistance();
    this.distGoal *= f / this.fit;
    this.dist *= f / this.fit;
    this.fit = f;
  }
  private fitDistance(): number {
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const a = this.width / this.height;
    const across = this.room.width * 0.94 + this.room.depth * 0.42;
    const up = this.room.depth * 0.72 + this.room.width * 0.28 + 1;
    return Math.max(across / (2 * half * a), up / (2 * half)) * 1.02 + this.room.depth * 0.28;
  }
  private applySize(): void {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    // The near edge looms, so the picture sits a little above the middle.
    this.camera.setViewOffset(this.width, this.height, 0, this.height * 0.045, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }
  invalidate(): void {
    if (this.disposed || this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const busy = this.step(dt);
    this.draw();
    this.renderer.render(this.scene, this.camera);
    this.placeTags();
    if (dt > 0.036) this.slow++;
    else this.slow = Math.max(0, this.slow - 1);
    if (this.slow > 45 && this.ratio > 0.8) {
      this.slow = 0;
      this.ratio = Math.max(0.75, this.ratio - 0.35);
      this.applySize();
    }
    if ((busy || this.drag) && !document.hidden) this.raf = requestAnimationFrame(this.tick);
    else this.running = false;
  };

  private step(dt: number): boolean {
    let live = ageRipples(this.u, dt);
    const k = 1 - Math.exp(-dt * 7);
    const ease = (v: number, g: number, e = 0.0006): number => (Math.abs(g - v) < e ? g : v + (g - v) * k);
    this.az = ease(this.az, this.azGoal);
    this.el = ease(this.el, this.elGoal);
    this.dist = ease(this.dist, this.distGoal, 0.003);
    this.u.uStill.value = ease(this.u.uStill.value, this.stillGoal, 0.01);
    if (this.az !== this.azGoal || this.el !== this.elGoal || this.dist !== this.distGoal || this.u.uStill.value !== this.stillGoal) live = true;
    if (this.opening >= 0) {
      this.opening += dt;
      const g = Math.min(1, this.opening / 1.1);
      this.u.uGrow.value = 1 - (1 - g) ** 3;
      if (this.opening > 1.5) this.opening = -1;
      live = true;
    }
    if (this.hour) {
      const h = this.hour;
      h.t += dt;
      const minute = Math.min(60, (h.t / h.seconds) * 60);
      while (h.next < h.leans.length && h.leans[h.next].at <= minute) {
        const l = h.leans[h.next];
        const s = this.list.find((q) => q.t.id === l.table);
        if (s) {
          s.lean = { l, t: 0 };
          if (h.spills[h.next]) s.wet = Math.min(1, s.wet + 0.4);
        }
        h.next++;
      }
      h.tick({ minute, done: h.next });
      if (h.t > h.seconds + 1) this.stopHour();
      live = true;
    }
    for (const s of this.list) if (this.stepTable(s, dt, k)) live = true;
    return live;
  }

  private stepTable(s: Standee, dt: number, k: number): boolean {
    let live = false;
    if (s.pose !== s.goal) {
      if (s.wait > 0) s.wait -= dt;
      else {
        const p = s.pose;
        const g = s.goal;
        const far = Math.hypot(g.x - p.x, g.y - p.y) + Math.abs(g.a - p.a);
        s.pose = far < 0.0008 ? g : { x: p.x + (g.x - p.x) * k * 0.8, y: p.y + (g.y - p.y) * k * 0.8, a: p.a + (g.a - p.a) * k * 0.8 };
        s.rocker.move(this.stops(s.t, s.pose));
      }
      live = true;
    }
    const r = s.rocker;
    let torque = 0;
    if (s.lean) {
      s.lean.t += dt;
      const f = press(s.lean.l, s.lean.t);
      if (f) torque = r.torqueAt(f, (s.lean.l.u * s.spec.topW) / 2, (s.lean.l.v * s.spec.topD) / 2);
      if (s.lean.t > s.lean.l.hold + LEAN_TAIL) s.lean = null;
      live = true;
    }
    if (s.hand > 0) {
      s.hand -= dt;
      torque += Math.sin(s.hand * 22) * 40 * Math.pow(s.spec.mass / 14, 0.8) * r.stops.arm;
      live = true;
    }
    if (torque || !r.resting) {
      const n = Math.max(1, Math.round(dt * 240));
      for (let i = 0; i < n; i++) {
        r.step(dt / n, torque, (q) => {
          if (q.speed < 0.012) return;
          s.jolt = 1;
          const f = worldFeet(s.spec, s.pose)[q.foot];
          addRipple(this.u, f.x, f.y, 0.4 + q.speed * 6);
          this.onKnock?.(q.speed, q.foot);
        });
        const lean = r.v * s.spec.height;
        s.cup.step(dt / n, lean * r.stops.nx, lean * r.stops.ny);
      }
      if (!r.resting) live = true;
    } else if (!s.cup.calm) {
      s.cup.step(dt, 0, 0);
      live = true;
    }
    if (Math.abs(s.puddle - s.wet) > 0.01) {
      s.puddle += (s.wet - s.puddle) * Math.min(1, dt * 5);
      live = true;
    } else s.puddle = s.wet;
    if (s.jolt > 0) {
      s.jolt = Math.max(0, s.jolt - dt * 2.6);
      live = true;
    }
    return live;
  }

  private y(x: number, y: number): number {
    return ((this.h(x, y) - this.mid) * this.exaggeration) / 1000;
  }

  private readonly m4 = new THREE.Matrix4();
  private readonly q4 = new THREE.Quaternion();
  private readonly p3 = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly seat = new THREE.Matrix4();

  /** The matrix that stands a table on its feet, tilt included. */
  private basis(s: Standee, out: THREE.Matrix4): void {
    const k = s.rocker.stops;
    const e = this.exaggeration / 1000;
    const c = s.rocker.s * 1000;
    const nor = new THREE.Vector3(-(k.t * k.ux + c * k.nx) * e, 1, (k.t * k.uy + c * k.ny) * e).normalize();
    const X = new THREE.Vector3(Math.cos(s.pose.a), 0, -Math.sin(s.pose.a));
    X.addScaledVector(nor, -X.dot(nor)).normalize();
    const Z = new THREE.Vector3().crossVectors(X, nor);
    out.makeBasis(X, nor, Z);
    let fall = 0;
    if (this.opening >= 0) {
      const at = 0.35 + (this.list.indexOf(s) / Math.max(1, this.list.length)) * 0.45;
      const f = Math.min(1, Math.max(0, (this.opening - at) / 0.32));
      fall = 1.1 * (1 - f * f);
    }
    out.setPosition(s.pose.x, (k.mid - this.mid) * e + fall, -s.pose.y);
  }

  private draw(): void {
    this.u.uE.value = this.exaggeration;
    if (this.stillGoal || this.u.uStill.value > 0) {
      if (this.heightsDirty && this.heights) {
        this.heightsDirty = false;
        this.heights.fill((x, y) => this.h(x, y) - this.mid);
      }
      const s = this.list.find((q) => q.t.id === this.selected) ?? this.list[0];
      if (s) worldFeet(s.spec, { x: 0, y: 0, a: s.pose.a }).forEach((f, i) => this.u.uFeet.value[i].set(f.x, f.y));
    }
    const at = new Map<TableKind, number>();
    let chairs = 0;
    let cups = 0;
    let wet = 0;
    let shims = 0;
    const e = this.exaggeration / 1000;
    for (const s of this.list) {
      this.basis(s, this.m4);
      const i = at.get(s.t.kind) ?? 0;
      at.set(s.t.kind, i + 1);
      const shown = this.opening < 0 || this.m4.elements[13] < 1.0;
      if (!shown) this.m4.scale(new THREE.Vector3(0, 0, 0));
      this.kinds.get(s.t.kind)?.forEach((m) => m.setMatrixAt(i, this.m4));
      const dines = s.t.kind !== 'washer' && s.t.kind !== 'workbench';
      if (dines) {
        const reach = s.t.kind === 'dining' ? s.spec.topD / 2 + 0.16 : s.spec.topW / 2 + 0.16;
        const spots = s.t.kind === 'dining' ? [[-0.36, 0], [0.36, 0], [-0.36, Math.PI], [0.36, Math.PI]] : [[0, Math.PI / 2], [0, -Math.PI / 2]];
        for (const [off, turn] of spots) {
          const a = s.pose.a + turn;
          const x = s.pose.x + Math.sin(a) * reach + Math.cos(s.pose.a) * off;
          const y = s.pose.y - Math.cos(a) * reach + Math.sin(s.pose.a) * off;
          this.q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
          this.seat.compose(this.p3.set(x, this.y(x, y), -y), this.q4, shown ? this.one : new THREE.Vector3(0, 0, 0));
          this.chairs.forEach((m) => m.setMatrixAt(chairs, this.seat));
          chairs++;
        }
      }
      const cx = s.spec.topW * 0.2;
      const cz = -s.spec.topD * 0.16;
      this.seat.makeTranslation(cx, s.spec.height, cz).premultiply(this.m4);
      this.china.setMatrixAt(cups, this.seat);
      // Coffee stays level in the world while the cup leans with the table.
      const k = s.rocker.stops;
      const c = s.rocker.s * 1000;
      const wx = s.cup.sx - (k.t * k.ux + c * k.nx) * e;
      const wy = s.cup.sy - (k.t * k.uy + c * k.ny) * e;
      const ca = Math.cos(s.pose.a);
      const sa = Math.sin(s.pose.a);
      this.q4.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-(wx * ca + wy * sa), 1, -wx * sa + wy * ca).normalize());
      this.seat.compose(this.p3.set(cx, s.spec.height + 0.069, cz), this.q4, this.one).premultiply(this.m4);
      this.coffee.setMatrixAt(cups, this.seat);
      cups++;
      if (s.puddle > 0.02) {
        const z = s.puddle;
        this.seat.compose(this.p3.set(cx + 0.03, s.spec.height + 0.0025, cz + 0.02), this.q4.identity(), new THREE.Vector3(0.5 + z * 1.2, 1, 0.4 + z * 0.8)).premultiply(this.m4);
        this.spill.setMatrixAt(wet++, this.seat);
      }
      if (s.t.shim) {
        const f = worldFeet(s.spec, s.pose)[FOOT_IDS.indexOf(s.t.shim.foot)];
        const t = Math.max(0.012, s.t.shim.mm * e);
        this.q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.pose.a);
        this.seat.compose(this.p3.set(f.x, this.y(f.x, f.y) + t / 2, -f.y), this.q4, new THREE.Vector3(1, t, 1));
        this.shims.setMatrixAt(shims++, this.seat);
      }
    }
    this.kinds.forEach((ms) => ms.forEach((m) => (m.instanceMatrix.needsUpdate = true)));
    for (const [m, n] of [...this.chairs.map((m) => [m, chairs] as const), [this.china, cups] as const, [this.coffee, cups] as const, [this.spill, wet] as const, [this.shims, shims] as const]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
    const ce = Math.cos(this.el);
    this.camera.position.set(Math.sin(this.az) * ce * this.dist, 0.3 + Math.sin(this.el) * this.dist, Math.cos(this.az) * ce * this.dist);
    this.camera.lookAt(0, 0.3, 0);
  }

  private placeTags(): void {
    for (const s of this.list) {
      this.basis(s, this.m4);
      this.p3.set(0, s.spec.height + 0.16, 0).applyMatrix4(this.m4).project(this.camera);
      const x = (this.p3.x * 0.5 + 0.5) * this.width;
      const y = (-this.p3.y * 0.5 + 0.5) * this.height;
      const j = s.jolt > 0 ? Math.sin(s.jolt * 24) * 9 * s.jolt : 0;
      s.tag.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${j.toFixed(1)}deg)`;
      s.tag.style.opacity = this.opening >= 0 && this.opening < 1.1 ? '0' : '1';
      s.tag.dataset.on = String(s.t.id === this.selected);
      s.tag.dataset.wet = String(s.wet > 0);
    }
  }

  // ---- hands --------------------------------------------------------------------------

  private aim(e: PointerEvent, height: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    this.plane.constant = -height;
    const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    return p ? { x: p.x, y: -p.z } : null;
  }
  private hit(e: PointerEvent): Standee | null {
    let best: Standee | null = null;
    let near = Infinity;
    for (const s of this.list) {
      const p = this.aim(e, s.spec.height + ((s.rocker.stops.mid - this.mid) * this.exaggeration) / 1000);
      if (!p) continue;
      const dx = p.x - s.pose.x;
      const dy = p.y - s.pose.y;
      const c = Math.cos(s.pose.a);
      const n = Math.sin(s.pose.a);
      const u = Math.abs(dx * c + dy * n) / (s.spec.topW / 2);
      const v = Math.abs(-dx * n + dy * c) / (s.spec.topD / 2);
      const d = s.spec.round ? Math.hypot(u, v) : Math.max(u, v);
      if (d < 1.06 && d < near) {
        near = d;
        best = s;
      }
    }
    return best;
  }

  private down = (e: PointerEvent): void => {
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.fingers.size === 2) {
      const [a, b] = [...this.fingers.values()];
      this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      this.drag = null;
      return;
    }
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const s = this.hour ? null : this.hit(e);
    const p = s ? this.aim(e, s.spec.height) : null;
    this.drag = { id: e.pointerId, mode: s ? 'table' : 'orbit', x: e.clientX, y: e.clientY, s, dx: p && s ? p.x - s.pose.x : 0, dy: p && s ? p.y - s.pose.y : 0, moved: false };
    this.invalidate();
  };
  private move = (e: PointerEvent): void => {
    if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.fingers.size === 2) {
      const [a, b] = [...this.fingers.values()];
      const now = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 0) this.zoom(this.pinch / now);
      this.pinch = now;
      return;
    }
    const d = this.drag;
    if (!d) {
      if (e.pointerType === 'mouse') this.canvas.style.cursor = this.hit(e) ? 'grab' : 'default';
      return;
    }
    if (e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.moved = true;
    if (d.mode === 'table' && d.s) {
      const p = this.aim(e, d.s.spec.height);
      if (p && this.hold) {
        const to = this.hold(d.s.t, p.x - d.dx - d.s.t.pose.x, p.y - d.dy - d.s.t.pose.y);
        d.s.pose = d.s.goal = to;
        d.s.rocker.move(this.stops(d.s.t, to));
      }
      this.canvas.style.cursor = 'grabbing';
    } else {
      this.azGoal -= (e.clientX - d.x) * 0.005;
      this.elGoal = Math.min(1.45, Math.max(0.18, this.elGoal + (e.clientY - d.y) * 0.004));
      d.x = e.clientX;
      d.y = e.clientY;
    }
    this.invalidate();
  };
  private up = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    this.pinch = 0;
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = '';
    if (!d) return;
    if (d.mode === 'table' && d.s) {
      if (d.moved) this.onMove?.(d.s.t.id, d.s.pose);
      else this.onSelect?.(d.s.t.id === this.selected ? null : d.s.t.id);
    } else if (!d.moved) this.onSelect?.(null);
    this.invalidate();
  };
  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoom(Math.exp(e.deltaY * 0.0011));
  };
  zoom(f: number): void {
    this.distGoal = Math.min(this.fit * 1.35, Math.max(this.fit * 0.28, this.distGoal * f));
    this.invalidate();
  }
  private lost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.running = true;
  };
  private restored = (): void => {
    this.running = false;
    this.heightsDirty = true;
    this.invalidate();
  };
  private seen = (): void => {
    if (!document.hidden) this.invalidate();
  };

  dispose(): void {
    this.hour = null;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.seen);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m: THREE.Material & { map?: THREE.Texture | null }) => {
          m.map?.dispose();
          m.dispose();
        });
      }
    });
    this.heights?.tex.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    this.tags.remove();
  }
}
