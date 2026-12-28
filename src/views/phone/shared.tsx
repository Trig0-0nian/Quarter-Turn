import { useMemo, type ReactNode } from 'react';
import { TABLE_LIST, TABLES, type TableKind, type TableSpec } from '../../core/table';
import type { FootId } from '../../core/table';
import { useMedia } from '../../state/useSim';
import type { TableSim } from '../../state/sim';
import { PROBLEM_TEXT, looksLikePhone, type MotionProblem } from '../../state/motion';
import { Button, Select, StateBox } from '../../ui/kit';
import { StageView } from '../../ui/StageView';

export const VIEW_WIDE = { az: -0.5, el: 0.6, dist: 6.7 };
export const VIEW_NARROW = { az: -0.5, el: 0.5, dist: 6.2 };
/** Nearer and higher, so the four letters stay apart in a short strip of screen. */
export const VIEW_PINNED = { az: -0.5, el: 0.66, dist: 5.3 };

export const cm = (s: TableSpec): { w: string; d: string } => ({ w: String(Math.round(s.footW * 100)), d: String(Math.round(s.footD * 100)) });

/** Foot spacing as typed, or null when it cannot be right. */
export function sized(kind: TableKind, size: { w: string; d: string }): TableSpec | null {
  const w = Number(size.w.replace(',', '.')) / 100;
  const d = Number(size.d.replace(',', '.')) / 100;
  return w >= 0.1 && w <= 4 && d >= 0.1 && d <= 4 ? { ...TABLES[kind], footW: w, footD: d } : null;
}

export function SizeFields({ kind, size, onKind, onSize }: { kind: TableKind; size: { w: string; d: string }; onKind: (k: TableKind) => void; onSize: (s: { w: string; d: string }) => void }) {
  const bad = !sized(kind, size);
  return (
    <div className="setup-fields">
      <Select
        label="What stands there"
        value={kind}
        options={TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))}
        onChange={(k) => {
          onKind(k);
          onSize(cm(TABLES[k]));
        }}
      />
      <div className="two">
        <label className="field">
          <span>Legs side to side, cm</span>
          <input className="input num" inputMode="decimal" value={size.w} aria-invalid={bad} onChange={(e) => onSize({ ...size, w: e.target.value })} />
        </label>
        <label className="field">
          <span>Front to back, cm</span>
          <input className="input num" inputMode="decimal" value={size.d} aria-invalid={bad} onChange={(e) => onSize({ ...size, d: e.target.value })} />
        </label>
      </div>
      {bad ? <p className="hint bad">Use 10 to 400 cm.</p> : null}
    </div>
  );
}

/** The two-column page every phone tool shares: the table on the left, the steps on the right. */
/** `pin` keeps the table in sight on a narrow screen while the words below it scroll. */
export function ToolPage({ tabs, sim, note, show, pin, children }: { tabs: ReactNode; sim: TableSim; note: string; show: boolean; pin?: boolean; children: ReactNode }) {
  const wide = useMedia('(min-width: 1021px)');
  const visible = wide || show;
  return (
    <div className={visible ? (pin ? 'phone-view pinned' : 'phone-view') : 'phone-view solo'}>
      {visible ? (
        <section className="phone-stage" aria-label="Practice table">
          <StageView sim={sim} tool="turn" shift={{ x: 0, y: 0.02 }} view={wide ? VIEW_WIDE : pin ? VIEW_PINNED : VIEW_NARROW} label="Practice table" />
          <p className="stage-note">{note}</p>
        </section>
      ) : null}
      <section className="phone-flow" aria-label="Steps">
        {tabs}
        {children}
      </section>
    </div>
  );
}

export function Trouble({ problem, retry, practise }: { problem: MotionProblem; retry: () => void; practise: () => void }) {
  if (problem === 'none') return null;
  return (
    <StateBox
      bad
      title={PROBLEM_TEXT[problem].title}
      action={
        <>
          <Button onClick={retry}>Try again</Button>
          <Button main onClick={practise}>
            Practise instead
          </Button>
        </>
      }
    >
      {PROBLEM_TEXT[problem].body}
    </StateBox>
  );
}

/** Start on this phone, or practise. A computer has no sensors, so there practice comes first. */
export function StartRow({ onDevice, onPractice, disabled, label = 'Start' }: { onDevice: () => void; onPractice: () => void; disabled?: boolean; label?: string }) {
  const phone = useMemo(looksLikePhone, []);
  return (
    <div className="row">
      <Button main={phone} big onClick={onDevice} disabled={disabled} className={phone ? undefined : 'second'}>
        {phone ? label : 'Use this device'}
      </Button>
      <Button main={!phone} big onClick={onPractice}>
        {phone ? 'Practise first' : 'Practise here'}
      </Button>
    </div>
  );
}

/** What the last finished measurement found, so the level tool can close the gap and level in one go. */
export const lastGap: { now: { foot: FootId; mm: number } | null } = { now: null };
