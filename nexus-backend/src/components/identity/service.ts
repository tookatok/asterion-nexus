import type { Db } from '../../shared/kernel.ts';
import { forbidden, newId, notFound } from '../../shared/kernel.ts';
import type { IdentityApi, Membership, Organisation, Person, Project, Role } from './contract.ts';

const schema = `
CREATE TABLE IF NOT EXISTS identity_organisation (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('asterion','client','partner')));
CREATE TABLE IF NOT EXISTS identity_person (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  organisation_id TEXT NOT NULL REFERENCES identity_organisation(id), office TEXT NOT NULL DEFAULT '', roles TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS identity_project (id TEXT PRIMARY KEY, name TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES identity_organisation(id), status TEXT NOT NULL DEFAULT 'active');
CREATE TABLE IF NOT EXISTS identity_membership (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES identity_project(id),
  person_id TEXT NOT NULL REFERENCES identity_person(id), project_role TEXT NOT NULL, UNIQUE (project_id, person_id));`;

type Row = Record<string, string>;
const toPerson = (r: Row): Person => ({ id: r.id, name: r.name, email: r.email, organisationId: r.organisation_id,
  office: r.office, roles: r.roles ? (r.roles.split(',') as Role[]) : [] });

export class IdentityService implements IdentityApi {
  db: Db;
  constructor(db: Db) {
    this.db = db;
    db.exec(schema);
  }
  // ---- administration (used by the seed and by the security officer) ----
  createOrganisation(o: Omit<Organisation, 'id'>): Organisation {
    const id = newId('org');
    this.db.prepare('INSERT INTO identity_organisation VALUES (?,?,?)').run(id, o.name, o.kind);
    return { id, ...o };
  }
  createPerson(p: Omit<Person, 'id'>): Person {
    const id = newId('per');
    this.db.prepare('INSERT INTO identity_person VALUES (?,?,?,?,?,?)').run(id, p.name, p.email, p.organisationId, p.office, p.roles.join(','));
    return { id, ...p };
  }
  createProject(p: Omit<Project, 'id'>): Project {
    const id = newId('prj');
    this.db.prepare('INSERT INTO identity_project VALUES (?,?,?,?)').run(id, p.name, p.clientId, p.status);
    return { id, ...p };
  }
  addMember(projectId: string, personId: string, projectRole: string): Membership {
    const id = newId('mem');
    this.db.prepare('INSERT INTO identity_membership VALUES (?,?,?,?)').run(id, projectId, personId, projectRole);
    return { id, projectId, personId, projectRole };
  }
  // ---- provided interface ----
  getPerson(id: string): Person | undefined {
    const r = this.db.prepare('SELECT * FROM identity_person WHERE id = ?').get(id) as Row | undefined;
    return r ? toPerson(r) : undefined;
  }
  requirePerson(id: string): Person {
    const p = this.getPerson(id);
    if (!p) throw notFound('Person');
    return p;
  }
  requireRole(actor: Person, ...roles: Role[]): void {
    if (!roles.some((r) => actor.roles.includes(r)))
      throw forbidden('ROLE_REQUIRED', `This action needs one of the roles: ${roles.join(', ')}`);
  }
  requireMember(actor: Person, projectId: string): void {
    const m = this.db.prepare('SELECT 1 AS ok FROM identity_membership WHERE project_id = ? AND person_id = ?').get(projectId, actor.id);
    if (!m) throw forbidden('NOT_A_MEMBER', 'You are not a member of this project');
  }
  getProject(id: string): Project | undefined {
    const r = this.db.prepare('SELECT * FROM identity_project WHERE id = ?').get(id) as Row | undefined;
    return r ? { id: r.id, name: r.name, clientId: r.client_id, status: r.status as Project['status'] } : undefined;
  }
  listProjectsFor(actor: Person): Project[] {
    const rows = this.db.prepare(`SELECT p.* FROM identity_project p
      WHERE EXISTS (SELECT 1 FROM identity_membership m WHERE m.project_id = p.id AND m.person_id = ?1)
         OR ?2 = 1 ORDER BY p.name`).all(actor.id, actor.roles.includes('director') || actor.roles.includes('security_officer') ? 1 : 0) as Row[];
    return rows.map((r) => ({ id: r.id, name: r.name, clientId: r.client_id, status: r.status as Project['status'] }));
  }
  listPeople(): Person[] {
    return (this.db.prepare('SELECT * FROM identity_person ORDER BY name').all() as Row[]).map(toPerson);
  }
  listOrganisations(): Organisation[] {
    return this.db.prepare('SELECT * FROM identity_organisation ORDER BY name').all() as unknown as Organisation[];
  }
}
