import { clock, forbidden, notFound } from '../../shared/kernel.ts';
import type { AuditApi } from '../audit/contract.ts';
import type { IdentityApi, Person } from '../identity/contract.ts';
import type { KnowledgeApi } from '../knowledge/contract.ts';
import type { SpecialistApi } from '../specialist/contract.ts';
import type { EvidenceReport, LocateResult, Metrics } from './contract.ts';

export const MIN_GROUP = 5; // UC02 step 4: groups with fewer records are hidden

export class InsightService {
  identity: IdentityApi;
  knowledge: KnowledgeApi;
  specialist: SpecialistApi;
  audit: AuditApi;
  constructor(identity: IdentityApi, knowledge: KnowledgeApi, specialist: SpecialistApi, audit: AuditApi) {
    this.identity = identity;
    this.knowledge = knowledge;
    this.specialist = specialist;
    this.audit = audit;
  }

  /** UC01 with the access decision of UC16: internal users see all; partners and clients see only what they are permitted to see. */
  locate(actor: Person, q: string): LocateResult {
    const hits = q.trim() ? this.knowledge.searchPublished(q) : [];
    const mine = new Set(this.identity.listProjectsFor(actor).map((p) => p.id));
    const isClient = actor.roles.includes('client_representative');
    const isPartner = actor.roles.includes('partner');
    const external = isClient || isPartner;
    const allowed = hits.filter((h) => !external
      || (isClient && h.adoptedByProjects.some((p) => mine.has(p)))
      || (isPartner && h.sectionOwners.includes(actor.organisationId)));
    return { query: q, hiddenCount: hits.length - allowed.length,
      results: allowed.map((h) => ({ procedureId: h.procedureId, title: h.title, versionId: h.versionId, versionNo: h.versionNo, kind: h.kind,
        contentHash: h.contentHash, inspectOnly: isClient })) };
  }

  /** UC02: only the director; small groups are hidden. */
  metrics(actor: Person): Metrics {
    this.identity.requireRole(actor, 'director');
    const r = this.knowledge.reuseCounts();
    const all = this.specialist.allocations();
    const confirmed = all.filter((a) => a.status === 'confirmed');
    const offices = new Map<string, number>();
    for (const a of all) {
      const office = this.identity.getPerson(a.specialistId)?.office ?? 'unknown';
      offices.set(office, (offices.get(office) ?? 0) + 1);
    }
    const out: Metrics = { asOf: clock.iso(),
      reuse: { definition: 'Adoptions divided by published versions: how often a published version is taken into use by a project.',
        procedures: r.procedures, publishedVersions: r.publishedVersions, adoptions: r.adoptions,
        adoptionsPerPublishedVersion: r.publishedVersions ? Math.round((r.adoptions / r.publishedVersions) * 100) / 100 : 0 },
      allocation: { definition: 'Length of a confirmed assignment in hours, and the number of assignments per specialist office.',
        assignments: all.length, confirmed: confirmed.length,
        averageConfirmedHours: confirmed.length ? Math.round((confirmed.reduce((n, a) => n + a.hours, 0) / confirmed.length) * 10) / 10 : null,
        byOffice: [...offices].map(([office, n]) => n < MIN_GROUP ? { office, assignments: null, restricted: true } : { office, assignments: n, restricted: false }) },
      notImplemented: ['Duplication metric (needs the classification of UC02 extension 3a)'] };
    this.audit.record({ actorId: actor.id, action: 'metrics.viewed', entityType: 'metrics', entityId: 'reuse-allocation' });
    return out;
  }

  /** UC03: the manager of the project, or the client representative of the project in read-only form. */
  evidence(actor: Person, projectId: string): EvidenceReport {
    const project = this.identity.getProject(projectId);
    if (!project) throw notFound('Project');
    const isClient = actor.roles.includes('client_representative');
    this.identity.requireRole(actor, 'project_manager', 'client_representative');
    if (!this.identity.listProjectsFor(actor).some((p) => p.id === projectId))
      throw forbidden('NOT_A_MEMBER', 'You are not a member of this project');
    const k = this.knowledge.evidenceFor(projectId);
    const gaps: string[] = [];
    const procedures = k.adoptions.map((a) => {
      const valid = a.approvals.filter((x) => x.decision === 'approved' && x.hashMatches).length;
      if (valid < 2) gaps.push(`${a.title} v${a.versionNo}: only ${valid} valid approval(s) recorded.`);
      if (a.status === 'superseded') gaps.push(`${a.title} v${a.versionNo} has been superseded by a newer version.`);
      return { title: a.title, versionNo: a.versionNo, contentHash: a.contentHash, status: a.status, adoptedAt: a.adoptedAt,
        approvals: a.approvals.length, validApprovals: valid };
    });
    if (!procedures.length) gaps.push('No adopted procedure version is recorded for this project.');
    if (!k.exceptions.length) gaps.push('No exception record found.');
    const assignments = this.specialist.assignmentsFor(projectId).map((a) => {
      const cert = a.certificates.find((c) => c.name === a.requiredCertification);
      const covers = !a.requiredCertification || (!!cert && cert.validFrom <= a.startAt && cert.validTo >= a.endAt);
      if (a.status === 'confirmed' && !a.accepted) gaps.push(`Assignment of ${a.specialistName}: confirmed without a recorded client acceptance.`);
      if (a.status === 'confirmed' && !covers) gaps.push(`Assignment of ${a.specialistName}: certificate ${a.requiredCertification} does not cover the whole assignment.`);
      return { id: a.id, specialist: a.specialistName, status: a.status, startAt: a.startAt, endAt: a.endAt, clientAccepted: a.accepted,
        acceptedBy: a.acceptedBy, reservedSlots: a.reservedSlots, certificate: a.requiredCertification ? `${a.requiredCertification}${covers ? ' (covers the assignment)' : ' (does not cover the assignment)'}` : 'none required' };
    });
    this.audit.record({ actorId: actor.id, action: 'evidence.viewed', entityType: 'project', entityId: projectId });
    return { projectId, projectName: project.name, generatedAt: clock.iso(), readOnly: isClient, procedures, exceptions: k.exceptions, assignments, gaps };
  }
}
