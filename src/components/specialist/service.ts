import type { Db } from '../../shared/kernel.ts';
import { badRequest, clock, conflict, forbidden, inTx, newId, notFound } from '../../shared/kernel.ts';
import type { AuditApi } from '../audit/contract.ts';
import type { IdentityApi, Person } from '../identity/contract.ts';
import type { Assignment, Certification, ClientAcceptance, Eligibility, SearchCriteria, Specialist, SpecialistApi } from './contract.ts';

const HOUR = 3_600_000;
const MAX_HOURS = 24 * 31;

const schema = `
CREATE TABLE IF NOT EXISTS specialist_profile (person_id TEXT PRIMARY KEY, skills TEXT NOT NULL, experience_years INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS specialist_certification (id TEXT PRIMARY KEY, specialist_id TEXT NOT NULL REFERENCES specialist_profile(person_id),
  name TEXT NOT NULL, valid_from TEXT NOT NULL, valid_to TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS specialist_assignment (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, specialist_id TEXT NOT NULL REFERENCES specialist_profile(person_id),
  requested_by TEXT NOT NULL, skill TEXT NOT NULL, required_certification TEXT NOT NULL DEFAULT '', start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('proposed','accepted','confirmed','pending_approval','cancelled')),
  permissions_status TEXT NOT NULL DEFAULT 'not_issued', acknowledged_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS specialist_acceptance (id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES specialist_assignment(id),
  specialist_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('requested','accepted','declined','void')), decided_by TEXT NOT NULL DEFAULT '', decided_at TEXT);
CREATE TABLE IF NOT EXISTS specialist_reservation (id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES specialist_assignment(id),
  status TEXT NOT NULL CHECK (status IN ('confirmed','released')), created_at TEXT NOT NULL);
-- Decision D10: the primary key makes a second claim on the same hour impossible, even under concurrent requests.
CREATE TABLE IF NOT EXISTS specialist_time_slot (specialist_id TEXT NOT NULL, slot_start TEXT NOT NULL,
  reservation_id TEXT NOT NULL REFERENCES specialist_reservation(id), PRIMARY KEY (specialist_id, slot_start));`;

type Row = Record<string, any>;
const toAssignment = (r: Row): Assignment => ({ id: r.id, projectId: r.project_id, specialistId: r.specialist_id, requestedBy: r.requested_by,
  skill: r.skill, requiredCertification: r.required_certification, startAt: r.start_at, endAt: r.end_at, status: r.status,
  permissionsStatus: r.permissions_status, acknowledgedAt: r.acknowledged_at, createdAt: r.created_at });
const toCert = (r: Row): Certification => ({ id: r.id, specialistId: r.specialist_id, name: r.name, validFrom: r.valid_from, validTo: r.valid_to });
const toAcceptance = (r: Row): ClientAcceptance => ({ id: r.id, assignmentId: r.assignment_id, specialistId: r.specialist_id, status: r.status,
  decidedBy: r.decided_by, decidedAt: r.decided_at });

/** Hour-aligned slot starts covering [start, end). */
export function slotsBetween(startAt: string, endAt: string): string[] {
  const s = Date.parse(startAt);
  const e = Date.parse(endAt);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) throw badRequest('BAD_INTERVAL', 'End must be after start');
  if (s % HOUR !== 0 || e % HOUR !== 0) throw badRequest('NOT_HOUR_ALIGNED', 'Reservations are made in whole one-hour slots (D10)');
  const n = (e - s) / HOUR;
  if (n > MAX_HOURS) throw badRequest('INTERVAL_TOO_LONG', `An assignment can cover at most ${MAX_HOURS} hours`);
  return Array.from({ length: n }, (_, i) => new Date(s + i * HOUR).toISOString());
}

export class SpecialistService implements SpecialistApi {
  db: Db;
  identity: IdentityApi;
  audit: AuditApi;
  constructor(db: Db, identity: IdentityApi, audit: AuditApi) {
    this.db = db;
    this.identity = identity;
    this.audit = audit;
    db.exec(schema);
  }

