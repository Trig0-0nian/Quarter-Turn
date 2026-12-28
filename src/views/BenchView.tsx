import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import BenchWorker from '../workers/bench.worker.ts?worker&inline';
import type { BenchMessage } from '../workers/bench.worker';
import { summarise, TURN_KINDS, type BenchResult } from '../core/bench';
import type { ToolsSummary } from '../core/benchTools';
import { benchUrlSchema } from '../core/schema';
import { floorName } from '../core/floor';
import { TABLE_LIST, TABLES, type TableKind } from '../core/table';
import { go, href, useLocation } from '../state/router';
import { Button, Select, Skeleton, StateBox } from '../ui/kit';
import { Scatter } from '../ui/Scatter';
import { useCommands } from '../ui/overlay';
import { download } from '../ui/clipboard';

type Run = BenchResult & { tools: ToolsSummary };

function runInWorker(s: { seed: number; floors: number; table: TableKind }, onProgress: (v: number) => void, signal: AbortSignal): Promise<Run> {
  return new Promise((ok, no) => {
    if (window.location.hash.includes('fail=bench')) {
      no(new Error('The worker was stopped on purpose'));
      return;
    }
    const w = new BenchWorker();
    signal.addEventListener('abort', () => {
      w.terminate();
      no(new Error('Stopped'));
    });
    w.onmessage = (e: MessageEvent<BenchMessage>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done / m.total);
      else {
        w.terminate();
        if (m.type === 'done') ok({ ...m.result, tools: m.tools });
        else no(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      no(new Error(e.message || 'The worker did not start'));
    };
    w.postMessage(s);
  });
}

/** Every number about accuracy in this project can be made again here. */
export default function BenchView() {
  const loc = useLocation();
  const p = useMemo(() => benchUrlSchema.parse(loc.params), [loc.params]);
  const [seed, setSeed] = useState(String(p.s));
  const [progress, setProgress] = useState(0);
  useEffect(() => setSeed(String(p.s)), [p.s]);
  const q = useQuery({
    queryKey: ['bench', p.s, p.n, p.t],
    queryFn: ({ signal }) => runInWorker({ seed: p.s, floors: p.n, table: p.t }, setProgress, signal),
    retry: false,
    gcTime: 10 * 60 * 1000,
  });
  const sum = useMemo(() => (q.data ? summarise(q.data) : null), [q.data]);
  const max = 8;
  const set = (v: Partial<typeof p>): void => {
    setProgress(0);
    go('bench', { ...p, ...v });
  };
  useCommands('bench', [
    { id: 'be-more', label: 'Run 1500 floors', words: 'bench more', run: () => set({ n: 1500 }) },
    { id: 'be-seed', label: 'Run with another seed', words: 'random bench', run: () => set({ s: 1 + Math.floor(Math.random() * 99999) }) },
  ]);
  const seedNo = Number(seed);
  const badSeed = !(Number.isInteger(seedNo) && seedNo >= 1 && seedNo <= 999999);

  return (
    <article className="page">
      <header className="page-head">
        <h1>Bench test</h1>
        <p>
          Made-up floors, a made-up phone with real faults, and no peeking. Each table is rocked, read, turned and rocked again. Nothing here has been measured on a real table; the <a href={href('notes', undefined, 'limits')}>limits</a> say what that leaves open.
        </p>
      </header>
      <form
        className="bench-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (!badSeed) set({ s: seedNo });
        }}
      >
        <Select label="What rocks" value={p.t} options={TABLE_LIST.map((s) => ({ id: s.id, label: s.name }))} onChange={(t) => set({ t })} />
        <Select label="Floors" value={String(p.n)} options={[...new Set([120, 360, 900, 1500, p.n])].sort((a, b) => a - b).map((n) => ({ id: String(n), label: String(n) }))} onChange={(n) => set({ n: Number(n) })} />
        <label className="field">
          <span>Seed</span>
          <input className="input num" inputMode="numeric" value={seed} aria-invalid={badSeed} onChange={(e) => setSeed(e.target.value)} />
        </label>
        <Button type="submit" disabled={badSeed}>
          Run
        </Button>
      </form>

      {q.isPending ? (
        <div aria-busy="true" className="bench-wait">
          <p className="num" role="status">
            {Math.round(progress * 100)}% done
          </p>
          <div className="bar-line">
            <span style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="plots">
            <Skeleton h={300} />
            <Skeleton h={300} />
          </div>
          <Skeleton h={220} />
        </div>
      ) : null}
      {q.isError ? (
        <StateBox bad title="The test did not finish" action={<Button main onClick={() => {
          setProgress(0);
          go('bench', { ...p });
          window.setTimeout(() => void q.refetch(), 30);
        }}>Run it again</Button>}>
          {`${q.error.message}. Your settings are kept.`}
        </StateBox>
      ) : null}
      {q.data && sum ? (
        sum.n === 0 ? (
          <StateBox title="No table rocked" action={<Button main onClick={() => set({ n: 360 })}>Use 360 floors</Button>}>
            Every table in this run happened to stand. Try more floors or another seed.
          </StateBox>
        ) : (
          <>
            <section className="page-part">
              <h2>Reading the gap</h2>
              <p>
                Both charts use the same {sum.n} rocking tables and the same phone. The left one adds up the turning rate from rest to rest. The right one compares two tilts, which is what most people would try first.
              </p>
              <div className="plots">
                <Scatter title="Adding up the swing" dots={q.data.gauge.filter((g) => Number.isFinite(g.gyro)).map((g) => ({ x: g.gap, y: g.gyro }))} max={max} note={`half within ${sum.gyroMedian.toFixed(2)} mm, 95% within ${sum.gyro95.toFixed(2)} mm`} />
                <Scatter title="Comparing two tilts" dots={q.data.gauge.filter((g) => Number.isFinite(g.gyro)).map((g) => ({ x: g.gap, y: g.tilt }))} max={max} note={`half within ${sum.tiltMedian.toFixed(2)} mm, 95% within ${sum.tilt95.toFixed(2)} mm`} />
              </div>
              <p className="num">
                It named the right pair of legs {(sum.sideRight * 100).toFixed(1)}% of the time. Gaps above {max} mm are drawn at the edge.
              </p>
            </section>
            <section className="page-part">
              <h2>Finding the still spot</h2>
              <p>Share of tables that stand after each turn. Stand means a gap under 0.3 mm. The hands that turn them are off by about one degree and 8 mm.</p>
              <div className="scroll-x">
                <table className="heat num">
                  <thead>
                    <tr>
                      <th scope="col">Floor</th>
                      <th scope="col">Tables</th>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <th key={n} scope="col">
                          {n} {n === 1 ? 'turn' : 'turns'}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {TURN_KINDS.map((k) => (
                      <tr key={k}>
                        <th scope="row">{floorName(k)}</th>
                        <td>{sum.still[k].n}</td>
                        {sum.still[k].after.map((v, i) => (
                          <td key={i} className="cell" style={{ background: `color-mix(in srgb, var(--accent-primary) ${Math.round(v * 36)}%, var(--bg-elevated))` }}>
                            {Math.round(v * 100)}%
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>Smooth floors give in after two or three turns. Lawns are too rough for small errors in turning. Boards and tiles have steps, where no turn has to work, and filling the gap is the better fix.</p>
            </section>
            <ToolsTable t={q.data.tools} />
            <div className="row">
              <Button
                onClick={() =>
                  download(
                    `quarter-turn-bench-${p.t}-${p.s}.csv`,
                    new Blob([['true_gap_mm,gyro_mm,tilt_mm,right_legs', ...q.data.gauge.map((g) => `${g.gap.toFixed(4)},${g.gyro.toFixed(4)},${g.tilt.toFixed(4)},${g.side}`)].join('\n')], { type: 'text/csv' }),
                  )
                }
              >
                Save the readings as CSV
              </Button>
              <span className="hint num">
                {TABLES[p.t].name}, seed {p.s}, {(q.data.ms / 1000).toFixed(1)} s in this browser
              </span>
            </div>
          </>
        )
      ) : null}
    </article>
  );
}

function ToolsTable({ t }: { t: ToolsSummary }) {
  const mm = (v: number): string => `${v.toFixed(2)} mm`;
  const rows: [string, string, string][] = [
    ['Level, phone turned end for end', `feet within ${mm(t.level.median)}, 95% within ${mm(t.level.p95)}`, `started ${mm(t.level.start)} apart`],
    ['Level, one reading only', `feet ${mm(t.level.once)} apart`, 'the phone’s own error goes straight into the feet'],
    ['Check with four stacks of cards', `typical miss ${mm(t.cards.median)}, 95% under ${mm(t.cards.p95)}`, `scale found to ${(t.cards.scale * 100).toFixed(0)}%`],
    ['Shake, spin speed of a firm machine', `within ${t.spin.median.toFixed(1)} turns a minute, 95% within ${t.spin.p95.toFixed(1)}`, '8 seconds of shaking'],
    ['Sculpt, floors without a cut', `${t.made.stuck} of ${t.made.n} beat the table`, `furthest turn ${t.made.furthest.toFixed(1)}°, limit 45°`],
    ['Sculpt, one careless cut', `${Math.round(t.made.cutWins * 100)}% beat the table`, 'a cut is a step, and the proof needs a floor without steps'],
  ];
  return (
    <section className="page-part">
      <h2>The other tools</h2>
      <p>The level is tried on washing machines, the cards on café tables. The phone’s own tilt error is drawn at random, 0.3° each way.</p>
      <div className="scroll-x">
        <table className="log num tools-table">
          <tbody>
            {rows.map(([a, b, c]) => (
              <tr key={a}>
                <th scope="row">{a}</th>
                <td>{b}</td>
                <td className="muted">{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
