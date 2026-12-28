import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRng, hashSeed } from '../core/rng';
import type { FloorKind } from '../core/floor';
import { blindBestSchema, blindUrlSchema, type BlindBest } from '../core/schema';
import { turnTrial } from '../core/bench';
import { dayNumber, lastWeek, record, running } from '../core/record';
import { STILL_MM } from '../core/wobble';
import { degrees, gapText, radians } from '../core/units';
import type { TableKind } from '../core/table';
import { TableSim } from '../state/sim';
import { useMedia, useTelemetry } from '../state/useSim';
import { load, save } from '../state/storage';
import { absolute, go, href, useLocation } from '../state/router';
import { usePrefs } from '../state/prefs';
import type { Stage } from '../scene/Stage';
import { StageView } from '../ui/StageView';
import { Tape } from '../ui/Tape';
import { Button } from '../ui/kit';
import { say, useCommands } from '../ui/overlay';
import { copyText } from '../ui/clipboard';
import { wakeAudio } from '../audio/knock';

const ROCKS = 5;
const KEY = 'qt.blind.v1';
const START: BlindBest = { played: 0, best: 99, streak: 0, lastDay: '', week: [] };
const isDay = (s: number): boolean => s > 20200000 && s < 21000000;
const dayText = (s: number): string => new Date(Math.floor(s / 10000), (Math.floor(s / 100) % 100) - 1, s % 100).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

/** A floor with a clear gap and a real still spot, chosen by the seed alone. */
export function blindFloor(seed: number, kind: TableKind): { kind: FloorKind; seed: number } {
  const r = createRng(hashSeed('blind', seed));
  for (let i = 0; i < 60; i++) {
    const f = { kind: (['terrace', 'slab', 'cellar'] as const)[Math.floor(r.next() * 3)], seed: Math.floor(r.next() * 90000) };
    const s = new TableSim(kind, f.kind, f.seed);
    const n = s.nearest();
    if (s.gap > 1 && s.gap < 6 && n && Math.abs(n.turn) > 0.14) return f;
  }
  return { kind: 'terrace', seed: 11 };
}

export default function BlindView() {
  const loc = useLocation();
  const params = useMemo(() => blindUrlSchema.parse(loc.params), [loc.params]);
  const seed = params.s || dayNumber();
  return <Round key={`${seed}:${params.t}`} seed={seed} kind={params.t} />;
}

