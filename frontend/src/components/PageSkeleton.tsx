interface PageSkeletonProps {
  rows?: number;
}

export function ListSkeleton({ rows = 3 }: PageSkeletonProps) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-card" key={index}>
          <div className="skeleton-circle" />
          <div className="skeleton-lines">
            <div className="skeleton-line skeleton-line-wide" />
            <div className="skeleton-line skeleton-line-short" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function PageSkeleton() {
  return (
    <div className="page-skeleton" role="status" aria-label="Loading page">
      <div className="skeleton-line skeleton-line-wide" />
      <ListSkeleton rows={4} />
    </div>
  );
}
