import { useEffect, useMemo, useRef, useState } from 'react';
import type { FootId, TableSpec } from '../core/table';
import { isSquare } from '../core/table';
import type { TurnAdvice } from '../core/planner';
import { describeRecipe, POCKETS, screwTurns, shimRecipes, THREADS, type PocketId, type Recipe } from '../core/shim';
import { degrees, gapText } from '../core/units';
import { pocketItems, usePrefs } from '../state/prefs';
import { Button, Segmented, Select } from './kit';
import { ShimPicture } from './ShimPicture';
import { OnePad } from './Pads';
import { say } from './overlay';

export type FixKind = 'turn' | 'shim' | 'screw';

interface Props {
  spec: TableSpec;
  gap: number;
  /** The loose foot in the air, and its partner. */
  foot: FootId;
  other: FootId | null;
  advice: TurnAdvice | null;
  readings: number;
  onTurn?: (a: TurnAdvice) => void;
  onShim?: (foot: FootId, r: Recipe) => void;
  onScrew?: (foot: FootId, mm: number) => void;
  turnLabel?: string;
  initial?: FixKind;
  /** Told which way of fixing is on show, so the picture can move in on the foot. */
  onKind?: (k: FixKind) => void;
}

/** Three ways to stop the same gap. */
export function FixPanel({ spec, gap, foot, other, advice, readings, onTurn, onShim, onScrew, turnLabel, initial = 'turn', onKind }: Props) {
  const [kind, setKind] = useState<FixKind>(initial);
  const tellKind = useRef(onKind);
  tellKind.current = onKind;
  useEffect(() => {
    tellKind.current?.(kind);
    return () => tellKind.current?.('turn');
  }, [kind]);
  const [pick, setPick] = useState(0);
  const prefs = usePrefs();
  const { units, pocket, thread, custom } = prefs;
  const recipes = useMemo(() => shimRecipes(gap, pocketItems({ pocket, custom })), [gap, pocket, custom]);
  const recipe = recipes[Math.min(pick, recipes.length - 1)];
  const screw = screwTurns(gap, THREADS.find((t) => t.id === thread)?.pitch ?? 1.25);
  const deg = advice ? Math.round(Math.abs(degrees(advice.turn))) : 0;

  return (
    <div className="fix">
      <Segmented
        fill
        label="How to fix it"
        value={kind}
        onChange={setKind}
        options={[
          { id: 'turn', label: 'Turn it' },
          { id: 'shim', label: 'Fill the gap' },
          { id: 'screw', label: 'Screw foot' },
        ]}
      />
      {kind === 'turn' ? (
        advice ? (
          <div className="fix-body">
            <div className="fix-turn">
              <TurnDial turn={advice.turn} square={isSquare(spec)} />
              <div>
                <p className="fix-big num">{deg}°</p>
                <p>{advice.turn > 0 ? 'anticlockwise' : 'clockwise'}</p>
              </div>
            </div>
            <p className="muted">
              {readings < 2
                ? 'One reading cannot tell which way the floor bends. This turn finds out. Rock it again after.'
                : `The readings so far give this spot a ${Math.round(advice.chance * 100)}% chance of standing still.`}
            </p>
            {onTurn ? (
              <Button wide main={!!turnLabel} big={!!turnLabel} onClick={() => onTurn(advice)}>
                {turnLabel ?? `Turn it ${deg}°`}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="muted fix-body">Rock the table first. The reading decides the turn.</p>
        )
      ) : null}
      {kind === 'shim' && recipe ? (
        <div className="fix-body">
          <ShimPicture recipe={recipe} gap={gap} units={units} />
          <p className="fix-line">
            Under leg {foot}: {describeRecipe(recipe)}.
          </p>
          <ul className="recipes" aria-label="Other stacks">
            {recipes.map((r, i) => (
              <li key={i}>
                <button type="button" aria-pressed={r === recipe} onClick={() => setPick(i)}>
                  <span>{describeRecipe(r)}</span>
                  <span className="num">
                    {gapText(r.mm, units, 2)} {units}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Select<PocketId> label="What you have" value={pocket} onChange={(v) => prefs.set({ pocket: v })} options={(Object.keys(POCKETS) as PocketId[]).map((id) => ({ id, label: POCKETS[id].name }))} />
          <AddItem />
          {onShim ? (
            <Button wide onClick={() => onShim(foot, recipe)}>
              Slide it under leg {foot}
            </Button>
          ) : null}
          <details>
            <summary>Print a pad instead</summary>
            <OnePad gap={gap} mark={foot} />
          </details>
          {other ? <p className="hint">Leg {other} works too. {foot} is the one in the air right now.</p> : null}
        </div>
      ) : null}
      {kind === 'shim' && !recipe ? <p className="muted fix-body">Nothing in this list is thin enough. Choose another pocket.</p> : null}
      {kind === 'screw' ? (
        <div className="fix-body">
          <div className="fix-turn">
            <ScrewPicture />
            <div>
              <p className="fix-big num frac">{screw.label}</p>
              <p>{screw.turns > 1 ? 'turns' : 'turn'}, to make leg {foot} longer</p>
            </div>
          </div>
          <Select
            label="Thread on the foot"
            value={thread}
            onChange={(v) => prefs.set({ thread: v })}
            options={THREADS.map((t) => ({ id: t.id as typeof thread, label: `${t.name}, ${t.pitch.toFixed(2)} mm a turn` }))}
          />
          <p className="hint">Seen from below, screw it out: anticlockwise.</p>
          {onScrew ? (
            <Button wide onClick={() => onScrew(foot, gap)}>
              Wind out leg {foot}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Add something of your own, with its thickness. */
function AddItem() {
  const { custom, set } = usePrefs();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [mm, setMm] = useState('');
  const n = Number(mm.replace(',', '.'));
  const badMm = mm !== '' && !(n >= 0.05 && n <= 20);
  if (!open) {
    return (
      <div className="row">
        <Button small quiet onClick={() => setOpen(true)}>
          Add something else
        </Button>
        {custom.map((c) => (
          <Button
            key={c.id}
            small
            aria-label={`Remove ${c.name}`}
            onClick={() => {
              set({ custom: custom.filter((x) => x.id !== c.id) });
              say(`Removed ${c.name}`, { label: 'Undo', run: () => set({ custom: [...usePrefs.getState().custom, c] }) });
            }}
          >
            {c.name}, {c.mm} mm ×
          </Button>
        ))}
      </div>
    );
  }
  return (
    <form
      className="add-item"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || mm === '' || badMm) return;
        set({ custom: [...custom, { id: `c${Date.now()}`, name: name.trim().slice(0, 24), kind: 'custom', mm: n }].slice(-12) as typeof custom });
        setName('');
        setMm('');
        setOpen(false);
      }}
    >
      <label className="field">
        <span>Name</span>
        <input className="input" value={name} maxLength={24} placeholder="Wood chip" onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label className="field">
        <span>Thickness, mm</span>
        <input className="input" value={mm} inputMode="decimal" placeholder="1.2" aria-invalid={badMm} onChange={(e) => setMm(e.target.value)} />
      </label>
      <Button small type="submit" disabled={!name.trim() || mm === '' || badMm}>
        Add
      </Button>
      {badMm ? <p className="hint bad">Use a number from 0.05 to 20.</p> : null}
    </form>
  );
}

function TurnDial({ turn, square }: { turn: number; square: boolean }) {
  const d = degrees(turn);
  const r = 44;
  const a0 = -Math.PI / 2;
  const a1 = a0 - turn;
  const large = Math.abs(turn) > Math.PI ? 1 : 0;
  const sweep = turn > 0 ? 0 : 1;
  const p = (a: number, rad: number): string => `${(Math.cos(a) * rad).toFixed(2)} ${(Math.sin(a) * rad).toFixed(2)}`;
  const w = square ? 44 : 58;
  const h = square ? 44 : 34;
  const tip = a1 + (turn > 0 ? 0.16 : -0.16);
  return (
    <svg width="112" height="112" viewBox="-56 -56 112 112" aria-hidden="true">
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="4" fill="none" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="3 3" />
      <g transform={`rotate(${-d})`}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="4" fill="var(--accent-wash)" stroke="var(--accent-primary)" strokeWidth="2" />
      </g>
      <path d={`M${p(a0, r)}A${r} ${r} 0 ${large} ${sweep} ${p(a1, r)}`} fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" />
      <path d={`M${p(a1, r)}L${p(tip, r - 7)}L${p(tip, r + 7)}Z`} fill="var(--accent-primary)" />
    </svg>
  );
}

function ScrewPicture() {
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
      <path d="M36 0h40v34H36z" fill="#1c2b2a" />
      <path d="M50 34h12v40H50z" fill="var(--border-strong)" />
      {[38, 44, 50, 56, 62, 68].map((y) => (
        <path key={y} d={`M48 ${y + 3}l16-4`} stroke="var(--text-primary)" strokeWidth="1.6" />
      ))}
      <path d="M34 74h44l5 14H29z" fill="#101413" />
      <path d="M22 96c10 8 58 8 68 0" fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" />
      <path d="m16 92 12 1-7 9z" fill="var(--accent-primary)" />
      <path d="M0 89h112" stroke="var(--border-strong)" strokeWidth="1" />
    </svg>
  );
}
