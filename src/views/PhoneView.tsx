import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { renderSVG } from 'uqr';
import { TABLE_LIST, TABLES, type TableKind, type TableSpec } from '../core/table';
import { phoneUrlSchema, type LinkMessage } from '../core/schema';
import { applyReading } from '../core/room';
import { createRng } from '../core/rng';
import type { FloorKind } from '../core/floor';
import type { MotionSample } from '../core/phone';
import { MeasureSession } from '../state/measure';
import { DeviceMotion, looksLikePhone, PROBLEM_TEXT, type MotionProblem } from '../state/motion';
import { MirrorSim } from '../state/mirror';
import { TableSim } from '../state/sim';
import { useRooms, useSaveRoom } from '../state/rooms';
import { usePrefs } from '../state/prefs';
import { absolute, go, href, useLocation } from '../state/router';
import { useMedia, useOnline } from '../state/useSim';
import { LinkChannel, newSecret, type LinkStatus } from '../link/channel';
import { buzz, playStill, wakeAudio } from '../audio/knock';
import { Button, Check, Segmented, Select, StateBox } from '../ui/kit';
import { say, useCommands } from '../ui/overlay';
import { copyText } from '../ui/clipboard';
import { StageView } from '../ui/StageView';
import { Flow, TopView, type FlowActions } from '../ui/Flow';
import { readCheck } from '../state/check';
import { fill, hasVoice, hush, tellAloud, TONGUES } from '../state/voice';
import { degrees } from '../core/units';
import { looseOf } from '../core/wobble';
import { LevelTool } from './phone/LevelTool';
import { ShakeTool } from './phone/ShakeTool';
import { CheckTool } from './phone/CheckTool';
import { HandTool } from './phone/HandTool';
import { cm, lastGap, VIEW_NARROW, VIEW_WIDE } from './phone/shared';

type Mode = 'choose' | 'device' | 'practice' | 'screen';
type Tool = 'measure' | 'level' | 'shake' | 'check' | 'hand';
const TOOLS: readonly { id: Tool; label: string }[] = [
  { id: 'measure', label: 'Measure' },
  { id: 'level', label: 'Level' },
  { id: 'shake', label: 'Shake' },
  { id: 'check', label: 'Check' },
  { id: 'hand', label: 'By hand' },
];
const PRACTICE: readonly FloorKind[] = ['terrace', 'slab', 'cellar'];

export default function PhoneView() {
  const loc = useLocation();
  const { tool, link } = useMemo(() => phoneUrlSchema.parse(loc.params), [loc.params]);
  useCommands('phone-tools', [
    ...TOOLS.map((t) => ({ id: `tool-${t.id}`, label: `Phone tool: ${t.label.toLowerCase()}`, words: 'gauge spirit level vibration calibrate test manual no sensor', run: () => go('phone', { tool: t.id === 'measure' ? undefined : t.id }) })),
  ]);
  // A phone that is the gauge for another screen has one job.
  const tabs = link ? null : <Segmented fill label="What the phone does" value={tool} onChange={(id) => go('phone', { tool: id === 'measure' ? undefined : id })} options={TOOLS} />;
  if (tool === 'level' && !link) return <LevelTool tabs={tabs} />;
  if (tool === 'shake' && !link) return <ShakeTool tabs={tabs} />;
  if (tool === 'check' && !link) return <CheckTool tabs={tabs} />;
  if (tool === 'hand' && !link) return <HandTool tabs={tabs} />;
  return <MeasureTool tabs={tabs} />;
}

