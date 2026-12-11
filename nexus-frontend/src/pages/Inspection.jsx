import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { NetworkError, fmt, get, guidanceCache, newKey, post, queue } from '../api.js';
import { syncQueue } from '../sync.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Chip, ErrorBox, Screen, statusTone } from '../ui.jsx';

// Findings are entered as free notes and a list of item/finding pairs.
const toForm = (c) => {
  const rows = Object.entries(c?.findings ?? {}).map(([k, v]) => ({ k, v }));
  return { notes: c?.notes ?? '', rows: rows.length ? rows : [{ k: '', v: '' }] };
};
const toContent = (f) => ({ notes: f.notes, findings: Object.fromEntries(f.rows.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v])) });

function ContentForm({ form, setForm }) {
  const setRow = (i, field, value) => setForm({ ...form, rows: form.rows.map((r, k) => (k === i ? { ...r, [field]: value } : r)) });
  return (
    <div>
      <label>Notes<textarea placeholder="Observations" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
      <label>Findings</label>
      {form.rows.map((r, i) => (
        <div className="row" key={i}>
          <div style={{ flex: 1 }}><input placeholder="Item, e.g. weld W3" value={r.k} onChange={(e) => setRow(i, 'k', e.target.value)} /></div>
          <div style={{ flex: 1 }}><input placeholder="Finding" value={r.v} onChange={(e) => setRow(i, 'v', e.target.value)} /></div>
        </div>
      ))}
      <p><button className="secondary" type="button" onClick={() => setForm({ ...form, rows: [...form.rows, { k: '', v: '' }] })}>Add finding</button></p>
    </div>
  );
}

function SignForm({ id, revisionNo, act }) {
  const [name, setName] = useState('');
  return (
    <div>
      <input placeholder="Client signatory name" value={name} onChange={(e) => setName(e.target.value)} />
      <p><button className="secondary" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/inspections/${id}/sign`, { revisionNo, signatory: name }))}>Client signs this revision</button></p>
    </div>
  );
}

function Resolve({ rec, id, act }) {
  const view = rec.consolidated;
  const base = rec.revisions.find((r) => r.revisionNo === view.basedOnRevision)?.content;
  const [form, setForm] = useState(toForm(base));
  return (
    <>
      <Banner kind="bad">Concurrent revision(s) {view.unresolvedConflicts.join(', ')} need a manager decision (UC22). The signed snapshot is not affected.</Banner>
      <h3>Resolve</h3>
      {rec.revisions.filter((r) => view.unresolvedConflicts.includes(r.revisionNo)).map((r) => (
        <div className="card diff" key={r.revisionNo}><strong>Revision {r.revisionNo}</strong><pre>{JSON.stringify(r.content, null, 2)}</pre></div>
      ))}
      <ContentForm form={form} setForm={setForm} />
      <p><button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/inspections/${id}/resolve`, { content: toContent(form) }))}>Save merged revision</button></p>
    </>
  );
}

function Record({ rec, id, waiting, reload }) {
  const act = useAction(reload);
  const last = waiting[waiting.length - 1];
  const base = rec ? rec.consolidated.basedOnRevision : (last?.baseRevisionNo ?? 0);
  const [form, setForm] = useState(toForm(rec?.consolidated.content ?? last?.content));
  const [msgs, setMsgs] = useState([]);
  const [localError, setLocalError] = useState(null);
  const save = async () => {
    const c = toContent(form);
    if (!c.notes.trim() && !Object.keys(c.findings).length) { setLocalError(new Error('Enter notes or at least one finding')); return; }
    setLocalError(null);
    queue.add({ clientKey: newKey(), recordId: id, baseRevisionNo: base, content: c, savedAt: new Date().toISOString() });
    await reload();
  };
  const upload = act.run(async () => { const r = await syncQueue(); setMsgs(r.messages); });
  return (
    <>
      {msgs.map((m, i) => <Banner key={i} kind="ok">{m}</Banner>)}
      <ErrorBox error={localError ?? act.error} />
      <h3>Record findings</h3>
      <p className="muted">Based on revision {base}. Saving keeps the record on this device with a unique upload key, so sending it twice is safe.</p>
      <ContentForm form={form} setForm={setForm} />
      <div className="row">
        <button type="button" onClick={save}>Save on this device</button>
        <button className="secondary" type="button" disabled={act.busy} onClick={upload}>Upload now</button>
      </div>
    </>
  );
}

