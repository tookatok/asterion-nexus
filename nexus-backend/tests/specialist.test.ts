import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hours, nextDay, rejects, world } from './helpers.ts';

const propose = (w: ReturnType<typeof world>, who: string, start: Date, h = 8, cert = 'PV-CERT') =>
  w.specialist.propose(w.by('Grace'), { projectId: w.project('Meridian'), specialistId: w.by(who).id, skill: 'pressure vessel inspection',
    requiredCertification: cert, startAt: start.toISOString(), endAt: hours(start, h) });
const accept = (w: ReturnType<typeof world>, id: string) => w.specialist.decideAcceptance(w.by('Grace'), id, { decision: 'accepted', decidedBy: 'Client rep' });

test('D9: a certificate that expires during the assignment makes the specialist ineligible', async () => {
  const w = world();
  const start = nextDay(30); // Karim PV-CERT expires in 20 days
  await rejects(() => propose(w, 'Karim', start), 'NOT_ELIGIBLE');
  const ok = propose(w, 'Mateo', start);
  assert.equal(ok.status, 'proposed');
  const results = w.specialist.search({ skill: 'pressure vessel inspection', requiredCertification: 'PV-CERT', startAt: start.toISOString(), endAt: hours(start, 8) });
  const karim = results.find((r) => r.name.startsWith('Karim'))!;
  assert.equal(karim.eligibility.eligible, false);
  assert.match(karim.eligibility.reasons[0], /does not cover the whole assignment/);
  assert.equal(results[0].name.startsWith('Mateo'), true, 'eligible specialists are listed first');
});

test('D10: reservations are made in whole one-hour slots', async () => {
  const w = world();
  const odd = new Date(nextDay(10).getTime() + 30 * 60_000);
  await rejects(() => propose(w, 'Mateo', odd), 'NOT_HOUR_ALIGNED');
});

test('UC05: slots are reserved only after the client accepts', async () => {
  const w = world();
  const a = propose(w, 'Mateo', nextDay(10));
  await rejects(() => w.specialist.confirm(w.by('Grace'), a.id), 'NOT_ACCEPTED');
  accept(w, a.id);
  const done = w.specialist.confirm(w.by('Grace'), a.id);
  assert.equal(done.status, 'confirmed');
  assert.equal(done.reservations[0].slots, 8);
});

test('P7/D10: two offices cannot both confirm the same hour; the first committed wins', async () => {
  const w = world();
  const start = nextDay(12);
  const first = propose(w, 'Mateo', start, 8);
  const second = propose(w, 'Mateo', new Date(start.getTime() + 4 * 3_600_000), 8); // overlaps four hours
  accept(w, first.id);
  accept(w, second.id);
  w.specialist.confirm(w.by('Grace'), first.id);
  await rejects(() => w.specialist.confirm(w.by('Grace'), second.id), 'SLOT_TAKEN');
  const n = (w.specialist.db.prepare('SELECT COUNT(*) AS n FROM specialist_time_slot WHERE specialist_id = ?').get(w.by('Mateo').id) as any).n;
  assert.equal(n, 8, 'only the first reservation holds slots; the failed one left nothing behind');
  assert.equal(w.specialist.getAssignment(second.id).status, 'accepted');
});

test('UC05 6b: an extension is a new reservation for the additional hours only', async () => {
  const w = world();
  const start = nextDay(14);
  const a = propose(w, 'Mateo', start, 4);
  accept(w, a.id);
  w.specialist.confirm(w.by('Grace'), a.id);
  const ext = w.specialist.extend(w.by('Grace'), a.id, hours(start, 6));
  assert.equal(ext.reservations.length, 2);
  assert.equal(ext.reservations[1].slots, 2);
  const blocker = propose(w, 'Mateo', new Date(start.getTime() + 20 * 3_600_000), 2);
  accept(w, blocker.id);
  w.specialist.confirm(w.by('Grace'), blocker.id);
  await rejects(() => w.specialist.extend(w.by('Grace'), a.id, hours(start, 22)), 'SLOT_TAKEN');
});

test('D11: replacing a specialist voids the acceptance, releases slots and marks permissions outstanding', async () => {
  const w = world();
  const start = nextDay(20);
  const a = propose(w, 'Mateo', start);
  accept(w, a.id);
  w.specialist.confirm(w.by('Grace'), a.id);
  w.specialist.issuePermissions(w.by('Grace'), a.id);
  assert.equal(w.specialist.getAssignment(a.id).permissionsStatus, 'issued');
  w.specialist.addCertification(null, w.by('Lena').id, { name: 'PV-CERT', validFrom: new Date(Date.now() - 86_400_000).toISOString(), validTo: new Date(Date.now() + 400 * 86_400_000).toISOString() });
  w.specialist.db.prepare(`UPDATE specialist_profile SET skills = 'pressure vessel inspection' WHERE person_id = ?`).run(w.by('Lena').id);
  const r = w.specialist.replace(w.by('Grace'), a.id, w.by('Lena').id);
  assert.equal(r.status, 'pending_approval');
  assert.equal(r.permissionsStatus, 'outstanding');
  assert.deepEqual(r.acceptances.map((x) => x.status), ['void', 'requested']);
  assert.equal(r.reservations[0].status, 'released');
  const left = (w.specialist.db.prepare('SELECT COUNT(*) AS n FROM specialist_time_slot WHERE specialist_id = ?').get(w.by('Mateo').id) as any).n;
  assert.equal(left, 0, 'the previous specialist is free again');
  await rejects(() => w.specialist.confirm(w.by('Grace'), a.id), 'NOT_ACCEPTED');
  accept(w, a.id);
  assert.equal(w.specialist.confirm(w.by('Grace'), a.id).status, 'confirmed');
});

test('UC05 5a: a client refusal removes the candidate', () => {
  const w = world();
  const a = propose(w, 'Mateo', nextDay(9));
  const out = w.specialist.decideAcceptance(w.by('Grace'), a.id, { decision: 'declined', decidedBy: 'Client rep' });
  assert.equal(out.status, 'cancelled');
});

test('roles: only a project manager who is a project member can allocate', async () => {
  const w = world();
  await rejects(() => w.specialist.propose(w.by('Hiro'), { projectId: w.project('Meridian'), specialistId: w.by('Mateo').id, skill: 'pressure vessel inspection',
    startAt: nextDay(9).toISOString(), endAt: hours(nextDay(9), 4) }), 'ROLE_REQUIRED');
  await rejects(() => w.specialist.propose(w.by('Grace'), { projectId: 'prj_missing', specialistId: w.by('Mateo').id, skill: 'pressure vessel inspection',
    startAt: nextDay(9).toISOString(), endAt: hours(nextDay(9), 4) }), 'NOT_A_MEMBER');
});

test('concurrent confirms: the database lets exactly one claim win', async () => {
  const w = world();
  const start = nextDay(25);
  const a = propose(w, 'Mateo', start);
  const b = propose(w, 'Mateo', start);
  accept(w, a.id); accept(w, b.id);
  const results = await Promise.allSettled([Promise.resolve().then(() => w.specialist.confirm(w.by('Grace'), a.id)), Promise.resolve().then(() => w.specialist.confirm(w.by('Grace'), b.id))]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});
