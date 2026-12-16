import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteResponse, getResponsesForOwner, getUnassignedResponses, saveResponse } from '../lib/db';
import { useSurvey } from '../context/SurveyContext';
import { useAuth } from '../context/AuthContext';
import { getSurveyUnitName } from '../lib/surveyResponse';
import { ListSkeleton } from '../components/PageSkeleton';
import type { OfflineResponse } from '../types';

export default function SurveyListPage() {
  const [responses,     setResponses]     = useState<OfflineResponse[]>([]);
  const [filter,        setFilter]        = useState('all');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshingReturned, setRefreshingReturned] = useState(false);
  const { user, hasPermission } = useAuth();
  const {
    refreshResponses,
    refreshReturnedResponses,
    responses: refreshedResponses,
    returnedError,
    isOnline,
  } = useSurvey();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    if (!user?.user_id) {
      setResponses([]);
      setLoading(false);
      return;
    }
    try {
      const own = await getResponsesForOwner(user.user_id);
      const unassigned = hasPermission('USER_CREATE') ? await getUnassignedResponses() : [];
      const all = [...own, ...unassigned];
      setResponses(all.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load saved surveys.');
    } finally {
      setLoading(false);
    }
  }, [hasPermission, user?.user_id]);

  useEffect(() => { void load(); }, [load, refreshedResponses]);

  const claim = async (response: OfflineResponse) => {
    if (!user?.user_id || !window.confirm('Claim this unassigned survey for your account?')) return;
    await saveResponse({ ...response, surveyor_id: user.user_id });
    await refreshResponses();
    await load();
  };

  const remove = async (id: string) => {
    await deleteResponse(id);
    setConfirmDelete(null);
    await refreshResponses();
    await load();
  };

  const refreshReturned = async () => {
    setRefreshingReturned(true);
    try {
      await refreshReturnedResponses(true);
      await load();
    } finally {
      setRefreshingReturned(false);
    }
  };

  const filtered = filter === 'all'
    ? responses
    : responses.filter((r) => r.sync_status === filter);

  const statusColor: Record<string, string> = {
    draft:        'badge-gray',
    pending_sync: 'badge-yellow',
    synced:       'badge-green',
    failed:       'badge-red',
    returned:     'badge-red',
  };

  const countFor = (s: string) => responses.filter((r) => r.sync_status === s).length;

  if (loading) return <ListSkeleton rows={4} />;

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between" style={{ marginBottom: 20 }}>
        <h1>My Surveys</h1>
        <div className="flex items-center gap-8">
          <button className="btn btn-outline btn-sm" onClick={() => void refreshReturned()} disabled={!isOnline || refreshingReturned}>
            {refreshingReturned ? 'Refreshing…' : 'Refresh'}
          </button>
          <Link to="/surveys/new" className="btn btn-primary">➕ New Survey</Link>
        </div>
      </div>

      {returnedError && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          Unable to refresh returned surveys: {returnedError}
        </div>
      )}
      {loadError && <div className="alert alert-error" role="alert">{loadError}</div>}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {(['all', 'draft', 'pending_sync', 'synced', 'failed', 'returned'] as const).map((s) => (
          <button key={s}
            className={`btn btn-sm ${filter === s ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setFilter(s)}>
            {s === 'all' ? 'All' : s === 'draft' ? 'Save' : s === 'returned' ? 'Returned' : s.replace('_', ' ')}
            {s !== 'all' && (
              <span style={s === 'returned'
                ? { marginLeft: 5, padding: '1px 6px', borderRadius: 999, color: '#fff', background: 'var(--danger)', fontSize: 10 }
                : { marginLeft: 4, opacity: 0.7 }}>
                {countFor(s)}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="empty-state">
          <div className="icon">📋</div>
          <h3>No surveys yet</h3>
          <p>Start a new survey to capture industrial unit data.</p>
          <Link to="/surveys/new" className="btn btn-primary" style={{ marginTop: 16 }}>
            Start First Survey
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((r) => {
            const unassigned = !r.surveyor_id;
            const canEdit = r.sync_status === 'draft' || r.sync_status === 'failed' || r.sync_status === 'returned';
            const hasServerRecord = Boolean(r.unit_id);
            return (
              <div key={r.response_id} className="card" style={{ padding: '14px 18px' }}>
                <div className="flex items-center justify-between">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }} className="truncate">
                      {getSurveyUnitName(r)}
                    </div>
                    <div className="text-small text-muted" style={{ marginTop: 3 }}>
                      {new Date(r.created_at).toLocaleString()} · {r.answers.length} answers
                      {r.gps_lat && r.gps_lng ? ' · 📍 GPS' : ''}
                      {unassigned ? ' · Unassigned legacy survey' : ''}
                    </div>
                    <div className="text-small text-muted" style={{ marginTop: 3 }}>
                      Unit ID: {r.unit_code ?? (
                        r.unit_code_pending_reason ? 'pending district code' : hasServerRecord ? 'not cached' : 'pending sync'
                      )}
                      {' · '}Response ID: {r.response_code ?? (hasServerRecord ? 'not cached' : 'pending sync')}
                    </div>
                    {r.sync_status === 'returned' && r.rejection_reason && (
                      <div className="text-small" style={{ marginTop: 4, color: 'var(--danger)' }}>
                        {r.rejection_reason}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-8" style={{ marginLeft: 12 }}>
                    <span className={`badge ${statusColor[r.sync_status] ?? 'badge-gray'}`}>
                      {r.sync_status === 'draft' ? 'Save' : r.sync_status.replace('_', ' ')}
                    </span>
                    {unassigned ? (
                      <button className="btn btn-outline btn-sm" onClick={() => claim(r)}>Claim</button>
                    ) : canEdit && (
                      <Link to={`/surveys/${r.response_id}`} className="btn btn-outline btn-sm">
                        Edit
                      </Link>
                    )}
                    {!unassigned && r.sync_status !== 'synced' && r.sync_status !== 'returned' && (
                      <button className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => setConfirmDelete(r.response_id)}>
                        🗑️
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete confirm modal */}
      {confirmDelete && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header"><h3>Delete Survey?</h3></div>
            <div className="modal-body">
              <p>This will permanently delete this locally saved survey. This cannot be undone.</p>
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={() => remove(confirmDelete)}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
