import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, get, queue, session } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

// Holds the signed-in person and the simulated offline switch for the whole application.
export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);
  const [offline, setOfflineState] = useState(false);
  const [tick, setTick] = useState(0);   // raised after records were uploaded, so open screens reload

  const load = useCallback(async () => {
    if (!session.userId) { setMe(null); setReady(true); return; }
    try { setMe(await get('/api/me')); }
    catch (e) { if (e instanceof ApiError) { session.userId = null; setMe(null); } }
    setReady(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const on = () => setOfflineState(session.forceOffline); const off = () => setOfflineState(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const value = useMemo(() => ({
    me, ready, offline, tick, bump: () => setTick((t) => t + 1),
    has: (...roles) => roles.some((r) => me?.roles.includes(r)),
    signIn: async (id) => { session.userId = id; await load(); },
    signOut: () => { session.userId = null; setMe(null); },
    setOffline: (v) => { session.forceOffline = v; setOfflineState(v); },
    waiting: () => queue.all().length,
  }), [me, ready, offline, tick, load]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
