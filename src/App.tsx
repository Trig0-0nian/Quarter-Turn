import { lazy, Suspense, useEffect } from 'react';
import TableView from './views/TableView';
import { applyTheme, usePrefs } from './state/prefs';
import { go, href, useLocation, type Route } from './state/router';
import { Button, Icon, Mark, Skeleton } from './ui/kit';
import { Drawer, Palette, Toasts, useCommands, useOverlay } from './ui/overlay';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Settings } from './ui/Settings';
import { wakeAudio } from './audio/knock';
import { blend } from './state/transition';

const SculptView = lazy(() => import('./views/SculptView'));
const GuestView = lazy(() => import('./views/GuestView'));
const PhoneView = lazy(() => import('./views/PhoneView'));
const RoomView = lazy(() => import('./views/RoomView'));
const BlindView = lazy(() => import('./views/BlindView'));
const NotesView = lazy(() => import('./views/NotesView'));
const BenchView = lazy(() => import('./views/BenchView'));

const NAV: readonly { route: Route; label: string }[] = [
  { route: 'table', label: 'Table' },
  { route: 'sculpt', label: 'Sculpt' },
  { route: 'phone', label: 'Phone' },
  { route: 'room', label: 'Room' },
  { route: 'blind', label: 'Blind turn' },
];
const TITLES: Record<Route, string> = {
  table: 'Quarter Turn',
  sculpt: 'Sculpt, Quarter Turn',
  phone: 'Phone, Quarter Turn',
  guest: 'Table service, Quarter Turn',
  room: 'Room, Quarter Turn',
  blind: 'Blind turn, Quarter Turn',
  notes: 'Notes & Proofs, Quarter Turn',
  bench: 'Bench test, Quarter Turn',
};
export const REPO_URL = import.meta.env.VITE_REPO_URL ?? '';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function App() {
  const loc = useLocation();
  const prefs = usePrefs();
  const { palette, help, open } = useOverlay();

  useEffect(() => {
    applyTheme(prefs.theme);
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    const f = (): void => void applyTheme(usePrefs.getState().theme);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [prefs.theme]);
  useEffect(() => {
    document.title = TITLES[loc.route];
    if (!loc.section) window.scrollTo(0, 0);
  }, [loc.route, loc.section]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const s = useOverlay.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.open('palette', !s.palette);
        return;
      }
      const typing = (e.target as HTMLElement).closest('input,select,textarea');
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') s.open('help', !s.help);
      else if (/^[1-5]$/.test(e.key) && !s.palette && !s.help) go(NAV[Number(e.key) - 1].route);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const dark = document.documentElement.dataset.theme === 'dark';
  const flip = (): void =>
    blend('theme', () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      prefs.set({ theme });
    });
  useCommands('app', [
    ...NAV.map((n, i) => ({ id: `go-${n.route}`, label: `Go to ${n.label}`, hint: String(i + 1), run: () => go(n.route) })),
    { id: 'go-notes', label: 'Open Notes & Proofs', words: 'theory method math', run: () => go('notes') },
    { id: 'go-bench', label: 'Open the bench test', words: 'accuracy benchmark monte carlo', run: () => go('bench') },
    { id: 'theme', label: 'Switch light and dark', words: 'theme colour color', run: flip },
    {
      id: 'units',
      label: prefs.units === 'mm' ? 'Show inches' : 'Show millimetres',
      words: 'units metric imperial',
      run: () => prefs.set({ units: prefs.units === 'mm' ? 'in' : 'mm' }),
    },
    { id: 'sound', label: prefs.sound ? 'Turn sound off' : 'Turn sound on', words: 'mute audio', run: () => prefs.set({ sound: !prefs.sound }) },
    { id: 'help', label: 'Settings and shortcuts', hint: '?', run: () => open('help', true) },
  ]);

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Skip to the table
      </a>
      <header className="bar">
        <a className="brand" href={href('table')} aria-label="Quarter Turn, home">
          <Mark />
          <span>Quarter Turn</span>
        </a>
        {loc.route === 'guest' ? null : (
          <nav className="nav" aria-label="Main">
            {NAV.map((n) => (
              <a key={n.route} href={href(n.route)} aria-current={loc.route === n.route ? 'page' : undefined}>
                {n.label}
              </a>
            ))}
          </nav>
        )}
        <div className="bar-end" hidden={loc.route === 'guest'}>
          <Button small className="hide-small" onClick={() => open('palette', true)} aria-label="Open commands">
            Commands <span className="kbd">{isMac ? '⌘' : 'Ctrl'} K</span>
          </Button>
          <Button
            icon
            small
            quiet
            aria-label={prefs.sound ? 'Turn sound off' : 'Turn sound on'}
            aria-pressed={prefs.sound}
            onClick={() => {
              wakeAudio();
              prefs.set({ sound: !prefs.sound });
            }}
          >
            {Icon.sound(prefs.sound)}
          </Button>
          <Button icon small quiet aria-label={dark ? 'Use light colours' : 'Use dark colours'} onClick={flip}>
            {Icon.half}
          </Button>
        </div>
      </header>
      <main id="main" tabIndex={-1} style={{ outline: 'none', flex: 1, display: 'flex', flexDirection: 'column' }}>
        <ErrorBoundary what={TITLES[loc.route].split(',')[0]} resetKey={loc.route}>
          <Suspense
            fallback={
              <div style={{ padding: 24, display: 'grid', gap: 16 }} aria-busy="true" aria-label="Loading">
                <Skeleton h={48} w="40%" />
                <Skeleton h={320} />
              </div>
            }
          >
            {loc.route === 'table' ? <TableView /> : null}
            {loc.route === 'sculpt' ? <SculptView /> : null}
            {loc.route === 'guest' ? <GuestView /> : null}
            {loc.route === 'phone' ? <PhoneView /> : null}
            {loc.route === 'room' ? <RoomView /> : null}
            {loc.route === 'blind' ? <BlindView /> : null}
            {loc.route === 'notes' ? <NotesView /> : null}
            {loc.route === 'bench' ? <BenchView /> : null}
          </Suspense>
        </ErrorBoundary>
      </main>
      <footer className="foot">
        <strong>Quarter Turn</strong>
        <span>MIT License</span>
        <nav aria-label="More">
          <a href={href('notes')}>Notes &amp; Proofs</a>
          {REPO_URL ? <a href={REPO_URL}>Repo</a> : <a href={href('notes', undefined, 'source')}>Repo</a>}
          <a href={href('table', { t: 'cafe', f: 'terrace', s: 11 })}>Demo</a>
        </nav>
        <span className="note">Practice floors and rooms are made up. Do not use this for ladders or anything people stand on.</span>
      </footer>
      <Toasts />
      {palette ? <Palette /> : null}
      {help ? (
        <Drawer title="Settings" onClose={() => open('help', false)}>
          <Settings />
        </Drawer>
      ) : null}
    </>
  );
}
