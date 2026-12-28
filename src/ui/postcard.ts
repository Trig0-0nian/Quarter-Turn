import type { Stage } from '../scene/Stage';
import type { Telemetry } from '../state/sim';
import { floorName } from '../core/floor';
import { TABLES } from '../core/table';
import { degrees, gapText, type Units } from '../core/units';
import { download } from './clipboard';

/** A 1600 by 900 picture of the table as it stands, with its numbers. */
export async function drawPostcard(stage: Stage, t: Telemetry, units: Units): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const W = 1600;
  const H = 900;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  const css = getComputedStyle(document.documentElement);
  const col = (n: string): string => css.getPropertyValue(n).trim();
  g.fillStyle = col('--bg-canvas');
  g.fillRect(0, 0, W, H);
  g.drawImage(stage.snapshot(W, H, { x: 0.17, y: 0 }), 0, 0);
  g.textBaseline = 'alphabetic';
  g.fillStyle = t.still ? col('--accent-primary') : col('--status-rock');
  g.font = '820 124px "Hepta Slab Variable", Georgia, serif';
  g.fillText(t.still ? 'Still.' : `${gapText(t.gap, units)} ${units}`, 72, 220);
  g.fillStyle = col('--text-primary');
  g.font = '500 32px "Public Sans Variable", sans-serif';
  const lines = [
    t.still ? 'All four legs are down.' : `Leg ${t.lifted ?? ''} is in the air.`,
    `${TABLES[t.kind].name}, ${floorName(t.floor).toLowerCase()} no. ${t.seed}`,
    `Turned ${Math.round(degrees(t.pose.a))}°`,
  ];
  lines.forEach((l, i) => g.fillText(l, 76, 290 + i * 46));
  g.font = '800 30px "Hepta Slab Variable", Georgia, serif';
  g.fillText('Quarter Turn', 76, H - 66);
  return c;
}

async function png(stage: Stage, t: Telemetry, units: Units): Promise<Blob | null> {
  const c = await drawPostcard(stage, t, units);
  return new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
}
const fileName = (t: Telemetry): string => `quarter-turn-${t.floor}-${t.seed}.png`;

export async function savePostcard(stage: Stage, t: Telemetry, units: Units): Promise<void> {
  const blob = await png(stage, t, units);
  if (blob) download(fileName(t), blob);
}

/** Can this device hand a picture straight to another app? Mostly phones can. */
export function canSharePictures(): boolean {
  try {
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** Open the share sheet with the picture and a link. False if it had to be saved instead. */
export async function sharePostcard(stage: Stage, t: Telemetry, units: Units, url: string): Promise<boolean> {
  const blob = await png(stage, t, units);
  if (!blob) return false;
  try {
    await navigator.share({ files: [new File([blob], fileName(t), { type: 'image/png' })], text: url });
    return true;
  } catch (e) {
    // Closing the sheet is a choice, not a failure.
    if (e instanceof DOMException && e.name === 'AbortError') return true;
    download(fileName(t), blob);
    return false;
  }
}
