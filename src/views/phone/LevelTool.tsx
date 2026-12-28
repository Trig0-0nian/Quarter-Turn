import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { liftsFor, reversal, Settle, slopeOf, type Slope } from '../../core/level';
import { createRng } from '../../core/rng';
import { topSlope } from '../../core/phone';
import { screwTurns, THREADS } from '../../core/shim';
import { FOOT_IDS, TABLES, type FootId, type TableKind } from '../../core/table';
import { gapText } from '../../core/units';
import { DeviceTilt } from '../../state/tilt';
import type { MotionProblem } from '../../state/motion';
import { usePrefs } from '../../state/prefs';
import { TableSim } from '../../state/sim';
import { buzz, wakeAudio } from '../../audio/knock';
import { Button, Select } from '../../ui/kit';
import { useCommands } from '../../ui/overlay';
import { cm, lastGap, SizeFields, sized, StartRow, ToolPage, Trouble } from './shared';

type Step = 'setup' | 'first' | 'flip' | 'second' | 'done';

export function LevelTool({ tabs }: { tabs: ReactNode }) {
  const [kind, setKind] = useState<TableKind>('washer');
  const [size, setSize] = useState(() => cm(TABLES.washer));
  const [step, setStep] = useState<Step>('setup');
  const [practice, setPractice] = useState(false);
  const [problem, setProblem] = useState<MotionProblem>('none');
  const [live, setLive] = useState<{ s: Slope; k: number } | null>(null);
  const [one, setOne] = useState<Slope | null>(null);
  const [two, setTwo] = useState<Slope | null>(null);
  const [open, setOpen] = useState<{ foot: FootId | ''; mm: string }>({ foot: '', mm: '' });
  const [wound, setWound] = useState(false);
  const [sim, setSim] = useState(() => new TableSim('washer', 'terrace', 11));
  const settle = useRef(new Settle());
  const tilt = useRef<DeviceTilt | null>(null);
  const stepRef = useRef(step);
  stepRef.current = step;
  const prefs = usePrefs();
  const { units } = prefs;
  const pitch = THREADS.find((t) => t.id === prefs.thread)?.pitch ?? 1.25;
  const spec = sized(kind, size);

  const feed = useCallback((t: number, beta: number, gamma: number) => {
    const now = stepRef.current;
    const s = slopeOf(beta, gamma);
    if (now !== 'first' && now !== 'second') {
      setLive({ s, k: 0 });
      return;
    }
    const got = settle.current.feed(t, s);
    setLive({ s, k: settle.current.progress });
    if (!got) return;
    settle.current.clear();
    buzz(40);
    if (now === 'first') {
      setOne(got);
      setStep('flip');
    } else {
      setTwo(got);
      setStep('done');
    }
  }, []);

  const begin = (): void => {
    setOne(null);
    setTwo(null);
    setWound(false);
    settle.current.clear();
    setStep('first');
  };
  const startDevice = async (): Promise<void> => {
    wakeAudio();
    tilt.current ??= new DeviceTilt();
    const p = await tilt.current.start(feed);
    setProblem(p);
    if (p !== 'none') return;
    setPractice(false);
    if (lastGap.now) setOpen({ foot: lastGap.now.foot, mm: lastGap.now.mm.toFixed(1) });
    begin();
  };
  const startPractice = (): void => {
    wakeAudio();
    // Steep enough to see, not so steep that the feet run out of thread.
    let next = new TableSim(kind, 'terrace', 1 + Math.floor(Math.random() * 400));
    for (let i = 0; i < 40; i++) {
      const s = topSlope(next.rocker);
      const lean = Math.hypot(s.x, s.y) * 1000;
      if (lean > 3.5 && lean < 7.5 && next.gap < 2) break;
      next = new TableSim(kind, 'terrace', 1 + Math.floor(Math.random() * 400));
    }
    setSim(next);
    const t = next.read();
    setOpen(t.still || !t.lifted ? { foot: '', mm: '' } : { foot: t.lifted, mm: t.gap.toFixed(1) });
    setProblem('none');
    setPractice(true);
    begin();
  };
  useEffect(() => () => tilt.current?.stop(), []);

  // The practice phone: a tilt sensor with an error of its own, rounded the way browsers round.
  const own = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (!practice) return;
    const r = createRng(sim.floor.seed + 77);
    own.current = { x: r.gauss() * 5, y: r.gauss() * 5 };
    let t = 0;
    const id = window.setInterval(() => {
      t += 0.05;
      const s = topSlope(sim.rocker);
      const c = Math.cos(sim.pose.a);
      const n = Math.sin(sim.pose.a);
      const flip = stepRef.current === 'second' || stepRef.current === 'done' ? -1 : 1;
      const x = flip * (s.x * c + s.y * n) * 1000 + own.current.x;
      const y = flip * (-s.x * n + s.y * c) * 1000 + own.current.y;
      const round = (v: number): number => Math.round((v + r.gauss() * 0.01) * 10) / 10;
      feed(t, round((Math.atan(y / 1000) * 180) / Math.PI), round((-Math.atan(x / 1000) * 180) / Math.PI));
    }, 50);
    return () => window.clearInterval(id);
  }, [practice, sim, feed]);
  useEffect(() => {
    if (!practice || step !== 'flip') return;
    const id = window.setTimeout(() => {
      settle.current.clear();
      setStep('second');
    }, 1500);
    return () => window.clearTimeout(id);
  }, [practice, step]);

  useCommands('level', [
    { id: 'lv-practice', label: 'Practise levelling', words: 'demo', run: startPractice },
    { id: 'lv-again', label: 'Read the level again', words: 'restart', run: begin },
  ]);

  const r = one && two ? reversal(one, two) : null;
  const mm = Number(open.mm.replace(',', '.'));
  const gap = open.foot && mm > 0 && mm <= 40 ? { foot: open.foot, mm } : null;
  const lifts = r && spec ? liftsFor(spec, r.slope, gap) : null;
  const flat = lifts ? lifts.range < 0.6 : false;

  const actions = r && lifts ? (
          <div className="row">
            {practice && !wound && !flat ? (
              <Button
                main
                big
                onClick={() => {
                  sim.setFeet(lifts.mm);
                  setWound(true);
                }}
              >
                Wind the feet out
              </Button>
            ) : (
              <Button main big onClick={practice ? startPractice : begin}>
                {practice ? 'Another table' : 'Check it again'}
              </Button>
            )}
            <Button
              quiet
              onClick={() => {
                tilt.current?.stop();
                setPractice(false);
                setStep('setup');
              }}
            >
              Stop
            </Button>
          </div>
  ) : null;

  return (
    <ToolPage tabs={tabs} sim={sim} show={practice && step !== 'setup'} note={practice ? 'Practice table on a sloping floor' : 'Practice table'}>
      {step === 'setup' ? (
        <div className="flow">
          <h1 className="flow-h1">Level it, legs and all</h1>
          <p>Lay the phone down, turn it end for end, and get the turns for each screw foot.</p>
          <SizeFields kind={kind} size={size} onKind={setKind} onSize={setSize} />
          <Trouble problem={problem} retry={() => void startDevice()} practise={startPractice} />
          <StartRow onDevice={() => void startDevice()} onPractice={startPractice} disabled={!spec} />
        </div>
      ) : step === 'done' && r && lifts && spec ? (
        <div className="flow">
          <div className="flow-head">
            <div>
              <p className={`flow-big snug num ${wound || flat ? 'still-text' : 'rock-text'}`} aria-live="polite">
                {wound || flat ? 'Level.' : `${gapText(lifts.range, units)} ${units}`}
              </p>
              <p className="flow-sub">{wound ? 'Every foot carries weight and the water sits straight.' : flat ? 'No foot needs winding.' : `from the lowest foot, ${lifts.lowest}, to the highest, ${lifts.highest}`}</p>
            </div>
            <Bull now={wound ? { x: 0, y: 0 } : r.slope} ghosts={[one, two]} own={r.own} />
          </div>
          {!wound && !flat ? (
            <>
              <table className="log num feet-table">
                <thead>
                  <tr>
                    <th scope="col">Leg</th>
                    <th scope="col">Make it longer by</th>
                    <th scope="col">Turns out</th>
                  </tr>
                </thead>
                <tbody>
                  {FOOT_IDS.map((id, i) => {
                    const v = lifts.mm[i];
                    return (
                      <tr key={id}>
                        <td>
                          <strong>{id}</strong>
                        </td>
                        <td>{v < 0.15 ? 'leave it' : `${gapText(v, units)} ${units}`}</td>
                        <td className="frac">{v < 0.15 ? '' : screwTurns(v, pitch).label}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {actions}
              <Select label="Thread on the feet" value={prefs.thread} onChange={(v) => prefs.set({ thread: v })} options={THREADS.map((t) => ({ id: t.id as typeof prefs.thread, label: `${t.name}, ${t.pitch.toFixed(2)} mm a turn` }))} />
              <div className="two">
                <Select label="Leg in the air" value={open.foot} onChange={(foot) => setOpen({ ...open, foot })} options={[{ id: '' as const, label: 'None' }, ...FOOT_IDS.map((id) => ({ id, label: `Leg ${id}` }))]} />
                <label className="field">
                  <span>Its gap, mm</span>
                  <input className="input num" inputMode="decimal" value={open.mm} disabled={!open.foot} placeholder="1.4" onChange={(e) => setOpen({ ...open, mm: e.target.value })} />
                </label>
              </div>
            </>
          ) : null}
          {wound || flat ? actions : null}
          <p className="hint num">
            This phone reads {((Math.hypot(r.own.x, r.own.y) / 1000) * (180 / Math.PI)).toFixed(1)}° on a level table. That is its own error, and it is already taken off.
          </p>
        </div>
      ) : (
        <div className="flow" aria-live="polite">
          <h2 className="flow-title">{step === 'flip' ? 'Turn the phone end for end' : step === 'second' ? 'Hands off once more' : 'Hands off'}</h2>
          <p>{step === 'flip' ? 'Same place, top edge now toward you. Do not lean on the table.' : 'Phone flat in the middle, top edge away from you. Let it lie.'}</p>
          <div className="flow-head">
            <LieDown flipped={step === 'flip' || step === 'second'} />
            <Bull now={live?.s ?? null} ghosts={[step === 'first' ? null : one]} own={null} />
          </div>
          <div className="fill-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((live?.k ?? 0) * 100)} aria-label="Lying still">
            <span style={{ transform: `scaleX(${step === 'flip' ? 0 : (live?.k ?? 0)})` }} />
          </div>
          <div className="row">
            {step === 'flip' ? (
              <Button
                main
                big
                onClick={() => {
                  settle.current.clear();
                  setStep('second');
                }}
              >
                It is turned
              </Button>
            ) : null}
            <Button
              quiet
              onClick={() => {
                tilt.current?.stop();
                setPractice(false);
                setStep('setup');
              }}
            >
              Stop
            </Button>
          </div>
        </div>
      )}
    </ToolPage>
  );
}

/** A bull's-eye level. Rings at 2, 5, 10 and 20 millimetres a metre, closer together further out. */
function Bull({ now, ghosts, own }: { now: Slope | null; ghosts: readonly (Slope | null)[]; own: Slope | null }) {
  const R = 92;
  const at = (s: Slope): [number, number] => {
    const v = Math.hypot(s.x, s.y);
    if (v < 1e-9) return [0, 0];
    const r = R * Math.min(1, Math.log1p(v / 1.5) / Math.log1p(30 / 1.5));
    // A bubble runs uphill.
    return [(s.x / v) * r, (-s.y / v) * r];
  };
  const ring = (v: number): number => R * (Math.log1p(v / 1.5) / Math.log1p(30 / 1.5));
  const dots = ghosts.filter((g): g is Slope => !!g).map(at);
  const p = now ? at(now) : null;
  const o = own ? at(own) : null;
  return (
    <svg className="bull" viewBox="-104 -104 208 208" role="img" aria-label={now ? `Slope ${Math.hypot(now.x, now.y).toFixed(1)} millimetres a metre` : 'Waiting for the sensor'}>
      <circle r={R + 6} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
      {[2, 5, 10, 20].map((v) => (
        <circle key={v} r={ring(v)} fill={v === 2 ? 'var(--accent-wash)' : 'none'} stroke="var(--border-subtle)" />
      ))}
      <path d={`M${-R} 0H${R}M0 ${-R}V${R}`} stroke="var(--border-subtle)" />
      {dots.length === 2 ? <path d={`M${dots[0][0]} ${dots[0][1]}L${dots[1][0]} ${dots[1][1]}`} stroke="var(--border-strong)" strokeDasharray="3 3" /> : null}
      {dots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="7" fill="none" stroke="var(--text-secondary)" strokeWidth="1.6" />
      ))}
      {o ? <path d={`M${o[0] - 5} ${o[1]}h10M${o[0]} ${o[1] - 5}v10`} stroke="var(--text-secondary)" strokeWidth="1.6" /> : null}
      {p ? <circle className="bubble" cx={0} cy={0} r="11" style={{ transform: `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)` }} fill="var(--accent-primary)" /> : null}
    </svg>
  );
}

function LieDown({ flipped }: { flipped: boolean }) {
  return (
    <svg className="bull" viewBox="-104 -104 208 208" role="img" aria-label={flipped ? 'Phone with its top edge toward you' : 'Phone with its top edge away from you'}>
      <rect x="-84" y="-78" width="168" height="156" rx="10" fill="var(--bg-elevated)" stroke="var(--text-primary)" strokeWidth="2" />
      <g className="flip" style={{ transform: `rotate(${flipped ? 180 : 0}deg)` }}>
        <rect x="-21" y="-42" width="42" height="84" rx="7" fill="var(--text-primary)" />
        <rect x="-16" y="-34" width="32" height="68" rx="3" fill="var(--bg-surface)" />
        <circle cx="0" cy="-26" r="4.5" fill="var(--accent-primary)" />
      </g>
      <text y="97" textAnchor="middle" className="axis">
        you
      </text>
    </svg>
  );
}
