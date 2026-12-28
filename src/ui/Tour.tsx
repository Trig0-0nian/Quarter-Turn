import { useCallback, useEffect, useRef, useState } from 'react';
import { degrees, gapText, radians } from '../core/units';
import type { TableSim } from '../state/sim';
import { usePrefs } from '../state/prefs';
import { useTelemetry } from '../state/useSim';
import { Button } from './kit';

const STEPS = 5;
/** Long enough to read a sentence and watch what it says. */
const DWELL = [3800, 3800, 4600, 4800, 6000];

export interface Tour {
  sim: TableSim;
  step: number | null;
  text: string;
  start: () => void;
  stop: () => void;
  next: () => void;
}

/**
 * The whole idea, shown on the table itself: push, read, turn past the spot,
 * come back to it. `prepare` puts a table on screen that has something to show.
 */
export function useTour(sim: TableSim, prepare: () => void): Tour {
  const [step, setStep] = useState<number | null>(null);
  const [text, setText] = useState('');
  const spot = useRef(0);
  const ready = useRef(prepare);
  ready.current = prepare;

  const stop = useCallback(() => setStep(null), []);
  const start = useCallback(() => {
    sim.setShim(null);
    ready.current();
    setStep(0);
  }, [sim]);
  const next = useCallback(() => setStep((s) => (s === null || s >= STEPS - 1 ? null : s + 1)), []);

  useEffect(() => {
    if (step === null) return;
    const now = sim.read();
    if (step === 0) {
      sim.rock(8);
      setText('Something bumps the table. One foot hangs in the air, so it rocks.');
    } else if (step === 1) {
      // Worded as it is drawn, from what the phone has so far.
      setText('');
    } else if (step === 2) {
      const turn = now.nearest?.turn ?? radians(30);
      spot.current = sim.pose.a + turn;
      // Go past the spot, far enough to see the other pair of feet take over.
      const past = turn + Math.sign(turn || 1) * Math.min(radians(16), Math.max(radians(8), Math.abs(turn)));
      sim.goTo({ x: sim.pose.x, y: sim.pose.y, a: sim.pose.a + past });
      sim.tell();
      setText('Turn it. The gap closes, then opens again under the other two feet.');
    } else if (step === 3) {
      const back = Math.round(Math.abs(degrees(spot.current - sim.pose.a)));
      sim.goTo({ x: sim.pose.x, y: sim.pose.y, a: spot.current });
      sim.tell();
      setText(`So the spot with no gap lies in between. Back ${back}°.`);
    } else {
      setText('All four feet are down, and nothing is wedged under them. Now you try.');
    }
    const id = window.setTimeout(next, DWELL[step]);
    return () => window.clearTimeout(id);
  }, [step, sim, next]);

  return { sim, step, text, start, stop, next };
}

export function TourCard({ tour }: { tour: Tour }) {
  const t = useTelemetry(tour.sim);
  const { units } = usePrefs();
  if (tour.step === null) return null;
  const felt = t.phone.state === 'reading' ? `${gapText(t.phone.reading.gap, units)} ${units}` : null;
  const said = tour.step !== 1 ? tour.text : felt ? `The phone on top felt the swing and worked out the gap: ${felt}.` : 'The phone on top feels the swing, and is working out the gap from it.';
  return (
    <div className="tour">
      <p className="tour-say num" aria-live="polite">
        {said}
      </p>
      <div className="row">
        <Button main onClick={tour.next}>
          {tour.step >= STEPS - 1 ? 'Done' : 'Next'}
        </Button>
        <Button quiet onClick={tour.stop}>
          Stop
        </Button>
        <span className="tour-dots" role="img" aria-label={`Step ${tour.step + 1} of ${STEPS}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <i key={i} className={i <= (tour.step ?? 0) ? 'on' : ''} />
          ))}
        </span>
      </div>
    </div>
  );
}
