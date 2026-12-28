import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { roomListSchema, roomSchema, type Room } from '../core/schema';
import { roomFromTemplate, TEMPLATES } from '../core/room';
import { readRaw, writeRaw } from './storage';
import { say } from '../ui/overlay';

const KEY = 'qt.rooms.v1';

/**
 * Rooms live behind a small asynchronous interface, so a server can take the
 * place of this device later without touching any view. docs/PRODUCTION.md has
 * the tables and the access rules for that.
 */
export interface RoomRepo {
  list(): Promise<Room[]>;
  save(room: Room): Promise<Room>;
  remove(id: string): Promise<void>;
}

/** Add ?fail=load or ?fail=save to the address to see the error states. */
const forced = (what: 'load' | 'save'): boolean => window.location.search.includes(`fail=${what}`) || window.location.hash.includes(`fail=${what}`);

function readAll(): Room[] {
  const raw = readRaw(KEY);
  if (raw === null) {
    const seeded = TEMPLATES.map((t) => roomFromTemplate(t, `sample-${t.id}`));
    writeRaw(KEY, JSON.stringify(seeded));
    return seeded;
  }
  const parsed = roomListSchema.safeParse(JSON.parse(raw));
  if (parsed.success) return parsed.data;
  // One damaged room should not cost the others.
  const list: unknown = JSON.parse(raw);
  const good = Array.isArray(list) ? list.map((r) => roomSchema.safeParse(r)).filter((r) => r.success).map((r) => r.data) : [];
  if (!good.length) throw new Error('The saved rooms cannot be read');
  return good;
}

export const localRepo: RoomRepo = {
  async list() {
    await Promise.resolve();
    if (forced('load')) throw new Error('Storage did not answer');
    return readAll();
  },
  async save(room) {
    await Promise.resolve();
    if (forced('save')) throw new Error('Storage is full');
    const ok = roomSchema.parse(room);
    const all = readAll();
    const i = all.findIndex((r) => r.id === ok.id);
    if (i >= 0) all[i] = ok;
    else all.push(ok);
    writeRaw(KEY, JSON.stringify(all));
    return ok;
  },
  async remove(id) {
    await Promise.resolve();
    if (forced('save')) throw new Error('Storage did not answer');
    writeRaw(KEY, JSON.stringify(readAll().filter((r) => r.id !== id)));
  },
};

const ROOMS = ['rooms'] as const;

export const useRooms = (): UseQueryResult<Room[]> => useQuery({ queryKey: ROOMS, queryFn: () => localRepo.list() });

export function useSaveRoom() {
  const q = useQueryClient();
  return useMutation({
    mutationFn: (r: Room) => localRepo.save(r),
    onMutate: async (r) => {
      await q.cancelQueries({ queryKey: ROOMS });
      const before = q.getQueryData<Room[]>(ROOMS);
      q.setQueryData<Room[]>(ROOMS, (old = []) => (old.some((x) => x.id === r.id) ? old.map((x) => (x.id === r.id ? r : x)) : [...old, r]));
      return { before };
    },
    onError: (e, r, ctx) => {
      if (ctx?.before) q.setQueryData(ROOMS, ctx.before);
      say(`Not saved: ${e.message.toLowerCase()}. The change was undone.`, { label: 'Try again', run: () => void localRepo.save(r).then(() => q.invalidateQueries({ queryKey: ROOMS })).catch(() => say('Still not saved.')) });
    },
  });
}

export function useRemoveRoom() {
  const q = useQueryClient();
  return useMutation({
    mutationFn: (r: Room) => localRepo.remove(r.id),
    onMutate: (r) => {
      const before = q.getQueryData<Room[]>(ROOMS);
      q.setQueryData<Room[]>(ROOMS, (old = []) => old.filter((x) => x.id !== r.id));
      return { before };
    },
    onError: (e, _r, ctx) => {
      if (ctx?.before) q.setQueryData(ROOMS, ctx.before);
      say(`Not removed: ${e.message.toLowerCase()}.`);
    },
  });
}

// ---- rooms inside a link ---------------------------------------------------

const b64 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pipe(b: Uint8Array<ArrayBuffer>, t: GenericTransformStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t as unknown as TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());
}

export async function packRoom(r: Room): Promise<string> {
  // The key for guest messages stays here. Whoever gets this link gets a copy, not the front desk.
  const { key: _key, ...open } = r;
  const short = { ...open, reports: [], readings: r.readings.map((q) => ({ ...q, w: Number(q.w.toFixed(2)), se: Number(q.se.toFixed(3)), pose: { x: Number(q.pose.x.toFixed(3)), y: Number(q.pose.y.toFixed(3)), a: Number(q.pose.a.toFixed(4)) } })) };
  const plain = new TextEncoder().encode(JSON.stringify(short));
  if (!('CompressionStream' in globalThis)) return `0${b64(plain)}`;
  return `1${b64(await pipe(plain, new CompressionStream('deflate-raw')))}`;
}

export async function unpackRoom(s: string): Promise<Room> {
  const body = unb64(s.slice(1));
  const plain = s[0] === '1' ? await pipe(body, new DecompressionStream('deflate-raw')) : body;
  if (plain.length > 400_000) throw new Error('This link holds too much');
  return roomSchema.parse(JSON.parse(new TextDecoder().decode(plain)));
}
