import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Floor } from '../core/floor';
import {
  applyMoves,
  applyReading,
  countRoom,
  emptyRoom,
  freeSpot,
  insideAfter,
  limitsFor,
  newId,
  planFor,
  rockTable,
  roomFromTemplate,
  shimRest,
  TEMPLATES,
} from '../core/room';
import type { Move } from '../core/planner';
import { roomUrlSchema, type Room, type RoomTable } from '../core/schema';
import { TABLE_LIST, TABLES, type Pose, type TableKind } from '../core/table';
import { describeRecipe, shimRecipes } from '../core/shim';
import { degrees, gapText, radians } from '../core/units';
import { looseOf } from '../core/wobble';
import { packRoom, unpackRoom, useRemoveRoom, useRooms, useSaveRoom } from '../state/rooms';
import { pocketItems, usePrefs } from '../state/prefs';
import { absolute, go, href, replaceUrl, useLocation } from '../state/router';
import { useMedia, useReducedMotion, useThemeTick } from '../state/useSim';
import { RoomPlan, type MapMode } from '../scene/RoomPlan';
import type { RoomStage } from '../scene/RoomStage';
import { FloorBelief } from '../core/belief';
import { asItWas, observations } from '../core/room';
import { playKnock } from '../audio/knock';
import { Room3D } from '../ui/Room3D';
import { BusyHour } from '../ui/BusyHour';
import { PadsDrawer } from '../ui/Pads';
import { LabelsDrawer, LabelSheet, useFrontDesk } from '../ui/Labels';
import { Count } from '../ui/Count';
import { Button, Check, Range, Segmented, Select, Skeleton, StateBox } from '../ui/kit';
import { Drawer, say, useCommands } from '../ui/overlay';
import { copyText, download } from '../ui/clipboard';

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

export default function RoomView() {
  const rooms = useRooms();
  const save = useSaveRoom();
  const loc = useLocation();
  const params = useMemo(() => roomUrlSchema.parse(loc.params), [loc.params]);
  const [creating, setCreating] = useState(false);

  // A room that came inside a link: keep it as a copy.
  const took = useRef('');
  useEffect(() => {
    if (!params.snap || took.current === params.snap || !rooms.data) return;
    took.current = params.snap;
    unpackRoom(params.snap)
      .then((r) => {
        const copy = { ...r, id: newId('r'), name: r.name.slice(0, 52) };
        save.mutate(copy);
        go('room', { id: copy.id });
        say(`Opened ${copy.name}. It is saved here as your own copy.`);
      })
      .catch(() => {
        say('That room link is damaged. Ask for a new one.');
        go('room');
      });
  }, [params.snap, rooms.data, save]);

  if (rooms.isPending) {
    return (
      <div className="room" aria-busy="true" aria-label="Loading rooms">
        <div className="room-plan" style={{ padding: 24 }}>
          <Skeleton h="100%" />
        </div>
        <aside className="panel">
          <div className="panel-in">
            <Skeleton h={34} w="70%" />
            <Skeleton h={72} />
            <Skeleton h={48} />
            <Skeleton h={220} />
          </div>
        </aside>
      </div>
    );
  }
  if (rooms.isError) {
    return (
      <div style={{ padding: 32 }}>
        <StateBox bad title="The rooms did not load" action={<Button main onClick={() => void rooms.refetch()}>Try again</Button>}>
          {`${rooms.error.message}. Nothing has been deleted.`}
        </StateBox>
      </div>
    );
  }
  const list = rooms.data;
  const room = list.find((r) => r.id === params.id) ?? list[0];
  return (
    <>
      {room ? (
        <RoomEditor key={room.id} room={room} rooms={list} onNew={() => setCreating(true)} />
      ) : (
        <div style={{ padding: 32 }}>
          <StateBox title="No rooms yet" action={<Button main onClick={() => setCreating(true)}>Add a room</Button>}>
            Add your café, hall or terrace, put its tables on the plan, and rock them one by one.
          </StateBox>
        </div>
      )}
      {creating ? <NewRoom onClose={() => setCreating(false)} onMake={(r) => (save.mutate(r), setCreating(false), go('room', { id: r.id }))} /> : null}
    </>
  );
}

