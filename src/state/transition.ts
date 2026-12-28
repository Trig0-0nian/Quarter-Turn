import { flushSync } from 'react-dom';

type Doc = Document & { startViewTransition?: (run: () => void) => { finished: Promise<void>; ready: Promise<void> } };

/** Let the browser blend the page before and after a change, where it can and where people want it. */
export function blend(kind: 'page' | 'theme', run: () => void): void {
  const d = document as Doc;
  if (!d.startViewTransition || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    run();
    return;
  }
  document.documentElement.dataset.blend = kind;
  const done = (): void => {
    delete document.documentElement.dataset.blend;
  };
  const t = d.startViewTransition(() => flushSync(run));
  // A second change before the first has been drawn skips the first. That is fine.
  t.ready.catch(() => undefined);
  t.finished.then(done, done);
}
