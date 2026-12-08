import type { ActorInfo } from './contract.ts';

/** Actor catalogue (Coursework 1, Table 3). `does` lists what the actor can do in this prototype. */
export const ACTORS: ActorInfo[] = [
  { role: 'author', kind: 'Primary', summary: 'Drafts and revises procedure versions.', does: ['UC07 Author and revise a procedure', 'UC01 Locate resources'], limits: 'Cannot approve own contribution (UC18).' },
  { role: 'reviewer', kind: 'Primary', summary: 'Reviews and approves versions.', does: ['UC08 Review and approve a version', 'UC01 Locate resources'], limits: 'Two independent approvals are needed (D6).' },
  { role: 'knowledge_steward', kind: 'Primary', summary: 'Owns canonical procedures and publishes them.', does: ['UC09 Publish an approved variant', 'UC01 Locate resources', 'Audit log'], limits: 'Withdrawals (UC10) are specified only.' },
  { role: 'supervisor', kind: 'Secondary', summary: 'Grants temporary exceptions.', does: ['UC20 Authorise a temporary exception', 'UC01 Locate resources'], limits: 'An exception lasts at most 7 days (D7).' },
  { role: 'project_manager', kind: 'Primary', summary: 'Owns allocation, adoption and evidence for a project.', does: ['UC03 Reconstruct evidence trail', 'Adopt a procedure version', 'UC05 Allocate a specialist', 'UC06 Replace a specialist', 'UC22 Resolve a revision conflict', 'Audit log'], limits: 'Only for projects the manager belongs to.' },
  { role: 'field_engineer', kind: 'Primary', summary: 'Records inspections on site, also offline.', does: ['UC11 Record an inspection offline', 'UC12 Synchronise field records', 'UC13 Obtain client sign-off'], limits: 'Only for assigned projects.' },
  { role: 'security_officer', kind: 'Primary', summary: 'Oversees identity and access.', does: ['Audit log', 'UC01 Locate resources'], limits: 'UC14, UC15 and UC23 are specified only.' },
  { role: 'director', kind: 'Primary', summary: 'Reads reuse and allocation metrics.', does: ['UC02 View reuse metrics', 'Audit log', 'UC01 Locate resources'], limits: 'Groups of fewer than five records are hidden.' },
  { role: 'specialist', kind: 'Secondary', summary: 'Confirms availability and holds certificates.', does: ['UC05 Confirm availability and acknowledge an assignment', 'UC01 Locate resources'], limits: 'Sees only own assignments as acting person.' },
  { role: 'partner', kind: 'Secondary, external', summary: 'Partner organisation user.', does: ['UC01 Locate resources (own sections only)'], limits: 'Sees only versions with sections owned by the partner organisation.' },
  { role: 'client_representative', kind: 'Secondary, external', summary: 'Accepts specialists, signs records, receives evidence.', does: ['UC01 Locate resources (inspect only)', 'View the evidence trail of own project (read only)'], limits: 'Never owns a use case; sees only what the client is permitted to see.' },
];
export const SYSTEMS = [
  { name: 'HR system', kind: 'External system', role: 'Employment status and certificates', simulated: 'Seed data and the certificate form (D18)' },
  { name: 'Project System', kind: 'External system', role: 'Project membership', simulated: 'Seed data (D18)' },
  { name: 'Client Authorisation List', kind: 'External system', role: 'Staff approved by the client', simulated: 'The client decision is typed in by the project manager (D18)' },
];
