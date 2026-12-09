import { h, get, post, put, session, ApiError, NetworkError, queue, guidanceCache, newKey, fmt, toLocalInput } from './lib.js';

const view = document.getElementById('view');
// Screens are built from lists that may contain null (a part hidden for this role): skip those instead of printing "null".
const replaceChildren = view.replaceChildren.bind(view);
view.replaceChildren = (...nodes) => replaceChildren(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false));
const titleEl = document.getElementById('title');
const tabsEl = document.getElementById('tabs');
const whoBtn = document.getElementById('who');
const modeBtn = document.getElementById('mode');
const offlineBar = document.getElementById('offline');
const state = { me: null };

const has = (...roles) => roles.some((r) => state.me?.roles.includes(r));
const chip = (text, tone = '') => h('span', { class: `chip ${tone}` }, fmt.label(text));
const statusTone = (s) => ({ published: 'ok', approved: 'ok', confirmed: 'ok', accepted: 'ok', open: 'ok', in_review: 'warn', proposed: 'warn', pending_approval: 'warn', conflict: 'bad', cancelled: 'bad', superseded: '', draft: '' })[s] ?? '';

function banner(kind, text, extra) { return h('div', { class: `banner ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, text, extra); }
function showError(e, into) {
  let extra = null;
  if (e instanceof ApiError && e.details) {
    if (Array.isArray(e.details)) extra = h('ul', {}, e.details.map((d) => h('li', {}, d)));
    else if (e.details.alternatives) extra = h('p', {}, 'Alternatives: ', e.details.alternatives.map((a) => a.name).join(', ') || 'none found');
  }
  const b = banner('bad', e.message || 'Something went wrong', extra);
  into.prepend(b);
  b.scrollIntoView({ block: 'nearest' });
}
// Wraps an action button handler: disables the button, shows errors, reloads the screen on success.
const act = (fn, into) => async (ev) => {
  const btn = ev.currentTarget; btn.disabled = true;
  try { await fn(); await render(); } catch (e) { showError(e, into ?? view); btn.disabled = false; }
};

// ---------------- sign in ----------------
async function signIn() {
  titleEl.textContent = 'Sign in';
  const users = await get('/api/users');
  view.replaceChildren(
    h('p', { class: 'muted' }, 'Demo sign-in. The HR system and the client authorisation list are simulated (decision D18); choose a person to act as.'),
    ...users.map((u) => h('button', { class: 'card link', style: 'width:100%;text-align:left;color:inherit;background:var(--card);border-color:var(--line)', type: 'button',
      onclick: () => { session.userId = u.id; location.hash = '#/'; boot(); } },
      h('strong', {}, u.name), h('div', { class: 'muted' }, `${u.roles.map(fmt.label).join(', ')} · ${u.office}`))));
}

// ---------------- home ----------------
async function home() {
  titleEl.textContent = 'Nexus';
  const projects = await get('/api/projects');
  view.replaceChildren(
    h('h2', {}, `Hello, ${state.me.name.split(' ')[0]}`),
    h('p', {}, state.me.roles.map((r) => chip(r))),
    h('h3', {}, 'Your projects'),
    ...projects.map((p) => h('div', { class: 'card' }, h('strong', {}, p.name), h('div', { class: 'muted' }, p.status))),
    h('p', {}, h('a', { href: '#/roles' }, 'What can my role do? Roles and access →')),
    h('h3', {}, 'Where to go'),
    h('div', { class: 'card' }, h('p', {}, 'Knowledge: procedures, review and adoption.'), h('p', {}, 'Specialists: search, client acceptance and reservation.'),
      h('p', {}, 'Field: record inspections, work offline, sign and resolve conflicts.'), h('p', {}, 'Insights: evidence trail and metrics. Audit: append-only log.')));
}

// ---------------- knowledge ----------------
async function knowledgeList() {
  titleEl.textContent = 'Knowledge';
  const procs = await get('/api/procedures');
  const q = h('input', { type: 'search', placeholder: 'Search published procedures (title or text)', 'aria-label': 'Search' });
  const found = h('div');
  const runSearch = async () => {
    found.replaceChildren();
    if (!q.value.trim()) return;
    try {
      const r = await get(`/api/search?q=${encodeURIComponent(q.value)}`);
      setKids(found, h('h3', {}, `${r.results.length} result(s)`),
        ...r.results.map((x) => h('a', { class: 'card link', href: `#/version/${x.versionId}` }, h('strong', {}, x.title),
          h('div', { class: 'row' }, chip(`v${x.versionNo}`, 'ok'), chip(x.kind), x.inspectOnly ? chip('inspect only', 'warn') : null),
          h('div', { class: 'muted mono' }, `hash ${x.contentHash.slice(0, 12)}…`))),
        r.hiddenCount ? h('p', { class: 'muted' }, `${r.hiddenCount} further result(s) exist but you are not permitted to see them (UC16).`) : null);
    } catch (e) { showError(e, found); }
  };
  const out = [h('h2', {}, 'Locate a procedure'), h('div', { class: 'row nowrap' }, q, h('button', { type: 'button', onclick: runSearch }, 'Search')), found, h('h2', {}, 'Procedures')];
  q.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') runSearch(); });
  for (const p of procs) out.push(h('a', { class: 'card link', href: `#/knowledge/${p.id}` },
    h('strong', {}, p.title), h('div', { class: 'row' }, p.latestPublished ? chip(`v${p.latestPublished.versionNo} published`, 'ok') : chip('no published version', 'warn'), h('span', { class: 'muted' }, `${p.versionCount} version(s)`))));
  if (has('author', 'knowledge_steward')) {
    const t = h('input', { id: 'newtitle', placeholder: 'Procedure title' });
    out.push(h('h3', {}, 'New procedure'), t, h('p', {}, h('button', { type: 'button', onclick: act(async () => { await post('/api/procedures', { title: t.value }); }) }, 'Create')));
  }
  view.replaceChildren(...out);
}
async function procedureView(id) {
  const p = await get(`/api/procedures/${id}`);
  titleEl.textContent = p.title;
  const out = [h('p', {}, h('a', { href: '#/knowledge' }, '← Procedures')), h('h2', {}, 'Versions')];
  for (const v of p.versions) out.push(h('a', { class: 'card link', href: `#/version/${v.id}` },
    h('div', { class: 'row between' }, h('strong', {}, `Version ${v.versionNo}`), chip(v.status, statusTone(v.status))),
    h('div', { class: 'muted' }, `${v.kind}${v.equipmentScope ? ` · ${v.equipmentScope}` : ''} · created ${fmt.d(v.createdAt)}`)));
  if (has('author')) {
    const latest = p.versions[0];
    const kind = h('select', {}, h('option', { value: 'canonical' }, 'Canonical'), h('option', { value: 'variant' }, 'Variant'));
    const scope = h('input', { placeholder: 'Equipment scope (variants only)' });
    out.push(h('h3', {}, 'Start a new version'), h('label', {}, 'Kind', kind), scope,
      h('p', {}, h('button', { type: 'button', onclick: act(async () => {
        const v = await post(`/api/procedures/${id}/versions`, { kind: kind.value, equipmentScope: scope.value, baseVersionId: latest?.id });
        location.hash = `#/version/${v.id}`;
      }) }, latest ? `Copy version ${latest.versionNo} into a draft` : 'Create first draft')));
  }
  view.replaceChildren(...out);
}
async function versionView(id) {
  const v = await get(`/api/versions/${id}`);
  const projects = await get('/api/projects');
  titleEl.textContent = `Version ${v.versionNo}`;
  const authors = new Set(v.sections.map((s) => s.authorId));
  const out = [h('p', {}, h('a', { href: `#/knowledge/${v.procedureId}` }, '← Versions')),
    h('div', { class: 'row between' }, h('h2', { style: 'margin:0' }, v.kind === 'variant' ? `Variant: ${v.equipmentScope}` : 'Canonical version'), chip(v.status, statusTone(v.status))),
    h('dl', { class: 'kv' }, h('dt', {}, 'Approvals'), h('dd', {}, `${v.validApprovals} of ${v.approvalsNeeded} independent approvals`),
      h('dt', {}, 'Content hash'), h('dd', {}, v.contentHash ? v.contentHash.slice(0, 16) + '…' : 'not yet fixed (draft)'),
      h('dt', {}, 'Published'), h('dd', {}, fmt.dt(v.publishedAt)))];
  if (v.status === 'draft' && has('author')) {
    const areas = v.sections.map((s) => ({ s, head: h('input', { value: s.heading, 'aria-label': 'Heading' }), body: h('textarea', { 'aria-label': 'Body' }, s.body) }));
    areas.forEach((a) => (a.body.value = a.s.body));
    out.push(h('h3', {}, 'Edit draft'), ...areas.map((a) => h('div', { class: 'card' }, a.head, a.body)));
    const save = async () => { await put(`/api/versions/${id}/sections`, { sections: [...areas.map((a) => ({ heading: a.head.value, body: a.body.value })), ...extra()] }); };
    const addHead = h('input', { placeholder: 'New section heading' });
    const addBody = h('textarea', { placeholder: 'New section text' });
    const extra = () => (addHead.value.trim() && addBody.value.trim() ? [{ heading: addHead.value, body: addBody.value }] : []);
    out.push(h('div', { class: 'card' }, h('strong', {}, 'Add a section'), addHead, addBody),
      h('div', { class: 'row' }, h('button', { class: 'secondary', type: 'button', onclick: act(save) }, 'Save draft'),
        h('button', { type: 'button', onclick: act(async () => { await save(); await post(`/api/versions/${id}/submit`); }) }, 'Submit for review')));
  } else {
    out.push(h('h3', {}, 'Sections'), ...v.sections.map((s) => h('div', { class: 'card' }, h('strong', {}, `${s.position}. ${s.heading}`), h('p', {}, s.body),
      h('div', { class: 'muted' }, `Author ${s.authorId === state.me.id ? 'you' : s.authorId.slice(-4)} · owner organisation ${s.ownerOrganisationId.slice(-4)}`))));
  }
  if (v.approvals.length) out.push(h('h3', {}, 'Reviews'), ...v.approvals.map((a) => h('div', { class: 'card' },
    h('div', { class: 'row between' }, chip(a.decision, a.decision === 'approved' ? 'ok' : 'bad'), h('span', { class: 'muted' }, fmt.dt(a.createdAt) + (a.contentHash === v.contentHash ? '' : ' · stale'))), h('p', {}, a.reason))));
  if (v.status === 'in_review' && has('reviewer')) {
    const reason = h('textarea', { placeholder: 'Reason for your decision (required)' });
    out.push(h('h3', {}, 'Your review'), authors.has(state.me.id) ? banner('warn', 'You contributed to this version, so you cannot approve it (D6).') : null, reason,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: act(() => post(`/api/versions/${id}/approvals`, { decision: 'approved', reason: reason.value })) }, 'Approve'),
        h('button', { class: 'danger', type: 'button', onclick: act(() => post(`/api/versions/${id}/approvals`, { decision: 'rejected', reason: reason.value })) }, 'Reject')));
  }
  if (v.status === 'approved' && ((v.kind === 'canonical' && has('knowledge_steward')) || (v.kind === 'variant' && has('supervisor'))))
    out.push(h('p', {}, h('button', { type: 'button', onclick: act(async () => { const r = await post(`/api/versions/${id}/publish`); if (r.notifiedProjects.length) alert(`${r.notifiedProjects.length} project(s) using the earlier version were notified.`); }) }, 'Publish')));
  if (v.status === 'published' && has('project_manager')) {
    const sel = h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name)));
    out.push(h('h3', {}, 'Adopt in a project'), sel, h('p', {}, h('button', { type: 'button', onclick: act(() => post(`/api/projects/${sel.value}/adoptions`, { versionId: id })) }, 'Adopt this version')));
  }
  if (v.status === 'in_review' && has('supervisor')) {
    const sel = h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name)));
    const days = h('input', { type: 'number', min: 1, max: 7, value: 7 });
    const why = h('textarea', { placeholder: 'Why is an exception needed?' });
    out.push(h('h3', {}, 'Temporary exception (max 7 days)'), sel, h('label', {}, 'Days', days), why,
      h('p', {}, h('button', { class: 'secondary', type: 'button', onclick: act(() => post(`/api/versions/${id}/exceptions`, { projectId: sel.value, days: Number(days.value), reason: why.value })) }, 'Issue exception')));
  }
  if (v.exceptions.length) out.push(h('h3', {}, 'Exceptions'), ...v.exceptions.map((e) => h('div', { class: 'card' }, chip(e.active ? 'active' : 'expired', e.active ? 'warn' : ''), h('p', {}, e.reason), h('div', { class: 'muted' }, `Expires ${fmt.dt(e.expiresAt)}`))));
  const adoptCards = [];
  for (const pr of projects) {
    const list = await get(`/api/projects/${pr.id}/adoptions`);
    for (const a of list.filter((x) => x.versionId === id)) adoptCards.push(h('div', { class: 'card' }, `Adopted by ${pr.name}`, a.newerVersion ? banner('warn', `Version ${a.newerVersion.versionNo} is available; the project keeps this version until its manager adopts the new one.`) : null));
  }
  if (adoptCards.length) out.push(h('h3', {}, 'Adoption'), ...adoptCards);
  view.replaceChildren(...out.filter(Boolean));
}

