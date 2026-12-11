import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { NetworkError, fmt, get, guidanceCache, post, queue } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Chip, ErrorBox, Screen, statusTone } from '../ui.jsx';

function Prepare() {
  const nav = useNavigate();
  const data = useLoad(async () => ({ projects: await get('/api/projects'), procs: (await get('/api/procedures')).filter((p) => p.latestPublished) }));
  const [site, setSite] = useState('');
  const [project, setProject] = useState('');
  const [guidance, setGuidance] = useState('');
  const act = useAction();
  return (
    <Screen load={data}>
      {({ projects, procs }) => (
        <>
          <h3>Prepare an inspection (online)</h3>
          <ErrorBox error={act.error} />
          <label>Project<select value={project || projects[0]?.id || ''} onChange={(e) => setProject(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Guidance to download<select value={guidance || procs[0]?.latestPublished.id || ''} onChange={(e) => setGuidance(e.target.value)}>
            {procs.map((p) => <option key={p.id} value={p.latestPublished.id}>{p.title} (v{p.latestPublished.versionNo})</option>)}</select></label>
          <label>Site<input placeholder="Site / equipment, e.g. Unit 4, vessel V-101" value={site} onChange={(e) => setSite(e.target.value)} /></label>
          <p>
            <button type="button" disabled={act.busy} onClick={act.run(async () => {
              const gid = guidance || procs[0]?.latestPublished.id;
              const r = await post('/api/inspections', { projectId: project || projects[0]?.id, site, guidanceVersionId: gid });
              guidanceCache.put(await get(`/api/versions/${gid}`));
              nav(`/inspection/${r.id}`);
            })}>Prepare and download guidance</button>
          </p>
        </>
      )}
    </Screen>
  );
}

export default function Field() {
  useTitle('Field work');
  const { has, tick, offline: forced } = useAuth();
  const recs = useLoad(() => get('/api/inspections'), [tick, forced]);
  const offline = recs.error instanceof NetworkError;
  return (
    <>
      <h2>Inspections</h2>
      {offline ? <Banner kind="warn">You are offline. Open a prepared inspection from the list below or sync later.</Banner> : recs.error ? <ErrorBox error={recs.error} /> : null}
      {recs.data && (recs.data.length === 0 ? <p className="muted">No inspections yet.</p> : recs.data.map((r) => (
        <Link key={r.id} className="card link" to={`/inspection/${r.id}`}>
          <div className="row between"><strong>{r.site}</strong><Chip text={r.status} tone={statusTone(r.status)} /></div>
          <div className="muted">{r.revisions} revision(s) · {fmt.d(r.createdAt)}</div>
          {queue.forRecord(r.id).length > 0 && <Chip text={`${queue.forRecord(r.id).length} waiting to upload`} tone="warn" />}
        </Link>
      )))}
      {has('field_engineer') && !offline && <Prepare />}
    </>
  );
}
