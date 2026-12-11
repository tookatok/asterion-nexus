import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { fmt, get, post } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Chip, ErrorBox, Screen, statusTone } from '../ui.jsx';

export default function Procedure() {
  const { id } = useParams();
  const { has } = useAuth();
  const nav = useNavigate();
  const p = useLoad(() => get(`/api/procedures/${id}`), [id]);
  const [kind, setKind] = useState('canonical');
  const [scope, setScope] = useState('');
  const act = useAction(p.reload);
  useTitle(p.data?.title ?? 'Procedure');
  return (
    <Screen load={p}>
      {(proc) => {
        const latest = proc.versions[0];
        return (
          <>
            <p><Link to="/knowledge">← Procedures</Link></p>
            <h2>Versions</h2>
            {proc.versions.map((v) => (
              <Link key={v.id} className="card link" to={`/version/${v.id}`}>
                <div className="row between"><strong>Version {v.versionNo}</strong><Chip text={v.status} tone={statusTone(v.status)} /></div>
                <div className="muted">{v.kind}{v.equipmentScope ? ` · ${v.equipmentScope}` : ''} · created {fmt.d(v.createdAt)}</div>
              </Link>
            ))}
            {has('author') && (
              <>
                <h3>Start a new version</h3>
                <ErrorBox error={act.error} />
                <label>Kind
                  <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="canonical">Canonical</option><option value="variant">Variant</option></select>
                </label>
                <input placeholder="Equipment scope (variants only)" value={scope} onChange={(e) => setScope(e.target.value)} />
                <p>
                  <button type="button" disabled={act.busy} onClick={act.run(async () => {
                    const v = await post(`/api/procedures/${id}/versions`, { kind, equipmentScope: scope, baseVersionId: latest?.id });
                    nav(`/version/${v.id}`);
                  })}>{latest ? `Copy version ${latest.versionNo} into a draft` : 'Create first draft'}</button>
                </p>
              </>
            )}
          </>
        );
      }}
    </Screen>
  );
}
