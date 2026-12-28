import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { analyseShake, machineSamples, type ShakeResult, type ShakeSample } from '../../core/shake';
import { gapText } from '../../core/units';
import { DeviceMotion, type MotionProblem } from '../../state/motion';
import type { RawMotion } from '../../state/measure';
import { TableSim } from '../../state/sim';
import { useTelemetry } from '../../state/useSim';
import { usePrefs } from '../../state/prefs';
import { buzz, wakeAudio } from '../../audio/knock';
import { Button } from '../../ui/kit';
import { useCommands } from '../../ui/overlay';
import { StartRow, ToolPage, Trouble } from './shared';

type Step = 'setup' | 'before' | 'fix' | 'after' | 'done';
/** Seconds of shaking that make one reading. */
const SPELL = 8;
const SPIN = 20;
const LOAD = 0.02;
const SEEDS = [9, 3, 5, 14, 22] as const;

export function ShakeTool({ tabs }: { tabs: ReactNode }) {
  const [step, setStep] = useState<Step>('setup');
  const [practice, setPractice] = useState(false);
  const [problem, setProblem] = useState<MotionProblem>('none');
  const [live, setLive] = useState<ShakeResult | null>(null);
  const [before, setBefore] = useState<ShakeResult | null>(null);
  const [after, setAfter] = useState<ShakeResult | null>(null);
  const [left, setLeft] = useState(0);
  const [sim, setSim] = useState(() => new TableSim('washer', 'slab', SEEDS[0]));
  const units = usePrefs((p) => p.units);
  const t = useTelemetry(sim);
  const list = useRef<ShakeSample[]>([]);
  const look = useRef(0);
  const motion = useRef<DeviceMotion | null>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  const feed = useCallback((s: ShakeSample) => {
    const now = stepRef.current;
    if (now !== 'before' && now !== 'after') return;
    const l = list.current;
    l.push(s);
    const span = s.t - l[0].t;
    if (s.t < look.current && span < SPELL) return;
    look.current = s.t + 0.35;
    const r = analyseShake(l);
    setLive(r);
    setLeft(Math.min(1, span / SPELL));
    if (span < SPELL || !r) return;
    buzz(40);
    list.current = [];
    stepRef.current = now === 'before' ? 'fix' : 'done';
    if (now === 'before') setBefore(r);
    else setAfter(r);
    setStep(stepRef.current);
  }, []);

  const spell = (which: 'before' | 'after'): void => {
    list.current = [];
    look.current = 0;
    setLive(null);
    setLeft(0);
    setStep(which);
  };
  const startDevice = async (): Promise<void> => {
    wakeAudio();
    motion.current ??= new DeviceMotion();
    const p = await motion.current.start((r: RawMotion) => feed({ t: r.t, ax: r.ax, ay: r.ay, az: r.az }), false);
    setProblem(p);
    if (p !== 'none') return;
    setPractice(false);
    setBefore(null);
    setAfter(null);
    spell('before');
  };
  const round = useRef(0);
  const startPractice = (): void => {
    wakeAudio();
    setSim(new TableSim('washer', 'slab', SEEDS[round.current++ % SEEDS.length]));
    setProblem('none');
    setPractice(true);
    setBefore(null);
    setAfter(null);
    spell('before');
  };
  useEffect(() => () => motion.current?.stop(), []);

  useEffect(() => {
    if (!practice) return;
    const to = machineSamples(sim.spec, SPIN);
    sim.onSample = (s) => feed(to(s));
    return () => {
      sim.onSample = null;
      sim.drive = null;
    };
  }, [practice, sim, feed]);
  useEffect(() => {
    if (!practice) return;
    sim.drive = step === 'before' || step === 'after' ? { hz: SPIN, load: LOAD } : null;
    sim.tell();
  }, [practice, step, sim]);

  const fix = (): void => {
    const now = sim.read();
    if (now.lifted) sim.setFeet(['A', 'B', 'C', 'D'].map((id) => (id === now.lifted ? now.gap : 0)));
    window.setTimeout(() => spell('after'), 900);
  };
  const stop = (): void => {
    motion.current?.stop();
    sim.drive = null;
    setPractice(false);
    setStep('setup');
  };

  useCommands('shake', [{ id: 'sh-practice', label: 'Practise on a pretend washing machine', words: 'demo spin', run: startPractice }]);

  const shown = step === 'done' ? after : step === 'fix' ? before : live;
  const drop = before && after ? 1 - after.speed / before.speed : 0;

  return (
    <ToolPage tabs={tabs} sim={sim} show={practice && step !== 'setup'} note={practice ? `Practice machine spinning ${SPIN * 60} times a minute` : 'Practice machine'}>
      {step === 'setup' ? (
        <div className="flow">
          <h1 className="flow-h1">How hard does it shake?</h1>
          <p>Put the phone on a washing machine while it spins. Fix the foot, spin again, and see the difference.</p>
          <Trouble problem={problem} retry={() => void startDevice()} practise={startPractice} />
          <StartRow onDevice={() => void startDevice()} onPractice={startPractice} />
          <p className="hint">Use a rubber mat or a bit of tape so the phone cannot slide off.</p>
        </div>
      ) : (
        <div className="flow">
          <div>
            <h2 className="flow-title">{step === 'before' ? 'Feeling it spin' : step === 'fix' ? 'That was before' : step === 'after' ? 'And now' : drop > 0.05 ? `${Math.round(drop * 100)}% less shake` : 'No calmer yet'}</h2>
          </div>
          <dl className="shake-now num" aria-live="polite">
            <div>
              <dd className={step === 'done' ? 'still-text' : before && step !== 'after' ? 'rock-text' : undefined}>{shown ? shown.speed.toFixed(shown.speed < 10 ? 1 : 0) : '0.0'}</dd>
              <dt>millimetres a second</dt>
            </div>
            <div>
              <dd>{shown?.beat ? Math.round(shown.beat) : 'none'}</dd>
              <dt>strongest beat, per minute</dt>
            </div>
          </dl>
          <Spectrum before={step === 'before' ? live : before} after={step === 'after' ? live : after} />
          {step === 'before' || step === 'after' ? (
            <div className="fill-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left * 100)} aria-label="Reading">
              <span style={{ transform: `scaleX(${left})` }} />
            </div>
          ) : null}
          {step === 'fix' ? (
            <>
              <p>
                {practice
                  ? t.still
                    ? 'This machine stands on all four feet already.'
                    : `Leg ${t.lifted ?? ''} hangs ${gapText(t.gap, units)} ${units} in the air.`
                  : 'Find the loose foot with Measure and wind it out. Then spin the same load again.'}
              </p>
              <div className="row">
                <Button main big onClick={practice ? fix : () => spell('after')}>
                  {practice ? 'Wind that foot out' : 'Spin it again'}
                </Button>
                <Button quiet onClick={stop}>
                  Stop
                </Button>
              </div>
            </>
          ) : step === 'done' ? (
            <>
              <p className="muted">
                {before && after?.beat && slowShare(before, after.beat) > 0.35
                  ? 'The slow beat has gone. A loose foot knocks every second or third turn of the drum. A firm machine only trembles once a turn.'
                  : 'Same machine, same spin.'}
              </p>
              <div className="row">
                <Button main big onClick={practice ? startPractice : () => spell('before')}>
                  {practice ? 'Another machine' : 'Start over'}
                </Button>
                <Button quiet onClick={stop}>
                  Stop
                </Button>
              </div>
            </>
          ) : (
            <div className="row">
              <Button quiet onClick={stop}>
                Stop
              </Button>
              <span className="hint num">{SPELL} seconds make a reading</span>
            </div>
          )}
        </div>
      )}
    </ToolPage>
  );
}

