import type { Route } from '../../shared/http.ts';
import { notFound } from '../../shared/kernel.ts';
import type { IdentityService } from './service.ts';

export const identityRoutes = (svc: IdentityService): Route[] => [
  // Demo sign-in list: the real HR/SSO integration is simulated (D18), so the UI lets a tester pick a user.
  { method: 'GET', path: '/api/users', public: true, handler: () => svc.listPeople() },
  { method: 'GET', path: '/api/me', handler: ({ actor }) => actor },
  { method: 'GET', path: '/api/organisations', handler: () => svc.listOrganisations() },
  { method: 'GET', path: '/api/projects', handler: ({ actor }) => svc.listProjectsFor(actor) },
  { method: 'GET', path: '/api/projects/:id', handler: ({ params }) => svc.getProject(params.id) ?? (() => { throw notFound('Project'); })() },
];
