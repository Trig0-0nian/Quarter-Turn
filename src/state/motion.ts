import type { RawMotion } from './measure';

export type MotionProblem = 'none' | 'unsupported' | 'insecure' | 'denied' | 'silent';

type Asking = typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

export const hasMotionApi = (): boolean => typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
/** Laptops ship the API without the sensor, so this is only a hint. The real test is whether events arrive. */
export const looksLikePhone = (): boolean => hasMotionApi() && window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;

/** Streams this device's own motion sensors. */
export class DeviceMotion {
  private handler: ((e: DeviceMotionEvent) => void) | null = null;
  private lock: { release: () => Promise<void> } | null = null;

  /**
   * Must be called from a tap, because iPhones only ask then. Resolves once real samples arrive.
   * `gyro`: also need turning rates, not only acceleration.
   */
  async start(on: (r: RawMotion) => void, gyro = true): Promise<MotionProblem> {
    if (!window.isSecureContext) return 'insecure';
    if (!hasMotionApi()) return 'unsupported';
    const ask = (DeviceMotionEvent as Asking).requestPermission;
    let refused = false;
    if (ask) {
      try {
        refused = (await ask.call(DeviceMotionEvent)) !== 'granted';
      } catch {
        refused = true;
      }
    }
    this.stop();
    let got = 0;
    this.handler = (e) => {
      const r = e.rotationRate;
      const turning = r && r.alpha !== null && r.beta !== null && r.gamma !== null;
      const g = e.accelerationIncludingGravity;
      if (gyro ? !turning : !g || g.x === null) return;
      got++;
      on({ t: e.timeStamp / 1000, a: r?.alpha ?? 0, b: r?.beta ?? 0, g: r?.gamma ?? 0, ax: g?.x ?? 0, ay: g?.y ?? 0, az: g?.z ?? 0 });
    };
    window.addEventListener('devicemotion', this.handler);
    for (let i = 0; i < 20 && got < 5; i++) await new Promise((r) => window.setTimeout(r, 75));
    if (got < 5) {
      this.stop();
      return refused ? 'denied' : 'silent';
    }
    void this.keepAwake();
    return 'none';
  }

  private async keepAwake(): Promise<void> {
    try {
      const w = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      this.lock = (await w?.request('screen')) ?? null;
    } catch {
      this.lock = null;
    }
  }

  stop(): void {
    if (this.handler) window.removeEventListener('devicemotion', this.handler);
    this.handler = null;
    void this.lock?.release().catch(() => undefined);
    this.lock = null;
  }
}

export const PROBLEM_TEXT: Record<Exclude<MotionProblem, 'none'>, { title: string; body: string }> = {
  unsupported: { title: 'This browser has no motion sensor access', body: 'Open this page in Chrome or Safari on a phone, or use the practice table.' },
  insecure: { title: 'The sensor needs a secure address', body: 'Browsers only share motion with pages that start with https. Open the published version, or use the practice table.' },
  denied: { title: 'Motion access was refused', body: 'Reload the page and choose Allow. On an iPhone you may have to close the tab first.' },
  silent: { title: 'No movement is coming in', body: 'This device has no gyroscope, or another app or setting blocks it. Try another phone, or use the practice table.' },
};
