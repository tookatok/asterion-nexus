import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { get } from '../api.js';
import { useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Chip, Screen } from '../ui.jsx';

export default function Home() {
  useTitle('Nexus');
  const { me } = useAuth();
  const projects = useLoad(() => get('/api/projects'));
  return (
    <Screen load={projects}>
      {(list) => (
        <>
          <h2>Hello, {me.name.split(' ')[0]}</h2>
          <p>{me.roles.map((r) => <Chip key={r} text={r} />)}</p>
          <h3>Your projects</h3>
          {list.map((p) => <div className="card" key={p.id}><strong>{p.name}</strong><div className="muted">{p.status}</div></div>)}
          <p><Link to="/roles">What can my role do? Roles and access →</Link></p>
          <h3>Where to go</h3>
          <div className="card">
            <p>Knowledge: procedures, review and adoption.</p>
            <p>Specialists: search, client acceptance and reservation.</p>
            <p>Field: record inspections, work offline, sign and resolve conflicts.</p>
            <p>Insights: evidence trail and metrics. Audit: append-only log.</p>
          </div>
        </>
      )}
    </Screen>
  );
}
