import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { TitleContext } from './title.jsx';
import { fmt } from './api.js';
import { syncQueue } from './sync.js';
import SignIn from './pages/SignIn.jsx';
import Home from './pages/Home.jsx';
import Knowledge from './pages/Knowledge.jsx';
import Procedure from './pages/Procedure.jsx';
import Version from './pages/Version.jsx';
import Specialists from './pages/Specialists.jsx';
import Assignment from './pages/Assignment.jsx';
import Field from './pages/Field.jsx';
import Inspection from './pages/Inspection.jsx';
import Insights from './pages/Insights.jsx';
import Roles from './pages/Roles.jsx';
import Audit from './pages/Audit.jsx';
import { Banner } from './ui.jsx';

const TABS = [['/', 'Home', '⌂', true], ['/knowledge', 'Knowledge', '☰'], ['/specialists', 'Specialists', '☺'], ['/field', 'Field', '✎'], ['/insights', 'Insights', '∑'], ['/audit', 'Audit', '✓']];
// A detail screen keeps its section highlighted in the bottom bar.
const SECTION_OF = { version: '/knowledge', assignment: '/specialists', inspection: '/field' };

export default function App() {
  const { me, ready, offline, setOffline, signOut, bump } = useAuth();
  const [title, setTitle] = useState('Asterion Nexus');
  const [flash, setFlash] = useState(null);
  const { pathname } = useLocation();
  const nav = useNavigate();
  const setTitleStable = useCallback((t) => setTitle(t), []);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.title = title === 'Asterion Nexus' ? title : `${title} · Nexus`; }, [title]);

  const toggleOffline = async () => {
    const next = !offline;
    setOffline(next);
    if (!next) {
      setFlash({ kind: 'ok', text: 'Back online: uploading saved records…' });
      const r = await syncQueue();
      setFlash(r.messages.length ? { kind: r.failed ? 'warn' : 'ok', text: r.messages.join(' ') } : null);
      bump();
    } else setFlash(null);
  };
  const section = '/' + (pathname.split('/')[1] ?? '');
  const current = SECTION_OF[section.slice(1)] ?? section;

  return (
    <TitleContext.Provider value={setTitleStable}>
      {offline && <div className="offline-bar">Offline mode: field records are saved on this device and uploaded later.</div>}
      <header className="top">
        <span className="logo" aria-hidden="true">N</span>
        <h1>{me ? title : 'Sign in'}</h1>
        {me && <button type="button" onClick={toggleOffline}>{offline ? 'Go online' : 'Go offline'}</button>}
        {me && <button type="button" title="Switch user" onClick={() => { signOut(); nav('/'); }}>{me.name.split(' ')[0]} ⏏</button>}
      </header>
      {me && <div className="rolebar">Signed in as {me.name} · {me.roles.map(fmt.label).join(', ')} · {me.office}</div>}
      <main tabIndex={-1}>
        {flash && <Banner kind={flash.kind}>{flash.text}</Banner>}
        {!ready ? <p className="muted">Loading…</p> : !me ? <SignIn /> : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/knowledge" element={<Knowledge />} />
            <Route path="/knowledge/:id" element={<Procedure />} />
            <Route path="/version/:id" element={<Version />} />
            <Route path="/specialists" element={<Specialists />} />
            <Route path="/assignment/:id" element={<Assignment />} />
            <Route path="/field" element={<Field />} />
            <Route path="/inspection/:id" element={<Inspection />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/roles" element={<Roles />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="*" element={<Home />} />
          </Routes>
        )}
      </main>
      {me && (
        <nav className="tabs" aria-label="Main">
          {TABS.map(([to, label, icon]) => (
            <NavLink key={to} to={to} aria-current={current === to ? 'page' : undefined}>
              <span aria-hidden="true">{icon}</span>{label}
            </NavLink>
          ))}
        </nav>
      )}
    </TitleContext.Provider>
  );
}
