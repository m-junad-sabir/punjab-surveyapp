import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useSurvey } from '../context/SurveyContext';
import { useAuth } from '../context/AuthContext';
import { queryKeys } from '../lib/queryCache';
import { ListSkeleton } from '../components/PageSkeleton';

export default function SupervisorPage() {
  const { isOnline } = useSurvey();
  const { user } = useAuth();
  const [filter, setFilter] = useState<'all' | 'pending' | 'verified'>('pending');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const status = filter === 'pending'
    ? 'PENDING'
    : filter === 'verified'
      ? 'CONFIRMED'
      : undefined;
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.units(user?.user_id ?? '', page, 50, status, debouncedSearch),
    queryFn: () => api.units.list(page, 50, status, debouncedSearch),
    enabled: isOnline && Boolean(user?.user_id),
  });
  const units = data?.items ?? [];
  const totalPages = data?.total_pages ?? 0;
  const pendingCount = data?.pending_count ?? 0;

  useEffect(() => {
    if (data && page > Math.max(data.total_pages, 1)) setPage(Math.max(data.total_pages, 1));
  }, [data, page]);

  return (
    <div>
      <div className="flex items-center justify-between" style={{ marginBottom: 20 }}>
        <div>
          <h1>Approval Queue</h1>
          <p className="text-muted" style={{ marginTop: 4 }}>{pendingCount} unit{pendingCount !== 1 ? 's' : ''} pending review</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => void refetch()} disabled={!isOnline || isFetching}>
          {isFetching ? 'Refreshing…' : '🔄 Refresh'}
        </button>
      </div>

      {!isOnline && (
        <div className="alert alert-warning">
          ⚠️ You are offline. Connect to internet to view and action units.
        </div>
      )}

      {error && <div className="alert alert-error">{error instanceof Error ? error.message : 'Unable to load industrial units.'}</div>}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {(['all', 'pending', 'verified'] as const).map((f) => (
          <button
            key={f}
            className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setPage(1); setFilter(f); }}
          >
            {f.charAt(0).toUpperCase() + f.slice(1)}
            {f === 'pending' && pendingCount > 0 && (
              <span style={{ marginLeft: 4, background: 'var(--danger)', color: '#fff', borderRadius: 999, padding: '1px 7px', fontSize: '0.7rem' }}>
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: 16 }}>
        <input
          className="form-input"
          type="search"
          aria-label="Search by unit or response ID"
          placeholder="Search PIU unit ID or PIS response ID"
          value={search}
          onChange={(event) => {
            setPage(1);
            setSearch(event.target.value);
          }}
        />
      </div>

      {isLoading && !data ? (
        <ListSkeleton rows={5} />
      ) : units.length === 0 ? (
        <div className="empty-state">
          <div className="icon">{filter === 'pending' ? '✅' : '🏭'}</div>
          <h3>{filter === 'pending' ? 'All units approved!' : 'No units found'}</h3>
          <p>{filter === 'pending' ? 'There are no units waiting for approval.' : 'No industrial units match this filter.'}</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {units.map((unit) => (
            <div key={unit.id} className="card" style={{ padding: '14px 18px' }}>
              <div className="flex items-center justify-between">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="flex items-center gap-8">
                    <span style={{ fontWeight: 600 }} className="truncate">{unit.name}</span>
                    <span className={`badge ${
                      unit.approval_status === 'CONFIRMED'
                        ? 'badge-green'
                        : unit.approval_status === 'REJECTED'
                          ? 'badge-red'
                          : 'badge-yellow'
                    }`}>
                      {unit.approval_status}
                    </span>
                  </div>
                  <div className="text-small text-muted" style={{ marginTop: 4 }}>
                    <span>{unit.unit_code ?? 'Unit ID pending district code'}</span>
                    {unit.response_code && <span> · {unit.response_code}</span>}
                    <span> • {new Date(unit.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <Link to={`/supervisor/units/${unit.id}`} className="btn btn-outline btn-sm" style={{ marginLeft: 12 }}>
                  Review →
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {!isLoading && totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setPage((current) => current - 1)}
            disabled={page <= 1}
          >
            ‹ Previous
          </button>
          <span className="text-small text-muted">Page {page} of {totalPages}</span>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setPage((current) => current + 1)}
            disabled={page >= totalPages || isFetching}
          >
            Next ›
          </button>
        </div>
      )}
    </div>
  );
}
