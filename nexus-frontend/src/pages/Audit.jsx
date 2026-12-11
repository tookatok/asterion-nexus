import { useAuth } from '../auth.jsx';
import { fmt, get } from '../api.js';
import { useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Screen } from '../ui.jsx';

function Log() {
  const load = useLoad(() => get('/api/audit?limit=60'));
  return (
    <Screen load={load}>
      {(rows) => (
        <>
          <h2>Recent changes</h2>
          <p className="muted">Append-only (decision D4).</p>
          {rows.map((r) => (
            <div className="card" key={r.id}>
              <div className="row between"><strong>{r.action}</strong><span className="muted">{fmt.dt(r.at)}</span></div>
              <div className="muted">{r.entityType} {r.entityId.slice(-6)} · by {r.actorId.slice(-4)}</div>
            </div>
          ))}
        </>
      )}
    </Screen>
  );
}

export default function Audit() {
  useTitle('Audit log');
  const { me, has } = useAuth();
  if (!has('security_officer', 'project_manager', 'knowledge_steward', 'director')) {
    return (
      <>
        <h2>Audit log</h2>
        <Banner kind="warn">The audit log is open to the security officer, project manager, knowledge steward and director.</Banner>
        <p className="muted">You are signed in as {me.name} ({me.roles.map(fmt.label).join(', ')}). Use the name button at the top to switch user, for example to Ivan Petrov (security officer) or Grace Liu (project manager).</p>
      </>
    );
  }
  return <Log />;
}
