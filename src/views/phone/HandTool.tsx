import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clockWords, hunt, reach, type Answer, type Hunt } from '../../core/byhand';
import { createRng } from '../../core/rng';
import type { FloorKind } from '../../core/floor';
import { TABLES, type FootId, type TableKind } from '../../core/table';
import { STILL_MM, wobble } from '../../core/wobble';
import { gapText, radians } from '../../core/units';
import { shimRecipes, describeRecipe } from '../../core/shim';
import { TableSim } from '../../state/sim';
import { pocketItems, usePrefs } from '../../state/prefs';
import { useMedia, useReducedMotion } from '../../state/useSim';
import { wakeAudio } from '../../audio/knock';
import { Button, Range, Segmented } from '../../ui/kit';
import { say, useCommands } from '../../ui/overlay';
import { TopView, TurnGuide } from '../../ui/Flow';
import { ShimPicture } from '../../ui/ShimPicture';
import { OnePad } from '../../ui/Pads';
import { ToolPage } from './shared';

type Shape = 'square' | 'long';
type Step = 'setup' | 'mark' | 'firm' | 'hunt';
const KIND: Record<Shape, TableKind> = { square: 'cafe', long: 'dining' };

const rocking = (sim: TableSim, deg: number): number => wobble(sim.h, sim.spec, { x: 0, y: 0, a: radians(deg) });

/** What the marked corner does on the practice table after turning to an angle. */
function truthAt(sim: TableSim, start: number, deg: number): Answer {
  const w = rocking(sim, deg);
  if (Math.abs(w) < STILL_MM) return 'none';
  return Math.sign(w) === Math.sign(start) ? 'mark' : 'next';
}

/** A practice floor with a clear wobble that the hunt can finish on. */
export function practiceTable(kind: TableKind, salt: number): TableSim {
  const r = createRng(salt);
  const floors: FloorKind[] = ['slab', 'terrace', 'cellar'];
  for (let i = 0; i < 80; i++) {
    const sim = new TableSim(kind, floors[Math.floor(r.next() * floors.length)], Math.floor(r.next() * 9000));
    const start = rocking(sim, 0);
    if (Math.abs(start) < 1 || Math.abs(start) > 4.5) continue;
    const answers: Answer[] = [];
    let h = hunt(answers, reach(kind === 'cafe'));
    while (h.state.k === 'turn' && answers.length < 12) {
      answers.push(truthAt(sim, start, h.state.to));
      h = hunt(answers, reach(kind === 'cafe'));
    }
    if (h.state.k === 'still' && h.looks.length >= 2) return sim;
  }
  return new TableSim(kind, 'terrace', 11);
}

