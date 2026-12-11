import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const refresh = useCallback(() => api.get('/auth/me').then(setUser, () => setUser(null)), []);
  useEffect(() => {
    refresh();
    const out = () => setUser(null);
    window.addEventListener('cm:signed-out', out);
    return () => window.removeEventListener('cm:signed-out', out);
  }, [refresh]);
  const login = async (email, password) => { await api.post('/auth/login', { email, password }); await refresh(); };
  const logout = async () => { await api.post('/auth/logout'); setUser(null); };
  return <AuthCtx.Provider value={{ user, login, logout, refresh }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
