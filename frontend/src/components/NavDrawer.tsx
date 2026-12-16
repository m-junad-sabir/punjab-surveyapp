import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import appPackage from '../../package.json';
import { useAuth } from '../context/AuthContext';
import { useSurvey } from '../context/SurveyContext';
import { clearApprovedSurveysCache } from './ApprovedSurveysList';
import { getResponsesForOwner } from '../lib/db';
import { api } from '../lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
}

const pageLinks = [
  { to: '/dashboard', label: 'Home', icon: '⌂' },
  { to: '/surveys', label: 'My Surveys', icon: '▤' },
  { to: '/surveys/new', label: 'New Survey', icon: '＋' },
  { to: '/sync', label: 'Sync', icon: '↻' },
  { to: '/supervisor', label: 'Review', icon: '✓', permission: 'SURVEY_CONFIRM' },
  { to: '/help', label: 'Help', icon: '?' },
] as const;

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export default function NavDrawer({ open, onClose }: Props) {
  const {
    user,
    hasPermission,
    logout,
    storagePersistence,
    storagePersistenceError,
  } = useAuth();
  const { form, clearCachedForm } = useSurvey();
  const navigate = useNavigate();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const currentPasswordRef = useRef<HTMLInputElement>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [cacheBusy, setCacheBusy] = useState(false);
  const [cacheMessage, setCacheMessage] = useState('');
  const [cacheError, setCacheError] = useState('');
  const [storageUsage, setStorageUsage] = useState('Checking…');
  const [storageError, setStorageError] = useState('');
  const [signOutError, setSignOutError] = useState('');

  const storagePersistenceLabel = {
    checking: 'Checking…',
    granted: 'Protected from automatic cleanup',
    'not-granted': 'Not protected from automatic cleanup',
    unavailable: 'Unavailable in this browser',
    error: 'Unable to check',
  }[storagePersistence];

  const refreshStorageUsage = useCallback(async () => {
    if (!navigator.storage?.estimate) {
      setStorageUsage('Unavailable');
      setStorageError('');
      return;
    }
    try {
      const estimate = await navigator.storage.estimate();
      setStorageUsage(formatBytes(estimate.usage));
      setStorageError('');
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Unable to read storage usage.');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void refreshStorageUsage();
    if (user?.must_change_password) currentPasswordRef.current?.focus();
    else closeButtonRef.current?.focus();
  }, [open, refreshStorageUsage, user?.must_change_password]);

  useEffect(() => {
    if (user?.must_change_password) setPasswordOpen(true);
  }, [user?.must_change_password]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError('');
    if (newPassword.trim().length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError('New password must be no more than 72 UTF-8 bytes.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }

    setPasswordBusy(true);
    try {
      const result = await api.auth.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      window.alert(result.message);
      logout();
      onClose();
      navigate('/login', { replace: true });
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Unable to change password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const clearCachedData = async () => {
    if (!window.confirm(
      'Clear the cached questionnaire and application files? Saved surveys, photos, and sync history will be kept.',
    )) return;

    setCacheBusy(true);
    setCacheMessage('');
    setCacheError('');
    try {
      await clearCachedForm();
      clearApprovedSurveysCache();
      if ('caches' in window) {
        const cacheNames = await window.caches.keys();
        const appCaches = cacheNames.filter((name) =>
          name === 'api-cache' || name.startsWith('workbox-'),
        );
        await Promise.all(appCaches.map((name) => window.caches.delete(name)));
      }
      setCacheMessage('Cached questionnaire and app files cleared. Saved surveys and photos were kept.');
      await refreshStorageUsage();
    } catch (error) {
      setCacheError(error instanceof Error ? error.message : 'Unable to clear cached data.');
    } finally {
      setCacheBusy(false);
    }
  };

  const signOut = async () => {
    setSignOutError('');
    try {
      const localResponses = user?.user_id ? await getResponsesForOwner(user.user_id) : [];
      const unsynced = localResponses.filter((response) => response.sync_status !== 'synced').length;
      const message = unsynced
        ? `You have ${unsynced} unsynced survey${unsynced === 1 ? '' : 's'}. They will remain on this device and be available when you sign back in. Sign out?`
        : 'Sign out?';
      if (window.confirm(message)) {
        onClose();
        navigate('/sign-out');
      }
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Unable to check unsynced surveys before signing out.');
    }
  };

  if (!open) return null;

  const forcedPasswordChange = Boolean(user?.must_change_password);
  const closeDrawer = () => {
    if (!forcedPasswordChange) onClose();
  };

  return (
    <>
      <button
        type="button"
        className="nav-drawer-backdrop"
        aria-label="Close navigation menu"
        onClick={closeDrawer}
        disabled={forcedPasswordChange}
      />
      <aside id="app-navigation-drawer" className="nav-drawer" role="dialog" aria-modal="true" aria-label="Navigation and settings">
        <div className="nav-drawer-header">
          <div>
            <div className="nav-drawer-brand">Punjab Survey</div>
            <div className="nav-drawer-subtitle">Navigation &amp; settings</div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn nav-drawer-close"
            onClick={closeDrawer}
            disabled={forcedPasswordChange}
            aria-label="Close menu"
          >
            ×
          </button>
        </div>

        <div className="nav-drawer-content">
          <section className="nav-drawer-profile" aria-label="Profile">
            <div className="nav-drawer-avatar">{user?.full_name?.charAt(0)?.toUpperCase() || '?'}</div>
            <div>
              <div className="nav-drawer-name">{user?.full_name || 'Signed-in user'}</div>
              <div className="nav-drawer-role">{user?.role_name || 'Role unavailable'}</div>
            </div>
          </section>

          <section className="nav-drawer-section" aria-label="Pages">
            <div className="nav-drawer-section-title">Pages</div>
            {pageLinks.map((item) => {
              if ('permission' in item && !hasPermission(item.permission)) return null;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  className={({ isActive }) => `nav-drawer-link${isActive ? ' active' : ''}`}
                  onClick={(event) => {
                    if (forcedPasswordChange) {
                      event.preventDefault();
                      setPasswordError('Change your password before continuing.');
                    } else {
                      onClose();
                    }
                  }}
                >
                  <span className="nav-drawer-link-icon" aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
            <div className="nav-drawer-link nav-drawer-disabled" aria-disabled="true">
              <span className="nav-drawer-link-icon" aria-hidden="true">⚑</span>
              <span>Complaints <small>Coming in Phase 10</small></span>
            </div>
          </section>

          <section className="nav-drawer-section" aria-label="Profile and settings">
            <div className="nav-drawer-section-title">Profile &amp; settings</div>
            <div className="nav-drawer-setting">
              <span>Assigned districts</span>
              <strong>
                {user?.districts === undefined
                  ? 'Not available yet'
                  : user.districts.length
                    ? user.districts.map((district) => district.name).join(', ')
                    : 'No districts assigned'}
              </strong>
            </div>
            <div className="nav-drawer-setting">
              <span>App version</span>
              <strong>{appPackage.version}</strong>
            </div>
            <div className="nav-drawer-setting">
              <span>Form version</span>
              <strong>{form ? form.version : 'Not downloaded'}</strong>
            </div>
            <div className="nav-drawer-setting">
              <span>Storage used</span>
              <strong>{storageUsage}</strong>
            </div>
            {storageError && <p className="form-error" role="alert">{storageError}</p>}
            <div className="nav-drawer-setting">
              <span>Persistent storage</span>
              <strong>{storagePersistenceLabel}</strong>
            </div>
            {storagePersistenceError && <p className="form-error" role="alert">{storagePersistenceError}</p>}

            <details
              className="nav-drawer-password"
              open={passwordOpen || forcedPasswordChange}
              onToggle={(event) => setPasswordOpen(event.currentTarget.open)}
            >
              <summary>Change password</summary>
              {forcedPasswordChange && (
                <p className="nav-drawer-notice">You must change your password before continuing.</p>
              )}
              <form onSubmit={handleChangePassword}>
                <label className="form-label" htmlFor="drawer-current-password">Current password</label>
                <input
                  ref={currentPasswordRef}
                  id="drawer-current-password"
                  className="form-input"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                />
                <label className="form-label" htmlFor="drawer-new-password">New password</label>
                <input
                  id="drawer-new-password"
                  className="form-input"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
                <label className="form-label" htmlFor="drawer-confirm-password">Confirm new password</label>
                <input
                  id="drawer-confirm-password"
                  className="form-input"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
                {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
                <button type="submit" className="btn btn-primary btn-block" disabled={passwordBusy}>
                  {passwordBusy ? 'Updating…' : 'Update password'}
                </button>
              </form>
            </details>

            <div className="nav-drawer-cache">
              <button type="button" className="btn btn-outline btn-block" onClick={clearCachedData} disabled={cacheBusy}>
                {cacheBusy ? 'Clearing…' : 'Clear cached data'}
              </button>
              <div className="nav-drawer-helptext">
                Clears cached questionnaire and app files. Saved surveys, photos, and sync history are preserved.
              </div>
              {cacheMessage && <p className="form-success" role="status">{cacheMessage}</p>}
              {cacheError && <p className="form-error" role="alert">{cacheError}</p>}
            </div>
          </section>
        </div>

        <div className="nav-drawer-footer">
          {signOutError && <p className="form-error" role="alert">{signOutError}</p>}
          <button type="button" className="btn btn-ghost btn-block" onClick={signOut} disabled={forcedPasswordChange}>
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
