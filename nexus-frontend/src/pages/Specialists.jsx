import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { fmt, get, post, toLocalInput } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Chip, ErrorBox, Hint, Screen, statusTone } from '../ui.jsx';

const defaultStart = () => { const s = new Date(Date.now() + 30 * 86400000); s.setMinutes(0, 0, 0); s.setHours(8); return toLocalInput(s); };

function Candidate({ s, criteria, project, canPropose }) {
  const nav = useNavigate();
  const act = useAction();
  return (
    <div className="card">
      <ErrorBox error={act.error} />
      <div className="row between"><strong>{s.name}</strong><Chip text={s.eligibility.eligible ? 'eligible' : 'not eligible'} tone={s.eligibility.eligible ? 'ok' : 'bad'} /></div>
      <div className="muted">{s.skills.join(', ')} · {s.experienceYears} years</div>
      {s.certifications.map((c, i) => <div className="muted" key={i}>{c.name} valid until {fmt.d(c.validTo)}</div>)}
      {s.eligibility.reasons.length > 0 && <ul>{s.eligibility.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      {s.eligibility.eligible && canPropose && (
        <button type="button" disabled={act.busy} onClick={act.run(async () => {
          const a = await post('/api/assignments', { projectId: project, specialistId: s.personId, skill: criteria.skill, requiredCertification: criteria.certification, startAt: criteria.startAt, endAt: criteria.endAt });
          nav(`/assignment/${a.id}`);
        })}>Propose for this project</button>
      )}
    </div>
  );
}

export default function Specialists() {
  useTitle('Specialists');
  const { has } = useAuth();
  const data = useLoad(async () => ({ projects: await get('/api/projects'), assignments: await get('/api/assignments') }));
  const [f, setF] = useState({ skill: 'pressure vessel inspection', cert: 'PV-CERT', start: defaultStart(), hours: 8, project: '' });
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const search = async () => {
    setError(null); setFound(null);
    try {
      const s = new Date(f.start); s.setMinutes(0, 0, 0);
      const e = new Date(s.getTime() + Number(f.hours) * 3600000);
      const criteria = { startAt: s.toISOString(), endAt: e.toISOString(), skill: f.skill, certification: f.cert };
      const list = await get(`/api/specialists?skill=${encodeURIComponent(criteria.skill)}&certification=${encodeURIComponent(criteria.certification)}&startAt=${criteria.startAt}&endAt=${criteria.endAt}`);
      setFound({ list, criteria });
    } catch (e) { setError(e); }
  };

  return (
    <Screen load={data}>
      {({ projects, assignments }) => {
        const project = f.project || projects[0]?.id || '';
        return (
          <>
            <h2>Find a specialist</h2>
            <label>Skill<input value={f.skill} onChange={set('skill')} /></label>
            <label>Required certificate<input value={f.cert} onChange={set('cert')} /></label>
            <label>Start<input type="datetime-local" value={f.start} onChange={set('start')} /></label>
            <label>Duration (whole hours)<input type="number" min={1} max={744} value={f.hours} onChange={set('hours')} /></label>
            {has('project_manager') && <label>Project<select value={project} onChange={set('project')}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
            <p><button type="button" onClick={search}>Search</button></p>
            {!has('project_manager') && <Hint>Searching is open to everyone. Proposing a specialist for a project is done by the project manager (sign in as Grace Liu).</Hint>}
            <ErrorBox error={error} />
            {found && (
              <>
                <h3>Candidates</h3>
                {found.list.map((s) => <Candidate key={s.personId} s={s} criteria={found.criteria} project={project} canPropose={has('project_manager')} />)}
              </>
            )}
            <h2>Assignments</h2>
            {assignments.map((a) => (
              <Link key={a.id} className="card link" to={`/assignment/${a.id}`}>
                <div className="row between"><strong>{a.specialistName}</strong><Chip text={a.status} tone={statusTone(a.status)} /></div>
                <div className="muted">{fmt.dt(a.startAt)} → {fmt.dt(a.endAt)}</div>
              </Link>
            ))}
          </>
        );
      }}
    </Screen>
  );
}
