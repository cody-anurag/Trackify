import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler } from '../api';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | authed | anon | offline

  const boot = useCallback(() => {
    setStatus('loading');
    api.get('/auth/me').then(
      ({ user: u }) => {
        setUser(u);
        setStatus('authed');
      },
      (err) => setStatus(err.status === 0 ? 'offline' : 'anon'),
    );
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setStatus('anon');
    });
    boot();
  }, [boot]);

  const login = useCallback(async (body) => {
    const { user: u } = await api.post('/auth/login', body);
    setUser(u);
    setStatus('authed');
  }, []);

  const signup = useCallback(async (body) => {
    const { user: u } = await api.post('/auth/signup', body);
    setUser(u);
    setStatus('authed');
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      setStatus('anon');
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const { user: u } = await api.get('/auth/me');
      setUser(u);
    } catch {
      /* the next request will surface the problem */
    }
  }, []);

  const value = useMemo(() => ({ user, status, login, signup, logout, refreshUser, setUser, retry: boot }), [user, status, login, signup, logout, refreshUser, boot]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
