import * as THREE from 'three';
import { createRng } from '../core/rng';
import { localFeet, type TableSpec } from '../core/table';
import type { TopKind } from './tops';

const V = THREE.Vector3;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const ASH = { base: '#d9bd93', tint: [150, 108, 62], line: '122,82,44', fleck: '96,62,32', seam: 'rgba(70,44,22,0.35)' };
const WALNUT: typeof ASH = { base: '#7a5338', tint: [70, 40, 22], line: '44,24,12', fleck: '34,18,8', seam: 'rgba(24,12,6,0.5)' };

/** Long grain, a few cathedral arches, no two boards the same. Pale ash unless another timber is given. */
export function woodTexture(seed: number, tone: typeof ASH = ASH): THREE.CanvasTexture {
  const r = createRng(seed);
  const t = canvasTexture(1024, 1024, (g) => {
    g.fillStyle = tone.base;
    g.fillRect(0, 0, 1024, 1024);
    const boards = 5;
    for (let b = 0; b < boards; b++) {
      const x0 = (b * 1024) / boards;
      const bw = 1024 / boards;
      g.save();
      g.beginPath();
      g.rect(x0, 0, bw, 1024);
      g.clip();
      g.fillStyle = `rgba(${tone.tint[0] + r.range(-20, 20)},${tone.tint[1] + r.range(-14, 14)},${tone.tint[2]},${r.range(0.02, 0.16)})`;
      g.fillRect(x0, 0, bw, 1024);
      const cx = x0 + bw * r.range(0.25, 0.75);
      const cy = r.range(-300, 1300);
      for (let i = 0; i < 46; i++) {
        const off = (i / 46) * bw * 1.3;
        g.strokeStyle = `rgba(${tone.line},${r.range(0.05, 0.24)})`;
        g.lineWidth = r.range(0.6, 2.4);
        g.beginPath();
        for (let y = -20; y <= 1044; y += 24) {
          const bend = off * (1 + 0.5 * Math.tanh((y - cy) / 420)) + Math.sin(y * 0.006 + b + i * 0.05) * 6;
          const x = cx + (i % 2 ? bend : -bend);
          if (y < 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      for (let i = 0; i < 260; i++) {
        g.fillStyle = `rgba(${tone.fleck},${r.range(0.05, 0.2)})`;
        g.fillRect(x0 + r.next() * bw, r.next() * 1024, r.range(0.6, 1.4), r.range(6, 34));
      }
      g.restore();
      g.fillStyle = tone.seam;
      g.fillRect(x0 - 0.8, 0, 1.6, 1024);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The cut edge of plywood. */
export function plyTexture(): THREE.CanvasTexture {
  const t = canvasTexture(64, 128, (g) => {
    const plies = 9;
    for (let i = 0; i < plies; i++) {
      g.fillStyle = i % 2 ? '#b08a5a' : '#e2c79d';
      g.fillRect(0, (i * 128) / plies, 64, 128 / plies + 1);
      g.fillStyle = 'rgba(80,50,25,0.35)';
      g.fillRect(0, (i * 128) / plies, 64, 1.2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function stoneTexture(kind: 'terrazzo' | 'marble' | 'slate'): THREE.CanvasTexture {
  const r = createRng(kind === 'terrazzo' ? 7 : kind === 'marble' ? 19 : 23);
  const t = canvasTexture(1024, 1024, (g) => {
    g.fillStyle = kind === 'terrazzo' ? '#e4dfd3' : kind === 'marble' ? '#efede9' : '#434c4b';
    g.fillRect(0, 0, 1024, 1024);
    const dot = (colour: string, size: number): void => {
      const x = r.next() * 1024;
      const y = r.next() * 1024;
      const sides = 5 + Math.floor(r.next() * 3);
      const turn = r.next() * Math.PI;
      g.fillStyle = colour;
      g.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * Math.PI * 2;
        const rad = size * r.range(0.55, 1.25);
        g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      g.fill();
    };
    if (kind === 'terrazzo') {
      const chips = ['#7f8985', '#b9765a', '#38433f', '#aea58f', '#54727c', '#f7f4ec'];
      for (let i = 0; i < 950; i++) dot(chips[Math.floor(r.next() * chips.length)], r.range(3, 15));
      for (let i = 0; i < 2600; i++) dot(chips[Math.floor(r.next() * chips.length)], r.range(1, 2.6));
      return;
    }
    if (kind === 'slate') {
      for (let i = 0; i < 90; i++) {
        g.strokeStyle = `rgba(${r.next() > 0.5 ? '190,205,202' : '10,16,16'},${r.range(0.03, 0.1)})`;
        g.lineWidth = r.range(2, 22);
        const y = r.next() * 1100 - 40;
        g.beginPath();
        g.moveTo(-20, y);
        g.bezierCurveTo(300, y + r.range(-30, 60), 700, y + r.range(-30, 60), 1044, y + r.range(10, 90));
        g.stroke();
      }
      for (let i = 0; i < 4200; i++) dot(`rgba(${r.next() > 0.6 ? '210,222,218' : '8,12,12'},${r.range(0.06, 0.24)})`, r.range(0.8, 2.6));
      return;
    }
    for (let i = 0; i < 40; i++) {
      const x = r.next() * 1024;
      const y = r.next() * 1024;
      const rad = r.range(60, 230);
      const shade = g.createRadialGradient(x, y, 0, x, y, rad);
      shade.addColorStop(0, `rgba(150,155,160,${r.range(0.04, 0.12)})`);
      shade.addColorStop(1, 'rgba(150,155,160,0)');
      g.fillStyle = shade;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let v = 0; v < 11; v++) {
      let x = r.next() * 1024;
      let y = -20;
      let heading = r.range(0.5, 2.3);
      const width = v < 3 ? r.range(2.4, 4.6) : r.range(0.6, 1.8);
      const alpha = v < 3 ? 0.42 : r.range(0.14, 0.34);
      g.lineCap = 'round';
      for (let i = 0; i < 130 && y < 1044; i++) {
        heading = Math.min(2.8, Math.max(0.35, heading + r.range(-0.42, 0.42)));
        const nx = x + Math.cos(heading) * 15;
        const ny = y + Math.sin(heading) * 15;
        g.strokeStyle = `rgba(96,104,112,${alpha * r.range(0.5, 1)})`;
        g.lineWidth = width * r.range(0.4, 1.5);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        x = nx;
        y = ny;
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Lay a new top on the table, and give up the old pictures. */
export function setTop(m: TableMaterials, kind: TopKind): void {
  const timber = kind === 'ash' || kind === 'walnut';
  const face = kind === 'ash' ? woodTexture(41) : kind === 'walnut' ? woodTexture(57, WALNUT) : stoneTexture(kind);
  m.wood.map?.dispose();
  m.wood.map = face;
  m.wood.roughness = timber ? 0.52 : kind === 'slate' ? 0.62 : 0.22;
  if (m.edge.map && m.edge.map !== m.edge.userData.ply) m.edge.map.dispose();
  // Timber shows its plies at the edge. Stone is stone all the way through.
  if (timber) m.edge.map = m.edge.userData.ply as THREE.Texture;
  else {
    const side = stoneTexture(kind);
    side.repeat.set(0.25, 0.03);
    m.edge.map = side;
  }
  m.wood.needsUpdate = m.edge.needsUpdate = true;
}

function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r);
  s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d);
  s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Slab lying flat, top face at y = 0, going down by t. */
function slab(w: number, d: number, t: number, r: number, bevel: number): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, d - bevel * 2, Math.max(0.001, r - bevel)), {
    depth: t - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -t + bevel, 0);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.7) uv.setXY(i, pos.getX(i) / 1.0 + 0.5, pos.getZ(i) / 1.0 + 0.5);
    else uv.setXY(i, (pos.getX(i) + pos.getZ(i)) * 4, -pos.getY(i) / t);
  }
  return g;
}

function strut(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, mat: THREE.Material, sides = 20): THREE.Mesh {
  const len = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(from).add(to).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new V(0, 1, 0), to.clone().sub(from).normalize());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export interface TableMaterials {
  wood: THREE.MeshStandardMaterial;
  edge: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  enamel: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  /** The workbench's legs and shelf stay timber whatever its top is. */
  timber: THREE.MeshStandardMaterial;
}

export function tableMaterials(): TableMaterials {
  const ply = plyTexture();
  const edge = new THREE.MeshStandardMaterial({ map: ply, roughness: 0.7 });
  edge.userData.ply = ply;
  return {
    wood: new THREE.MeshStandardMaterial({ map: woodTexture(41), roughness: 0.52, metalness: 0 }),
    edge,
    timber: new THREE.MeshStandardMaterial({ map: woodTexture(41), roughness: 0.52, metalness: 0 }),
    frame: new THREE.MeshStandardMaterial({ color: '#1c2b2a', roughness: 0.42, metalness: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#101413', roughness: 0.9 }),
    enamel: new THREE.MeshStandardMaterial({ color: '#eef1ee', roughness: 0.32, metalness: 0.05 }),
    dark: new THREE.MeshStandardMaterial({ color: '#25302f', roughness: 0.2, metalness: 0.4 }),
  };
}

/** A table whose feet touch y = 0 at the four corners of its foot rectangle. */
export function buildTable(s: TableSpec, m: TableMaterials): THREE.Group {
  const g = new THREE.Group();
  const feet = localFeet(s).map((f) => new V(f.x, 0, -f.y));
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[]): THREE.Mesh => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = true;
    o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const pads = (): void => {
    for (const f of feet) {
      const p = mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.012, 24), m.rubber);
      p.position.set(f.x, 0.006, f.z);
    }
  };

  if (s.id === 'washer') {
    const body = mesh(slab(s.topW, s.topD, s.height - 0.035, 0.03, 0.008), m.enamel);
    body.position.y = s.height;
    const door = mesh(new THREE.TorusGeometry(0.17, 0.024, 20, 64), m.frame);
    door.position.set(0, 0.4, s.topD / 2 + 0.006);
    const pane = mesh(new THREE.CircleGeometry(0.16, 48), m.dark);
    pane.position.set(0, 0.4, s.topD / 2 + 0.004);
    const panel = mesh(new THREE.BoxGeometry(s.topW * 0.9, 0.07, 0.006), m.dark);
    panel.position.set(0, s.height - 0.08, s.topD / 2 + 0.002);
    const knob = mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.024, 32), m.enamel);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(s.topW * 0.3, s.height - 0.08, s.topD / 2 + 0.014);
    for (const f of feet) {
      const bolt = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.04, 12), m.frame);
      bolt.position.set(f.x, 0.026, f.z);
    }
    pads();
    return g;
  }

  const topT = s.id === 'workbench' ? 0.055 : s.id === 'dining' ? 0.034 : 0.028;
  if (s.round) {
    const r = s.topW / 2;
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(r - 0.006, 0), new THREE.Vector2(r - 0.001, 0.004), new THREE.Vector2(r, 0.01), new THREE.Vector2(r, topT - 0.008), new THREE.Vector2(r - 0.002, topT - 0.002), new THREE.Vector2(r - 0.008, topT), new THREE.Vector2(0, topT)];
    const geo = new THREE.LatheGeometry(pts, 96);
    const uv = geo.attributes.uv;
    const pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getZ(i) + 0.5);
    const top = mesh(geo, m.wood);
    top.position.y = s.height - topT;
    const rim = mesh(new THREE.CylinderGeometry(r + 0.0012, r + 0.0012, 0.011, 96, 1, true), m.frame);
    rim.position.y = s.height - topT / 2;
    const col = mesh(new THREE.CylinderGeometry(0.03, 0.036, s.height - topT - 0.05, 40), m.frame);
    col.position.y = (s.height - topT + 0.05) / 2;
    const cap = mesh(new THREE.CylinderGeometry(0.13, 0.05, 0.02, 40), m.frame);
    cap.position.y = s.height - topT - 0.01;
    const hub = mesh(new THREE.CylinderGeometry(0.04, 0.062, 0.05, 40), m.frame);
    hub.position.y = 0.062;
    for (const f of feet) {
      g.add(strut(new V(f.x, 0.02, f.z), new V(f.x * 0.12, 0.062, f.z * 0.12), 0.013, 0.022, m.frame));
    }
    pads();
    return g;
  }

  const top = mesh(slab(s.topW, s.topD, topT, s.id === 'workbench' ? 0.008 : 0.03, 0.003), [m.wood, m.edge]);
  top.position.y = s.height;
  // Bevelled extrusions keep caps in group 0 and sides in group 1.
  const inset = s.id === 'workbench' ? 1 : 0.88;
  const under = s.height - topT;
  const tops = feet.map((f) => new V(f.x * inset, under, f.z * inset));
  const square = s.id !== 'cafe';
  feet.forEach((f, i) => {
    if (square) {
      const r = s.id === 'workbench' ? 0.05 : 0.036;
      g.add(strut(new V(f.x, 0.008, f.z), tops[i], r * 0.72, r, s.id === 'workbench' ? m.timber : m.frame, 4));
      const last = g.children[g.children.length - 1];
      last.rotateY(Math.PI / 4);
    } else g.add(strut(new V(f.x, 0.008, f.z), tops[i], 0.0115, 0.019, m.frame));
  });
  const bar = s.id === 'workbench' ? 0.09 : 0.05;
  for (let i = 0; i < 4; i++) {
    const a = tops[i];
    const b = tops[(i + 1) % 4];
    const len = a.distanceTo(b);
    const box = mesh(new THREE.BoxGeometry(len, bar, 0.016), s.id === 'workbench' ? m.timber : m.frame);
    box.position.set((a.x + b.x) / 2, under - bar / 2, (a.z + b.z) / 2);
    box.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
  }
  if (s.id === 'workbench') {
    const shelf = mesh(slab(s.footW * 0.98, s.footD * 0.96, 0.022, 0.004, 0.002), [m.timber, m.edge]);
    shelf.position.y = 0.2;
  }
  pads();
  return g;
}

export interface GlassParts {
  group: THREE.Group;
  water: THREE.Mesh;
  /** Set the water surface: slopes in x and z, and how much has been lost (0 to 1). */
  pour: (sx: number, sz: number, lost: number) => void;
}

/** A full glass of water with a surface that can tilt. */
export function buildGlass(): GlassParts {
  const group = new THREE.Group();
  const R = 0.036;
  const H = 0.105;
  const wall = [
    new THREE.Vector2(0, 0.0),
    new THREE.Vector2(R * 0.82, 0.0),
    new THREE.Vector2(R * 0.86, 0.003),
    new THREE.Vector2(R + 0.0015, H),
    new THREE.Vector2(R, H + 0.0012),
    new THREE.Vector2(R - 0.0016, H),
    new THREE.Vector2(R * 0.82, 0.009),
    new THREE.Vector2(0, 0.008),
  ];
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(wall, 56),
    new THREE.MeshPhysicalMaterial({ color: '#eaf4f5', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 1.6 }),
  );
  glass.renderOrder = 3;
  const seg = 48;
  const rings = 5;
  const pos: number[] = [];
  const idx: number[] = [];
  const base = 0.01;
  const level = 0.094;
  const rad = (y: number): number => R * (0.83 + 0.135 * (y / H));
  // Ring 0 is the bottom edge, ring 1 the top edge, then rings toward the centre.
  for (let k = 0; k <= rings + 1; k++) {
    const y = k === 0 ? base : level;
    const f = k <= 1 ? 1 : 1 - (k - 1) / (rings + 0.0001);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * rad(y) * f, y, Math.sin(a) * rad(y) * f);
    }
  }
  for (let k = 0; k <= rings; k++) {
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const a = k * seg + i;
      const b = k * seg + j;
      idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const water = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: '#5f93b8', roughness: 0.06, transparent: true, opacity: 0.72, side: THREE.DoubleSide, envMapIntensity: 1.2 }));
  water.renderOrder = 2;
  group.add(water, glass);
  glass.castShadow = false;
  water.castShadow = true;
  const p = geo.attributes.position as THREE.BufferAttribute;
  const pour = (sx: number, sz: number, lost: number): void => {
    const lv = level - lost * 0.02;
    const top = H - 0.001;
    for (let k = 1; k <= rings + 1; k++) {
      for (let i = 0; i < seg; i++) {
        const n = k * seg + i;
        const x = p.getX(n);
        const z = p.getZ(n);
        const y = lv + sx * x + sz * z;
        p.setY(n, Math.min(top, Math.max(base + 0.01, y)));
      }
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { group, water, pour };
}

const ceramic = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#f4f2eb', roughness: 0.22, metalness: 0.02, side: THREE.DoubleSide });

/** A liquid surface of rings, so that it can lie at any slope. */
function liquid(radius: number, level: number, rim: number, colour: string): { mesh: THREE.Mesh; set: (sx: number, sz: number, y: number) => void } {
  const seg = 48;
  const rings = 4;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= rings; k++) {
    const f = 1 - k / (rings + 0.0001);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * radius * f, level, Math.sin(a) * radius * f);
    }
  }
  for (let k = 0; k < rings; k++) {
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const a = k * seg + i;
      const b = k * seg + j;
      idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.1, metalness: 0.05, side: THREE.DoubleSide }));
  const p = geo.attributes.position as THREE.BufferAttribute;
  const set = (sx: number, sz: number, y: number): void => {
    for (let n = 0; n < p.count; n++) p.setY(n, Math.min(rim, Math.max(0.008, y + sx * p.getX(n) + sz * p.getZ(n))));
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { mesh, set };
}