function Round({ seed, kind }: { seed: number; kind: TableKind }) {
  const units = usePrefs((s) => s.units);
  const floor = useMemo(() => blindFloor(seed, kind), [seed, kind]);
  const [sim] = useState(() => new TableSim(kind, floor.kind, floor.seed));
  const t = useTelemetry(sim);
  const [used, setUsed] = useState(0);
  const [done, setDone] = useState<null | { gap: number; still: boolean; rocks: number }>(null);
  const [best, setBest] = useState<BlindBest>(() => load(KEY, blindBestSchema, START));
  const stage = useRef<Stage | null>(null);
  const narrow = useMedia('(max-width: 1020px)');
  const rival = useMemo(() => (done ? turnTrial(floor.seed, kind, floor.kind) : null), [done, floor, kind]);

  const rock = useCallback(() => {
    if (done || used >= ROCKS || sim.read().handOn) return;
    wakeAudio();
    setUsed(used + 1);
    sim.rock(6);
  }, [done, used, sim]);

  const lock = useCallback(() => {
    if (done) return;
    const gap = sim.gap;
    const still = gap < STILL_MM;
    setDone({ gap, still, rocks: used });
    const next = record(best, { today: seed === dayNumber(), still, rocks: used });
    setBest(next);
    save(KEY, next);
    sim.tell();
  }, [done, sim, used, best, seed]);

  const share = async (): Promise<void> => {
    if (!done) return;
    const title = isDay(seed) ? dayText(seed) : `floor ${seed}`;
    const line = done.still ? `Still in ${done.rocks} ${done.rocks === 1 ? 'rock' : 'rocks'}` : `${done.gap.toFixed(1)} mm left after ${done.rocks} ${done.rocks === 1 ? 'rock' : 'rocks'}`;
    const ok = await copyText(`Blind turn, ${title}\n${line}\n${absolute(href('blind', { s: seed, t: kind }))}`);
    say(ok ? 'Result copied, with a link to the same floor.' : 'Copying is blocked in this browser.');
  };
  const another = (): void => go('blind', { s: 1 + Math.floor(Math.random() * 999999), t: kind });

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input,select,textarea,[role="dialog"]')) return;
      const step = radians(e.shiftKey ? 10 : 2);
      if (e.key === ' ' && !el.closest('button,a')) rock();
      else if (e.key === 'ArrowLeft' && !done) sim.turnBy(step);
      else if (e.key === 'ArrowRight' && !done) sim.turnBy(-step);
      else if (e.key === 'Enter' && !el.closest('button,a')) lock();
      else return;
      e.preventDefault();
      sim.tell();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [rock, lock, sim, done]);

  useCommands('blind', [
    { id: 'b-rock', label: 'Rock the table', hint: 'Space', run: rock },
    { id: 'b-lock', label: 'Leave it here', hint: 'Enter', words: 'lock finish answer', run: lock },
    { id: 'b-new', label: 'Another hidden floor', words: 'random new', run: another },
  ]);

  const left = ROCKS - used;
  const last = t.readings[t.readings.length - 1];
  return (
    <div className="work blind">
      <section className="scene" aria-label="Hidden floor">
        <StageView
          sim={sim}
          tool="turn"
          hidden={!done}
          shift={narrow ? { x: 0, y: 0.06 } : { x: 0.125, y: -0.012 }}
          view={narrow ? { az: -0.56, el: 0.55, dist: 6.5 } : { az: -0.56, el: 0.55, dist: 6 }}
          onStage={(s) => {
            stage.current = s;
          }}
          label={done ? 'The floor, shown' : 'A table on a covered floor'}
        />
        <div className="hero">
          <h1>{done ? (done.still ? 'It stands.' : 'It still rocks.') : 'The floor is covered.'}</h1>
          <p>
            {done
              ? done.still
                ? `You found a still spot with ${done.rocks} ${done.rocks === 1 ? 'rock' : 'rocks'}.`
                : `${gapText(done.gap, units)} ${units} left under one leg.`
              : `Turn the table and stop where it stands. You may rock it ${ROCKS} times to feel your way.`}
          </p>
          <div className="row">
            {done ? (
              <>
                <Button main big onClick={another}>
                  Another floor
                </Button>
                <Button big onClick={() => void share()}>
                  Copy result
                </Button>
              </>
            ) : (
              <>
                <Button main big onClick={rock} disabled={left === 0 || t.handOn || t.moving}>
                  {left === 0 ? 'No rocks left' : `Rock it, ${left} left`}
                </Button>
                <Button big onClick={lock} disabled={t.handOn || used === 0}>
                  Leave it here
                </Button>
              </>
            )}
          </div>
        </div>
        <div className={`readout ${done ? (done.still ? 'still' : 'rock') : last && !t.moving ? (last.w === 0 ? 'still' : 'rock') : 'busy'}`} role="status" aria-live="polite">
          <p className="readout-big num">{t.handOn ? 'Rocking' : done ? (done.still ? 'Still' : `${gapText(done.gap, units)} ${units}`) : `${Math.round(degrees(t.pose.a))}°`}</p>
          <p className="readout-small num">{done ? `left at ${Math.round(degrees(t.pose.a))}°` : last ? `last reading ${last.w === 0 ? 'still' : `${gapText(Math.abs(last.w), units)} ${units}, on legs ${last.w > 0 ? 'A and C' : 'B and D'}`}` : 'Drag the tape or the table to turn it'}</p>
        </div>
        <Tape sim={sim} hidden={!done} showCurve={!!done} />
      </section>
      <aside className="panel" aria-label="Round">
        <div className="panel-in">
          <section className="block">
            <h2>{isDay(seed) ? dayText(seed) : `Floor ${seed}`}</h2>
            <p className="muted">{isDay(seed) ? 'Everyone gets this floor today.' : 'Anyone with the link gets this same floor.'}</p>
            <ol className="rock-row num" aria-label={`${used} of ${ROCKS} rocks used`}>
              {Array.from({ length: ROCKS }, (_, i) => {
                const r = t.readings[i];
                return (
                  <li key={i} className={r ? (r.w === 0 ? 'still' : 'rock') : i < used ? 'now' : ''}>
                    {r ? (
                      <>
                        <strong>{r.w === 0 ? '0' : gapText(Math.abs(r.w), units)}</strong>
                        <span>{Math.round(degrees(r.pose.a))}°</span>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <p className="hint">The blue band on the tape is what your readings say about the turns you have not tried.</p>
          </section>
          {done && rival ? (
            <section className="block">
              <h2>You and the planner</h2>
              <table className="log num">
                <thead>
                  <tr>
                    <th scope="col"> </th>
                    <th scope="col">Rocks</th>
                    <th scope="col">Gap left</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">You</th>
                    <td>{done.rocks}</td>
                    <td>
                      {gapText(done.gap, units, 2)} {units}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Planner</th>
                    <td>{(rival.turns ?? 5) + 1}</td>
                    <td>
                      {gapText(rival.after, units, 2)} {units}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="hint">The planner played the same floor with the same kind of phone, and sloppier hands than yours: it turns to within about one degree.</p>
            </section>
          ) : null}
          <section className="block">
            <h2>Your record</h2>
            <dl className="rows num">
              <div>
                <dt>Played</dt>
                <dd>{best.played}</dd>
              </div>
              <div>
                <dt>Fewest rocks to stand</dt>
                <dd>{best.best < 99 ? best.best : 'none yet'}</dd>
              </div>
              <div>
                <dt>Days in a row</dt>
                <dd>{running(best)}</dd>
              </div>
            </dl>
            <ol className="week num" aria-label="Daily floors, the last seven days">
              {lastWeek(best).map(({ date, round }) => {
                const name = date.toLocaleDateString(undefined, { weekday: 'long' });
                const what = !round ? 'not played' : round.still ? `stood after ${round.rocks} rocks` : 'still rocked';
                return (
                  <li key={date.getTime()} aria-label={`${name}: ${what}`} title={`${name}: ${what}`}>
                    <span className={round ? (round.still ? 'still' : 'rock') : ''}>{round?.still ? round.rocks : round ? '×' : ''}</span>
                    <small aria-hidden="true">{date.toLocaleDateString(undefined, { weekday: 'narrow' })}</small>
                  </li>
                );
              })}
            </ol>
            <div className="row">
              {isDay(seed) && seed === dayNumber() ? null : (
                <Button small onClick={() => go('blind')}>
                  Today’s floor
                </Button>
              )}
              <Button small onClick={another}>
                Another floor
              </Button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