  // ---------- administration (HR data is simulated, D18) ----------
  registerSpecialist(personId: string, skills: string[], experienceYears: number): Specialist {
    this.identity.requirePerson(personId);
    this.db.prepare('INSERT INTO specialist_profile VALUES (?,?,?)').run(personId, skills.join(','), experienceYears);
    return { personId, skills, experienceYears };
  }
  addCertification(actor: Person | null, specialistId: string, c: { name: string; validFrom: string; validTo: string }): Certification {
    if (actor) this.identity.requireRole(actor, 'security_officer', 'project_manager');
    const id = newId('crt');
    this.db.prepare('INSERT INTO specialist_certification VALUES (?,?,?,?,?)').run(id, specialistId, c.name, c.validFrom, c.validTo);
    if (actor) this.audit.record({ actorId: actor.id, action: 'certification.added', entityType: 'specialist', entityId: specialistId, details: c });
    return { id, specialistId, ...c };
  }

  // ---------- reading ----------
  listSpecialists() {
    const rows = this.db.prepare('SELECT * FROM specialist_profile').all() as Row[];
    return rows.map((r) => this.profile(r.person_id)).filter((x): x is NonNullable<typeof x> => !!x);
  }
  profile(personId: string) {
    const r = this.db.prepare('SELECT * FROM specialist_profile WHERE person_id = ?').get(personId) as Row | undefined;
    if (!r) return undefined;
    const person = this.identity.getPerson(personId);
    const certs = (this.db.prepare('SELECT * FROM specialist_certification WHERE specialist_id = ? ORDER BY valid_to').all(personId) as Row[]).map(toCert);
    return { personId, name: person?.name ?? personId, skills: r.skills ? String(r.skills).split(',') : [], experienceYears: r.experience_years, certifications: certs };
  }

