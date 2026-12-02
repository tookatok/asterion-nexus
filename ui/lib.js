// Client helpers: DOM builder (no innerHTML, so data can never become markup), REST client, offline queue.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const session = {
  get userId() { try { return localStorage.getItem('nexus.user'); } catch { return null; } },
  set userId(v) { try { v ? localStorage.setItem('nexus.user', v) : localStorage.removeItem('nexus.user'); } catch { /* storage unavailable */ } },
  forceOffline: false,
};

export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}
export class NetworkError extends Error {}

export async function api(method, path, body) {
  if (session.forceOffline || navigator.onLine === false) throw new NetworkError('You are offline');
  let res;
  try {
    res = await fetch(path, { method, headers: { 'content-type': 'application/json', ...(session.userId ? { 'x-user-id': session.userId } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new NetworkError('The server cannot be reached'); }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? res.statusText, json?.error?.details);
  return json;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}) => api('POST', p, b);
export const put = (p, b = {}) => api('PUT', p, b);

// ---- offline queue (decision D19: field documentation works offline) ----
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
export const queue = {
  key: () => `nexus.queue.${session.userId}`,
  all() { return safe(() => JSON.parse(localStorage.getItem(this.key()) ?? '[]'), []); },
  save(items) { safe(() => localStorage.setItem(this.key(), JSON.stringify(items))); },
  add(item) { const all = this.all(); all.push(item); this.save(all); },
  remove(clientKey) { this.save(this.all().filter((i) => i.clientKey !== clientKey)); },
  forRecord(recordId) { return this.all().filter((i) => i.recordId === recordId); },
};
export const guidanceCache = {
  put(version) { safe(() => localStorage.setItem(`nexus.guidance.${version.id}`, JSON.stringify({ ...version, downloadedAt: new Date().toISOString() }))); },
  get(id) { return safe(() => JSON.parse(localStorage.getItem(`nexus.guidance.${id}`) ?? 'null'), null); },
};
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ---- formatting ----
export const fmt = {
  dt: (iso) => iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–',
  d: (iso) => iso ? new Date(iso).toLocaleDateString([], { dateStyle: 'medium' }) : '–',
  label: (s) => String(s).replaceAll('_', ' '),
};
export const toLocalInput = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`; };
