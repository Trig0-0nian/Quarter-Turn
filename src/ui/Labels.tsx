import { useEffect, useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import type { Room } from '../core/schema';
import { absolute, href } from '../state/router';
import { LinkChannel, newSecret } from '../link/channel';
import { Button } from './kit';
import { Drawer } from './overlay';

const linkFor = (room: Room, key: string, table: string): string => absolute(href('guest', { k: key, n: table, t: room.tables.find((t) => t.label === table)?.kind, r: room.name }));
const localOnly = (): boolean => ['localhost', '127.0.0.1', '[::1]', ''].includes(window.location.hostname) || window.location.protocol === 'file:';

/** Listens for guests while the room is on screen. Returns whether it is listening. */
export function useFrontDesk(room: Room, onReport: (table: string) => void): boolean {
  const report = useRef(onReport);
  report.current = onReport;
  const heard = useRef(new Map<string, number>());
  useEffect(() => {
    if (!room.key) return;
    const c = new LinkChannel(
      room.key,
      'screen',
      (m) => {
        if (m.type !== 'guest') return;
        c.send({ type: 'heard', table: m.table });
        // A guest's phone repeats itself until it is answered. Count that once.
        const last = heard.current.get(m.table) ?? 0;
        heard.current.set(m.table, Date.now());
        if (Date.now() - last > 15000) report.current(m.table);
      },
      () => undefined,
    );
    return () => c.close();
  }, [room.key]);
  return !!room.key;
}

function Code({ text, name }: { text: string; name: string }) {
  return <div className="qr" role="img" aria-label={name} dangerouslySetInnerHTML={{ __html: renderSVG(text, { border: 1, ecc: 'M', whiteColor: '#ffffff', blackColor: '#12201d' }) }} />;
}

export function LabelsDrawer({ room, onKey, onClose }: { room: Room; onKey: (key: string) => void; onClose: () => void }) {
  const [print, setPrint] = useState(false);
  const { key } = room;
  const first = room.tables[0]?.label ?? '1';
  useEffect(() => {
    if (!print) return;
    document.body.dataset.print = 'labels';
    const id = window.setTimeout(() => {
      window.print();
      setPrint(false);
    }, 60);
    return () => {
      window.clearTimeout(id);
      delete document.body.dataset.print;
    };
  }, [print]);
  return (
    <Drawer title="Table labels" onClose={onClose}>
      {!key ? (
        <section className="block">
          <p>Put a small code on each table. A guest whose table rocks scans it and taps once. The table lights up here.</p>
          <Button main wide onClick={() => onKey(newSecret())}>
            Make the labels
          </Button>
          <p className="hint">Messages are encrypted. The key is in the codes and on this device, nowhere else.</p>
        </section>
      ) : (
        <>
          <section className="block">
            <div className="label-card">
              <Code text={linkFor(room, key, first)} name={`Code for table ${first}`} />
              <div>
                <p className="label-big">Table {first}</p>
                <p>Does it rock? Scan this.</p>
              </div>
            </div>
            <Button main wide onClick={() => setPrint(true)}>
              Print {room.tables.length} labels
            </Button>
            <a className="btn wide" href={linkFor(room, key, first)} target="_blank" rel="noreferrer">
              See what a guest sees
            </a>
            {localOnly() ? <p className="hint">This copy runs on this computer only. The guest page opens here in a second tab, but a phone needs the published version.</p> : null}
          </section>
          <section className="block">
            <h3>New codes</h3>
            <p className="muted">Old labels stop working when you change the codes.</p>
            <Button small onClick={() => onKey(newSecret())}>
              Change the codes
            </Button>
          </section>
        </>
      )}
    </Drawer>
  );
}

/** Only ever seen by a printer. */
export function LabelSheet({ room }: { room: Room }) {
  const { key } = room;
  if (!key) return null;
  return (
    <section className="sheet labels" aria-hidden="true">
      {room.tables.map((t) => (
        <div key={t.id} className="label-card">
          <Code text={linkFor(room, key, t.label)} name="" />
          <div>
            <p className="label-big">Table {t.label}</p>
            <p>Does it rock? Scan this.</p>
          </div>
        </div>
      ))}
    </section>
  );
}
