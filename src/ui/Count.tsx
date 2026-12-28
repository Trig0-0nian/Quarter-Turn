import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../state/useSim';

/** A number that counts to its new value, so the eye sees which way it went. */
export function Count({ value, digits = 0, ms = 420 }: { value: number; digits?: number; ms?: number }) {
  const [shown, show] = useState(value);
  const now = useRef(value);
  const reduced = useReducedMotion();
  useEffect(() => {
    const from = now.current;
    if (reduced || from === value) {
      now.current = value;
      show(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number): void => {
      const k = Math.min(1, Math.max(0, (t - t0) / ms));
      now.current = from + (value - from) * (1 - (1 - k) ** 3);
      show(now.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduced]);
  return (
    <>
      <span aria-hidden="true">{shown.toFixed(digits)}</span>
      <span className="sr">{value.toFixed(digits)}</span>
    </>
  );
}
