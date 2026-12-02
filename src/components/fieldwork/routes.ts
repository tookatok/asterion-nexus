import type { Route } from '../../shared/http.ts';
import { created } from '../../shared/http.ts';
import { str } from '../../shared/kernel.ts';
import type { FieldWorkService } from './service.ts';

export const fieldworkRoutes = (svc: FieldWorkService): Route[] => [
  { method: 'GET', path: '/api/inspections', handler: ({ actor, query }) => svc.list(actor, query.get('projectId') ?? undefined) },
  { method: 'POST', path: '/api/inspections', handler: ({ actor, body }) => created(svc.createRecord(actor,
    { projectId: str(body, 'projectId'), site: str(body, 'site', { max: 200 }), guidanceVersionId: str(body, 'guidanceVersionId') })) },
  { method: 'GET', path: '/api/inspections/:id', handler: ({ actor, params }) => svc.get(actor, params.id) },
  { method: 'POST', path: '/api/inspections/:id/submissions', handler: ({ actor, params, body }) => {
    const r = svc.submit(actor, params.id, { clientKey: str(body, 'clientKey'), baseRevisionNo: Number(body.baseRevisionNo ?? 0), content: body.content });
    return r.duplicate ? r : created(r);
  } },
  { method: 'POST', path: '/api/inspections/:id/sign', handler: ({ actor, params, body }) => created(svc.sign(actor, params.id,
    { revisionNo: Number(body.revisionNo), signatory: str(body, 'signatory', { max: 100 }) })) },
  { method: 'POST', path: '/api/inspections/:id/resolve', handler: ({ actor, params, body }) => svc.resolveConflict(actor, params.id, body.content) },
];
