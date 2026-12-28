import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { CARD_MM, fitCards, gainFrom, type CardReading } from '../../core/calibrate';
import { createRng } from '../../core/rng';
import type { FloorKind } from '../../core/floor';
import { TABLES, type TableKind } from '../../core/table';
import { gapText } from '../../core/units';
import { FULL_SWINGS, MeasureSession } from '../../state/measure';
import { DeviceMotion, type MotionProblem } from '../../state/motion';
import { clearCheck, readCheck, saveCheck } from '../../state/check';
import { TableSim } from '../../state/sim';
import { usePrefs } from '../../state/prefs';
import { buzz, wakeAudio } from '../../audio/knock';
import { Button } from '../../ui/kit';
import { say, useCommands } from '../../ui/overlay';
import { copyText, download } from '../../ui/clipboard';
import { Trace } from '../../ui/Trace';
import { cm, SizeFields, sized, StartRow, ToolPage, Trouble } from './shared';

type Step = 'setup' | 'place' | 'rock' | 'done';
const PLAN = [0, 1, 2, 3] as const;
const CARD = { id: 'card', name: 'bank card', kind: 'card' as const, mm: CARD_MM };
const cardsText = (n: number): string => (n === 0 ? 'nothing' : n === 1 ? 'one bank card' : `${['', '', 'two', 'three', 'four', 'five', 'six'][n] ?? n} bank cards`);

