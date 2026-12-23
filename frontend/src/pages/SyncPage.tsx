import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { getPhoto, getPhotosForResponse, getResponsesForOwner, getPendingResponsesForOwner, saveResponse, saveSyncLog, getSyncLogs } from '../lib/db';
import { getDeviceId } from '../lib/deviceId';
import { useSurvey } from '../context/SurveyContext';
import { useAuth } from '../context/AuthContext';
import { queryClient, queryKeys } from '../lib/queryCache';
import { uploadPendingComplaints } from '../lib/complaints';
import PageSkeleton from '../components/PageSkeleton';
import type { OfflineResponse, SyncItemResult } from '../types';

export default function SyncPage() {
  const { isOnline, refreshResponses, refreshReturnedResponses, returnedError } = useSurvey();
  const { user } = useAuth();
  const [all,     setAll]     = useState<OfflineResponse[]>([]);
  const [pending, setPending] = useState<OfflineResponse[]>([]);
  const [results, setResults] = useState<SyncItemResult[]>([]);
  const [logs,    setLogs]    = useState<any[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(true);
  const [lastStatus, setLastStatus] = useState<string | null>(null);
  const [error,   setError]   = useState('');

  const load = async () => {
    setLoadingLocal(true);
    if (!user?.user_id) {
      setAll([]);
      setPending([]);
      setLogs([]);
      setLoadingLocal(false);
      return;
    }
    try {
      setAll(await getResponsesForOwner(user.user_id));
      setPending(await getPendingResponsesForOwner(user.user_id));
      setLogs(await getSyncLogs(user.user_id));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load local sync data.');
    } finally {
      setLoadingLocal(false);
    }
  };

  useEffect(() => { void load(); }, [user?.user_id]);

  const handleSync = async () => {
    if (!isOnline)       { alert('You are offline. Connect to internet to sync.'); return; }
    if (!pending.length) { alert('No pending responses to sync.'); return; }

    setSyncing(true);
    setResults([]);
    setError('');

    try {
      for (const response of pending) {
        const photoIds = response.answers
          .map((answer) => answer.answer_value?.photo_id)
          .filter((photoId): photoId is string => typeof photoId === 'string');
        const localPhotos = await getPhotosForResponse(response.response_id);
        for (const photoId of photoIds) {
          const photo = localPhotos.find((candidate) => candidate.photo_id === photoId) ?? await getPhoto(photoId);
          if (!photo && response.rejection_reason) continue;
          if (!photo || photo.owner_id !== user?.user_id || photo.response_id !== response.response_id) {
            throw new Error('A required photo is missing from this account’s local storage. Reopen the survey and recapture it.');
          }
          await api.sync.uploadPhoto(photo);
        }
      }

      const payload = {
        device_id: getDeviceId(),
        responses: pending.map((r) => ({
          response_id:    r.response_id,
          surveyor_id:    r.surveyor_id,
          form_id:        r.form_id,
          unit_id:        r.unit_id,
          gps_lat:        r.gps_lat,
          gps_lng:        r.gps_lng,
          gps_accuracy_m: r.gps_accuracy_m,
          started_at:     r.started_at,
          submitted_at:   r.submitted_at ?? new Date().toISOString(),
          answers:        r.answers,
        })),
      };

      const data = await api.sync.push(payload);
      setResults(data.results ?? []);
      setLastStatus(data.status);

      // Update local statuses
      for (const result of data.results ?? []) {
        const local = pending.find((r) => r.response_id === result.response_id);
        if (local) {
          const resubmitted = result.status === 'synced' || result.status === 'duplicate_flagged';
          await saveResponse({
            ...local,
            sync_status: result.status === 'synced' ||
              result.status === 'duplicate_flagged' ||
              result.status === 'already_synced'
              ? 'synced'
              : 'failed',
            revision: result.revision ?? local.revision,
            response_code: result.response_code ?? local.response_code ?? null,
            unit_code: result.unit_code ?? local.unit_code ?? null,
            unit_code_pending_reason: result.unit_code_pending_reason ?? local.unit_code_pending_reason ?? null,
            rejection_reason: resubmitted ? null : local.rejection_reason,
            rejected_by_name: resubmitted ? null : local.rejected_by_name,
            rejected_at: resubmitted ? null : local.rejected_at,
            rejection_section_code: resubmitted ? null : local.rejection_section_code,
          });
        }
      }

      await saveSyncLog({
        owner_id: user!.user_id,
        at:      new Date().toISOString(),
        sync_id: data.sync_id,
        status:  data.status,
        results: data.results ?? [],
      });

      await refreshResponses();
      await queryClient.invalidateQueries({ queryKey: queryKeys.unitsPrefix(user!.user_id) });
      await refreshReturnedResponses(true);
      await uploadPendingComplaints(user!.user_id).catch(() => 0);
      await load();
    } catch (err: any) {
      setError(err?.message ?? 'Sync failed. Please try again.');
      setLastStatus('failed');
    } finally {
      setSyncing(false);
    }
  };

  const stats = {
    total:  all.length,
    pending: pending.length,
    synced: all.filter((r) => r.sync_status === 'synced').length,
    failed: all.filter((r) => r.sync_status === 'failed').length,
  };

  const statusBadge = (s: string) =>
    s === 'synced'            ? 'badge-green'
    : s === 'duplicate_flagged' ? 'badge-yellow'
    : s === 'already_synced'    ? 'badge-blue'
    : 'badge-red';

  if (loadingLocal) return <PageSkeleton />;

  return (
    <div>
      <h1 style={{ marginBottom: 20 }}>🔄 Sync Data</h1>

      {/* Connection status */}
      <div className={`alert ${isOnline ? 'alert-success' : 'alert-error'}`} style={{ marginBottom: 20 }}>
        <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
        {isOnline
          ? `Connected — ${stats.pending} response${stats.pending !== 1 ? 's' : ''} ready to sync`
          : 'Offline — connect to internet to sync data'}
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 20 }}>{error}</div>}
      {returnedError && <div className="alert alert-error" role="alert" style={{ marginBottom: 20 }}>
        Unable to refresh returned surveys: {returnedError}
      </div>}

      {/* KPIs */}
      <div className="grid grid-4" style={{ marginBottom: 24 }}>
        {[
          { v: stats.total,   l: 'Total',   c: undefined },
          { v: stats.pending, l: 'Pending', c: 'var(--warning)' },
          { v: stats.synced,  l: 'Synced',  c: 'var(--secondary)' },
          { v: stats.failed,  l: 'Failed',  c: 'var(--danger)' },
        ].map((s) => (
          <div key={s.l} className="kpi-card" style={s.c ? { borderTopColor: s.c } : {}}>
            <div className="kpi-value" style={s.c ? { color: s.c } : {}}>{s.v}</div>
            <div className="kpi-label">{s.l}</div>
          </div>
        ))}
      </div>

      {/* Sync button */}
      <div className="card" style={{ textAlign: 'center', padding: 32, marginBottom: 24 }}>
        {stats.pending > 0 ? (
          <>
            <div style={{ fontSize: '3rem', marginBottom: 12 }}>📤</div>
            <h2 style={{ marginBottom: 8 }}>
              {stats.pending} response{stats.pending > 1 ? 's' : ''} ready to upload
            </h2>
            <p className="text-muted" style={{ marginBottom: 20 }}>
              Saved locally — will be sent to the server on sync.
            </p>
            <button className="btn btn-primary btn-lg" onClick={handleSync}
              disabled={syncing || !isOnline}>
              {syncing ? <><span className="spinner spinner-sm" /> Syncing…</> : '🔄 Sync Now'}
            </button>
          </>
        ) : (
          <>
            <div style={{ fontSize: '3rem', marginBottom: 12 }}>✅</div>
            <h2>All caught up!</h2>
            <p className="text-muted">No pending responses to sync.</p>
          </>
        )}
      </div>

      {/* Last sync results */}
      {results.length > 0 && (
        <div className="card" style={{ marginBottom: 24 }}>
          <div className="card-header">
            <h3>Last Sync Results</h3>
            <span className={`badge ${lastStatus === 'success' ? 'badge-green' : lastStatus === 'partial' ? 'badge-yellow' : 'badge-red'}`}>
              {lastStatus}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 14px 14px' }}>
            {results.map((r) => (
              <div key={r.response_id} style={{
                padding: '10px 14px', border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                borderLeft: `4px solid ${r.status === 'synced' ? 'var(--secondary)' : r.status === 'duplicate_flagged' ? 'var(--warning)' : 'var(--danger)'}`,
              }}>
                <div className="flex items-center justify-between">
                  <span className="text-small" style={{ fontFamily: 'monospace' }}>
                    {r.response_code ?? r.response_id.slice(0, 8) + '…'}
                  </span>
                  <span className={`badge ${statusBadge(r.status)}`}>
                    {r.status.replace(/_/g, ' ')}
                  </span>
                </div>
                {r.is_duplicate && (
                  <div className="text-small" style={{ color: 'var(--warning)', marginTop: 4 }}>
                    ⚠️ Duplicate flagged — supervisor review needed
                  </div>
                )}
                {(r.response_code || r.unit_code || r.unit_code_pending_reason) && (
                  <div className="text-small" style={{ marginTop: 4 }}>
                    <span>{r.unit_code ?? 'Unit ID pending district code'}</span>
                    <span> · {r.response_code ?? 'Response ID pending sync'}</span>
                  </div>
                )}
                <div className="text-small text-muted" style={{ marginTop: 2 }}>{r.message}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sync history */}
      {logs.length > 0 && (
        <div className="card">
          <div className="card-header"><h3>Sync History</h3></div>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Sync ID</th>
                  <th>Records</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.slice(0, 10).map((log) => (
                  <tr key={log.id}>
                    <td className="text-small">{new Date(log.at).toLocaleString()}</td>
                    <td className="text-small" style={{ fontFamily: 'monospace' }}>{log.sync_id}</td>
                    <td>{log.results?.length ?? 0}</td>
                    <td>
                      <span className={`badge ${log.status === 'success' ? 'badge-green' : log.status === 'partial' ? 'badge-yellow' : 'badge-red'}`}>
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
