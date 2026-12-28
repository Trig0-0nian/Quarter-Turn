import { DRINKS, swingRate, VESSELS } from '../core/slosh';
import { TOPS } from '../scene/tops';
import { usePrefs } from '../state/prefs';
import { Segmented } from './kit';

/** What the pictured table is made of, and what stands on it. */
export function SetTable({ top }: { top: boolean }) {
  const prefs = usePrefs();
  const move = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const i = (TOPS.findIndex((t) => t.id === prefs.top) + d + TOPS.length) % TOPS.length;
    prefs.set({ top: TOPS[i].id });
    e.currentTarget.querySelectorAll('button')[i]?.focus();
  };
  return (
    <>
      {top ? (
        <div className="field">
          <span>Top: {TOPS.find((t) => t.id === prefs.top)?.name}</span>
          <div className="swatches" role="radiogroup" aria-label="Table top" onKeyDown={move}>
            {TOPS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={prefs.top === t.id} aria-label={t.name} title={t.name} tabIndex={prefs.top === t.id ? 0 : -1} className={`swatch ${t.id}`} onClick={() => prefs.set({ top: t.id })} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="field">
        <span>On it</span>
        <Segmented fill label="What stands on the table" value={prefs.drink} options={DRINKS.map((d) => ({ id: d, label: VESSELS[d].name }))} onChange={(drink) => prefs.set({ drink })} />
        <p className="hint num">
          This {VESSELS[prefs.drink].holds} swings {swingRate(prefs.drink).toFixed(1)} times a second.
        </p>
      </div>
    </>
  );
}