function lathe(points: readonly (readonly [number, number])[], mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 56), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A cup on its saucer. */
function buildCup(): GlassParts {
  const group = new THREE.Group();
  const china = ceramic();
  const saucer = lathe([[0, 0], [0.04, 0], [0.066, 0.01], [0.068, 0.0125], [0.064, 0.012], [0.04, 0.0045], [0, 0.0045]], china);
  const cup = lathe([[0, 0.004], [0.024, 0.004], [0.036, 0.018], [0.042, 0.064], [0.0405, 0.0655], [0.039, 0.064], [0.034, 0.022], [0.022, 0.011], [0, 0.011]], china);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0044, 12, 32, Math.PI * 1.25), china);
  handle.position.set(0.044, 0.038, 0);
  handle.rotation.z = -Math.PI * 0.62;
  handle.castShadow = true;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.0413, 0.0009, 8, 64), new THREE.MeshStandardMaterial({ color: '#17408b', roughness: 0.3 }));
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.064;
  const tea = liquid(0.0382, 0.052, 0.0635, '#8c4a1a');
  group.add(saucer, cup, handle, band, tea.mesh);
  return { group, water: tea.mesh, pour: (sx, sz, lost) => tea.set(sx, sz, 0.052 - lost * 0.016) };
}

/** A wide bowl, with a few leaves that ride the soup. */
function buildBowl(): GlassParts {
  const group = new THREE.Group();
  const china = ceramic();
  const bowl = lathe([[0, 0], [0.036, 0], [0.038, 0.006], [0.062, 0.018], [0.081, 0.047], [0.079, 0.049], [0.0765, 0.047], [0.058, 0.022], [0.034, 0.011], [0, 0.011]], china);
  const soup = liquid(0.071, 0.037, 0.0465, '#d5701f');
  const leaf = new THREE.MeshStandardMaterial({ color: '#3f7a35', roughness: 0.6 });
  const leaves = [[0.018, 0.012], [-0.026, 0.004], [0.004, -0.03], [-0.008, 0.032], [0.034, -0.018]].map(([x, z], i) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.0062, 7), leaf);
    m.rotation.set(-Math.PI / 2, 0, i * 1.3);
    m.position.set(x, 0.0378, z);
    m.scale.set(1.5, 0.8, 1);
    return m;
  });
  group.add(bowl, soup.mesh, ...leaves);
  const pour = (sx: number, sz: number, lost: number): void => {
    const y = 0.037 - lost * 0.012;
    soup.set(sx, sz, y);
    for (const m of leaves) m.position.y = Math.min(0.0472, y + sx * m.position.x + sz * m.position.z) + 0.0008;
  };
  return { group, water: soup.mesh, pour };
}

