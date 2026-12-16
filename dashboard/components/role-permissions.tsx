"use client";

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Save, ShieldCheck, Users } from 'lucide-react';
import { useDashboardAuth } from '@/context/auth-context';
import {
  dashboardApi,
  type DashboardAccount,
  type PermissionDefinition,
  type RolePermissionMatrix,
} from '@/lib/api';

type PermissionSelections = Record<number, Set<string>>;
type UserOverrideSelections = Record<string, 'ALLOW' | 'DENY'>;

function permissionGroup(code: string): string {
  const [resource, page] = code.split('.');
  if (resource === 'page') return `Page access · ${page.replaceAll('_', ' ')}`;
  if (resource === 'widget') return 'Dashboard widgets';
  return resource.replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase());
}

function groupPermissions(permissions: PermissionDefinition[]) {
  const grouped = new Map<string, PermissionDefinition[]>();
  for (const permission of permissions) {
    const group = permissionGroup(permission.code);
    grouped.set(group, [...(grouped.get(group) ?? []), permission]);
  }
  return [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
}

export default function RolePermissionsPage() {
  const { token, user, logout } = useDashboardAuth();
  const [matrix, setMatrix] = useState<RolePermissionMatrix | null>(null);
  const [selections, setSelections] = useState<PermissionSelections>({});
  const [users, setUsers] = useState<DashboardAccount[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [userOverrides, setUserOverrides] = useState<UserOverrideSelections>({});
  const [overridesLoading, setOverridesLoading] = useState(false);
  const [overridesLoadedFor, setOverridesLoadedFor] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'roles' | 'users'>('roles');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!token) return;
    let active = true;
    dashboardApi.roleMatrix(token)
      .then((result) => {
        if (!active) return;
        setMatrix(result);
        setSelections(Object.fromEntries(
          result.roles.map((role) => [role.id, new Set(role.permission_codes)]),
        ));
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load role permissions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!token || activeTab !== 'users' || users.length) return;
    let active = true;
    dashboardApi.users(token)
      .then((result) => {
        if (!active) return;
        setUsers(result);
        setSelectedUserId(result[0]?.user_id ?? '');
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load user accounts.');
      });
    return () => { active = false; };
  }, [token, activeTab, users.length]);

  useEffect(() => {
    if (!token || !selectedUserId || activeTab !== 'users') return;
    let active = true;
    setOverridesLoading(true);
    setOverridesLoadedFor(null);
    dashboardApi.userOverrides(token, selectedUserId)
      .then((result) => {
        if (!active) return;
        setUserOverrides(Object.fromEntries(
          result.overrides.map((override) => [override.code, override.effect]),
        ));
        setOverridesLoadedFor(selectedUserId);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load user permission overrides.');
      })
      .finally(() => {
        if (active) setOverridesLoading(false);
      });
    return () => { active = false; };
  }, [token, selectedUserId, activeTab]);

  const groups = useMemo(
    () => groupPermissions(matrix?.permissions ?? []),
    [matrix],
  );

  const toggleRolePermission = (roleId: number, code: string, checked: boolean) => {
    setSelections((current) => {
      const next = new Set(current[roleId] ?? []);
      if (checked) next.add(code);
      else next.delete(code);
      return { ...current, [roleId]: next };
    });
  };

  const saveRoleMatrix = async () => {
    if (!token || !matrix) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const saved = await dashboardApi.saveRoleMatrix(
        token,
        matrix.roles.map((role) => ({
          role_id: role.id,
          permission_codes: [...(selections[role.id] ?? [])].sort(),
        })),
      );
      setMatrix(saved);
      setSelections(Object.fromEntries(
        saved.roles.map((role) => [role.id, new Set(role.permission_codes)]),
      ));
      setNotice('Role permissions saved. Sessions for users in changed roles have been revoked and must sign in again.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save role permissions.');
    } finally {
      setSaving(false);
    }
  };

  const saveUserOverrides = async () => {
    if (!token || !selectedUserId) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const overrides = Object.entries(userOverrides).map(([code, effect]) => ({ code, effect }));
      const saved = await dashboardApi.saveUserOverrides(token, selectedUserId, overrides);
      setUserOverrides(Object.fromEntries(
        saved.overrides.map((override) => [override.code, override.effect]),
      ));
      setNotice(
        selectedUserId === user?.user_id
          ? 'Overrides saved. Your session was revoked; sign in again.'
          : 'User permission overrides saved. This user must sign in again.',
      );
      if (selectedUserId === user?.user_id) logout();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save user permission overrides.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <main className="auth-screen"><p role="status">Loading permission matrix…</p></main>;

  return (
    <div className="permission-shell">
      <header className="permission-header">
        <Link href="/" className="permission-back"><ArrowLeft size={16} />Dashboard</Link>
        <div className="permission-account">
          <span>{user?.full_name}</span>
          <button type="button" onClick={logout}>Sign out</button>
        </div>
      </header>
      <main className="permission-main">
        <div className="permission-heading">
          <div className="permission-title-icon"><ShieldCheck size={23} /></div>
          <div>
            <p className="eyebrow">ACCESS CONTROL</p>
            <h1>Roles &amp; permissions</h1>
            <p>Manage role grants and individual exceptions. District assignments continue to scope which records users can access.</p>
          </div>
        </div>

        <div className="permission-tabs" role="tablist" aria-label="Permission administration">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'roles'}
            className={activeTab === 'roles' ? 'active' : ''}
            onClick={() => { setActiveTab('roles'); setError(''); setNotice(''); }}
          >
            <ShieldCheck size={15} /> Role matrix
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'users'}
            className={activeTab === 'users' ? 'active' : ''}
            onClick={() => { setActiveTab('users'); setError(''); setNotice(''); }}
          >
            <Users size={15} /> User exceptions
          </button>
        </div>

        {error && <div className="permission-alert error" role="alert">{error}</div>}
        {notice && <div className="permission-alert success" role="status"><Check size={16} />{notice}</div>}

        {activeTab === 'roles' && matrix && (
          <>
            <section className="permission-panel">
              <div className="permission-panel-heading">
                <div><h2>Role × permission matrix</h2><p>Changes apply to all users assigned to the selected role.</p></div>
                <button className="btn btn-primary" type="button" onClick={saveRoleMatrix} disabled={saving}>
                  <Save size={15} />{saving ? 'Saving…' : 'Save role changes'}
                </button>
              </div>
              <div className="permission-table-scroll">
                {groups.map(([group, permissions]) => (
                  <section className="permission-group" key={group}>
                    <h3>{group}</h3>
                    <table className="permission-matrix">
                      <thead><tr><th scope="col">Permission</th>{matrix.roles.map((role) =>
                        <th scope="col" key={role.id}>{role.name}</th>)}</tr></thead>
                      <tbody>{permissions.map((permission) => (
                        <tr key={permission.code}>
                          <th scope="row">
                            <code>{permission.code}</code>
                            <small>{permission.description}</small>
                          </th>
                          {matrix.roles.map((role) => (
                            <td key={role.id}>
                              <input
                                type="checkbox"
                                aria-label={`${permission.code} for ${role.name}`}
                                checked={selections[role.id]?.has(permission.code) ?? false}
                                onChange={(event) => toggleRolePermission(role.id, permission.code, event.target.checked)}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}</tbody>
                    </table>
                  </section>
                ))}
              </div>
            </section>
            <div className="permission-footnote">
              The ADMIN role must retain <code>permissions.manage</code> to prevent administrative lockout.
            </div>
          </>
        )}

        {activeTab === 'users' && (
          <section className="permission-panel">
            <div className="permission-panel-heading">
              <div><h2>Individual permission exceptions</h2><p>ALLOW adds to role grants; DENY overrides role grants.</p></div>
              <button className="btn btn-primary" type="button" onClick={saveUserOverrides} disabled={saving || overridesLoading || overridesLoadedFor !== selectedUserId}>
                <Save size={15} />{saving ? 'Saving…' : 'Save user exceptions'}
              </button>
            </div>
            <label className="permission-user-select">
              <span>User account</span>
              <select value={selectedUserId} onChange={(event) => {
                setSelectedUserId(event.target.value);
                setUserOverrides({});
                setOverridesLoading(true);
                setOverridesLoadedFor(null);
                setError('');
                setNotice('');
              }}>
                {users.map((account) => (
                  <option key={account.user_id} value={account.user_id}>
                    {account.full_name} · {account.role_name}{account.is_active ? '' : ' · inactive'}
                  </option>
                ))}
              </select>
            </label>
            {!selectedUserId && <p className="permission-empty">No user accounts are available.</p>}
            {matrix && selectedUserId && (
              <div className="permission-override-list">
                {matrix.permissions.map((permission) => (
                  <label key={permission.code}>
                    <span><code>{permission.code}</code><small>{permission.description}</small></span>
                    <select
                      aria-label={`Override ${permission.code}`}
                      value={userOverrides[permission.code] ?? ''}
                      onChange={(event) => setUserOverrides((current) => {
                        const next = { ...current };
                        if (!event.target.value) delete next[permission.code];
                        else next[permission.code] = event.target.value as 'ALLOW' | 'DENY';
                        return next;
                      })}
                    >
                      <option value="">Inherit role</option>
                      <option value="ALLOW">Allow</option>
                      <option value="DENY">Deny</option>
                    </select>
                  </label>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
