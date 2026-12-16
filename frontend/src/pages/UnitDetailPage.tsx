import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { queryClient, queryKeys } from '../lib/queryCache';
import { ListSkeleton } from '../components/PageSkeleton';
import { useSurvey } from '../context/SurveyContext';

export default function UnitDetailPage() {
  const { id }   = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isOnline } = useSurvey();

  const [actioning,  setActioning]  = useState(false);
  const [error,      setError]      = useState('');
  const [remarks,    setRemarks]    = useState('');
  const [sectionCode, setSectionCode] = useState('');
  const [showRemarks, setShowRemarks] = useState<'approve' | 'reject' | null>(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [photoFiles, setPhotoFiles] = useState<Array<{ id: string; src: string; photo_type: string; captured_at: string; latitude: number; longitude: number; accuracy_m: number }>>([]);
  const [photoFilesError, setPhotoFilesError] = useState('');

  const unitQuery = useQuery({
    queryKey: queryKeys.unit(user?.user_id ?? '', id ?? ''),
    queryFn: () => {
      if (!id) throw new Error('A unit ID is required.');
      return api.units.get(id);
    },
    enabled: Boolean(id && user?.user_id),
  });
  const unit = unitQuery.data;
  const photosQuery = useQuery({
    queryKey: queryKeys.unitPhotos(user?.user_id ?? '', id ?? ''),
    queryFn: () => {
      if (!id) throw new Error('A unit ID is required.');
      return api.attachments.listForUnit(id);
    },
    enabled: Boolean(id && user?.user_id),
  });
  const photos = photosQuery.data ?? [];

  useEffect(() => {
    setPhotoFilesError('');
  }, [id]);

  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    Promise.all(photos.map(async (photo) => {
      const blob = await queryClient.fetchQuery({
        queryKey: queryKeys.unitPhoto(user?.user_id ?? '', photo.id),
        queryFn: () => api.attachments.getFile(photo.id),
        staleTime: Infinity,
      });
      return { photo, blob };
    })).then((loaded) => {
      const files = loaded.map(({ photo, blob }) => {
        const src = URL.createObjectURL(blob);
        urls.push(src);
        return { ...photo, src };
      });
      if (active) setPhotoFiles(files);
    }).catch((loadError: unknown) => {
      if (active) {
        setPhotoFiles([]);
        setPhotoFilesError(loadError instanceof Error ? loadError.message : 'Unable to load photo evidence.');
      }
    });
    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [photos, user?.user_id]);

  const doAction = async (action: 'approve' | 'reject') => {
    if (!id) return;
    setActioning(true);
    setError('');
    try {
      if (action === 'approve') {
        await api.units.approve(id, { remarks: remarks || undefined });
        setSuccessMsg('✅ Unit confirmed and marked as Active.');
      } else {
        await api.units.reject(id, {
          remarks: remarks.trim(),
          section_code: sectionCode || undefined,
        });
        setSuccessMsg('❌ Survey returned to the surveyor with your reason.');
      }
      setShowRemarks(null);
      setRemarks('');
      setSectionCode('');
      const updatedUnit = await api.units.get(id);
      queryClient.setQueryData(queryKeys.unit(user?.user_id ?? '', id), updatedUnit);
      if (user?.user_id) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.unitsPrefix(user.user_id) });
      }
      if (action === 'approve') {
        await queryClient.invalidateQueries({ queryKey: ['surveys', 'approved'] });
      } else if (user?.user_id) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.returnedSurveys(user.user_id) });
      }
    } catch (e: any) {
      setError(e.message || 'Action failed.');
    } finally {
      setActioning(false);
    }
  };

  if (unitQuery.isLoading) return <ListSkeleton rows={3} />;
  if ((error || unitQuery.error) && !unit) {
    const message = error || (unitQuery.error instanceof Error ? unitQuery.error.message : 'Unable to load unit details.');
    return <div className="alert alert-error">{message}</div>;
  }
  if (!unit) return null;

  // Normalise field names — backend returns real DB columns (id, name, approval_status)
  const unitName       = unit.name       ?? unit.unit_name ?? 'Unknown Unit';
  const approvalStatus = unit.approval_status ?? (unit.is_verified ? 'CONFIRMED' : 'PENDING');
  const isPending      = approvalStatus === 'PENDING';

  const badgeClass =
    approvalStatus === 'CONFIRMED' ? 'badge-green'
    : approvalStatus === 'REJECTED' ? 'badge-red'
    : approvalStatus === 'RETURNED' ? 'badge-yellow'
    : 'badge-yellow';   // PENDING

  const rows: [string, string][] = [
    ['Unit Code',        unit.unit_code ?? 'Unit ID pending district code'],
    ['Response Code',    unit.response_code ?? '—'],
    ['Approval Status',  approvalStatus],
    ['GPS Accuracy',     unit.gps_accuracy_m ? `±${unit.gps_accuracy_m}m` : '—'],
    ['Province',         unit.province_id   ? `Province ${unit.province_id}`  : '—'],
    ['District',         unit.district_id   ? `District ${unit.district_id}`  : '—'],
    ['Created At',       unit.created_at    ? new Date(unit.created_at).toLocaleString() : '—'],
  ];

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-12" style={{ marginBottom: 20 }}>
        <button className="btn btn-ghost" onClick={() => navigate('/supervisor')}>← Back</button>
        <h1 style={{ flex: 1 }}>{unitName}</h1>
        <button className="btn btn-outline btn-sm" onClick={() => void unitQuery.refetch()} disabled={!isOnline || unitQuery.isFetching}>
          {unitQuery.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
        <span className={`badge ${badgeClass}`} style={{ fontSize: '0.9rem', padding: '6px 14px' }}>
          {approvalStatus}
        </span>
      </div>

      {successMsg && <div className="alert alert-success">{successMsg}</div>}
      {error      && <div className="alert alert-error">{error}</div>}
      {unitQuery.error && <div className="alert alert-error">{unitQuery.error instanceof Error ? unitQuery.error.message : 'Unable to refresh unit details.'}</div>}
      {photosQuery.error && <div className="alert alert-error">{photosQuery.error instanceof Error ? photosQuery.error.message : 'Unable to load photo list.'}</div>}
      {photoFilesError && <div className="alert alert-error">{photoFilesError}</div>}

      {/* Unit details table */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><h3>Unit Details</h3></div>
        <div style={{ padding: '0 14px 14px' }}>
          <table style={{ width: '100%' }}>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <td style={{
                    width: '40%', padding: '10px 0',
                    fontWeight: 600, color: 'var(--text-muted)', fontSize: 13,
                  }}>{label}</td>
                  <td style={{ padding: '10px 0', fontSize: 13 }}>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {photoFiles.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h2 style={{ marginBottom: 12 }}>Photo Evidence</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {photoFiles.map((photo) => (
              <figure key={photo.id} className="card" style={{ margin: 0, padding: 12 }}>
                <img src={photo.src} alt={photo.photo_type.replace(/_/g, ' ').toLowerCase()} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', background: '#111' }} />
                <figcaption className="text-small" style={{ marginTop: 8 }}>
                  <strong>{photo.photo_type === 'L_PHOTO_INTERVIEW_SESSION' ? 'Interview session' : 'Entrance signboard'}</strong>
                  <div>{new Date(photo.captured_at).toLocaleString()}</div>
                  <div>{Number(photo.latitude).toFixed(6)}, {Number(photo.longitude).toFixed(6)} · ±{Math.round(Number(photo.accuracy_m))} m</div>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Review actions — only for PENDING units */}
      {isPending && (
        <div className="card">
          <div className="card-header"><h3>Review Action</h3></div>
          <div style={{ padding: '0 14px 14px' }}>
            <p className="text-muted" style={{ marginBottom: 16 }}>
              Review the unit details above and confirm or reject this industrial unit record.
            </p>

            {!showRemarks ? (
              <div style={{ display: 'flex', gap: 12 }}>
                <button className="btn btn-success btn-lg" style={{ flex: 1 }}
                  onClick={() => setShowRemarks('approve')}>
                  ✅ Confirm Unit
                </button>
                <button className="btn btn-danger btn-lg" style={{ flex: 1 }}
                  onClick={() => setShowRemarks('reject')}>
                  ❌ Reject Unit
                </button>
              </div>
            ) : showRemarks === 'approve' ? (
              <div>
                <div className="form-group">
                  <label className="form-label">✅ Confirmation Remarks (optional)</label>
                  <textarea className="form-textarea" value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Add notes…" />
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button className="btn btn-ghost"
                    onClick={() => { setShowRemarks(null); setRemarks(''); setSectionCode(''); }}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-success btn-lg"
                    style={{ flex: 1 }}
                    onClick={() => doAction('approve')}
                    disabled={actioning}>
                    {actioning
                      ? <><span className="spinner spinner-sm" /> Processing…</>
                      : 'Confirm Approve'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {showRemarks === 'reject' && (
        <div className="modal-overlay">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reject-survey-title">
            <div className="modal-header">
              <h3 id="reject-survey-title">Return survey for revision</h3>
            </div>
            <div className="modal-body">
              <p className="text-muted" style={{ marginBottom: 12 }}>
                Give the surveyor a clear reason. At least 10 non-whitespace characters are required.
              </p>
              <label className="form-label" htmlFor="rejection-reason">Rejection reason</label>
              <textarea
                id="rejection-reason"
                className="form-textarea"
                value={remarks}
                onChange={(event) => setRemarks(event.target.value)}
                placeholder="Explain what needs to be corrected…"
                minLength={10}
                maxLength={2000}
                required
              />
              <div className="text-small text-muted" style={{ marginTop: 4 }}>
                {remarks.trim().length}/10 characters minimum
              </div>
              <label className="form-label" htmlFor="rejection-section" style={{ marginTop: 12 }}>
                Section with issue (optional)
              </label>
              <select
                id="rejection-section"
                className="form-select"
                value={sectionCode}
                onChange={(event) => setSectionCode(event.target.value)}
              >
                <option value="">No specific section</option>
                {'ABCDEFGHIJKL'.split('').map((code) => (
                  <option key={code} value={code}>Section {code}</option>
                ))}
              </select>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => { setShowRemarks(null); setRemarks(''); setSectionCode(''); }}
                disabled={actioning}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={() => doAction('reject')}
                disabled={actioning || remarks.trim().length < 10}
              >
                {actioning ? 'Returning…' : 'Return survey'}
              </button>
            </div>
          </div>
        </div>
      )}

      {!isPending && (
        <div className={`alert ${approvalStatus === 'CONFIRMED' ? 'alert-success' : 'alert-error'}`}>
          {approvalStatus === 'CONFIRMED'
            ? '✅ This unit has been confirmed and approved.'
            : `This unit has been ${approvalStatus.toLowerCase()}.`}
        </div>
      )}
    </div>
  );
}
