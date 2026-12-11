import { useCallback, useEffect, useRef, useState } from 'react';

// Loads data when the component appears (and when the dependencies change). Returns the data, an error, and reload().
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: undefined, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async () => {
    try { setState((s) => ({ ...s, error: null })); const data = await fnRef.current(); setState({ data, error: null, loading: false }); }
    catch (error) { setState({ data: undefined, error, loading: false }); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, deps);
  return { ...state, reload: run };
}

// Wraps a button action: shows the error in the component, and reloads the screen on success.
export function useAction(reload) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback((fn) => async () => {
    setBusy(true); setError(null);
    try { await fn(); if (reload) await reload(); } catch (e) { setError(e); } finally { setBusy(false); }
  }, [reload]);
  return { run, error, busy, setError };
}
