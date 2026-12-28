import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { Button, Icon } from './kit';

// ---- toasts ----------------------------------------------------------------

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
interface OverlayStore {
  toasts: Toast[];
  palette: boolean;
  help: boolean;
  say: (text: string, action?: Toast['action'], ms?: number) => void;
  drop: (id: number) => void;
  open: (what: 'palette' | 'help', on: boolean) => void;
}
let nextId = 1;
export const useOverlay = create<OverlayStore>((set, get) => ({
  toasts: [],
  palette: false,
  help: false,
  say: (text, action, ms) => {
    const id = nextId++;
    set({ toasts: [...get().toasts.filter((t) => t.text !== text).slice(-2), { id, text, action }] });
    window.setTimeout(() => get().drop(id), ms ?? (action ? 7000 : 3600));
  },
  drop: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  open: (what, on) => set(what === 'palette' ? { palette: on, help: false } : { help: on, palette: false }),
}));
export const say = (text: string, action?: Toast['action'], ms?: number): void => useOverlay.getState().say(text, action, ms);

export function Toasts() {
  const { toasts, drop } = useOverlay();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <p>{t.text}</p>
          {t.action ? (
            <button
              type="button"
              onClick={() => {
                t.action?.run();
                drop(t.id);
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// ---- drawer ----------------------------------------------------------------

/** Keeps focus inside, gives it back on close, closes on Escape. */
export function useTrap(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const all = (): HTMLElement[] => [...(box?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea,[tabindex]:not([tabindex="-1"])') ?? [])].filter((e) => e.offsetParent !== null);
    if (box && !box.contains(document.activeElement)) (all()[0] ?? box).focus();
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab') return;
      const list = all();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    };
    box?.addEventListener('keydown', key);
    return () => {
      box?.removeEventListener('keydown', key);
      before?.focus?.();
    };
  }, []);
  return ref;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useTrap(onClose);
  const id = useId();
  return (
    <>
      <div className="veil" onClick={onClose} />
      <div className="drawer" ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <header>
          <h2 id={id}>{title}</h2>
          <Button icon small quiet aria-label="Close" onClick={onClose}>
            {Icon.close}
          </Button>
        </header>
        <div className="body">{children}</div>
      </div>
    </>
  );
}

// ---- command palette -------------------------------------------------------

export interface Command {
  id: string;
  label: string;
  hint?: string;
  words?: string;
  run: () => void;
}

const registry = new Map<string, Command[]>();
const watchers = new Set<() => void>();

/** Views add their own commands while they are on screen. */
export function useCommands(group: string, commands: Command[]): void {
  const latest = useRef(commands);
  latest.current = commands;
  const shape = commands.map((c) => c.id + c.label).join('|');
  useEffect(() => {
    registry.set(
      group,
      latest.current.map((c) => ({ ...c, run: () => latest.current.find((x) => x.id === c.id)?.run() })),
    );
    watchers.forEach((w) => w());
    return () => {
      registry.delete(group);
      watchers.forEach((w) => w());
    };
  }, [group, shape]);
}

/** Letters must appear in order. Matches at the start of words count for more. */
export function score(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const t = text.toLowerCase();
  if (!q) return 1;
  let at = -1;
  let s = 0;
  for (const ch of q) {
    const n = t.indexOf(ch, at + 1);
    if (n < 0) return 0;
    s += n === at + 1 ? 3 : 1;
    if (n === 0 || t[n - 1] === ' ') s += 3;
    at = n;
  }
  return s / (1 + t.length * 0.01);
}

export function Palette() {
  const close = (): void => useOverlay.getState().open('palette', false);
  const ref = useTrap(close);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [, force] = useState(0);
  const listId = useId();
  useEffect(() => {
    const w = (): void => force((n) => n + 1);
    watchers.add(w);
    return () => {
      watchers.delete(w);
    };
  }, []);
  const all = [...registry.values()].flat();
  const hits = useMemo(
    () =>
      all
        .map((c) => ({ c, s: score(q, `${c.label} ${c.words ?? ''}`) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 40)
        .map((x) => x.c),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, all.length],
  );
  const pick = Math.min(at, Math.max(0, hits.length - 1));
  const go = (c: Command | undefined): void => {
    if (!c) return;
    close();
    window.setTimeout(c.run, 0);
  };
  return (
    <>
      <div className="veil" onClick={close} />
      <div className="palette" ref={ref} role="dialog" aria-modal="true" aria-label="Commands">
        <input
          autoFocus
          value={q}
          placeholder="Type what you want to do"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={hits[pick] ? `${listId}-${pick}` : undefined}
          aria-label="Search commands"
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setAt((pick + 1) % Math.max(1, hits.length));
            else if (e.key === 'ArrowUp') setAt((pick - 1 + hits.length) % Math.max(1, hits.length));
            else if (e.key === 'Enter') go(hits[pick]);
            else return;
            e.preventDefault();
          }}
        />
        <ul id={listId} role="listbox" aria-label="Commands">
          {hits.map((c, i) => (
            <li key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === pick} ref={(el) => (i === pick ? el?.scrollIntoView({ block: 'nearest' }) : undefined)} onPointerMove={() => setAt(i)} onClick={() => go(c)}>
              <span>{c.label}</span>
              {c.hint ? <span className="kbd">{c.hint}</span> : null}
            </li>
          ))}
          {hits.length === 0 ? <li aria-disabled="true">Nothing matches. Try “turn”, “room” or “dark”.</li> : null}
        </ul>
      </div>
    </>
  );
}
