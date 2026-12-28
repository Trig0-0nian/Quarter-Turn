import type { MotionProblem } from './motion';

type Asking = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Streams how this device lies: beta and gamma in degrees, as the browser gives them. */
export class DeviceTilt {
  private handler: ((e: DeviceOrientationEvent) => void) | null = null;
  private timer = 0;

  /** Must be called from a tap. Resolves once real numbers arrive. */
  async start(on: (t: number, beta: number, gamma: number) => void): Promise<MotionProblem> {
    if (!window.isSecureContext) return 'insecure';
    if (!('DeviceOrientationEvent' in window)) return 'unsupported';
    const ask = (DeviceOrientationEvent as Asking).requestPermission;
    let refused = false;
    if (ask) {
      try {
        refused = (await ask.call(DeviceOrientationEvent)) !== 'granted';
      } catch {
        refused = true;
      }
    }
    this.stop();
    let now: { beta: number; gamma: number } | null = null;
    this.handler = (e) => {
      if (e.beta !== null && e.gamma !== null) now = { beta: e.beta, gamma: e.gamma };
    };
    window.addEventListener('deviceorientation', this.handler);
    // Some browsers go quiet while the angle does not change, which is just when we want to read it. So keep asking for the last one.
    this.timer = window.setInterval(() => {
      if (now) on(performance.now() / 1000, now.beta, now.gamma);
    }, 50);
    for (let i = 0; i < 20 && !now; i++) await new Promise((r) => window.setTimeout(r, 75));
    if (!now) {
      this.stop();
      return refused ? 'denied' : 'silent';
    }
    return 'none';
  }
  stop(): void {
    if (this.handler) window.removeEventListener('deviceorientation', this.handler);
    this.handler = null;
    window.clearInterval(this.timer);
  }
}