export function CheckTool({ tabs }: { tabs: ReactNode }) {
  const [kind, setKind] = useState<TableKind>('cafe');
  const [size, setSize] = useState(() => cm(TABLES.cafe));
  const [step, setStep] = useState<Step>('setup');
  const [practice, setPractice] = useState(false);
  const [problem, setProblem] = useState<MotionProblem>('none');
  const [cards, setCards] = useState(0);
  const [got, setGot] = useState<CardReading[]>([]);
  const [saved, setSaved] = useState(readCheck);
  const [sim, setSim] = useState(() => new TableSim('cafe', 'slab', 2));
  const [session] = useState(() => new MeasureSession('cafe'));
  const s = useSyncExternalStore(
    useCallback((l) => session.subscribe(l), [session]),
    () => session.read(),
  );
  const units = usePrefs((p) => p.units);
  const motion = useRef<DeviceMotion | null>(null);
  const spec = sized(kind, size);
  const fit = useMemo(() => fitCards(got), [got]);
  const at = useRef({ cards, practice });
  at.current = { cards, practice };

  const rock = useCallback(() => {
    session.restart();
    setStep('rock');
    session.listen();
  }, [session]);

  const begin = (): void => {
    setGot([]);
    setCards(0);
    session.gain = 1;
    setStep('place');
  };
  const startDevice = async (): Promise<void> => {
    if (!spec) return;
    wakeAudio();
    motion.current ??= new DeviceMotion();
    const p = await motion.current.start((r) => session.feedRaw(r));
    setProblem(p);
    if (p !== 'none') return;
    session.setSpec(spec);
    setPractice(false);
    begin();
  };
  const startPractice = (): void => {
    wakeAudio();
    const k: TableKind = kind;
    const r = createRng(Date.now() & 0xffffff);
    const kinds: FloorKind[] = ['slab', 'terrace'];
    let next = new TableSim(k, 'slab', 2);
    // A table that rocks a little to start with, so that every reading has something to feel.
    for (let i = 0; i < 60; i++) {
      next = new TableSim(k, kinds[Math.floor(r.next() * 2)], Math.floor(r.next() * 9000));
      const w = next.read().w;
      if (w > 0.5 && w < 1.6) break;
    }
    setSim(next);
    session.setSpec(TABLES[k]);
    setProblem('none');
    setPractice(true);
    begin();
  };
  useEffect(() => () => motion.current?.stop(), []);

  useEffect(() => {
    session.patience = practice ? 4.2 : 7;
    session.onReading = (r) => {
      buzz(40);
      setGot((g) => [...g, { cards: at.current.cards, w: r.w, se: r.se }]);
      const next = at.current.cards + 1;
      if (next < PLAN.length) {
        setCards(next);
        setStep('place');
      } else setStep('done');
    };
    session.onPhase = (p) => {
      if (p === 'quiet' && at.current.practice) session.acceptStill();
    };
    return () => {
      session.onReading = null;
      session.onPhase = null;
    };
  }, [session, practice]);

  // In practice the cards slide in and the table is rocked by itself.
  useEffect(() => {
    if (!practice) return;
    sim.onSample = (q) => session.feed(q);
    return () => {
      sim.onSample = null;
    };
  }, [practice, sim, session]);
  useEffect(() => {
    if (!practice || step !== 'place') return;
    sim.setShim(cards ? { foot: 0, mm: cards * CARD_MM, recipe: { pieces: [{ item: CARD, count: cards }], folds: null, mm: cards * CARD_MM, error: 0 } } : null);
    const id = window.setTimeout(rock, 1500);
    return () => window.clearTimeout(id);
  }, [practice, step, cards, sim, rock]);
  useEffect(() => {
    if (!practice || step !== 'rock') return;
    const id = window.setTimeout(() => sim.rock(8), 400);
    return () => window.clearTimeout(id);
  }, [practice, step, sim, cards]);

  const stop = (): void => {
    motion.current?.stop();
    session.restart();
    setPractice(false);
    setStep('setup');
  };
  const summary = fit ? `Checked with bank cards of ${CARD_MM} mm: ${got.length} readings, typical miss ${fit.miss.toFixed(2)} mm, worst ${fit.worst.toFixed(2)} mm, scale ${fit.scale.toFixed(3)} ± ${(2 * fit.scaleSe).toFixed(3)}.` : '';
  const keep = (): void => {
    if (!fit) return;
    const c = { gain: gainFrom(fit), scale: fit.scale, miss: fit.miss, at: Date.now(), readings: got };
    saveCheck(c);
    setSaved(c);
    say(c.gain === 1 ? 'Saved. This phone needs no correction.' : `Saved. Readings from this phone are now multiplied by ${c.gain.toFixed(3)}.`);
  };
  const csv = (): void => {
    if (!fit) return;
    const rows = [['cards', 'true_added_mm', 'reading_mm', 'standard_error_mm', 'miss_mm'], ...got.map((g, i) => [g.cards, (g.cards * CARD_MM).toFixed(2), g.w.toFixed(3), g.se.toFixed(3), fit.misses[i].toFixed(3)])];
    download('phone-check.csv', new Blob([rows.map((r) => r.join(',')).join('\r\n')], { type: 'text/csv' }));
    say('Readings saved.');
  };

  useCommands('check', [{ id: 'ck-practice', label: 'Practise the card check', words: 'demo calibrate', run: startPractice }]);

  return (
    <ToolPage tabs={tabs} sim={sim} show={practice && step !== 'setup'} note={practice ? 'Practice table. The cards go under leg A' : 'Practice table'}>
      {step === 'setup' ? (
        <div className="flow">
          <h1 className="flow-h1">Test this phone with bank cards</h1>
          <p>Every bank card is {CARD_MM} mm thick. Rock the table with none, one, two and three under leg A, and see how close the readings come.</p>
          <SizeFields kind={kind} size={size} onKind={setKind} onSize={setSize} />
          <Trouble problem={problem} retry={() => void startDevice()} practise={startPractice} />
          <StartRow onDevice={() => void startDevice()} onPractice={startPractice} disabled={!spec} label="Start the check" />
          {saved.at ? (
            <p className="hint num">
              Last check: typical miss {saved.miss.toFixed(2)} mm, {saved.gain === 1 ? 'no correction needed' : `readings multiplied by ${saved.gain.toFixed(3)}`}.{' '}
              <button
                type="button"
                className="linkish"
                onClick={() => {
                  const old = saved;
                  clearCheck();
                  setSaved(readCheck());
                  say('The check was forgotten.', { label: 'Undo', run: () => (saveCheck(old), setSaved(old)) });
                }}
              >
                Forget it
              </button>
            </p>
          ) : null}
        </div>
      ) : step === 'place' ? (
        <div className="flow" aria-live="polite">
          <h2 className="flow-title">Put {cardsText(cards)} under leg A</h2>
          <p>{cards ? 'Leg A is the far left one. Push the cards right under the foot.' : 'Just the table on the floor. If it stands firm by itself, that is fine too.'}</p>
          <Steps now={cards} />
          {got.length ? <CardPlot got={got} units={units} /> : null}
          <div className="row">
            <Button main big onClick={rock}>
              Rock it now
            </Button>
            <Button quiet onClick={stop}>
              Stop
            </Button>
          </div>
        </div>
      ) : step === 'rock' ? (
        <div className="flow" aria-live="polite">
          <h2 className="flow-title">{s.phase === 'quiet' ? 'No rocking felt' : 'Rock it'}</h2>
          <p>{s.phase === 'quiet' ? 'With this many cards the table may stand firm. That counts as zero.' : 'Press one corner until the table knocks, then the opposite corner.'}</p>
          <Steps now={cards} />
          <div className="count num" role="meter" aria-valuemin={0} aria-valuemax={FULL_SWINGS} aria-valuenow={Math.min(FULL_SWINGS, s.swings)} aria-label="Swings felt">
            {Array.from({ length: FULL_SWINGS }, (_, i) => (
              <span key={i} className={i < s.swings ? 'on' : ''} />
            ))}
          </div>
          <Trace samples={() => session.samples} estimate={s.estimate} tick={s} height={104} />
          <div className="row">
            {s.phase === 'quiet' ? (
              <Button main onClick={() => session.acceptStill()}>
                It is still
              </Button>
            ) : null}
            <Button onClick={rock}>Start this one again</Button>
            <Button quiet onClick={stop}>
              Stop
            </Button>
          </div>
        </div>
      ) : fit ? (
        <div className="flow">
          <div>
            <p className="flow-big num still-text" aria-live="polite">
              {gapText(fit.miss, units, units === 'mm' ? 2 : 3)} {units}
            </p>
            <p className="flow-sub num">
              typical miss over {got.length} readings. The worst was {gapText(fit.worst, units, units === 'mm' ? 2 : 3)}.
            </p>
          </div>
          <CardPlot got={got} units={units} />
          <dl className="rows num">
            <div>
              <dt>A millimetre reads as</dt>
              <dd>
                {fit.scale.toFixed(2)} ± {(2 * fit.scaleSe).toFixed(2)} mm
              </dd>
            </div>
            <div>
              <dt>The floor's own wobble here</dt>
              <dd>
                {gapText(Math.abs(fit.floor), units, 2)} {units}
              </dd>
            </div>
          </dl>
          <div className="row">
            <Button
              main
              big
              onClick={() => {
                setCards(Math.min(6, Math.max(...got.map((g) => g.cards)) + (got.length > 7 ? 0 : 1)));
                setStep('place');
              }}
            >
              Add another reading
            </Button>
            {practice ? null : (
              <Button big onClick={keep}>
                Use for this phone
              </Button>
            )}
          </div>
          <div className="row">
            <Button small onClick={() => void copyText(summary).then((ok) => say(ok ? 'Result copied as one sentence.' : 'Copying is blocked in this browser.'))}>
              Copy the result
            </Button>
            <Button small onClick={csv}>
              Save the readings
            </Button>
            <Button small quiet onClick={stop}>
              Finish
            </Button>
          </div>
          {practice ? <p className="hint">These numbers come from a made-up phone on a made-up table. Do it once for real to get your own.</p> : null}
        </div>
      ) : null}
    </ToolPage>
  );
}

