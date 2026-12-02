import type { Route } from '../../shared/http.ts';
import type { IdentityApi } from '../identity/contract.ts';
import type { AuditService } from './service.ts';

export const auditRoutes = (svc: AuditService, identity: IdentityApi): Route[] => [
  { method: 'GET', path: '/api/audit', handler: ({ actor, query }) => {
    identity.requireRole(actor, 'security_officer', 'project_manager', 'knowledge_steward', 'director');
    return svc.list({ entityType: query.get('entityType') ?? undefined, entityId: query.get('entityId') ?? undefined, limit: Number(query.get('limit') ?? 100) });
  } },
];
