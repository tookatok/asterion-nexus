import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { get, post } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Chip, ErrorBox, Screen } from '../ui.jsx';

// UC01: locate published procedures. The server applies the access decision of UC16 and reports how many matches it withheld.
function Search() {
  const [q, setQ] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const run = async () => {
    setError(null); setResult(null);
    if (!q.trim()) return;
    try { setResult(await get(`/api/search?q=${encodeURIComponent(q)}`)); } catch (e) { setError(e); }
  };
  return (
    <>
      <h2>Locate a procedure</h2>
      <div className="row nowrap">
        <input type="search" placeholder="Search published procedures (title or text)" aria-label="Search" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} />
        <button type="button" onClick={run}>Search</button>
      </div>
      <ErrorBox error={error} />
      {result && (
        <>
          <h3>{result.results.length} result(s)</h3>
          {result.results.map((x) => (
            <Link key={x.versionId} className="card link" to={`/version/${x.versionId}`}>
              <strong>{x.title}</strong>
              <div className="row"><Chip text={`v${x.versionNo}`} tone="ok" /><Chip text={x.kind} />{x.inspectOnly && <Chip text="inspect only" tone="warn" />}</div>
              <div className="muted mono">hash {x.contentHash.slice(0, 12)}…</div>
            </Link>
          ))}
          {result.hiddenCount > 0 && <p className="muted">{result.hiddenCount} further result(s) exist but you are not permitted to see them (UC16).</p>}
        </>
      )}
    </>
  );
}

export default function Knowledge() {
  useTitle('Knowledge');
  const { has } = useAuth();
  const procs = useLoad(() => get('/api/procedures'));
  const [title, setTitle] = useState('');
  const act = useAction(procs.reload);
  return (
    <>
      <Search />
      <h2>Procedures</h2>
      <Screen load={procs}>
        {(list) => list.map((p) => (
          <Link key={p.id} className="card link" to={`/knowledge/${p.id}`}>
            <strong>{p.title}</strong>
            <div className="row">
              {p.latestPublished ? <Chip text={`v${p.latestPublished.versionNo} published`} tone="ok" /> : <Chip text="no published version" tone="warn" />}
              <span className="muted">{p.versionCount} version(s)</span>
            </div>
          </Link>
        ))}
      </Screen>
      {has('author', 'knowledge_steward') && (
        <>
          <h3>New procedure</h3>
          <ErrorBox error={act.error} />
          <input placeholder="Procedure title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <p><button type="button" disabled={act.busy} onClick={act.run(async () => { await post('/api/procedures', { title }); setTitle(''); })}>Create</button></p>
        </>
      )}
    </>
  );
}
