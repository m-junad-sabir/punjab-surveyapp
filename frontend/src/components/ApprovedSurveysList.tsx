import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { getHomeSurveyCounts } from '../lib/homeSurveyCounts';
import { queryClient, queryKeys } from '../lib/queryCache';
import { ListSkeleton } from './PageSkeleton';
import type { OfflineResponse } from '../types';

export function clearApprovedSurveysCache() {
  queryClient.removeQueries({ queryKey: ['surveys', 'approved'] });
}

interface Props {
  userId: string;
  isOnline: boolean;
  responses: Pick<OfflineResponse, 'sync_status'>[];
}

export default function ApprovedSurveysList({ userId, isOnline, responses }: Props) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.approvedSurveys(userId, page),
    queryFn: () => api.surveys.mineApproved(page),
    enabled: isOnline,
  });
  const totalPages = data?.totalPages ?? 0;
  const counts = getHomeSurveyCounts(data?.counts ?? null, responses);
  const errorMessage = error instanceof Error
    ? error.message
    : !isOnline && !data
      ? 'Offline — connect to load approved surveys.'
      : '';

  return (
    <div style={{ background: '#fff', marginBottom: 8 }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '14px 14px 6px',
      }}>
        <span className="section-header" style={{ padding: 0 }}>My Approved Surveys</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {data && <span className="chip chip-success">{data.total}</span>}
          <button className="btn btn-ghost btn-sm" onClick={() => void refetch()} disabled={!isOnline || isFetching}>
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div
        aria-label="Survey counts"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1, background: 'var(--border)' }}
      >
        {([
          ['Approved', counts.approved],
          ['Awaiting review', counts.awaiting_review],
          ['Returned', counts.returned],
          ['Saved', counts.saved],
        ] as const).map(([label, count]) => (
          <div key={label} style={{ background: '#fff', padding: '10px 4px', textAlign: 'center' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--primary)', lineHeight: 1 }}>
              {count ?? '—'}
            </div>
            <div style={{ fontSize: 8, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginTop: 4 }}>
              {label}
            </div>
          </div>
        ))}
      </div>

      {isLoading && !data && <ListSkeleton rows={2} />}

      {errorMessage && (
        <div className="list-item">
          <div className="list-item-sub">{errorMessage}</div>
        </div>
      )}

      {data && data.items.length === 0 && !isLoading && (
        <div className="list-item">
          <div className="list-item-sub">No approved surveys yet.</div>
        </div>
      )}

      {data?.items.map((item) => (
        <div key={item.id} className="list-item">
          <div className="list-item-icon" style={{ fontSize: 18 }}>🏭</div>
          <div className="list-item-body">
            <div className="list-item-title truncate">{item.unit_name}</div>
            <div className="list-item-sub">
              {item.unit_code ?? 'Unit ID pending district code'}
              {item.district_name && ` · ${item.district_name}`}
              {item.confirmed_at && ` · Approved ${new Date(item.confirmed_at).toLocaleDateString()}`}
              {` · ${item.response_code ?? 'Response ID pending sync'}`}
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
            disabled={page <= 1 || isFetching}
          >
            ‹ Previous
          </button>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {isFetching ? <span className="spinner spinner-sm" /> : `Page ${page} of ${totalPages}`}
          </span>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages || isFetching}
          >
            Next ›
          </button>
        </div>
      )}
    </div>
  );
}
