"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  dashboardApi,
  DashboardApiError,
  type DashboardUser,
} from '@/lib/api';

interface DashboardAuthContextValue {
  user: DashboardUser | null;
  token: string | null;
  isLoading: boolean;
  sessionError: string;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
}

const TOKEN_KEY = 'dashboard_access_token';
const USER_KEY = 'dashboard_user';
const DashboardAuthContext = createContext<DashboardAuthContextValue | null>(null);

export function DashboardAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<DashboardUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    setSessionError('');
  }, []);

  useEffect(() => {
    let active = true;
    const savedToken = localStorage.getItem(TOKEN_KEY);
    if (!savedToken) {
      setIsLoading(false);
      return () => { active = false; };
    }

    setToken(savedToken);
    dashboardApi.me(savedToken)
      .then((profile) => {
        if (!active) return;
        setUser(profile);
        localStorage.setItem(USER_KEY, JSON.stringify(profile));
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DashboardApiError && error.status === 401) {
          logout();
        } else {
          setSessionError(error instanceof Error ? error.message : 'Unable to verify dashboard session.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => { active = false; };
  }, [logout]);

  const login = useCallback(async (username: string, password: string) => {
    const result = await dashboardApi.login(username, password);
    localStorage.setItem(TOKEN_KEY, result.access_token);
    localStorage.setItem(USER_KEY, JSON.stringify(result.user));
    setToken(result.access_token);
    setUser(result.user);
    setSessionError('');
  }, []);

  const hasPermission = useCallback(
    (permission: string) => user?.permissions.includes(permission) ?? false,
    [user],
  );

  const value = useMemo(() => ({
    user,
    token,
    isLoading,
    sessionError,
    login,
    logout,
    hasPermission,
  }), [user, token, isLoading, sessionError, login, logout, hasPermission]);

  return <DashboardAuthContext.Provider value={value}>{children}</DashboardAuthContext.Provider>;
}

export function useDashboardAuth() {
  const context = useContext(DashboardAuthContext);
  if (!context) throw new Error('useDashboardAuth must be used within DashboardAuthProvider.');
  return context;
}
