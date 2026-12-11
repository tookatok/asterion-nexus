// REST adapter on Express: the route table of each component is mounted on an Express application.
// Express supplies routing, JSON parsing and static files; the middleware below adds sign-in by X-User-Id and the uniform error body.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import type { Json } from './kernel.ts';
import { HttpError, badRequest, notFound, unauthorized } from './kernel.ts';
import type { IdentityApi, Person } from '../components/identity/contract.ts';

export class Reply {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    this.status = status;
    this.body = body;
  }
}
export const created = (body: unknown): Reply => new Reply(201, body);

export interface Ctx { params: Record<string, string>; query: URLSearchParams; body: Json; actor: Person }
export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  public?: boolean;
  handler: (ctx: Ctx) => unknown;
}

const send = (res: Response, status: number, body: unknown): void => {
  res.status(status).set({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).json(body);
};

// Turns every error into the documented body { error: { code, message, details } }.
function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) return send(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
  const type = (err as { type?: string }).type;
  if (type === 'entity.too.large') return send(res, 413, { error: { code: 'TOO_LARGE', message: 'Request body is too large' } });
  if (type === 'entity.parse.failed') return send(res, 400, { error: { code: 'BAD_JSON', message: 'Request body must be a JSON object' } });
  console.error(err);
  send(res, 500, { error: { code: 'INTERNAL', message: 'Unexpected server error' } });
}

export function createApp(routes: Route[], identity: IdentityApi, staticDir: string): Server {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use('/api', express.json({ limit: '1mb', strict: true }));

  const api = express.Router();
  for (const route of routes) {
    const path = route.path.replace(/^\/api/, '');
    api[route.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete'](path, (req: Request, res: Response, next: NextFunction) => {
      try {
        let actor: Person | undefined;
        if (!route.public) {
          const id = req.headers['x-user-id'];
          if (typeof id !== 'string' || !id) throw unauthorized();
          actor = identity.getPerson(id);
          if (!actor) throw unauthorized('Unknown user');
        }
        const raw = req.method === 'GET' ? {} : (req.body ?? {});
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('BAD_JSON', 'Request body must be a JSON object');
        const query = new URLSearchParams(req.url.split('?')[1] ?? '');
        const out = route.handler({ params: req.params as Record<string, string>, query, body: raw as Json, actor: actor as Person });
        if (out instanceof Reply) send(res, out.status, out.body);
        else send(res, 200, out);
      } catch (e) { next(e); }
    });
  }
  // A known path with another method answers 405; an unknown path answers 404.
  const known = new Set(routes.map((r) => r.path.replace(/^\/api/, '')));
  api.use((req: Request, _res: Response, next: NextFunction) => {
    const matches = [...known].some((p) => new RegExp('^' + p.replace(/:[A-Za-z]+/g, '[^/]+') + '$').test(req.path));
    next(matches ? new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed') : notFound('Endpoint'));
  });
  app.use('/api', api);

  // The built React client, when it has been copied next to the server (production image).
  if (existsSync(join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir, { index: 'index.html', maxAge: '5m' }));
    app.get(/^\/(?!api\/).*/, (_req: Request, res: Response) => { res.sendFile(join(staticDir, 'index.html')); });
  }
  app.use(errorHandler);
  return createServer(app);
}
