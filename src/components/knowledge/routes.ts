import type { Route } from '../../shared/http.ts';
import { created } from '../../shared/http.ts';
import type { Json } from '../../shared/kernel.ts';
import { badRequest, oneOf, str } from '../../shared/kernel.ts';
import type { KnowledgeService } from './service.ts';
import type { SectionInput } from './contract.ts';

const sections = (b: Json): SectionInput[] => {
  if (!Array.isArray(b.sections)) throw badRequest('VALIDATION', 'sections must be a list');
  return b.sections.map((s: any) => ({ heading: String(s?.heading ?? ''), body: String(s?.body ?? ''), ownerOrganisationId: s?.ownerOrganisationId }));
};

export const knowledgeRoutes = (svc: KnowledgeService): Route[] => [
  { method: 'GET', path: '/api/procedures', handler: () => svc.listProcedures() },
  { method: 'POST', path: '/api/procedures', handler: ({ actor, body }) => created(svc.createProcedure(actor, str(body, 'title', { max: 200 }))) },
  { method: 'GET', path: '/api/procedures/:id', handler: ({ params }) => svc.getProcedure(params.id) },
  { method: 'POST', path: '/api/procedures/:id/versions', handler: ({ actor, params, body }) => created(svc.createVersion(actor, params.id, {
    kind: oneOf(body, 'kind', ['canonical', 'variant'] as const), equipmentScope: str(body, 'equipmentScope', { optional: true, max: 200 }),
    baseVersionId: str(body, 'baseVersionId', { optional: true }) || undefined, sections: Array.isArray(body.sections) ? sections(body) : undefined })) },
  { method: 'GET', path: '/api/versions/:id', handler: ({ params }) => svc.getVersion(params.id) },
  { method: 'PUT', path: '/api/versions/:id/sections', handler: ({ actor, params, body }) => svc.updateSections(actor, params.id, sections(body)) },
  { method: 'POST', path: '/api/versions/:id/submit', handler: ({ actor, params }) => svc.submit(actor, params.id) },
  { method: 'POST', path: '/api/versions/:id/approvals', handler: ({ actor, params, body }) => created(svc.approve(actor, params.id,
    { decision: oneOf(body, 'decision', ['approved', 'rejected'] as const), reason: str(body, 'reason', { max: 1000 }) })) },
  { method: 'POST', path: '/api/versions/:id/publish', handler: ({ actor, params }) => svc.publish(actor, params.id) },
  { method: 'POST', path: '/api/versions/:id/exceptions', handler: ({ actor, params, body }) => created(svc.issueException(actor, params.id,
    { projectId: str(body, 'projectId'), reason: str(body, 'reason', { max: 1000 }), days: body.days === undefined ? undefined : Number(body.days) })) },
  { method: 'GET', path: '/api/projects/:id/adoptions', handler: ({ params }) => svc.adoptionsFor(params.id) },
  { method: 'POST', path: '/api/projects/:id/adoptions', handler: ({ actor, params, body }) => created(svc.adopt(actor, params.id, str(body, 'versionId'))) },
];
