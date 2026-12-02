import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb } from '../shared/kernel.ts';
import { buildServer } from './app.ts';
import { seed } from './seed.ts';

const dbPath = process.env.NEXUS_DB ?? 'data/nexus.db';
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath);
const { server, components } = buildServer(db);
if (process.env.NEXUS_SEED !== 'off') seed(components);

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '0.0.0.0', () => console.log(`Asterion Nexus listening on port ${port} (database: ${dbPath})`));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));