export function HandTool({ tabs }: { tabs: ReactNode }) {
  const [shape, setShape] = useState<Shape>('square');
  const [step, setStep] = useState<Step>('setup');
  const [practice, setPractice] = useState(false);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [sim, setSim] = useState(() => new TableSim('cafe', 'slab', 2));
  const start = useRef(1);
  const [mark, setMark] = useState<FootId>('A');
  const spec = TABLES[KIND[shape]];
  const span = reach(shape === 'square');
  const h = hunt(answers, span);
  const goal = h.state.k === 'turn' || h.state.k === 'close' ? h.state.to : h.at;

  const begin = (withPractice: boolean): void => {
    wakeAudio();
    setAnswers([]);
    setPractice(withPractice);
    if (withPractice) {
      const next = practiceTable(KIND[shape], Date.now() & 0xffffff);
      start.current = rocking(next, 0);
      setMark(start.current > 0 ? 'B' : 'A');
      setSim(next);
    } else setMark('A');
    setStep('mark');
  };
  const stop = (): void => {
    setStep('setup');
    setPractice(false);
    setAnswers([]);
  };

  // Each new instruction starts from the top, where its first words are.
  const calm = useReducedMotion();
  useEffect(() => {
    if (step !== 'setup' && window.scrollY > 0) window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  }, [step, answers.length, calm]);

  // The practice table follows the instructions by itself.
  useEffect(() => {
    if (!practice || step !== 'hunt') return;
    sim.goTo({ x: 0, y: 0, a: radians(goal) });
    sim.tell();
  }, [practice, step, goal, sim]);

  const answer = (a: Answer): void => {
    if (h.state.k !== 'turn') return;
    if (practice) {
      const truth = truthAt(sim, start.current, h.state.to);
      if (truth !== a) {
        say(truth === 'none' ? 'Look again: nothing moves here.' : truth === 'mark' ? `Look again: leg ${mark} and the one opposite still move.` : `Look again: the neighbours of leg ${mark} move now.`);
        sim.rock(6);
        return;
      }
    }
    setAnswers([...answers, a]);
  };

  useCommands('hand', [{ id: 'hand-practice', label: 'Practise fixing a table by hand', words: 'no sensor manual turn', run: () => begin(true) }]);

  const push = practice ? (
    <Button
      onClick={() => {
        wakeAudio();
        sim.rock(8);
      }}
    >
      Push it
    </Button>
  ) : null;

  return (
    <ToolPage tabs={tabs} sim={sim} show={practice && step !== 'setup'} pin={practice && step !== 'setup'} note={practice ? `Practice table. The mark is on leg ${mark}` : 'Practice table'}>
      {step === 'setup' ? (
        <div className="flow">
          <h1 className="flow-h1">No sensor? Find it by hand</h1>
          <p>Push down on the corners and say which one moves. You are told how far to turn. There is nothing to measure.</p>
          <div className="field">
            <span>Where the legs stand</span>
            <Segmented
              fill
              label="Where the legs stand"
              value={shape}
              onChange={setShape}
              options={[
                { id: 'square', label: 'In a square' },
                { id: 'long', label: 'Longer one way' },
              ]}
            />
          </div>
          <div className="row">
            <Button main big onClick={() => begin(false)}>
              I am at a table
            </Button>
            <Button big onClick={() => begin(true)}>
              Practise here
            </Button>
          </div>
          <p className="hint">{shape === 'square' ? 'For legs in a square, the still spot is never more than a quarter turn away.' : 'For a longer table, the still spot is never more than half a turn away. It needs room to swing.'}</p>
        </div>
      ) : step === 'mark' ? (
        <div className="flow" aria-live="polite">
          <h2 className="flow-title">{practice ? `Leg ${mark} has the mark` : 'Mark one loose corner'}</h2>
          <p>
            {practice
              ? `Push the table and watch. Leg ${mark} and the leg opposite are the pair that moves.`
              : 'Push down on each corner in turn. When one goes down with a knock, put something small on it, like a sugar packet. That is your mark.'}
          </p>
          <TopView spec={spec} up={mark} />
          <div className="row">
            <Button main big onClick={() => setStep('hunt')}>
              {practice ? 'Go on' : 'It is marked'}
            </Button>
            {push}
            {practice ? null : (
              <Button big onClick={() => setStep('firm')}>
                No corner moves
              </Button>
            )}
          </div>
          <Button small quiet onClick={stop}>
            Stop
          </Button>
        </div>
      ) : step === 'firm' ? (
        <div className="flow">
          <p className="flow-big still-text" aria-live="polite">
            Still.
          </p>
          <p>Then this table already stands. Nothing to do.</p>
          <div className="row">
            <Button main big onClick={stop}>
              Another table
            </Button>
          </div>
        </div>
      ) : h.state.k === 'turn' ? (
        <Turning h={h} to={h.state.to} span={span} shape={shape} mark={mark} practice={practice} push={push} onAnswer={answer} onUndo={() => setAnswers(answers.slice(0, -1))} onStop={stop} />
      ) : h.state.k === 'still' ? (
        <div className="flow">
          <p className="flow-big still-text" aria-live="polite">
            Still.
          </p>
          <p className="flow-sub num">
            {h.looks.length === 1 ? 'One turn' : `${h.looks.length} turns`}, ending {Math.round(h.at)}° from where you began. Nothing was measured.
          </p>
          <HuntStrip h={h} span={span} />
          <div className="row">
            <Button main big onClick={stop}>
              Another table
            </Button>
            <Button quiet onClick={() => setAnswers(answers.slice(0, -1))}>
              Undo the last answer
            </Button>
          </div>
        </div>
      ) : (
        <div className="flow" aria-live="polite">
          <h2 className="flow-title">{h.state.k === 'close' ? 'As close as hands get' : 'The change never came'}</h2>
          <p>
            {h.state.k === 'close'
              ? `Turn it to ${Math.round(h.state.to)}° from where you began and leave it there. You are within ${Math.max(1, Math.round(h.state.within))}° of the spot. If it still knocks, the floor has a step there.`
              : 'The same corner kept moving the whole way. Take back an answer if one was wrong, or fill the gap instead.'}
          </p>
          <HuntStrip h={h} span={span} />
          <FillGap mark={mark} />
          <div className="row">
            <Button onClick={() => setAnswers(answers.slice(0, -1))}>Undo the last answer</Button>
            <Button quiet onClick={stop}>
              Another table
            </Button>
          </div>
        </div>
      )}
    </ToolPage>
  );
}