// ---------------- specialists ----------------
async function specialistsView() {
  titleEl.textContent = 'Specialists';
  const projects = await get('/api/projects');
  const assignments = await get('/api/assignments');
  const start = new Date(Date.now() + 30 * 86400000); start.setMinutes(0, 0, 0); start.setHours(8);
  const f = { skill: h('input', { value: 'pressure vessel inspection' }), cert: h('input', { value: 'PV-CERT' }), start: h('input', { type: 'datetime-local', value: toLocalInput(start) }),
    hours: h('input', { type: 'number', min: 1, max: 744, value: 8 }), project: h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name))) };
  const results = h('div');
  const criteria = () => { const s = new Date(f.start.value); s.setMinutes(0, 0, 0); const e = new Date(s.getTime() + Number(f.hours.value) * 3600000);
    return { startAt: s.toISOString(), endAt: e.toISOString(), skill: f.skill.value, certification: f.cert.value }; };
  const search = async () => {
    results.replaceChildren();
    try {
      const c = criteria();
      const list = await get(`/api/specialists?skill=${encodeURIComponent(c.skill)}&certification=${encodeURIComponent(c.certification)}&startAt=${c.startAt}&endAt=${c.endAt}`);
      results.replaceChildren(h('h3', {}, 'Candidates'), ...list.map((s) => h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('strong', {}, s.name), chip(s.eligibility.eligible ? 'eligible' : 'not eligible', s.eligibility.eligible ? 'ok' : 'bad')),
        h('div', { class: 'muted' }, `${s.skills.join(', ')} · ${s.experienceYears} years`),
        s.certifications.map((c2) => h('div', { class: 'muted' }, `${c2.name} valid until ${fmt.d(c2.validTo)}`)),
        s.eligibility.reasons.length ? h('ul', {}, s.eligibility.reasons.map((r) => h('li', {}, r))) : null,
        s.eligibility.eligible && has('project_manager') ? h('button', { type: 'button', onclick: act(async () => {
          const a = await post('/api/assignments', { projectId: f.project.value, specialistId: s.personId, skill: c.skill, requiredCertification: c.certification, startAt: c.startAt, endAt: c.endAt });
          location.hash = `#/assignment/${a.id}`;
        }, results) }, 'Propose for this project') : null)));
    } catch (e) { showError(e, results); }
  };
  view.replaceChildren(h('h2', {}, 'Find a specialist'),
    h('label', {}, 'Skill', f.skill), h('label', {}, 'Required certificate', f.cert), h('label', {}, 'Start', f.start), h('label', {}, 'Duration (whole hours)', f.hours),
    has('project_manager') ? h('label', {}, 'Project', f.project) : null,
    h('p', {}, h('button', { type: 'button', onclick: search }, 'Search')),
    has('project_manager') ? null : hint('Searching is open to everyone. Proposing a specialist for a project is done by the project manager (sign in as Grace Liu).'), results,
    h('h2', {}, 'Assignments'), ...assignments.map((a) => h('a', { class: 'card link', href: `#/assignment/${a.id}` },
      h('div', { class: 'row between' }, h('strong', {}, a.specialistName), chip(a.status, statusTone(a.status))), h('div', { class: 'muted' }, `${fmt.dt(a.startAt)} → ${fmt.dt(a.endAt)}`))));
}
async function assignmentView(id) {
  const a = await get(`/api/assignments/${id}`);
  titleEl.textContent = 'Assignment';
  const out = [h('p', {}, h('a', { href: '#/specialists' }, '← Specialists')),
    h('div', { class: 'row between' }, h('h2', { style: 'margin:0' }, a.specialistName), chip(a.status, statusTone(a.status))),
    stepper(a.status),
    h('dl', { class: 'kv' }, h('dt', {}, 'Skill'), h('dd', {}, a.skill), h('dt', {}, 'Certificate'), h('dd', {}, a.requiredCertification || '–'),
      h('dt', {}, 'From'), h('dd', {}, fmt.dt(a.startAt)), h('dt', {}, 'To'), h('dd', {}, fmt.dt(a.endAt)),
      h('dt', {}, 'Travel and access'), h('dd', {}, fmt.label(a.permissionsStatus)), h('dt', {}, 'Acknowledged'), h('dd', {}, fmt.dt(a.acknowledgedAt))),
    h('h3', {}, 'Client acceptance'), ...a.acceptances.map((x) => h('div', { class: 'card' }, chip(x.status, x.status === 'accepted' ? 'ok' : x.status === 'void' || x.status === 'declined' ? 'bad' : 'warn'),
      x.decidedBy ? h('span', { class: 'muted' }, ` ${x.decidedBy}, ${fmt.dt(x.decidedAt)}`) : null)),
    h('h3', {}, 'Reservations'), ...a.reservations.map((r) => h('div', { class: 'card' }, chip(r.status, r.status === 'confirmed' ? 'ok' : ''), ` ${r.slots} one-hour slot(s)`))];
  if (has('project_manager')) {
    if (['proposed', 'pending_approval'].includes(a.status)) {
      const who = h('input', { placeholder: 'Client representative name' });
      out.push(h('h3', {}, 'Client decision'), who, h('div', { class: 'row' },
        h('button', { type: 'button', onclick: act(() => post(`/api/assignments/${id}/acceptance`, { decision: 'accepted', decidedBy: who.value })) }, 'Client accepts'),
        h('button', { class: 'danger', type: 'button', onclick: act(() => post(`/api/assignments/${id}/acceptance`, { decision: 'declined', decidedBy: who.value })) }, 'Client refuses')));
    }
    if (a.status === 'accepted') out.push(h('p', {}, h('button', { type: 'button', onclick: act(() => post(`/api/assignments/${id}/confirm`)) }, 'Reserve and confirm slots')));
    if (a.status === 'confirmed') {
      const end = h('input', { type: 'datetime-local', value: toLocalInput(new Date(new Date(a.endAt).getTime() + 4 * 3600000)) });
      out.push(h('p', {}, h('button', { disabled: a.permissionsStatus === 'issued', type: 'button', onclick: act(() => post(`/api/assignments/${id}/permissions`)) }, 'Issue travel and site access')),
        h('h3', {}, 'Extend'), end, h('p', {}, h('button', { class: 'secondary', type: 'button', onclick: act(() => post(`/api/assignments/${id}/extend`, { endAt: new Date(end.value).toISOString() })) }, 'Extend (new reservation for extra hours)')));
    }
    if (['confirmed', 'accepted', 'pending_approval'].includes(a.status)) {
      const specs = await get('/api/specialists');
      const sel = h('select', {}, specs.filter((s) => s.personId !== a.specialistId).map((s) => h('option', { value: s.personId }, s.name)));
      out.push(h('h3', {}, 'Replace specialist'), banner('warn', 'Replacing voids the client acceptance, releases the slots and requires fresh approval (D11).'), sel,
        h('p', {}, h('button', { class: 'secondary', type: 'button', onclick: act(() => post(`/api/assignments/${id}/replace`, { specialistId: sel.value })) }, 'Replace')));
    }
    if (a.status !== 'cancelled') out.push(h('p', {}, h('button', { class: 'danger', type: 'button', onclick: act(() => post(`/api/assignments/${id}/cancel`)) }, 'Cancel assignment')));
  }
  if (!has('project_manager')) out.push(hint('Client acceptance, reservation, extension, replacement and cancellation are done by the project manager. Sign in as Grace Liu to see these actions.'));
  if (has('specialist') && a.specialistId !== state.me.id) out.push(hint('You can acknowledge only your own assignment.'));
  if (has('specialist') && a.specialistId === state.me.id && a.status !== 'confirmed') out.push(hint('You can acknowledge the assignment once the project manager has confirmed it.'));
  if (has('specialist') && a.specialistId === state.me.id && a.status === 'confirmed' && !a.acknowledgedAt)
    out.push(h('p', {}, h('button', { type: 'button', onclick: act(() => post(`/api/assignments/${id}/acknowledge`)) }, 'Accept this assignment')));
  view.replaceChildren(...out);
}

