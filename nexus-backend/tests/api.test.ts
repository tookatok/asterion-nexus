import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { openDb } from '../src/shared/kernel.ts';
import { buildServer } from '../src/server/app.ts';
import { seed } from '../src/server/seed.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server: Server;
let base = '';
let users: { id: string; name: string }[] = [];
const call = async (method: string, path: string, user?: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-user-id': user } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) as any };
};
const uid = (name: string) => users.find((u) => u.name.startsWith(name))!.id;

before(async () => {
  // A stand-in for the built React client, so that static serving and the single-page fallback can be tested.
  const dir = mkdtempSync(join(tmpdir(), 'nexus-static-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Nexus</title><div id="root"></div>');
  process.env.NEXUS_STATIC = dir;
  const built = buildServer(openDb(':memory:'));
  seed(built.components);
  server = built.server;
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  users = (await call('GET', '/api/users')).json;
});
after(() => server.close());

test('REST: health is public, everything else needs a user', async () => {
  assert.equal((await call('GET', '/api/health')).status, 200);
  assert.equal((await call('GET', '/api/procedures')).status, 401);
  assert.equal((await call('GET', '/api/procedures', 'per_unknown')).status, 401);
  assert.equal((await call('GET', '/api/nothing', uid('Grace'))).status, 404);
  assert.equal((await call('DELETE', '/api/procedures', uid('Grace'))).status, 405);
});

test('REST: knowledge flow with status codes and error bodies', async () => {
  const procs = (await call('GET', '/api/procedures', uid('Aisha'))).json;
  const created = await call('POST', `/api/procedures/${procs[0].id}/versions`, uid('Aisha'), { kind: 'canonical', sections: [{ heading: 'H', body: 'B' }] });
  assert.equal(created.status, 201);
  const vid = created.json.id;
  assert.equal((await call('POST', `/api/versions/${vid}/submit`, uid('Aisha'))).status, 200);
  const bad = await call('POST', `/api/versions/${vid}/approvals`, uid('Ben'), { decision: 'approved' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'VALIDATION');
  assert.equal((await call('POST', `/api/versions/${vid}/approvals`, uid('Aisha'), { decision: 'approved', reason: 'x' })).json.error.code, 'ROLE_REQUIRED');
  assert.equal((await call('POST', `/api/versions/${vid}/approvals`, uid('Ben'), { decision: 'approved', reason: 'ok' })).status, 201);
});

test('REST: double booking returns 409 SLOT_TAKEN with alternatives', async () => {
  const project = (await call('GET', '/api/projects', uid('Grace'))).json[0].id;
  const start = new Date(Date.now() + 40 * 86_400_000); start.setUTCHours(8, 0, 0, 0);
  const end = new Date(start.getTime() + 4 * 3_600_000);
  const body = { projectId: project, specialistId: uid('Mateo'), skill: 'pressure vessel inspection', requiredCertification: 'PV-CERT', startAt: start.toISOString(), endAt: end.toISOString() };
  const ids: string[] = [];
  for (let i = 0; i < 2; i++) {
    const a = await call('POST', '/api/assignments', uid('Grace'), body);
    assert.equal(a.status, 201);
    await call('POST', `/api/assignments/${a.json.id}/acceptance`, uid('Grace'), { decision: 'accepted', decidedBy: 'Client rep' });
    ids.push(a.json.id);
  }
  assert.equal((await call('POST', `/api/assignments/${ids[0]}/confirm`, uid('Grace'))).status, 200);
  const second = await call('POST', `/api/assignments/${ids[1]}/confirm`, uid('Grace'));
  assert.equal(second.status, 409);
  assert.equal(second.json.error.code, 'SLOT_TAKEN');
  assert.ok(Array.isArray(second.json.error.details.alternatives));
});

test('REST: offline upload retry is safe (200 duplicate) and a conflicting key is 409', async () => {
  const project = (await call('GET', '/api/projects', uid('Hiro'))).json[0].id;
  const proc = (await call('GET', '/api/procedures', uid('Hiro'))).json[0];
  const rec = await call('POST', '/api/inspections', uid('Hiro'), { projectId: project, site: 'Tank 7', guidanceVersionId: proc.latestPublished.id });
  assert.equal(rec.status, 201);
  const payload = { clientKey: 'offline-key-0001', baseRevisionNo: 0, content: { notes: 'n', findings: { a: 'b' } } };
  const first = await call('POST', `/api/inspections/${rec.json.id}/submissions`, uid('Hiro'), payload);
  const retry = await call('POST', `/api/inspections/${rec.json.id}/submissions`, uid('Hiro'), payload);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.json.receipt, first.json.receipt);
  const clash = await call('POST', `/api/inspections/${rec.json.id}/submissions`, uid('Hiro'), { ...payload, content: { notes: 'changed', findings: {} } });
  assert.equal(clash.status, 409);
});

test('UI: the built client is served, with a fallback for client-side routes', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/html/);
  const deep = await fetch(base + '/knowledge/abc');
  assert.equal(deep.status, 200);
  assert.match(await deep.text(), /id="root"/);
});

test('Express: unknown endpoint gives 404, wrong method gives 405, invalid JSON gives 400, CORS is enabled', async () => {
  assert.equal((await call('GET', '/api/nothing', uid('Grace'))).status, 404);
  assert.equal((await call('DELETE', '/api/health')).status, 405);
  const bad = await fetch(base + '/api/procedures', { method: 'POST', headers: { 'content-type': 'application/json', 'x-user-id': uid('Grace') }, body: '{oops' });
  assert.equal(bad.status, 400);
  assert.equal(((await bad.json()) as any).error.code, 'BAD_JSON');
  const pre = await fetch(base + '/api/health', { headers: { origin: 'http://localhost:3000' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
});
