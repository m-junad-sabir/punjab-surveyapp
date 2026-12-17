"use client";

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useDashboardAuth } from '@/context/auth-context';
import LoginScreen from './login-screen';

export function Can({
  perm,
  children,
}: {
  perm: string;
  children: ReactNode;
}) {
  const { hasPermission } = useDashboardAuth();
  return hasPermission(perm) ? children : null;
}

export function PermissionGuard({
  perm,
  children,
}: {
  perm: string;
  children: ReactNode;
}) {
  const { user, isLoading, sessionError, logout } = useDashboardAuth();
  if (isLoading) {
    return <main className="auth-screen"><p role="status">Verifying dashboard session…</p></main>;
  }
  if (!user) return <LoginScreen />;
  if (!user.permissions.includes(perm)) {
    return (
      <main className="auth-screen">
        <section className="auth-card permission-denied">
          <h1>Access not permitted</h1>
          <p>Your account does not have <code>{perm}</code>.</p>
          {sessionError && <p className="permission-error" role="alert">{sessionError}</p>}
          <Link className="btn btn-white" href="/">Return to dashboard</Link>
          <button className="text-btn" type="button" onClick={logout}>Sign out</button>
        </section>
      </main>
    );
  }
  return <>{children}</>;
}
