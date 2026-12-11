import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { fmt, get, post, toLocalInput } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { useTitle } from '../title.jsx';
import { Banner, Chip, ErrorBox, Hint, Screen, Stepper, statusTone } from '../ui.jsx';

const acceptTone = (s) => (s === 'accepted' ? 'ok' : s === 'void' || s === 'declined' ? 'bad' : 'warn');

function ManagerActions({ a, id, act }) {
  const [who, setWho] = useState('');
  const [end, setEnd] = useState(toLocalInput(new Date(new Date(a.endAt).getTime() + 4 * 3600000)));
  const specs = useLoad(() => get('/api/specialists'));
  const [replacement, setReplacement] = useState('');
  const options = (specs.data ?? []).filter((s) => s.personId !== a.specialistId);
  return (
    <>
      {['proposed', 'pending_approval'].includes(a.status) && (
        <>
          <h3>Client decision</h3>
          <input placeholder="Client representative name" value={who} onChange={(e) => setWho(e.target.value)} />
          <div className="row">
            <button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/acceptance`, { decision: 'accepted', decidedBy: who }))}>Client accepts</button>
            <button className="danger" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/acceptance`, { decision: 'declined', decidedBy: who }))}>Client refuses</button>
          </div>
        </>
      )}
      {a.status === 'accepted' && <p><button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/confirm`))}>Reserve and confirm slots</button></p>}
      {a.status === 'confirmed' && (
        <>
          <p><button type="button" disabled={a.permissionsStatus === 'issued' || act.busy} onClick={act.run(() => post(`/api/assignments/${id}/permissions`))}>Issue travel and site access</button></p>
          <h3>Extend</h3>
          <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
          <p><button className="secondary" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/extend`, { endAt: new Date(end).toISOString() }))}>Extend (new reservation for extra hours)</button></p>
        </>
      )}
      {['confirmed', 'accepted', 'pending_approval'].includes(a.status) && (
        <>
          <h3>Replace specialist</h3>
          <Banner kind="warn">Replacing voids the client acceptance, releases the slots and requires fresh approval (D11).</Banner>
          <select value={replacement || options[0]?.personId || ''} onChange={(e) => setReplacement(e.target.value)}>{options.map((s) => <option key={s.personId} value={s.personId}>{s.name}</option>)}</select>
          <p><button className="secondary" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/replace`, { specialistId: replacement || options[0]?.personId }))}>Replace</button></p>
        </>
      )}
      {a.status !== 'cancelled' && <p><button className="danger" type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/cancel`))}>Cancel assignment</button></p>}
    </>
  );
}

export default function Assignment() {
  const { id } = useParams();
  const { me, has } = useAuth();
  const load = useLoad(() => get(`/api/assignments/${id}`), [id]);
  const act = useAction(load.reload);
  useTitle('Assignment');
  return (
    <Screen load={load}>
      {(a) => (
        <>
          <p><Link to="/specialists">← Specialists</Link></p>
          <ErrorBox error={act.error} />
          <div className="row between"><h2 style={{ margin: 0 }}>{a.specialistName}</h2><Chip text={a.status} tone={statusTone(a.status)} /></div>
          <Stepper status={a.status} />
          <dl className="kv">
            <dt>Skill</dt><dd>{a.skill}</dd><dt>Certificate</dt><dd>{a.requiredCertification || '–'}</dd>
            <dt>From</dt><dd>{fmt.dt(a.startAt)}</dd><dt>To</dt><dd>{fmt.dt(a.endAt)}</dd>
            <dt>Travel and access</dt><dd>{fmt.label(a.permissionsStatus)}</dd><dt>Acknowledged</dt><dd>{fmt.dt(a.acknowledgedAt)}</dd>
          </dl>
          <h3>Client acceptance</h3>
          {a.acceptances.map((x, i) => <div className="card" key={i}><Chip text={x.status} tone={acceptTone(x.status)} />{x.decidedBy && <span className="muted"> {x.decidedBy}, {fmt.dt(x.decidedAt)}</span>}</div>)}
          <h3>Reservations</h3>
          {a.reservations.map((r, i) => <div className="card" key={i}><Chip text={r.status} tone={r.status === 'confirmed' ? 'ok' : ''} /> {r.slots} one-hour slot(s)</div>)}
          {has('project_manager') ? <ManagerActions a={a} id={id} act={act} />
            : <Hint>Client acceptance, reservation, extension, replacement and cancellation are done by the project manager. Sign in as Grace Liu to see these actions.</Hint>}
          {has('specialist') && a.specialistId !== me.id && <Hint>You can acknowledge only your own assignment.</Hint>}
          {has('specialist') && a.specialistId === me.id && a.status !== 'confirmed' && <Hint>You can acknowledge the assignment once the project manager has confirmed it.</Hint>}
          {has('specialist') && a.specialistId === me.id && a.status === 'confirmed' && !a.acknowledgedAt && (
            <p><button type="button" disabled={act.busy} onClick={act.run(() => post(`/api/assignments/${id}/acknowledge`))}>Accept this assignment</button></p>
          )}
        </>
      )}
    </Screen>
  );
}