function Turning({ h, to, span, shape, mark, practice, push, onAnswer, onUndo, onStop }: { h: Hunt; to: number; span: number; shape: Shape; mark: FootId; practice: boolean; push: ReactNode; onAnswer: (a: Answer) => void; onUndo: () => void; onStop: () => void }) {
  const delta = to - h.at;
  const spec = TABLES[KIND[shape]];
  const wide = useMedia('(min-width: 1021px)');
  // Beside a practice table on a small screen, the flat drawing would push the answers off it.
  const drawn = !practice || wide;
  return (
    <div className="flow hand-turn" aria-live="polite">
      <h2 className="flow-title num">
        Turn it {Math.round(Math.abs(delta))}° {delta > 0 ? 'anticlockwise' : 'clockwise'}
      </h2>
      <p>{practice ? 'The practice table turns itself. Push it, and see which corner lifts.' : `Seen from above, that is about ${clockWords(delta)}. Keep its middle where it was.`}</p>
      {drawn ? <TurnGuide spec={spec} from={radians(h.at)} now={radians(h.at)} goal={radians(to)} mark={mark} /> : null}
      {practice ? <div className="row">{push}</div> : <p>Now push down on the marked corner, then on the one beside it.</p>}
      <div className="answers" role="group" aria-label="Which corner moves">
        <Button big onClick={() => onAnswer('mark')}>
          The marked one moves
        </Button>
        <Button big onClick={() => onAnswer('next')}>
          Its neighbour moves
        </Button>
        <Button big main onClick={() => onAnswer('none')}>
          Neither: it stands
        </Button>
      </div>
      <HuntStrip h={h} span={span} />
      <div className="row">
        <Button small onClick={onUndo} disabled={!h.looks.length}>
          Undo
        </Button>
        <Button small quiet onClick={onStop}>
          Stop
        </Button>
      </div>
    </div>
  );
}

/** The quarter or half turn laid out flat, with the part that can still hold the spot. */
function HuntStrip({ h, span }: { h: Hunt; span: number }) {
  const W = 340;
  const x = (d: number): number => 10 + (d / span) * (W - 20);
  const lo = x(h.lo);
  const hi = x(h.hi ?? span);
  const found = h.state.k === 'still';
  return (
    <figure className="hunt">
      <svg viewBox={`0 0 ${W} 54`} role="img" aria-label={found ? `Found at ${Math.round(h.at)} degrees` : `The still spot is between ${Math.round(h.lo)} and ${Math.round(h.hi ?? span)} degrees`}>
        <rect x="10" y="14" width={W - 20} height="10" rx="5" fill="var(--border-subtle)" />
        {found ? null : <rect className="hunt-range" x={lo} y="14" width={Math.max(4, hi - lo)} height="10" rx="5" fill="var(--accent-primary)" />}
        {h.looks.map((l, i) => (
          <circle key={i} cx={x(l.at)} cy="19" r={l.said === 'none' ? 9 : 6} fill={l.said === 'none' ? 'var(--accent-primary)' : l.said === 'mark' ? 'var(--status-rock)' : 'var(--bg-elevated)'} stroke={l.said === 'next' ? 'var(--status-rock)' : 'var(--bg-elevated)'} strokeWidth="2.5" />
        ))}
        {[0, span / 3, (2 * span) / 3, span].map((d, i) => (
          <text key={d} x={x(d)} y="48" className="axis" textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>
            {Math.round(d)}°
          </text>
        ))}
      </svg>
      <figcaption className="hint">{found ? 'Each dot was one try.' : 'The blue part is where the still spot can be. Each answer cuts it down.'}</figcaption>
    </figure>
  );
}

/** For a table that cannot be turned: what to push under the marked leg. */
function FillGap({ mark }: { mark: FootId }) {
  const [mm, setMm] = useState(1.5);
  const { units, pocket, custom } = usePrefs();
  const recipe = shimRecipes(mm, pocketItems({ pocket, custom }))[0];
  return (
    <details className="fill-gap">
      <summary>Fill the gap instead</summary>
      <div className="fix-body">
        <p>Slide things under leg {mark} until the table stops, or set the height you see.</p>
        <Range label="Height of the gap" min={0.2} max={10} step={0.1} value={mm} text={`${gapText(mm, units)} ${units}`} onChange={setMm} />
        {recipe ? (
          <>
            <ShimPicture recipe={recipe} gap={mm} units={units} />
            <p className="fix-line">Under leg {mark}: {describeRecipe(recipe)}.</p>
          </>
        ) : null}
        <OnePad gap={mm} mark={mark} />
      </div>
    </details>
  );
}
