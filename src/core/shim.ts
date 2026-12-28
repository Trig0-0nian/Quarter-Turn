/** What to slide under a foot, built from things people already have. Thickness in millimetres. */
export type ItemKind = 'coin' | 'card' | 'mat' | 'paper' | 'custom';

export interface ShimItem {
  id: string;
  name: string;
  kind: ItemKind;
  mm: number;
}

export type PocketId = 'none' | 'euro' | 'us' | 'uk';

export const PAPER_MM = 0.1;

const CARD: ShimItem = { id: 'card', name: 'bank card', kind: 'card', mm: 0.76 };
const MAT: ShimItem = { id: 'mat', name: 'beer mat', kind: 'mat', mm: 1.4 };

export const POCKETS: Record<PocketId, { name: string; items: ShimItem[] }> = {
  none: { name: 'Paper, card, beer mat', items: [CARD, MAT] },
  euro: {
    name: 'Euro coins',
    items: [
      CARD,
      { id: 'e10', name: '10 cent coin', kind: 'coin', mm: 1.93 },
      { id: 'e20', name: '20 cent coin', kind: 'coin', mm: 2.14 },
      { id: 'e50', name: '50 cent coin', kind: 'coin', mm: 2.38 },
      { id: 'e200', name: '2 euro coin', kind: 'coin', mm: 2.2 },
    ],
  },
  us: {
    name: 'US coins',
    items: [
      CARD,
      { id: 'dime', name: 'dime', kind: 'coin', mm: 1.35 },
      { id: 'penny', name: 'penny', kind: 'coin', mm: 1.52 },
      { id: 'quarter', name: 'quarter', kind: 'coin', mm: 1.75 },
      { id: 'nickel', name: 'nickel', kind: 'coin', mm: 1.95 },
    ],
  },
  uk: {
    name: 'UK coins',
    items: [
      CARD,
      { id: 'p1', name: '1p coin', kind: 'coin', mm: 1.65 },
      { id: 'p10', name: '10p coin', kind: 'coin', mm: 1.85 },
      { id: 'p2', name: '2p coin', kind: 'coin', mm: 2.03 },
    ],
  },
};

export interface Recipe {
  pieces: { item: ShimItem; count: number }[];
  /** Times a sheet is folded in half, or null when no paper is used. */
  folds: number | null;
  mm: number;
  /** Built minus wanted. */
  error: number;
}

export const paperMm = (folds: number): number => PAPER_MM * 2 ** folds;

/** Best few stacks for a gap. Exhaustive, because the search is tiny. */
export function shimRecipes(gap: number, items: readonly ShimItem[], limit = 3): Recipe[] {
  if (gap <= 0) return [];
  const usable = items.filter((i) => i.mm > 0 && i.mm <= gap + 0.25);
  const found: { r: Recipe; cost: number; key: string }[] = [];
  const counts = new Array<number>(usable.length).fill(0);
  const maxPieces = gap > 9 ? 7 : 4;
  const visit = (at: number, used: number, mm: number): void => {
    if (at === usable.length) {
      for (let f = -1; f <= 5; f++) {
        const paper = f < 0 ? 0 : paperMm(f);
        const total = mm + paper;
        const n = used + (f < 0 ? 0 : 1);
        if (!n) continue;
        const error = total - gap;
        const cost = Math.abs(error) * (error < 0 ? 1.2 : 1) + 0.07 * (n - 1) + (f >= 5 ? 0.16 : f === 4 ? 0.05 : 0);
        const pieces = usable.map((item, i) => ({ item, count: counts[i] })).filter((p) => p.count > 0);
        found.push({ r: { pieces, folds: f < 0 ? null : f, mm: total, error }, cost, key: pieces.map((p) => p.item.id + p.count).join('+') });
      }
      return;
    }
    for (let c = 0; used + c <= maxPieces && mm + c * usable[at].mm <= gap + 0.25; c++) {
      counts[at] = c;
      visit(at + 1, used + c, mm + c * usable[at].mm);
    }
    counts[at] = 0;
  };
  visit(0, 0, 0);
  found.sort((a, b) => a.cost - b.cost);
  const out: Recipe[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    out.push(f.r);
    if (out.length === limit) break;
  }
  return out;
}

const WORDS = ['', 'once', 'twice', 'three times', 'four times', 'five times'];

export function describeRecipe(r: Recipe): string {
  const parts = r.pieces.map((p) => (p.count === 1 ? `1 ${p.item.name}` : `${p.count} ${p.item.name}s`));
  if (r.folds !== null) parts.push(r.folds === 0 ? '1 sheet of paper' : `a sheet of paper folded ${WORDS[r.folds]}`);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export interface Thread {
  id: string;
  name: string;
  /** Rise per full turn, millimetres. */
  pitch: number;
}

export const THREADS: readonly Thread[] = [
  { id: 'm6', name: 'M6 thread', pitch: 1.0 },
  { id: 'm8', name: 'M8 thread', pitch: 1.25 },
  { id: 'm10', name: 'M10 thread', pitch: 1.5 },
  { id: 'q20', name: '¼ inch, 20 per inch', pitch: 1.27 },
  { id: 't16', name: '⅜ inch, 16 per inch', pitch: 1.5875 },
];

/** Turns of a screw foot to the nearest eighth, as text such as "1 3/8". */
export function screwTurns(gap: number, pitch: number): { turns: number; label: string } {
  const eighths = Math.max(0, Math.round((gap / pitch) * 8));
  const whole = Math.floor(eighths / 8);
  const rest = eighths % 8;
  const frac = ['', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'][rest];
  return { turns: eighths / 8, label: whole && frac ? `${whole} ${frac}` : frac || String(whole) };
}
