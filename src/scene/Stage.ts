import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { TableSim } from '../state/sim';
import { FOOT_IDS, localFeet, worldFeet, type FootId } from '../core/table';
import { STILL_MM, wobble } from '../core/wobble';
import type { Recipe } from '../core/shim';
import { paperMm } from '../core/shim';
import { addRipple, ageRipples, floorMaterial, floorUniforms, HeightMap, lookOf, setCuts, wallMaterial } from './floorLook';
import { MadeFloor } from '../core/made';
import { buildGlass, buildPhone, buildTable, buildVessel, canvasTexture, setTop, tableMaterials, type GlassParts, type PhoneParts, type TableMaterials } from './models';
import type { TopKind } from './tops';
import { VESSELS, type Drink } from '../core/slosh';

const DISC = 1.16;
const RINGS = 76;
const SPOKES = 220;
const PRINTS = 160;
const CHEER = 140;

export interface LabelTargets {
  feet: Record<FootId, HTMLElement | null>;
  gap: HTMLElement | null;
}

const cssColor = (name: string, fallback: string): THREE.Color => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return new THREE.Color(v || fallback);
};

/** Something that shapes the floor under a finger. */
export interface Brush {
  radius: number;
  start: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  hold: (x: number, y: number, dt: number) => void;
  end: () => void;
}

/** Fast at first, gentle at the end. */
const out = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return 1 - (1 - u) ** 3;
};

