import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { can, type Action, type JenisUjian, type Module, type Role, type Scope } from '@ecc/shared';
import { api, refreshSession, setToken } from './api';

export interface User { id: string; name: string; email: string; roles: Role[]; /** password masih buatan orang lain, harus diganti dulu */ ganti_password?: boolean; /** program dan level yang dipegang; hanya berisi bagi koordinator */ program_ids?: number[]; level_ids?: string[]; /** jenis ujian di programnya, untuk nama menu */ data_guru?: boolean; jenis_ujian?: JenisUjian[] }
export interface AuthState {
  user: User | null;
  loading: boolean;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  allowed(module: Module, action: Action): boolean;
  /** Cakupan terluas izin itu, atau null bila tidak punya izin. */
  cakupan(module: Module, action: Action): Scope | null;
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
    cakupan: (module, action) => (user ? can(user.roles, module, action) : null),
    hasRole: (...roles) => !!user && roles.some((r) => user.roles.includes(r)),
    setSession(accessToken, u) { setToken(accessToken); setUser(u); },
    setUser,
  }), [user, loading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
