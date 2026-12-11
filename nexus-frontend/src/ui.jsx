import { ApiError, fmt } from './api.js';

export const statusTone = (s) => ({ published: 'ok', approved: 'ok', confirmed: 'ok', accepted: 'ok', open: 'ok', in_review: 'warn', proposed: 'warn', pending_approval: 'warn', conflict: 'bad', cancelled: 'bad', superseded: '', draft: '' })[s] ?? '';

export const Chip = ({ text, tone = '' }) => <span className={`chip ${tone}`}>{fmt.label(text)}</span>;
export const Banner = ({ kind, children }) => <div className={`banner ${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</div>;
export const Hint = ({ children }) => <p className="hint"><span aria-hidden="true">ⓘ </span>{children}</p>;
export const Muted = ({ children, mono }) => <div className={`muted${mono ? ' mono' : ''}`}>{children}</div>;
export const Spinner = () => <p className="muted">Loading…</p>;

// Shows an error from the server, with its details (for example the alternatives when an hour is taken).
export function ErrorBox({ error }) {
  if (!error) return null;
  const d = error instanceof ApiError ? error.details : null;
  return (
    <Banner kind="bad">
      {error.message || 'Something went wrong'}
      {Array.isArray(d) && <ul>{d.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      {d?.alternatives && <p>Alternatives: {d.alternatives.map((a) => a.name).join(', ') || 'none found'}</p>}
    </Banner>
  );
}

const STEPS = ['Propose', 'Accept', 'Confirm', 'Permissions'];
export function Stepper({ status }) {
  const at = ({ proposed: 1, pending_approval: 1, accepted: 2, confirmed: 3, cancelled: -1 })[status] ?? 0;
  return <ol className="steps" aria-label="Progress">{STEPS.map((t, i) => <li key={t} className={i < at ? 'done' : i === at ? 'cur' : ''}>{t}</li>)}</ol>;
}

// Renders the state of a loading screen: spinner, error, or the children once data exists.
export function Screen({ load, children }) {
  if (load.loading) return <Spinner />;
  if (load.error) return <ErrorBox error={load.error} />;
  return children(load.data);
}