/** Draws one TableSim and turns fingers and mice into pushes, turns and slides. */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  private readonly mats: TableMaterials;
  private readonly table = new THREE.Group();
  private readonly props = new THREE.Group();
  private readonly shimGroup = new THREE.Group();
  private body: THREE.Group | null = null;
  private bodyFor = '';
  private readonly floorMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly wallMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly floorUniforms = floorUniforms();
  private readonly dialUniforms = {
    uInk: { value: new THREE.Color() },
    uBlue: { value: new THREE.Color() },
    uRed: { value: new THREE.Color() },
    uBase: { value: new THREE.Color() },
    uMap: { value: null as THREE.DataTexture | null },
    uShow: { value: 1 },
    uSweep: { value: 1 },
  };
  private readonly dialData = new Float32Array(720 * 4);
  private dialFor = '';
  /** Dial, numerals, pointer and marks. Sinks when a floor dips a long way. */
  private readonly base = new THREE.Group();
  private rimLow = 0;
  private readonly pointer: THREE.Mesh;
  private readonly marks: THREE.InstancedMesh;
  private readonly prints: THREE.InstancedMesh;
  private printCount = 0;
  private printNext = 0;
  private lastPrint: { x: number; y: number } | null = null;
  private readonly contact: THREE.Mesh[] = [];
  private readonly gapBar: THREE.Mesh;
  private glass: GlassParts;
  private laid: { top: TopKind; drink: Drink } = { top: 'ash', drink: 'water' };
  private readonly phone: PhoneParts;
  private readonly puddle: THREE.Mesh;
  private readonly key: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly ground: THREE.Mesh;
  private readonly numerals: THREE.Mesh[] = [];
  private raf = 0;
  private lastTime = 0;
  private running = false;
  private disposed = false;
  private floorFor = '';
  private hMid = 0;
  private az = -0.56;
  private el = 0.6;
  private dist = 5.1;
  private azGoal = -0.56;
  private elGoal = 0.6;
  private distGoal = 5.1;
  private shiftX = 0;
  private shiftY = 0;
  private exag = 14;
  private exagGoal = 14;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private slowFrames = 0;
  private phoneTick = 0;
  private hide = 0;
  private hideGoal = 0;
  /** How much of the rocking is shown. With the floor covered, only a paid-for rock may be seen. */
  private felt = 1;
  pushable = true;
  private ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly drag = { mode: 'none' as 'none' | 'press' | 'turn' | 'slide' | 'orbit' | 'brush', id: -1, x: 0, y: 0, angle: 0, px: 0, py: 0, t: 0, moved: false };
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  tool: 'turn' | 'slide' = 'turn';
  /** Set to shape the floor by hand. The table can still be turned. */
  brush: Brush | null = null;
  private brushAt: { x: number; y: number } | null = null;
  private readonly brushRing: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly pin: THREE.Mesh;
  private readonly posts: THREE.Mesh[] = [];
  private heights: HeightMap | null = null;
  private heightsFor = '';
  private stillGoal = 0;
  /** Seconds into the opening scene, or null once it is over. */
  private opening: number | null = null;
  /** Seconds into a change of floor, or null. */
  private change: number | null = null;
  private readonly look = new THREE.Vector3(0, 0.26, 0);
  private readonly lookGoal = new THREE.Vector3(0, 0.26, 0);
  private focused: FootId | null = null;
  private home = { az: -0.56, el: 0.6, dist: 5.1 };
  private shimAge = 9;
  /** Seconds into the rings that run out when a table comes to rest, or null. */
  private cheer: number | null = null;
  private readonly rings: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private airborne = 0;
  onLanded: (() => void) | null = null;
  labels: LabelTargets = { feet: { A: null, B: null, C: null, D: null }, gap: null };
  /** Runs after every drawn frame, for the parts of the page that move with the table. */
  onFrame: (() => void) | null = null;
  onSlow: (() => void) | null = null;

  constructor(
    host: HTMLElement,
    public sim: TableSim,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'stage-canvas';
    host.prepend(this.canvas);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const pm = new THREE.PMREMGenerator(this.renderer);
    const env = new RoomEnvironment();
    this.scene.environment = pm.fromScene(env, 0.06).texture;
    this.scene.environmentIntensity = 0.42;
    pm.dispose();

    this.mats = tableMaterials();
    this.hemi = new THREE.HemisphereLight('#ffffff', '#aab4ac', 0.85);
    this.key = new THREE.DirectionalLight('#fff6e8', 2.5);
    this.key.position.set(-2.2, 3.6, 1.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -1.7;
    sc.right = sc.top = 1.7;
    sc.near = 0.5;
    sc.far = 9;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 5;
    const fill = new THREE.DirectionalLight('#dfe9ff', 0.55);
    fill.position.set(2.8, 1.6, 2.2);
    this.scene.add(this.hemi, this.key, fill);

    this.floorMesh = new THREE.Mesh(this.floorGeometry(), floorMaterial(this.floorUniforms));
    this.floorUniforms.uReach.value = DISC;
    this.floorMesh.receiveShadow = true;
    this.floorMesh.frustumCulled = false;
    this.wallMesh = new THREE.Mesh(this.wallGeometry(), wallMaterial(this.floorUniforms));
    this.wallMesh.frustumCulled = false;
    this.scene.add(this.floorMesh, this.wallMesh);

    const dialTex = new THREE.DataTexture(this.dialData, 720, 1, THREE.RGBAFormat, THREE.FloatType);
    dialTex.wrapS = THREE.RepeatWrapping;
    dialTex.magFilter = THREE.NearestFilter;
    dialTex.minFilter = THREE.NearestFilter;
    this.dialUniforms.uMap.value = dialTex;
    this.base.add(this.buildDial());
    for (let i = 0; i < 8; i++) this.base.add(this.numeral(i * 45));
    this.scene.add(this.base);

    const point = new THREE.Shape();
    point.moveTo(0, 0.034);
    point.lineTo(0.03, -0.028);
    point.lineTo(-0.03, -0.028);
    this.pointer = new THREE.Mesh(new THREE.ExtrudeGeometry(point, { depth: 0.012, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: '#17408b', roughness: 0.5 }));
    this.base.add(this.pointer);

    this.marks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.017, 0.017, 0.008, 24), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 16);
    this.marks.count = 0;
    this.marks.setColorAt(0, new THREE.Color());
    this.base.add(this.marks);

    const print = new THREE.CircleGeometry(0.021, 22);
    print.rotateX(-Math.PI / 2);
    this.prints = new THREE.InstancedMesh(print, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), PRINTS);
    this.prints.count = 0;
    this.prints.frustumCulled = false;
    this.scene.add(this.prints);

    for (let i = 0; i < 4; i++) {
      const g = new THREE.RingGeometry(0.024, 0.036, 40);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      this.contact.push(m);
      this.scene.add(m);
    }
    this.gapBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 10), new THREE.MeshBasicMaterial({ color: '#b3321b' }));
    this.scene.add(this.gapBar);

    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3));
    this.brushRing = new THREE.LineLoop(ringGeo, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.85 }));
    this.brushRing.frustumCulled = false;
    this.brushRing.visible = false;
    const pinGeo = new THREE.RingGeometry(0.012, 0.022, 32);
    pinGeo.rotateX(-Math.PI / 2);
    this.pin = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.pin.visible = false;
    this.scene.add(this.brushRing, this.pin);
    const steel = new THREE.MeshStandardMaterial({ color: '#8f9a97', roughness: 0.32, metalness: 0.85 });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 1, 18), steel);
      m.castShadow = true;
      m.visible = false;
      this.posts.push(m);
      this.scene.add(m);
    }

    for (let k = 0; k < 2; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CHEER * 2 * 3), 3));
      const idx: number[] = [];
      for (let i = 0; i < CHEER; i++) {
        const a = i * 2;
        const b = ((i + 1) % CHEER) * 2;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
      geo.setIndex(idx);
      const ring = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
      ring.frustumCulled = false;
      ring.visible = false;
      this.rings.push(ring);
      this.scene.add(ring);
    }

    this.glass = buildGlass();
    this.phone = buildPhone();
    this.puddle = new THREE.Mesh(new THREE.CircleGeometry(0.06, 40), new THREE.MeshPhysicalMaterial({ color: '#7fa5bd', transparent: true, opacity: 0, roughness: 0.02, clearcoat: 1, depthWrite: false }));
    this.puddle.rotation.x = -Math.PI / 2;
    this.puddle.scale.set(1.4, 1, 1);
    this.props.add(this.glass.group, this.phone.group, this.puddle);
    this.table.add(this.props);
    this.scene.add(this.table, this.shimGroup);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3.9, 3.9),
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        map: canvasTexture(256, 256, (g) => {
          const r = g.createRadialGradient(128, 128, 60, 128, 128, 126);
          r.addColorStop(0, 'rgba(10,24,20,0.5)');
          r.addColorStop(0.42, 'rgba(10,24,20,0.3)');
          r.addColorStop(0.7, 'rgba(10,24,20,0.09)');
          r.addColorStop(1, 'rgba(10,24,20,0)');
          g.fillStyle = r;
          g.fillRect(0, 0, 256, 256);
        }),
      }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.2;
    this.ground.renderOrder = -1;
    this.scene.add(this.ground);

    this.theme();
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.canvas.addEventListener('webglcontextlost', this.lost);
    this.canvas.addEventListener('webglcontextrestored', this.restored);
    document.addEventListener('visibilitychange', this.visible);
  }

  // ---- building -------------------------------------------------------------

  private floorGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = 1 + RINGS * SPOKES;
    const pos = new Float32Array(n * 3);
    const idx: number[] = [];
    for (let r = 1; r <= RINGS; r++) {
      const rad = (DISC * r) / RINGS;
      for (let s = 0; s < SPOKES; s++) {
        const a = (s / SPOKES) * Math.PI * 2;
        const i = 1 + (r - 1) * SPOKES + s;
        pos[i * 3] = Math.cos(a) * rad;
        pos[i * 3 + 2] = -Math.sin(a) * rad;
        const t = 1 + (r - 1) * SPOKES + ((s + 1) % SPOKES);
        if (r === 1) idx.push(0, i, t);
        else {
          const i0 = i - SPOKES;
          const t0 = t - SPOKES;
          idx.push(i0, i, t0, t0, i, t);
        }
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aP', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aG', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('aPG', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setIndex(idx);
    return g;
  }

  private wallGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = SPOKES + 1;
    const pos = new Float32Array(n * 2 * 3);
    const nor = new Float32Array(n * 2 * 3);
    const top = new Float32Array(n * 2);
    const run = new Float32Array(n * 2);
    const idx: number[] = [];
    for (let s = 0; s < n; s++) {
      const a = (s / SPOKES) * Math.PI * 2;
      for (let k = 0; k < 2; k++) {
        const i = s * 2 + k;
        pos.set([Math.cos(a) * DISC, 0, -Math.sin(a) * DISC], i * 3);
        nor.set([Math.cos(a), 0, -Math.sin(a)], i * 3);
        top[i] = k ? 0 : 1;
        run[i] = a * DISC;
      }
      if (s < SPOKES) {
        const i = s * 2;
        idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
    g.setAttribute('aS', new THREE.BufferAttribute(run, 1));
    g.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
    g.setAttribute('aP', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
    g.setIndex(idx);
    return g;
  }

  private buildDial(): THREE.Mesh {
    const inner = DISC + 0.035;
    const outer = DISC + 0.215;
    const g = new THREE.RingGeometry(inner, outer, 240, 1);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.dialUniforms, uIn: { value: inner }, uOut: { value: outer } },
      transparent: true,
      vertexShader: `varying vec2 vP; void main(){ vP = vec2(position.x, -position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
uniform vec3 uInk, uBlue, uRed, uBase; uniform float uIn, uOut, uShow, uSweep; uniform sampler2D uMap; varying vec2 vP;
const float PI = 3.14159265;
float tick(float deg, float every, float width, float r){ float d = abs(fract(deg/every - 0.5) - 0.5) * every; float arc = d * PI / 180.0 * r; float w = fwidth(arc) * 0.75; return 1.0 - smoothstep(width - w, width + w, arc); }
void main(){
  float r = length(vP); float a = atan(vP.y, vP.x) + PI * 0.5; float deg = degrees(a); if (deg < 0.0) deg += 360.0;
  float t = (r - uIn) / (uOut - uIn);
  vec3 c = uBase;
  float band = smoothstep(0.02, 0.05, t) * (1.0 - smoothstep(0.27, 0.30, t));
  float u = deg * 2.0; float i = floor(u); float f = u - i;
  float w = mix(texture2D(uMap, vec2((i + 0.5) / 720.0, 0.5)).r, texture2D(uMap, vec2((mod(i + 1.0, 720.0) + 0.5) / 720.0, 0.5)).r, f);
  float still = 1.0 - smoothstep(0.24, 0.42, w);
  vec3 heat = mix(uBase, uRed, 0.10 + 0.62 * smoothstep(0.3, 5.0, w));
  c = mix(c, mix(heat, uBlue, still), band * uShow);
  c = mix(c, uInk, 0.16 * band * (1.0 - uShow));
  float seg = step(0.36, t);
  float k = tick(deg, 5.0, 0.0011, r) * step(t, 0.50) * 0.55;
  k = max(k, tick(deg, 15.0, 0.0014, r) * step(t, 0.58) * 0.8);
  k = max(k, tick(deg, 45.0, 0.0024, r) * step(t, 0.64));
  c = mix(c, uInk, k * seg);
  float e = fwidth(t);
  float alpha = smoothstep(0.0, e * 1.5, t) * (1.0 - smoothstep(1.0 - e * 1.5, 1.0, t));
  alpha *= smoothstep(deg / 360.0 - 0.02, deg / 360.0, uSweep * 1.03);
  gl_FragColor = vec4(c, alpha);
  #include <colorspace_fragment>
}`,
    });
    const mesh = new THREE.Mesh(g, m);
        mesh.renderOrder = 0;
    return mesh;
  }

  private numeral(deg: number): THREE.Mesh {
    const tex = canvasTexture(256, 128, (g) => {
      g.clearRect(0, 0, 256, 128);
      g.fillStyle = '#ffffff';
      g.font = '700 74px "Hepta Slab Variable", Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`${deg}°`, 134, 68);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    const a = -Math.PI / 2 + (deg * Math.PI) / 180;
    const r = DISC + 0.176;
    m.position.set(Math.cos(a) * r, 0.0025, -Math.sin(a) * r);
    m.rotation.set(-Math.PI / 2, 0, (deg * Math.PI) / 180);
    m.renderOrder = 1;
    this.numerals.push(m);
    return m;
  }

  /** Redraw numerals once the display face has loaded. */
  refreshType(): void {
    this.numerals.forEach((m, i) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      const c = mat.map?.image as HTMLCanvasElement | undefined;
      const g = c?.getContext('2d');
      if (!g || !mat.map) return;
      g.clearRect(0, 0, 256, 128);
      g.fillStyle = '#ffffff';
      g.font = '700 74px "Hepta Slab Variable", Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`${i * 45}°`, 134, 68);
      mat.map.needsUpdate = true;
    });
    this.invalidate();
  }

  theme(): void {
    const ink = cssColor('--text-primary', '#12201d');
    const blue = cssColor('--accent-primary', '#17408b');
    const red = cssColor('--status-rock', '#b3321b');
    const dark = document.documentElement.dataset.theme === 'dark';
    this.floorUniforms.uInk.value.copy(ink);
    this.floorUniforms.uBlue.value.copy(blue);
    this.dialUniforms.uInk.value.copy(ink);
    this.dialUniforms.uBlue.value.copy(blue);
    this.dialUniforms.uRed.value.copy(red);
    this.dialUniforms.uBase.value.copy(cssColor('--bg-elevated', '#f7f8f5'));
    const floor = cssColor('--stage-floor', '#c9cfca');
    this.floorMesh.material.color.copy(floor);
    this.wallMesh.material.color.copy(floor);
    (this.pointer.material as THREE.MeshStandardMaterial).color.copy(blue);
    (this.prints.material as THREE.MeshBasicMaterial).color.copy(blue);
    (this.gapBar.material as THREE.MeshBasicMaterial).color.copy(red);
    (this.pin.material as THREE.MeshBasicMaterial).color.copy(ink);
    this.brushRing.material.color.copy(ink);
    for (const ring of this.rings) ring.material.color.copy(blue);
    this.numerals.forEach((n) => (n.material as THREE.MeshBasicMaterial).color.copy(ink));
    this.hemi.intensity = dark ? 0.55 : 0.85;
    this.key.intensity = dark ? 2.2 : 2.5;
    this.scene.environmentIntensity = dark ? 0.34 : 0.42;
    (this.ground.material as THREE.MeshBasicMaterial).opacity = dark ? 0.9 : 0.75;
    this.invalidate();
  }

  // ---- state in -------------------------------------------------------------

  setSim(sim: TableSim): void {
    this.sim = sim;
    this.invalidate();
  }
  setExaggeration(e: number): void {
    this.exagGoal = e;
    this.invalidate();
  }
  setHidden(h: boolean): void {
    this.hideGoal = h ? 1 : 0;
    if (h && this.hide === 0 && !this.floorFor) this.hide = 1;
    this.invalidate();
  }
  /** Shift the picture sideways and up by a share of the frame, to leave room for text. */
  setShift(x: number, y: number): void {
    this.shiftX = x;
    this.shiftY = y;
    this.applySize();
  }
  setView(az: number, el: number, dist: number, now = false): void {
    this.azGoal = az;
    this.elGoal = el;
    this.distGoal = dist;
    this.home = { az, el, dist };
    this.focused = null;
    this.lookGoal.set(0, 0.26, 0);
    if (now) {
      this.az = az;
      this.el = el;
      this.dist = dist;
      this.look.copy(this.lookGoal);
    }
    this.invalidate();
  }

  /** Bring the eye down to one foot, or back out again. */
  setFocus(foot: FootId | null): void {
    if (foot === this.focused) return;
    this.focused = foot;
    if (!foot) {
      this.lookGoal.set(0, 0.26, 0);
      this.azGoal = this.home.az;
      this.elGoal = this.home.el;
      this.distGoal = this.home.dist;
    } else {
      const f = worldFeet(this.sim.spec, this.sim.pose)[FOOT_IDS.indexOf(foot)];
      this.lookGoal.set(f.x * 0.9, this.y(f.x, f.y) + 0.1, -f.y * 0.9);
      // Stand on the outside of that leg and look in, but turn the short way.
      const out = Math.atan2(f.x, -f.y);
      let turn = out - this.azGoal + 0.32;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      this.azGoal += turn;
      this.elGoal = 0.3;
      this.distGoal = 2.25;
    }
    this.invalidate();
  }

  /** Draw where this table would stand still, for every place on the floor at the present angle. */
  setStillLines(on: boolean): void {
    this.stillGoal = on ? 1 : 0;
    this.invalidate();
  }

  /** The floor rises, the dial is drawn, the table is set down and rocks. */
  playOpening(): void {
    if (this.sim.reduced) return;
    this.opening = 0;
    this.floorUniforms.uGrow.value = 0;
    this.dialUniforms.uSweep.value = 0;
    this.invalidate();
  }

  /** The table has come to rest: two rings run out over the floor from under it. */
  celebrate(): void {
    // Over a covered floor the rings would draw its shape.
    if (this.sim.reduced || this.hideGoal > 0 || this.opening !== null) return;
    this.cheer = 0;
    for (let i = 0; i < 4; i++) this.ripple(i, 0.03);
    this.invalidate();
  }

  private drawCheer(dt: number): boolean {
    if (this.cheer === null) return false;
    const t = (this.cheer += dt);
    const { x: cx, y: cy } = this.sim.pose;
    const from = Math.hypot(this.sim.spec.footW, this.sim.spec.footD) / 2;
    this.rings.forEach((ring, k) => {
      const u = (t - k * 0.17) / 0.95;
      ring.visible = u > 0 && u < 1 && this.hideGoal === 0;
      if (!ring.visible) return;
      const r = from + (DISC - from) * out(u);
      const half = 0.016 * (1 - u) + 0.003;
      const p = ring.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < CHEER; i++) {
        const a = (i / CHEER) * Math.PI * 2;
        for (let side = 0; side < 2; side++) {
          let x = cx + Math.cos(a) * (r + (side ? half : -half));
          let y = cy + Math.sin(a) * (r + (side ? half : -half));
          // Stop at the edge of the floor.
          const d = Math.hypot(x, y);
          if (d > DISC) {
            x *= DISC / d;
            y *= DISC / d;
          }
          p.setXYZ(i * 2 + side, x, this.y(x, y) + 0.004, -y);
        }
      }
      p.needsUpdate = true;
      ring.material.opacity = (1 - u) * (k ? 0.45 : 0.85);
    });
    if (t > 1.15) {
      this.cheer = null;
      for (const ring of this.rings) ring.visible = false;
      return false;
    }
    return true;
  }

  /** A foot has met the floor. */
  ripple(foot: number, speed: number): void {
    if (this.sim.reduced) return;
    const f = worldFeet(this.sim.spec, this.sim.pose)[foot];
    addRipple(this.floorUniforms, f.x, f.y, 0.25 + speed * 9);
    this.invalidate();
  }
  clearPrints(): void {
    this.printCount = 0;
    this.printNext = 0;
    this.prints.count = 0;
    this.lastPrint = null;
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    if (!this.ratio || this.slowFrames < 0) this.ratio = 1;
    if (this.ratio === 1) this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.applySize();
  }
  private applySize(): void {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.setViewOffset(this.width, this.height, -this.shiftX * this.width, -this.shiftY * this.height, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  // ---- loop -----------------------------------------------------------------

  invalidate(): void {
    if (this.disposed || this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const airborne = this.opening !== null || this.change !== null;
    const busy = this.sim.update(airborne ? 0 : dt);
    let settling = this.ease(dt);
    if (this.stage(dt)) settling = true;
    if (ageRipples(this.floorUniforms, dt * this.sim.rate)) settling = true;
    if (this.brushAt && this.drag.mode === 'brush') {
      this.brush?.hold(this.brushAt.x, this.brushAt.y, dt);
      settling = true;
    }
    this.sync(dt);
    if (this.drawCheer(dt)) settling = true;
    this.renderer.render(this.scene, this.camera);
    this.place();
    this.onFrame?.();
    this.watchSpeed(dt);
    if ((busy || settling || this.drag.mode !== 'none') && !document.hidden) this.raf = requestAnimationFrame(this.tick);
    else this.running = false;
  };

  /** Runs the opening scene and the change from one floor to the next. */
  private stage(dt: number): boolean {
    const u = this.floorUniforms;
    if (this.opening !== null) {
      const t = (this.opening += dt);
      u.uGrow.value = out(t / 0.95);
      this.dialUniforms.uSweep.value = out((t - 0.25) / 0.9);
      this.numerals.forEach((m, i) => {
        (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, Math.max(0, (t - 0.4 - i * 0.07) / 0.2));
      });
      // Free fall over 0.42 s, from rest.
      const fall = Math.min(1, Math.max(0, (t - 0.62) / 0.42));
      this.airborne = 0.72 * (1 - fall * fall);
      this.table.visible = t > 0.56;
      if (fall >= 1) {
        this.opening = null;
        this.land(0.16);
      }
      return true;
    }
    if (this.change !== null) {
      const t = (this.change += dt);
      u.uMorph.value = Math.min(1, t / 0.62);
      const k = Math.min(1, t / 0.5);
      this.airborne = 0.2 * 4 * k * (1 - k);
      if (t >= 0.62) {
        this.change = null;
        this.land(0.1);
      }
      return true;
    }
    if (this.shimAge < 1.2) {
      this.shimAge += dt;
      return true;
    }
    return false;
  }

  private land(v: number): void {
    this.airborne = 0;
    this.table.visible = true;
    this.floorUniforms.uGrow.value = 1;
    this.floorUniforms.uMorph.value = 1;
    this.dialUniforms.uSweep.value = 1;
    for (let i = 0; i < 4; i++) this.ripple(i, 0.05);
    this.sim.kick(v);
    this.onLanded?.();
  }

  private watchSpeed(dt: number): void {
    if (dt > 0.034) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > 45 && this.ratio > 0.75) {
      this.slowFrames = 0;
      this.ratio = Math.max(0.75, this.ratio - 0.35);
      if (this.ratio <= 1 && this.key.shadow.mapSize.x > 1024) {
        this.key.shadow.mapSize.set(1024, 1024);
        this.key.shadow.map?.dispose();
        this.key.shadow.map = null;
      }
      this.applySize();
      this.onSlow?.();
    }
  }

  private ease(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 7);
    const step = (v: number, g: number): number => (Math.abs(g - v) < 0.0005 ? g : v + (g - v) * k);
    this.az = step(this.az, this.azGoal);
    this.el = step(this.el, this.elGoal);
    this.dist = step(this.dist, this.distGoal);
    this.exag = Math.abs(this.exagGoal - this.exag) < 0.02 ? this.exagGoal : this.exag + (this.exagGoal - this.exag) * k;
    this.hide = Math.abs(this.hideGoal - this.hide) < 0.005 ? this.hideGoal : this.hide + (this.hideGoal - this.hide) * k * 0.55;
    const u = this.floorUniforms;
    u.uStill.value = Math.abs(this.stillGoal - u.uStill.value) < 0.01 ? this.stillGoal : u.uStill.value + (this.stillGoal - u.uStill.value) * k;
    const far = this.look.distanceTo(this.lookGoal);
    if (far < 0.0006) this.look.copy(this.lookGoal);
    else this.look.lerp(this.lookGoal, k);
    const show = this.hideGoal === 0 || this.sim.rockedByHand ? 1 : 0;
    this.felt = Math.abs(show - this.felt) < 0.01 ? show : this.felt + (show - this.felt) * k * 1.6;
    return far > 0 || u.uStill.value !== this.stillGoal || this.felt !== show || this.az !== this.azGoal || this.el !== this.elGoal || this.dist !== this.distGoal || this.exag !== this.exagGoal || this.hide !== this.hideGoal;
  }

  private loadFloor(): void {
    const { floor } = this.sim;
    const key = `${floor.kind}:${floor.seed}:${floor.version}`;
    if (key === this.floorFor) return;
    const made = floor instanceof MadeFloor;
    const morph = this.floorFor !== '' && !made && !this.sim.reduced && this.opening === null && this.hide < 0.5;
    this.floorFor = key;
    const g = this.floorMesh.geometry;
    const u = this.floorUniforms;
    u.uLookOld.value = u.uLook.value;
    u.uLook.value = lookOf(floor);
    setCuts(u, floor);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const aH = g.attributes.aH as THREE.BufferAttribute;
    const aG = g.attributes.aG as THREE.BufferAttribute;
    const aP = g.attributes.aP as THREE.BufferAttribute;
    const aPG = g.attributes.aPG as THREE.BufferAttribute;
    if (morph) {
      (aP.array as Float32Array).set(aH.array as Float32Array);
      (aPG.array as Float32Array).set(aG.array as Float32Array);
      aP.needsUpdate = true;
      aPG.needsUpdate = true;
      this.change = 0;
      u.uMorph.value = 0;
    } else if (this.change === null) u.uMorph.value = 1;
    let sum = 0;
    let n = 0;
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        sum += floor.h(i * 0.08, j * 0.08);
        n++;
      }
    this.hMid = sum / n;
    const e = 0.008;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = -pos.getZ(i);
      aH.setX(i, floor.h(x, y) - this.hMid);
      aG.setXY(i, (floor.h(x + e, y) - floor.h(x - e, y)) / (2 * e), (floor.h(x, y + e) - floor.h(x, y - e)) / (2 * e));
    }
    aH.needsUpdate = true;
    aG.needsUpdate = true;
    const w = this.wallMesh.geometry;
    const wp = w.attributes.position as THREE.BufferAttribute;
    const wh = w.attributes.aH as THREE.BufferAttribute;
    if (morph) {
      const old = w.attributes.aP as THREE.BufferAttribute;
      (old.array as Float32Array).set(wh.array as Float32Array);
      old.needsUpdate = true;
    }
    this.rimLow = 0;
    for (let i = 0; i < wp.count; i++) {
      const v = floor.h(wp.getX(i), -wp.getZ(i)) - this.hMid;
      this.rimLow = Math.min(this.rimLow, v);
      wh.setX(i, v);
    }
    wh.needsUpdate = true;
    this.clearPrints();
    this.dialFor = '';
  }

  /** The lookup picture for still lines. Only worked out while somebody is looking at them. */
  private loadHeights(): void {
    const u = this.floorUniforms;
    if (this.stillGoal === 0 && u.uStill.value < 0.01) return;
    this.heights ??= new HeightMap(this.renderer, 224, 224, 1.95, 1.95);
    u.uMap.value = this.heights.tex;
    if (this.heightsFor !== this.floorFor) {
      this.heightsFor = this.floorFor;
      const { floor } = this.sim;
      this.heights.fill((x, y) => floor.h(x, y) - this.hMid);
    }
    const s = this.sim;
    worldFeet(s.spec, { x: 0, y: 0, a: s.pose.a }).forEach((f, i) => u.uFeet.value[i].set(f.x, f.y));
  }

  private loadDial(): void {
    const s = this.sim;
    const key = `${this.floorFor}:${s.spec.id}:${s.pose.x.toFixed(3)}:${s.pose.y.toFixed(3)}`;
    if (key === this.dialFor) return;
    this.dialFor = key;
    for (let i = 0; i < 720; i++) {
      const a = (i / 720) * Math.PI * 2;
      this.dialData[i * 4] = Math.abs(wobble(s.h, s.spec, { x: s.pose.x, y: s.pose.y, a }));
    }
    if (this.dialUniforms.uMap.value) this.dialUniforms.uMap.value.needsUpdate = true;
  }

  private loadBody(): void {
    const id = this.sim.spec.id;
    if (id === this.bodyFor) return;
    this.bodyFor = id;
    if (this.body) {
      this.table.remove(this.body);
      this.body.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.body = buildTable(this.sim.spec, this.mats);
    this.table.add(this.body);
    const s = this.sim.spec;
    this.props.position.y = s.height;
    this.placeVessel();
    this.phone.group.position.set(-s.topW * 0.12, 0, s.topD * 0.1);
    this.phone.group.rotation.y = 0.05;
  }

  private placeVessel(): void {
    const s = this.sim.spec;
    this.glass.group.position.set(s.topW * 0.27, 0, -s.topD * 0.2);
    this.puddle.position.set(s.topW * 0.27, 0.0012, -s.topD * 0.2);
  }

  /** What the top is made of, and what stands on it. */
  setTable(top: TopKind, drink: Drink): void {
    if (top !== this.laid.top) setTop(this.mats, top);
    if (drink !== this.laid.drink) {
      this.props.remove(this.glass.group);
      this.glass.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      });
      this.glass = buildVessel(drink);
      this.props.add(this.glass.group);
      (this.puddle.material as THREE.MeshPhysicalMaterial).color.set(drink === 'tea' ? '#8c4a1a' : drink === 'soup' ? '#c9671c' : '#7fa5bd');
      this.placeVessel();
    }
    this.laid = { top, drink };
    this.invalidate();
  }

  private shimFor = '';
  private loadShim(): void {
    const shim = this.sim.shim;
    const key = shim ? `${shim.foot}:${shim.mm.toFixed(3)}:${shim.recipe ? JSON.stringify(shim.recipe.pieces.map((p) => [p.item.id, p.count])) + shim.recipe.folds : ''}` : '';
    if (key === this.shimFor) return;
    this.shimFor = key;
    this.shimGroup.clear();
    if (!shim) return;
    buildShim(shim.recipe, shim.mm).forEach((m) => {
      m.userData.y = m.position.y;
      this.shimGroup.add(m);
    });
    this.shimAge = this.sim.reduced ? 9 : 0;
  }

  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly nor = new THREE.Vector3();

  private y(x: number, y: number): number {
    return (this.sim.floor.h(x, y) - this.hMid) * this.ex;
  }
  private get ex(): number {
    return (this.exag * (1 - this.hide)) / 1000;
  }

  private sync(dt: number): void {
    const s = this.sim;
    this.loadFloor();
    this.loadBody();
    this.loadDial();
    this.loadShim();
    this.loadHeights();
    this.floorUniforms.uE.value = this.exag;
    this.floorUniforms.uHide.value = this.hide;
    this.dialUniforms.uShow.value = 1 - this.hide;

    const r = s.rocker;
    const k = r.stops;
    const e = this.ex;
    // While the floor is covered the rocking is still shown, or there would be nothing to feel.
    const eRock = (this.hide > 0 ? (this.exag * Math.max(1 - this.hide, 0.55)) / 1000 : e) * this.felt;
    const cross = r.s * 1000;
    const gx = k.t * k.ux * e + (this.hide > 0.5 ? (cross - (k.s1 + k.s2) * 500) * eRock : cross * e) * k.nx;
    const gy = k.t * k.uy * e + (this.hide > 0.5 ? (cross - (k.s1 + k.s2) * 500) * eRock : cross * e) * k.ny;
    const lift = this.hide > 0.5 ? (((k.s2 - k.s1) * 500 * k.arm) / 1) * eRock : 0;
    const base = (k.mid - this.hMid) * e + lift;
    this.nor.set(-gx, 1, gy).normalize();
    const fx = Math.cos(s.pose.a);
    const fz = -Math.sin(s.pose.a);
    const X = this.v.set(fx, 0, fz);
    X.addScaledVector(this.nor, -X.dot(this.nor)).normalize();
    const Z = new THREE.Vector3().crossVectors(X, this.nor);
    this.m4.makeBasis(X, this.nor, Z);
    this.table.quaternion.setFromRotationMatrix(this.m4);
    this.table.position.set(s.pose.x, base + this.airborne, -s.pose.y);
    const up4 = this.airborne > 0.002 || !this.table.visible;

    // Pointer on the dial shows which way the near edge of the table faces.
    const pa = s.pose.a - Math.PI / 2;
    const pr = DISC + 0.262;
    this.pointer.position.set(Math.cos(pa) * pr, 0.002, -Math.sin(pa) * pr);
    this.pointer.rotation.set(-Math.PI / 2, 0, s.pose.a);
    const baseY = Math.min(-0.15, this.rimLow * e - 0.05);
    this.base.position.y = baseY;
    this.floorUniforms.uBase.value = baseY;
    this.ground.position.y = baseY - 0.03;

    const feet = worldFeet(s.spec, s.pose);
    const lifted = r.lifted;
    const span = (k.s2 - k.s1) * 1000 * k.arm;
    const air = lifted === null ? 0 : lifted === k.q2 ? (k.s2 - r.s) * 1000 * k.arm : (r.s - k.s1) * 1000 * k.arm;
    const blue = this.floorUniforms.uBlue.value;
    const red = this.dialUniforms.uRed.value;
    for (let i = 0; i < 4; i++) {
      const f = feet[i];
      const up = i === lifted && span > STILL_MM && this.felt > 0.5;
      const m = this.contact[i];
      m.visible = !up4;
      m.position.set(f.x, this.y(f.x, f.y) + 0.0025, -f.y);
      this.tilt(m.quaternion, f.x, f.y);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.copy(up ? red : blue);
      mat.opacity = up ? 0.95 : 0.85;
    }
    if (lifted !== null && air > 0.12 && this.hide < 0.5 && !up4) {
      const f = feet[lifted];
      const h = Math.max(0.001, air * eRock);
      const y0 = this.y(f.x, f.y);
      this.gapBar.visible = true;
      this.gapBar.scale.set(1, h, 1);
      this.gapBar.position.set(f.x, y0 + h / 2, -f.y);
    } else this.gapBar.visible = false;

    // Marking blue: every foot that carries weight leaves a print where it stood.
    if (!up4 && (!this.lastPrint || Math.hypot(feet[0].x - this.lastPrint.x, feet[0].y - this.lastPrint.y) > 0.028)) {
      this.lastPrint = { x: feet[0].x, y: feet[0].y };
      for (let i = 0; i < 4; i++) {
        if (i === lifted && span > STILL_MM && this.hide < 0.5) continue;
        this.stamp(feet[i].x, feet[i].y);
      }
    }

    if (s.shim) {
      const f = feet[s.shim.foot];
      this.shimGroup.position.set(f.x, this.y(f.x, f.y) + 0.001, -f.y);
      this.shimGroup.scale.set(1, e * 1000, 1);
      this.shimGroup.rotation.y = s.pose.a;
      // Pieces come down one after another, each landing on the last.
      this.shimGroup.children.forEach((m, i) => {
        const k = Math.min(1, Math.max(0, (this.shimAge - i * 0.13) / 0.26));
        m.visible = k > 0;
        m.position.y = Number(m.userData.y) + ((1 - k * k) * 0.09) / (e * 1000);
      });
    }

    // Screw feet, wound out by different amounts.
    this.posts.forEach((m, i) => {
      const mm = s.feet?.[i] ?? 0;
      m.visible = mm > 0.05 && !up4;
      if (!m.visible) return;
      const f = feet[i];
      const tall = mm * e;
      m.scale.set(1, tall, 1);
      m.position.set(f.x, this.y(f.x, f.y) + tall / 2, -f.y);
    });

    const g = s.glass;
    const c = Math.cos(s.pose.a);
    const n = Math.sin(s.pose.a);
    // Water stays level while the table leans, and swings about that level.
    const wx = g.sx - gx;
    const wy = g.sy - gy;
    this.glass.pour(wx * c + wy * n, -(-wx * n + wy * c), g.spilled / g.freeboard);
    const wet = this.puddle.material as THREE.MeshPhysicalMaterial;
    const goal = g.spilled > 0 ? 0.5 : 0;
    wet.opacity += (goal - wet.opacity) * Math.min(1, dt * 4);
    const size = (0.6 + (g.spilled / g.freeboard) * 1.4) * (VESSELS[this.laid.drink].radius / VESSELS.water.radius);
    this.puddle.scale.set(1.4 * size, size, 1);

    this.pin.visible = this.floorUniforms.uStill.value > 0.02 && !up4;
    if (this.pin.visible) {
      this.pin.position.set(s.pose.x, this.y(s.pose.x, s.pose.y) + 0.003, -s.pose.y);
      this.tilt(this.pin.quaternion, s.pose.x, s.pose.y);
      (this.pin.material as THREE.MeshBasicMaterial).opacity = this.floorUniforms.uStill.value;
    }
    this.drawBrush();

    this.syncMarks();
    this.phoneTick -= dt;
    if (this.phoneTick <= 0) {
      this.phoneTick = 0.12;
      this.drawPhone();
    }

    const target = this.look;
    const ce = Math.cos(this.el);
    this.camera.position.set(target.x + Math.sin(this.az) * ce * this.dist, target.y + Math.sin(this.el) * this.dist, target.z + Math.cos(this.az) * ce * this.dist);
    this.camera.lookAt(target);
  }

  /** The edge of the brush, draped over the floor. */
  private drawBrush(): void {
    const at = this.brushAt;
    const b = this.brush;
    this.brushRing.visible = !!(b && at);
    if (!b || !at) return;
    const p = this.brushRing.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const a = (i / p.count) * Math.PI * 2;
      const x = at.x + Math.cos(a) * b.radius;
      const y = at.y + Math.sin(a) * b.radius;
      p.setXYZ(i, x, this.y(x, y) + 0.006, -y);
    }
    p.needsUpdate = true;
  }

  private tilt(q: THREE.Quaternion, x: number, y: number): void {
    const d = 0.012;
    const gx = (this.y(x + d, y) - this.y(x - d, y)) / (2 * d);
    const gy = (this.y(x, y + d) - this.y(x, y - d)) / (2 * d);
    this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-gx, 1, gy).normalize());
    q.copy(this.q);
  }

  private printAt: { x: number; y: number }[] = [];
  private printExag = -1;
  private stamp(x: number, y: number): void {
    this.printAt[this.printNext] = { x, y };
    this.setPrint(this.printNext, x, y);
    this.printNext = (this.printNext + 1) % PRINTS;
    this.printCount = Math.min(PRINTS, this.printCount + 1);
    this.prints.count = this.printCount;
    this.prints.instanceMatrix.needsUpdate = true;
  }
  private setPrint(i: number, x: number, y: number): void {
    const o = new THREE.Quaternion();
    this.tilt(o, x, y);
    this.m4.compose(new THREE.Vector3(x, this.y(x, y) + 0.0016, -y), o, new THREE.Vector3(1, 1, 1));
    this.prints.setMatrixAt(i, this.m4);
  }

  private syncMarks(): void {
    const s = this.sim;
    if (this.printExag !== this.ex) {
      this.printExag = this.ex;
      for (let i = 0; i < this.printCount; i++) this.setPrint(i, this.printAt[i].x, this.printAt[i].y);
      this.prints.instanceMatrix.needsUpdate = true;
    }
    let n = 0;
    const r = DISC + 0.052;
    const col = new THREE.Color();
    for (const p of s.readings) {
      if (n >= 15 || Math.hypot(p.pose.x - s.pose.x, p.pose.y - s.pose.y) > 0.03) continue;
      const a = p.pose.a - Math.PI / 2;
      this.m4.makeTranslation(Math.cos(a) * r, 0.005, -Math.sin(a) * r);
      this.marks.setMatrixAt(n, this.m4);
      this.marks.setColorAt(n, col.copy(Math.abs(p.w) < STILL_MM ? this.dialUniforms.uBlue.value : this.dialUniforms.uRed.value));
      n++;
    }
    this.marks.count = n;
    this.marks.instanceMatrix.needsUpdate = true;
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
  }

  private drawPhone(): void {
    const s = this.sim;
    const t = s.read();
    const e = t.phone;
    const col = (name: string, d: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || d;
    const trace: number[] = [];
    const from = Math.max(0, s.samples.length - 110);
    for (let i = from; i < s.samples.length; i++) trace.push((s.samples[i].rx + s.samples[i].ry * (t.w >= 0 ? -1 : 1)) / 14);
    if (trace.length < 2) trace.push(0, 0);
    if (e.state === 'reading') this.phone.draw({ big: e.reading.gap.toFixed(1), small: `mm, leg ${e.reading.lifted}`, tone: col('--status-rock', '#b3321b'), trace });
    else if (e.state === 'still' || (t.still && t.seek === 'done')) this.phone.draw({ big: 'Still', small: 'no gap', tone: col('--accent-primary', '#17408b'), trace });
    else this.phone.draw({ big: t.handOn ? `${e.state === 'waiting' ? e.swings.length : 0}` : '', small: t.handOn ? 'swings' : 'Rock me', tone: '#2c3b39', trace });
  }

  /** Put the page's own labels next to the feet. */
  private place(): void {
    const s = this.sim;
    const feet = localFeet(s.spec);
    const out = s.rocker.lifted;
    this.table.updateMatrixWorld();
    const shown = this.table.visible && this.airborne < 0.05;
    for (let i = 0; i < 4; i++) {
      const el = this.labels.feet[FOOT_IDS[i]];
      if (!el) continue;
      const f = feet[i];
      const k = 1 + 0.1 / Math.hypot(f.x, f.y);
      this.v.set(f.x * k, 0.03, -f.y * k).applyMatrix4(this.table.matrixWorld);
      this.toScreen(this.v, el);
      el.style.opacity = shown ? '1' : '0';
      el.dataset.up = String(i === out && s.gap > STILL_MM && this.felt > 0.5);
    }
    const g = this.labels.gap;
    if (g) {
      const show = this.gapBar.visible && s.gap > STILL_MM;
      g.style.opacity = show ? '1' : '0';
      if (show && out !== null) {
        const tag = this.labels.feet[FOOT_IDS[out]];
        const tagX = tag ? Number(tag.dataset.x) : 0;
        this.toScreen(this.v.copy(this.gapBar.position), g);
        g.dataset.side = tagX > Number(g.dataset.x) ? 'left' : 'right';
      }
    }
  }

  private toScreen(p: THREE.Vector3, el: HTMLElement): void {
    p.project(this.camera);
    const x = (p.x * 0.5 + 0.5) * this.width;
    const y = (-p.y * 0.5 + 0.5) * this.height;
    el.dataset.x = x.toFixed(1);
    el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  // ---- fingers and mice -----------------------------------------------------

  private aim(e: { clientX: number; clientY: number }): void {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
  }
  private hitTable(e: PointerEvent): THREE.Vector3 | null {
    this.aim(e);
    if (!this.body) return null;
    const hits = this.ray.intersectObjects([this.body, this.props], true);
    return hits[0]?.point ?? null;
  }
  /** Where the pointer meets the horizontal plane at a height, in floor coordinates. */
  private onPlane(e: PointerEvent, height: number): { x: number; y: number } | null {
    this.aim(e);
    this.plane.constant = -height;
    const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    return p ? { x: p.x, y: -p.z } : null;
  }

  /** Where the pointer meets the bumpy floor. Three rounds of guessing the height are plenty. */
  private onFloor(e: PointerEvent): { x: number; y: number } | null {
    let p = this.onPlane(e, 0);
    for (let i = 0; i < 3 && p; i++) p = this.onPlane(e, this.y(p.x, p.y));
    return p && Math.hypot(p.x, p.y) < DISC ? p : null;
  }

  private down = (e: PointerEvent): void => {
    // Whoever reaches for the table has seen enough of the opening.
    if (this.opening !== null) {
      this.opening = null;
      this.numerals.forEach((m) => ((m.material as THREE.MeshBasicMaterial).opacity = 1));
      this.land(0.1);
      this.sync(0);
    }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.drag.mode === 'press') this.sim.pushEnd();
      if (this.drag.mode === 'brush') this.brush?.end();
      if (this.drag.mode === 'turn' || this.drag.mode === 'slide') this.sim.dragEnd();
      this.drag.mode = 'orbit';
      return;
    }
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const d = this.drag;
    d.id = e.pointerId;
    d.x = e.clientX;
    d.y = e.clientY;
    d.t = performance.now();
    d.moved = false;
    const hit = this.hitTable(e);
    if (hit) {
      d.mode = 'press';
      if (this.pushable) this.sim.pushStart(hit.x - this.sim.pose.x, -hit.z - this.sim.pose.y);
      this.canvas.style.cursor = 'grabbing';
    } else {
      const f = this.brush && this.opening === null ? this.onFloor(e) : null;
      if (f) {
        d.mode = 'brush';
        this.brushAt = f;
        this.brush?.start(f.x, f.y);
      } else d.mode = 'orbit';
    }
    this.invalidate();
  };

  private move = (e: PointerEvent): void => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag;
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      const now = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 0) this.zoom(this.pinch / now);
      this.pinch = now;
      return;
    }
    if (d.mode === 'none') {
      if (e.pointerType === 'mouse') {
        const over = !!this.hitTable(e);
        this.canvas.style.cursor = over ? 'grab' : 'default';
        if (this.brush) {
          this.brushAt = over ? null : this.onFloor(e);
          if (this.brushAt) this.canvas.style.cursor = 'crosshair';
          this.invalidate();
        }
      }
      return;
    }
    if (e.pointerId !== d.id) return;
    const now = performance.now();
    const dt = Math.max(0.001, (now - d.t) / 1000);
    const h = this.table.position.y + this.sim.spec.height;
    if (d.mode === 'press') {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
      this.sim.pushEnd();
      this.sim.dragStart();
      d.mode = (this.tool === 'slide') !== e.shiftKey ? 'slide' : 'turn';
      const p = this.onPlane(e, h);
      if (p) {
        d.angle = Math.atan2(p.y - this.sim.pose.y, p.x - this.sim.pose.x);
        d.px = p.x;
        d.py = p.y;
      }
      d.t = now;
      return;
    }
    d.t = now;
    if (d.mode === 'brush') {
      const f = this.onFloor(e);
      if (f) {
        this.brushAt = f;
        this.brush?.move(f.x, f.y);
      }
    } else if (d.mode === 'turn') {
      const p = this.onPlane(e, h);
      if (!p) return;
      const a = Math.atan2(p.y - this.sim.pose.y, p.x - this.sim.pose.x);
      let da = a - d.angle;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      d.angle = a;
      this.sim.dragTurn(da, dt);
    } else if (d.mode === 'slide') {
      const p = this.onPlane(e, h);
      if (!p) return;
      this.sim.dragSlide(p.x - d.px, p.y - d.py, dt);
      d.px = p.x;
      d.py = p.y;
    } else {
      this.azGoal -= (e.clientX - d.x) * 0.006;
      this.elGoal = Math.min(1.45, Math.max(0.12, this.elGoal + (e.clientY - d.y) * 0.005));
      d.x = e.clientX;
      d.y = e.clientY;
    }
    this.invalidate();
  };

  private up = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    this.pinch = 0;
    const d = this.drag;
    if (d.mode === 'press') this.sim.pushEnd();
    if (d.mode === 'turn' || d.mode === 'slide') this.sim.dragEnd();
    if (d.mode === 'brush') {
      this.brush?.end();
      if (e.pointerType !== 'mouse') this.brushAt = null;
    }
    d.mode = 'none';
    this.canvas.style.cursor = '';
    this.invalidate();
  };

  private wheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    this.zoom(Math.exp(e.deltaY * 0.0012));
  };
  zoom(f: number): void {
    this.distGoal = Math.min(9, Math.max(1.4, this.distGoal * f));
    this.invalidate();
  }

  private lost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.running = true;
  };
  private restored = (): void => {
    this.running = false;
    this.floorFor = '';
    this.invalidate();
  };
  private visible = (): void => {
    if (!document.hidden) this.invalidate();
  };

  /** A still of the scene as a canvas, at a chosen size. */
  snapshot(w: number, h: number, shift = { x: 0, y: 0 }): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const keep = { r: this.ratio, w: this.width, h: this.height, x: this.shiftX, y: this.shiftY };
    this.ratio = 1;
    this.width = w;
    this.height = h;
    this.shiftX = shift.x;
    this.shiftY = shift.y;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, -shift.x * w, -shift.y * h, w, h);
    this.camera.updateProjectionMatrix();
    this.sync(0);
    this.renderer.render(this.scene, this.camera);
    out.getContext('2d')?.drawImage(this.canvas, 0, 0);
    this.ratio = keep.r;
    this.width = keep.w;
    this.height = keep.h;
    this.shiftX = keep.x;
    this.shiftY = keep.y;
    this.applySize();
    return out;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.visible);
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
  }
}

