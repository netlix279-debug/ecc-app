import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { can, type Action, type Module, type Role } from '@ecc/shared';
import { api, refreshSession, setToken } from './api';

export interface User { id: string; name: string; email: string; roles: Role[]; /** Password dibuatkan orang lain dan harus diganti dulu. */ ganti_password: boolean }
export interface AuthState {
  user: User | null;
  loading: boolean;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  allowed(module: Module, action: Action): boolean;
  hasRole(...roles: Role[]): boolean;
  setSession(accessToken: string | null, user: User | null): void;
  setUser(user: User): void;
}

const Ctx = createContext<AuthState | null>(null);
export const useAuth = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth di luar AuthProvider');
  return v;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (await refreshSession()) {
        try { setUser((await api<{ user: User }>('/auth/me')).user); } catch { /* sesi tidak valid */ }
      }
      setLoading(false);
    })();
  }, []);

  const value = useMemo<AuthState>(() => ({
    user,
    loading,
    async login(email, password) {
      const res = await api<{ accessToken: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      setToken(res.accessToken);
      setUser(res.user);
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      setToken(null);
      setUser(null);
    },
    allowed: (module, action) => !!user && can(user.roles, module, action) !== null,
    hasRole: (...roles) => !!user && roles.some((r) => user.roles.includes(r)),
    setSession(accessToken, u) { setToken(accessToken); setUser(u); },
    setUser,
  }), [user, loading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
