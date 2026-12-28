import type { Floor } from '../core/floor';
import { FloorBelief } from '../core/belief';
import { observations } from '../core/room';
import type { Move } from '../core/planner';
import type { Room, RoomTable } from '../core/schema';
import { FOOT_IDS, localFeet, TABLES, type Pose, type TableSpec } from '../core/table';

export type MapMode = 'none' | 'learned' | 'real' | 'both';

class Field {
  readonly d: Float32Array;
  constructor(
    readonly nx: number,
    readonly ny: number,
    readonly w: number,
    readonly h: number,
    f: (x: number, y: number) => number,
  ) {
    this.d = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) this.d[j * nx + i] = f(-w / 2 + (i * w) / (nx - 1), -h / 2 + (j * h) / (ny - 1));
  }
  at(x: number, y: number): number {
    const u = Math.min(this.nx - 1.001, Math.max(0, ((x + this.w / 2) / this.w) * (this.nx - 1)));
    const v = Math.min(this.ny - 1.001, Math.max(0, ((y + this.h / 2) / this.h) * (this.ny - 1)));
    const i = u | 0;
    const j = v | 0;
    const a = u - i;
    const b = v - j;
    const k = j * this.nx + i;
    const d = this.d;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + this.nx] * (1 - a) + d[k + this.nx + 1] * a) * b;
  }
}

interface Layer {
  img: HTMLCanvasElement;
  lines: Float32Array;
}

interface Shown {
  x: number;
  y: number;
  a: number;
}

