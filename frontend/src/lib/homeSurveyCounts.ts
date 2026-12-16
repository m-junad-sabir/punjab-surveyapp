import type { OfflineResponse, SurveyCounts } from '../types';

export interface HomeSurveyCounts {
  approved: number | null;
  awaiting_review: number | null;
  returned: number | null;
  saved: number;
}

export function getHomeSurveyCounts(
  serverCounts: SurveyCounts | null,
  responses: Pick<OfflineResponse, 'sync_status'>[],
): HomeSurveyCounts {
  return {
    approved: serverCounts?.approved ?? null,
    awaiting_review: serverCounts?.awaiting_review ?? null,
    returned: serverCounts?.returned ?? null,
    saved: responses.filter((response) => response.sync_status === 'draft').length,
  };
}