// ---------------- field work ----------------
async function fieldList() {
  titleEl.textContent = 'Field work';
  const out = [h('h2', {}, 'Inspections')];
  try {
    const recs = await get('/api/inspections');
    for (const r of recs) out.push(h('a', { class: 'card link', href: `#/inspection/${r.id}` }, h('div', { class: 'row between' }, h('strong', {}, r.site), chip(r.status, statusTone(r.status))),
      h('div', { class: 'muted' }, `${r.revisions} revision(s) · ${fmt.d(r.createdAt)}`), queue.forRecord(r.id).length ? chip(`${queue.forRecord(r.id).length} waiting to upload`, 'warn') : null));
    if (!recs.length) out.push(h('p', { class: 'muted' }, 'No inspections yet.'));
    if (has('field_engineer')) {
      const projects = await get('/api/projects');
      const procs = await get('/api/procedures');
      const site = h('input', { placeholder: 'Site / equipment, e.g. Unit 4, vessel V-101' });
      const proj = h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name)));
      const proc = h('select', {}, procs.filter((p) => p.latestPublished).map((p) => h('option', { value: p.latestPublished.id }, `${p.title} (v${p.latestPublished.versionNo})`)));
      out.push(h('h3', {}, 'Prepare an inspection (online)'), h('label', {}, 'Project', proj), h('label', {}, 'Guidance to download', proc), h('label', {}, 'Site', site),
        h('p', {}, h('button', { type: 'button', onclick: act(async () => {
          const r = await post('/api/inspections', { projectId: proj.value, site: site.value, guidanceVersionId: proc.value });
          guidanceCache.put(await get(`/api/versions/${proc.value}`));
          location.hash = `#/inspection/${r.id}`;
        }) }, 'Prepare and download guidance')));
    }
  } catch (e) { if (e instanceof NetworkError) out.push(banner('warn', 'You are offline. Open a prepared inspection from the list below or sync later.')); else throw e; }
  view.replaceChildren(...out);
}

