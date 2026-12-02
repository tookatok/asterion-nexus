import { openDb, clock } from '../src/shared/kernel.ts';
import { buildComponents } from '../src/server/app.ts';
import { seed } from '../src/server/seed.ts';
import type { Components } from '../src/server/app.ts';
import type { Person } from '../src/components/identity/contract.ts';

export interface World extends Components {
  by: (name: string) => Person;
  project: (name: string) => string;
}
export function world(): World {
  clock.set(null);
  const db = openDb(':memory:');
  const c = buildComponents(db);
  seed(c);
  const people = c.identity.listPeople();
  const projects = c.identity.listProjectsFor(people.find((p) => p.roles.includes('director'))!);
  return { ...c,
    by: (name) => people.find((p) => p.name.startsWith(name))!,
    project: (name) => projects.find((p) => p.name.startsWith(name))!.id };
}
export const hours = (base: Date, h: number) => new Date(base.getTime() + h * 3_600_000).toISOString();
export const nextDay = (days: number, hour = 8) => { const d = new Date(Date.now() + days * 86_400_000); d.setUTCHours(hour, 0, 0, 0); return d; };
export const rejects = async (fn: () => unknown, code: string) => {
  try { await fn(); } catch (e: any) { if (e.code === code) return; throw new Error(`expected ${code}, got ${e.code ?? e.message}`); }
  throw new Error(`expected ${code}, but nothing was thrown`);
};
