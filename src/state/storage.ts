import type { ZodType } from 'zod';

/**
 * Local storage that cannot break the app. Private windows, full disks and
 * blocked storage all fall back to memory for the rest of the visit.
 */
const memory = new Map<string, string>();
let usable: boolean | null = null;

function works(): boolean {
  if (usable !== null) return usable;
  try {
    localStorage.setItem('qt.probe', '1');
    localStorage.removeItem('qt.probe');
    usable = true;
  } catch {
    usable = false;
  }
  return usable;
}

export const storageIsPersistent = (): boolean => works();

export function readRaw(key: string): string | null {
  if (works()) {
    try {
      return localStorage.getItem(key);
    } catch {
      /* fall through to memory */
    }
  }
  return memory.get(key) ?? null;
}

export function writeRaw(key: string, value: string): void {
  if (works()) {
    localStorage.setItem(key, value);
    return;
  }
  memory.set(key, value);
}

export function load<T>(key: string, schema: ZodType<T>, fallback: T): T {
  const raw = readRaw(key);
  if (raw === null) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): boolean {
  try {
    writeRaw(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