/** How much of the shake came slower than the drum turns. */
function slowShare(r: ShakeResult, beat: number): number {
  const all = r.bins.reduce((a, b) => a + b.v * b.v, 0);
  return all ? r.bins.filter((b) => b.hz * 60 < beat * 0.75).reduce((a, b) => a + b.v * b.v, 0) / all : 0;
}

/** Shake at each beat. Red before, blue after, on one scale. */
function Spectrum({ before, after }: { before: ShakeResult | null; after: ShakeResult | null }) {
  const W = 520;
  const H = 150;
  const top = Math.max(1, ...(before?.bins ?? []).map((b) => b.v), ...(after?.bins ?? []).map((b) => b.v));
  const x = (hz: number): number => ((hz - 4) / 26) * W;
  const y = (v: number): number => H - 24 - Math.sqrt(v / top) * (H - 34);
  const path = (r: ShakeResult): string => {
    const p = r.bins.filter((b) => b.hz <= 30).map((b) => `${x(b.hz).toFixed(1)} ${y(b.v).toFixed(1)}`);
    return p.length ? `M0 ${H - 24}L${p.join('L')}L${x(Math.min(30, r.bins[r.bins.length - 1].hz)).toFixed(1)} ${H - 24}Z` : '';
  };
  return (
    <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Shake at each beat, from 240 to 1800 a minute">
      {before ? <path d={path(before)} fill="var(--status-rock)" fillOpacity="0.28" stroke="var(--status-rock)" strokeWidth="1.8" strokeLinejoin="round" /> : null}
      {after ? <path d={path(after)} fill="var(--accent-primary)" fillOpacity="0.35" stroke="var(--accent-primary)" strokeWidth="1.8" strokeLinejoin="round" /> : null}
      <path d={`M0 ${H - 24}H${W}`} stroke="var(--border-strong)" />
      {[400, 800, 1200, 1600].map((m) => (
        <g key={m}>
          <path d={`M${x(m / 60)} ${H - 24}v5`} stroke="var(--border-strong)" />
          <text x={x(m / 60)} y={H - 6} textAnchor="middle" className="axis">
            {m}
          </text>
        </g>
      ))}
    </svg>
  );
}