  /** Eligibility (UC17, decision D9): experience, certificates valid for the WHOLE interval, availability. */
  eligibility(specialistId: string, c: SearchCriteria, ignoreAssignmentId?: string): Eligibility {
    const p = this.profile(specialistId);
    if (!p) return { eligible: false, reasons: ['Unknown specialist'] };
    const reasons: string[] = [];
    if (!p.skills.includes(c.skill)) reasons.push(`Does not offer the skill "${c.skill}"`);
    if (c.minExperienceYears && p.experienceYears < c.minExperienceYears) reasons.push(`Has ${p.experienceYears} years of experience, ${c.minExperienceYears} needed`);
    if (c.requiredCertification) {
      const covering = p.certifications.find((x) => x.name === c.requiredCertification && x.validFrom <= c.startAt && x.validTo >= c.endAt);
      if (!covering) {
        const any = p.certifications.find((x) => x.name === c.requiredCertification);
        reasons.push(any ? `Certificate "${c.requiredCertification}" is valid only until ${any.validTo.slice(0, 10)}, which does not cover the whole assignment`
          : `Does not hold the certificate "${c.requiredCertification}"`);
      }
    }
    const taken = this.takenSlots(specialistId, c.startAt, c.endAt, ignoreAssignmentId);
    if (taken > 0) reasons.push(`${taken} hour slot(s) in this interval are already reserved`);
    return { eligible: reasons.length === 0, reasons };
  }
  private takenSlots(specialistId: string, startAt: string, endAt: string, ignoreAssignmentId?: string): number {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM specialist_time_slot t JOIN specialist_reservation r ON r.id = t.reservation_id
      WHERE t.specialist_id = ? AND t.slot_start >= ? AND t.slot_start < ? AND (? IS NULL OR r.assignment_id <> ?)`)
      .get(specialistId, startAt, endAt, ignoreAssignmentId ?? null, ignoreAssignmentId ?? null) as Row).n;
  }
  search(c: SearchCriteria) {
    slotsBetween(c.startAt, c.endAt);
    return this.listSpecialists().map((s) => ({ ...s, eligibility: this.eligibility(s.personId, c) }))
      .sort((a, b) => Number(b.eligibility.eligible) - Number(a.eligibility.eligible) || b.experienceYears - a.experienceYears);
  }

  // ---------- assignment (UC05) ----------
  private assignmentRow(id: string): Assignment {
    const r = this.db.prepare('SELECT * FROM specialist_assignment WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw notFound('Assignment');
    return toAssignment(r);
  }
  getAssignment(id: string) {
    const a = this.assignmentRow(id);
    const acceptances = (this.db.prepare('SELECT * FROM specialist_acceptance WHERE assignment_id = ? ORDER BY rowid').all(id) as Row[]).map(toAcceptance);
    const reservations = (this.db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM specialist_time_slot t WHERE t.reservation_id = r.id) AS slots
      FROM specialist_reservation r WHERE assignment_id = ? ORDER BY r.rowid`).all(id) as Row[])
      .map((r) => ({ id: r.id, assignmentId: r.assignment_id, status: r.status, createdAt: r.created_at, slots: r.slots }));
    return { ...a, specialistName: this.identity.getPerson(a.specialistId)?.name ?? a.specialistId, acceptances, reservations };
  }
  listAssignments(projectId?: string) {
    const rows = this.db.prepare('SELECT id FROM specialist_assignment WHERE (?1 IS NULL OR project_id = ?1) ORDER BY created_at DESC').all(projectId ?? null) as Row[];
    return rows.map((r) => this.getAssignment(r.id));
  }

  propose(actor: Person, input: { projectId: string; specialistId: string; skill: string; requiredCertification?: string; startAt: string; endAt: string }): Assignment {
    this.identity.requireRole(actor, 'project_manager');
    this.identity.requireMember(actor, input.projectId);
    slotsBetween(input.startAt, input.endAt);
    const e = this.eligibility(input.specialistId, { skill: input.skill, requiredCertification: input.requiredCertification, startAt: input.startAt, endAt: input.endAt });
    if (!e.eligible) throw conflict('NOT_ELIGIBLE', 'The specialist is not eligible for this assignment', e.reasons);
    return inTx(this.db, () => {
      const id = newId('asg');
      this.db.prepare(`INSERT INTO specialist_assignment (id, project_id, specialist_id, requested_by, skill, required_certification, start_at, end_at, status, created_at)
        VALUES (?,?,?,?,?,?,?,?,'proposed',?)`).run(id, input.projectId, input.specialistId, actor.id, input.skill, input.requiredCertification ?? '', input.startAt, input.endAt, clock.iso());
      this.db.prepare(`INSERT INTO specialist_acceptance (id, assignment_id, specialist_id, status) VALUES (?,?,?, 'requested')`).run(newId('acc'), id, input.specialistId);
      this.audit.record({ actorId: actor.id, action: 'assignment.proposed', entityType: 'assignment', entityId: id, details: input });
      return this.assignmentRow(id);
    });
  }

  /** The client's decision is relayed by the project manager (the client representative is not a Nexus user). */
  decideAcceptance(actor: Person, assignmentId: string, input: { decision: 'accepted' | 'declined'; decidedBy: string }) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (!['proposed', 'pending_approval'].includes(a.status)) throw conflict('WRONG_STATE', `Assignment is ${a.status}`);
    if (!input.decidedBy?.trim()) throw badRequest('VALIDATION', 'Name the client representative who decided');
    inTx(this.db, () => {
      this.db.prepare(`UPDATE specialist_acceptance SET status = ?, decided_by = ?, decided_at = ? WHERE assignment_id = ? AND specialist_id = ? AND status = 'requested'`)
        .run(input.decision, input.decidedBy.trim(), clock.iso(), assignmentId, a.specialistId);
      // UC05 5a: a refusal removes the candidate; the manager starts again with another proposal.
      this.db.prepare('UPDATE specialist_assignment SET status = ? WHERE id = ?').run(input.decision === 'accepted' ? 'accepted' : 'cancelled', assignmentId);
    });
    this.audit.record({ actorId: actor.id, action: `acceptance.${input.decision}`, entityType: 'assignment', entityId: assignmentId, details: { decidedBy: input.decidedBy } });
    return this.getAssignment(assignmentId);
  }

  /** Atomic reservation (UC05 step 6, decision D10): the first committed claim wins; any other is denied with alternatives. */
  confirm(actor: Person, assignmentId: string) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (a.status !== 'accepted') throw conflict('NOT_ACCEPTED', 'The client must accept the specialist before slots are reserved');
    const crit = { skill: a.skill, requiredCertification: a.requiredCertification, startAt: a.startAt, endAt: a.endAt };
    // Re-check certificates at confirmation time (D9); availability is enforced by the database below.
    const p = this.profile(a.specialistId);
    if (a.requiredCertification && !p?.certifications.some((x) => x.name === a.requiredCertification && x.validFrom <= a.startAt && x.validTo >= a.endAt))
      throw conflict('NOT_ELIGIBLE', 'Certificate no longer covers the assignment');
    try {
      inTx(this.db, () => {
        const rid = newId('res');
        this.db.prepare(`INSERT INTO specialist_reservation VALUES (?,?, 'confirmed', ?)`).run(rid, assignmentId, clock.iso());
        for (const s of slotsBetween(a.startAt, a.endAt)) this.db.prepare('INSERT INTO specialist_time_slot VALUES (?,?,?)').run(a.specialistId, s, rid);
        this.db.prepare(`UPDATE specialist_assignment SET status = 'confirmed' WHERE id = ?`).run(assignmentId);
      });
    } catch (e: any) {
      if (String(e?.message).includes('UNIQUE')) {
        const alternatives = this.search(crit).filter((s) => s.eligibility.eligible && s.personId !== a.specialistId).map((s) => ({ personId: s.personId, name: s.name }));
        this.audit.record({ actorId: actor.id, action: 'reservation.denied', entityType: 'assignment', entityId: assignmentId, details: { reason: 'slot already reserved' } });
        throw conflict('SLOT_TAKEN', 'Another reservation was confirmed first for at least one of these hours (D10)', { alternatives });
      }
      throw e;
    }
    this.audit.record({ actorId: actor.id, action: 'reservation.confirmed', entityType: 'assignment', entityId: assignmentId });
    return this.getAssignment(assignmentId);
  }

  /** Extension is a NEW reservation for the additional hours only (D10). */
  extend(actor: Person, assignmentId: string, endAt: string) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (a.status !== 'confirmed') throw conflict('WRONG_STATE', 'Only a confirmed assignment can be extended');
    const extra = slotsBetween(a.endAt, endAt);
    try {
      inTx(this.db, () => {
        const rid = newId('res');
        this.db.prepare(`INSERT INTO specialist_reservation VALUES (?,?, 'confirmed', ?)`).run(rid, assignmentId, clock.iso());
        for (const s of extra) this.db.prepare('INSERT INTO specialist_time_slot VALUES (?,?,?)').run(a.specialistId, s, rid);
        this.db.prepare('UPDATE specialist_assignment SET end_at = ? WHERE id = ?').run(endAt, assignmentId);
      });
    } catch (e: any) {
      if (String(e?.message).includes('UNIQUE')) throw conflict('SLOT_TAKEN', 'Another reservation holds some of the extra hours (D10)');
      throw e;
    }
    this.audit.record({ actorId: actor.id, action: 'reservation.extended', entityType: 'assignment', entityId: assignmentId, details: { endAt } });
    return this.getAssignment(assignmentId);
  }

  /** Replacement (UC06, D11): one atomic step that voids the old acceptance, releases slots and needs a fresh acceptance. */
  replace(actor: Person, assignmentId: string, newSpecialistId: string) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (!['confirmed', 'accepted', 'pending_approval'].includes(a.status)) throw conflict('WRONG_STATE', `Assignment is ${a.status}`);
    if (newSpecialistId === a.specialistId) throw badRequest('VALIDATION', 'Choose a different specialist');
    const e = this.eligibility(newSpecialistId, { skill: a.skill, requiredCertification: a.requiredCertification, startAt: a.startAt, endAt: a.endAt });
    if (!e.eligible) throw conflict('NOT_ELIGIBLE', 'The replacement is not eligible', e.reasons);
    inTx(this.db, () => {
      const old = this.db.prepare(`SELECT id FROM specialist_reservation WHERE assignment_id = ? AND status = 'confirmed'`).all(assignmentId) as Row[];
      for (const r of old) {
        this.db.prepare('DELETE FROM specialist_time_slot WHERE reservation_id = ?').run(r.id);
        this.db.prepare(`UPDATE specialist_reservation SET status = 'released' WHERE id = ?`).run(r.id);
      }
      this.db.prepare(`UPDATE specialist_acceptance SET status = 'void' WHERE assignment_id = ? AND status IN ('requested','accepted')`).run(assignmentId);
      this.db.prepare(`INSERT INTO specialist_acceptance (id, assignment_id, specialist_id, status) VALUES (?,?,?, 'requested')`).run(newId('acc'), assignmentId, newSpecialistId);
      this.db.prepare(`UPDATE specialist_assignment SET specialist_id = ?, status = 'pending_approval', acknowledged_at = NULL,
        permissions_status = CASE permissions_status WHEN 'issued' THEN 'outstanding' ELSE permissions_status END WHERE id = ?`).run(newSpecialistId, assignmentId);
    });
    this.audit.record({ actorId: actor.id, action: 'assignment.replaced', entityType: 'assignment', entityId: assignmentId, details: { from: a.specialistId, to: newSpecialistId } });
    return this.getAssignment(assignmentId);
  }

  /** Travel and site access are issued by external services (decision D18); Nexus only tracks their status. */
  issuePermissions(actor: Person, assignmentId: string) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (a.status !== 'confirmed') throw conflict('WRONG_STATE', 'Travel and access are issued only for a confirmed assignment');
    this.db.prepare(`UPDATE specialist_assignment SET permissions_status = 'issued' WHERE id = ?`).run(assignmentId);
    this.audit.record({ actorId: actor.id, action: 'permissions.issued', entityType: 'assignment', entityId: assignmentId });
    return this.getAssignment(assignmentId);
  }

  acknowledge(actor: Person, assignmentId: string) {
    this.identity.requireRole(actor, 'specialist');
    const a = this.assignmentRow(assignmentId);
    if (a.specialistId !== actor.id) throw forbidden('NOT_YOUR_ASSIGNMENT', 'Only the assigned specialist can acknowledge it');
    if (a.status !== 'confirmed') throw conflict('WRONG_STATE', 'Assignment is not confirmed');
    this.db.prepare('UPDATE specialist_assignment SET acknowledged_at = ? WHERE id = ?').run(clock.iso(), assignmentId);
    this.audit.record({ actorId: actor.id, action: 'assignment.acknowledged', entityType: 'assignment', entityId: assignmentId });
    return this.getAssignment(assignmentId);
  }

  cancel(actor: Person, assignmentId: string) {
    this.identity.requireRole(actor, 'project_manager');
    const a = this.assignmentRow(assignmentId);
    this.identity.requireMember(actor, a.projectId);
    if (a.status === 'cancelled') throw conflict('WRONG_STATE', 'Already cancelled');
    inTx(this.db, () => {
      for (const r of this.db.prepare(`SELECT id FROM specialist_reservation WHERE assignment_id = ? AND status = 'confirmed'`).all(assignmentId) as Row[]) {
        this.db.prepare('DELETE FROM specialist_time_slot WHERE reservation_id = ?').run(r.id);
        this.db.prepare(`UPDATE specialist_reservation SET status = 'released' WHERE id = ?`).run(r.id);
      }
      this.db.prepare(`UPDATE specialist_assignment SET status = 'cancelled' WHERE id = ?`).run(assignmentId);
    });
    this.audit.record({ actorId: actor.id, action: 'assignment.cancelled', entityType: 'assignment', entityId: assignmentId });
    return this.getAssignment(assignmentId);
  }

  // ---------- read models for the insight component (UC02, UC03) ----------
  assignmentsFor(projectId: string) {
    return this.listAssignments(projectId).map((a) => {
      const acc = a.acceptances.find((x) => x.status === 'accepted');
      const live = a.reservations.filter((r) => r.status === 'confirmed').reduce((n, r) => n + r.slots, 0);
      return { id: a.id, specialistId: a.specialistId, specialistName: a.specialistName, status: a.status, startAt: a.startAt, endAt: a.endAt,
        requiredCertification: a.requiredCertification, accepted: !!acc, acceptedBy: acc?.decidedBy ?? '', reservedSlots: live,
        permissionsStatus: a.permissionsStatus,
        certificates: (this.profile(a.specialistId)?.certifications ?? []).map((c) => ({ name: c.name, validFrom: c.validFrom, validTo: c.validTo })) };
    });
  }
  allocations() {
    return (this.db.prepare('SELECT specialist_id, status, start_at, end_at FROM specialist_assignment').all() as Row[])
      .map((r) => ({ specialistId: r.specialist_id, status: r.status, hours: (Date.parse(r.end_at) - Date.parse(r.start_at)) / 3_600_000 }));
  }
}