function MeasureTool({ tabs }: { tabs: ReactNode }) {
  const loc = useLocation();
  const params = useMemo(() => phoneUrlSchema.parse(loc.params), [loc.params]);
  const phoneLike = useMemo(looksLikePhone, []);
  const [mode, setMode] = useState<Mode>(params.link ? 'device' : 'choose');
  const [kind, setKind] = useState<TableKind>(params.t ?? 'cafe');
  const [size, setSize] = useState<{ w: string; d: string }>(() => cm(TABLES[params.t ?? 'cafe']));
  const [session] = useState(() => new MeasureSession(params.t ?? 'cafe'));
  const state = useSyncExternalStore(
    useCallback((l) => session.subscribe(l), [session]),
    () => session.read(),
  );
  const [problem, setProblem] = useState<MotionProblem>('none');
  const [link, setLink] = useState<LinkStatus | null>(null);
  const [secret] = useState(() => params.link ?? newSecret());
  const channel = useRef<LinkChannel | null>(null);
  const motion = useRef<DeviceMotion | null>(null);
  const [practice, setPractice] = useState(() => new TableSim('cafe', 'terrace', 11));
  const [mirror] = useState(() => new MirrorSim());
  const online = useOnline();
  const wide = useMedia('(min-width: 1021px)');
  const prefs = usePrefs();
  const { sound, speak, tongue } = prefs;
  const [said, setSaid] = useState('');
  const rooms = useRooms();
  const save = useSaveRoom();
  const room = rooms.data?.find((r) => r.id === params.room);
  const roomTable = room?.tables.find((t) => t.id === params.table);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const spec = useMemo<TableSpec>(() => {
    const w = Number(size.w.replace(',', '.')) / 100;
    const d = Number(size.d.replace(',', '.')) / 100;
    return { ...TABLES[kind], footW: w, footD: d };
  }, [kind, size]);
  const badSize = !(spec.footW >= 0.1 && spec.footW <= 4 && spec.footD >= 0.1 && spec.footD <= 4);

  useEffect(() => {
    if (!badSize && session.read().phase === 'setup' && mode !== 'screen') session.setSpec(spec);
  }, [spec, badSize, session, mode]);

  // ---- this device's own sensor ---------------------------------------------
  const startDevice = async (): Promise<void> => {
    wakeAudio();
    motion.current ??= new DeviceMotion();
    const p = await motion.current.start((r) => session.feedRaw(r));
    setProblem(p);
    if (p !== 'none') return;
    setMode('device');
    session.gain = readCheck().gain;
    session.setSpec(spec);
    session.listen();
  };
  useEffect(() => () => motion.current?.stop(), []);

  // ---- a practice table ------------------------------------------------------
  const startPractice = (): void => {
    wakeAudio();
    const r = createRng(Date.now() & 0xffffff);
    const k = kind === 'washer' || kind === 'workbench' || kind === 'dining' || kind === 'bistro' ? kind : 'cafe';
    let sim = new TableSim(k, PRACTICE[Math.floor(r.next() * PRACTICE.length)], Math.floor(r.next() * 9000));
    for (let i = 0; i < 40 && !(sim.gap > 1.2 && sim.gap < 5 && sim.nearest()); i++) sim = new TableSim(k, PRACTICE[Math.floor(r.next() * PRACTICE.length)], Math.floor(r.next() * 9000));
    setPractice(sim);
    session.restart();
    session.gain = 1;
    session.setSpec(TABLES[k]);
    setProblem('none');
    setMode('practice');
    window.setTimeout(() => session.listen(), 350);
  };
  useEffect(() => {
    session.patience = mode === 'practice' ? 4.2 : 7;
    if (mode !== 'practice') return;
    practice.onSample = (s) => session.feed(s);
    let timer = 0;
    session.onPhase = (p) => {
      window.clearTimeout(timer);
      if (p === 'listen') timer = window.setTimeout(() => practice.rock(8), 650);
      if (p === 'turning') {
        const goal = session.read().target ?? 0;
        // A person never stops exactly on the mark.
        timer = window.setTimeout(() => {
          practice.goTo({ ...practice.pose, a: goal + 0.012 });
          practice.tell();
        }, 650);
      }
      if (p === 'quiet') session.acceptStill();
    };
    return () => {
      window.clearTimeout(timer);
      practice.onSample = null;
      session.onPhase = null;
    };
  }, [mode, practice, session]);

  // ---- phone and screen together ---------------------------------------------
  const role: 'phone' | 'screen' = params.link ? 'phone' : 'screen';
  const wantsLink = !!params.link || (mode === 'choose' && !phoneLike) || mode === 'screen';
  useEffect(() => {
    if (!wantsLink) return;
    const pending: MotionSample[] = [];
    const tellState = (): void => {
      const s = session.read();
      c.send({ type: 'state', phase: s.phase, kind: s.spec.id, footW: s.spec.footW, footD: s.spec.footD, turned: s.turned, target: s.target, readings: s.readings });
    };
    const onMessage = (m: LinkMessage): void => {
      if (role === 'phone') {
        if (m.type === 'hello') tellState();
        if (m.type === 'cmd') act.current(m.do);
        return;
      }
      if (m.type === 'hello' && modeRef.current === 'choose') setMode('screen');
      if (m.type === 'state') {
        const before = session.read();
        session.adopt({ phase: m.phase, spec: { ...TABLES[m.kind], footW: m.footW, footD: m.footD }, turned: m.turned, target: m.target, readings: m.readings });
        const s = session.read();
        if (before.readings.length !== s.readings.length || before.spec !== s.spec) mirror.learn(s.spec, s.readings.length ? session.belief() : null, m.turned);
        else mirror.turnTo(m.turned);
      }
      if (m.type === 'motion') {
        const list = m.samples.map(([t, rx, ry, rz]) => ({ t, rx, ry, rz, ax: 0, ay: 0, az: 9.81 }));
        session.watch(list);
        mirror.feel(list, session.read().estimate);
      }
    };
    const c = new LinkChannel(secret, role, onMessage, setLink);
    channel.current = c;
    let off = (): void => undefined;
    let timer = 0;
    if (role === 'phone') {
      let last = '';
      let sent = 0;
      off = session.subscribe(() => {
        const s = session.read();
        const key = `${s.phase}:${s.readings.length}:${s.spec.footW}:${s.spec.footD}`;
        const turning = s.phase === 'turning' && performance.now() - sent > 100;
        if (key === last && !turning) return;
        last = key;
        sent = performance.now();
        tellState();
      });
      let at = 0;
      timer = window.setInterval(() => {
        const s = session.samples;
        const fresh = s.filter((q) => q.t > at);
        if (!fresh.length) return;
        at = fresh[fresh.length - 1].t;
        pending.push(...fresh);
        c.send({ type: 'motion', samples: pending.splice(0, 120).map((q) => [Number(q.t.toFixed(4)), Number(q.rx.toFixed(2)), Number(q.ry.toFixed(2)), Number(q.rz.toFixed(2))]) });
      }, 90);
    }
    return () => {
      off();
      window.clearInterval(timer);
      c.close();
      channel.current = null;
      setLink(null);
    };
  }, [wantsLink, role, secret, session, mirror]);

  // ---- what the buttons do ---------------------------------------------------
  const local = useCallback(
    (what: 'listen' | 'turn' | 'turned' | 'accept-still' | 'restart'): void => {
      if (what === 'listen') session.listen();
      if (what === 'turn') session.turn();
      if (what === 'turned') session.arrived();
      if (what === 'accept-still') session.acceptStill();
      if (what === 'restart') {
        session.restart();
        if (modeRef.current !== 'screen' && !params.link) setMode('choose');
      }
    },
    [session, params.link],
  );
  const act = useRef(local);
  act.current = local;
  const send = (what: 'listen' | 'turn' | 'turned' | 'accept-still' | 'restart'): void => {
    if (mode === 'screen') channel.current?.send({ type: 'cmd', do: what });
    else local(what);
  };
  const actions: FlowActions = {
    listen: () => send('listen'),
    turn: () => send('turn'),
    arrived: () => send('turned'),
    acceptStill: () => send('accept-still'),
    take: () => (mode === 'screen' ? undefined : session.take()),
    restart: () => send('restart'),
  };

  // ---- read the steps aloud --------------------------------------------------
  const phase = state.phase;
  useEffect(() => {
    if (!speak) {
      setSaid('');
      hush();
      return;
    }
    const s = session.read();
    const last = s.readings[s.readings.length - 1];
    if (phase === 'listen') setSaid(tellAloud('rock'));
    else if (phase === 'quiet') setSaid(tellAloud('quiet'));
    else if (phase === 'still') setSaid(tellAloud('still'));
    else if (phase === 'result' && last) setSaid(tellAloud('gap', Math.abs(last.w).toFixed(1), looseOf(last.w)[0]));
    else if (phase === 'turning' && s.target !== null) {
      const left = s.target - s.turned;
      setSaid(tellAloud(left > 0 ? 'left' : 'right', Math.round(Math.abs(degrees(left)))));
    } else setSaid('');
  }, [phase, speak, tongue, session]);
  useEffect(() => hush, []);

  useEffect(() => {
    session.onTarget = () => {
      buzz([30, 30, 30]);
      if (usePrefs.getState().speak) setSaid(tellAloud('stop'));
    };
    session.onReading = (r, still) => {
      buzz(still ? [18, 40, 18] : 40);
      if (still && sound) playStill();
      lastGap.now = still ? null : { foot: looseOf(r.w)[0], mm: Math.abs(r.w) };
      if (room && roomTable) {
        save.mutate(applyReading(room, roomTable.id, { w: r.w, se: r.se, pose: { ...roomTable.pose, a: roomTable.pose.a + r.a }, at: Date.now(), source: mode === 'practice' ? 'practice' : 'phone' }));
        say(`Saved to table ${roomTable.label} in ${room.name}.`);
      }
    };
    return () => {
      session.onTarget = null;
      session.onReading = null;
    };
  }, [session, sound, room, roomTable, save, mode]);

  useCommands('phone', [
    { id: 'ph-practice', label: 'Practise on a pretend table', words: 'demo simulate', run: startPractice },
    { id: 'ph-restart', label: 'Measure another table', words: 'restart reset', run: () => local('restart') },
  ]);

  const url = absolute(href('phone', { link: secret, t: kind }));
  const localOnly = ['localhost', '127.0.0.1', '[::1]', ''].includes(window.location.hostname) || window.location.protocol === 'file:';
  const running = state.phase !== 'setup';
  const showStage = !params.link && (mode === 'practice' || (wide && (mode === 'screen' || mode === 'choose')));
  const stageSim = mode === 'screen' ? mirror : practice;

  return (
    <div className={showStage ? 'phone-view' : 'phone-view solo'}>
      {showStage ? (
        <section className="phone-stage" aria-label="Table on screen">
          <StageView key={mode === 'screen' ? 'mirror' : 'practice'} sim={stageSim} tool="turn" shift={{ x: 0, y: 0.02 }} view={wide ? VIEW_WIDE : VIEW_NARROW} label={mode === 'screen' ? 'Your table, following your phone' : 'Practice table'} />
          <p className="stage-note">{mode === 'screen' ? (state.readings.length ? 'Your table. The floor is what your readings say so far.' : 'Your table. It moves when the phone does.') : mode === 'practice' ? 'Practice table. You can push it too.' : 'Practice table'}</p>
        </section>
      ) : null}
      <section className="phone-flow" aria-label="Measuring">
        {tabs}
        {roomTable && room ? (
          <p className="for-room">
            For table {roomTable.label} in <a href={href('room', { id: room.id })}>{room.name}</a>
          </p>
        ) : null}

        {!running ? (
          <div className="flow">
            <h1 className="flow-h1">{params.link ? 'Your phone is the gauge' : 'Measure a real table'}</h1>
            <p>{params.link ? 'Put it on the table and rock. The other screen follows.' : 'A phone lying on the table can feel a gap thinner than a bank card.'}</p>
            <div className="setup">
              <div className="setup-fields">
                <Select
                  label="What rocks"
                  value={kind}
                  options={TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))}
                  onChange={(k) => {
                    setKind(k);
                    setSize(cm(TABLES[k]));
                  }}
                />
                <div className="two">
                  <label className="field">
                    <span>Legs side to side, cm</span>
                    <input className="input num" inputMode="decimal" value={size.w} aria-invalid={badSize} onChange={(e) => setSize({ ...size, w: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Front to back, cm</span>
                    <input className="input num" inputMode="decimal" value={size.d} aria-invalid={badSize} onChange={(e) => setSize({ ...size, d: e.target.value })} />
                  </label>
                </div>
                {badSize ? <p className="hint bad">Use 10 to 400 cm.</p> : <p className="hint">From the middle of one foot to the middle of the next.</p>}
              </div>
              <TopView spec={badSize ? TABLES[kind] : { ...spec, topW: Math.max(spec.topW, spec.footW * 1.1), topD: Math.max(spec.topD, spec.footD * 1.1) }} />
            </div>

            {problem !== 'none' ? (
              <StateBox
                bad
                title={PROBLEM_TEXT[problem].title}
                action={
                  <>
                    <Button onClick={() => void startDevice()}>Try again</Button>
                    <Button main onClick={startPractice}>
                      Practise instead
                    </Button>
                  </>
                }
              >
                {PROBLEM_TEXT[problem].body}
              </StateBox>
            ) : null}

            {phoneLike || params.link ? (
              <div className="row">
                <Button main big onClick={() => void startDevice()} disabled={badSize}>
                  Start measuring
                </Button>
                {params.link ? null : (
                  <Button big onClick={startPractice}>
                    Practise first
                  </Button>
                )}
              </div>
            ) : mode === 'screen' ? (
              <div className="row">
                <Button main big onClick={() => channel.current?.send({ type: 'cmd', do: 'listen' })} disabled={link !== 'linked'}>
                  Start on the phone
                </Button>
                <p className="hint">The first time, tap Start on the phone itself so the browser can ask for motion access.</p>
              </div>
            ) : (
              <div className="pair">
                <div className="qr" role="img" aria-label="Code to open this on a phone" dangerouslySetInnerHTML={{ __html: renderSVG(url, { border: 2, ecc: 'L', whiteColor: '#ffffff', blackColor: '#12201d' }) }} />
                <div className="pair-text">
                  <h3>Scan this with your phone</h3>
                  <p className="muted">{localOnly ? 'This copy runs on this computer only, so a phone cannot open it. Publish it first, or try the link in a second tab.' : 'The table on this screen then moves with the real one. Motion is encrypted between the two.'}</p>
                  <div className="row">
                    <Button
                      small
                      onClick={() =>
                        void copyText(url).then((ok) => {
                          say(ok ? 'Link copied.' : 'Copying is blocked in this browser.');
                        })
                      }
                    >
                      Copy the link
                    </Button>
                    <Button main onClick={startPractice}>
                      Practise here instead
                    </Button>
                  </div>
                </div>
              </div>
            )}
            {params.link ? null : (
              <p className="hint">
                No motion sensor, or you would rather not? <a href={href('phone', { tool: 'hand' })}>Find the spot by hand</a>.
              </p>
            )}
          </div>
        ) : (
          <Flow
            s={state}
            samples={() => session.samples}
            act={actions}
            extra={
              roomTable && room && (state.phase === 'result' || state.phase === 'still') ? (
                <Button onClick={() => go('room', { id: room.id })}>Back to {room.name}</Button>
              ) : undefined
            }
          />
        )}
        <div className="aloud">
          <Check label="Read the steps aloud" checked={speak} onChange={(v) => prefs.set({ speak: v })} />
          {speak ? (
            <>
              <Select label="Language" value={tongue} options={TONGUES} onChange={(v) => prefs.set({ tongue: v })} />
              <p className="said-line" lang={tongue}>
                {said || fill(tongue, 'rock')}
              </p>
              {hasVoice(tongue) ? null : <p className="hint">This device has no voice for that language, so the words are only shown.</p>}
            </>
          ) : null}
        </div>
        <LinkLine status={link} online={online} role={role} shown={!!params.link || mode === 'screen' || (mode === 'choose' && !phoneLike)} />
      </section>
    </div>
  );
}

function LinkLine({ status, online, role, shown }: { status: LinkStatus | null; online: boolean; role: 'phone' | 'screen'; shown: boolean }) {
  if (!shown || !status) return null;
  const other = role === 'phone' ? 'screen' : 'phone';
  const text: Record<LinkStatus, string> = {
    opening: 'Opening the link',
    waiting: `Waiting for the ${other}`,
    linked: `Linked to the ${other}`,
    lost: `The ${other} has gone quiet. It will rejoin by itself.`,
    offline: 'No internet. Two tabs in this browser can still link, and practice works offline.',
  };
  const s = !online && status !== 'linked' ? 'offline' : status;
  return (
    <p className={`link-line ${s}`} role="status">
      <span className="lamp" aria-hidden="true" />
      {text[s]}
    </p>
  );
}
