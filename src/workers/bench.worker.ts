import { runBench, type BenchResult, type BenchSettings } from '../core/bench';
import { benchTools, type ToolsSummary } from '../core/benchTools';

export type BenchMessage = { type: 'progress'; done: number; total: number } | { type: 'done'; result: BenchResult; tools: ToolsSummary } | { type: 'error'; message: string };

const post = (m: BenchMessage): void => (self as unknown as { postMessage: (m: BenchMessage) => void }).postMessage(m);

self.onmessage = (e: MessageEvent<BenchSettings>) => {
  try {
    const it = runBench(e.data);
    let step = it.next();
    while (!step.done) {
      post({ type: 'progress', ...step.value });
      step = it.next();
    }
    post({ type: 'done', result: step.value, tools: benchTools(e.data.seed, Math.min(900, e.data.floors)) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : 'Unknown problem' });
  }
};
