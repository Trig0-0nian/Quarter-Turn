import { phoneCheckSchema, type PhoneCheck } from '../core/schema';
import { load, save } from './storage';

const KEY = 'qt.phone.v1';
const NONE: PhoneCheck = { gain: 1, scale: 1, miss: 0, at: 0, readings: [] };

/** What the last check with bank cards said about this phone. */
export const readCheck = (): PhoneCheck => load(KEY, phoneCheckSchema, NONE);
export const saveCheck = (c: PhoneCheck): boolean => save(KEY, c);
export const clearCheck = (): boolean => save(KEY, NONE);
