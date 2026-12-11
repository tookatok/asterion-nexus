// Composition root: creates the components, wires them through their provided interfaces, and exposes REST.
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { Db } from '../shared/kernel.ts';
import { createApp } from '../shared/http.ts';
import type { Route } from '../shared/http.ts';
import { AuditService } from '../components/audit/service.ts';
import { auditRoutes } from '../components/audit/routes.ts';
import { IdentityService } from '../components/identity/service.ts';
import { identityRoutes } from '../components/identity/routes.ts';
import { KnowledgeService } from '../components/knowledge/service.ts';
import { knowledgeRoutes } from '../components/knowledge/routes.ts';
import { SpecialistService } from '../components/specialist/service.ts';
import { specialistRoutes } from '../components/specialist/routes.ts';
import { FieldWorkService } from '../components/fieldwork/service.ts';
import { fieldworkRoutes } from '../components/fieldwork/routes.ts';
import { InsightService } from '../components/insight/service.ts';
import { insightRoutes } from '../components/insight/routes.ts';
import { ACTORS, SYSTEMS } from '../components/identity/actors.ts';

export interface Components {
  audit: AuditService; identity: IdentityService; knowledge: KnowledgeService; specialist: SpecialistService; fieldwork: FieldWorkService; insight: InsightService;
}

export function buildComponents(db: Db): Components {
  const audit = new AuditService(db);
  const identity = new IdentityService(db);
  // Components receive only the provided interfaces of the components they depend on.
  const knowledge = new KnowledgeService(db, identity, audit);
  const specialist = new SpecialistService(db, identity, audit);
  const fieldwork = new FieldWorkService(db, identity, audit, knowledge);
  const insight = new InsightService(identity, knowledge, specialist, audit);
  return { audit, identity, knowledge, specialist, fieldwork, insight };
}

export function buildServer(db: Db): { server: Server; components: Components } {
  const c = buildComponents(db);
  const routes: Route[] = [
    { method: 'GET', path: '/api/health', public: true, handler: () => ({ status: 'ok', service: 'asterion-nexus', time: new Date().toISOString() }) },
    ...identityRoutes(c.identity), ...knowledgeRoutes(c.knowledge), ...specialistRoutes(c.specialist),
    ...fieldworkRoutes(c.fieldwork), ...insightRoutes(c.insight),
    { method: 'GET', path: '/api/actors', public: true, handler: () => ({ actors: ACTORS, systems: SYSTEMS }) },
    ...auditRoutes(c.audit, c.identity),
  ];
  const uiDir = process.env.NEXUS_STATIC ?? join(import.meta.dirname, '..', '..', 'public');
  return { server: createApp(routes, c.identity, uiDir), components: c };
}
