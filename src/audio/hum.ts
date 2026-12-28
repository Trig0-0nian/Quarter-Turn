import { audioReady } from './knock';

/**
 * Tuning a table the way people tune a string. The tone beats four times a
 * second for every millimetre of gap, slows down as the gap closes, and is
 * smooth when all four feet carry weight.
 */
export const beatFor = (gapMm: number): number => (gapMm < 0.3 ? 0 : Math.min(14, 0.6 + gapMm * 3.6));

export class Hum {
  private tone: OscillatorNode[] = [];
  private beat: OscillatorNode | null = null;
  private depth: GainNode | null = null;
  private level: GainNode | null = null;
  private fifth: GainNode | null = null;
  on = false;

  start(): boolean {
    if (this.on) return true;
    const got = audioReady();
    if (!got) return false;
    const { ctx, bus } = got;
    const now = ctx.currentTime;
    this.level = ctx.createGain();
    this.level.gain.setValueAtTime(0.0001, now);
    this.level.gain.exponentialRampToValueAtTime(0.22, now + 0.12);
    const wave = ctx.createGain();
    wave.gain.value = 0.55;
    this.beat = ctx.createOscillator();
    this.beat.frequency.value = 8;
    this.depth = ctx.createGain();
    this.depth.gain.value = 0.45;
    this.beat.connect(this.depth).connect(wave.gain);
    this.fifth = ctx.createGain();
    this.fifth.gain.value = 0;
    for (const [f, to] of [
      [196, wave],
      [392, wave],
      [293.66, this.fifth],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = f === 392 ? 0.16 : 0.5;
      o.connect(g).connect(to);
      o.start();
      this.tone.push(o);
    }
    this.fifth.connect(wave);
    wave.connect(this.level).connect(bus);
    this.beat.start();
    this.on = true;
    return true;
  }

  /** Follow the gap. Null means it is not known. */
  set(gapMm: number | null): void {
    const got = audioReady();
    if (!this.on || !got || !this.beat || !this.depth || !this.fifth) return;
    const t = got.ctx.currentTime;
    const b = gapMm === null ? 0 : beatFor(gapMm);
    if (b) this.beat.frequency.setTargetAtTime(b, t, 0.03);
    this.depth.gain.setTargetAtTime(b ? 0.45 : 0, t, 0.05);
    this.fifth.gain.setTargetAtTime(gapMm !== null && !b ? 0.6 : 0, t, 0.06);
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    const got = audioReady();
    const t = got?.ctx.currentTime ?? 0;
    this.level?.gain.setTargetAtTime(0.0001, t, 0.05);
    const all = [...this.tone, this.beat];
    this.tone = [];
    this.beat = null;
    window.setTimeout(() => all.forEach((o) => o?.stop()), 320);
  }
}
