import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FLOORS, floorName, type FloorKind } from '../core/floor';
import { FOOT_IDS, isSquare, TABLE_LIST, TABLES, type FootId, type TableKind } from '../core/table';
import { degrees, gapText, radians, turnWords } from '../core/units';
import { tableUrlSchema } from '../core/schema';
import { TableSim, type Telemetry } from '../state/sim';
import { useMedia, useReducedMotion, useTelemetry } from '../state/useSim';
import { absolute, go, href, readLocation, replaceUrl, useLocation } from '../state/router';
import { usePrefs } from '../state/prefs';
import type { Stage } from '../scene/Stage';
import { StageView } from '../ui/StageView';
import { Tape } from '../ui/Tape';
import { FixPanel } from '../ui/FixPanel';
import { Trace } from '../ui/Trace';
import { Button, Icon, Range, Segmented, Select } from '../ui/kit';
import { say, useCommands, useOverlay } from '../ui/overlay';
import { copyText } from '../ui/clipboard';
import { canSharePictures, savePostcard, sharePostcard } from '../ui/postcard';
import { wakeAudio } from '../audio/knock';
import { Hum } from '../audio/hum';
import { SetTable } from '../ui/SetTable';
import { TourCard, useTour } from '../ui/Tour';
import { TOPS } from '../scene/tops';
import { DRINKS, VESSELS } from '../core/slosh';

/** Floors worth showing first: each has a clear gap and tells a different story. */
const PRESETS: readonly { name: string; t: TableKind; f: FloorKind; s: number }[] = [
  { name: 'Café terrace', t: 'cafe', f: 'terrace', s: 11 },
  { name: 'Long dinner', t: 'dining', f: 'boards', s: 21 },
  { name: 'Round bistro', t: 'bistro', f: 'slab', s: 4 },
  { name: 'Spin cycle', t: 'washer', f: 'slab', s: 9 },
  { name: 'Garden party', t: 'cafe', f: 'lawn', s: 4 },
  { name: 'Broken tiles', t: 'cafe', f: 'tiles', s: 4 },
];

/** The opening plays once a visit, not each time somebody comes back to this page. */
let opened = false;
const SLOW = 0.14;

function status(t: Telemetry, units: 'mm' | 'in'): { big: string; small: string; tone: 'rock' | 'still' | 'busy' } {
  const n = t.phone.state === 'waiting' ? t.phone.swings.length : t.phone.state === 'reading' ? t.phone.reading.swings.length : 0;
  if (t.seek === 'rocking') return { big: 'Rocking it', small: n ? `${n} ${n === 1 ? 'swing' : 'swings'} read by the phone` : 'The phone is listening', tone: 'busy' };
  if (t.seek === 'turning' && t.advice) return { big: `Turning ${Math.round(Math.abs(degrees(t.advice.turn)))}°`, small: t.seekTurns === 1 ? 'First turn: to learn how the floor bends' : `Turn ${t.seekTurns}: to where the curve should cross zero`, tone: 'busy' };
  if (t.still) {
    const extra = t.shim ? 'Shimmed' : t.seek === 'done' ? `Found in ${t.seekTurns === 1 ? '1 turn' : `${t.seekTurns} turns`}` : `Turned ${Math.round(degrees(t.pose.a))}°`;
    return { big: 'Still', small: `${extra}. All four legs are down.`, tone: 'still' };
  }
  if (t.seek === 'stuck') return { big: `${gapText(t.gap, units)} ${units} left`, small: 'This floor has steps. Fill the last gap instead.', tone: 'rock' };
  return { big: `${gapText(t.gap, units)} ${units}`, small: `under leg ${t.lifted ?? (t.w > 0 ? 'B' : 'A')}`, tone: 'rock' };
}

