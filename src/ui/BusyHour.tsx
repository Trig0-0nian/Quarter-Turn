import { useEffect, useMemo, useRef, useState } from 'react';
import type { Floor } from '../core/floor';
import type { Room } from '../core/schema';
import { guests, serve, type Hour, type Lean } from '../core/busy';
import { asItWas, onTheirFeet } from '../core/room';
import type { RoomStage } from '../scene/RoomStage';
import { wakeAudio } from '../audio/knock';
import { Button } from './kit';
import { Count } from './Count';

type Which = 'before' | 'now';
/** Seconds for the whole hour on screen. */
const LENGTH = 15;

interface Work {
  leans: Lean[];
  before: Hour;
  now: Hour;
}

/**
 * The same made-up guests lean on the same tables twice: as the room was, and as
 * it is. Every lean runs through the full rocking and slosh equations.
 */
export function BusyHour({ room, floor, stage, onPlay }: { room: Room; floor: Floor | null; stage: () => RoomStage | null; onPlay: (w: Which) => void }) {
  const [work, setWork] = useState<Work | null>(null);
  const [playing, setPlaying] = useState<Which | null>(null);
  const [tick, setTick] = useState({ minute: 0, done: 0 });
  const later = useRef(0);
  const known = !!floor || room.tables.some((t) => t.status !== 'new');

  // The sums take a few hundredths of a second, so wait for a quiet moment.
  useEffect(() => {
    if (!known) {
      setWork(null);
      return;
    }
    const id = window.setTimeout(() => {
      const leans = guests(room.tables, 7);
      setWork({ leans, before: serve(onTheirFeet(asItWas(room), floor), leans), now: serve(onTheirFeet(room, floor), leans) });
    }, 260);
    return () => window.clearTimeout(id);
  }, [room, floor, known]);
  useEffect(
    () => () => {
      window.clearTimeout(later.current);
      stage()?.stopHour();
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const run = (which: Which): void => {
    if (!work) return;
    wakeAudio();
    if (playing) {
      window.clearTimeout(later.current);
      stage()?.stopHour();
      setPlaying(null);
      onPlay('now');
      return;
    }
    onPlay(which);
    setPlaying(which);
    setTick({ minute: 0, done: 0 });
    // Tables first glide to where they stood.
    const go = (tries: number): void => {
      const s = stage();
      if (!s) {
        if (tries > 0) later.current = window.setTimeout(() => go(tries - 1), 200);
        else setPlaying(null);
        return;
      }
      s.playHour(
        work.leans,
        work[which].each.map((e) => e.spill),
        LENGTH,
        (t) => setTick((o) => (Math.floor(o.minute) === Math.floor(t.minute) && o.done === t.done ? o : t)),
        () => {
          setPlaying(null);
          onPlay('now');
        },
      );
    };
    later.current = window.setTimeout(() => go(20), which === 'before' ? 950 : 350);
  };

  const sums = useMemo(() => {
    if (!work) return null;
    const upTo = (h: Hour): { knocks: number; spills: number } => ({
      knocks: h.each.slice(0, tick.done).reduce((a, e) => a + e.knocks, 0),
      spills: h.each.slice(0, tick.done).filter((e) => e.spill).length,
    });
    return { before: playing === 'before' ? upTo(work.before) : work.before, now: playing === 'now' ? upTo(work.now) : work.now };
  }, [work, playing, tick]);

  const row = (which: Which, name: string): React.ReactNode => (
    <tr className={playing === which ? 'on' : undefined}>
      <th scope="row">{name}</th>
      <td>{sums ? playing === which ? sums[which].knocks : <Count value={sums[which].knocks} /> : null}</td>
      <td className={sums && sums[which].spills ? 'rock-text' : 'still-text'}>{sums ? playing === which ? sums[which].spills : <Count value={sums[which].spills} /> : null}</td>
      <td>
        <Button small onClick={() => run(which)} disabled={!work || (!!playing && playing !== which)} aria-label={playing === which ? 'Stop the hour' : `Play the hour, ${name.toLowerCase()}`}>
          {playing === which ? 'Stop' : 'Play'}
        </Button>
      </td>
    </tr>
  );

  return (
    <section className="block">
      <div className="row apart">
        <h2>One busy hour</h2>
        <span className="clock num" aria-hidden="true">
          {`19:${String(Math.min(59, Math.floor(playing ? tick.minute : 0))).padStart(2, '0')}`}
        </span>
      </div>
      {known ? (
        <table className="hour num">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">Knocks</th>
              <th scope="col">Spills</th>
              <th scope="col">
                <span className="sr">Play</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {row('before', 'Before')}
            {row('now', 'Now')}
          </tbody>
        </table>
      ) : (
        <p className="muted">Rock some tables first. Then guests can lean on them.</p>
      )}
      <p className="hint">Made-up guests, the same ones each time. Each table gets {24} elbows and a full cup of coffee.</p>
    </section>
  );
}
