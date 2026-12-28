import { useMemo, useState } from 'react';
import type { Room } from '../core/schema';
import { cleanMark, padShells, plates, printedThickness, THINNEST, toStl, type PadSpec } from '../core/pads';
import { shimFoot } from '../core/room';
import { gapText } from '../core/units';
import { usePrefs } from '../state/prefs';
import { Button, Range, StateBox } from './kit';
import { Drawer, say } from './overlay';
import { download } from './clipboard';

const saveStl = (name: string, shells: Parameters<typeof toStl>[0]): void => download(`${name}.stl`, new Blob([toStl(shells)], { type: 'model/stl' }));

/** Section through a pad with the foot standing in it, drawn to scale. */
export function PadPicture({ pad }: { pad: PadSpec }) {
  const units = usePrefs((p) => p.units);
  const t = printedThickness(pad.gap);
  const k = 210 / (pad.foot + 7.6);
  const tall = 3.4;
  const y0 = 108;
  const inner = (pad.foot / 2 + 0.6) * k;
  const outer = inner + 3.2 * k;
  const th = t * tall * 3;
  const rim = th + 2.2 * tall * 3;
  return (
    <svg className="shim-pic" viewBox="0 0 340 128" role="img" aria-label={`A pad ${t.toFixed(1)} millimetres thick with a rim, cut through the middle`}>
      <g transform="translate(150 0)">
        <path d={`M${-inner + 3} 0H${inner - 3}V${y0 - th}H${-inner + 3}Z`} fill="#1c2b2a" />
        <path d={`M${-outer} ${y0}V${y0 - rim}H${-inner}V${y0 - th}H${inner}V${y0 - rim}H${outer}V${y0}Z`} fill="var(--accent-primary)" />
        <path d={`M-150 ${y0 + 0.5}H190`} stroke="var(--border-strong)" />
        <path d={`M${outer + 12} ${y0}h16M${outer + 12} ${y0 - th}h16M${outer + 20} ${y0}V${y0 - th}`} stroke="var(--text-primary)" fill="none" />
        <text x={outer + 32} y={y0 - th / 2 + 5} className="axis strong">
          {gapText(t, units, units === 'mm' ? 1 : 3)}
        </text>
      </g>
    </svg>
  );
}

/** One pad for one leg. */
export function OnePad({ gap, mark }: { gap: number; mark: string }) {
  const [foot, setFoot] = useState(30);
  const thin = gap < THINNEST - 0.05;
  if (thin) return <p className="muted">This gap is thinner than a printer can lay down. Folded paper does it better.</p>;
  return (
    <div className="fix-body">
      <PadPicture pad={{ gap, foot, mark }} />
      <Range label="Width of the foot" min={14} max={60} step={1} value={foot} text={`${foot} mm`} onChange={setFoot} />
      <Button
        wide
        onClick={() => {
          saveStl(`foot-pad-${cleanMark(mark) || 'one'}`, padShells({ gap, foot, mark }));
          say('Pad saved as an STL file for a 3D printer.');
        }}
      >
        Save this pad
      </Button>
    </div>
  );
}

/** A pad for every table in the room that needs one, laid out on printer beds. */
export function PadsDrawer({ room, onClose }: { room: Room; onClose: () => void }) {
  const [foot, setFoot] = useState(30);
  const need = useMemo(() => room.tables.flatMap((t) => (t.gap !== null && (t.status === 'rocks' || t.status === 'shimmed') ? [{ t, foot: t.shim?.foot ?? shimFoot(room, t), gap: t.shim?.mm ?? t.gap }] : [])), [room]);
  const pads = need.filter((n) => n.gap >= THINNEST - 0.05).map((n) => ({ gap: n.gap, foot, mark: `${n.t.label}${n.foot}` }));
  const beds = useMemo(() => plates(pads), [JSON.stringify(pads)]); // eslint-disable-line react-hooks/exhaustive-deps
  const slug = room.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'room';
  return (
    <Drawer title="Foot pads" onClose={onClose}>
      {need.length ? (
        <>
          <section className="block">
            <p>One pad for each table that rocks, as thick as its gap. The table number and the leg stand on the tab.</p>
            {pads[0] ? <PadPicture pad={pads[0]} /> : null}
            <Range label="Width of the feet" min={14} max={60} step={1} value={foot} text={`${foot} mm`} onChange={setFoot} />
            {beds.map((b, i) => (
              <Button
                key={i}
                main={i === 0}
                wide
                onClick={() => {
                  saveStl(`${slug}-pads${beds.length > 1 ? `-${i + 1}` : ''}`, b);
                  say('Pads saved as an STL file for a 3D printer.');
                }}
              >
                {beds.length > 1 ? `Save plate ${i + 1} of ${beds.length}` : `Save ${pads.length} ${pads.length === 1 ? 'pad' : 'pads'}`}
              </Button>
            ))}
            <p className="hint">Prints flat, without supports, in 0.2 mm layers. Fits a 21 cm bed.</p>
          </section>
          <section className="block">
            <h3>Pads</h3>
            <dl className="rows num">
              {need.map((n) => (
                <div key={n.t.id}>
                  <dt>
                    Table {n.t.label}, leg {n.foot}
                  </dt>
                  <dd>{n.gap < THINNEST - 0.05 ? 'use folded paper' : `${printedThickness(n.gap).toFixed(1)} mm`}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      ) : (
        <StateBox title="No pads needed yet">{room.tables.some((t) => t.status === 'new') ? 'Rock the tables first. Each one with a gap gets a pad here.' : 'Every table in this room stands.'}</StateBox>
      )}
    </Drawer>
  );
}
