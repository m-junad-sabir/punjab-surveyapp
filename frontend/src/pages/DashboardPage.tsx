import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth }   from '../context/AuthContext';
import { useSurvey } from '../context/SurveyContext';
import { api } from '../lib/api';
import ApprovedSurveysList from '../components/ApprovedSurveysList';

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { form, fetchForm, formLoading, formError, isOnline, pendingCount, responses } = useSurvey();
  const [pendingUnits, setPendingUnits] = useState(0);
  const [pendingUnitsError, setPendingUnitsError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (!hasPermission('SURVEY_CONFIRM')) {
      setPendingUnits(0);
      setPendingUnitsError('');
      return;
    }
    if (hasPermission('SURVEY_CONFIRM') && isOnline) {
      api.units.list(1, 1)
        .then((result) => {
          setPendingUnits(result.pending_count);
          setPendingUnitsError('');
        })
        .catch((error: unknown) => {
          setPendingUnitsError(error instanceof Error ? error.message : 'Unable to load pending review count.');
        });
    }
  }, [hasPermission, isOnline]);

  return (
    <div style={{ paddingBottom: 8 }}>

      {/* ── Greeting banner ── */}
      <div style={{
        background: 'linear-gradient(135deg, var(--primary-dark), var(--primary))',
        padding: '16px 14px 20px', marginBottom: 0,
      }}>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          {user?.role_name}
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', marginTop: 2 }}>
          Hello, {user?.full_name} 
        </div>

        {/* Form status chip */}
        <div style={{ marginTop: 10 }}>
          <div style={{
            background: 'rgba(255,255,255,0.15)', borderRadius: 8,
            padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            {form ? (
              <span style={{ fontSize: 12, color: '#fff' }}>
              ✅ Survey form ready
              </span>
            ) : (
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                ⚠️ {formError ?? 'No form downloaded yet'}
              </span>
            )}
            {(!form || formLoading) && (
              <button
                style={{
                  background: '#fff', color: 'var(--primary)',
                  border: 'none', borderRadius: 4, padding: '4px 10px',
                  fontSize: 11, fontWeight: 700, cursor: 'pointer',
                }}
                onClick={fetchForm}
                disabled={!isOnline || formLoading}
              >
                {formLoading ? '…' : 'Download'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Stats row ── */}
      {/* <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)',
        gap: 1, background: 'var(--border)', marginBottom: 8,
      }}>
        {[
          { v: stats.total,   l: 'Total',   c: 'var(--primary)' },
          { v: stats.synced,  l: 'Synced',  c: 'var(--secondary)' },
          { v: stats.pending, l: 'Pending', c: 'var(--warning)' },
          { v: stats.draft,   l: 'Save',    c: 'var(--text-muted)' },
        ].map((s) => (
          <div key={s.l} style={{ background: '#fff', padding: '12px 6px', textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: s.c, lineHeight: 1 }}>{s.v}</div>
            <div style={{
              fontSize: 9, fontWeight: 700, textTransform: 'uppercase',
              letterSpacing: '0.08em', color: 'var(--text-muted)', marginTop: 3,
            }}>{s.l}</div>
          </div>
        ))}
      </div> */}

      {/* ── Quick actions ── */}
      <div style={{ background: '#fff', marginBottom: 8 }}>
        <div className="section-header">Quick Actions</div>

        <div className="list-item" style={{ cursor: 'pointer' }} onClick={() => navigate('/surveys/new')}>
          <div className="list-item-icon" style={{ background: 'var(--primary-bg)' }}>➕</div>
          <div className="list-item-body">
            <div className="list-item-title">Start New Survey</div>
            <div className="list-item-sub">Capture a new industrial establishment</div>
          </div>
          <span style={{ color: 'var(--text-muted)', fontSize: 18 }}>›</span>
        </div>

        {pendingCount > 0 && (
          <div className="list-item" style={{ cursor: 'pointer' }} onClick={() => navigate('/sync')}>
            <div className="list-item-icon" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>↻</div>
            <div className="list-item-body">
              <div className="list-item-title">Sync Pending Responses</div>
              <div className="list-item-sub">
                {pendingCount} response{pendingCount > 1 ? 's' : ''} waiting to upload
              </div>
            </div>
            <span className="chip chip-warning">{pendingCount}</span>
          </div>
        )}

        {hasPermission('SURVEY_CONFIRM') && pendingUnits > 0 && (
          <div className="list-item" style={{ cursor: 'pointer' }} onClick={() => navigate('/supervisor')}>
            <div className="list-item-icon" style={{ background: 'var(--success-bg)', color: 'var(--secondary)' }}>✓</div>
            <div className="list-item-body">
              <div className="list-item-title">Review Units</div>
              <div className="list-item-sub">
                {pendingUnits} unit{pendingUnits > 1 ? 's' : ''} awaiting confirmation
              </div>
            </div>
            <span className="chip chip-warning">{pendingUnits}</span>
          </div>
        )}

        {hasPermission('SURVEY_CONFIRM') && pendingUnitsError && (
          <div className="list-item" role="alert">
            <div className="list-item-sub">{pendingUnitsError}</div>
          </div>
        )}

        <div className="list-item" style={{ cursor: 'pointer' }} onClick={fetchForm}>
          <div className="list-item-icon" style={{ background: 'var(--primary-bg)' }}>⬇</div>
          <div className="list-item-body">
            <div className="list-item-title">Refresh Survey Form</div>
            <div className="list-item-sub">
              {isOnline ? 'Download latest version from server' : 'Offline — connect to refresh'}
            </div>
          </div>
          {formLoading && <span className="spinner spinner-sm" />}
        </div>
      </div>

      {/* ── Approved surveys (server, 10 per page) ── */}
      {user?.user_id && (
        <ApprovedSurveysList
          key={user.user_id}
          userId={user.user_id}
          isOnline={isOnline}
          responses={responses}
        />
      )}
    </div>
  );
}
