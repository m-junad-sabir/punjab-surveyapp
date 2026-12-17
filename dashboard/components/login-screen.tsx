"use client";

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Factory, ShieldCheck } from 'lucide-react';
import { useDashboardAuth } from '@/context/auth-context';

export default function LoginScreen() {
  const { login, sessionError } = useDashboardAuth();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(username.trim(), password);
      router.replace('/');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><Factory size={27} /><span><b>INDUSTRIES</b><small>GOVERNMENT OF PUNJAB</small></span></div>
        <ShieldCheck className="auth-shield" size={27} />
        <h1>Dashboard sign in</h1>
        <p>Use your Punjab Industrial Survey account.</p>
        {sessionError && <p className="permission-error" role="alert">{sessionError}</p>}
        <label htmlFor="dashboard-username">Username</label>
        <input
          id="dashboard-username"
          autoComplete="username"
          required
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
        <label htmlFor="dashboard-password">Password</label>
        <input
          id="dashboard-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && <p className="permission-error" role="alert">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
