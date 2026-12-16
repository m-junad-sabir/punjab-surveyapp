import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      gcTime: Infinity,
      retry: 0,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 0 },
  },
});

export const queryKeys = {
  activeForm: (revision: number) => ['survey-form', 'active', revision] as const,
  approvedSurveys: (userId: string, page: number) =>
    ['surveys', 'approved', userId, page] as const,
  returnedSurveys: (userId: string) =>
    ['surveys', 'returned', userId] as const,
  returnedResponse: (userId: string, responseId: string) =>
    ['surveys', 'returned-response', userId, responseId] as const,
  unitsPrefix: (userId: string) => ['units', userId] as const,
  units: (
    userId: string,
    page: number,
    limit: number,
    status?: string,
    search?: string,
  ) => ['units', userId, 'list', page, limit, status ?? '', search ?? ''] as const,
  pendingUnits: (userId: string) => ['units', userId, 'pending-count'] as const,
  unit: (userId: string, unitId: string) =>
    ['unit', userId, unitId] as const,
  unitPhotos: (userId: string, unitId: string) =>
    ['unit-photos', userId, unitId] as const,
  unitPhoto: (userId: string, attachmentId: string) =>
    ['unit-photo', userId, attachmentId] as const,
};
