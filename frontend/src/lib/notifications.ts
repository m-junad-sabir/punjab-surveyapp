import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { AppNotification } from '../types';

const POLL_MS = 60_000;

/** Unread notifications for the mobile app; refreshes on an interval, focus, and reconnect. */
export function useUnreadNotifications(enabled: boolean) {
  const [items, setItems] = useState<AppNotification[]>([]);

  const refresh = useCallback(async () => {
    if (!enabled || !navigator.onLine) return;
    try {
      setItems((await api.notifications.list(true)).items);
    } catch { /* keep the last known list while offline */ }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);

  const markRead = useCallback(async (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
    await api.notifications.markRead(id).catch(() => undefined);
  }, []);

  const markAllRead = useCallback(async () => {
    setItems([]);
    await api.notifications.markAllRead().catch(() => undefined);
  }, []);

  return { items, refresh, markRead, markAllRead };
}
