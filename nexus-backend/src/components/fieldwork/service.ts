import type { Db } from '../../shared/kernel.ts';
import { badRequest, canonicalJson, clock, conflict, forbidden, inTx, newId, notFound, sha256 } from '../../shared/kernel.ts';
import type { AuditApi } from '../audit/contract.ts';
import type { IdentityApi, Person } from '../identity/contract.ts';
import type { KnowledgeApi } from '../knowledge/contract.ts';
import type { ConsolidatedRecord, FindingContent, InspectionRecord, Revision, SignedSnapshot, Submission } from './contract.ts';

const schema = `
CREATE TABLE IF NOT EXISTS fieldwork_record (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, engineer_id TEXT NOT NULL, site TEXT NOT NULL,
  guidance_version_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','conflict')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fieldwork_revision (id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES fieldwork_record(id), revision_no INTEGER NOT NULL,
  base_revision_no INTEGER NOT NULL, content TEXT NOT NULL, content_hash TEXT NOT NULL, author_id TEXT NOT NULL, created_at TEXT NOT NULL,
  flags TEXT NOT NULL DEFAULT '', merged_from TEXT NOT NULL DEFAULT '', UNIQUE (record_id, revision_no));
CREATE TABLE IF NOT EXISTS fieldwork_submission (client_key TEXT PRIMARY KEY, record_id TEXT NOT NULL, revision_id TEXT NOT NULL,
  content_hash TEXT NOT NULL, received_at TEXT NOT NULL, receipt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fieldwork_snapshot (id TEXT PRIMARY KEY, record_id TEXT NOT NULL, revision_no INTEGER NOT NULL, signatory TEXT NOT NULL,
  content_hash TEXT NOT NULL, signed_at TEXT NOT NULL, UNIQUE (record_id, revision_no));
-- Decision D16: revisions, submissions and signed snapshots are append-only; later work can only add a revision.
CREATE TRIGGER IF NOT EXISTS revision_no_update BEFORE UPDATE ON fieldwork_revision BEGIN SELECT RAISE(ABORT, 'revisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS revision_no_delete BEFORE DELETE ON fieldwork_revision BEGIN SELECT RAISE(ABORT, 'revisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS submission_no_update BEFORE UPDATE ON fieldwork_submission BEGIN SELECT RAISE(ABORT, 'submissions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS submission_no_delete BEFORE DELETE ON fieldwork_submission BEGIN SELECT RAISE(ABORT, 'submissions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS snapshot_no_update BEFORE UPDATE ON fieldwork_snapshot BEGIN SELECT RAISE(ABORT, 'signed snapshots are immutable'); END;
CREATE TRIGGER IF NOT EXISTS snapshot_no_delete BEFORE DELETE ON fieldwork_snapshot BEGIN SELECT RAISE(ABORT, 'signed snapshots are immutable'); END;`;

type Row = Record<string, any>;
const toRecord = (r: Row): InspectionRecord => ({ id: r.id, projectId: r.project_id, engineerId: r.engineer_id, site: r.site,
  guidanceVersionId: r.guidance_version_id, status: r.status, createdAt: r.created_at });
const toRevision = (r: Row): Revision => ({ id: r.id, recordId: r.record_id, revisionNo: r.revision_no, baseRevisionNo: r.base_revision_no,
  content: JSON.parse(r.content), contentHash: r.content_hash, authorId: r.author_id, createdAt: r.created_at,
  flags: r.flags ? String(r.flags).split(',') : [], mergedFrom: r.merged_from ? String(r.merged_from).split(',').map(Number) : [] });
const toSnapshot = (r: Row): SignedSnapshot => ({ id: r.id, recordId: r.record_id, revisionNo: r.revision_no, signatory: r.signatory,
  contentHash: r.content_hash, signedAt: r.signed_at });

export function validateContent(c: any): FindingContent {
  if (!c || typeof c !== 'object') throw badRequest('VALIDATION', 'content must be an object');
  const notes = typeof c.notes === 'string' ? c.notes : '';
  const findings: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.findings ?? {})) {
    if (typeof v !== 'string') throw badRequest('VALIDATION', `finding "${k}" must be text`);
    findings[k] = v;
  }
  if (!notes && Object.keys(findings).length === 0) throw badRequest('VALIDATION', 'A record needs notes or at least one finding');
  return { notes, findings };
}

export class FieldWorkService {
  db: Db;
  identity: IdentityApi;
  audit: AuditApi;
  knowledge: KnowledgeApi;
  constructor(db: Db, identity: IdentityApi, audit: AuditApi, knowledge: KnowledgeApi) {
    this.db = db;
    this.identity = identity;
    this.audit = audit;
    this.knowledge = knowledge;
    db.exec(schema);
  }

