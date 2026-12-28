import { z } from 'zod';

export const tableKind = z.enum(['cafe', 'bistro', 'dining', 'workbench', 'washer']);
export const floorKind = z.enum(['terrace', 'slab', 'boards', 'cellar', 'lawn', 'tiles']);
export const footId = z.enum(['A', 'B', 'C', 'D']);

const metres = z.number().finite().min(-50).max(50);
export const poseSchema = z.object({ x: metres, y: metres, a: z.number().finite() });

export const readingSchema = z.object({
  w: z.number().finite().min(-60).max(60),
  se: z.number().positive().max(10),
  pose: poseSchema,
  at: z.number().int().nonnegative(),
  source: z.enum(['phone', 'practice', 'typed']),
});
export type StoredReading = z.infer<typeof readingSchema>;

/** new: never rocked. rocks: has a gap. still: stands. shimmed: stands on something. */
export const tableStatus = z.enum(['new', 'rocks', 'still', 'shimmed']);
export type TableStatus = z.infer<typeof tableStatus>;

export const roomTableSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(12),
  kind: tableKind,
  pose: poseSchema,
  status: tableStatus,
  gap: z.number().min(0).max(60).nullable(),
  shim: z.object({ foot: footId, mm: z.number().min(0).max(60) }).nullable(),
});
export type RoomTable = z.infer<typeof roomTableSchema>;

export const roomSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(60),
  width: z.number().min(2).max(40),
  depth: z.number().min(2).max(40),
  /** Present only for practice rooms, where the floor is made up. */
  floor: z.object({ kind: floorKind, seed: z.number().int() }).nullable(),
  tables: z.array(roomTableSchema).max(80),
  readings: z.array(readingSchema.extend({ tableId: z.string(), kind: tableKind })).max(400),
  /** Meeting place and key for messages from guests. Stays on this device, and in the printed labels. */
  key: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional(),
  reports: z.array(z.object({ table: z.string().min(1).max(12), at: z.number().int().nonnegative() })).max(60).default([]),
  updatedAt: z.number().int().nonnegative(),
});
export type Room = z.infer<typeof roomSchema>;
export const roomListSchema = z.array(roomSchema).max(50);

export const customItemSchema = z.object({ id: z.string(), name: z.string().min(1).max(24), kind: z.literal('custom'), mm: z.number().min(0.05).max(20) });

export const prefsSchema = z.object({
  theme: z.enum(['auto', 'light', 'dark']).catch('auto'),
  units: z.enum(['mm', 'in']).catch('mm'),
  sound: z.boolean().catch(true),
  pocket: z.enum(['none', 'euro', 'us', 'uk']).catch('none'),
  thread: z.enum(['m6', 'm8', 'm10', 'q20', 't16']).catch('m8'),
  custom: z.array(customItemSchema).max(12).catch([]),
  exaggeration: z.number().min(1).max(30).catch(14),
  panel: z.boolean().catch(true),
  /** Read the steps aloud, and in which language. */
  speak: z.boolean().catch(false),
  tongue: z.enum(['en', 'es', 'fr', 'de', 'pt', 'it', 'bn', 'hi', 'ja']).catch('en'),
  /** How the pictured table is laid: its top, and what stands on it. */
  top: z.enum(['ash', 'walnut', 'terrazzo', 'marble', 'slate']).catch('ash'),
  drink: z.enum(['water', 'tea', 'soup']).catch('water'),
});
export type Prefs = z.infer<typeof prefsSchema>;

const num = (lo: number, hi: number, fallback: number) => z.coerce.number().finite().min(lo).max(hi).catch(fallback);

export const tableUrlSchema = z.object({
  t: tableKind.catch('cafe'),
  f: floorKind.catch('terrace'),
  s: num(0, 999999, 7).transform(Math.round),
  x: num(-0.5, 0.5, 0),
  y: num(-0.5, 0.5, 0),
  a: num(-360, 360, 0),
});
export type TableUrl = z.infer<typeof tableUrlSchema>;

