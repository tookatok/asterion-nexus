import type { Route } from '../../shared/http.ts';
import type { InsightService } from './service.ts';

export const insightRoutes = (svc: InsightService): Route[] => [
  { method: 'GET', path: '/api/search', handler: ({ actor, query }) => svc.locate(actor, query.get('q') ?? '') },
  { method: 'GET', path: '/api/metrics', handler: ({ actor }) => svc.metrics(actor) },
  { method: 'GET', path: '/api/projects/:id/evidence', handler: ({ actor, params }) => svc.evidence(actor, params.id) },
];
