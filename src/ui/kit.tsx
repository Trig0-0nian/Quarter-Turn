import { forwardRef, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  main?: boolean;
  big?: boolean;
  small?: boolean;
  quiet?: boolean;
  icon?: boolean;
  wide?: boolean;
};

/** Main buttons lean toward the finger, the way a table with a short leg would. */
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ main, big, small, quiet, icon, wide, className, onPointerDown, ...rest }, ref) {
  const tip = (e: PointerEvent<HTMLButtonElement>): void => {
    onPointerDown?.(e);
    if (!main || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const b = e.currentTarget;
    const r = b.getBoundingClientRect();
    const side = e.clientX < r.left + r.width / 2 ? -1 : 1;
    b.style.setProperty('--tip', `${side * Math.min(2.4, 260 / r.width)}deg`);
    const back = (): void => {
      b.style.setProperty('--tip', '0deg');
      window.removeEventListener('pointerup', back);
      window.removeEventListener('pointercancel', back);
    };
    window.addEventListener('pointerup', back);
    window.addEventListener('pointercancel', back);
  };
  const c = ['btn', main && 'main', big && 'big', small && 'small', quiet && 'quiet', icon && 'icon', wide && 'wide', className].filter(Boolean).join(' ');
  return <button ref={ref} type="button" className={c} onPointerDown={tip} {...rest} />;
});

export interface SegOption<T extends string> {
  id: T;
  label: string;
}

export function Segmented<T extends string>({ label, value, options, onChange, fill }: { label: string; value: T; options: readonly SegOption<T>[]; onChange: (v: T) => void; fill?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const move = (d: number): void => {
    const i = options.findIndex((o) => o.id === value);
    const n = (i + d + options.length) % options.length;
    onChange(options[n].id);
    box.current?.querySelectorAll<HTMLButtonElement>('button')[n]?.focus();
  };
  return (
    <div
      ref={box}
      className={fill ? 'seg fill' : 'seg'}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(-1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly SegOption<T>[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Range({ label, value, min, max, step, text, onChange }: { label: string; value: number; min: number; max: number; step: number; text: string; onChange: (v: number) => void }) {
  const id = useId();
  const style = { '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties;
  return (
    <div className="field">
      <label htmlFor={id} className="row apart">
        <span>{label}</span>
        <span className="num">{text}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} style={style} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function StateBox({ title, children, bad, action }: { title: string; children: ReactNode; bad?: boolean; action?: ReactNode }) {
  return (
    <section className={bad ? 'state bad' : 'state'} role={bad ? 'alert' : undefined}>
      <h3>{title}</h3>
      <p className="muted">{children}</p>
      {action ? <div className="row">{action}</div> : null}
    </section>
  );
}

export function Skeleton({ h, w }: { h: number | string; w?: number | string }) {
  return <div className="skel" style={{ height: h, width: w ?? '100%' }} aria-hidden="true" />;
}

export const Icon = {
  sound: (on: boolean) => (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" aria-hidden="true">
      <path d="M2.5 6.8v4.4h2.6L9 14.4V3.6L5.1 6.8z" fill="currentColor" />
      {on ? <path d="M11.6 6.4a3.8 3.8 0 0 1 0 5.2M13.7 4.4a6.6 6.6 0 0 1 0 9.2" /> : <path d="m12 7 4 4m0-4-4 4" />}
    </svg>
  ),
  half: (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="6.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M9 2.6a6.4 6.4 0 0 1 0 12.8z" fill="currentColor" />
    </svg>
  ),
  close: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m3 3 10 10M13 3 3 13" />
    </svg>
  ),
  panel: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M2.5 3.5h13v11h-13zM11 3.5v11" />
    </svg>
  ),
};

/** The mark: a table top, and the quarter turn that steadies it. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect x="7.4" y="7.4" width="13.2" height="13.2" rx="1.6" fill="currentColor" transform="rotate(24 14 14)" />
      <path d="M14 1.6A12.4 12.4 0 0 1 26.4 14" fill="none" stroke="var(--accent-primary)" strokeWidth="2.8" />
      <circle cx="14" cy="26.2" r="1.4" fill="var(--status-rock)" />
    </svg>
  );
}
