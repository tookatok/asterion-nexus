import type { Db, Json } from '../../shared/kernel.ts';
import { badRequest, canonicalJson, clock, conflict, forbidden, inTx, newId, notFound, sha256 } from '../../shared/kernel.ts';
import type { AuditApi } from '../audit/contract.ts';
import type { IdentityApi, Person } from '../identity/contract.ts';
import type { Adoption, Approval, KnowledgeApi, PublishedHit, Procedure, ProcedureVersion, Section, SectionInput,
  TemporaryException, VersionKind, VersionSummary } from './contract.ts';

export const MAX_EXCEPTION_DAYS = 7; // decision D7
export const REQUIRED_APPROVALS = 2; // decision D6

const schema = `
CREATE TABLE IF NOT EXISTS knowledge_procedure (id TEXT PRIMARY KEY, title TEXT NOT NULL,
  owner_organisation_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge_version (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL REFERENCES knowledge_procedure(id),
  version_no INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('canonical','variant')), equipment_scope TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft','in_review','approved','published','superseded')),
  content_hash TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  submitted_at TEXT, published_at TEXT, base_version_id TEXT, UNIQUE (procedure_id, version_no));
CREATE TABLE IF NOT EXISTS knowledge_section (id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES knowledge_version(id),
  position INTEGER NOT NULL, heading TEXT NOT NULL, body TEXT NOT NULL, owner_organisation_id TEXT NOT NULL, author_id TEXT NOT NULL,
  UNIQUE (version_id, position));
CREATE TABLE IF NOT EXISTS knowledge_approval (id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES knowledge_version(id),
  reviewer_id TEXT NOT NULL, content_hash TEXT NOT NULL, decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  reason TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (version_id, reviewer_id, content_hash));
CREATE TABLE IF NOT EXISTS knowledge_exception (id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES knowledge_version(id),
  project_id TEXT NOT NULL, issued_by TEXT NOT NULL, reason TEXT NOT NULL, issued_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge_adoption (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, version_id TEXT NOT NULL REFERENCES knowledge_version(id),
  adopted_by TEXT NOT NULL, adopted_at TEXT NOT NULL);
-- Decision D3: a version that has left draft can never change its content.
CREATE TRIGGER IF NOT EXISTS section_frozen_update BEFORE UPDATE ON knowledge_section
  WHEN (SELECT status FROM knowledge_version WHERE id = OLD.version_id) <> 'draft'
  BEGIN SELECT RAISE(ABORT, 'sections of a submitted version are immutable'); END;
CREATE TRIGGER IF NOT EXISTS section_frozen_delete BEFORE DELETE ON knowledge_section
  WHEN (SELECT status FROM knowledge_version WHERE id = OLD.version_id) <> 'draft'
  BEGIN SELECT RAISE(ABORT, 'sections of a submitted version are immutable'); END;
CREATE TRIGGER IF NOT EXISTS section_frozen_insert BEFORE INSERT ON knowledge_section
  WHEN (SELECT status FROM knowledge_version WHERE id = NEW.version_id) <> 'draft'
  BEGIN SELECT RAISE(ABORT, 'sections of a submitted version are immutable'); END;`;

type Row = Record<string, any>;
const toProcedure = (r: Row): Procedure => ({ id: r.id, title: r.title, ownerOrganisationId: r.owner_organisation_id, createdAt: r.created_at });
const toVersion = (r: Row): ProcedureVersion => ({ id: r.id, procedureId: r.procedure_id, versionNo: r.version_no, kind: r.kind,
  equipmentScope: r.equipment_scope, status: r.status, contentHash: r.content_hash, createdBy: r.created_by, createdAt: r.created_at,
  submittedAt: r.submitted_at, publishedAt: r.published_at, baseVersionId: r.base_version_id });
const toSection = (r: Row): Section => ({ id: r.id, versionId: r.version_id, position: r.position, heading: r.heading, body: r.body,
  ownerOrganisationId: r.owner_organisation_id, authorId: r.author_id });
