import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { fmt, get, post, put } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Chip, ErrorBox, Screen, statusTone } from '../ui.jsx';

async function loadVersion(id) {
  const [v, projects] = await Promise.all([get(`/api/versions/${id}`), get('/api/projects')]);
  const adoptions = [];
  for (const pr of projects) {
    const list = await get(`/api/projects/${pr.id}/adoptions`);
    for (const a of list.filter((x) => x.versionId === id)) adoptions.push({ project: pr, adoption: a });
  }
  return { v, projects, adoptions };
}

function DraftEditor({ v, id, act }) {
  const [sections, setSections] = useState(v.sections.map((s) => ({ heading: s.heading, body: s.body })));
  const [extra, setExtra] = useState({ heading: '', body: '' });
  const edit = (i, field, value) => setSections((s) => s.map((x, k) => (k === i ? { ...x, [field]: value } : x)));
  const payload = () => ({ sections: [...sections, ...(extra.heading.trim() && extra.body.trim() ? [extra] : [])] });
  return (
    <>
      <h3>Edit draft</h3>
      {sections.map((s, i) => (
        <div className="card" key={i}>
          <input aria-label="Heading" value={s.heading} onChange={(e) => edit(i, 'heading', e.target.value)} />
          <textarea aria-label="Body" value={s.body} onChange={(e) => edit(i, 'body', e.target.value)} />
        </div>
      ))}
      <div className="card">
        <strong>Add a section</strong>
        <input placeholder="New section heading" value={extra.heading} onChange={(e) => setExtra({ ...extra, heading: e.target.value })} />
        <textarea placeholder="New section text" value={extra.body} onChange={(e) => setExtra({ ...extra, body: e.target.value })} />
      </div>
      <div className="row">
        <button className="secondary" type="button" disabled={act.busy} onClick={act.run(() => put(`/api/versions/${id}/sections`, payload()))}>Save draft</button>
        <button type="button" disabled={act.busy} onClick={act.run(async () => { await put(`/api/versions/${id}/sections`, payload()); await post(`/api/versions/${id}/submit`); })}>Submit for review</button>
      </div>
    </>
  );
}

function ReviewForm({ v, id, act, me }) {
  const [reason, setReason] = useState('');
  const contributor = v.sections.some((s) => s.authorId === me.id);
  return (
    <>
      <h3>Your review</h3>
      {contributor && <Banner kind="warn">You contributed to this version, so you cannot approve it (D6).</Banner>}
      <textarea placeholder="Reason for your decision (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="row">
        <button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/versions/${id}/approvals`, { decision: 'approved', reason }))}>Approve</button>
        <button className="danger" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/versions/${id}/approvals`, { decision: 'rejected', reason }))}>Reject</button>
      </div>
    </>
  );
}

function AdoptForm({ projects, id, act }) {
  const [project, setProject] = useState(projects[0]?.id ?? '');
  return (
    <>
      <h3>Adopt in a project</h3>
      <select value={project} onChange={(e) => setProject(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <p><button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/projects/${project}/adoptions`, { versionId: id }))}>Adopt this version</button></p>
    </>
  );
}

function ExceptionForm({ projects, id, act }) {
  const [project, setProject] = useState(projects[0]?.id ?? '');
  const [days, setDays] = useState(7);
  const [why, setWhy] = useState('');
  return (
    <>
      <h3>Temporary exception (max 7 days)</h3>
      <select value={project} onChange={(e) => setProject(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <label>Days<input type="number" min={1} max={7} value={days} onChange={(e) => setDays(e.target.value)} /></label>
      <textarea placeholder="Why is an exception needed?" value={why} onChange={(e) => setWhy(e.target.value)} />
      <p><button className="secondary" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/versions/${id}/exceptions`, { projectId: project, days: Number(days), reason: why }))}>Issue exception</button></p>
    </>
  );
}

export default function Version() {
  const { id } = useParams();
  const { me, has } = useAuth();
  const load = useLoad(() => loadVersion(id), [id]);
  const act = useAction(load.reload);
  useTitle(load.data ? `Version ${load.data.v.versionNo}` : 'Version');
  return (
    <Screen load={load}>
      {({ v, projects, adoptions }) => (
        <>
          <p><Link to={`/knowledge/${v.procedureId}`}>← Versions</Link></p>
          <ErrorBox error={act.error} />
          <div className="row between">
            <h2 style={{ margin: 0 }}>{v.kind === 'variant' ? `Variant: ${v.equipmentScope}` : 'Canonical version'}</h2>
            <Chip text={v.status} tone={statusTone(v.status)} />
          </div>
          <dl className="kv">
            <dt>Approvals</dt><dd>{v.validApprovals} of {v.approvalsNeeded} independent approvals</dd>
            <dt>Content hash</dt><dd>{v.contentHash ? `${v.contentHash.slice(0, 16)}…` : 'not yet fixed (draft)'}</dd>
            <dt>Published</dt><dd>{fmt.dt(v.publishedAt)}</dd>
          </dl>
          {v.status === 'draft' && has('author') ? <DraftEditor v={v} id={id} act={act} /> : (
            <>
              <h3>Sections</h3>
              {v.sections.map((s) => (
                <div className="card" key={s.position}>
                  <strong>{s.position}. {s.heading}</strong>
                  <p>{s.body}</p>
                  <div className="muted">Author {s.authorId === me.id ? 'you' : s.authorId.slice(-4)} · owner organisation {s.ownerOrganisationId.slice(-4)}</div>
                </div>
              ))}
            </>
          )}
          {v.approvals.length > 0 && (
            <>
              <h3>Reviews</h3>
              {v.approvals.map((a, i) => (
                <div className="card" key={i}>
                  <div className="row between"><Chip text={a.decision} tone={a.decision === 'approved' ? 'ok' : 'bad'} /><span className="muted">{fmt.dt(a.createdAt)}{a.contentHash === v.contentHash ? '' : ' · stale'}</span></div>
                  <p>{a.reason}</p>
                </div>
              ))}
            </>
          )}
          {v.status === 'in_review' && has('reviewer') && <ReviewForm v={v} id={id} act={act} me={me} />}
          {v.status === 'approved' && ((v.kind === 'canonical' && has('knowledge_steward')) || (v.kind === 'variant' && has('supervisor'))) && (
            <p><button type="button" disabled={act.busy} onClick={act.run(async () => {
              const r = await post(`/api/versions/${id}/publish`);
              if (r.notifiedProjects.length) window.alert(`${r.notifiedProjects.length} project(s) using the earlier version were notified.`);
            })}>Publish</button></p>
          )}
          {v.status === 'published' && has('project_manager') && <AdoptForm projects={projects} id={id} act={act} />}
          {v.status === 'in_review' && has('supervisor') && <ExceptionForm projects={projects} id={id} act={act} />}
          {v.exceptions.length > 0 && (
            <>
              <h3>Exceptions</h3>
              {v.exceptions.map((e, i) => (
                <div className="card" key={i}><Chip text={e.active ? 'active' : 'expired'} tone={e.active ? 'warn' : ''} /><p>{e.reason}</p><div className="muted">Expires {fmt.dt(e.expiresAt)}</div></div>
              ))}
            </>
          )}
          {adoptions.length > 0 && (
            <>
              <h3>Adoption</h3>
              {adoptions.map(({ project, adoption }) => (
                <div className="card" key={project.id}>Adopted by {project.name}
                  {adoption.newerVersion && <Banner kind="warn">Version {adoption.newerVersion.versionNo} is available; the project keeps this version until its manager adopts the new one.</Banner>}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Screen>
  );
}
