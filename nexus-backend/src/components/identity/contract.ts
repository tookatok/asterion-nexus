// IdentityComponent: who is who, and which projects they belong to.
// The HR system, Project System and Client Authorisation List are simulated here (decision D18).
export const ROLES = ['field_engineer', 'project_manager', 'author', 'reviewer', 'knowledge_steward',
  'supervisor', 'security_officer', 'director', 'specialist', 'partner', 'client_representative'] as const;
export type Role = (typeof ROLES)[number];

export interface Organisation { id: string; name: string; kind: 'asterion' | 'client' | 'partner' }
export interface Person { id: string; name: string; email: string; organisationId: string; office: string; roles: Role[] }
export interface Project { id: string; name: string; clientId: string; status: 'active' | 'closed' }
export interface Membership { id: string; projectId: string; personId: string; projectRole: string }

/** Provided interface: the only way other components may use identity data. */
export interface IdentityApi {
  getPerson(id: string): Person | undefined;
  requirePerson(id: string): Person;
  requireRole(actor: Person, ...roles: Role[]): void;
  requireMember(actor: Person, projectId: string): void;
  getProject(id: string): Project | undefined;
  listProjectsFor(actor: Person): Project[];
  listPeople(): Person[];
}

/** Actor catalogue of Coursework 1 (Table 3), with the use cases each actor can perform in this prototype. */
export interface ActorInfo { role: string; kind: string; summary: string; does: string[]; limits: string }