function contentForm(initial) {
  const notes = h('textarea', { placeholder: 'Observations' }); notes.value = initial?.notes ?? '';
  const rows = [];
  const box = h('div');
  const addRow = (k = '', v = '') => { const key = h('input', { placeholder: 'Item, e.g. weld W3', value: k }); const val = h('input', { placeholder: 'Finding', value: v }); rows.push({ key, val }); box.append(h('div', { class: 'row' }, h('div', { style: 'flex:1' }, key), h('div', { style: 'flex:1' }, val))); };
  Object.entries(initial?.findings ?? {}).forEach(([k, v]) => addRow(k, v));
  if (!rows.length) addRow();
  return { el: h('div', {}, h('label', {}, 'Notes', notes), h('label', {}, 'Findings'), box, h('p', {}, h('button', { class: 'secondary', type: 'button', onclick: () => addRow() }, 'Add finding'))),
    value: () => ({ notes: notes.value, findings: Object.fromEntries(rows.filter((r) => r.key.value.trim()).map((r) => [r.key.value.trim(), r.val.value])) }) };
}

async function syncQueue(into) {
  let sent = 0;
  for (const item of queue.all()) {
    try {
      const r = await post(`/api/inspections/${item.recordId}/submissions`, { clientKey: item.clientKey, baseRevisionNo: item.baseRevisionNo, content: item.content });
      queue.remove(item.clientKey); sent++;
      into.prepend(banner('ok', `${r.duplicate ? 'Already received' : 'Uploaded'}: receipt ${r.receipt}${r.flags?.length ? ` (${r.flags.map(fmt.label).join(', ')})` : ''}`));
    } catch (e) {
      if (e instanceof NetworkError) { into.prepend(banner('warn', 'Still offline: records stay on this device.')); return sent; }
      showError(e, into); return sent;
    }
  }
  return sent;
}

