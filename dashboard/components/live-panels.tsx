"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Flag, MapPin, RefreshCw, X } from "lucide-react";
import {
  dashboardApi, fetchAttachmentUrl, notificationStreamUrl,
  type ComplaintDetail, type ComplaintRow, type ComplaintStatus, type DashboardNotification,
} from "@/lib/api";
import { useDashboardAuth } from "@/context/auth-context";
import dynamic from "next/dynamic";

const ComplaintMap = dynamic(() => import("./complaint-map"), { ssr: false, loading: () => <div className="map-loading"><MapPin size={24} /><span>Loading complaint map...</span></div> });

const when = (s: string) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }).format(new Date(s));
const STATUSES: ComplaintStatus[] = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];
const STATUS_CLASS: Record<ComplaintStatus, string> = { OPEN: "status-rejected", IN_PROGRESS: "status-pending_confirmation", RESOLVED: "status-confirmed", CLOSED: "status-draft" };

export function NotificationBell({ onOpenComplaint }: { onOpenComplaint: (id: string) => void }) {
  const { token } = useDashboardAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DashboardNotification[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const result = await dashboardApi.notifications(token);
      setItems(result.items);
      setUnread(result.unread_count);
    } catch { /* keep previous state while offline */ }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void load();
    // EventSource cannot send headers, so the token travels as a query param (accepted only on /stream).
    const source = new EventSource(notificationStreamUrl(token));
    source.addEventListener("unread", e => {
      try { setUnread(Number(JSON.parse((e as MessageEvent).data).unread_count) || 0); } catch { /* ignore malformed event */ }
    });
    source.addEventListener("notification", () => { void load(); });
    return () => source.close();
  }, [token, load]);

  const openItem = async (n: DashboardNotification) => {
    if (!token) return;
    if (!n.read_at) {
      await dashboardApi.markNotificationRead(token, n.id).catch(() => undefined);
      void load();
    }
    if (n.entity_type === "complaint" && n.entity_id) { onOpenComplaint(n.entity_id); setOpen(false); }
  };
  const readAll = async () => {
    if (!token) return;
    await dashboardApi.markAllNotificationsRead(token).catch(() => undefined);
    void load();
  };

  return <div className="notification-wrap">
    <button className="notification-btn" aria-label={`Notifications (${unread} unread)`} onClick={() => { setOpen(!open); if (!open) void load(); }}>
      <Bell size={19} />{unread > 0 && <i />}{unread > 0 && <span className="notification-count">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <div className="notification-popover notification-list">
      <div className="notification-head"><b>Notifications</b>{unread > 0 && <button className="text-btn" onClick={readAll}>Mark all read</button>}</div>
      {items.length === 0 ? <p>No notifications yet.</p> : items.slice(0, 15).map(n =>
        <button key={n.id} className={`notification-item ${n.read_at ? "" : "unread"}`} onClick={() => void openItem(n)}>
          <b>{n.title}</b>{n.body && <span>{n.body}</span>}<small>{when(n.created_at)}</small>
        </button>)}
    </div>}
  </div>;
}

function Attachment({ id, kind, mime }: { id: string; kind: string; mime: string }) {
  const { token } = useDashboardAuth();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let created: string | null = null;
    if (token) fetchAttachmentUrl(token, id).then(u => { created = u; setUrl(u); }).catch(() => setUrl(null));
    return () => { if (created) URL.revokeObjectURL(created); };
  }, [token, id]);
  if (!url) return <span className="cell-secondary">Loading {kind.toLowerCase()}...</span>;
  if (kind === "PHOTO") return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Complaint attachment" className="complaint-photo" /></a>;
  if (kind === "AUDIO") return <audio controls src={url}><track kind="captions" /></audio>;
  return <video controls src={url} className="complaint-video"><source src={url} type={mime} /></video>;
}

