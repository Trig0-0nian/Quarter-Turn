/** Prints the numbers quoted in the notes. Run with: npm run bench */
import { benchTools } from '../src/core/benchTools';
import { runBench, summarise, TURN_KINDS } from '../src/core/bench';
import type { TableKind } from '../src/core/table';

const floors = Number(process.argv[2] ?? 1200);
for (const table of ['cafe', 'bistro', 'dining', 'washer'] as TableKind[]) {
  const it = runBench({ seed: 2026, floors, table });
  let step = it.next();
  while (!step.done) step = it.next();
  const s = summarise(step.value);
  console.log(`\n${table}: ${s.n} rocking tables, ${(step.value.ms / 1000).toFixed(1)} s`);
  console.log(`  gyro method  median error ${s.gyroMedian.toFixed(3)} mm, 95% under ${s.gyro95.toFixed(2)} mm, right diagonal ${(s.sideRight * 100).toFixed(1)}%`);
  console.log(`  tilt method  median error ${s.tiltMedian.toFixed(3)} mm, 95% under ${s.tilt95.toFixed(2)} mm`);
  for (const k of TURN_KINDS) console.log(`  ${k.padEnd(8)} n=${String(s.still[k].n).padEnd(4)} still after 1..5 turns: ${s.still[k].after.map((v) => `${(v * 100).toFixed(0)}%`).join('  ')}`);
}

const t = benchTools(2026, Math.min(900, floors));
console.log('\nthe other tools');
console.log(`  level, two readings   feet within ${t.level.median.toFixed(2)} mm (median), 95% within ${t.level.p95.toFixed(2)} mm, started ${t.level.start.toFixed(2)} mm apart`);
console.log(`  level, one reading    feet ${t.level.once.toFixed(2)} mm apart (median)`);
console.log(`  bank cards            typical miss ${t.cards.median.toFixed(2)} mm, 95% under ${t.cards.p95.toFixed(2)} mm, scale to ${(t.cards.scale * 100).toFixed(1)}%`);
console.log(`  spin speed            within ${t.spin.median.toFixed(2)} turns a minute, 95% within ${t.spin.p95.toFixed(2)}`);
console.log(`  sculpted floors       ${t.made.stuck} of ${t.made.n} without a still spot, furthest turn ${t.made.furthest.toFixed(2)} degrees`);
console.log(`  one careless cut      beats the table ${(t.made.cutWins * 100).toFixed(0)}% of the time`);
