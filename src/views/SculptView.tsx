import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MadeFloor, MAX_EDITS, packEdits, snap, startEdits, STARTS, unpackEdits, type Edit, type StartId } from '../core/made';
import { sculptBestSchema, sculptUrlSchema, type SculptBest } from '../core/schema';
import { isSquare, TABLES, type TableKind } from '../core/table';
import { degrees } from '../core/units';
import { nearestStill } from '../core/wobble';
import { TableSim } from '../state/sim';
import { useMedia, useTelemetry } from '../state/useSim';
import { absolute, href, replaceUrl, useLocation } from '../state/router';
import { load, save } from '../state/storage';
import type { Brush, Stage } from '../scene/Stage';
import { StageView } from '../ui/StageView';
import { Button, Range, Segmented, Select } from '../ui/kit';
import { Count } from '../ui/Count';
import { Tape } from '../ui/Tape';
import { say, useCommands } from '../ui/overlay';
import { copyText } from '../ui/clipboard';
import { wakeAudio } from '../audio/knock';

type Tool = 'raise' | 'lower' | 'cut';
type Outcome = { k: 'fresh' } | { k: 'turning'; deg: number } | { k: 'still'; deg: number } | { k: 'beaten' };
const KEY = 'qt.sculpt.v1';
const NONE: SculptBest = { tries: 0, beaten: 0, far: [] };
const CHOICES: readonly TableKind[] = ['cafe', 'bistro', 'dining'];
/** Millimetres a second while a finger rests on the floor. */
const FLOW = 15;

