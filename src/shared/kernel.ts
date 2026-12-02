// Shared kernel: infrastructure used by every component (no business rules here).
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';

export type Db = DatabaseSync;
export type Json = Record<string, unknown>;

/** Error that the HTTP adapter turns into a JSON response with this status. */
export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (code: string, msg: string, d?: unknown) => new HttpError(400, code, msg, d);
export const unauthorized = (msg = 'Sign in first') => new HttpError(401, 'UNAUTHORIZED', msg);
export const forbidden = (code: string, msg: string, d?: unknown) => new HttpError(403, code, msg, d);
export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, msg: string, d?: unknown) => new HttpError(409, code, msg, d);

/** Replaceable clock so that tests can control time (certificate expiry, exception expiry). */
export const clock = {
  fixed: null as Date | null,
  now(): Date { return this.fixed ?? new Date(); },
  iso(): string { return this.now().toISOString(); },
  set(d: Date | null): void { this.fixed = d; },
};

export const newId = (prefix: string): string => `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Deterministic JSON (sorted keys) so that equal content always gives an equal hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Json;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  return db;
}

/** Runs fn as one atomic transaction; any exception rolls everything back. */
export function inTx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---- request body validation helpers ----
export function str(body: Json, key: string, opts: { optional?: boolean; max?: number } = {}): string {
  const v = body?.[key];
  if (v === undefined || v === null || v === '') {
    if (opts.optional) return '';
    throw badRequest('VALIDATION', `Field "${key}" is required`);
  }
  if (typeof v !== 'string') throw badRequest('VALIDATION', `Field "${key}" must be text`);
  if (v.length > (opts.max ?? 5000)) throw badRequest('VALIDATION', `Field "${key}" is too long`);
  return v.trim();
}
export function isoDate(body: Json, key: string): string {
  const v = str(body, key);
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw badRequest('VALIDATION', `Field "${key}" must be an ISO date-time`);
  return new Date(t).toISOString();
}
export function oneOf<T extends string>(body: Json, key: string, allowed: readonly T[]): T {
  const v = str(body, key);
  if (!(allowed as readonly string[]).includes(v)) throw badRequest('VALIDATION', `Field "${key}" must be one of ${allowed.join(', ')}`);
  return v as T;
}
