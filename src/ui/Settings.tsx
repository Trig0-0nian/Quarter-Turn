import { usePrefs } from '../state/prefs';
import { storageIsPersistent } from '../state/storage';
import { Check, Segmented } from './kit';

const KEYS: readonly [string, string][] = [
  ['Ctrl or ⌘ K', 'Commands'],
  ['1 to 5', 'Table, Sculpt, Phone, Room, Blind turn'],
  ['Space', 'Rock the table'],
  ['← →', 'Turn 2°, with Shift 10°'],
  ['W A S D', 'Slide the table'],
  ['F', 'Find the still spot'],
  ['N', 'Jump to the nearest still spot'],
  ['L', 'Still lines on the floor'],
  ['M', 'Slow motion'],
  ['T', 'Tune the table by ear'],
  ['R L C', 'In Sculpt: raise, lower, cut'],
  ['Ctrl or ⌘ Z', 'Undo in Sculpt and Room'],
  ['I', 'Show or hide the details'],
  ['?', 'This list'],
];

export function Settings() {
  const p = usePrefs();
  return (
    <>
      <section className="block">
        <h3>Units</h3>
        <Segmented
          label="Units"
          value={p.units}
          onChange={(units) => p.set({ units })}
          options={[
            { id: 'mm', label: 'Millimetres' },
            { id: 'in', label: 'Inches' },
          ]}
        />
        <h3>Colours</h3>
        <Segmented
          label="Colours"
          value={p.theme}
          onChange={(theme) => p.set({ theme })}
          options={[
            { id: 'auto', label: 'Follow device' },
            { id: 'light', label: 'Light' },
            { id: 'dark', label: 'Dark' },
          ]}
        />
        <Check label="Sound when a leg lands" checked={p.sound} onChange={(sound) => p.set({ sound })} />
        <p className="hint">{storageIsPersistent() ? 'Settings and rooms are kept on this device.' : 'This browser blocks storage, so settings and rooms last until you close the page.'}</p>
      </section>
      <section className="block">
        <h3>Keys</h3>
        <dl className="rows">
          {KEYS.map(([k, v]) => (
            <div key={k}>
              <dt>{v}</dt>
              <dd>
                <span className="kbd">{k}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