export default function SculptView() {
  const loc = useLocation();
  const params = useMemo(() => sculptUrlSchema.parse(loc.params), [loc.params]);
  const [first] = useState(() => {
    const sent = params.e ? unpackEdits(params.e) : null;
    return { edits: sent ?? startEdits('hills', 3), damaged: !!params.e && !sent, sent: !!sent };
  });
  const [kind, setKind] = useState<TableKind>(params.t);
  const [edits, setEdits] = useState<readonly Edit[]>(first.edits);
  const [past, setPast] = useState<(readonly Edit[])[]>([]);
  const [future, setFuture] = useState<(readonly Edit[])[]>([]);
  const [tool, setTool] = useState<Tool>('raise');
  const [size, setSize] = useState(0.22);
  const [step, setStep] = useState(6);
  const [lines, setLines] = useState(true);
  const [outcome, setOutcome] = useState<Outcome>({ k: 'fresh' });
  const [best, setBest] = useState<SculptBest>(() => load(KEY, sculptBestSchema, NONE));
  const [sim] = useState(() => {
    const s = new TableSim(params.t, 'slab', 1);
    s.setFloor(new MadeFloor(first.edits));
    return s;
  });
  const t = useTelemetry(sim);
  const stage = useRef<Stage | null>(null);
  const narrow = useMedia('(max-width: 1020px)');
  const snug = useMedia('(max-width: 1340px)');
  const spec = TABLES[kind];
  const limit = isSquare(spec) ? 45 : 90;
  const answer = useRef(0);

  useEffect(() => {
    if (first.damaged) say('That floor link is damaged, so here is a fresh floor.');
  }, [first.damaged]);

  const record = useCallback((deg: number | null) => {
    setBest((b) => {
      const next = { tries: b.tries + 1, beaten: b.beaten + (deg === null ? 1 : 0), far: deg === null ? b.far : [...b.far, Math.min(90, deg)].slice(-80) };
      save(KEY, next);
      return next;
    });
  }, []);

  /** A stroke has ended. Give the table a moment, then let it look for its spot. */
  const reply = useCallback((counts = true) => {
    window.clearTimeout(answer.current);
    answer.current = window.setTimeout(() => {
      // Hills can be steep here, so only a true break counts as no answer.
      const z = nearestStill(sim.h, sim.spec, sim.pose, 0.0008);
      if (!z) {
        setOutcome({ k: 'beaten' });
        if (counts) record(null);
        sim.rock(4);
        return;
      }
      const deg = Math.abs(degrees(z.a - sim.pose.a));
      if (counts) record(deg);
      if (deg < 0.4) setOutcome({ k: 'still', deg });
      else setOutcome({ k: 'turning', deg });
      sim.turnBy(z.a - sim.pose.a);
      sim.tell();
    }, 420);
  }, [sim, record]);
  useEffect(() => () => window.clearTimeout(answer.current), []);
  // Somebody sent this floor. Show at once what the table makes of it.
  useEffect(() => {
    if (!first.sent) return;
    const id = window.setTimeout(() => reply(false), 1500);
    return () => window.clearTimeout(id);
  }, [first.sent, reply]);
  useEffect(() => {
    if (outcome.k === 'turning' && !t.moving && t.still) setOutcome({ k: 'still', deg: outcome.deg });
  }, [outcome, t.moving, t.still]);

  const show = useCallback(
    (list: readonly Edit[]) => {
      sim.setFloor(new MadeFloor(list));
      sim.tell();
    },
    [sim],
  );
  const live = useRef({ edits, tool, size, step });
  live.current = { edits, tool, size, step };

  const commit = useCallback(
    (list: readonly Edit[]) => {
      setPast((p) => [...p.slice(-59), live.current.edits]);
      setFuture([]);
      setEdits(list);
      show(list);
      reply();
    },
    [show, reply],
  );
  const undo = (): void => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([edits, ...future].slice(0, 60));
    setEdits(prev);
    show(prev);
    reply(false);
  };
  const redo = (): void => {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, edits]);
    setEdits(next);
    show(next);
    reply(false);
  };

  // ---- the hand on the floor -------------------------------------------------
  const stroke = useRef<{ floor: MadeFloor; done: Edit[]; now: { x: number; y: number; r: number; mm: number } | null; from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const brush = useMemo<Brush>(() => {
    const cutOf = (): Edit | null => {
      const s = stroke.current;
      if (!s || Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) < 0.05) return null;
      return snap({ k: 's', x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2, a: Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x), mm: live.current.step });
    };
    const lay = (): void => {
      const s = stroke.current;
      if (s?.now && Math.abs(s.now.mm) > 0.02) s.done.push(snap({ k: 'b', ...s.now }));
      if (s) s.now = null;
    };
    return {
      radius: tool === 'cut' ? 0.03 : size,
      start: (x, y) => {
        wakeAudio();
        window.clearTimeout(answer.current);
        sim.cancelSeek();
        if (live.current.edits.length >= MAX_EDITS) {
          say('That is a lot of digging. Undo some of it, or start from a new floor.');
          return;
        }
        const floor = new MadeFloor(live.current.edits);
        stroke.current = { floor, done: [], now: live.current.tool === 'cut' ? null : { x, y, r: live.current.size, mm: 0 }, from: { x, y }, to: { x, y } };
        sim.setFloor(floor);
      },
      move: (x, y) => {
        const s = stroke.current;
        if (!s) return;
        s.to = { x, y };
        if (live.current.tool === 'cut') {
          const c = cutOf();
          sim.setFloor(new MadeFloor(c ? [...live.current.edits, c] : live.current.edits));
          return;
        }
        if (s.now && Math.hypot(x - s.now.x, y - s.now.y) > s.now.r * 0.45 && live.current.edits.length + s.done.length < MAX_EDITS - 1) {
          lay();
          s.now = { x, y, r: live.current.size, mm: 0 };
        }
      },
      hold: (_x, _y, dt) => {
        const s = stroke.current;
        if (!s?.now) return;
        const mm = (live.current.tool === 'raise' ? FLOW : -FLOW) * dt;
        s.now.mm += mm;
        s.floor.add({ k: 'b', x: s.now.x, y: s.now.y, r: s.now.r, mm });
        sim.setFloor(s.floor);
      },
      end: () => {
        const s = stroke.current;
        if (!s) return;
        if (live.current.tool === 'cut') {
          const c = cutOf();
          stroke.current = null;
          if (c) commit([...live.current.edits, c]);
          else {
            show(live.current.edits);
            say('Drag a line across the floor to cut a step.');
          }
          return;
        }
        lay();
        stroke.current = null;
        if (s.done.length) commit([...live.current.edits, ...s.done]);
      },
    };
  }, [size, tool, sim, commit, show]);

  const start = (id: StartId): void => {
    setOutcome({ k: 'fresh' });
    commit(startEdits(id, 1 + Math.floor(Math.random() * 9999)));
  };
  const change = (k: TableKind): void => {
    setKind(k);
    sim.reset(k, 'slab', 1);
    show(edits);
    setOutcome({ k: 'fresh' });
    reply(false);
  };
  const share = async (): Promise<void> => {
    const ok = await copyText(absolute(href('sculpt', { e: packEdits(edits), t: kind })));
    say(ok ? 'Link copied. It carries this whole floor.' : 'Copying is blocked in this browser.');
  };
  useEffect(() => {
    if (params.e) replaceUrl('sculpt', {});
  }, [params.e]);

  const keys = useRef({ undo, redo });
  keys.current = { undo, redo };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement).closest('input,select,textarea,[role="dialog"],[role="radiogroup"]')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) keys.current.redo();
        else keys.current.undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'r') setTool('raise');
      else if (k === 'l') setTool('lower');
      else if (k === 'c') setTool('cut');
      else if (k === 'arrowleft') sim.turnBy(0.035);
      else if (k === 'arrowright') sim.turnBy(-0.035);
      else return;
      e.preventDefault();
      sim.tell();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sim]);

  useCommands('sculpt', [
    { id: 'sc-raise', label: 'Push the floor up', hint: 'R', words: 'brush hill', run: () => setTool('raise') },
    { id: 'sc-lower', label: 'Push the floor down', hint: 'L', words: 'brush dip', run: () => setTool('lower') },
    { id: 'sc-cut', label: 'Cut a step', hint: 'C', words: 'crack break', run: () => setTool('cut') },
    { id: 'sc-undo', label: 'Undo the last stroke', hint: 'Ctrl Z', run: undo },
    { id: 'sc-share', label: 'Copy a link to this floor', words: 'share challenge', run: () => void share() },
    ...STARTS.map((s) => ({ id: `sc-${s.id}`, label: `Start from ${s.name.toLowerCase()}`, words: 'new floor reset', run: () => start(s.id) })),
  ]);

  const far = best.far.length ? Math.max(...best.far.filter((d) => d <= limit + 0.5)) : 0;
  const line = ((): { big: string; small: string; tone: string } => {
    if (outcome.k === 'beaten') return { big: 'You beat it', small: 'You cut a step. The proof only covers floors without one.', tone: 'rock' };
    if (outcome.k === 'turning') return { big: `${Math.round(outcome.deg)}°`, small: 'and it stands', tone: 'busy' };
    if (outcome.k === 'still') return outcome.deg < 0.4 ? { big: 'Still', small: 'It did not even have to turn.', tone: 'still' } : { big: 'Still', small: `It turned ${Math.round(outcome.deg)}°. It never needs more than ${limit}°.`, tone: 'still' };
    return { big: 'Your move', small: tool === 'cut' ? 'Drag a line across the floor.' : 'Press on the floor and drag.', tone: 'busy' };
  })();

  return (
    <div className="sculpt">
      <section className="scene sculpt-scene" aria-label="Floor you can shape">
        <StageView
          sim={sim}
          tool="turn"
          shift={narrow ? { x: 0, y: 0.06 } : { x: snug ? 0.17 : 0.1, y: 0.0 }}
          view={narrow ? VIEW_NARROW : snug ? VIEW_SNUG : VIEW_WIDE}
          onStage={(s) => {
            stage.current = s;
          }}
          brush={brush}
          stillLines={lines}
          opening
          label={`${spec.name} on a floor you can shape. ${line.big}. ${line.small}`}
        />
        <div className="hero">
          <h1>{first.sent ? 'Can you beat this floor?' : 'Try to beat the table.'}</h1>
          <p>Push the floor into any shape you like. The table finds a still spot every time.</p>
        </div>
        <div className="scene-tools">
          <div className="toggles">
            <button type="button" aria-pressed={lines} onClick={() => setLines(!lines)}>
              Still lines
            </button>
          </div>
        </div>
        <div className={`readout ${line.tone}`} role="status" aria-live="polite">
          <p className="readout-big num">{line.big}</p>
          <p className="readout-small num">{line.small}</p>
        </div>
        <Tape sim={sim} />
      </section>
      <aside className="panel sculpt-panel" aria-label="Tools and tries">
        <div className="panel-in">
          <section className="block">
            <h2>Your hand</h2>
            <Segmented
              fill
              label="What your finger does to the floor"
              value={tool}
              onChange={setTool}
              options={[
                { id: 'raise', label: 'Raise' },
                { id: 'lower', label: 'Lower' },
                { id: 'cut', label: 'Cut' },
              ]}
            />
            {tool === 'cut' ? (
              <Range label="Height of the step" min={2} max={10} step={1} value={step} text={`${step} mm`} onChange={setStep} />
            ) : (
              <Range label="Width of the push" min={0.12} max={0.42} step={0.02} value={size} text={`${Math.round(size * 200)} cm`} onChange={setSize} />
            )}
            <div className="row">
              <Button onClick={undo} disabled={!past.length}>
                Undo
              </Button>
              <Button onClick={redo} disabled={!future.length}>
                Redo
              </Button>
              <Button onClick={() => void share()}>Send this floor</Button>
            </div>
          </section>
          <section className="block">
            <h2>How far it had to turn</h2>
            <Throws far={best.far} limit={limit} last={outcome.k === 'still' || outcome.k === 'turning' ? outcome.deg : null} />
            <dl className="tally three num">
              <div>
                <dd>
                  <Count value={best.tries} />
                </dd>
                <dt>tries</dt>
              </div>
              <div className="still">
                <dd>
                  <Count value={far} />°
                </dd>
                <dt>furthest</dt>
              </div>
              <div className={best.beaten ? 'rock' : ''}>
                <dd>
                  <Count value={best.beaten} />
                </dd>
                <dt>beaten</dt>
              </div>
            </dl>
            {best.tries ? (
              <Button
                small
                quiet
                onClick={() => {
                  const old = best;
                  setBest(NONE);
                  save(KEY, NONE);
                  say('Score cleared.', {
                    label: 'Undo',
                    run: () => {
                      setBest(old);
                      save(KEY, old);
                    },
                  });
                }}
              >
                Clear the score
              </Button>
            ) : null}
          </section>
          <section className="block">
            <h2>Start again</h2>
            <div className="chips" role="group" aria-label="Floors to start from">
              {STARTS.map((s) => (
                <button key={s.id} type="button" className="chip" onClick={() => start(s.id)}>
                  {s.name}
                </button>
              ))}
            </div>
            <Select label="Table" value={kind} options={CHOICES.map((id) => ({ id, label: TABLES[id].name }))} onChange={change} />
          </section>
        </div>
      </aside>
    </div>
  );
}