export function buildVessel(kind: 'water' | 'tea' | 'soup'): GlassParts {
  return kind === 'tea' ? buildCup() : kind === 'soup' ? buildBowl() : buildGlass();
}

export interface PhoneParts {
  group: THREE.Group;
  draw: (lines: { big: string; small: string; tone: string; trace: number[] }) => void;
}

export function buildPhone(): PhoneParts {
  const group = new THREE.Group();
  const body = new THREE.Mesh(slab(0.074, 0.152, 0.0085, 0.011, 0.0018), new THREE.MeshStandardMaterial({ color: '#1a2322', roughness: 0.3, metalness: 0.6 }));
  body.position.y = 0.0085;
  body.castShadow = true;
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 660;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const shape = roundedRect(0.069, 0.147, 0.009);
  const geo = new THREE.ShapeGeometry(shape, 12);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 0.069 + 0.5, pos.getY(i) / 0.147 + 0.5);
  const screen = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.0088;
  group.add(body, screen);
  const draw: PhoneParts['draw'] = ({ big, small, tone, trace }) => {
    if (!ctx) return;
    ctx.fillStyle = '#f7f8f5';
    ctx.fillRect(0, 0, 320, 660);
    ctx.fillStyle = tone;
    ctx.fillRect(0, 0, 320, 300);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '800 112px "Hepta Slab Variable", serif';
    ctx.fillText(big, 160, 176);
    ctx.font = '600 40px "Public Sans Variable", sans-serif';
    ctx.fillText(small, 160, 244);
    ctx.strokeStyle = tone;
    ctx.lineWidth = 5;
    ctx.beginPath();
    const n = trace.length;
    for (let i = 0; i < n; i++) {
      const x = 24 + (i / Math.max(1, n - 1)) * 272;
      const y = 480 - Math.max(-1, Math.min(1, trace[i])) * 120;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    tex.needsUpdate = true;
  };
  draw({ big: '', small: '', tone: '#17408b', trace: [0, 0] });
  return { group, draw };
}

export { roundedRect, slab, canvasTexture };