async function inspectionView(id) {
  titleEl.textContent = 'Inspection';
  let rec = null;
  try { rec = await get(`/api/inspections/${id}`); } catch (e) { if (!(e instanceof NetworkError)) throw e; }
  const waiting = queue.forRecord(id);
  const out = [h('p', {}, h('a', { href: '#/field' }, '← Inspections'))];
  if (!rec) { out.push(banner('warn', 'Offline: showing what is stored on this device.')); }
  else {
    titleEl.textContent = rec.site;
    out.push(h('div', { class: 'row between' }, h('h2', { style: 'margin:0' }, rec.site), chip(rec.status, statusTone(rec.status))));
    if (rec.guidance?.status === 'superseded') out.push(banner('warn', 'The guidance used for this inspection has since been superseded; uploads will be flagged for the manager (UC12 4a).'));
    const g = guidanceCache.get(rec.guidanceVersionId) ?? (await get(`/api/versions/${rec.guidanceVersionId}`).then((v) => { guidanceCache.put(v); return v; }).catch(() => null));
    if (g) out.push(h('details', { class: 'card' }, h('summary', {}, `Guidance v${g.versionNo} (downloaded ${fmt.dt(g.downloadedAt)})`), ...g.sections.map((s) => h('p', {}, h('strong', {}, s.heading), h('br'), s.body))));
  }
  if (rec?.status === 'conflict') {
    const view2 = rec.consolidated;
    out.push(banner('bad', `Concurrent revision(s) ${view2.unresolvedConflicts.join(', ')} need a manager decision (UC22). The signed snapshot is not affected.`));
    if (has('project_manager')) {
      const base = rec.revisions.find((r) => r.revisionNo === view2.basedOnRevision)?.content;
      const form = contentForm(base);
      out.push(h('h3', {}, 'Resolve'), ...rec.revisions.filter((r) => view2.unresolvedConflicts.includes(r.revisionNo)).map((r) => h('div', { class: 'card diff' }, h('strong', {}, `Revision ${r.revisionNo}`), h('pre', {}, JSON.stringify(r.content, null, 2)))),
        form.el, h('p', {}, h('button', { type: 'button', onclick: act(() => post(`/api/inspections/${id}/resolve`, { content: form.value() })) }, 'Save merged revision')));
    }
  }
  if (has('field_engineer')) {
    const base = rec ? rec.consolidated.basedOnRevision : (waiting[waiting.length - 1]?.baseRevisionNo ?? 0);
    const form = contentForm(rec?.consolidated.content ?? waiting[waiting.length - 1]?.content);
    out.push(h('h3', {}, 'Record findings'), h('p', { class: 'muted' }, `Based on revision ${base}. Saving keeps the record on this device with a unique upload key, so sending it twice is safe.`), form.el,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: async (ev) => {
        const c = form.value();
        if (!c.notes.trim() && !Object.keys(c.findings).length) return showError(new Error('Enter notes or at least one finding'), view);
        queue.add({ clientKey: newKey(), recordId: id, baseRevisionNo: base, content: c, savedAt: new Date().toISOString() });
        ev.currentTarget.disabled = true; await render();
      } }, 'Save on this device'),
      h('button', { class: 'secondary', type: 'button', onclick: act(async () => { await syncQueue(view); }) }, 'Upload now')));
  }
  if (waiting.length) out.push(h('h3', {}, 'Waiting to upload'), ...waiting.map((w) => h('div', { class: 'card' }, chip('waiting', 'warn'), ` saved ${fmt.dt(w.savedAt)} · key ${w.clientKey.slice(0, 8)}…`)));
  if (rec) {
    out.push(h('h3', {}, 'Consolidated record (latest findings)'), h('div', { class: 'card' }, rec.consolidated.content ? [h('p', {}, rec.consolidated.content.notes), h('dl', { class: 'kv' }, Object.entries(rec.consolidated.content.findings).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))] : h('span', { class: 'muted' }, 'No revision yet.')),
      h('h3', {}, 'Revisions'), ...rec.revisions.map((r) => {
        const snap = rec.snapshots.find((s) => s.revisionNo === r.revisionNo);
        return h('div', { class: 'card' }, h('div', { class: 'row between' }, h('strong', {}, `Revision ${r.revisionNo}`), h('span', { class: 'muted' }, fmt.dt(r.createdAt))),
          h('div', { class: 'row' }, r.flags.map((f) => chip(f, f === 'resolution' ? 'ok' : 'warn')), snap ? chip(`signed by ${snap.signatory}`, 'ok') : null),
          h('pre', {}, JSON.stringify(r.content, null, 2)),
          !snap && has('field_engineer') ? signForm(id, r.revisionNo) : null);
      }));
  }
  view.replaceChildren(...out.filter(Boolean));
}
function signForm(recordId, revisionNo) {
  const name = h('input', { placeholder: 'Client signatory name' });
  return h('div', {}, name, h('p', {}, h('button', { class: 'secondary', type: 'button', onclick: act(() => post(`/api/inspections/${recordId}/sign`, { revisionNo, signatory: name.value })) }, 'Client signs this revision')));
}

