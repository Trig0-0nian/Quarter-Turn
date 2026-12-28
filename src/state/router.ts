import { useSyncExternalStore } from 'react';
import { blend } from './transition';

/** Hash routes, so the build runs from any folder, any static host, or a file on disk. */
export const ROUTES = ['table', 'sculpt', 'phone', 'room', 'blind', 'guest', 'notes', 'bench'] as const;
export type Route = (typeof ROUTES)[number];

export interface Location {
  route: Route;
  params: Record<string, string>;
  section: string;
  raw: string;
}

const LINKS: Record<Route, string> = { table: '/', sculpt: '/sculpt', phone: '/phone', room: '/room', blind: '/blind', guest: '/guest', notes: '/notes', bench: '/bench' };

export function parseHash(hash: string): Location {
  const body = hash.replace(/^#\/?/, '');
  const [path, query = ''] = body.split('?');
  const [name = '', section = ''] = path.split('/');
  const route = (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'table';
  const params: Record<string, string> = {};
  new URLSearchParams(query).forEach((v, k) => {
    params[k] = v;
  });
  return { route, params, section, raw: hash };
}

export function href(route: Route, params?: Record<string, string | number | undefined>, section?: string): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== '') q.set(k, String(v));
  const s = q.toString();
  return `#${LINKS[route]}${section ? `/${section}` : ''}${s ? `?${s}` : ''}`;
}

export function go(route: Route, params?: Record<string, string | number | undefined>, section?: string): void {
  window.location.hash = href(route, params, section);
}

/** Change the address without adding a step to the back button. */
export function replaceUrl(route: Route, params: Record<string, string | number | undefined>): void {
  const next = href(route, params);
  if (next === window.location.hash) return;
  history.replaceState(null, '', next);
  current = parseHash(next);
}

let current: Location = parseHash(typeof window === 'undefined' ? '' : window.location.hash);
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const next = parseHash(window.location.hash);
    const move = (): void => {
      current = next;
      listeners.forEach((l) => l());
    };
    if (next.route === current.route) move();
    else blend('page', move);
  });
}

export const useLocation = (): Location =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );

export const readLocation = (): Location => current;

export const absolute = (hash: string): string => `${window.location.href.split('#')[0]}${hash}`;
