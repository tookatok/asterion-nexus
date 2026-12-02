import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rejects, world } from './helpers.ts';

const setup = () => {
  const w = world();
  const proc = w.knowledge.listProcedures()[0];
  const guidance = proc.latestPublished!.id;
  const rec = w.fieldwork.createRecord(w.by('Hiro'), { projectId: w.project('Meridian'), site: 'Unit 4, vessel V-101', guidanceVersionId: guidance });
  return { w, proc, rec, guidance };
};
const content = (note: string, thickness = '11.8') => ({ notes: note, findings: { 'weld W3': 'no indication', 'wall thickness': thickness } });

test('D16/UC19: the same key and content returns the original receipt; no second revision is created', () => {
  const { w, rec } = setup();
  const a = w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0001-abcd', baseRevisionNo: 0, content: content('first') });
  const b = w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0001-abcd', baseRevisionNo: 0, content: content('first') });
  assert.equal(a.duplicate, false);
  assert.equal(b.duplicate, true);
  assert.equal(b.receipt, a.receipt);
  assert.equal(w.fieldwork.get(w.by('Hiro'), rec.id).revisions.length, 1);
});

test('UC19 2b: the same key with different content is rejected', async () => {
  const { w, rec } = setup();
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0002-abcd', baseRevisionNo: 0, content: content('first') });
  await rejects(() => w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0002-abcd', baseRevisionNo: 0, content: content('different') }), 'KEY_REUSED');
});

test('D16: a signed snapshot stays unchanged when later revisions arrive', async () => {
  const { w, rec } = setup();
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0003-abcd', baseRevisionNo: 0, content: content('first') });
  const snap = w.fieldwork.sign(w.by('Hiro'), rec.id, { revisionNo: 1, signatory: 'M. Alvarez (Meridian)' });
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0004-abcd', baseRevisionNo: 1, content: content('second', '11.2') });
  const view = w.fieldwork.get(w.by('Hiro'), rec.id);
  assert.equal(view.snapshots[0].contentHash, snap.contentHash);
  assert.equal(view.revisions[0].content.findings['wall thickness'], '11.8', 'revision 1 still holds the signed content');
  assert.equal(view.consolidated.basedOnRevision, 2, 'the consolidated view shows the latest findings');
  assert.throws(() => w.fieldwork.db.prepare('UPDATE fieldwork_snapshot SET signatory = ?').run('x'), /immutable/);
  assert.throws(() => w.fieldwork.db.prepare('UPDATE fieldwork_revision SET content = ?').run('{}'), /immutable/);
  await rejects(() => w.fieldwork.sign(w.by('Hiro'), rec.id, { revisionNo: 1, signatory: 'again' }), 'ALREADY_SIGNED');
});

test('UC22: a concurrent revision is flagged and the manager resolves it with a merged revision', async () => {
  const { w, rec } = setup();
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0005-abcd', baseRevisionNo: 0, content: content('first') });
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0006-abcd', baseRevisionNo: 1, content: content('team A', '11.5') });
  const second = w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0007-abcd', baseRevisionNo: 1, content: content('team B', '11.1') });
  assert.deepEqual(second.flags, ['concurrent']);
  let view = w.fieldwork.get(w.by('Hiro'), rec.id);
  assert.equal(view.status, 'conflict');
  assert.deepEqual(view.consolidated.unresolvedConflicts, [3]);
  assert.equal(view.consolidated.basedOnRevision, 2, 'the unresolved revision is not merged silently');
  await rejects(() => w.fieldwork.resolveConflict(w.by('Hiro'), rec.id, content('x')), 'ROLE_REQUIRED');
  w.fieldwork.resolveConflict(w.by('Grace'), rec.id, content('merged by manager', '11.1'));
  view = w.fieldwork.get(w.by('Hiro'), rec.id);
  assert.equal(view.status, 'open');
  assert.equal(view.consolidated.basedOnRevision, 4);
  assert.deepEqual(view.revisions[3].mergedFrom, [2, 3]);
});

test('UC12 4a: using guidance that has since been superseded is flagged', () => {
  const { w, proc, rec } = setup();
  const v2 = w.knowledge.getProcedure(proc.id).versions.find((v) => v.status === 'in_review')!;
  w.knowledge.approve(w.by('Chloe'), v2.id, { decision: 'approved', reason: 'ok' });
  w.knowledge.publish(w.by('Elena'), v2.id);
  const r = w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0008-abcd', baseRevisionNo: 0, content: content('used v1') });
  assert.deepEqual(r.flags, ['superseded_guidance_used']);
});

test('roles and validation: only engineers submit; empty content and short keys are refused', async () => {
  const { w, rec } = setup();
  await rejects(() => w.fieldwork.submit(w.by('Grace'), rec.id, { clientKey: 'key-0009-abcd', baseRevisionNo: 0, content: content('x') }), 'ROLE_REQUIRED');
  await rejects(() => w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'short', baseRevisionNo: 0, content: content('x') }), 'VALIDATION');
  await rejects(() => w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0010-abcd', baseRevisionNo: 0, content: { notes: '', findings: {} } }), 'VALIDATION');
});

test('D4: the audit log is append-only and records every change', () => {
  const { w, rec } = setup();
  w.fieldwork.submit(w.by('Hiro'), rec.id, { clientKey: 'key-0011-abcd', baseRevisionNo: 0, content: content('x') });
  const entries = w.audit.list({ entityType: 'record', entityId: rec.id });
  assert.deepEqual(entries.map((e) => e.action).sort(), ['record.created', 'record.submitted']);
  assert.throws(() => w.audit.db.prepare('DELETE FROM audit_entry').run(), /append-only/);
  assert.throws(() => w.audit.db.prepare(`UPDATE audit_entry SET action = 'x'`).run(), /append-only/);
});