export default function TableView() {
  const loc = useLocation();
  const prefs = usePrefs();
  const { units } = prefs;
  const [sim] = useState(() => {
    const u = tableUrlSchema.parse(readLocation().params);
    const first = Object.keys(readLocation().params).length === 0;
    return first ? new TableSim(PRESETS[0].t, PRESETS[0].f, PRESETS[0].s) : new TableSim(u.t, u.f, u.s, { x: u.x, y: u.y, a: radians(u.a) });
  });
  const t = useTelemetry(sim);
  const [tool, setTool] = useState<'turn' | 'slide'>('turn');
  const [lines, setLines] = useState(false);
  const [slow, setSlow] = useState(false);
  const [ear, setEar] = useState(false);
  const [near, setNear] = useState<FootId | null>(null);
  const [first] = useState(() => !opened);
  const stage = useRef<Stage | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reduced = useReducedMotion();
  const narrow = useMedia('(max-width: 1020px)');
  const snug = useMedia('(max-width: 1340px)');
  const ownUrl = useRef('');

  // Someone opened another shared table while this one was on screen.
  useEffect(() => {
    if (loc.route !== 'table' || loc.raw === ownUrl.current || !Object.keys(loc.params).length) return;
    const u = tableUrlSchema.parse(loc.params);
    if (u.t === sim.spec.id && u.f === sim.floor.kind && u.s === sim.floor.seed) return;
    sim.reset(u.t, u.f, u.s, { x: u.x, y: u.y, a: radians(u.a) });
  }, [loc, sim]);

  const link = useCallback(() => {
    const s = sim.read();
    return { t: s.kind, f: s.floor, s: s.seed, x: Number(s.pose.x.toFixed(3)), y: Number(s.pose.y.toFixed(3)), a: Number(degrees(s.pose.a).toFixed(1)) };
  }, [sim]);

  useEffect(() => {
    opened = true;
  }, []);
  useEffect(() => {
    sim.rate = slow ? SLOW : 1;
    return () => {
      sim.rate = 1;
    };
  }, [sim, slow]);
  useEffect(() => {
    if (!ear) return;
    const hum = new Hum();
    if (!hum.start()) {
      say('This browser will not play sound here.');
      setEar(false);
      return;
    }
    let raf = 0;
    const follow = (): void => {
      hum.set(sim.gap);
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      cancelAnimationFrame(raf);
      hum.stop();
    };
  }, [ear, sim]);
  // Watch the pieces go in, then step back to see the table stand.
  const shimAt = t.shim ? `${t.shim.foot}:${t.shim.mm.toFixed(3)}` : '';
  useEffect(() => {
    if (!shimAt) return;
    setNear(FOOT_IDS[Number(shimAt[0])]);
    const id = window.setTimeout(() => setNear(null), 1900);
    return () => window.clearTimeout(id);
  }, [shimAt]);

  // Keep the address in step once things have settled.
  useEffect(() => {
    if (t.moving || t.handOn) return;
    const id = window.setTimeout(() => {
      if (readLocation().route !== 'table') return;
      replaceUrl('table', link());
      ownUrl.current = window.location.hash;
    }, 400);
    return () => window.clearTimeout(id);
  }, [t, link]);

  useEffect(() => {
    sim.onShimLost = () => say('The shim stayed behind when the table moved.');
    return () => {
      sim.onShimLost = null;
    };
  }, [sim]);

  /** The headline stands on the same floor as the table. */
  const lean = useCallback(() => {
    const el = title.current;
    if (!el || reduced) return;
    const size = sim.isStill ? 0 : Math.min(1, 0.25 + sim.gap / 5);
    el.style.transform = `rotate(${(-sim.sway * 0.9 * size).toFixed(3)}deg)`;
    el.style.transformOrigin = sim.sway > 0 ? '0% 100%' : '100% 100%';
  }, [sim, reduced]);

  const tour = useTour(sim, () => {
    wakeAudio();
    setLines(false);
    setSlow(false);
    // Keep the visitor's table if it has a wobble worth watching and a spot to turn to.
    const n = sim.read();
    if (n.still || n.gap < 0.8 || !n.nearest) {
      const p = PRESETS[0];
      sim.reset(p.t, p.f, p.s);
      stage.current?.clearPrints();
    }
  });
  const load = (k: TableKind, f: FloorKind, s: number): void => {
    tour.stop();
    sim.reset(k, f, s);
    stage.current?.clearPrints();
  };
  const seek = (): void => {
    tour.stop();
    wakeAudio();
    sim.seek();
  };
  const share = async (): Promise<void> => {
    const ok = await copyText(absolute(href('table', link())));
    say(ok ? 'Link copied. It opens this table on this floor.' : 'Copying is blocked here. The address bar has the same link.');
  };
  const picture = async (): Promise<void> => {
    if (!stage.current) {
      say('The picture needs 3D graphics, which are off in this browser.');
      return;
    }
    await savePostcard(stage.current, sim.read(), units);
    say('Picture saved.');
  };
  const [shares] = useState(canSharePictures);
  const send = async (): Promise<void> => {
    if (!stage.current) {
      say('The picture needs 3D graphics, which are off in this browser.');
      return;
    }
    if (!(await sharePostcard(stage.current, sim.read(), units, absolute(href('table', link()))))) say('Sharing did not open, so the picture was saved.');
  };

  const calls = useRef({ seek, share, picture, stop: tour.stop });
  calls.current = { seek, share, picture, stop: tour.stop };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input,select,textarea,[role="dialog"],[role="radiogroup"]')) return;
      const o = useOverlay.getState();
      if (o.palette || o.help) return;
      const step = radians(e.shiftKey ? 10 : 2);
      const onButton = !!el.closest('button,a');
      switch (e.key) {
        case ' ':
          if (onButton) return;
          wakeAudio();
          sim.rock();
          break;
        case 'ArrowLeft':
          sim.turnBy(step);
          break;
        case 'ArrowRight':
          sim.turnBy(-step);
          break;
        case 'w':
        case 'W':
          sim.slideBy(0, 0.05);
          break;
        case 's':
        case 'S':
          sim.slideBy(0, -0.05);
          break;
        case 'a':
        case 'A':
          sim.slideBy(-0.05, 0);
          break;
        case 'd':
        case 'D':
          sim.slideBy(0.05, 0);
          break;
        case 'f':
        case 'F':
          calls.current.seek();
          break;
        case 'n':
        case 'N':
          sim.goNearestStill();
          break;
        case 'l':
        case 'L':
          setLines((v) => !v);
          break;
        case 'm':
        case 'M':
          setSlow((v) => !v);
          break;
        case 't':
        case 'T':
          wakeAudio();
          setEar((v) => !v);
          break;
        case 'i':
        case 'I':
          prefs.set({ panel: !usePrefs.getState().panel });
          break;
        default:
          return;
      }
      // Anyone who takes the table in hand ends the showing.
      calls.current.stop();
      e.preventDefault();
      sim.tell();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sim, prefs]);

  useCommands('table', [
    { id: 'tour', label: 'Show me how it works', words: 'tour demo help guide new start', run: tour.start },
    { id: 'seek', label: 'Find the still spot', hint: 'F', words: 'solve search steady fix', run: seek },
    { id: 'rock', label: 'Rock the table', hint: 'Space', words: 'push wobble measure', run: () => sim.rock() },
    { id: 'near', label: 'Jump to the nearest still spot', hint: 'N', words: 'cheat skip', run: () => void sim.goNearestStill() },
    { id: 'lines', label: lines ? 'Hide the still lines' : 'Show the still lines', hint: 'L', words: 'map contour zero blue where', run: () => setLines(!lines) },
    { id: 'slow', label: slow ? 'Back to full speed' : 'Slow motion', hint: 'M', words: 'slowmo speed time', run: () => setSlow(!slow) },
    { id: 'ear', label: ear ? 'Stop the tone' : 'Tune it by ear', hint: 'T', words: 'sound listen beat hum', run: () => (wakeAudio(), setEar(!ear)) },
    { id: 'newfloor', label: 'Try another floor', words: 'random seed', run: () => load(sim.spec.id, sim.floor.kind, (sim.floor.seed * 7 + 13) % 99991) },
    { id: 'share', label: 'Copy a link to this table', words: 'share url', run: () => void share() },
    { id: 'pic', label: 'Save a picture', words: 'export png postcard image', run: () => void picture() },
    ...TOPS.map((x) => ({ id: `top-${x.id}`, label: `Table top: ${x.name}`, words: 'material surface look', run: () => prefs.set({ top: x.id }) })),
    ...DRINKS.map((d) => ({ id: `drink-${d}`, label: `On the table: ${VESSELS[d].name}`, words: 'drink glass cup bowl spill', run: () => prefs.set({ drink: d }) })),
    ...PRESETS.map((p) => ({ id: `p-${p.name}`, label: `Open ${p.name}`, words: `preset sample ${TABLES[p.t].name} ${floorName(p.f)}`, run: () => load(p.t, p.f, p.s) })),
  ]);

  const st = status(t, units);
  const shift = useMemo(() => (narrow ? { x: 0, y: 0.06 } : { x: snug ? 0.17 : 0.125, y: -0.012 }), [narrow, snug]);
  const view = useMemo(() => (narrow ? { az: -0.56, el: 0.55, dist: 6.5 } : { az: -0.56, el: 0.55, dist: snug ? 6.5 : 6 }), [narrow, snug]);
  const loose = t.lifted ?? (t.w > 0 ? 'B' : 'A');
  const pair = { A: 'C', C: 'A', B: 'D', D: 'B' } as const;

  return (
    <div className={prefs.panel ? 'work' : 'work no-panel'}>
      <section
        className={near ? 'scene close-up' : 'scene'}
        aria-label="Table"
        onPointerDown={(e) => {
          if (e.target instanceof HTMLCanvasElement) tour.stop();
        }}
      >
        <StageView
          sim={sim}
          tool={tool}
          shift={shift}
          view={view}
          onStage={(s) => {
            stage.current = s;
          }}
          onFrame={lean}
          opening={first}
          stillLines={lines}
          focus={near}
          label={`${sim.spec.name} on ${floorName(t.floor).toLowerCase()}. ${st.big} ${st.small}`}
        />
        <div className="hero">
          <h1 ref={title}>Every wobbly table has a still spot.</h1>
          {tour.step === null ? (
            <>
              <p>
                It is never more than {isSquare(sim.spec) ? 'a quarter' : 'half a'} turn away. Push it, turn it.{' '}
                <button type="button" className="linky" onClick={tour.start} disabled={t.seek === 'rocking' || t.seek === 'turning'}>
                  Show me how
                </button>
              </p>
              <div className="row">
                <Button main big onClick={seek} disabled={t.seek === 'rocking' || t.seek === 'turning'}>
                  Find the still spot
                </Button>
                <Button big onClick={() => go('phone')}>
                  Use my phone
                </Button>
              </div>
            </>
          ) : (
            <TourCard tour={tour} />
          )}
        </div>
        <div className="scene-tools">
          <Segmented
            label="What dragging the table does"
            value={tool}
            onChange={setTool}
            options={[
              { id: 'turn', label: 'Turn' },
              { id: 'slide', label: 'Slide' },
            ]}
          />
          <div className="toggles" role="group" aria-label="Ways to look and listen">
            <button type="button" aria-pressed={lines} onClick={() => setLines(!lines)} title="Where this table would stand still, L">
              Still lines
            </button>
            <button type="button" aria-pressed={slow} onClick={() => setSlow(!slow)} title="Slow motion, M">
              Slow
            </button>
            <button type="button" aria-pressed={ear} onClick={() => (wakeAudio(), setEar(!ear))} title="The tone beats until the table stands, T">
              By ear
            </button>
          </div>
          <Button icon small aria-label={prefs.panel ? 'Hide the details' : 'Show the details'} aria-expanded={prefs.panel} onClick={() => prefs.set({ panel: !prefs.panel })}>
            {Icon.panel}
          </Button>
        </div>
        <div className={`readout ${st.tone}`} role="status" aria-live="polite">
          <p className="readout-big num">{st.big}</p>
          <p className="readout-small num">{st.small}</p>
        </div>
        {lines ? (
          <p className="scene-key">
            <span className="key line" /> Stand the middle of the table on this line and it is still.
          </p>
        ) : null}
        <Tape sim={sim} />
      </section>

      {prefs.panel ? (
        <aside className="panel" aria-label="Details">
          <div className="panel-in">
            <section className="block">
              <div className="row apart">
                <h2>{t.still ? 'It stands' : `Leg ${loose} is in the air`}</h2>
              </div>
              <dl className="rows num">
                <div>
                  <dt>Gap</dt>
                  <dd className={t.still ? 'still-text' : 'rock-text'}>
                    {gapText(t.gap, units, 2)} {units}
                  </dd>
                </div>
                <div>
                  <dt>Rocks on legs</dt>
                  <dd>{t.still ? 'none' : t.w > 0 ? 'A and C' : 'B and D'}</dd>
                </div>
                <div>
                  <dt>The phone reads</dt>
                  <dd>{t.phone.state === 'reading' ? `${gapText(t.phone.reading.gap, units, 2)} ± ${gapText(2 * t.phone.reading.se, units, 2)}` : t.phone.state === 'still' ? 'still' : t.handOn ? 'listening' : 'nothing yet'}</dd>
                </div>
                <div>
                  <dt>Nearest still spot</dt>
                  <dd>{t.nearest ? (Math.abs(t.nearest.turn) < 0.01 ? 'here' : turnWords(t.nearest.turn)) : 'none, the floor has steps'}</dd>
                </div>
              </dl>
              <div className="row">
                <Button onClick={() => (wakeAudio(), sim.rock())} disabled={t.handOn}>
                  Rock it <span className="kbd hide-small">Space</span>
                </Button>
                {t.spilled ? (
                  <Button quiet onClick={() => (sim.glass.refill(), sim.tell())}>
                    Refill the {VESSELS[prefs.drink].holds}
                  </Button>
                ) : null}
              </div>
            </section>

            {t.shim ? (
              <section className="block">
                <h2>Leg {(['A', 'B', 'C', 'D'] as const)[t.shim.foot]} is {t.shim.recipe ? 'shimmed' : 'wound out'}</h2>
                <p className="muted">
                  {gapText(t.shim.mm, units, 2)} {units} under it. {t.still ? 'The table stands.' : `${gapText(t.gap, units, 2)} ${units} still open.`}
                </p>
                <Button onClick={() => sim.setShim(null)}>Take it out</Button>
              </section>
            ) : !t.still ? (
              <section className="block">
                <h2>Make it stop</h2>
                <FixPanel
                  spec={sim.spec}
                  gap={t.phone.state === 'reading' ? t.phone.reading.gap : t.gap}
                  foot={loose}
                  other={pair[loose]}
                  advice={t.advice}
                  readings={t.readings.length}
                  onTurn={(a) => sim.turnBy(a.turn)}
                  onShim={(f, r) => sim.setShim({ foot: 'ABCD'.indexOf(f), mm: r.mm, recipe: r })}
                  onKind={(k) => setNear(k === 'turn' ? null : loose)}
                  onScrew={(f, mm) => sim.setShim({ foot: 'ABCD'.indexOf(f), mm, recipe: null })}
                />
              </section>
            ) : null}

            <section className="block">
              <h2>What the phone felt</h2>
              <Trace samples={() => sim.samples} estimate={t.phone} tick={t} />
              {t.readings.length ? (
                <table className="log num">
                  <thead>
                    <tr>
                      <th scope="col">Turned</th>
                      <th scope="col">Reading</th>
                      <th scope="col">Rocks on</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.readings.map((r, i) => (
                      <tr key={i}>
                        <td>{Math.round(degrees(r.pose.a))}°</td>
                        <td>{r.w === 0 ? 'still' : `${gapText(Math.abs(r.w), units, 2)} ± ${gapText(2 * r.se, units, 2)}`}</td>
                        <td>{r.w === 0 ? '' : r.w > 0 ? 'A, C' : 'B, D'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="hint">Rock the table and each reading is listed here.</p>
              )}
            </section>

            <section className="block">
              <h2>Table and floor</h2>
              <div className="chips" role="group" aria-label="Ready-made tables">
                {PRESETS.map((p) => (
                  <button key={p.name} type="button" className="chip" aria-pressed={t.kind === p.t && t.floor === p.f && t.seed === p.s} onClick={() => load(p.t, p.f, p.s)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <Select label="What rocks" value={t.kind} options={TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))} onChange={(k) => load(k, t.floor, t.seed)} />
              <Select label="Floor" value={t.floor} options={FLOORS.map((f) => ({ id: f.kind, label: f.name }))} onChange={(f) => load(t.kind, f, t.seed)} />
              <p className="hint">{FLOORS.find((f) => f.kind === t.floor)?.note}.</p>
              <SetTable top={t.kind !== 'washer'} />
              <div className="row apart">
                <span className="muted num">Floor number {t.seed}</span>
                <Button small onClick={() => load(t.kind, t.floor, (t.seed * 7 + 13) % 99991)}>
                  Another floor
                </Button>
              </div>
              <Range label="Bumps drawn larger" min={1} max={30} step={1} value={prefs.exaggeration} text={`${prefs.exaggeration} times`} onChange={(v) => prefs.set({ exaggeration: v })} />
              <div className="row">
                <Button small onClick={() => void share()}>
                  Copy link
                </Button>
                <Button small onClick={() => void picture()}>
                  Save picture
                </Button>
                {shares ? (
                  <Button small onClick={() => void send()}>
                    Share picture
                  </Button>
                ) : null}
              </div>
            </section>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