const rgb = (c: string): [number, number, number] => {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

/** The room from above: tables you can drag, and a map of where a table would stand. */
export class RoomPlan {
  room: Room;
  selected: string | null = null;
  mode: MapMode = 'none';
  split = 0.5;
  moves: readonly Move[] = [];
  onSelect: ((id: string | null) => void) | null = null;
  onMove: ((id: string, pose: Pose) => void) | null = null;
  onSplit: ((v: number) => void) | null = null;
  reduced = false;

  private floor: Floor | null = null;
  private readonly g: CanvasRenderingContext2D | null;
  private w = 1;
  private h = 1;
  private k = 60;
  private raf = 0;
  private last = 0;
  private shown = new Map<string, Shown>();
  private rock = new Map<string, number>();
  private delay = new Map<string, number>();
  private drag: { id: string; dx: number; dy: number; pose: Pose; moved: boolean } | null = null;
  private splitting = false;
  private layers = new Map<string, Layer>();
  private belief: { key: string; field: Field; sure: Field } | null = null;
  private realField: Field | null = null;
  private clock = 0;
  private readonly ro: ResizeObserver;

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    room: Room,
  ) {
    this.room = room;
    this.g = canvas.getContext('2d');
    this.ro = new ResizeObserver(() => this.size());
    this.ro.observe(host);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    this.size();
  }

  setRoom(room: Room, floor: Floor | null): void {
    const other = room.id !== this.room.id;
    if (other || floor !== this.floor) {
      this.layers.clear();
      this.realField = null;
      this.belief = null;
      if (other) this.shown.clear();
    }
    this.room = room;
    this.floor = floor;
    this.size();
  }

  /** Shake a table for a moment. */
  shake(id: string, seconds = 0.7): void {
    this.rock.set(id, this.clock + seconds);
    this.draw();
  }
  /** Let the tables set off one after the other. */
  stagger(ids: readonly string[]): void {
    ids.forEach((id, i) => this.delay.set(id, this.clock + i * 0.06));
  }
  recolour(): void {
    this.layers.clear();
    this.draw();
  }

  private size(): void {
    const w = this.host.clientWidth;
    const pad = 34;
    const maxH = this.host.clientHeight;
    this.k = Math.max(12, Math.min((w - pad * 2) / this.room.width, (maxH - pad * 2) / this.room.depth));
    this.w = w;
    this.h = maxH;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.g?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  draw(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private X = (x: number): number => this.w / 2 + x * this.k;
  private Y = (y: number): number => this.h / 2 - y * this.k;

  private tick = (now: number): void => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.clock += dt;
    let busy = false;
    for (const t of this.room.tables) {
      const goal = this.drag?.id === t.id ? this.drag.pose : t.pose;
      let s = this.shown.get(t.id);
      if (!s) {
        s = { ...goal };
        this.shown.set(t.id, s);
      }
      if ((this.delay.get(t.id) ?? 0) > this.clock) {
        busy = true;
        continue;
      }
      const q = this.reduced || this.drag?.id === t.id ? 1 : 1 - Math.exp(-dt * 6);
      s.x += (goal.x - s.x) * q;
      s.y += (goal.y - s.y) * q;
      s.a += (goal.a - s.a) * q;
      if (Math.abs(goal.x - s.x) + Math.abs(goal.y - s.y) + Math.abs(goal.a - s.a) > 0.0008) busy = true;
      else Object.assign(s, goal);
      if ((this.rock.get(t.id) ?? 0) > this.clock) busy = true;
    }
    this.paint();
    if (busy || this.drag || this.splitting) {
      this.last = now;
      this.raf = requestAnimationFrame(this.tick);
    }
  };

  // ---- maps -----------------------------------------------------------------

  /** The map is drawn for the selected table's shape and angle, or for a café table. */
  private subject(): { spec: TableSpec; a: number } {
    const t = this.room.tables.find((x) => x.id === this.selected);
    if (t) return { spec: TABLES[t.kind], a: this.shown.get(t.id)?.a ?? t.pose.a };
    return { spec: TABLES[this.room.tables[0]?.kind ?? 'cafe'], a: 0 };
  }

  private fields(which: 'learned' | 'real'): { field: Field; sure: Field | null } | null {
    const { width, depth } = this.room;
    const nx = Math.round(width * 11);
    const ny = Math.round(depth * 11);
    if (which === 'real') {
      if (!this.floor) return null;
      const f = this.floor;
      this.realField ??= new Field(Math.round(width * 18), Math.round(depth * 18), width + 1, depth + 1, (x, y) => f.h(x, y));
      return { field: this.realField, sure: null };
    }
    if (!this.room.readings.length) return null;
    const { spec, a } = this.subject();
    const key = `${this.room.readings.length}:${this.room.updatedAt}:${spec.id}:${a.toFixed(2)}`;
    if (this.belief?.key !== key) {
      const b = new FloorBelief(observations(this.room));
      const zero = new FloorBelief([]).predict(spec, { x: 0, y: 0, a }).sd * b.roughness;
      this.belief = {
        key,
        field: new Field(nx, ny, width + 1, depth + 1, (x, y) => b.height(x, y)),
        sure: new Field(Math.round(width * 3), Math.round(depth * 3), width, depth, (x, y) => b.predict(spec, { x, y, a }).sd / zero),
      };
    }
    return this.belief;
  }

  private layer(which: 'learned' | 'real'): Layer | null {
    const { spec, a } = this.subject();
    const src = this.fields(which);
    if (!src) return null;
    const key = `${which}:${spec.id}:${a.toFixed(2)}:${which === 'learned' ? this.belief?.key : ''}`;
    const old = this.layers.get(key);
    if (old) return old;
    for (const k of this.layers.keys()) if (k.startsWith(which)) this.layers.delete(k);
    const css = getComputedStyle(document.documentElement);
    const blue = rgb(css.getPropertyValue('--accent-primary'));
    const red = rgb(css.getPropertyValue('--status-rock'));
    const { width, depth } = this.room;
    const nx = Math.round(width * 26);
    const ny = Math.round(depth * 26);
    const c = document.createElement('canvas');
    c.width = nx;
    c.height = ny;
    const g = c.getContext('2d');
    const img = g?.createImageData(nx, ny);
    const feet = localFeet(spec).map((f) => ({ x: f.x * Math.cos(a) - f.y * Math.sin(a), y: f.x * Math.sin(a) + f.y * Math.cos(a) }));
    const w = new Float32Array(nx * ny);
    const ease = (e0: number, e1: number, v: number): number => {
      const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    for (let j = 0; j < ny; j++) {
      const y = depth / 2 - (j * depth) / (ny - 1);
      for (let i = 0; i < nx; i++) {
        const x = -width / 2 + (i * width) / (nx - 1);
        const v = src.field.at(x + feet[0].x, y + feet[0].y) - src.field.at(x + feet[1].x, y + feet[1].y) + src.field.at(x + feet[2].x, y + feet[2].y) - src.field.at(x + feet[3].x, y + feet[3].y);
        w[j * nx + i] = v;
        if (!img) continue;
        const m = Math.abs(v);
        const sure = src.sure ? 1 - ease(0.55, 1, src.sure.at(x, y)) : 1;
        const still = 1 - ease(0.26, 0.5, m);
        const o = (j * nx + i) * 4;
        const col = still > 0.02 ? blue : red;
        img.data[o] = col[0];
        img.data[o + 1] = col[1];
        img.data[o + 2] = col[2];
        img.data[o + 3] = Math.round(255 * sure * (still > 0.02 ? 0.5 * still + 0.05 : 0.05 + 0.4 * ease(0.5, 6, m)));
      }
    }
    if (g && img) g.putImageData(img, 0, 0);
    // Zero line by marching squares, in room metres.
    const seg: number[] = [];
    const px = (i: number): number => -width / 2 + (i * width) / (nx - 1);
    const py = (j: number): number => depth / 2 - (j * depth) / (ny - 1);
    for (let j = 0; j + 2 < ny; j += 2) {
      for (let i = 0; i + 2 < nx; i += 2) {
        const q = [w[j * nx + i], w[j * nx + i + 2], w[(j + 2) * nx + i + 2], w[(j + 2) * nx + i]];
        const cut: [number, number][] = [];
        const corner = [
          [i, j],
          [i + 2, j],
          [i + 2, j + 2],
          [i, j + 2],
        ];
        for (let e = 0; e < 4; e++) {
          const v0 = q[e];
          const v1 = q[(e + 1) % 4];
          if (v0 * v1 < 0) {
            const t = v0 / (v0 - v1);
            const c0 = corner[e];
            const c1 = corner[(e + 1) % 4];
            cut.push([px(c0[0] + (c1[0] - c0[0]) * t), py(c0[1] + (c1[1] - c0[1]) * t)]);
          }
        }
        if (cut.length >= 2 && (!src.sure || src.sure.at(cut[0][0], cut[0][1]) < 0.8)) {
          seg.push(cut[0][0], cut[0][1], cut[1][0], cut[1][1]);
          if (cut.length === 4) seg.push(cut[2][0], cut[2][1], cut[3][0], cut[3][1]);
        }
      }
    }
    const out: Layer = { img: c, lines: new Float32Array(seg) };
    this.layers.set(key, out);
    return out;
  }

  private paintLayer(which: 'learned' | 'real', x0: number, x1: number): void {
    const g = this.g;
    const l = this.layer(which);
    if (!g || !l) return;
    const { width, depth } = this.room;
    const left = this.X(-width / 2);
    const top = this.Y(depth / 2);
    g.save();
    g.beginPath();
    g.rect(left + width * this.k * x0, top, width * this.k * (x1 - x0), depth * this.k);
    g.clip();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(l.img, left, top, width * this.k, depth * this.k);
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim();
    g.lineWidth = 1.3;
    g.beginPath();
    for (let i = 0; i < l.lines.length; i += 4) {
      g.moveTo(this.X(l.lines[i]), this.Y(l.lines[i + 1]));
      g.lineTo(this.X(l.lines[i + 2]), this.Y(l.lines[i + 3]));
    }
    g.stroke();
    g.restore();
  }

  // ---- painting -------------------------------------------------------------

  private paint(): void {
    const g = this.g;
    if (!g) return;
    const css = getComputedStyle(document.documentElement);
    const col = (n: string): string => css.getPropertyValue(n).trim();
    const { width, depth } = this.room;
    g.clearRect(0, 0, this.w, this.h);
    const L = this.X(-width / 2);
    const T = this.Y(depth / 2);
    const W = width * this.k;
    const H = depth * this.k;
    g.fillStyle = col('--bg-elevated');
    g.fillRect(L, T, W, H);

    if (this.mode === 'learned') this.paintLayer('learned', 0, 1);
    if (this.mode === 'real') this.paintLayer('real', 0, 1);
    if (this.mode === 'both') {
      this.paintLayer('learned', 0, this.split);
      this.paintLayer('real', this.split, 1);
    }

    // Walls and a metre ruler.
    g.strokeStyle = col('--text-primary');
    g.lineWidth = 2;
    g.strokeRect(L, T, W, H);
    g.lineWidth = 1;
    g.fillStyle = col('--text-secondary');
    g.strokeStyle = col('--text-secondary');
    g.font = '600 11px "Public Sans Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.beginPath();
    for (let m = 0; m <= width + 1e-6; m++) {
      const x = Math.round(L + m * this.k) + 0.5;
      g.moveTo(x, T + H + 4);
      g.lineTo(x, T + H + (m % 2 ? 8 : 11));
      if (m % 2 === 0) g.fillText(m === 0 ? '0 m' : String(m), x, T + H + 14);
    }
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (let m = 0; m <= depth + 1e-6; m++) {
      const y = Math.round(T + H - m * this.k) + 0.5;
      g.moveTo(L - 4, y);
      g.lineTo(L - (m % 2 ? 8 : 11), y);
      if (m % 2 === 0 && m) g.fillText(String(m), L - 14, y);
    }
    g.stroke();

    // Planned moves.
    for (const m of this.moves) {
      const t = this.room.tables.find((q) => q.id === m.id);
      if (!t) continue;
      g.save();
      g.strokeStyle = col('--accent-primary');
      g.lineWidth = 1.5;
      g.setLineDash([4, 3]);
      this.outline(TABLES[t.kind], m.to);
      g.stroke();
      g.restore();
    }

    const drawn = [...this.room.tables].sort((p, q) => Number(p.id === this.selected) - Number(q.id === this.selected));
    for (const t of drawn) this.table(t, col);

    for (const m of this.moves) {
      const x0 = this.X(m.from.x);
      const y0 = this.Y(m.from.y);
      const x1 = this.X(m.to.x);
      const y1 = this.Y(m.to.y);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 3) continue;
      const ux = (x1 - x0) / len;
      const uy = (y1 - y0) / len;
      const reach = (TABLES[this.room.tables.find((q) => q.id === m.id)?.kind ?? 'cafe'].topW / 2) * this.k;
      const ex = x0 + ux * (reach + len);
      const ey = y0 + uy * (reach + len);
      g.fillStyle = col('--accent-primary');
      g.beginPath();
      g.moveTo(ex + ux * 9, ey + uy * 9);
      g.lineTo(ex - uy * 6, ey + ux * 6);
      g.lineTo(ex + uy * 6, ey - ux * 6);
      g.fill();
    }

    if (this.mode === 'both') {
      const x = L + W * this.split;
      g.fillStyle = col('--text-primary');
      g.fillRect(x - 1.5, T - 10, 3, H + 20);
      g.beginPath();
      g.roundRect(x - 13, T + H / 2 - 17, 26, 34, 4);
      g.fill();
      g.strokeStyle = col('--bg-elevated');
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x - 4, T + H / 2 - 7);
      g.lineTo(x - 4, T + H / 2 + 7);
      g.moveTo(x + 4, T + H / 2 - 7);
      g.lineTo(x + 4, T + H / 2 + 7);
      g.stroke();
      g.font = '650 13px "Public Sans Variable", sans-serif';
      g.textBaseline = 'alphabetic';
      g.fillStyle = col('--text-primary');
      g.textAlign = 'right';
      g.fillText('Learned from rocking', x - 12, T - 10);
      g.textAlign = 'left';
      g.fillText('The real floor', x + 12, T - 10);
    }
  }

  private outline(s: TableSpec, p: Pose): void {
    const g = this.g;
    if (!g) return;
    g.beginPath();
    if (s.round) {
      g.arc(this.X(p.x), this.Y(p.y), (s.topW / 2) * this.k, 0, Math.PI * 2);
      return;
    }
    const c = Math.cos(p.a);
    const n = Math.sin(p.a);
    const w = s.topW / 2;
    const d = s.topD / 2;
    [
      [-w, d],
      [w, d],
      [w, -d],
      [-w, -d],
    ].forEach(([x, y], i) => {
      const px = this.X(p.x + x * c - y * n);
      const py = this.Y(p.y + x * n + y * c);
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    });
    g.closePath();
  }

  private table(t: RoomTable, col: (n: string) => string): void {
    const g = this.g;
    const s = this.shown.get(t.id);
    if (!g || !s) return;
    const spec = TABLES[t.kind];
    const until = this.rock.get(t.id) ?? 0;
    const shaking = until > this.clock;
    const phase = shaking && !this.reduced ? Math.sin((until - this.clock) * 24) : 0;
    const pose = { x: s.x + phase * 0.018, y: s.y + phase * 0.018, a: s.a + phase * 0.03 };
    const lifted = this.drag?.id === t.id;
    g.save();
    g.shadowColor = 'rgba(18,32,29,0.35)';
    g.shadowBlur = lifted ? 18 : 6;
    g.shadowOffsetY = lifted ? 10 : 2 + phase * 2;
    g.shadowOffsetX = phase * 4;
    g.fillStyle = shaking ? col('--status-warn-wash') : t.status === 'rocks' ? col('--status-rock-wash') : t.status === 'new' ? col('--bg-surface') : col('--accent-wash');
    this.outline(spec, pose);
    g.fill();
    g.restore();
    const chosen = t.id === this.selected;
    g.strokeStyle = t.status === 'rocks' ? col('--status-rock') : t.status === 'new' ? col('--border-strong') : col('--accent-primary');
    g.lineWidth = chosen ? 3 : 1.5;
    this.outline(spec, pose);
    g.stroke();

    const c = Math.cos(pose.a);
    const n = Math.sin(pose.a);
    const last = t.status === 'rocks' ? [...this.room.readings].reverse().find((r) => r.tableId === t.id) : null;
    localFeet(spec).forEach((f, i) => {
      const inset = spec.round ? 1 : 0.94;
      const x = this.X(pose.x + (f.x * c - f.y * n) * inset);
      const y = this.Y(pose.y + (f.x * n + f.y * c) * inset);
      const loose = last ? (last.w > 0 ? i % 2 === 1 : i % 2 === 0) : false;
      const shim = t.shim?.foot === FOOT_IDS[i];
      g.beginPath();
      g.arc(x, y, Math.max(2.2, this.k * 0.032), 0, Math.PI * 2);
      if (loose) {
        g.strokeStyle = col('--status-rock');
        g.lineWidth = 1.5;
        g.stroke();
      } else {
        g.fillStyle = t.status === 'new' ? col('--border-strong') : col('--accent-primary');
        g.fill();
      }
      if (shim) {
        g.strokeStyle = col('--accent-primary');
        g.lineWidth = 2;
        g.strokeRect(x - 7, y - 7, 14, 14);
      }
    });
    const big = this.k > 44;
    g.fillStyle = col('--text-primary');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `780 ${big ? 17 : 12}px "Hepta Slab Variable", serif`;
    const sub = this.k > 36 && (t.status === 'rocks' || t.status === 'shimmed');
    g.fillText(t.label, this.X(pose.x), this.Y(pose.y) - (sub ? (big ? 7 : 5) : 0));
    if (sub) {
      g.font = `650 ${big ? 11.5 : 9.5}px "Public Sans Variable", sans-serif`;
      g.fillStyle = t.status === 'rocks' ? col('--status-rock') : col('--accent-primary');
      g.fillText(`${(t.status === 'rocks' ? (t.gap ?? 0) : (t.shim?.mm ?? 0)).toFixed(1)}`, this.X(pose.x), this.Y(pose.y) + (big ? 10 : 7));
    }
  }

  // ---- pointer --------------------------------------------------------------

  private spot(e: PointerEvent): { x: number; y: number; px: number; py: number } {
    const r = this.canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    return { x: (px - this.w / 2) / this.k, y: (this.h / 2 - py) / this.k, px, py };
  }
  private hit(x: number, y: number): RoomTable | null {
    for (let i = this.room.tables.length - 1; i >= 0; i--) {
      const t = this.room.tables[i];
      const s = TABLES[t.kind];
      const p = this.shown.get(t.id) ?? t.pose;
      const dx = x - p.x;
      const dy = y - p.y;
      const u = dx * Math.cos(p.a) + dy * Math.sin(p.a);
      const v = -dx * Math.sin(p.a) + dy * Math.cos(p.a);
      if (Math.abs(u) <= s.topW / 2 && Math.abs(v) <= s.topD / 2) return t;
    }
    return null;
  }
  private down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const p = this.spot(e);
    if (this.mode === 'both' && Math.abs(p.x - (-this.room.width / 2 + this.room.width * this.split)) * this.k < 16) {
      this.splitting = true;
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    const t = this.hit(p.x, p.y);
    this.onSelect?.(t?.id ?? null);
    if (t) {
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = { id: t.id, dx: p.x - t.pose.x, dy: p.y - t.pose.y, pose: t.pose, moved: false };
      this.draw();
    }
  };
  private move = (e: PointerEvent): void => {
    const p = this.spot(e);
    if (this.splitting) {
      this.split = Math.min(1, Math.max(0, (p.x + this.room.width / 2) / this.room.width));
      this.onSplit?.(this.split);
      this.draw();
      return;
    }
    if (!this.drag) {
      const nearSplit = this.mode === 'both' && Math.abs(p.x - (-this.room.width / 2 + this.room.width * this.split)) * this.k < 16;
      this.canvas.style.cursor = nearSplit ? 'ew-resize' : this.hit(p.x, p.y) ? 'grab' : '';
      return;
    }
    const d = this.drag;
    const t = this.room.tables.find((q) => q.id === d.id);
    if (!t) return;
    const nx = p.x - d.dx;
    const ny = p.y - d.dy;
    if (!d.moved && Math.hypot(nx - t.pose.x, ny - t.pose.y) * this.k < 4) return;
    d.moved = true;
    const s = TABLES[t.kind];
    const m = Math.min(s.topW, s.topD) / 2;
    d.pose = {
      ...t.pose,
      x: Math.min(this.room.width / 2 - m, Math.max(-this.room.width / 2 + m, nx)),
      y: Math.min(this.room.depth / 2 - m, Math.max(-this.room.depth / 2 + m, ny)),
    };
    this.canvas.style.cursor = 'grabbing';
    this.draw();
  };
  private up = (): void => {
    this.splitting = false;
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = '';
    if (d?.moved) this.onMove?.(d.id, d.pose);
    this.draw();
  };

  png(): HTMLCanvasElement {
    this.paint();
    return this.canvas;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}