// ---------------- audit ----------------
async function auditView() {
  titleEl.textContent = 'Audit log';
  if (!has('security_officer', 'project_manager', 'knowledge_steward', 'director')) {
    view.replaceChildren(h('h2', {}, 'Audit log'), banner('warn', 'The audit log is open to the security officer, project manager, knowledge steward and director.'),
      h('p', { class: 'muted' }, `You are signed in as ${state.me.name} (${state.me.roles.map(fmt.label).join(', ')}). Use the name button at the top to switch user, for example to Ivan Petrov (security officer) or Grace Liu (project manager).`));
    return;
  }
  const rows = await get('/api/audit?limit=60');
  view.replaceChildren(h('h2', {}, 'Recent changes'), h('p', { class: 'muted' }, 'Append-only (decision D4).'),
    ...rows.map((r) => h('div', { class: 'card' }, h('div', { class: 'row between' }, h('strong', {}, r.action), h('span', { class: 'muted' }, fmt.dt(r.at))), h('div', { class: 'muted' }, `${r.entityType} ${r.entityId.slice(-6)} · by ${r.actorId.slice(-4)}`))));
}


// ---------------- helpers for hints and steps ----------------
function setKids(el, ...nodes) { el.replaceChildren(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false)); }
function hint(text) { return h('p', { class: 'hint' }, h('span', { 'aria-hidden': 'true' }, 'ⓘ '), text); }
const STEPS = ['Propose', 'Accept', 'Confirm', 'Permissions'];
function stepper(status) {
  const at = { proposed: 1, pending_approval: 1, accepted: 2, confirmed: 3, cancelled: -1 }[status] ?? 0;
  return h('ol', { class: 'steps', 'aria-label': 'Progress' }, STEPS.map((t, i) => h('li', { class: i < at ? 'done' : i === at ? 'cur' : '' }, t)));
}

