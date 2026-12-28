import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { TableSim, Telemetry } from './sim';

export function useTelemetry(sim: TableSim): Telemetry {
  return useSyncExternalStore(
    useCallback((l) => sim.subscribe(l), [sim]),
    () => sim.read(),
  );
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    useCallback(
      (l) => {
        const m = window.matchMedia(query);
        m.addEventListener('change', l);
        return () => m.removeEventListener('change', l);
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
  );
}
export const useReducedMotion = (): boolean => useMedia('(prefers-reduced-motion: reduce)');

/** Counts up whenever light or dark is switched, so canvases can pick up new colours. */
export function useThemeTick(): number {
  const [n, set] = useState(0);
  useEffect(() => {
    const o = new MutationObserver(() => set((v) => v + 1));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => o.disconnect();
  }, []);
  return n;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener('online', l);
      window.addEventListener('offline', l);
      return () => {
        window.removeEventListener('online', l);
        window.removeEventListener('offline', l);
      };
    },
    () => navigator.onLine,
  );
}