  private recordRow(id: string): InspectionRecord {
    const r = this.db.prepare('SELECT * FROM fieldwork_record WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw notFound('Inspection record');
    return toRecord(r);
  }
  private revisions(recordId: string): Revision[] {
    return (this.db.prepare('SELECT * FROM fieldwork_revision WHERE record_id = ? ORDER BY revision_no').all(recordId) as Row[]).map(toRevision);
  }

  /** UC11 step 1: the engineer prepares the inspection while online and downloads the guidance version. */
  createRecord(actor: Person, input: { projectId: string; site: string; guidanceVersionId: string }): InspectionRecord {
    this.identity.requireRole(actor, 'field_engineer');
    this.identity.requireMember(actor, input.projectId);
    const g = this.knowledge.getVersionSummary(input.guidanceVersionId);
    if (!g) throw notFound('Guidance version');
    if (!['published', 'superseded'].includes(g.status)) throw conflict('GUIDANCE_NOT_PUBLISHED', 'Guidance must be a published version');
    const id = newId('rec');
    const createdAt = clock.iso();
    this.db.prepare(`INSERT INTO fieldwork_record VALUES (?,?,?,?,?, 'open', ?)`).run(id, input.projectId, actor.id, input.site, input.guidanceVersionId, createdAt);
    this.audit.record({ actorId: actor.id, action: 'record.created', entityType: 'record', entityId: id, details: input });
    return { id, projectId: input.projectId, engineerId: actor.id, site: input.site, guidanceVersionId: input.guidanceVersionId, status: 'open', createdAt };
  }

  list(actor: Person, projectId?: string) {
    const rows = this.db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM fieldwork_revision v WHERE v.record_id = r.id) AS revisions
      FROM fieldwork_record r WHERE (?1 IS NULL OR r.project_id = ?1) ORDER BY r.created_at DESC`).all(projectId ?? null) as Row[];
    const visible = rows.filter((r) => actor.roles.includes('director') || actor.roles.includes('security_officer') || this.isMember(actor, r.project_id));
    return visible.map((r) => ({ ...toRecord(r), revisions: r.revisions }));
  }
  private isMember(actor: Person, projectId: string): boolean {
    try { this.identity.requireMember(actor, projectId); return true; } catch { return false; }
  }

  get(actor: Person, recordId: string) {
    const record = this.recordRow(recordId);
    if (!this.isMember(actor, record.projectId) && !actor.roles.includes('security_officer')) throw forbidden('NOT_A_MEMBER', 'You are not a member of this project');
    const revisions = this.revisions(recordId);
    const snapshots = (this.db.prepare('SELECT * FROM fieldwork_snapshot WHERE record_id = ? ORDER BY revision_no').all(recordId) as Row[]).map(toSnapshot);
    const guidance = this.knowledge.getVersionSummary(record.guidanceVersionId);
    return { ...record, guidance, revisions, snapshots, consolidated: this.consolidate(recordId, revisions) };
  }

  /** Derived view (D16): the newest revision that is not an unresolved concurrent revision. */
  consolidate(recordId: string, revisions = this.revisions(recordId)): ConsolidatedRecord {
    const lastResolution = Math.max(0, ...revisions.filter((r) => r.flags.includes('resolution')).map((r) => r.revisionNo));
    const unresolved = revisions.filter((r) => r.flags.includes('concurrent') && r.revisionNo > lastResolution).map((r) => r.revisionNo);
    const usable = revisions.filter((r) => !unresolved.includes(r.revisionNo));
    const base = usable[usable.length - 1];
    return { recordId, basedOnRevision: base?.revisionNo ?? 0, content: base?.content ?? null, unresolvedConflicts: unresolved };
  }

  /** UC12 + UC19: idempotent upload. The same key with the same content returns the original receipt. */
  submit(actor: Person, recordId: string, input: { clientKey: string; baseRevisionNo: number; content: unknown }) {
    this.identity.requireRole(actor, 'field_engineer');
    const record = this.recordRow(recordId);
    this.identity.requireMember(actor, record.projectId);
    const key = String(input.clientKey ?? '').trim();
    if (key.length < 8 || key.length > 80) throw badRequest('VALIDATION', 'clientKey must be 8 to 80 characters');
    const content = validateContent(input.content);
    const hash = sha256(canonicalJson(content));
    const existing = this.db.prepare('SELECT * FROM fieldwork_submission WHERE client_key = ?').get(key) as Row | undefined;
    if (existing) {
      if (existing.content_hash === hash && existing.record_id === recordId)
        return { duplicate: true, receipt: existing.receipt as string, revisionNo: (this.db.prepare('SELECT revision_no FROM fieldwork_revision WHERE id = ?').get(existing.revision_id) as Row).revision_no as number, flags: [] as string[] };
      throw conflict('KEY_REUSED', 'This upload key was already used with different content (UC19 2b)');
    }
    return inTx(this.db, () => {
      const latest = (this.db.prepare('SELECT COALESCE(MAX(revision_no),0) AS n FROM fieldwork_revision WHERE record_id = ?').get(recordId) as Row).n as number;
      const base = Number.isInteger(input.baseRevisionNo) ? input.baseRevisionNo : 0;
      if (base < 0 || base > latest) throw badRequest('VALIDATION', 'baseRevisionNo is not a known revision');
      const flags: string[] = [];
      if (base < latest) flags.push('concurrent'); // another team revised the record meanwhile (UC22)
      const g = this.knowledge.getVersionSummary(record.guidanceVersionId);
      if (g?.status === 'superseded') flags.push('superseded_guidance_used'); // UC12 4a
      const revisionNo = latest + 1;
      const revId = newId('rev');
      const now = clock.iso();
      this.db.prepare('INSERT INTO fieldwork_revision VALUES (?,?,?,?,?,?,?,?,?,?)').run(revId, recordId, revisionNo, base, JSON.stringify(content), hash, actor.id, now, flags.join(','), '');
      const receipt = `RCPT-${hash.slice(0, 8).toUpperCase()}-${revisionNo}`;
      this.db.prepare('INSERT INTO fieldwork_submission VALUES (?,?,?,?,?,?)').run(key, recordId, revId, hash, now, receipt);
      if (flags.includes('concurrent')) this.db.prepare(`UPDATE fieldwork_record SET status = 'conflict' WHERE id = ?`).run(recordId);
      this.audit.record({ actorId: actor.id, action: 'record.submitted', entityType: 'record', entityId: recordId, details: { revisionNo, flags } });
      return { duplicate: false, receipt, revisionNo, flags };
    });
  }

  /** UC13: the signed snapshot freezes one revision; later changes can only add new revisions. */
  sign(actor: Person, recordId: string, input: { revisionNo: number; signatory: string }): SignedSnapshot {
    this.identity.requireRole(actor, 'field_engineer');
    const record = this.recordRow(recordId);
    this.identity.requireMember(actor, record.projectId);
    const rev = this.revisions(recordId).find((r) => r.revisionNo === input.revisionNo);
    if (!rev) throw notFound('Revision');
    if (!input.signatory?.trim()) throw badRequest('VALIDATION', 'Name of the client signatory is required');
    const exists = this.db.prepare('SELECT 1 AS x FROM fieldwork_snapshot WHERE record_id = ? AND revision_no = ?').get(recordId, rev.revisionNo);
    if (exists) throw conflict('ALREADY_SIGNED', 'This revision is already signed');
    const id = newId('snp');
    const signedAt = clock.iso();
    this.db.prepare('INSERT INTO fieldwork_snapshot VALUES (?,?,?,?,?,?)').run(id, recordId, rev.revisionNo, input.signatory.trim(), rev.contentHash, signedAt);
    this.audit.record({ actorId: actor.id, action: 'record.signed', entityType: 'record', entityId: recordId, details: { revisionNo: rev.revisionNo } });
    return { id, recordId, revisionNo: rev.revisionNo, signatory: input.signatory.trim(), contentHash: rev.contentHash, signedAt };
  }

  /** UC22: the manager merges concurrent revisions into a new revision; signed snapshots stay untouched. */
  resolveConflict(actor: Person, recordId: string, mergedContent: unknown) {
    this.identity.requireRole(actor, 'project_manager');
    const record = this.recordRow(recordId);
    this.identity.requireMember(actor, record.projectId);
    if (record.status !== 'conflict') throw conflict('NO_CONFLICT', 'This record has no unresolved conflict');
    const content = validateContent(mergedContent);
    return inTx(this.db, () => {
      const revisions = this.revisions(recordId);
      const view = this.consolidate(recordId, revisions);
      const latest = revisions[revisions.length - 1].revisionNo;
      const hash = sha256(canonicalJson(content));
      const no = latest + 1;
      const merged = [view.basedOnRevision, ...view.unresolvedConflicts].join(',');
      this.db.prepare('INSERT INTO fieldwork_revision VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('rev'), recordId, no, latest, JSON.stringify(content), hash, actor.id, clock.iso(), 'resolution', merged);
      this.db.prepare(`UPDATE fieldwork_record SET status = 'open' WHERE id = ?`).run(recordId);
      this.audit.record({ actorId: actor.id, action: 'record.conflict_resolved', entityType: 'record', entityId: recordId, details: { revisionNo: no, mergedFrom: merged } });
      return { revisionNo: no, mergedFrom: merged.split(',').map(Number) };
    });
  }
}
