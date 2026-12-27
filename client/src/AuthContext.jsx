import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api';
import { connectSocket, disconnectSocket } from './socket';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      const me = await api('/me');
      setUser(me.user);
      setStats(me.stats);
      connectSocket();
    } catch {
      setUser(null);
      setStats(null);
      disconnectSocket();
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  return (
    <AuthCtx.Provider value={{ user, stats, loading, refresh, setUser }}>
      {children}
    </AuthCtx.Provider>
  );
}