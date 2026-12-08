// Demo data. It goes through the same component services as the API, so every business rule applies to it too.
import { clock } from '../shared/kernel.ts';
import type { Components } from './app.ts';

export const DAY = 86_400_000;

export function seed(c: Components): void {
  if (c.identity.listPeople().length > 0) return;
  const { identity: id, knowledge: kn, specialist: sp } = c;
  const now = clock.now().getTime();
  const asterion = id.createOrganisation({ name: 'Asterion Global', kind: 'asterion' });
  const meridian = id.createOrganisation({ name: 'Meridian Energy', kind: 'client' });
  const vantage = id.createOrganisation({ name: 'Vantage Petrochem', kind: 'client' });
  const partner = id.createOrganisation({ name: 'Nordic Partner AS', kind: 'partner' });

  const mk = (name: string, roles: Parameters<typeof id.createPerson>[0]['roles'], office = 'London') =>
    id.createPerson({ name, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@asterion.example`, organisationId: asterion.id, office, roles });
  const aisha = mk('Aisha Rahman', ['author']);
  const ben = mk('Ben Okafor', ['reviewer']);
  const chloe = mk('Chloe Martin', ['reviewer'], 'Paris');
  const dev = mk('Dev Patel', ['reviewer'], 'Mumbai');
  const elena = mk('Elena Rossi', ['knowledge_steward'], 'Milan');
  const farid = mk('Farid Haddad', ['supervisor'], 'Dubai');
  const grace = mk('Grace Liu', ['project_manager'], 'Singapore');
  const hiro = mk('Hiro Tanaka', ['field_engineer'], 'Tokyo');
  const ivan = mk('Ivan Petrov', ['security_officer']);
  mk('Julia Novak', ['director']);
  const karim = mk('Karim Said', ['specialist'], 'Cairo');
  const lena = mk('Lena Berg', ['specialist'], 'Oslo');
  const mateo = mk('Mateo Ruiz', ['specialist'], 'Madrid');
  const nina = id.createPerson({ name: 'Nina Holm', email: 'nina.holm@nordic-partner.example', organisationId: partner.id, office: 'Oslo', roles: ['partner'] });
  const omar = id.createPerson({ name: 'Omar Haddad', email: 'omar.haddad@meridian.example', organisationId: meridian.id, office: 'Houston', roles: ['client_representative'] });

  const refinery = id.createProject({ name: 'Meridian Refinery Turnaround', clientId: meridian.id, status: 'active' });
  const terminal = id.createProject({ name: 'Vantage Terminal Audit', clientId: vantage.id, status: 'active' });
  for (const p of [grace, hiro, aisha, ben, chloe, dev, farid, karim, lena, mateo]) id.addMember(refinery.id, p.id, 'team');
  for (const p of [grace, hiro, farid]) id.addMember(terminal.id, p.id, 'team');
  id.addMember(refinery.id, omar.id, 'client');
  void ivan; void elena;

  const iso = (t: number) => new Date(t).toISOString();
  sp.registerSpecialist(karim.id, ['pressure vessel inspection', 'corrosion analysis'], 14);
  sp.registerSpecialist(lena.id, ['pipeline integrity', 'corrosion analysis'], 9);
  sp.registerSpecialist(mateo.id, ['pressure vessel inspection'], 7);
  // Karim's certificate expires in 20 days: it will not cover a later assignment (decision D9).
  sp.addCertification(null, karim.id, { name: 'PV-CERT', validFrom: iso(now - 600 * DAY), validTo: iso(now + 20 * DAY) });
  sp.addCertification(null, mateo.id, { name: 'PV-CERT', validFrom: iso(now - 300 * DAY), validTo: iso(now + 700 * DAY) });
  sp.addCertification(null, lena.id, { name: 'PIPE-L2', validFrom: iso(now - 200 * DAY), validTo: iso(now + 500 * DAY) });

  // A published, adopted procedure (v1), and a second version under review.
  const proc = kn.createProcedure(elena, 'Pressure vessel inspection');
  const v1 = kn.createVersion(aisha, proc.id, { kind: 'canonical', sections: [
    { heading: 'Preparation', body: 'Isolate the vessel, confirm the permit and record the gauge serial numbers.' },
    { heading: 'Visual inspection', body: 'Inspect welds and nozzles. Record every indication larger than 2 mm.' },
    { heading: 'Thickness survey', body: 'Measure wall thickness at the marked grid points and record in millimetres.', ownerOrganisationId: partner.id }] });
  kn.submit(aisha, v1.id);
  kn.approve(ben, v1.id, { decision: 'approved', reason: 'Matches the current standard.' });
  kn.approve(chloe, v1.id, { decision: 'approved', reason: 'Checked against the regional addendum.' });
  kn.publish(elena, v1.id);
  kn.adopt(grace, refinery.id, v1.id);
  const v2 = kn.createVersion(aisha, proc.id, { kind: 'canonical', baseVersionId: v1.id });
  kn.updateSections(aisha, v2.id, [
    { heading: 'Preparation', body: 'Isolate the vessel, confirm the permit and record the gauge serial numbers.' },
    { heading: 'Visual inspection', body: 'Inspect welds and nozzles. Record every indication larger than 1 mm.' },
    { heading: 'Thickness survey', body: 'Measure wall thickness at the marked grid points and record in millimetres.' }]);
  kn.submit(aisha, v2.id);
  kn.approve(dev, v2.id, { decision: 'approved', reason: 'Tighter threshold is justified by the incident report.' });
}
