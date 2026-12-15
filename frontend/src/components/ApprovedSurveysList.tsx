import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ApprovedSurveyPage } from '../types';

// Pages already fetched this session, keyed by user so accounts never share data.
const pageCache = new Map<string, ApprovedSurveyPage>();

export function clearApprovedSurveysCache() {
  pageCache.clear();
}

interface Props {
  userId: string;
  isOnline: boolean;
}

export default function ApprovedSurveysList({ userId, isOnline }: Props) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ApprovedSurveyPage | null>(() => pageCache.get(`${userId}:1`) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const key = `${userId}:${page}`;
    const cached = pageCache.get(key);
    if (cached) {
      setData(cached);
      setError(null);
      return;
    }
    if (!isOnline) {
      setError('Offline — connect to load approved surveys.');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.surveys.mineApproved(page)
      .then((result) => {
        pageCache.set(key, result);
        if (!cancelled) setData(result);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Unable to load approved surveys.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, page, isOnline]);

  const totalPages = data?.total_pages ?? 0;

  return (
    <div style={{ background: '#fff', marginBottom: 8 }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '14px 14px 6px',
      }}>
        <span className="section-header" style={{ padding: 0 }}>My Approved Surveys</span>
        {data && <span className="chip chip-success">{data.total}</span>}
      </div>

      {loading && !data && (
        <div className="list-item"><span className="spinner spinner-sm" /></div>
      )}

      {error && (
        <div className="list-item">
          <div className="list-item-sub">{error}</div>
        </div>
      )}

      {data && data.items.length === 0 && !loading && (
        <div className="list-item">
          <div className="list-item-sub">No approved surveys yet.</div>
        </div>
      )}

      {data?.items.map((item) => (
        <div key={item.response_id} className="list-item">
          <div className="list-item-icon" style={{ fontSize: 18 }}>🏭</div>
          <div className="list-item-body">
            <div className="list-item-title truncate">{item.unit_name}</div>
            <div className="list-item-sub">
              {[item.unit_code, item.district_name].filter(Boolean).join(' · ')}
              {item.approved_at && `${item.unit_code || item.district_name ? ' · ' : ''}Approved ${new Date(item.approved_at).toLocaleDateString()}`}
            </div>
          </div>
          <span className="chip chip-success">Approved</span>
        </div>
      ))}

      {totalPages > 1 && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '8px 14px 12px',
        }}>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1 || loading}
          >
            ‹ Previous
          </button>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {loading ? <span className="spinner spinner-sm" /> : `Page ${page} of ${totalPages}`}
          </span>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages || loading}
          >
            Next ›
          </button>
        </div>
      )}
    </div>
  );
}
