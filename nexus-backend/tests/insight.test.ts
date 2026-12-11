import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, rejects } from './helpers.ts';

test('UC01: an internal user finds the published procedure with its version and hash', () => {
  const w = world();
  const r = w.insight.locate(w.by('Aisha'), 'thickness');
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].inspectOnly, false);
  assert.match(r.results[0].contentHash, /^[0-9a-f]{64}$/);
});

test('UC01 with UC16: a client sees adopted versions as inspect-only, a partner only its own sections', () => {
  const w = world();
  const client = w.insight.locate(w.by('Omar'), 'pressure');
  assert.equal(client.results.length, 1);
  assert.equal(client.results[0].inspectOnly, true);
  const partner = w.insight.locate(w.by('Nina'), 'pressure');
  assert.equal(partner.results.length, 1, 'the partner owns one section of the published version');
  assert.equal(w.insight.locate(w.by('Nina'), 'nothing matches this').results.length, 0);
});

test('UC01: a user outside the project sees a hidden count, not the title', () => {
  const w = world();
  const c = w.identity.createPerson({ name: 'Other Client', email: 'x@other.example', organisationId: w.identity.listOrganisations().find((o) => o.name.startsWith('Vantage'))!.id, office: 'Rome', roles: ['client_representative'] });
  const r = w.insight.locate(c, 'pressure');
  assert.equal(r.results.length, 0);
  assert.equal(r.hiddenCount, 1);
});

test('UC02: only the director sees metrics, and small groups are hidden', async () => {
  const w = world();
  await rejects(() => w.insight.metrics(w.by('Grace')), 'ROLE_REQUIRED');
  const m = w.insight.metrics(w.by('Julia'));
  assert.ok(m.reuse.publishedVersions >= 1);
  assert.ok(m.allocation.byOffice.every((o) => o.restricted === (o.assignments === null)));
});

test('UC03: the manager gets the evidence trail and an explicit gap when no exception exists', async () => {
  const w = world();
  const rep = w.insight.evidence(w.by('Grace'), w.project('Meridian'));
  assert.equal(rep.procedures[0].validApprovals, 2);
  assert.ok(rep.gaps.includes('No exception record found.'));
  assert.equal(rep.readOnly, false);
  await rejects(() => w.insight.evidence(w.by('Hiro'), w.project('Meridian')), 'ROLE_REQUIRED');
});

test('UC03: the client representative gets the same report read-only, only for an own project', async () => {
  const w = world();
  const rep = w.insight.evidence(w.by('Omar'), w.project('Meridian'));
  assert.equal(rep.readOnly, true);
  await rejects(() => w.insight.evidence(w.by('Omar'), w.project('Vantage')), 'NOT_A_MEMBER');
});