type View = 'three' | MapMode;
type Busy = null | 'rocking' | 'planning' | 'moving' | 'all';

function RoomEditor({ room, rooms, onNew }: { room: Room; rooms: Room[]; onNew: () => void }) {
  const save = useSaveRoom();
  const remove = useRemoveRoom();
  const prefs = usePrefs();
  const { units } = prefs;
  const items = useMemo(() => pocketItems(prefs), [prefs]);
  const theme = useThemeTick();
  const reduced = useReducedMotion();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const plan = useRef<RoomPlan | null>(null);
  const [selected, select] = useState<string | null>(null);
  const [mode, setMode] = useState<View>('three');
  const [lines, setLines] = useState(false);
  const [was, setWas] = useState(false);
  const [drawer, setDrawer] = useState<null | 'pads' | 'labels'>(null);
  const solid = useRef<RoomStage | null>(null);
  const sound = useRef(prefs.sound);
  sound.current = prefs.sound;
  const [moves, setMoves] = useState<readonly Move[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [round, setRound] = useState(0);
  const [slide, setSlide] = useState(0.2);
  const [turning, setTurning] = useState(false);
  const [past, setPast] = useState<Room[]>([]);
  const [future, setFuture] = useState<Room[]>([]);
  const live = useRef(room);
  live.current = room;
  const alive = useRef(true);
  const stop = useRef(false);
  const floor = useMemo(() => (room.floor ? new Floor(room.floor.kind, room.floor.seed) : null), [room.floor?.kind, room.floor?.seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = countRoom(room);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const commit = useCallback(
    (next: Room, remember = true) => {
      if (remember) {
        const before = live.current;
        setPast((p) => [...p.slice(-39), before]);
        setFuture([]);
      }
      live.current = next;
      save.mutate(next);
    },
    [save],
  );
  const undo = (): void => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([room, ...future].slice(0, 40));
    setMoves([]);
    commit(prev, false);
  };
  const redo = (): void => {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, room]);
    setMoves([]);
    commit(next, false);
  };

  // ---- the plan ----
  useEffect(() => {
    if (!host.current || !canvas.current) return;
    const p = new RoomPlan(host.current, canvas.current, live.current);
    plan.current = p;
    return () => {
      p.dispose();
      plan.current = null;
    };
  }, []);
  useEffect(() => {
    const p = plan.current;
    if (!p) return;
    p.onSelect = select;
    p.onMove = (id, pose) => moveTable(id, pose);
  });
  useEffect(() => plan.current?.setRoom(room, floor), [room, floor]);
  useEffect(() => {
    const p = plan.current;
    if (!p) return;
    p.selected = selected;
    p.mode = mode === 'three' ? 'none' : mode;
    p.moves = moves;
    p.reduced = reduced;
    p.draw();
  }, [selected, mode, moves, reduced, room]);
  useEffect(() => plan.current?.recolour(), [theme]);

  // ---- the same room in three dimensions ----
  const learned = useMemo(() => {
    if (floor || !room.readings.length) return null;
    const b = new FloorBelief(observations(room));
    return (x: number, y: number): number => b.height(x, y);
  }, [floor, room.readings]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (was ? asItWas(room) : room), [was, room]);
  useEffect(() => {
    const s = solid.current;
    if (!s) return;
    s.onSelect = select;
    s.onMove = (id, pose) => moveTable(id, pose);
    s.hold = (t, dx, dy) => insideAfter(live.current, t, dx, dy);
    s.onKnock = (speed, foot) => {
      if (sound.current) playKnock(speed * 0.8, foot);
    };
  });
  const desk = useFrontDesk(room, (label) => {
    const now = live.current;
    const t = now.tables.find((x) => x.label === label);
    commit({
      ...now,
      updatedAt: Date.now(),
      reports: [...now.reports.filter((r) => r.table !== label), { table: label, at: Date.now() }].slice(-60),
      tables: now.tables.map((x) => (x.label === label && x.status !== 'rocks' ? { ...x, status: 'new' as const, gap: null, shim: null } : x)),
    });
    say(`A guest says table ${label} rocks.`, t ? { label: 'Show it', run: () => select(t.id) } : undefined, 9000);
  });

  // ---- editing ----
  const patch = (id: string, change: Partial<RoomTable>): void => {
    setMoves([]);
    commit({ ...room, updatedAt: Date.now(), tables: room.tables.map((t) => (t.id === id ? { ...t, ...change } : t)) });
  };
  const moveTable = (id: string, pose: Pose): void => patch(id, { pose, status: 'new', gap: null, shim: null });
  const addTable = (kind: TableKind): void => {
    const pose = freeSpot(room, kind);
    if (!pose) {
      say('There is no free space for another table.');
      return;
    }
    const label = String(1 + Math.max(0, ...room.tables.map((t) => Number(t.label) || 0)));
    const t: RoomTable = { id: newId('t'), label, kind, pose, status: 'new', gap: null, shim: null };
    commit({ ...room, updatedAt: Date.now(), tables: [...room.tables, t] });
    select(t.id);
  };
  const dropTable = (t: RoomTable): void => {
    const before = room;
    commit({ ...room, updatedAt: Date.now(), tables: room.tables.filter((x) => x.id !== t.id), readings: room.readings.filter((r) => r.tableId !== t.id) });
    select(null);
    say(`Table ${t.label} removed.`, { label: 'Undo', run: () => commit(before) });
  };

  // ---- the work ----
  const rockAll = async (): Promise<void> => {
    if (!floor) return;
    const ids = live.current.tables.filter((t) => t.status === 'new').map((t) => t.id);
    const before = live.current;
    setPast((p) => [...p.slice(-39), before]);
    setFuture([]);
    const pace = reduced ? 0 : Math.min(150, 2400 / Math.max(1, ids.length));
    for (const id of ids) {
      if (!alive.current || stop.current) return;
      const t = live.current.tables.find((x) => x.id === id);
      if (!t) continue;
      plan.current?.shake(id, 0.55);
      solid.current?.shake(id, 0.5);
      if (pace) await sleep(pace);
      const next = applyReading(live.current, id, rockTable(t, floor, round));
      live.current = next;
      save.mutate(next);
    }
    setRound((r) => r + 1);
    if (pace) await sleep(320);
  };
  const makePlan = async (): Promise<readonly Move[]> => {
    await sleep(30);
    const m = planFor(live.current, limitsFor(live.current, slide, turning));
    setMoves(m);
    return m;
  };
  const doMoves = async (m: readonly Move[]): Promise<void> => {
    plan.current?.stagger(m.map((x) => x.id));
    if (solid.current) solid.current.order = m.map((x) => x.id);
    setMoves([]);
    commit(applyMoves(live.current, m));
    if (!reduced) await sleep(900 + m.length * 60);
  };
  const run = async (what: Exclude<Busy, null>, job: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    stop.current = false;
    setBusy(what);
    try {
      await job();
    } finally {
      if (alive.current) setBusy(null);
    }
  };
  const allOfIt = (): Promise<void> =>
    run('all', async () => {
      for (let k = 0; k < 3; k++) {
        await rockAll();
        if (stop.current || !alive.current) return;
        if (!live.current.tables.some((t) => t.status === 'rocks')) return;
        const m = await makePlan();
        if (!m.length) break;
        if (!reduced) await sleep(900);
        if (stop.current || !alive.current) return;
        await doMoves(m);
      }
      await rockAll();
      if (live.current.tables.some((t) => t.status === 'rocks')) {
        if (!reduced) await sleep(500);
        commit(shimRest(live.current));
      }
    });

  const step = ((): { label: string; run: () => void; note: string } => {
    if (!room.tables.length) return { label: 'Add a table', run: () => addTable('cafe'), note: 'Put your tables on the plan first.' };
    if (count.fresh && floor) return { label: count.fresh === count.total ? 'Rock every table' : `Rock ${count.fresh} ${count.fresh === 1 ? 'table' : 'tables'} again`, run: () => void run('rocking', rockAll), note: 'About ten seconds a table with a phone.' };
    if (count.fresh) {
      const t = room.tables.find((x) => x.status === 'new');
      return { label: `Measure table ${t?.label ?? ''}`, run: () => t && go('phone', { room: room.id, table: t.id, t: t.kind }), note: `${count.fresh} still to rock.` };
    }
    if (moves.length) return { label: `Make ${moves.length} ${moves.length === 1 ? 'move' : 'moves'}`, run: () => void run('moving', () => doMoves(moves)), note: `Longest slide ${Math.round(Math.max(...moves.map((m) => m.slide)) * 100)} cm. Dashed outlines show where each table goes.` };
    if (count.rocks && round < 5) return { label: 'Plan small moves', run: () => void run('planning', makePlan), note: 'Uses the readings only. It is never shown the floor.' };
    if (count.rocks) return { label: `Fill under the last ${count.rocks}`, run: () => commit(shimRest(room)), note: 'More moves would not help much now.' };
    return { label: 'Print the job sheet', run: () => window.print(), note: 'Every table stands.' };
  })();

  const share = async (): Promise<void> => {
    const url = absolute(href('room', { snap: await packRoom(room) }));
    say((await copyText(url)) ? 'Link copied. The whole room is inside it.' : 'Copying is blocked in this browser.');
  };
  const csv = (): void => {
    const rows = [['table', 'kind', 'x_m', 'y_m', 'turn_deg', 'status', 'gap_mm', 'job'], ...room.tables.map((t) => [t.label, TABLES[t.kind].name, t.pose.x.toFixed(2), t.pose.y.toFixed(2), degrees(t.pose.a).toFixed(0), t.status, t.gap?.toFixed(2) ?? '', job(room, t, items)])];
    download(`${room.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, new Blob([rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')], { type: 'text/csv' }));
    say('Job list saved.');
  };
  const reset = (): void => {
    const t = TEMPLATES.find((x) => `sample-${x.id}` === room.id);
    const before = room;
    setMoves([]);
    setRound(0);
    commit(t ? roomFromTemplate(t, room.id) : { ...room, updatedAt: Date.now(), readings: [], tables: room.tables.map((x) => ({ ...x, status: 'new' as const, gap: null, shim: null })) });
    say('Room put back to the start.', { label: 'Undo', run: () => commit(before) });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement;
      if (el.closest('input,select,textarea,[role="dialog"],[role="radiogroup"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      const t = room.tables.find((x) => x.id === selected);
      if (!t || e.ctrlKey || e.metaKey) return;
      const d = e.shiftKey ? 0.25 : 0.05;
      const by: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
      if (by[e.key]) {
        e.preventDefault();
        moveTable(t.id, insideAfter(room, t, by[e.key][0], by[e.key][1]));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        dropTable(t);
      } else if (e.key === 'Escape') select(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  useCommands('room', [
    { id: 'r-step', label: step.label, words: 'next step', run: step.run },
    ...(floor ? [{ id: 'r-all', label: 'Steady the whole room', words: 'auto solve all', run: () => void allOfIt() }] : []),
    { id: 'r-3d', label: 'Show the room in 3D', words: 'three view', run: () => setMode('three') },
    { id: 'r-plan', label: 'Show the plan from above', words: '2d map', run: () => setMode('none') },
    { id: 'r-lines', label: lines ? 'Hide the still lines' : 'Show the still lines', words: 'where contour', run: () => (setMode('three'), setLines(!lines)) },
    { id: 'r-pads', label: 'Make foot pads for a 3D printer', words: 'stl print shim', run: () => setDrawer('pads') },
    { id: 'r-labels', label: 'Print table labels for guests', words: 'qr code sticker report', run: () => setDrawer('labels') },
    { id: 'r-map', label: 'Show the map learned from rocking', words: 'heatmap floor', run: () => setMode('learned') },
    { id: 'r-both', label: 'Compare learned and real floor', words: 'map truth split', run: () => setMode('both') },
    { id: 'r-csv', label: 'Save the job list as CSV', words: 'export download spreadsheet', run: csv },
    { id: 'r-print', label: 'Print the job sheet', words: 'pdf paper', run: () => window.print() },
    { id: 'r-share', label: 'Copy a link to this room', words: 'share snapshot', run: () => void share() },
    { id: 'r-new', label: 'Add a room', words: 'new create', run: onNew },
    ...rooms.map((r) => ({ id: `r-open-${r.id}`, label: `Open ${r.name}`, words: 'room', run: () => replaceAndGo(r.id) })),
  ]);
  const replaceAndGo = (id: string): void => {
    replaceUrl('room', { id });
    go('room', { id, o: Date.now().toString(36).slice(-3) });
  };

  const table = room.tables.find((t) => t.id === selected) ?? null;
  const tight = useMedia('(max-width: 520px)');
  const learnedName = tight ? 'Learned' : 'Learned map';
  const maps: { id: View; label: string }[] = floor
    ? [
        { id: 'three', label: '3D' },
        { id: 'none', label: 'Plan' },
        { id: 'learned', label: learnedName },
        { id: 'both', label: tight ? 'Check' : 'Check against the floor' },
      ]
    : [
        { id: 'three', label: '3D' },
        { id: 'none', label: 'Plan' },
        { id: 'learned', label: learnedName },
      ];

  return (
    <div className="room">
      <h1 className="sr">{room.name}</h1>
      <section className="room-plan" aria-label="Plan of the room">
        <div className="room-bar">
          <Segmented label="What the plan shows" value={mode} onChange={setMode} options={maps} />
          <div className="row">
            {mode === 'three' ? (
              <div className="toggles small">
                <button type="button" aria-pressed={lines} onClick={() => setLines(!lines)} title="Where the chosen table would stand still">
                  Still lines
                </button>
              </div>
            ) : null}
            <Button small onClick={undo} disabled={!past.length || !!busy}>
              Undo
            </Button>
            <Button small onClick={redo} disabled={!future.length || !!busy}>
              Redo
            </Button>
            <Select label="Add" value={'' as TableKind | ''} onChange={(k) => k && addTable(k)} options={[{ id: '' as const, label: 'Add a table' }, ...TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))]} />
          </div>
        </div>
        <div className="room-canvas" ref={host}>
          {mode === 'three' ? (
            <Room3D
              room={shown}
              floor={floor}
              learned={learned}
              selected={selected}
              moves={was ? NO_MOVES : moves}
              lines={lines}
              onStage={(s) => {
                solid.current = s;
              }}
              onFail={() => {
                setMode('none');
                say('3D graphics are off in this browser, so here is the plan.');
              }}
              label={`${room.name} in 3D: ${count.total} tables, ${count.rocks} rock, ${count.still + count.shimmed} stand, ${count.fresh} not rocked yet`}
            />
          ) : null}
          <canvas ref={canvas} style={{ visibility: mode === 'three' ? 'hidden' : 'visible' }} role="img" aria-label={`${room.name}: ${count.total} tables, ${count.rocks} rock, ${count.still + count.shimmed} stand, ${count.fresh} not rocked yet`} />
          {!room.tables.length ? (
            <div className="room-empty">
              <StateBox title="An empty room" action={<Button main onClick={() => addTable('cafe')}>Add the first table</Button>}>
                Add tables and drag them to where they stand. Then rock each one with your phone.
              </StateBox>
            </div>
          ) : null}
          {mode !== 'none' && mode !== 'three' && room.tables.length && !room.readings.length ? <p className="room-note">Rock some tables first. The map is made from their readings.</p> : null}
        </div>
        {mode === 'three' ? (
          <p className="legend">
            {lines ? (
              <>
                <span className="key line" /> The middle of {table ? `table ${table.label}` : 'the first table'} can stand anywhere on this line.
              </>
            ) : (
              <>
                <span className="key red solid" /> rocks
                <span className="key blue solid" /> stands
                <span className="key none" /> not rocked yet
              </>
            )}
          </p>
        ) : mode !== 'none' ? (
          <p className="legend">
            <span className="key blue" /> a {TABLES[table?.kind ?? room.tables[0]?.kind ?? 'cafe'].name.toLowerCase()} would stand here
            <span className="key red" /> it would rock
            <span className="key none" /> not known yet
          </p>
        ) : null}
      </section>

      <aside className="panel" aria-label="Room details">
        <div className="panel-in">
          <section className="block">
            <Select label="Room" value={room.id} onChange={replaceAndGo} options={rooms.map((r) => ({ id: r.id, label: r.name }))} />
            <dl className="tally num" aria-live="polite">
              <div className={count.rocks ? 'rock' : ''}>
                <dd>
                  <Count value={count.rocks} />
                </dd>
                <dt>rock</dt>
              </div>
              <div className="still">
                <dd>
                  <Count value={count.still} />
                </dd>
                <dt>stand</dt>
              </div>
              <div>
                <dd>
                  <Count value={count.shimmed} />
                </dd>
                <dt>filled</dt>
              </div>
              <div>
                <dd>
                  <Count value={count.fresh} />
                </dd>
                <dt>to rock</dt>
              </div>
            </dl>
            <Button main big wide onClick={step.run} disabled={!!busy}>
              {busy === 'rocking' ? 'Rocking' : busy === 'planning' ? 'Planning' : busy === 'moving' ? 'Moving' : step.label}
            </Button>
            <p className="hint">{step.note}</p>
            {floor ? (
              busy === 'all' ? (
                <Button
                  wide
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  Stop
                </Button>
              ) : (
                <Button wide onClick={() => void allOfIt()} disabled={!!busy || (!count.fresh && !count.rocks)}>
                  Steady the whole room
                </Button>
              )
            ) : null}
          </section>

          {table ? (
            <TableCard key={table.id} room={room} table={table} onPatch={(c) => patch(table.id, c)} onDrop={() => dropTable(table)} onRead={(w) => commit(applyReading(room, table.id, { w, se: 0.15, pose: table.pose, at: Date.now(), source: 'typed' }))} onRock={floor ? () => {
              plan.current?.shake(table.id);
              solid.current?.shake(table.id);
              commit(applyReading(room, table.id, rockTable(table, floor, round)));
            } : null} />
          ) : null}

          {room.reports.length ? (
            <section className="block">
              <h2>Guests said</h2>
              <ul className="said num">
                {[...room.reports].reverse().map((r) => (
                  <li key={r.table}>
                    <span>
                      <strong>Table {r.table}</strong> rocks <span className="muted">{ago(r.at)}</span>
                    </span>
                    <Button small onClick={() => commit({ ...room, updatedAt: Date.now(), reports: room.reports.filter((q) => q.table !== r.table) })}>
                      Done
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <BusyHour
            key={room.id}
            room={room}
            floor={floor}
            stage={() => solid.current}
            onPlay={(which) => {
              setMode('three');
              setMoves([]);
              setLines(false);
              setWas(which === 'before');
            }}
          />

          <section className="block">
            <h2>Moves</h2>
            <Range label="Longest slide" min={0.05} max={0.35} step={0.05} value={slide} text={`${Math.round(slide * 100)} cm`} onChange={(v) => (setSlide(v), setMoves([]))} />
            <Check label="Tables may turn by up to 12°" checked={turning} onChange={(v) => (setTurning(v), setMoves([]))} />
          </section>

          <section className="block">
            <h2>Job list</h2>
            {room.tables.length ? (
              <ul className="jobs num">
                {room.tables.map((t) => (
                  <li key={t.id}>
                    <button type="button" aria-pressed={t.id === selected} onClick={() => select(t.id === selected ? null : t.id)}>
                      <span className={`dot ${t.status}`}>{t.label}</span>
                      <span>{job(room, t, items)}</span>
                      <span className="muted">{t.gap !== null && t.status === 'rocks' ? `${gapText(t.gap, units)} ${units}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Each table gets a line here with what to do.</p>
            )}
            <div className="row">
              <Button small onClick={() => window.print()} disabled={!room.tables.length}>
                Print
              </Button>
              <Button small onClick={csv} disabled={!room.tables.length}>
                Save CSV
              </Button>
              <Button small onClick={() => void share()}>
                Copy link
              </Button>
              <Button small onClick={() => setDrawer('pads')} disabled={!room.tables.length}>
                Foot pads
              </Button>
              <Button small onClick={() => setDrawer('labels')} disabled={!room.tables.length}>
                Table labels
              </Button>
            </div>
            {desk ? (
              <p className="link-line linked" role="status">
                <span className="lamp" aria-hidden="true" />
                Listening for guests while this page is open
              </p>
            ) : null}
          </section>

          <section className="block">
            <h2>This room</h2>
            <p className="muted num">
              {room.width} by {room.depth} m. {room.floor ? 'Practice room with a made-up floor.' : 'Your room.'}
            </p>
            <div className="row">
              <Button small onClick={onNew}>
                Add a room
              </Button>
              <Button small onClick={reset} disabled={!!busy}>
                Start again
              </Button>
              {room.id.startsWith('sample-') ? null : (
                <Button
                  small
                  onClick={() => {
                    const gone = room;
                    remove.mutate(room);
                    go('room');
                    say(`${gone.name} removed.`, { label: 'Undo', run: () => (save.mutate(gone), go('room', { id: gone.id })) });
                  }}
                >
                  Remove room
                </Button>
              )}
            </div>
          </section>
        </div>
      </aside>

      {drawer === 'pads' ? <PadsDrawer room={room} onClose={() => setDrawer(null)} /> : null}
      {drawer === 'labels' ? <LabelsDrawer room={room} onKey={(key) => commit({ ...room, key, updatedAt: Date.now() }, false)} onClose={() => setDrawer(null)} /> : null}
      <LabelSheet room={room} />

      <section className="sheet" aria-hidden="true">
        <h1>{room.name}</h1>
        <p>
          {count.total} tables, {count.rocks} rock, {count.still} stand, {count.shimmed} filled. {new Date().toLocaleDateString()}
        </p>
        <table>
          <thead>
            <tr>
              <th>Table</th>
              <th>What to do</th>
              <th>Gap</th>
              <th>Done</th>
            </tr>
          </thead>
          <tbody>
            {room.tables.map((t) => (
              <tr key={t.id}>
                <td>{t.label}</td>
                <td>{job(room, t, items)}</td>
                <td>{t.gap ? `${gapText(t.gap, units)} ${units}` : ''}</td>
                <td>☐</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Legs, standing at the near edge: A far left, B far right, C near right, D near left.</p>
      </section>
    </div>
  );
}

const NO_MOVES: readonly Move[] = [];

function ago(at: number): string {
  const m = Math.floor((Date.now() - at) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`;
}

/** One line of instruction for one table. */
function job(room: Room, t: RoomTable, items: ReturnType<typeof pocketItems>): string {
  if (t.status === 'new') return 'Rock it';
  if (t.status === 'still') return 'Leave it';
  const mm = t.shim?.mm ?? t.gap ?? 0;
  const last = [...room.readings].reverse().find((r) => r.tableId === t.id);
  const foot = t.shim?.foot ?? looseOf(last?.w ?? 1)[0];
  const r = shimRecipes(mm, items, 1)[0];
  const what = r ? describeRecipe(r) : `${mm.toFixed(1)} mm`;
  return `Leg ${foot}: ${what}`;
}

function TableCard({ room, table, onPatch, onDrop, onRead, onRock }: { room: Room; table: RoomTable; onPatch: (c: Partial<RoomTable>) => void; onDrop: () => void; onRead: (w: number) => void; onRock: (() => void) | null }) {
  const [typed, setTyped] = useState('');
  const [pair, setPair] = useState<'BD' | 'AC'>('BD');
  const mm = Number(typed.replace(',', '.'));
  const bad = typed !== '' && !(mm >= 0 && mm <= 40);
  const [name, setName] = useState(table.label);
  return (
    <section className="block">
      <div className="row apart">
        <h2>Table {table.label}</h2>
        <Button small quiet onClick={onDrop}>
          Remove
        </Button>
      </div>
      <div className="two">
        <label className="field">
          <span>Number or name</span>
          <input className="input" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} onBlur={() => (name.trim() && name !== table.label ? onPatch({ label: name.trim() }) : setName(table.label))} />
        </label>
        <Select label="Kind" value={table.kind} options={TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))} onChange={(kind) => onPatch({ kind, status: 'new', gap: null, shim: null })} />
      </div>
      <Range label="Turned" min={-90} max={90} step={1} value={Math.round(degrees(table.pose.a))} text={`${Math.round(degrees(table.pose.a))}°`} onChange={(v) => onPatch({ pose: { ...table.pose, a: radians(v) }, status: 'new', gap: null, shim: null })} />
      <div className="row">
        {onRock ? <Button onClick={onRock}>Rock it</Button> : <Button main onClick={() => go('phone', { room: room.id, table: table.id, t: table.kind })}>Measure with a phone</Button>}
      </div>
      <details>
        <summary>Type a reading</summary>
        <form
          className="add-item"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === '' || bad) return;
            onRead(pair === 'BD' ? mm : -mm);
            setTyped('');
          }}
        >
          <label className="field">
            <span>Gap, mm</span>
            <input className="input" inputMode="decimal" value={typed} placeholder="1.4" aria-invalid={bad} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <Select label="In the air" value={pair} onChange={setPair} options={[{ id: 'BD', label: 'B or D' }, { id: 'AC', label: 'A or C' }]} />
          <Button small type="submit" disabled={typed === '' || bad}>
            Save
          </Button>
          {bad ? <p className="hint bad">Use a number from 0 to 40.</p> : null}
        </form>
      </details>
    </section>
  );
}

function NewRoom({ onClose, onMake }: { onClose: () => void; onMake: (r: Room) => void }) {
  const [name, setName] = useState('');
  const [w, setW] = useState('8');
  const [d, setD] = useState('6');
  const nw = Number(w.replace(',', '.'));
  const nd = Number(d.replace(',', '.'));
  const badW = !(nw >= 2 && nw <= 40);
  const badD = !(nd >= 2 && nd <= 40);
  return (
    <Drawer title="Add a room" onClose={onClose}>
      <form
        className="block"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || badW || badD) return;
          onMake(emptyRoom(name.trim().slice(0, 60), nw, nd));
        }}
      >
        <h3>Your own</h3>
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} maxLength={60} placeholder="Back garden" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="two">
          <label className="field">
            <span>Width, metres</span>
            <input className="input" inputMode="decimal" value={w} aria-invalid={badW} onChange={(e) => setW(e.target.value)} />
          </label>
          <label className="field">
            <span>Depth, metres</span>
            <input className="input" inputMode="decimal" value={d} aria-invalid={badD} onChange={(e) => setD(e.target.value)} />
          </label>
        </div>
        {badW || badD ? <p className="hint bad">Use 2 to 40 metres.</p> : null}
        <Button main type="submit" disabled={!name.trim() || badW || badD}>
          Add room
        </Button>
      </form>
      <section className="block">
        <h3>Practice rooms</h3>
        <ul className="jobs">
          {TEMPLATES.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => onMake(roomFromTemplate({ ...t, floor: { ...t.floor, seed: 1 + Math.floor(Math.random() * 9999) } }))}>
                <span>{t.name}</span>
                <span className="muted">{t.note}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </Drawer>
  );
}
