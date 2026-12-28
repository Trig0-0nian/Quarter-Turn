import { create } from 'zustand';
import { prefsSchema, type Prefs } from '../core/schema';
import { POCKETS, type ShimItem } from '../core/shim';
import { load, save } from './storage';

const KEY = 'qt.prefs.v1';
const DEFAULTS: Prefs = prefsSchema.parse({});

interface PrefsStore extends Prefs {
  set: (p: Partial<Prefs>) => void;
}

const pick = (s: Prefs): Prefs => ({
  theme: s.theme,
  units: s.units,
  sound: s.sound,
  pocket: s.pocket,
  thread: s.thread,
  custom: s.custom,
  exaggeration: s.exaggeration,
  panel: s.panel,
  speak: s.speak,
  tongue: s.tongue,
  top: s.top,
  drink: s.drink,
});

export const usePrefs = create<PrefsStore>((set, get) => ({
  ...load(KEY, prefsSchema, DEFAULTS),
  set: (p) => {
    set(p);
    save(KEY, pick(get()));
  },
}));

export function pocketItems(p: Pick<Prefs, 'pocket' | 'custom'>): ShimItem[] {
  return [...POCKETS[p.pocket].items, ...p.custom];
}

/** Apply light or dark to the document. */
export function applyTheme(theme: Prefs['theme']): 'light' | 'dark' {
  const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim());
  return dark ? 'dark' : 'light';
}
