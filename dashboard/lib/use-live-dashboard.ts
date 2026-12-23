"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dashboardApi, dashboardStreamUrl, type DashboardSummary, type SurveyQuery, type SurveyRecord } from "./api";

const FALLBACK_POLL_MS = 60_000;

export type LiveState = "connecting" | "live" | "offline";

/**
 * Loads the scoped dashboard summary and survey page, then keeps them fresh.
 * The SSE stream only signals that something changed; data is always re-read
 * through the permission-scoped REST endpoints.
 */
export function useLiveDashboard(token: string | null, divisionId: number | null, query: SurveyQuery) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [surveys, setSurveys] = useState<{ items: SurveyRecord[]; total: number }>({ items: [], total: 0 });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState<LiveState>("connecting");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestId = useRef(0);
  const queryKey = JSON.stringify(query);

  const reload = useCallback(async () => {
    if (!token) return;
    const id = ++requestId.current;
    try {
      const [nextSummary, nextSurveys] = await Promise.all([
        dashboardApi.summary(token, divisionId),
        dashboardApi.surveys(token, JSON.parse(queryKey) as SurveyQuery),
      ]);
      if (id !== requestId.current) return;
      setSummary(nextSummary);
      setSurveys({ items: nextSurveys.items, total: nextSurveys.total });
      setUpdatedAt(new Date());
      setError("");
    } catch (e) {
      if (id === requestId.current) setError((e as Error).message || "Dashboard data could not be loaded.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [token, divisionId, queryKey]);

  useEffect(() => { setLoading(true); void reload(); }, [reload]);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    if (!token) return;
    // EventSource cannot send headers, so the token travels as a query param (accepted only on /stream).
    const source = new EventSource(dashboardStreamUrl(token));
    let opened = false;
    source.addEventListener("ready", () => {
      setLive("live");
      if (opened) void reloadRef.current(); // reconnected: catch up on anything missed
      opened = true;
    });
    source.addEventListener("changed", () => { void reloadRef.current(); });
    source.onerror = () => setLive("offline");
    const poll = setInterval(() => {
      if (document.visibilityState === "visible" && source.readyState !== EventSource.OPEN) void reloadRef.current();
    }, FALLBACK_POLL_MS);
    return () => { clearInterval(poll); source.close(); };
  }, [token]);

  return { summary, surveys, error, loading, live, updatedAt, reload };
}