const VIEW_WIDE = { az: -0.56, el: 0.72, dist: 5.9 };
const VIEW_SNUG = { az: -0.56, el: 0.72, dist: 6.6 };
const VIEW_NARROW = { az: -0.56, el: 0.74, dist: 6.6 };

/** Every try as a dot on a line that ends where the proof says it must. */
function Throws({ far, limit, last }: { far: readonly number[]; limit: number; last: number | null }) {
  const W = 340;
  const x = (d: number): number => 8 + (d / limit) * (W - 16);
  const piles = new Map<number, number>();
  const shown = far.filter((d) => d <= limit + 0.5);
  return (
    <svg className="throws" viewBox={`0 0 ${W} 104`} role="img" aria-label={shown.length ? `${shown.length} tries, the furthest ${Math.round(Math.max(...shown))} degrees, never past ${limit}` : `No tries yet. The line ends at ${limit} degrees.`}>
      <path d={`M8 72H${W - 8}`} stroke="var(--border-strong)" />
      {Array.from({ length: limit / 5 + 1 }, (_, i) => i * 5).map((d) => (
        <path key={d} d={`M${x(d)} 72v${d % 15 ? 5 : 9}`} stroke="var(--border-strong)" />
      ))}
      {[0, limit / 3, (2 * limit) / 3, limit].map((d, i) => (
        <text key={d} x={x(d)} y={96} textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'} className="axis">
          {d}°
        </text>
      ))}
      <path d={`M${W - 8} 8v64`} stroke="var(--accent-primary)" strokeWidth="2.5" />
      {shown.map((d, i) => {
        const bin = Math.round((d / limit) * 38);
        const n = piles.get(bin) ?? 0;
        piles.set(bin, n + 1);
        const now = last !== null && i === shown.length - 1;
        return <circle key={`${i}-${d.toFixed(2)}`} className={now ? 'throw now' : 'throw'} cx={Math.min(W - 13, x(Math.min(limit, d)))} cy={66 - (n % 7) * 9} r={now ? 5 : 3.6} />;
      })}
    </svg>
  );
}
