import { useEffect, useRef, useState } from 'react';
import type { Brush, Stage } from '../scene/Stage';
import type { TableSim } from '../state/sim';
import { usePrefs } from '../state/prefs';
import { useReducedMotion, useTelemetry, useThemeTick } from '../state/useSim';
import { FOOT_IDS, type FootId } from '../core/table';
import { gapText } from '../core/units';
import { buzz, playKnock, playStill, wakeAudio } from '../audio/knock';
import { FlatTable } from './FlatTable';

interface Props {
  sim: TableSim;
  tool: 'turn' | 'slide';
  hidden?: boolean;
  shift?: { x: number; y: number };
  view?: { az: number; el: number; dist: number };
  onStage?: (s: Stage | null) => void;
  onFrame?: () => void;
  label: string;
  /** Play the opening scene when the picture first appears. */
  opening?: boolean;
  /** Draw where this table would stand still, over the whole floor. */
  stillLines?: boolean;
  /** Look closely at one foot. */
  focus?: FootId | null;
  brush?: Brush | null;
}

/** Holds the 3D picture, its labels, and the flat picture used when 3D is not available. */
export function StageView({ sim, tool, hidden, shift, view, onStage, onFrame, label, opening, stillLines, focus, brush }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const gapEl = useRef<HTMLSpanElement>(null);
  const feet = useRef<(HTMLSpanElement | null)[]>([]);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const theme = useThemeTick();
  const reduced = useReducedMotion();
  const { exaggeration, sound, units, top, drink } = usePrefs();
  const t = useTelemetry(sim);
  const frame = useRef(onFrame);
  frame.current = onFrame;
  const soundOn = useRef(sound);
  soundOn.current = sound;

  /** With the floor covered, only a rocking that was asked for may be heard. */
  const covered = useRef(!!hidden);
  covered.current = !!hidden;
  const heardUntil = useRef(0);

  const latest = useRef({ sim, tool, hidden, shift, view, exaggeration, stillLines, brush, top, drink });
  latest.current = { sim, tool, hidden, shift, view, exaggeration, stillLines, brush, top, drink };

  // The 3D code is the heavy part of the page, so it arrives after the words do.
  useEffect(() => {
    let gone = false;
    let undo = (): void => undefined;
    import('../scene/Stage')
      .then((m) => {
        const el = host.current;
        if (gone || !el) return;
        const now = latest.current;
        const s = new m.Stage(el, now.sim);
        stage.current = s;
        s.labels = { feet: { A: feet.current[0], B: feet.current[1], C: feet.current[2], D: feet.current[3] }, gap: gapEl.current };
        s.onFrame = () => frame.current?.();
        s.tool = now.tool;
        s.setExaggeration(now.exaggeration);
        s.setTable(now.top, now.drink);
        s.setHidden(!!now.hidden);
        s.pushable = !now.hidden;
        s.setShift(now.shift?.x ?? 0, now.shift?.y ?? 0);
        if (now.view) s.setView(now.view.az, now.view.el, now.view.dist, true);
        const size = (): void => s.resize(el.clientWidth, el.clientHeight);
        size();
        const ro = new ResizeObserver(size);
        ro.observe(el);
        void document.fonts?.ready.then(() => s.refreshType());
        s.setStillLines(!!now.stillLines);
        s.brush = now.brush ?? null;
        if (opening) s.playOpening();
        onStage?.(s);
        setReady(true);
        undo = () => {
          ro.disconnect();
          onStage?.(null);
          stage.current = null;
          s.dispose();
        };
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      undo();
    };
    // The stage lives as long as the view. Everything else reaches it through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => stage.current?.setSim(sim), [sim]);
  useEffect(() => stage.current?.theme(), [theme]);
  useEffect(() => stage.current?.setExaggeration(exaggeration), [exaggeration]);
  useEffect(() => {
    sim.setVessel(drink);
    stage.current?.setTable(top, drink);
  }, [top, drink, sim]);
  useEffect(() => {
    stage.current?.setHidden(!!hidden);
    if (stage.current) stage.current.pushable = !hidden;
  }, [hidden]);
  useEffect(() => stage.current?.setShift(shift?.x ?? 0, shift?.y ?? 0), [shift?.x, shift?.y]);
  useEffect(() => {
    if (view) stage.current?.setView(view.az, view.el, view.dist, true);
  }, [view?.az, view?.el, view?.dist]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stage.current?.setStillLines(!!stillLines), [stillLines]);
  useEffect(() => stage.current?.setFocus(focus ?? null), [focus]);
  useEffect(() => {
    if (stage.current) stage.current.brush = brush ?? null;
  }, [brush]);
  useEffect(() => {
    if (stage.current) stage.current.tool = tool;
  }, [tool]);
  useEffect(() => {
    sim.reduced = reduced;
  }, [sim, reduced]);
  useEffect(() => {
    // React may change the simulation outside the drawing loop. Make sure it is drawn.
    const off = sim.subscribe(() => stage.current?.invalidate());
    sim.onKnock = (k) => {
      if (covered.current) {
        if (sim.rockedByHand) heardUntil.current = performance.now() + 2500;
        if (performance.now() > heardUntil.current) return;
      }
      if (soundOn.current) playKnock(k.speed, k.foot, sim.rate);
      if (k.speed > 0.012) stage.current?.ripple(k.foot, k.speed);
      if (k.speed > 0.03) buzz(Math.min(24, Math.round(k.speed * 220)));
    };
    sim.onStill = () => {
      // A chime here would give the hidden floor away.
      if (covered.current) return;
      if (soundOn.current) playStill();
      buzz([18, 40, 18]);
      stage.current?.celebrate();
    };
    return () => {
      off();
      sim.onKnock = null;
      sim.onStill = null;
    };
  }, [sim]);

  return (
    <div className="stage" ref={host} onPointerDown={wakeAudio} role="img" aria-label={label}>
      {failed ? <FlatTable sim={sim} /> : null}
      {!ready && !failed ? <div className="stage-wait skel" aria-hidden="true" /> : null}
      <div className="stage-labels" aria-hidden="true" style={{ visibility: ready && !failed ? 'visible' : 'hidden' }}>
        {FOOT_IDS.map((id, i) => (
          <span
            key={id}
            className="foot-tag"
            ref={(el) => {
              feet.current[i] = el;
            }}
          >
            {id}
          </span>
        ))}
        <span className="gap-tag" ref={gapEl}>
          {hidden ? null : <span>{`${gapText(t.gap, units)} ${units}`}</span>}
        </span>
      </div>
    </div>
  );
}
