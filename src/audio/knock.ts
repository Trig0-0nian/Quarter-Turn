/**
 * The sound of a table foot meeting a floor, made from scratch: a short click of
 * filtered noise and four wooden tones that die away. Louder and brighter the
 * faster the foot lands.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let bus: GainNode | null = null;
let last = 0;

function ready(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
    bus = ctx.createGain();
    bus.gain.value = 0.55;
    const limit = ctx.createDynamicsCompressor();
    bus.connect(limit).connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 16807) % 2147483647;
      d[i] = ((seed / 2147483647) * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.006));
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** The shared output, for other sounds. Null until the browser allows sound. */
export function audioReady(): { ctx: AudioContext; bus: GainNode } | null {
  const c = ready();
  return c && bus ? { ctx: c, bus } : null;
}

/** Call from a click or a key press, so the browser lets sound start. */
export function wakeAudio(): void {
  ready();
}

/** `rate` below 1 is slow motion: lower and longer, as a slowed recording would be. */
export function playKnock(speed: number, foot: number, rate = 1): void {
  const c = ctx;
  if (!c || !bus || !noise || c.state !== 'running') return;
  const now = c.currentTime;
  if (now - last < 0.018) return;
  last = now;
  const loud = Math.min(1, speed / 0.12);
  if (loud < 0.04) return;
  const pitch = Math.max(0.32, rate);
  const pan = c.createStereoPanner();
  pan.pan.value = foot === 0 || foot === 3 ? -0.35 : 0.35;
  pan.connect(bus);
  const click = c.createBufferSource();
  click.buffer = noise;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = (700 + 2600 * loud) * pitch;
  const cg = c.createGain();
  cg.gain.value = 0.5 * loud;
  click.connect(lp).connect(cg).connect(pan);
  click.start(now);
  const base = (148 + foot * 7) * pitch;
  const modes: [number, number, number][] = [
    [1, 0.5, 0.11],
    [2.32, 0.28, 0.075],
    [4.1, 0.13, 0.05],
    [6.3, 0.07, 0.03],
  ];
  for (const [ratio, amp, tail] of modes) {
    const o = c.createOscillator();
    o.frequency.setValueAtTime(base * ratio * 1.06, now);
    o.frequency.exponentialRampToValueAtTime(base * ratio, now + 0.03);
    const g = c.createGain();
    g.gain.setValueAtTime(amp * loud * (ratio > 3 ? loud : 1), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (tail * (0.8 + loud)) / pitch);
    o.connect(g).connect(pan);
    o.start(now);
    o.stop(now + 0.4 / pitch);
  }
}

/** Two soft tones when the table comes to a stand. */
export function playStill(): void {
  const c = ctx;
  if (!c || !bus || c.state !== 'running') return;
  const now = c.currentTime;
  [196, 293.7].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    const t = now + i * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(bus as GainNode);
    o.start(t);
    o.stop(t + 0.8);
  });
}

export function buzz(ms: number | number[]): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not available */
  }
}