const toApproval = (r: Row): Approval => ({ id: r.id, versionId: r.version_id, reviewerId: r.reviewer_id, contentHash: r.content_hash,
  decision: r.decision, reason: r.reason, createdAt: r.created_at });
const toException = (r: Row): TemporaryException => ({ id: r.id, versionId: r.version_id, projectId: r.project_id, issuedBy: r.issued_by,
  reason: r.reason, issuedAt: r.issued_at, expiresAt: r.expires_at });

export class KnowledgeService implements KnowledgeApi {
  db: Db;
  identity: IdentityApi;
  audit: AuditApi;
  constructor(db: Db, identity: IdentityApi, audit: AuditApi) {
    this.db = db;
    this.identity = identity;
    this.audit = audit;
    db.exec(schema);
  }

  // ---------- reading ----------
  listProcedures(): (Procedure & { latestPublished: VersionSummary | null; versionCount: number })[] {
    const rows = this.db.prepare('SELECT * FROM knowledge_procedure ORDER BY title').all() as Row[];
    return rows.map((r) => ({ ...toProcedure(r), latestPublished: this.latestPublished(r.id) ?? null,
      versionCount: (this.db.prepare('SELECT COUNT(*) AS n FROM knowledge_version WHERE procedure_id = ?').get(r.id) as Row).n }));
  }
  getProcedure(id: string): Procedure & { versions: ProcedureVersion[] } {
    const r = this.db.prepare('SELECT * FROM knowledge_procedure WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw notFound('Procedure');
    const versions = (this.db.prepare('SELECT * FROM knowledge_version WHERE procedure_id = ? ORDER BY version_no DESC').all(id) as Row[]).map(toVersion);
    return { ...toProcedure(r), versions };
  }
  private versionRow(id: string): ProcedureVersion {
    const r = this.db.prepare('SELECT * FROM knowledge_version WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw notFound('Version');
    return toVersion(r);
  }
  getVersion(id: string) {
    const version = this.versionRow(id);
    const sections = (this.db.prepare('SELECT * FROM knowledge_section WHERE version_id = ? ORDER BY position').all(id) as Row[]).map(toSection);
    const approvals = (this.db.prepare('SELECT * FROM knowledge_approval WHERE version_id = ? ORDER BY created_at').all(id) as Row[]).map(toApproval);
    const exceptions = this.exceptionsFor(id);
    const valid = approvals.filter((a) => a.decision === 'approved' && a.contentHash === version.contentHash).length;
    return { ...version, sections, approvals, exceptions, validApprovals: valid, approvalsNeeded: REQUIRED_APPROVALS };
  }
  exceptionsFor(versionId: string): (TemporaryException & { active: boolean })[] {
    const now = clock.iso();
    return (this.db.prepare('SELECT * FROM knowledge_exception WHERE version_id = ? ORDER BY issued_at').all(versionId) as Row[])
      .map((r) => ({ ...toException(r), active: r.expires_at > now }));
  }
  getVersionSummary(versionId: string): VersionSummary | undefined {
    const r = this.db.prepare('SELECT * FROM knowledge_version WHERE id = ?').get(versionId) as Row | undefined;
    if (!r) return undefined;
    const v = toVersion(r);
    return { id: v.id, procedureId: v.procedureId, versionNo: v.versionNo, status: v.status, contentHash: v.contentHash, publishedAt: v.publishedAt };
  }
  latestPublished(procedureId: string, kind: VersionKind = 'canonical'): VersionSummary | undefined {
    const r = this.db.prepare(`SELECT id FROM knowledge_version WHERE procedure_id = ? AND kind = ? AND status = 'published'
      ORDER BY version_no DESC LIMIT 1`).get(procedureId, kind) as Row | undefined;
    return r ? this.getVersionSummary(r.id) : undefined;
  }

  // ---------- authoring (UC07) ----------
  createProcedure(actor: Person, title: string): Procedure {
    this.identity.requireRole(actor, 'author', 'knowledge_steward');
    const id = newId('prc');
    const createdAt = clock.iso();
    this.db.prepare('INSERT INTO knowledge_procedure VALUES (?,?,?,?)').run(id, title, actor.organisationId, createdAt);
    this.audit.record({ actorId: actor.id, action: 'procedure.created', entityType: 'procedure', entityId: id, details: { title } });
    return { id, title, ownerOrganisationId: actor.organisationId, createdAt };
  }

  createVersion(actor: Person, procedureId: string, input: { kind: VersionKind; equipmentScope?: string; baseVersionId?: string; sections?: SectionInput[] }): ProcedureVersion {
    this.identity.requireRole(actor, 'author');
    this.getProcedure(procedureId);
    if (input.kind === 'variant' && !input.equipmentScope) throw badRequest('VALIDATION', 'A variant needs an equipment scope');
    return inTx(this.db, () => {
      const next = (this.db.prepare('SELECT COALESCE(MAX(version_no),0)+1 AS n FROM knowledge_version WHERE procedure_id = ?').get(procedureId) as Row).n;
      const id = newId('ver');
      const createdAt = clock.iso();
      this.db.prepare(`INSERT INTO knowledge_version (id, procedure_id, version_no, kind, equipment_scope, status, created_by, created_at, base_version_id)
        VALUES (?,?,?,?,?, 'draft', ?,?,?)`).run(id, procedureId, next, input.kind, input.equipmentScope ?? '', actor.id, createdAt, input.baseVersionId ?? null);
      if (input.baseVersionId) {
        // The new draft starts from the base version and keeps the original authorship of unchanged sections.
        const base = this.versionRow(input.baseVersionId);
        if (base.procedureId !== procedureId) throw badRequest('VALIDATION', 'Base version belongs to another procedure');
        for (const s of this.sectionsOf(input.baseVersionId))
          this.db.prepare('INSERT INTO knowledge_section VALUES (?,?,?,?,?,?,?)').run(newId('sec'), id, s.position, s.heading, s.body, s.ownerOrganisationId, s.authorId);
      }
      if (input.sections) this.writeSections(actor, id, input.sections);
      this.audit.record({ actorId: actor.id, action: 'version.created', entityType: 'version', entityId: id, details: { procedureId, versionNo: next, kind: input.kind } });
      return this.versionRow(id);
    });
  }

  private sectionsOf(versionId: string): Section[] {
    return (this.db.prepare('SELECT * FROM knowledge_section WHERE version_id = ? ORDER BY position').all(versionId) as Row[]).map(toSection);
  }

  /** Replaces the sections of a draft. Unchanged sections keep their author; changed or new ones are credited to the actor. */
  private writeSections(actor: Person, versionId: string, input: SectionInput[]): void {
    const old = this.sectionsOf(versionId);
    this.db.prepare('DELETE FROM knowledge_section WHERE version_id = ?').run(versionId);
    input.forEach((s, i) => {
      if (!s.heading?.trim() || !s.body?.trim()) throw badRequest('VALIDATION', `Section ${i + 1} needs a heading and a body`);
      const prev = old[i];
      const same = prev && prev.heading === s.heading && prev.body === s.body;
      const author = same ? prev.authorId : actor.id;
      const owner = s.ownerOrganisationId ?? (same ? prev.ownerOrganisationId : actor.organisationId);
      this.db.prepare('INSERT INTO knowledge_section VALUES (?,?,?,?,?,?,?)').run(newId('sec'), versionId, i + 1, s.heading.trim(), s.body.trim(), owner, author);
    });
  }

  updateSections(actor: Person, versionId: string, sections: SectionInput[]): ProcedureVersion {
    this.identity.requireRole(actor, 'author');
    const v = this.versionRow(versionId);
    if (v.status !== 'draft') throw conflict('VERSION_IMMUTABLE', 'Only a draft can be edited; create a new version instead (D3)');
    inTx(this.db, () => this.writeSections(actor, versionId, sections));
    this.audit.record({ actorId: actor.id, action: 'version.edited', entityType: 'version', entityId: versionId, details: { sections: sections.length } });
    return v;
  }

  submit(actor: Person, versionId: string): ProcedureVersion {
    this.identity.requireRole(actor, 'author');
    const v = this.versionRow(versionId);
    if (v.status !== 'draft') throw conflict('NOT_A_DRAFT', 'Only a draft can be submitted for review');
    const sections = this.sectionsOf(versionId);
    if (sections.length === 0) throw badRequest('EMPTY_VERSION', 'A version needs at least one section');
    if (sections.some((s) => !s.ownerOrganisationId)) throw badRequest('NO_OWNER', 'Every section needs an owner (UC07 5a)');
    const hash = sha256(canonicalJson(sections.map((s) => [s.heading, s.body, s.ownerOrganisationId, s.authorId])));
    this.db.prepare(`UPDATE knowledge_version SET status = 'in_review', content_hash = ?, submitted_at = ? WHERE id = ?`).run(hash, clock.iso(), versionId);
    this.audit.record({ actorId: actor.id, action: 'version.submitted', entityType: 'version', entityId: versionId, details: { contentHash: hash } });
    return this.versionRow(versionId);
  }

  // ---------- review (UC08, UC18) ----------
  approve(actor: Person, versionId: string, input: { decision: 'approved' | 'rejected'; reason: string }): ProcedureVersion {
    this.identity.requireRole(actor, 'reviewer');
    const v = this.versionRow(versionId);
    if (v.status !== 'in_review') throw conflict('NOT_IN_REVIEW', 'This version is not open for review');
    if (!input.reason?.trim()) throw badRequest('REASON_REQUIRED', 'A reason is required with every decision (UC08 4)');
    // UC18: the reviewer must not be an author of any section (decision D6).
    const authors = new Set(this.sectionsOf(versionId).map((s) => s.authorId).concat(v.createdBy));
    if (authors.has(actor.id)) {
      this.audit.record({ actorId: actor.id, action: 'review.independence_failed', entityType: 'version', entityId: versionId });
      throw forbidden('NOT_INDEPENDENT', 'A contributor to this version cannot approve it (D6)');
    }
    const duplicate = this.db.prepare('SELECT 1 AS x FROM knowledge_approval WHERE version_id = ? AND reviewer_id = ? AND content_hash = ?').get(versionId, actor.id, v.contentHash);
    if (duplicate) throw conflict('ALREADY_REVIEWED', 'You already reviewed this version');
    inTx(this.db, () => {
      this.db.prepare('INSERT INTO knowledge_approval VALUES (?,?,?,?,?,?,?)')
        .run(newId('apr'), versionId, actor.id, v.contentHash, input.decision, input.reason.trim(), clock.iso());
      if (input.decision === 'rejected') {
        // Rejection returns the version to draft; earlier approvals stop counting because they are bound to the old hash.
        this.db.prepare(`UPDATE knowledge_version SET status = 'draft', content_hash = '' WHERE id = ?`).run(versionId);
      } else {
        const n = (this.db.prepare(`SELECT COUNT(*) AS n FROM knowledge_approval WHERE version_id = ? AND content_hash = ? AND decision = 'approved'`)
          .get(versionId, v.contentHash) as Row).n;
        if (n >= REQUIRED_APPROVALS) this.db.prepare(`UPDATE knowledge_version SET status = 'approved' WHERE id = ?`).run(versionId);
      }
    });
    this.audit.record({ actorId: actor.id, action: `review.${input.decision}`, entityType: 'version', entityId: versionId, details: { reason: input.reason } });
    return this.versionRow(versionId);
  }

  // ---------- publication (UC09, D5) ----------
  publish(actor: Person, versionId: string): { version: ProcedureVersion; notifiedProjects: string[] } {
    const v = this.versionRow(versionId);
    // Decision D5: the steward owns the canonical text; the regional lead (supervisor) ratifies variants.
    this.identity.requireRole(actor, v.kind === 'canonical' ? 'knowledge_steward' : 'supervisor');
    if (v.status !== 'approved') throw conflict('NOT_APPROVED', `Version needs ${REQUIRED_APPROVALS} independent approvals before publication`);
    return inTx(this.db, () => {
      const previous = this.db.prepare(`SELECT id FROM knowledge_version WHERE procedure_id = ? AND kind = ? AND equipment_scope = ? AND status = 'published'`)
        .all(v.procedureId, v.kind, v.equipmentScope) as Row[];
      // The previous version stays readable ('superseded'); projects keep using it until their manager adopts the new one.
      for (const p of previous) this.db.prepare(`UPDATE knowledge_version SET status = 'superseded' WHERE id = ?`).run(p.id);
      this.db.prepare(`UPDATE knowledge_version SET status = 'published', published_at = ? WHERE id = ?`).run(clock.iso(), versionId);
      const projects = new Set<string>();
      for (const p of previous)
        for (const a of this.db.prepare('SELECT DISTINCT project_id FROM knowledge_adoption WHERE version_id = ?').all(p.id) as Row[]) projects.add(a.project_id);
      this.audit.record({ actorId: actor.id, action: 'version.published', entityType: 'version', entityId: versionId, details: { notifiedProjects: [...projects] } });
      return { version: this.versionRow(versionId), notifiedProjects: [...projects] };
    });
  }

  // ---------- temporary exception (UC20, D7) ----------
  issueException(actor: Person, versionId: string, input: { projectId: string; reason: string; days?: number }): TemporaryException {
    this.identity.requireRole(actor, 'supervisor');
    const v = this.versionRow(versionId);
    if (v.status !== 'in_review') throw conflict('NOT_IN_REVIEW', 'An exception is only possible while a review is open');
    const days = input.days ?? MAX_EXCEPTION_DAYS;
    if (!Number.isFinite(days) || days < 1 || days > MAX_EXCEPTION_DAYS)
      throw badRequest('EXCEPTION_TOO_LONG', `An exception lasts between 1 and ${MAX_EXCEPTION_DAYS} days (D7)`);
    if (!this.identity.getProject(input.projectId)) throw notFound('Project');
    if (!input.reason?.trim()) throw badRequest('REASON_REQUIRED', 'A reason is required');
    const issuedAt = clock.now();
    const expiresAt = new Date(issuedAt.getTime() + days * 86_400_000).toISOString();
    const id = newId('exc');
    this.db.prepare('INSERT INTO knowledge_exception VALUES (?,?,?,?,?,?,?)').run(id, versionId, input.projectId, actor.id, input.reason.trim(), issuedAt.toISOString(), expiresAt);
    this.audit.record({ actorId: actor.id, action: 'exception.issued', entityType: 'version', entityId: versionId, details: { projectId: input.projectId, expiresAt } });
    return { id, versionId, projectId: input.projectId, issuedBy: actor.id, reason: input.reason.trim(), issuedAt: issuedAt.toISOString(), expiresAt };
  }

  // ---------- adoption (UC09 step 4) ----------
  adopt(actor: Person, projectId: string, versionId: string): Adoption {
    this.identity.requireRole(actor, 'project_manager');
    this.identity.requireMember(actor, projectId);
    const v = this.versionRow(versionId);
    if (v.status !== 'published') throw conflict('NOT_PUBLISHED', 'Only a published version can be adopted');
    const id = newId('ado');
    const adoptedAt = clock.iso();
    this.db.prepare('INSERT INTO knowledge_adoption VALUES (?,?,?,?,?)').run(id, projectId, versionId, actor.id, adoptedAt);
    this.audit.record({ actorId: actor.id, action: 'version.adopted', entityType: 'project', entityId: projectId, details: { versionId } });
    return { id, projectId, versionId, adoptedBy: actor.id, adoptedAt };
  }

  /** Current adoption per procedure for a project, with a flag when a newer version has been published. */
  adoptionsFor(projectId: string) {
    const rows = this.db.prepare(`SELECT a.*, v.procedure_id, v.version_no, v.kind, v.equipment_scope, p.title
      FROM knowledge_adoption a JOIN knowledge_version v ON v.id = a.version_id JOIN knowledge_procedure p ON p.id = v.procedure_id
      WHERE a.project_id = ? ORDER BY a.adopted_at DESC, a.rowid DESC`).all(projectId) as Row[];
    const seen = new Set<string>();
    const out = [];
    for (const r of rows) {
      const key = `${r.procedure_id}|${r.kind}|${r.equipment_scope}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const latest = this.latestPublished(r.procedure_id, r.kind);
      out.push({ id: r.id, versionId: r.version_id, title: r.title, versionNo: r.version_no, kind: r.kind, equipmentScope: r.equipment_scope,
        adoptedAt: r.adopted_at, newerVersion: latest && latest.versionNo > r.version_no ? latest : null });
    }
    return out;
  }

  // ---------- read models for the insight component (UC01, UC02, UC03) ----------
  searchPublished(q: string): PublishedHit[] {
    const like = `%${q.trim().toLowerCase().replace(/[%_]/g, '')}%`;
    const rows = this.db.prepare(`SELECT DISTINCT v.id FROM knowledge_version v JOIN knowledge_procedure p ON p.id = v.procedure_id
      LEFT JOIN knowledge_section s ON s.version_id = v.id
      WHERE v.status = 'published' AND (lower(p.title) LIKE ?1 OR lower(s.heading) LIKE ?1 OR lower(s.body) LIKE ?1) ORDER BY p.title`).all(like) as Row[];
    return rows.map((r) => {
      const v = this.versionRow(r.id);
      const p = this.db.prepare('SELECT title FROM knowledge_procedure WHERE id = ?').get(v.procedureId) as Row;
      const projects = (this.db.prepare('SELECT DISTINCT project_id FROM knowledge_adoption WHERE version_id = ?').all(v.id) as Row[]).map((x) => x.project_id);
      const owners = (this.db.prepare('SELECT DISTINCT owner_organisation_id FROM knowledge_section WHERE version_id = ?').all(v.id) as Row[]).map((x) => x.owner_organisation_id);
      return { procedureId: v.procedureId, title: p.title, versionId: v.id, versionNo: v.versionNo, kind: v.kind, contentHash: v.contentHash,
        publishedAt: v.publishedAt, adoptedByProjects: projects, sectionOwners: owners };
    });
  }
  reuseCounts() {
    const n = (sql: string) => (this.db.prepare(sql).get() as Row).n as number;
    return { procedures: n('SELECT COUNT(*) AS n FROM knowledge_procedure'),
      publishedVersions: n("SELECT COUNT(*) AS n FROM knowledge_version WHERE status IN ('published','superseded')"),
      adoptions: n('SELECT COUNT(*) AS n FROM knowledge_adoption'),
      adoptingProjects: n('SELECT COUNT(DISTINCT project_id) AS n FROM knowledge_adoption') };
  }
  evidenceFor(projectId: string) {
    const adoptions = (this.db.prepare(`SELECT a.version_id, a.adopted_at FROM knowledge_adoption a WHERE a.project_id = ? ORDER BY a.adopted_at, a.rowid`).all(projectId) as Row[])
      .map((a) => {
        const v = this.versionRow(a.version_id);
        const title = (this.db.prepare('SELECT title FROM knowledge_procedure WHERE id = ?').get(v.procedureId) as Row).title as string;
        const approvals = (this.db.prepare('SELECT * FROM knowledge_approval WHERE version_id = ? ORDER BY created_at').all(v.id) as Row[]).map(toApproval)
          .map((x) => ({ reviewerId: x.reviewerId, decision: x.decision, hashMatches: x.contentHash === v.contentHash, at: x.createdAt }));
        return { versionId: v.id, title, versionNo: v.versionNo, contentHash: v.contentHash, status: v.status, adoptedAt: a.adopted_at, approvals };
      });
    const exceptions = (this.db.prepare('SELECT * FROM knowledge_exception WHERE project_id = ? ORDER BY issued_at').all(projectId) as Row[]).map(toException)
      .map((e) => ({ versionId: e.versionId, issuedBy: e.issuedBy, reason: e.reason, issuedAt: e.issuedAt, expiresAt: e.expiresAt }));
    return { adoptions, exceptions };
  }
}
