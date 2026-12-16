import { useEffect, useState } from 'react';
import { Outlet, NavLink, useLocation, useMatch } from 'react-router-dom';
import { Suspense } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSurvey } from '../context/SurveyContext';
import NavDrawer from './NavDrawer';
import PageSkeleton from './PageSkeleton';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard':  'Punjab Survey',
  '/surveys/new':'New Survey',
  '/surveys':    'My Surveys',
  '/sync':       'Sync Data',
  '/supervisor': 'Approval Queue',
  '/help':       'Help',
};

export default function Layout() {
  const { user, hasPermission, sessionWarning } = useAuth();
  const { pendingCount, isOnline } = useSurvey();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDashboard = useMatch('/dashboard') !== null;

  useEffect(() => {
    if (user?.must_change_password) setDrawerOpen(true);
  }, [user?.must_change_password]);

  const title = Object.entries(PAGE_TITLES).find(([k]) =>
    k === '/dashboard'
      ? location.pathname === k || location.pathname === '/'
      : location.pathname === k || location.pathname.startsWith(`${k}/`)
  )?.[1] ?? 'Punjab Survey';

  const tabs: Array<{ to: string; icon: string; label: string; badge?: number }> = [
    { to: '/dashboard', icon: '⊞',   label: 'Home'    },
    { to: '/surveys',   icon: '◧',   label: 'Surveys' },
    { to: '/sync',      icon: '↻',   label: 'Sync',   badge: pendingCount },
    ...(hasPermission('SURVEY_CONFIRM') ? [{ to: '/supervisor', icon: '✓', label: 'Review' }] : []),
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100%', background:'var(--bg)' }}>

      {/* Material Top App Bar */}
      <div className="app-bar">
        <button
          type="button"
          className="icon-btn app-bar-menu"
          aria-label="Open navigation menu"
          aria-controls="app-navigation-drawer"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          ☰
        </button>
        <span className="app-bar-title">{title}</span>
        <div className="app-bar-actions">
          {/* Online/offline indicator */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 4,
            background: 'rgba(255,255,255,0.12)',
            borderRadius: 999, padding: '3px 8px', marginRight: 4
          }}>
            <span style={{
              width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
              background: isOnline ? '#69F0AE' : '#FF5252'
            }} />
            <span style={{ fontSize: 10, color: '#fff', fontWeight: 600 }}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <button
            type="button"
            className="profile-avatar"
            aria-label="Open profile and settings"
            onClick={() => setDrawerOpen(true)}
          >
            {user?.full_name?.charAt(0)?.toUpperCase() || '?'}
          </button>
        </div>
      </div>

      {/* Partner branding is only shown on the dashboard. */}
      {isDashboard && (
        <div aria-label="Punjab Industries and NESPAK" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          padding: '17px 8px 7px',
        }}>
          <img
            src="/logos/punjab-industries.png"
            alt="Government of Punjab Industries"
            style={{ width: 36, height: 36, objectFit: 'contain' }}
          />
          <span aria-hidden="true" style={{ width: 1, height: 22, background: 'var(--border)' }} />
          <img
            src="/logos/nespak.jpeg"
            alt="NESPAK"
            style={{ width: 40, height: 28, objectFit: 'contain' }}
          />
        </div>
      )}

      {sessionWarning && (
        <div role="status" style={{
          padding: '8px 12px',
          color: 'var(--text)',
          background: 'var(--warning-bg, #fff4d6)',
          fontSize: 12,
        }}>
          {sessionWarning}
        </div>
      )}

      {/* Page content — no visible scrollbar */}
      <div className="page-scroll">
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </div>

      {/* Android bottom nav */}
      <nav className="bottom-nav">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
          >
            <span className="tab-icon">{tab.icon}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="nav-badge">
                {tab.badge > 9 ? '9+' : tab.badge}
              </span>
            )}
            <span className="tab-label">{tab.label}</span>
          </NavLink>
        ))}
      </nav>
      <NavDrawer
        open={drawerOpen}
        onClose={() => {
          if (!user?.must_change_password) setDrawerOpen(false);
        }}
      />
    </div>
  );
}
