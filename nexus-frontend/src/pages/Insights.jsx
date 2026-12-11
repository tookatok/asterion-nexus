import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { fmt, get } from '../api.js';
import { useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Chip, ErrorBox, Hint, Screen, statusTone } from '../ui.jsx';

function Evidence() {
  const projects = useLoad(() => get('/api/projects'));
  const [chosen, setChosen] = useState('');
  return (
    <>
      <h2>Evidence trail</h2>
      <p className="muted">UC03: what was in force, who approved it, and which gaps exist.</p>
      <Screen load={projects}>
        {(list) => {
          const project = chosen || list[0]?.id;
          return (
            <>
              <label>Project<select value={project ?? ''} onChange={(e) => setChosen(e.target.value)}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              {project && <EvidenceFor project={project} />}
            </>
          );
        }}
      </Screen>
    </>
  );
}

function EvidenceFor({ project }) {
  const load = useLoad(() => get(`/api/projects/${project}/evidence`), [project]);
  return (
    <Screen load={load}>
      {(r) => (
        <>
          {r.readOnly && <Hint>Read-only view for the client representative.</Hint>}
          <h3>Procedure versions in use</h3>
          {r.procedures.length ? r.procedures.map((x, i) => (
            <div className="card" key={i}>
              <div className="row between"><strong>{x.title} v{x.versionNo}</strong><Chip text={x.status} tone={statusTone(x.status)} /></div>
              <div className="muted">{x.validApprovals} valid approval(s) of {x.approvals} · adopted {fmt.d(x.adoptedAt)}</div>
              <div className="muted mono">hash {x.contentHash.slice(0, 16)}…</div>
            </div>
          )) : <p className="muted">None recorded.</p>}
          <h3>Temporary exceptions</h3>
          {r.exceptions.length ? r.exceptions.map((x, i) => <div className="card" key={i}><strong>{x.reason}</strong><div className="muted">{fmt.d(x.issuedAt)} → {fmt.d(x.expiresAt)}</div></div>) : <p className="muted">No exception record found.</p>}
          <h3>Specialist assignments</h3>
          {r.assignments.length ? r.assignments.map((x, i) => (
            <div className="card" key={i}>
              <div className="row between"><strong>{x.specialist}</strong><Chip text={x.status} tone={statusTone(x.status)} /></div>
              <div className="muted">{fmt.dt(x.startAt)} → {fmt.dt(x.endAt)}</div>
              <div className="muted">Client acceptance: {x.clientAccepted ? `yes (${x.acceptedBy})` : 'not recorded'} · slots {x.reservedSlots} · certificate {x.certificate}</div>
            </div>
          )) : <p className="muted">None.</p>}
          <h3>Gaps in the chain</h3>
          {r.gaps.length ? r.gaps.map((g, i) => <Banner key={i} kind="warn">{g}</Banner>) : <Banner kind="ok">No gaps found.</Banner>}
        </>
      )}
    </Screen>
  );
}

function Metrics() {
  const load = useLoad(() => get('/api/metrics'));
  return (
    <Screen load={load}>
      {(m) => (
        <>
          <h2>Reuse and allocation</h2>
          <div className="card">
            <strong>Reuse</strong>
            <p className="big">{String(m.reuse.adoptionsPerPublishedVersion)}</p>
            <div className="muted">{m.reuse.definition}</div>
            <div className="muted">{m.reuse.adoptions} adoption(s), {m.reuse.publishedVersions} published version(s), {m.reuse.procedures} procedure(s)</div>
          </div>
          <div className="card">
            <strong>Allocation</strong>
            <p className="big">{m.allocation.averageConfirmedHours === null ? 'no confirmed assignment' : `${m.allocation.averageConfirmedHours} h`}</p>
            <div className="muted">{m.allocation.definition}</div>
            <div className="muted">{m.allocation.assignments} assignment(s), {m.allocation.confirmed} confirmed</div>
            {m.allocation.byOffice.map((o) => (
              <div className="row between" key={o.office}><span>{o.office}</span>{o.restricted ? <Chip text="fewer than 5: hidden" tone="warn" /> : <strong>{String(o.assignments)}</strong>}</div>
            ))}
          </div>
          <p className="muted">Not implemented: {m.notImplemented.join('; ')}. As of {fmt.dt(m.asOf)}.</p>
        </>
      )}
    </Screen>
  );
}

export default function Insights() {
  useTitle('Insights');
  const { me, has } = useAuth();
  const showEvidence = has('project_manager', 'client_representative');
  const showMetrics = has('director');
  if (!showEvidence && !showMetrics) {
    return (
      <>
        <h2>Insights</h2>
        <Banner kind="warn">Evidence trails are for the project manager and, read-only, the client representative. Reuse and allocation metrics are for the director.</Banner>
        <p className="muted">You are signed in as {me.name} ({me.roles.map(fmt.label).join(', ')}). Switch user with the name button at the top, for example Grace Liu or Julia Novak.</p>
      </>
    );
  }
  return <>{showEvidence && <Evidence />}{showMetrics && <Metrics />}</>;
}
