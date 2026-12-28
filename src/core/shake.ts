import type { MotionSample } from './phone';
import type { TableSpec } from './table';

/** Finds the beat of a machine, and how hard it shakes, from a phone lying on it. */

export interface ShakeSample {
  t: number;
  ax: number;
  ay: number;
  az: number;
}

export interface ShakeResult {
  /**
   * The strongest steady beat, per minute, or null when nothing stands out. On
   * a machine that stands firm this is its spin speed. With a foot in the air it
   * can be a half or a third of it: the machine is still falling when the next
   * push comes, and only knocks every second or third turn.
   */
  beat: number | null;
  /** Shake as speed, millimetres a second, root mean square. The unit engineers use for machines. */
  speed: number;
  /** Speed in each frequency bin, for drawing. */
  bins: { hz: number; v: number }[];
  seconds: number;
}

/** In-place radix-2 transform. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const SIZE = 256;
/** Slower than this is somebody walking past. */
const LOW_HZ = 4;

/**
 * Welch's method: overlapping, windowed pieces, averaged. Acceleration is turned
 * into speed bin by bin, by dividing by 2πf, so no drift can build up.
 */
export function analyseShake(samples: readonly ShakeSample[]): ShakeResult | null {
  if (samples.length < 40) return null;
  const t0 = samples[0].t;
  const seconds = samples[samples.length - 1].t - t0;
  if (seconds < 2.5) return null;
  const fs = Math.min(100, (samples.length - 1) / seconds);
  if (fs < 20) return null;
  const n = Math.floor(seconds * fs);
  const axes = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0, k = 0; i < n; i++) {
    const t = t0 + i / fs;
    while (k < samples.length - 2 && samples[k + 1].t < t) k++;
    const a = samples[k];
    const b = samples[k + 1];
    const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    axes[0][i] = a.ax + (b.ax - a.ax) * f;
    axes[1][i] = a.ay + (b.ay - a.ay) * f;
    axes[2][i] = a.az + (b.az - a.az) * f;
  }
  const len = Math.min(SIZE, 2 ** Math.floor(Math.log2(n)));
  const hop = len / 2;
  const win = Float64Array.from({ length: len }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len));
  const power = win.reduce((a, w) => a + w * w, 0);
  const psd = new Float64Array(len / 2);
  let pieces = 0;
  for (let at = 0; at + len <= n; at += hop) {
    pieces++;
    for (const x of axes) {
      let mean = 0;
      for (let i = 0; i < len; i++) mean += x[at + i];
      mean /= len;
      const re = new Float64Array(len);
      const im = new Float64Array(len);
      for (let i = 0; i < len; i++) re[i] = (x[at + i] - mean) * win[i];
      fft(re, im);
      for (let k = 1; k < len / 2; k++) psd[k] += (2 * (re[k] * re[k] + im[k] * im[k])) / (fs * power);
    }
  }
  const df = fs / len;
  const bins: ShakeResult['bins'] = [];
  let sum = 0;
  for (let k = 1; k < len / 2; k++) {
    psd[k] /= pieces;
    const hz = k * df;
    if (hz < LOW_HZ) continue;
    const v2 = (psd[k] * df) / (2 * Math.PI * hz) ** 2;
    sum += v2;
    bins.push({ hz, v: Math.sqrt(v2) * 1000 });
  }
  const speed = Math.sqrt(sum) * 1000;

  const from = Math.max(2, Math.ceil(LOW_HZ / df));
  const quiet = [...psd.slice(from)].sort((a, b) => a - b)[Math.floor((len / 2 - from) / 2)];
  let best = 0;
  for (let k = from; k < len / 2 - 1; k++) if (psd[k] > psd[k - 1] && psd[k] >= psd[k + 1] && psd[k] > (best ? psd[best] : 0)) best = k;
  let hz: number | null = null;
  if (best && psd[best] > quiet * 8) {
    // A parabola through the three highest points puts the peak between the bins.
    const a = Math.log(psd[best - 1]);
    const b = Math.log(psd[best]);
    const c = Math.log(psd[best + 1]);
    hz = (best + (0.5 * (a - c)) / (a - 2 * b + c)) * df;
  }
  return { beat: hz && speed > 0.4 ? hz * 60 : null, speed, bins, seconds };
}

/**
 * What the accelerometer of a phone on a practice machine would report. The
 * top of a rocking machine swings sideways by its height times the angle, and
 * even a machine that stands firm trembles a little with its drum.
 */
export function machineSamples(spec: Pick<TableSpec, 'height'>, hz: number): (s: MotionSample) => ShakeSample {
  let px = 0;
  let py = 0;
  let pt = 0;
  const rad = Math.PI / 180;
  const round = (v: number): number => Math.round(v * 10) / 10;
  return (s) => {
    const dt = pt ? Math.max(0.004, s.t - pt) : 1 / 60;
    const x = ((s.ry - py) * rad * spec.height) / dt;
    const y = (-(s.rx - px) * rad * spec.height) / dt;
    px = s.rx;
    py = s.ry;
    pt = s.t;
    const w = 2 * Math.PI * hz * s.t;
    return { t: s.t, ax: round(x + 0.24 * Math.sin(w)), ay: round(y + 0.18 * Math.cos(w)), az: round(9.81 + 0.1 * Math.sin(w + 0.6)) };
  };
}
