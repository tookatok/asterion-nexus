import type { Route } from '../../shared/http.ts';
import { created } from '../../shared/http.ts';
import { isoDate, notFound, oneOf, str } from '../../shared/kernel.ts';
import type { SpecialistService } from './service.ts';

export const specialistRoutes = (svc: SpecialistService): Route[] => [
  { method: 'GET', path: '/api/specialists', handler: ({ query }) => {
    const startAt = query.get('startAt');
    const endAt = query.get('endAt');
    const skill = query.get('skill');
    if (!startAt || !endAt || !skill) return svc.listSpecialists();
    return svc.search({ skill, startAt: isoDate({ startAt }, 'startAt'), endAt: isoDate({ endAt }, 'endAt'),
      requiredCertification: query.get('certification') ?? undefined, minExperienceYears: query.get('minYears') ? Number(query.get('minYears')) : undefined });
  } },
  { method: 'GET', path: '/api/specialists/:id', handler: ({ params }) => svc.profile(params.id) ?? (() => { throw notFound('Specialist'); })() },
  { method: 'GET', path: '/api/assignments', handler: ({ query }) => svc.listAssignments(query.get('projectId') ?? undefined) },
  { method: 'POST', path: '/api/assignments', handler: ({ actor, body }) => created(svc.propose(actor, { projectId: str(body, 'projectId'), specialistId: str(body, 'specialistId'),
    skill: str(body, 'skill', { max: 100 }), requiredCertification: str(body, 'requiredCertification', { optional: true, max: 100 }) || undefined,
    startAt: isoDate(body, 'startAt'), endAt: isoDate(body, 'endAt') })) },
  { method: 'GET', path: '/api/assignments/:id', handler: ({ params }) => svc.getAssignment(params.id) },
  { method: 'POST', path: '/api/assignments/:id/acceptance', handler: ({ actor, params, body }) => svc.decideAcceptance(actor, params.id,
    { decision: oneOf(body, 'decision', ['accepted', 'declined'] as const), decidedBy: str(body, 'decidedBy', { max: 100 }) }) },
  { method: 'POST', path: '/api/assignments/:id/confirm', handler: ({ actor, params }) => svc.confirm(actor, params.id) },
  { method: 'POST', path: '/api/assignments/:id/extend', handler: ({ actor, params, body }) => svc.extend(actor, params.id, isoDate(body, 'endAt')) },
  { method: 'POST', path: '/api/assignments/:id/replace', handler: ({ actor, params, body }) => svc.replace(actor, params.id, str(body, 'specialistId')) },
  { method: 'POST', path: '/api/assignments/:id/permissions', handler: ({ actor, params }) => svc.issuePermissions(actor, params.id) },
  { method: 'POST', path: '/api/assignments/:id/acknowledge', handler: ({ actor, params }) => svc.acknowledge(actor, params.id) },
  { method: 'POST', path: '/api/assignments/:id/cancel', handler: ({ actor, params }) => svc.cancel(actor, params.id) },
  { method: 'POST', path: '/api/specialists/:id/certifications', handler: ({ actor, params, body }) => created(svc.addCertification(actor, params.id,
    { name: str(body, 'name', { max: 100 }), validFrom: isoDate(body, 'validFrom'), validTo: isoDate(body, 'validTo') })) },
];
