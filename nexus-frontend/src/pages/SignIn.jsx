import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { get, fmt } from '../api.js';
import { useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Screen } from '../ui.jsx';

export default function SignIn() {
  useTitle('Sign in');
  const { signIn } = useAuth();
  const nav = useNavigate();
  const users = useLoad(() => get('/api/users'));
  return (
    <Screen load={users}>
      {(list) => (
        <>
          <p className="muted">Demo sign-in. The HR system and the client authorisation list are simulated (decision D18); choose a person to act as.</p>
          {list.map((u) => (
            <button key={u.id} type="button" className="card link" style={{ width: '100%', textAlign: 'left', color: 'inherit', background: 'var(--card)', borderColor: 'var(--line)' }}
              onClick={async () => { await signIn(u.id); nav('/'); }}>
              <strong>{u.name}</strong>
              <div className="muted">{u.roles.map(fmt.label).join(', ')} · {u.office}</div>
            </button>
          ))}
        </>
      )}
    </Screen>
  );
}