export function ComplaintCenter({ openId, onClose }: { openId: string | null; onClose: () => void }) {
  const { token, hasPermission } = useDashboardAuth();
  const [rows, setRows] = useState<ComplaintRow[]>([]);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<ComplaintDetail | null>(null);
  const [comment, setComment] = useState("");
  const canManage = hasPermission("complaints.manage");

  const load = useCallback(async () => {
    if (!token) return;
    try { setRows(await dashboardApi.complaints(token, filter)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load complaints."); }
  }, [token, filter]);
  const openDetail = useCallback(async (id: string) => {
    if (!token) return;
    try { setDetail(await dashboardApi.complaint(token, id)); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to open complaint."); }
  }, [token]);

  useEffect(() => { void load(); }, [load]);
  // Live list: refresh on complaint notifications, with polling for viewers who are not notification recipients.
  useEffect(() => {
    if (!token) return;
    const source = new EventSource(notificationStreamUrl(token));
    source.addEventListener("notification", e => {
      try { if (JSON.parse((e as MessageEvent).data).entity_type !== "complaint") return; } catch { /* reload anyway */ }
      void load();
    });
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20000);
    return () => { source.close(); window.clearInterval(timer); };
  }, [token, load]);
  useEffect(() => { if (openId) { void openDetail(openId); onClose(); } }, [openId, openDetail, onClose]);

  const setStatus = async (status: ComplaintStatus) => {
    if (!token || !detail) return;
    try { await dashboardApi.updateComplaint(token, detail.id, status); await openDetail(detail.id); void load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to update complaint."); }
  };
  const addComment = async () => {
    if (!token || !detail || !comment.trim()) return;
    try { await dashboardApi.commentComplaint(token, detail.id, comment.trim()); setComment(""); await openDetail(detail.id); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to add comment."); }
  };

  return <>
    <section className="panel surveys-panel">
      <div className="panel-heading"><div><h2><Flag size={15} />Complaint center</h2><p>Field issues flagged by surveyors, with location and media evidence</p></div>
        <div className="panel-actions"><select aria-label="Complaint status" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All statuses</option>{STATUSES.map(s => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select><button className="icon-btn" aria-label="Refresh complaints" onClick={() => void load()}><RefreshCw size={15} /></button></div></div>
      {error && <p className="form-error">{error}</p>}
      <ComplaintMap rows={rows} onSelect={id => void openDetail(id)} />
      <div className="table-scroll"><table className="records-table"><thead><tr><th>DATE & TIME</th><th>COMPLAINT</th><th>DISTRICT</th><th>REPORTER</th><th>STATUS</th></tr></thead><tbody>
        {rows.map(r => <tr key={r.id} onClick={() => void openDetail(r.id)}><td>{when(r.created_at)}<span className="cell-secondary">PKT</span></td><td><b>{r.category.replaceAll("_", " ")}</b><span className="cell-secondary">{r.complaint_code} · {r.attachment_count} file(s)</span></td><td>{r.district_name ?? "-"}</td><td><span className="surveyor-badge">{r.reporter_name ?? "-"}</span></td><td><span className={`status ${STATUS_CLASS[r.status]}`}><i />{r.status.replace("_", " ")}</span></td></tr>)}
      </tbody></table>{rows.length === 0 && !error && <div className="empty-state"><Flag size={26} /><h3>No complaints</h3><p>Nothing has been flagged for the selected filter.</p></div>}</div>
    </section>
    {detail && <div className="modal-backdrop" onClick={() => setDetail(null)}><section className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="complaint-title" onClick={e => e.stopPropagation()}>
      <div className="modal-header"><span className="kpi-icon"><Flag size={25} /></span><button className="icon-btn" autoFocus aria-label="Close complaint" onClick={() => setDetail(null)}><X size={20} /></button></div>
      <span className="eyebrow">{detail.complaint_code}</span><h2 id="complaint-title">{detail.category.replaceAll("_", " ")}</h2>
      <span className={`status ${STATUS_CLASS[detail.status]}`}><i />{detail.status.replace("_", " ")}</span>
      <p className="complaint-message">{detail.message}</p>
      <dl>{[["District", detail.district_name ?? "-"], ["Reporter", detail.reporter_name ?? "-"], ["Reported", `${when(detail.created_at)} (PKT)`]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {detail.lat != null && detail.lng != null && <div><dt>Location</dt><dd><a href={`https://www.openstreetmap.org/?mlat=${Number(detail.lat)}&mlon=${Number(detail.lng)}#map=17/${Number(detail.lat)}/${Number(detail.lng)}`} target="_blank" rel="noreferrer"><MapPin size={12} /> {Number(detail.lat).toFixed(5)}, {Number(detail.lng).toFixed(5)}</a>{detail.accuracy_m != null && ` ±${Math.round(Number(detail.accuracy_m))} m`}</dd></div>}</dl>
      {detail.attachments.length > 0 && <div className="complaint-media">{detail.attachments.map(a => <Attachment key={a.id} id={a.id} kind={a.kind} mime={a.mime} />)}</div>}
      <div className="complaint-comments">{detail.comments.map(c => <p key={c.id}><b>{c.author_name ?? "User"}</b> · <small>{when(c.created_at)}</small><br />{c.body}</p>)}
        <div className="record-controls"><div className="search-field"><input placeholder="Add a comment..." aria-label="Comment" value={comment} onChange={e => setComment(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void addComment(); }} /></div><button className="btn btn-white" onClick={() => void addComment()}>Comment</button></div></div>
      {canManage && <div className="panel-actions">{STATUSES.filter(s => s !== detail.status).map(s => <button key={s} className="btn btn-white" onClick={() => void setStatus(s)}>Mark {s.replace("_", " ").toLowerCase()}</button>)}</div>}
    </section></div>}
  </>;
}
