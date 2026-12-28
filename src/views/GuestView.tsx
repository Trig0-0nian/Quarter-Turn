import { useEffect, useMemo, useRef, useState } from 'react';
import { guestUrlSchema } from '../core/schema';
import { isSquare, TABLES } from '../core/table';
import { useLocation } from '../state/router';
import { useOnline } from '../state/useSim';
import { LinkChannel } from '../link/channel';
import { Button, StateBox } from '../ui/kit';
import { buzz } from '../audio/knock';

type Sent = 'ready' | 'sending' | 'heard' | 'silent';

/** What a guest sees after scanning the label on a table. One button, and what to do meanwhile. */
export default function GuestView() {
  const loc = useLocation();
  const p = useMemo(() => guestUrlSchema.parse(loc.params), [loc.params]);
  const [sent, setSent] = useState<Sent>('ready');
  const online = useOnline();
  const channel = useRef<LinkChannel | null>(null);
  const timer = useRef(0);
  const table = p.n ?? '';

  useEffect(() => {
    if (!p.k || !table) return;
    const c = new LinkChannel(
      p.k,
      'phone',
      (m) => {
        if (m.type === 'heard' && m.table === table) {
          window.clearInterval(timer.current);
          setSent('heard');
          buzz([18, 40, 18]);
        }
      },
      () => undefined,
    );
    channel.current = c;
    return () => {
      window.clearInterval(timer.current);
      c.close();
    };
  }, [p.k, table]);

  const tell = (): void => {
    setSent('sending');
    let n = 0;
    const once = (): void => {
      if (n++ >= 6) {
        window.clearInterval(timer.current);
        setSent('silent');
        return;
      }
      channel.current?.send({ type: 'guest', table });
    };
    once();
    window.clearInterval(timer.current);
    timer.current = window.setInterval(once, 1500);
  };

  if (!p.k || !table) {
    return (
      <div className="guest">
        <StateBox bad title="This label is not complete">
          Scan the code on the table again, or tell someone who works here.
        </StateBox>
      </div>
    );
  }
  return (
    <div className="guest">
      <h1>Table {table}</h1>
      {p.r ? <p className="muted">{p.r}</p> : null}
      {sent === 'heard' ? (
        <div className="flow" role="status">
          <p className="flow-big still-text">Thank you.</p>
          <p>The people who work here can see that table {table} rocks.</p>
        </div>
      ) : (
        <>
          <Button main big onClick={tell} disabled={sent === 'sending'}>
            {sent === 'sending' ? 'Telling them' : 'This table rocks'}
          </Button>
          {sent === 'silent' ? (
            <StateBox bad title="Nobody has answered" action={<Button onClick={tell}>Send it again</Button>}>
              {online ? 'The screen behind the bar may be closed. Please tell someone here.' : 'Your phone has no internet right now. Please tell someone here.'}
            </StateBox>
          ) : null}
        </>
      )}
      <div className="guest-tip">
        <svg viewBox="-60 -60 120 120" width="120" height="120" aria-hidden="true">
          <rect x="-24" y="-24" width="48" height="48" rx="4" fill="none" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="3 3" />
          <g className="guest-turn">
            <rect x="-24" y="-24" width="48" height="48" rx="4" fill="var(--accent-wash)" stroke="var(--accent-primary)" strokeWidth="2" />
          </g>
          <path d="M0 -46A46 46 0 0 1 32.5 -32.5" fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" />
        </svg>
        <p>
          <strong>{sent === 'heard' ? 'While you wait.' : 'Try this first.'}</strong> Hold your drinks and turn the table a little. It stops rocking before {isSquare(TABLES[p.t]) ? 'an eighth' : 'a quarter'} of a turn, one way or the other.
        </p>
      </div>
    </div>
  );
}
