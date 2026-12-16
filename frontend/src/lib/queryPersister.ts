import type { Persister } from '@tanstack/react-query-persist-client';
import { clearQueryCache, getQueryCache, saveQueryCache } from './db';

export const queryPersister: Persister = {
  persistClient: saveQueryCache,
  restoreClient: getQueryCache,
  removeClient: clearQueryCache,
};
