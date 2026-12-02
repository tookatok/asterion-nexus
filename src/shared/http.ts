// Minimal REST adapter on node:http: routing, JSON bodies, error mapping, static files.
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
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

interface Compiled { route: Route; regex: RegExp; keys: string[] }
const compile = (route: Route): Compiled => {
  const keys: string[] = [];
  const pattern = route.path.replace(/:([A-Za-z]+)/g, (_m, k: string) => { keys.push(k); return '([^/]+)'; });
  return { route, regex: new RegExp(`^${pattern}$`), keys };
};

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

async function readBody(req: IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 1_000_000) throw new HttpError(413, 'TOO_LARGE', 'Request body is too large');
    chunks.push(c as Buffer);
  }
  if (size === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as Json;
  } catch {
    throw badRequest('BAD_JSON', 'Request body must be a JSON object');
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(text);
}

export function createApp(routes: Route[], identity: IdentityApi, staticDir: string): Server {
  const table = routes.map(compile);
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        const method = req.method ?? 'GET';
        let matched: { c: Compiled; params: Record<string, string> } | undefined;
        let pathKnown = false;
        for (const c of table) {
          const m = c.regex.exec(url.pathname);
          if (!m) continue;
          pathKnown = true;
          if (c.route.method !== method) continue;
          matched = { c, params: Object.fromEntries(c.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
          break;
        }
        if (!matched) {
          if (pathKnown) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
          throw notFound('Endpoint');
        }
        let actor: Person | undefined;
        if (!matched.c.route.public) {
          const id = req.headers['x-user-id'];
          if (typeof id !== 'string' || !id) throw unauthorized();
          actor = identity.getPerson(id);
          if (!actor) throw unauthorized('Unknown user');
        }
        const body = method === 'GET' ? {} : await readBody(req);
        const out = matched.c.route.handler({ params: matched.params, query: url.searchParams, body, actor: actor as Person });
        if (out instanceof Reply) send(res, out.status, out.body);
        else send(res, 200, out);
        return;
      }
      // static UI
      if (req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      if (rel.includes('..')) throw notFound('File');
      const file = join(staticDir, rel === '' ? 'index.html' : rel);
      try {
        const data = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff',
          'cache-control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=300' });
        res.end(data);
      } catch {
        const data = await readFile(join(staticDir, 'index.html'));
        res.writeHead(200, { 'content-type': MIME['.html'] });
        res.end(data);
      }
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: { code: e.code, message: e.message, details: e.details } });
      console.error(e);
      send(res, 500, { error: { code: 'INTERNAL', message: 'Unexpected server error' } });
    }
  });
}
