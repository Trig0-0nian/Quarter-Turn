import { useEffect } from 'react';
import type { TableSim } from '../state/sim';
import { useTelemetry } from '../state/useSim';
import { FOOT_IDS, localFeet } from '../core/table';
import { Button } from './kit';

/** Plan view for machines without 3D graphics. Same table, same controls. */
export function FlatTable({ sim }: { sim: TableSim }) {
  const t = useTelemetry(sim);
  const s = sim.spec;
  const k = 260;
  // Without the 3D loop nothing moves the clock, so step it from here whenever the table is touched.
  useEffect(() => {
    let raf = 0;
    let on = false;
    const go = (): void => {
      on = sim.update(1 / 60);
      if (on) raf = requestAnimationFrame(go);
    };
    const wake = (): void => {
      if (on) return;
      on = true;
      raf = requestAnimationFrame(go);
    };
    wake();
    const off = sim.subscribe(wake);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [sim]);
  const run = (f: () => void): void => {
    f();
    sim.tell();
  };
  return (
    <div className="flat-table">
      <svg viewBox="-240 -240 480 480" aria-hidden="true">
        <circle r="225" fill="var(--stage-floor)" stroke="var(--border-strong)" />
        <g transform={`rotate(${(-t.pose.a * 180) / Math.PI})`}>
          <rect x={(-s.topW * k) / 2} y={(-s.topD * k) / 2} width={s.topW * k} height={s.topD * k} rx={s.round ? (s.topW * k) / 2 : 10} fill="#d9bd93" stroke="var(--text-primary)" strokeWidth="2" />
          {localFeet(s).map((f, i) => (
            <circle key={FOOT_IDS[i]} cx={f.x * k} cy={-f.y * k} r="10" fill={t.lifted === FOOT_IDS[i] && !t.still ? 'var(--status-rock)' : 'var(--accent-primary)'} />
          ))}
        </g>
      </svg>
      <p className="muted">3D graphics are off in this browser, so this is the flat view.</p>
      <div className="row">
        <Button small onClick={() => run(() => sim.rock())}>
          Rock it
        </Button>
        <Button small onClick={() => run(() => sim.turnBy(-0.09))}>
          Turn right 5°
        </Button>
        <Button small onClick={() => run(() => sim.turnBy(0.09))}>
          Turn left 5°
        </Button>
        <Button small main onClick={() => run(() => sim.seek())}>
          Find the still spot
        </Button>
      </div>
    </div>
  );
}