async function loadInspection(id) {
  let rec = null; let guidance = null;
  try {
    rec = await get(`/api/inspections/${id}`);
    guidance = guidanceCache.get(rec.guidanceVersionId) ?? (await get(`/api/versions/${rec.guidanceVersionId}`).then((v) => { guidanceCache.put(v); return guidanceCache.get(v.id); }).catch(() => null));
  } catch (e) { if (!(e instanceof NetworkError)) throw e; }
  return { rec, guidance };
}

export default function Inspection() {
  const { id } = useParams();
  const { has, tick } = useAuth();
  const load = useLoad(() => loadInspection(id), [id, tick]);
  const act = useAction(load.reload);
  useTitle(load.data?.rec?.site ?? 'Inspection');
  return (
    <Screen load={load}>
      {({ rec, guidance }) => {
        const waiting = queue.forRecord(id);
        return (
          <>
            <p><Link to="/field">← Inspections</Link></p>
            <ErrorBox error={act.error} />
            {!rec ? <Banner kind="warn">Offline: showing what is stored on this device.</Banner> : (
              <>
                <div className="row between"><h2 style={{ margin: 0 }}>{rec.site}</h2><Chip text={rec.status} tone={statusTone(rec.status)} /></div>
                {rec.guidance?.status === 'superseded' && <Banner kind="warn">The guidance used for this inspection has since been superseded; uploads will be flagged for the manager (UC12 4a).</Banner>}
                {guidance && (
                  <details className="card">
                    <summary>Guidance v{guidance.versionNo} (downloaded {fmt.dt(guidance.downloadedAt)})</summary>
                    {guidance.sections.map((s) => <p key={s.position}><strong>{s.heading}</strong><br />{s.body}</p>)}
                  </details>
                )}
              </>
            )}
            {rec?.status === 'conflict' && has('project_manager') && <Resolve rec={rec} id={id} act={act} />}
            {rec?.status === 'conflict' && !has('project_manager') && <Banner kind="bad">Concurrent revision(s) {rec.consolidated.unresolvedConflicts.join(', ')} need a manager decision (UC22). The signed snapshot is not affected.</Banner>}
            {has('field_engineer') && <Record key={`${rec?.consolidated.basedOnRevision}-${waiting.length}`} rec={rec} id={id} waiting={waiting} reload={load.reload} />}
            {waiting.length > 0 && (
              <>
                <h3>Waiting to upload</h3>
                {waiting.map((w) => <div className="card" key={w.clientKey}><Chip text="waiting" tone="warn" /> saved {fmt.dt(w.savedAt)} · key {w.clientKey.slice(0, 8)}…</div>)}
              </>
            )}
            {rec && (
              <>
                <h3>Consolidated record (latest findings)</h3>
                <div className="card">
                  {rec.consolidated.content ? (
                    <>
                      <p>{rec.consolidated.content.notes}</p>
                      <dl className="kv">{Object.entries(rec.consolidated.content.findings).map(([k, v]) => [<dt key={`${k}t`}>{k}</dt>, <dd key={`${k}d`}>{v}</dd>])}</dl>
                    </>
                  ) : <span className="muted">No revision yet.</span>}
                </div>
                <h3>Revisions</h3>
                {rec.revisions.map((r) => {
                  const snap = rec.snapshots.find((s) => s.revisionNo === r.revisionNo);
                  return (
                    <div className="card" key={r.revisionNo}>
                      <div className="row between"><strong>Revision {r.revisionNo}</strong><span className="muted">{fmt.dt(r.createdAt)}</span></div>
                      <div className="row">{r.flags.map((f) => <Chip key={f} text={f} tone={f === 'resolution' ? 'ok' : 'warn'} />)}{snap && <Chip text={`signed by ${snap.signatory}`} tone="ok" />}</div>
                      <pre>{JSON.stringify(r.content, null, 2)}</pre>
                      {!snap && has('field_engineer') && <SignForm id={id} revisionNo={r.revisionNo} act={act} />}
                    </div>
                  );
                })}
              </>
            )}
          </>
        );
      }}
    </Screen>
  );
}
