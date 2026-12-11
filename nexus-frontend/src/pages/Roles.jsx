import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { get } from '../api.js';
import { fmt } from '../api.js';
import { useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Chip, Screen } from '../ui.jsx';

// The actors of Coursework 1 (Table 3), served by the back end so that the screen and the model cannot drift apart.
export default function Roles() {
  useTitle('Roles and access');
  const { me } = useAuth();
  const load = useLoad(() => get('/api/actors'));
  return (
    <Screen load={load}>
      {({ actors, systems }) => (
        <>
          <p><Link to="/">← Home</Link></p>
          <h2>Actors of Nexus</h2>
          <p className="muted">Roles from the use case model. The list shows what each role can do in this prototype.</p>
          {actors.map((a) => (
            <div className={`card${me.roles.includes(a.role) ? ' mine' : ''}`} key={a.role}>
              <div className="row between"><strong>{fmt.label(a.role)}</strong><Chip text={a.kind} /></div>
              <div className="muted">{a.summary}</div>
              <ul>{a.does.map((d, i) => <li key={i}>{d}</li>)}</ul>
              <div className="muted">Limit: {a.limits}</div>
            </div>
          ))}
          <h3>External systems (simulated)</h3>
          {systems.map((x) => <div className="card" key={x.name}><strong>{x.name}</strong><div className="muted">{x.role}. Here: {x.simulated}.</div></div>)}
        </>
      )}
    </Screen>
  );
}
