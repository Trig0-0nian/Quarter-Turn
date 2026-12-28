import type { ReactNode } from 'react';
import type { MotionSample } from '../core/phone';
import type { MeasureState } from '../state/measure';
import { FULL_SWINGS } from '../state/measure';
import { FOOT_IDS, type FootId, type TableSpec } from '../core/table';
import { degrees, gapText } from '../core/units';
import { looseOf } from '../core/wobble';
import { usePrefs } from '../state/prefs';
import { Button } from './kit';
import { FixPanel } from './FixPanel';
import { Trace } from './Trace';

export interface FlowActions {
  listen: () => void;
  turn: () => void;
  arrived: () => void;
  acceptStill: () => void;
  take: () => void;
  restart: () => void;
}

/** What the person with the table sees, step by step. The same on a phone, on a linked screen and in practice. */
export function Flow({ s, samples, act, extra }: { s: MeasureState; samples: () => readonly MotionSample[]; act: FlowActions; extra?: ReactNode }) {
  const units = usePrefs((p) => p.units);
  const last = s.readings[s.readings.length - 1];
  const live = s.estimate.state === 'reading' ? s.estimate.reading : null;
  const pair = last ? looseOf(last.w) : (['B', 'D'] as const);
  const foot: FootId = live && last && Math.abs(live.w - last.w) < 0.01 ? live.lifted : pair[0];

  if (s.phase === 'listen') {
    return (
      <div className="flow" aria-live="polite">
        <h2 className="flow-title">Rock it</h2>
        <p>Lay the phone flat with its top edge pointing away from you. Press one corner until the table knocks, then the opposite corner.</p>
        <TopView spec={s.spec} press={s.swings % 2 === 0 ? 0 : 2} />
        <div className="count num" role="meter" aria-valuemin={0} aria-valuemax={FULL_SWINGS} aria-valuenow={Math.min(FULL_SWINGS, s.swings)} aria-label="Swings felt">
          {Array.from({ length: FULL_SWINGS }, (_, i) => (
            <span key={i} className={i < s.swings ? 'on' : ''} />
          ))}
        </div>
        <p className="num">
          <strong>
            {s.swings} of {FULL_SWINGS} swings.
          </strong>{' '}
          {live ? `${gapText(live.gap, units, 2)} ± ${gapText(2 * live.se, units, 2)} ${units} so far.` : 'Four are enough for a first number.'}
        </p>
        <Trace samples={samples} estimate={s.estimate} tick={s} height={104} />
        <div className="row">
          <Button onClick={act.take} disabled={!live}>
            Use these
          </Button>
          <Button quiet onClick={act.restart}>
            Stop
          </Button>
          <span className="hint num">{s.rate > 5 ? `${Math.round(s.rate)} samples a second` : 'Waiting for the sensor'}</span>
        </div>
        {extra}
      </div>
    );
  }
  if (s.phase === 'quiet') {
    return (
      <div className="flow" role="alert">
        <h2 className="flow-title">No rocking felt</h2>
        <p>If you pressed each corner firmly and nothing moved, the table is still.</p>
        <div className="row">
          <Button main big onClick={act.acceptStill}>
            It is still
          </Button>
          <Button big onClick={act.listen}>
            Try again
          </Button>
        </div>
        {extra}
      </div>
    );
  }
  if (s.phase === 'result' && last) {
    return (
      <div className="flow">
        <div className="flow-head">
          <div>
            <p className="flow-big rock-text num" aria-live="polite">
              {gapText(Math.abs(last.w), units)} {units}
            </p>
            <p className="flow-sub num">
              under leg {foot}. Give or take {gapText(2 * last.se, units, units === 'mm' ? 1 : 2)} {units}.
            </p>
          </div>
          <TopView spec={s.spec} up={foot} />
        </div>
        <FixPanel spec={s.spec} gap={Math.abs(last.w)} foot={foot} other={pair[0] === foot ? pair[1] : pair[0]} advice={s.advice} readings={s.readings.length} onTurn={act.turn} turnLabel="Guide the turn" />
        {extra}
        <div className="row">
          <Button onClick={act.listen}>Rock it again</Button>
          <Button quiet onClick={act.restart}>
            Another table
          </Button>
        </div>
      </div>
    );
  }
  if (s.phase === 'turning') {
    const goal = s.target ?? 0;
    const left = goal - s.turned;
    const from = last?.a ?? 0;
    return (
      <div className="flow">
        <h2 className="flow-title">{Math.abs(degrees(left)) < 1.5 ? 'Stop there' : `Turn it ${left > 0 ? 'anticlockwise' : 'clockwise'}`}</h2>
        <p>Leave the phone on the table. It feels the turn.</p>
        <TurnGuide spec={s.spec} from={from} now={s.turned} goal={goal} />
        <p className="flow-big num" aria-live="off">
          {Math.abs(degrees(left)).toFixed(0)}°
        </p>
        <p className="flow-sub">{Math.abs(degrees(left)) < 1.5 ? 'Hold it still for a second.' : 'to go'}</p>
        <div className="row">
          <Button onClick={act.arrived}>It is turned</Button>
          <Button quiet onClick={act.restart}>
            Stop
          </Button>
        </div>
        {extra}
      </div>
    );
  }
  if (s.phase === 'still') {
    const n = s.readings.length - 1;
    return (
      <div className="flow">
        <p className="flow-big still-text" aria-live="polite">
          Still.
        </p>
        <p className="flow-sub num">
          {n > 0 ? `${n === 1 ? 'One turn' : `${n} turns`}, ${Math.round(Math.abs(degrees(s.turned)))}° in all, and nothing under any leg.` : 'This table does not need anything.'}
        </p>
        <TopView spec={s.spec} />
        {extra}
        <div className="row">
          <Button main big onClick={act.restart}>
            Measure another table
          </Button>
          <Button big onClick={act.listen}>
            Check it again
          </Button>
        </div>
      </div>
    );
  }
  return null;
}

