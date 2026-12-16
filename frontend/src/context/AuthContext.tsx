import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { api } from '../lib/api';
import { clearApprovedSurveysCache } from '../components/ApprovedSurveysList';
import { queryClient } from '../lib/queryCache';
import { queryPersister } from '../lib/queryPersister';
import type { User, AuthState } from '../types';

interface AuthContextValue extends AuthState {
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  hasPermission: (perm: string) => boolean;
  registerSessionEndSave: (save: () => Promise<void>) => () => void;
  storagePersistence: 'checking' | 'granted' | 'not-granted' | 'unavailable' | 'error';
  storagePersistenceError: string;
  sessionWarning: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = 'survey_token';
const USER_KEY = 'survey_user';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); }
    catch { return null; }
  });
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_KEY),
  );
  const [storagePersistence, setStoragePersistence] = useState<AuthContextValue['storagePersistence']>('checking');
  const [storagePersistenceError, setStoragePersistenceError] = useState('');
  const [sessionWarning, setSessionWarning] = useState('');
  const sessionEndSave = useRef<(() => Promise<void>) | null>(null);
  const endingSession = useRef(false);
  const startupToken = useRef(token);

  const login = useCallback(async (username: string, password: string) => {
    const data = await api.auth.login(username, password);
    localStorage.setItem(TOKEN_KEY, data.access_token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setSessionWarning('');
    setToken(data.access_token);
    setUser(data.user);
  }, []);

  const logout = useCallback(() => {
    clearApprovedSurveysCache();
    queryClient.clear();
    void Promise.resolve(queryPersister.removeClient()).catch((error: unknown) => {
      console.error('Unable to remove the persisted query cache during sign-out.', error);
    });
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    setSessionWarning('');
  }, []);

  const registerSessionEndSave = useCallback((save: () => Promise<void>) => {
    sessionEndSave.current = save;
    return () => {
      if (sessionEndSave.current === save) sessionEndSave.current = null;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = async () => {
      if (endingSession.current) return;
      endingSession.current = true;
      localStorage.removeItem(TOKEN_KEY);
      try {
        await sessionEndSave.current?.();
        logout();
      } catch {
        // The survey displays the storage error and remains open for recovery.
      } finally {
        endingSession.current = false;
      }
    };
    window.addEventListener('survey:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('survey:unauthorized', handleUnauthorized);
  }, [logout]);

  useEffect(() => {
    if (!token || !user) {
      setStoragePersistence('unavailable');
      setStoragePersistenceError('');
      return;
    }

    let active = true;
    const requestPersistence = async () => {
      const storage = navigator.storage;
      if (!storage?.persist) {
        if (active) setStoragePersistence('unavailable');
        return;
      }

      try {
        const granted = await storage.persist();
        if (active) {
          setStoragePersistence(granted ? 'granted' : 'not-granted');
          setStoragePersistenceError('');
        }
      } catch (error) {
        if (active) {
          setStoragePersistence('error');
          setStoragePersistenceError(
            error instanceof Error ? error.message : 'Unable to request persistent storage.',
          );
        }
      }
    };

    void requestPersistence();
    return () => { active = false; };
  }, [token, user]);

  useEffect(() => {
    const cachedToken = startupToken.current;
    if (!cachedToken || !user) return;

    let active = true;
    const verifyCachedSession = async () => {
      if (!navigator.onLine || localStorage.getItem(TOKEN_KEY) !== cachedToken) return;
      try {
        const profile = await api.auth.me();
        if (
          active &&
          localStorage.getItem(TOKEN_KEY) === cachedToken &&
          profile.user_id === user.user_id
        ) {
          const updatedUser = { ...user, ...profile };
          localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
          setUser(updatedUser);
          setSessionWarning('');
        }
      } catch {
        if (active && localStorage.getItem(TOKEN_KEY) === cachedToken) {
          setSessionWarning('Could not verify the cached session. The saved account remains available; reconnect to verify access.');
        }
      }
    };

    void verifyCachedSession();
    window.addEventListener('online', verifyCachedSession);
    return () => {
      active = false;
      window.removeEventListener('online', verifyCachedSession);
    };
  }, []);

  const hasPermission = useCallback(
    (perm: string) => user?.permissions?.includes(perm) ?? false,
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        login,
        logout,
        hasPermission,
        registerSessionEndSave,
        storagePersistence,
        storagePersistenceError,
        sessionWarning,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
