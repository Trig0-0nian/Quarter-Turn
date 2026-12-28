import type { Recipe } from '../core/shim';
import { paperMm } from '../core/shim';
import { gapText, type Units } from '../core/units';

interface Layer {
  mm: number;
  width: number;
  fill: string;
  edge: string;
  round: number;
  lines: number;
}

function layers(r: Recipe): Layer[] {
  const out: Layer[] = [];
  for (const p of r.pieces) {
    for (let i = 0; i < p.count; i++) {
      const k = p.item.kind;
      if (k === 'coin') out.push({ mm: p.item.mm, width: 86, fill: '#b98a4a', edge: '#6f4d20', round: 1.5, lines: 0 });
      else if (k === 'card') out.push({ mm: p.item.mm, width: 188, fill: '#3b68b8', edge: '#1f3f7a', round: 2, lines: 0 });
      else if (k === 'mat') out.push({ mm: p.item.mm, width: 160, fill: '#cfae78', edge: '#86663a', round: 1, lines: 0 });
      else out.push({ mm: p.item.mm, width: 120, fill: '#93a19a', edge: '#4c5a54', round: 1, lines: 0 });
    }
  }
  if (r.folds !== null) out.push({ mm: paperMm(r.folds), width: 150 - r.folds * 14, fill: '#fbfcf8', edge: '#7b857f', round: 0.6, lines: 2 ** r.folds });
  return out;
}

/** Side view of the foot, the stack and the floor, all at the same scale. */
export function ShimPicture({ recipe, gap, units }: { recipe: Recipe; gap: number; units: Units }) {
  const k = Math.min(26, 76 / Math.max(gap, recipe.mm, 0.4));
  const floor = 128;
  let y = floor;
  const rows = layers(recipe).map((l) => {
    const h = Math.max(1.4, l.mm * k);
    y -= h;
    return { ...l, y, h };
  });
  const top = floor - gap * k;
  return (
    <svg className="shim-pic" viewBox="0 0 330 150" role="img" aria-label={`A stack ${gapText(recipe.mm, units, 2)} ${units} thick in a gap of ${gapText(gap, units, 2)} ${units}`}>
      <rect x="0" y={floor} width="330" height="22" fill="var(--stage-floor)" />
      <line x1="0" x2="330" y1={floor} y2={floor} stroke="var(--text-primary)" strokeWidth="1.4" />
      {rows.map((l, i) => (
        <g key={i}>
          <rect x={150 - l.width / 2 + (i % 2) * 7} y={l.y} width={l.width} height={l.h} rx={Math.min(l.round, l.h / 2)} fill={l.fill} stroke={l.edge} strokeWidth="0.9" />
          {l.lines > 1
            ? Array.from({ length: Math.min(l.lines, 16) - 1 }, (_, n) => {
                const yy = l.y + ((n + 1) * l.h) / Math.min(l.lines, 16);
                return <line key={n} x1={150 - l.width / 2 + (i % 2) * 7} x2={150 + l.width / 2 + (i % 2) * 7 - 3} y1={yy} y2={yy} stroke={l.edge} strokeWidth="0.35" />;
              })
            : null}
        </g>
      ))}
      <g transform={`translate(150 ${Math.min(top, y)})`}>
        <path d="M-20 0h40l-3-9h-34z" fill="#101413" />
        <path d="M-15-9h30L20-150h-40z" fill="#1c2b2a" />
      </g>
      <g stroke="var(--status-rock)" strokeWidth="1.3" fill="none">
        <path d={`M262 ${floor}V${top}M256 ${floor}h12M256 ${top}h12`} />
      </g>
      <text x="274" y={(floor + top) / 2 + 4} fill="var(--status-rock)" fontSize="13" fontWeight="700">
        {gapText(gap, units, units === 'mm' ? 1 : 2)} {units}
      </text>
    </svg>
  );
}