function Steps({ now }: { now: number }) {
  return (
    <ol className="card-steps num" aria-label="Readings in this check">
      {PLAN.map((n) => (
        <li key={n} className={n < now ? 'done' : n === now ? 'now' : ''} aria-current={n === now ? 'step' : undefined}>
          <span className="stack" aria-hidden="true">
            {Array.from({ length: n }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          {n === 0 ? 'none' : `${(n * CARD_MM).toFixed(2)} mm`}
        </li>
      ))}
    </ol>
  );
}

/** True thickness across, what the phone read upward. A perfect phone puts every dot on the line. */
function CardPlot({ got, units }: { got: readonly CardReading[]; units: 'mm' | 'in' }) {
  const fit = fitCards(got);
  const base = fit ? got.reduce((a, r) => a + (r.w - r.cards * CARD_MM), 0) / got.length : got[0].w;
  const top = Math.max(3, ...got.map((g) => g.cards)) * CARD_MM * 1.08;
  const W = 520;
  const H = 230;
  const x = (v: number): number => 46 + (v / top) * (W - 62);
  const low = -0.3;
  const y = (v: number): number => H - 26 - ((v - low) / (top - low)) * (H - 38);
  return (
    <svg className="trace card-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${got.length} readings against the true thickness of the cards`}>
      {Array.from({ length: Math.floor(top / CARD_MM) + 1 }, (_, i) => i * CARD_MM).map((v) => (
        <g key={v}>
          <path d={`M${x(v)} ${y(0)}V${y(top)}M${x(0)} ${y(v)}H${W - 12}`} stroke="var(--border-subtle)" />
          <text x={x(v)} y={H - 8} textAnchor="middle" className="axis">
            {gapText(v, units, 2)}
          </text>
          <text x={38} y={y(v) + 4} textAnchor="end" className="axis">
            {gapText(v, units, 2)}
          </text>
        </g>
      ))}
      <path d={`M${x(0)} ${y(0)}L${x(top)} ${y(top)}`} stroke="var(--text-primary)" strokeWidth="1.5" />
      {got.map((g, i) => {
        const v = g.w - base;
        return (
          <g key={i} className="throw now">
            <path d={`M${x(g.cards * CARD_MM)} ${y(v - 2 * g.se)}V${y(v + 2 * g.se)}`} stroke="var(--accent-primary)" strokeWidth="2" />
            <circle cx={x(g.cards * CARD_MM)} cy={y(v)} r="5.5" fill="var(--accent-primary)" stroke="var(--bg-elevated)" strokeWidth="2" />
          </g>
        );
      })}
    </svg>
  );
}