// ---------------- insights (UC02 and UC03) ----------------
async function insightsView() {
  titleEl.textContent = 'Insights';
  const out = [];
  if (has('project_manager', 'client_representative')) {
    const projects = await get('/api/projects');
    const sel = h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name)));
    const box = h('div');
    const load = async () => {
      box.replaceChildren();
      if (!sel.value) return;
      try {
        const r = await get(`/api/projects/${sel.value}/evidence`);
        setKids(box,
          r.readOnly ? hint('Read-only view for the client representative.') : null,
          h('h3', {}, 'Procedure versions in use'),
          ...(r.procedures.length ? r.procedures.map((x) => h('div', { class: 'card' }, h('div', { class: 'row between' }, h('strong', {}, `${x.title} v${x.versionNo}`), chip(x.status, statusTone(x.status))),
            h('div', { class: 'muted' }, `${x.validApprovals} valid approval(s) of ${x.approvals} · adopted ${fmt.d(x.adoptedAt)}`), h('div', { class: 'muted mono' }, `hash ${x.contentHash.slice(0, 16)}…`))) : [h('p', { class: 'muted' }, 'None recorded.')]),
          h('h3', {}, 'Temporary exceptions'),
          ...(r.exceptions.length ? r.exceptions.map((x) => h('div', { class: 'card' }, h('strong', {}, x.reason), h('div', { class: 'muted' }, `${fmt.d(x.issuedAt)} → ${fmt.d(x.expiresAt)}`))) : [h('p', { class: 'muted' }, 'No exception record found.')]),
          h('h3', {}, 'Specialist assignments'),
          ...(r.assignments.length ? r.assignments.map((x) => h('div', { class: 'card' }, h('div', { class: 'row between' }, h('strong', {}, x.specialist), chip(x.status, statusTone(x.status))),
            h('div', { class: 'muted' }, `${fmt.dt(x.startAt)} → ${fmt.dt(x.endAt)}`), h('div', { class: 'muted' }, `Client acceptance: ${x.clientAccepted ? `yes (${x.acceptedBy})` : 'not recorded'} · slots ${x.reservedSlots} · certificate ${x.certificate}`))) : [h('p', { class: 'muted' }, 'None.')]),
          h('h3', {}, 'Gaps in the chain'),
          ...(r.gaps.length ? r.gaps.map((g) => banner('warn', g)) : [banner('ok', 'No gaps found.')]));
      } catch (e) { showError(e, box); }
    };
    sel.addEventListener('change', load);
    out.push(h('h2', {}, 'Evidence trail'), h('p', { class: 'muted' }, 'UC03: what was in force, who approved it, and which gaps exist.'), h('label', {}, 'Project', sel), box);
    await load();
  }
  if (has('director')) {
    const m = await get('/api/metrics');
    out.push(h('h2', {}, 'Reuse and allocation'),
      h('div', { class: 'card' }, h('strong', {}, 'Reuse'), h('p', { class: 'big' }, String(m.reuse.adoptionsPerPublishedVersion)), h('div', { class: 'muted' }, m.reuse.definition),
        h('div', { class: 'muted' }, `${m.reuse.adoptions} adoption(s), ${m.reuse.publishedVersions} published version(s), ${m.reuse.procedures} procedure(s)`)),
      h('div', { class: 'card' }, h('strong', {}, 'Allocation'), h('p', { class: 'big' }, m.allocation.averageConfirmedHours === null ? 'no confirmed assignment' : `${m.allocation.averageConfirmedHours} h`),
        h('div', { class: 'muted' }, m.allocation.definition), h('div', { class: 'muted' }, `${m.allocation.assignments} assignment(s), ${m.allocation.confirmed} confirmed`),
        ...m.allocation.byOffice.map((o) => h('div', { class: 'row between' }, h('span', {}, o.office), o.restricted ? chip('fewer than 5: hidden', 'warn') : h('strong', {}, String(o.assignments))))),
      h('p', { class: 'muted' }, `Not implemented: ${m.notImplemented.join('; ')}. As of ${fmt.dt(m.asOf)}.`));
  }
  if (!out.length) out.push(h('h2', {}, 'Insights'), banner('warn', 'Evidence trails are for the project manager and, read-only, the client representative. Reuse and allocation metrics are for the director.'),
    h('p', { class: 'muted' }, `You are signed in as ${state.me.name} (${state.me.roles.map(fmt.label).join(', ')}). Switch user with the name button at the top, for example Grace Liu or Julia Novak.`));
  view.replaceChildren(...out.filter(Boolean));
}

