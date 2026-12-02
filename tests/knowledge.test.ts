import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clock } from '../src/shared/kernel.ts';
import { rejects, world } from './helpers.ts';

const draft = (w: ReturnType<typeof world>) => {
  const proc = w.knowledge.listProcedures()[0];
  const v = w.knowledge.createVersion(w.by('Aisha'), proc.id, { kind: 'canonical', sections: [{ heading: 'A', body: 'Body A' }] });
  return { proc, v };
};

test('D3: a submitted version is immutable at API and database level', async () => {
  const w = world();
  const { v } = draft(w);
  w.knowledge.submit(w.by('Aisha'), v.id);
  await rejects(() => w.knowledge.updateSections(w.by('Aisha'), v.id, [{ heading: 'A', body: 'changed' }]), 'VERSION_IMMUTABLE');
  assert.throws(() => (w.knowledge.db.prepare('UPDATE knowledge_section SET body = ? WHERE version_id = ?').run('x', v.id)), /immutable/);
  assert.throws(() => (w.knowledge.db.prepare('DELETE FROM knowledge_section WHERE version_id = ?').run(v.id)), /immutable/);
});

test('D6: an author cannot approve; two independent approvals are required', async () => {
  const w = world();
  const { v } = draft(w);
  w.knowledge.submit(w.by('Aisha'), v.id);
  await rejects(() => w.knowledge.approve(w.by('Aisha'), v.id, { decision: 'approved', reason: 'mine' }), 'ROLE_REQUIRED'); // author lacks reviewer role
  // a reviewer who also authored a section is refused
  const ben = w.by('Ben');
  w.identity.db.prepare(`UPDATE identity_person SET roles = 'author,reviewer' WHERE id = ?`).run(ben.id);
  const benAsAuthor = w.identity.requirePerson(ben.id);
  const v2 = w.knowledge.createVersion(benAsAuthor, w.knowledge.listProcedures()[0].id, { kind: 'canonical', sections: [{ heading: 'B', body: 'Ben wrote this' }] });
  w.knowledge.submit(benAsAuthor, v2.id);
  await rejects(() => w.knowledge.approve(benAsAuthor, v2.id, { decision: 'approved', reason: 'self' }), 'NOT_INDEPENDENT');
  w.knowledge.approve(w.by('Chloe'), v.id, { decision: 'approved', reason: 'ok' });
  assert.equal(w.knowledge.getVersion(v.id).status, 'in_review', 'one approval is not enough');
  w.knowledge.approve(w.by('Dev'), v.id, { decision: 'approved', reason: 'ok' });
  assert.equal(w.knowledge.getVersion(v.id).status, 'approved');
  await rejects(() => w.knowledge.approve(w.by('Dev'), v.id, { decision: 'approved', reason: 'again' }), 'NOT_IN_REVIEW');
});

test('D6: a rejection returns the version to draft and old approvals stop counting', () => {
  const w = world();
  const { v } = draft(w);
  w.knowledge.submit(w.by('Aisha'), v.id);
  w.knowledge.approve(w.by('Chloe'), v.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.approve(w.by('Dev'), v.id, { decision: 'rejected', reason: 'unclear step 2' });
  assert.equal(w.knowledge.getVersion(v.id).status, 'draft');
  w.knowledge.updateSections(w.by('Aisha'), v.id, [{ heading: 'A', body: 'clearer body' }]);
  w.knowledge.submit(w.by('Aisha'), v.id);
  const after = w.knowledge.getVersion(v.id);
  assert.equal(after.validApprovals, 0, 'earlier approvals were bound to the old content hash');
});

test('D5/D3: publish needs approval, supersedes the previous version but keeps it readable', async () => {
  const w = world();
  const { proc, v } = draft(w);
  w.knowledge.submit(w.by('Aisha'), v.id);
  await rejects(() => w.knowledge.publish(w.by('Elena'), v.id), 'NOT_APPROVED');
  w.knowledge.approve(w.by('Chloe'), v.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.approve(w.by('Dev'), v.id, { decision: 'approved', reason: 'ok' });
  await rejects(() => w.knowledge.publish(w.by('Ben'), v.id), 'ROLE_REQUIRED');
  const out = w.knowledge.publish(w.by('Elena'), v.id);
  assert.equal(out.version.status, 'published');
  assert.equal(out.notifiedProjects.length, 1, 'the project that adopted the old version is notified');
  const old = w.knowledge.getProcedure(proc.id).versions.find((x) => x.versionNo === 1)!;
  assert.equal(old.status, 'superseded');
  assert.equal(w.knowledge.getVersion(old.id).sections.length, 3, 'old version is still readable');
});

test('UC09: a project keeps its adopted version until the manager adopts the new one', () => {
  const w = world();
  const { v } = draft(w);
  w.knowledge.submit(w.by('Aisha'), v.id);
  w.knowledge.approve(w.by('Chloe'), v.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.approve(w.by('Dev'), v.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.publish(w.by('Elena'), v.id);
  const project = w.project('Meridian');
  const before = w.knowledge.adoptionsFor(project)[0];
  assert.equal(before.versionNo, 1);
  assert.ok(before.newerVersion, 'a newer version is flagged');
  w.knowledge.adopt(w.by('Grace'), project, v.id);
  const after = w.knowledge.adoptionsFor(project)[0];
  assert.equal(after.versionNo, w.knowledge.getVersion(v.id).versionNo);
  assert.equal(after.newerVersion, null);
});

test('D7: a temporary exception is limited to 7 days, needs a supervisor and expires automatically', async () => {
  const w = world();
  const v2 = w.knowledge.listProcedures()[0];
  const inReview = w.knowledge.getProcedure(v2.id).versions.find((x) => x.status === 'in_review')!;
  const project = w.project('Meridian');
  await rejects(() => w.knowledge.issueException(w.by('Grace'), inReview.id, { projectId: project, reason: 'urgent', days: 3 }), 'ROLE_REQUIRED');
  await rejects(() => w.knowledge.issueException(w.by('Farid'), inReview.id, { projectId: project, reason: 'urgent', days: 8 }), 'EXCEPTION_TOO_LONG');
  const e = w.knowledge.issueException(w.by('Farid'), inReview.id, { projectId: project, reason: 'urgent defect', days: 7 });
  assert.equal(w.knowledge.exceptionsFor(inReview.id)[0].active, true);
  clock.set(new Date(Date.parse(e.expiresAt) + 1000));
  assert.equal(w.knowledge.exceptionsFor(inReview.id)[0].active, false);
  clock.set(null);
});

test('D5: a variant must be published by a supervisor and needs an equipment scope', async () => {
  const w = world();
  const proc = w.knowledge.listProcedures()[0];
  await rejects(() => w.knowledge.createVersion(w.by('Aisha'), proc.id, { kind: 'variant', sections: [{ heading: 'V', body: 'x' }] }), 'VALIDATION');
  const v = w.knowledge.createVersion(w.by('Aisha'), proc.id, { kind: 'variant', equipmentScope: 'Vessel type B', sections: [{ heading: 'V', body: 'x' }] });
  w.knowledge.submit(w.by('Aisha'), v.id);
  w.knowledge.approve(w.by('Chloe'), v.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.approve(w.by('Dev'), v.id, { decision: 'approved', reason: 'ok' });
  await rejects(() => w.knowledge.publish(w.by('Elena'), v.id), 'ROLE_REQUIRED');
  assert.equal(w.knowledge.publish(w.by('Farid'), v.id).version.status, 'published');
});