/** The stack under a foot, modelled at true thickness. The caller stretches it to match the floor. */
export function buildShim(recipe: Recipe | null, mm: number): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  let y = 0;
  const put = (geo: THREE.BufferGeometry, color: string, t: number, metal = 0, turn = 0): void => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.8, metalness: metal }));
    m.position.y = y + t / 2000;
    m.rotation.y = turn;
    m.castShadow = true;
    m.receiveShadow = true;
    out.push(m);
    y += t / 1000;
  };
  if (!recipe) {
    put(new THREE.BoxGeometry(0.06, mm / 1000, 0.05), '#f3f4ef', mm);
    return out;
  }
  recipe.pieces.forEach((p, i) => {
    for (let c = 0; c < p.count; c++) {
      const t = p.item.mm;
      if (p.item.kind === 'coin') put(new THREE.CylinderGeometry(0.0135, 0.0135, t / 1000, 40), '#b98a4a', t, 0.75);
      else if (p.item.kind === 'card') put(new THREE.BoxGeometry(0.0856, t / 1000, 0.054), '#2f5fb3', t, 0, 0.35 + i * 0.2 + c * 0.1);
      else if (p.item.kind === 'mat') put(new THREE.CylinderGeometry(0.047, 0.047, t / 1000, 48), '#c9a56b', t);
      else put(new THREE.BoxGeometry(0.05, t / 1000, 0.05), '#8d9a94', t);
    }
  });
  if (recipe.folds !== null) {
    const t = paperMm(recipe.folds);
    const size = 0.09 - recipe.folds * 0.009;
    put(new THREE.BoxGeometry(size, t / 1000, size * 0.75), '#f6f7f2', t, 0, -0.2);
  }
  return out;
}