// ---------------- roles and access (Table 3 of Coursework 1) ----------------
async function rolesView() {
  titleEl.textContent = 'Roles and access';
  const { actors, systems } = await get('/api/actors');
  view.replaceChildren(h('p', {}, h('a', { href: '#/' }, '← Home')), h('h2', {}, 'Actors of Nexus'),
    h('p', { class: 'muted' }, 'Roles from the use case model. The list shows what each role can do in this prototype.'),
    ...actors.map((a) => h('div', { class: `card${state.me.roles.includes(a.role) ? ' mine' : ''}` }, h('div', { class: 'row between' }, h('strong', {}, fmt.label(a.role)), chip(a.kind)),
      h('div', { class: 'muted' }, a.summary), h('ul', {}, a.does.map((d) => h('li', {}, d))), h('div', { class: 'muted' }, `Limit: ${a.limits}`))),
    h('h3', {}, 'External systems (simulated)'),
    ...systems.map((x) => h('div', { class: 'card' }, h('strong', {}, x.name), h('div', { class: 'muted' }, `${x.role}. Here: ${x.simulated}.`))));
}

// ---------------- shell ----------------
const TABS = [['#/', 'Home', '⌂'], ['#/knowledge', 'Knowledge', '☰'], ['#/specialists', 'Specialists', '☺'], ['#/field', 'Field', '✎'], ['#/insights', 'Insights', '∑'], ['#/audit', 'Audit', '✓']];
function renderTabs() {
  const here = location.hash || '#/';
  const tabs = [...TABS];
  tabsEl.hidden = false;
  tabsEl.replaceChildren(...tabs.map(([href, label, icon]) => h('a', { href, 'aria-current': (href === '#/' ? here === '#/' : here.startsWith(href) || (href === '#/knowledge' && here.startsWith('#/version')) || (href === '#/specialists' && here.startsWith('#/assignment')) || (href === '#/field' && here.startsWith('#/inspection'))) ? 'page' : null }, h('span', { 'aria-hidden': 'true' }, icon), label)));
}

async function render() {
  if (!session.userId) { tabsEl.hidden = true; document.getElementById('rolebar').hidden = true; whoBtn.hidden = true; modeBtn.hidden = true; return signIn(); }
  const section = location.hash.replace(/^#\/?/, '').split('/');
  renderTabs();
  try {
    if (section[0] === '') await home();
    else if (section[0] === 'knowledge') section[1] ? await procedureView(section[1]) : await knowledgeList();
    else if (section[0] === 'version') await versionView(section[1]);
    else if (section[0] === 'specialists') await specialistsView();
    else if (section[0] === 'assignment') await assignmentView(section[1]);
    else if (section[0] === 'field') await fieldList();
    else if (section[0] === 'inspection') await inspectionView(section[1]);
    else if (section[0] === 'audit') await auditView();
    else if (section[0] === 'insights') await insightsView();
    else if (section[0] === 'roles') await rolesView();
    else await home();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { session.userId = null; return boot(); }
    view.replaceChildren(h('p', {}, h('a', { href: '#/' }, '← Home')), banner('bad', e.message));
  }
  view.focus({ preventScroll: true });
}

async function boot() {
  if (!session.userId) { whoBtn.hidden = true; document.getElementById('rolebar').hidden = true; return render(); }
  try { state.me = await get('/api/me'); } catch (e) { if (e instanceof ApiError) { session.userId = null; return render(); } }
  whoBtn.hidden = false; modeBtn.hidden = false;
  whoBtn.textContent = state.me ? `${state.me.name.split(' ')[0]} ⏏` : 'Sign out';
  const rb = document.getElementById('rolebar');
  rb.hidden = !state.me; if (state.me) rb.textContent = `Signed in as ${state.me.name} · ${state.me.roles.map(fmt.label).join(', ')} · ${state.me.office}`;
  whoBtn.title = 'Switch user';
  await render();
}
whoBtn.addEventListener('click', () => { session.userId = null; location.hash = '#/'; boot(); });
modeBtn.addEventListener('click', async () => {
  session.forceOffline = !session.forceOffline;
  modeBtn.textContent = session.forceOffline ? 'Go online' : 'Go offline';
  offlineBar.hidden = !session.forceOffline;
  if (!session.forceOffline && queue.all().length) { view.prepend(banner('ok', 'Back online: uploading saved records…')); await syncQueue(view); await render(); }
  else await render();
});
window.addEventListener('hashchange', render);
window.addEventListener('online', () => { offlineBar.hidden = true; });
window.addEventListener('offline', () => { offlineBar.hidden = false; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