/** The table from above, with the phone on it. */
export function TopView({ spec, press, up }: { spec: TableSpec; press?: number; up?: FootId }) {
  const k = 150 / Math.max(spec.topW, spec.topD);
  const w = spec.topW * k;
  const h = spec.topD * k;
  const fx = (spec.footW * k) / 2;
  const fy = (spec.footD * k) / 2;
  const at: [number, number][] = [
    [-fx, -fy],
    [fx, -fy],
    [fx, fy],
    [-fx, fy],
  ];
  const ph = Math.min(48, h * 0.42);
  return (
    <svg className="top-view" viewBox={`-120 ${-h / 2 - 26} 240 ${h + 62}`} role="img" aria-label={up ? `Leg ${up} is in the air` : 'The table from above, phone in the middle, top edge away from you'}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={spec.round ? w / 2 : 9} fill="var(--bg-elevated)" stroke="var(--text-primary)" strokeWidth="2" />
      <g>
        <rect x={-ph / 4} y={-ph / 2} width={ph / 2} height={ph} rx="4" fill="var(--text-primary)" />
        <path d={`M0 ${-ph / 2 + 6}l5 8h-10z`} fill="var(--bg-elevated)" />
      </g>
      {at.map(([x, y], i) => {
        const id = FOOT_IDS[i];
        const lifted = up === id;
        const now = press !== undefined && (i === press || i === (press + 1) % 4) && i === press;
        return (
          <g key={id}>
            {now ? <circle cx={x} cy={y} r="17" fill="none" stroke="var(--accent-primary)" strokeWidth="2" className="ping" /> : null}
            <circle cx={x} cy={y} r="11" fill={lifted ? 'var(--status-rock)' : 'var(--accent-primary)'} />
            <text x={x} y={y + 4.5} textAnchor="middle" fontSize="12.5" fontWeight="780" fill="var(--text-on-accent)" fontFamily="var(--font-display)">
              {id}
            </text>
          </g>
        );
      })}
      <text x="0" y={h / 2 + 24} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--text-secondary)">
        You stand here
      </text>
    </svg>
  );
}

export function TurnGuide({ spec, from, now, goal, mark }: { spec: TableSpec; from: number; now: number; goal: number; mark?: FootId }) {
  const k = 104 / Math.max(spec.topW, spec.topD);
  const w = spec.topW * k;
  const h = spec.topD * k;
  const near = Math.abs(degrees(goal - now)) < 1.5;
  const R = 92;
  const at = (a: number, r: number): string => `${(Math.sin(a) * r).toFixed(2)} ${(Math.cos(a) * r).toFixed(2)}`;
  const arc = (a: number, b: number): string => `M${at(a, R)}A${R} ${R} 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${b > a ? 0 : 1} ${at(b, R)}`;
  const shape = (a: number, fill: string, stroke: string, dash?: string) => <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={spec.round ? w / 2 : 7} fill={fill} stroke={stroke} strokeWidth="2.5" strokeDasharray={dash} transform={`rotate(${-degrees(a)})`} />;
  return (
    <svg className="turn-guide" viewBox="-112 -112 224 224" role="img" aria-label={`${Math.abs(degrees(goal - now)).toFixed(0)} degrees to go`}>
      <circle r={R} fill="none" stroke="var(--border-subtle)" strokeWidth="8" />
      <path d={arc(from, goal)} fill="none" stroke="var(--accent-wash)" strokeWidth="8" />
      <path d={arc(from, now)} fill="none" stroke="var(--accent-primary)" strokeWidth="8" />
      {shape(goal, 'none', 'var(--accent-primary)', '6 5')}
      {shape(now, near ? 'var(--accent-wash)' : 'var(--bg-elevated)', near ? 'var(--accent-primary)' : 'var(--text-primary)')}
      {mark ? <Mark spec={spec} k={k} at={now} foot={mark} solid /> : null}
      {mark ? <Mark spec={spec} k={k} at={goal} foot={mark} /> : null}
      <line x1="0" y1="0" x2={Math.sin(now) * (R - 8)} y2={Math.cos(now) * (R - 8)} stroke="var(--text-primary)" strokeWidth="2.5" />
      <circle cx={Math.sin(goal) * R} cy={Math.cos(goal) * R} r="8" fill={near ? 'var(--accent-primary)' : 'var(--bg-elevated)'} stroke="var(--accent-primary)" strokeWidth="3" />
    </svg>
  );
}

/** The marked leg, carried round with the table: solid where it is, hollow where it goes. */
function Mark({ spec, k, at, foot, solid }: { spec: TableSpec; k: number; at: number; foot: FootId; solid?: boolean }) {
  const i = FOOT_IDS.indexOf(foot);
  const x = ((i === 1 || i === 2 ? 1 : -1) * spec.footW * k) / 2;
  const y = ((i >= 2 ? 1 : -1) * spec.footD * k) / 2;
  return (
    <g transform={`rotate(${-degrees(at)})`}>
      <circle cx={x} cy={y} r="10" fill={solid ? 'var(--status-rock)' : 'var(--bg-elevated)'} stroke="var(--status-rock)" strokeWidth="2.5" />
    </g>
  );
}
