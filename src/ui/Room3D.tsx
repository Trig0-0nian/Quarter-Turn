import { useEffect, useRef, useState } from 'react';
import type { Floor } from '../core/floor';
import type { Move } from '../core/planner';
import type { Room } from '../core/schema';
import type { HeightFn } from '../core/wobble';
import type { RoomStage } from '../scene/RoomStage';
import { usePrefs } from '../state/prefs';
import { useReducedMotion, useThemeTick } from '../state/useSim';
import { wakeAudio } from '../audio/knock';

interface Props {
  room: Room;
  floor: Floor | null;
  /** What the readings say about a floor nobody has seen. */
  learned: HeightFn | null;
  selected: string | null;
  moves: readonly Move[];
  lines: boolean;
  onStage: (s: RoomStage | null) => void;
  onFail: () => void;
  label: string;
}

export function Room3D({ room, floor, learned, selected, moves, lines, onStage, onFail, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<RoomStage | null>(null);
  const [ready, setReady] = useState(false);
  const theme = useThemeTick();
  const reduced = useReducedMotion();
  const exaggeration = usePrefs((p) => p.exaggeration);
  const now = useRef({ room, floor, learned, reduced, exaggeration, onStage, onFail });
  now.current = { room, floor, learned, reduced, exaggeration, onStage, onFail };

  useEffect(() => {
    let gone = false;
    let undo = (): void => undefined;
    import('../scene/RoomStage')
      .then((m) => {
        const el = host.current;
        if (gone || !el) return;
        const n = now.current;
        const s = new m.RoomStage(el, n.room);
        stage.current = s;
        s.reduced = n.reduced;
        s.exaggeration = n.exaggeration;
        s.resize(el.clientWidth, el.clientHeight);
        s.setRoom(n.room, n.floor, n.learned);
        const ro = new ResizeObserver(() => s.resize(el.clientWidth, el.clientHeight));
        ro.observe(el);
        n.onStage(s);
        setReady(true);
        undo = () => {
          ro.disconnect();
          now.current.onStage(null);
          stage.current = null;
          s.dispose();
        };
      })
      .catch(() => {
        if (!gone) now.current.onFail();
      });
    return () => {
      gone = true;
      undo();
    };
  }, []);

  useEffect(() => stage.current?.theme(), [theme]);
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.reduced = reduced;
    s.setRoom(room, floor, learned);
  }, [room, floor, learned, reduced]);
  useEffect(() => stage.current?.setStillLines(lines), [lines, ready]);
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.selected = selected;
    s.setMoves(moves);
  }, [selected, moves, room, ready]);

  return (
    <div className="stage room-three" ref={host} role="img" aria-label={label} onPointerDown={wakeAudio}>
      {ready ? null : <div className="room-wait skel" aria-hidden="true" />}
    </div>
  );
}