export const sculptUrlSchema = z.object({ e: z.string().max(1200).optional().catch(undefined), t: z.enum(['cafe', 'bistro', 'dining']).catch('cafe') });
export const guestUrlSchema = z.object({
  k: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional().catch(undefined),
  n: z.string().min(1).max(12).optional().catch(undefined),
  r: z.string().max(60).optional().catch(undefined),
  t: tableKind.catch('cafe'),
});
export const sculptBestSchema = z.object({ tries: z.number().int().nonnegative(), beaten: z.number().int().nonnegative(), far: z.array(z.number().min(0).max(90)).max(80) });
export type SculptBest = z.infer<typeof sculptBestSchema>;

export const blindUrlSchema = z.object({ s: num(0, 99999999, 0).transform(Math.round), t: tableKind.catch('cafe') });
export const phoneUrlSchema = z.object({
  link: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional().catch(undefined),
  room: z.string().max(40).optional().catch(undefined),
  table: z.string().max(40).optional().catch(undefined),
  t: tableKind.optional().catch(undefined),
  tool: z.enum(['measure', 'level', 'shake', 'check', 'hand']).catch('measure'),
});
export const roomUrlSchema = z.object({ id: z.string().max(40).optional().catch(undefined), snap: z.string().max(60000).optional().catch(undefined) });
export const benchUrlSchema = z.object({ s: num(1, 999999, 2026).transform(Math.round), n: num(60, 3000, 360).transform(Math.round), t: tableKind.catch('cafe') });

const sample = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export const measurePhase = z.enum(['setup', 'listen', 'quiet', 'result', 'still', 'turning']);
export type MeasurePhase = z.infer<typeof measurePhase>;
const envelope = { id: z.string().min(1).max(24), n: z.number().int().nonnegative() };
export const linkMessageSchema = z.discriminatedUnion('type', [
  z.object({ ...envelope, type: z.literal('hello'), from: z.enum(['phone', 'screen']) }),
  z.object({ ...envelope, type: z.literal('motion'), samples: z.array(sample).max(120) }),
  z.object({
    ...envelope,
    type: z.literal('state'),
    phase: measurePhase,
    kind: tableKind,
    footW: z.number().min(0.05).max(5),
    footD: z.number().min(0.05).max(5),
    turned: z.number(),
    target: z.number().nullable(),
    readings: z.array(z.object({ a: z.number(), w: z.number(), se: z.number().positive() })).max(40),
  }),
  z.object({ ...envelope, type: z.literal('cmd'), do: z.enum(['listen', 'turn', 'turned', 'accept-still', 'restart']) }),
  /** A guest says that a table rocks, and the staff screen says it heard. */
  z.object({ ...envelope, type: z.literal('guest'), table: z.string().min(1).max(12) }),
  z.object({ ...envelope, type: z.literal('heard'), table: z.string().min(1).max(12) }),
  z.object({ ...envelope, type: z.literal('bye') }),
]);
export type LinkMessage = z.infer<typeof linkMessageSchema>;

/** What a check with bank cards found out about this phone. */
export const phoneCheckSchema = z.object({
  gain: z.number().min(0.5).max(1.6),
  scale: z.number(),
  miss: z.number().nonnegative(),
  at: z.number().int().nonnegative(),
  readings: z.array(z.object({ cards: z.number().int().min(0).max(12), w: z.number(), se: z.number().positive() })).max(40),
});
export type PhoneCheck = z.infer<typeof phoneCheckSchema>;

export const blindBestSchema = z.object({
  played: z.number().int(),
  best: z.number(),
  streak: z.number().int(),
  lastDay: z.string(),
  week: z.array(z.object({ day: z.number().int(), rocks: z.number().int(), still: z.boolean() })).max(7).catch([]),
});
export type BlindBest = z.infer<typeof blindBestSchema>;
