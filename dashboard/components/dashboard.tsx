"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDownToLine, ArrowRight, Building2, CalendarDays, ChartNoAxesCombined,
  Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleHelp, ClipboardCheck,
  ClipboardList, Clock3, Factory, FileChartColumn, FileCheck2, Flag, Globe2, LayoutDashboard,
  ListFilter, Map, MapPin, Maximize2, Menu, RefreshCw, Search, Settings, ShieldCheck, SlidersHorizontal,
  TrendingUp, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { dashboardApi, type SurveyQuery, type SurveyRecord, type SurveyStatus } from "@/lib/api";
import { completion, formatNumber as fmt, groupDivisions, operationLabels, percent, pktDate, progressColor, statusLabels, summarize, type DivisionStats } from "@/lib/dashboard-data";
import { useLiveDashboard } from "@/lib/use-live-dashboard";
import { MonthlyChart, DonutChart } from "./charts";
import { useDashboardAuth } from "@/context/auth-context";
import { Can, PermissionGuard } from "./permission-guard";
import { ComplaintCenter, NotificationBell } from "./live-panels";

const SurveyMap = dynamic(() => import("./survey-map"), { ssr: false, loading: () => <div className="map-loading"><Globe2 size={30} /><span>Loading Punjab survey map...</span></div> });
const navigation: { group: string; links: [string, LucideIcon][] }[] = [
  { group: "OVERVIEW", links: [["Dashboard", LayoutDashboard]] },
  { group: "FIELD OPERATIONS", links: [["Division Progress", ChartNoAxesCombined], ["District Progress", Building2], ["Enumerator Tracking", Users], ["Survey Records", ClipboardList], ["Field Quality Control", ShieldCheck]] },
  { group: "DATA & GEOGRAPHY", links: [["Industrial Units", Factory], ["GIS Mapping", Map], ["Data Validation", FileCheck2], ["Reports & Exports", FileChartColumn], ["Complaints", Flag]] },
  { group: "ADMINISTRATION", links: [["User Management", Users], ["Role Permissions", ShieldCheck], ["Settings", Settings], ["Help & Support", CircleHelp]] },
];
const NAV_PERMISSIONS: Record<string, string> = {
  Dashboard: "page.dashboard.view",
  "Division Progress": "page.surveys.view",
  "District Progress": "page.surveys.view",
  "Enumerator Tracking": "page.assignments.view",
  "Survey Records": "page.surveys.view",
  "Field Quality Control": "page.surveys.view",
  "Industrial Units": "page.industrial_units.view",
  "GIS Mapping": "page.industrial_units.view",
  "Data Validation": "page.surveys.view",
  "Reports & Exports": "page.reports.view",
  Complaints: "page.complaints.view",
  "User Management": "page.users.view",
  "Settings": "page.settings.view",
  "Help & Support": "page.help.view",
};
const OPERATION_COLORS: Record<string, string> = { RUNNING: "#20b889", OFF_SEASON: "#f5c655", TEMP_CLOSED: "#4b9beb", PERM_CLOSED: "#b2bdcc" };

function Panel({ title, subtitle, icon: Icon, action, children, className = "" }: { title: string; subtitle?: string; icon?: LucideIcon; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`panel ${className}`}><div className="panel-heading"><div><h2>{Icon && <Icon size={15} />}{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

function Kpi({ title, value, detail, percent, color, icon: Icon, foot }: { title: string; value: string; detail: string; percent: number; color: string; icon: LucideIcon; foot: string }) {
  return <div className="kpi"><div className="kpi-top"><span className="kpi-icon" style={{ background: `${color}14`, color }}><Icon size={21} strokeWidth={1.8} /></span><span className="kpi-trend" style={{ color }}>{foot}</span></div><p>{title}</p><strong>{value}</strong><div className="kpi-detail">{detail}</div><div className="progress-track"><span style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: color }} /></div></div>;
}

function Status({ status }: { status: SurveyStatus }) {
  return <span className={`status status-${status.toLowerCase()}`}><i />{statusLabels[status] ?? status}</span>;
}
function displayDate(s: string | null) {
  if (!s) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }).format(new Date(s));
}
function longDate(s: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" }).format(new Date(`${s}T00:00:00+05:00`));
}
function downloadCsv(rows: SurveyRecord[]) {
  const escape = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const csv = [["Survey ID", "Unit code", "Division", "District", "Tehsil", "Industrial unit", "Surveyor", "Status", "Revision", "Submitted at", "Confirmed at", "Last activity"],
    ...rows.map(r => [r.response_code ?? r.id, r.unit_code, r.division_name, r.district_name, r.tehsil_name, r.unit_name, r.surveyor_name, statusLabels[r.status] ?? r.status, r.revision, r.submitted_at, r.confirmed_at, r.last_activity_at])]
    .map(r => r.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `punjab-survey-${pktDate()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function periodRange(period: string): { from?: string; to?: string } {
  const today = pktDate();
  if (period === "today") return { from: today, to: today };
  if (period === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === "week") return { from: pktDate(new Date(Date.now() - 6 * 86_400_000)), to: today };
  return {};
}

export default function Dashboard() {
  return <PermissionGuard perm="page.dashboard.view"><DashboardContent /></PermissionGuard>;
}

function DashboardContent() {
  const { token, user, hasPermission, logout } = useDashboardAuth();
  const router = useRouter();
  const [selected, setSelected] = useState<number | null>(null);
  const [nav, setNav] = useState("Dashboard");
  const [sidebar, setSidebar] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [period, setPeriod] = useState("full");
  const [monthlyMode, setMonthlyMode] = useState("monthly");
  const [layer, setLayer] = useState("completion");
  const [detail, setDetail] = useState<SurveyRecord | null>(null);
  const [expandedMap, setExpandedMap] = useState(false);
  const [complaintId, setComplaintId] = useState<string | null>(null);
  const clearComplaintId = useCallback(() => setComplaintId(null), []);
  const [page, setPage] = useState(0);
  const [divisionOptions, setDivisionOptions] = useState<DivisionStats[]>([]);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDetail(null);
        setExpandedMap(false);
        setSidebar(false);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const allRecordView = ["Survey Records", "Industrial Units", "Data Validation", "Field Quality Control"].includes(nav);
  const pageSize = allRecordView ? 12 : 5;
  const filters = useMemo<SurveyQuery>(() => ({
    division_id: selected,
    status: status === "All statuses" ? undefined : status,
    search: debouncedSearch || undefined,
    ...periodRange(period),
  }), [selected, status, debouncedSearch, period]);
  const query = useMemo<SurveyQuery>(() => ({ ...filters, page: page + 1, limit: pageSize }), [filters, page, pageSize]);
  const { summary, surveys, error, loading, live, updatedAt, reload } = useLiveDashboard(token, selected, query);

  const divisions = useMemo(() => groupDivisions(summary?.districts ?? []), [summary]);
  useEffect(() => { if (selected === null && summary) setDivisionOptions(divisions); }, [selected, summary, divisions]);
  const selectedName = divisionOptions.find(d => d.id === selected)?.name ?? "All divisions";
  const totals = summarize(divisions);
  const pct = percent(totals.confirmed, totals.registered, 1);
  const enumerators = summary?.enumerators ?? { assigned: 0, active: 0, unassigned: 0 };
  const idle = Math.max(0, enumerators.assigned - enumerators.active);
  const enumeratorTotal = enumerators.assigned + enumerators.unassigned;
  const activePct = percent(enumerators.active, enumerators.assigned, 1);
  const surveyPeriod = summary?.survey_period ?? { start: "2026-06-01", end: "2027-04-30" };
  const totalDays = Math.max(1, Math.round((Date.parse(surveyPeriod.end) - Date.parse(surveyPeriod.start)) / 86_400_000) + 1);
  const elapsedDays = Math.min(totalDays, Math.max(0, Math.round((Date.parse(pktDate()) - Date.parse(surveyPeriod.start)) / 86_400_000) + 1));
  const elapsedPct = percent(elapsedDays, totalDays, 1);
  const monthly = summary?.monthly ?? [];
  const latestMonth = monthly[monthly.length - 1];
  const operationEntries = Object.keys(OPERATION_COLORS).map(code => [code, summary?.operation_status?.[code] ?? 0] as const);
  const operationTotal = operationEntries.reduce((a, [, v]) => a + v, 0);

  const changeDivision = (id: number | null) => { setSelected(id); setPage(0); };
  const navigate = (name: string) => {
    if (name === "Role Permissions") {
      router.push("/admin/roles");
      setSidebar(false);
      return;
    }
    if (!hasPermission(NAV_PERMISSIONS[name] ?? "page.dashboard.view")) return;
    setNav(name);
    setSidebar(false);
    setPage(0);
    setSearch("");
    setStatus(name === "Data Validation" ? "PENDING_CONFIRMATION" : "All statuses");
  };
  const exportCsv = async () => {
    if (!token || exporting) return;
    setExporting(true);
    try {
      const result = await dashboardApi.exportSurveys(token, filters);
      downloadCsv(result.items);
      if (result.truncated) window.alert("Export limited to the first 10,000 records. Narrow the filters to export the rest.");
    } catch (e) {
      window.alert((e as Error).message || "Export failed.");
    } finally {
      setExporting(false);
    }
  };
  const adminNotice = ["User Management", "Settings", "Help & Support"].includes(nav);
  const progressView = ["Division Progress", "District Progress"].includes(nav);
  const mapView = nav === "GIS Mapping";
  const recent = surveys.items;
  const liveLabel = live === "live" ? `LIVE · updated ${updatedAt ? updatedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }) : "--:--"}` : live === "connecting" ? "CONNECTING" : "RECONNECTING";

  const mapPanel = <Panel title="Geographic coverage" subtitle="District-wise confirmed surveys across Punjab" icon={Map} className={`map-panel ${mapView ? "full-map" : ""} ${expandedMap ? "expanded-map" : ""}`} action={<div className="panel-actions"><select aria-label="Map layer" value={layer} onChange={e => setLayer(e.target.value)}><option value="completion">Confirmed %</option><option value="units">Registered units</option></select><button className="icon-btn" title={expandedMap ? "Close expanded map" : "Expand map"} onClick={() => setExpandedMap(!expandedMap)}>{expandedMap ? <X size={15} /> : <Maximize2 size={15} />}</button></div>}>
    <SurveyMap districts={summary?.districts ?? []} divisions={divisions} selected={selected} onSelect={changeDivision} layer={layer} />
    <div className="map-footer"><span><i className="live-dot" />{divisions.length} divisions · {summary?.districts.length ?? 0} districts in view</span><button onClick={() => changeDivision(null)}>Reset view <ArrowRight size={12} /></button></div>
  </Panel>;

  const districtRows = nav === "District Progress" ? (summary?.districts ?? []).map(d => ({ key: `d${d.district_id}`, name: d.district_name, divisionId: d.division_id, registered: d.registered_units, confirmed: d.confirmed })) : divisions.map(d => ({ key: `v${d.id}`, name: d.name, divisionId: d.id, registered: d.registered, confirmed: d.confirmed }));
  const summaryPanel = <Panel title={nav === "District Progress" ? "District-wise progress" : "Division-wise progress"} subtitle="Confirmed surveys against registered units" icon={ChartNoAxesCombined} action={<span className="subtle-tag">{districtRows.length} {nav === "District Progress" ? "districts" : "divisions"}</span>} className="summary-panel">
    <div className="table-scroll"><table className="summary-table"><thead><tr><th>{nav === "District Progress" ? "DISTRICT" : "DIVISION"}</th><th>REGISTERED</th><th>CONFIRMED</th><th>PROGRESS</th></tr></thead><tbody>{districtRows.map(d => { const value = completion(d); return <tr key={d.key} onClick={() => changeDivision(d.divisionId)} tabIndex={0} role="button" aria-label={`Filter ${d.name}`} onKeyDown={e => { if (e.key === "Enter") changeDivision(d.divisionId); }}><td><span className="division-dot" style={{ background: d.registered ? progressColor(value) : "#b5c3d0" }} />{d.name}</td><td>{fmt(d.registered)}</td><td>{fmt(d.confirmed)}</td><td><div className="table-progress"><div><span style={{ width: `${value}%`, background: progressColor(value) }} /></div><b>{value}%</b></div></td></tr>; })}</tbody><tfoot><tr><td>{selected === null ? "Punjab total" : `${selectedName} total`}</td><td>{fmt(totals.registered)}</td><td>{fmt(totals.confirmed)}</td><td>{pct}%</td></tr></tfoot></table>{!loading && districtRows.length === 0 && <div className="empty-state"><MapPin size={26} /><h3>No districts in your scope</h3><p>Ask an administrator to assign districts to your account.</p></div>}</div>
    <div className="panel-footnote"><span><span className="tiny-dot" />Click a row to explore its survey activity</span></div>
  </Panel>;

  const surveysPanel = <Panel title={allRecordView ? nav : "Recent survey activity"} subtitle={allRecordView ? "Search and inspect the live survey register" : "Latest field submissions and review status"} icon={ClipboardList} className="surveys-panel" action={allRecordView ? <Can perm="export.excel"><button className="text-btn" disabled={exporting} onClick={exportCsv}>{exporting ? "Exporting..." : "Export CSV"} <ArrowRight size={13} /></button></Can> : <button className="text-btn" onClick={() => navigate("Survey Records")}>View all <ArrowRight size={13} /></button>}>
    {allRecordView && <div className="record-controls"><div className="search-field"><Search size={15} /><input placeholder="Search unit, code, district, surveyor..." aria-label="Search survey records" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></div><select aria-label="Survey status" value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}><option>All statuses</option>{Object.entries(statusLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>}
    <div className="table-scroll"><table className="records-table"><thead><tr><th>LAST ACTIVITY</th><th>DISTRICT / TEHSIL</th><th>INDUSTRIAL UNIT</th><th>SURVEYOR</th><th>STATUS</th><th /></tr></thead><tbody>{recent.map(r => <tr key={r.id} onClick={() => setDetail(r)}><td>{displayDate(r.last_activity_at)}<span className="cell-secondary">PKT</span></td><td>{r.district_name ?? "—"}<span className="cell-secondary">{r.tehsil_name ?? ""}</span></td><td><b>{r.unit_name}</b><span className="cell-secondary">{r.response_code ?? r.unit_code ?? ""}</span></td><td><span className="surveyor-badge">{r.surveyor_name ?? "—"}</span></td><td><Status status={r.status} /></td><td><button className="icon-btn" aria-label={`View ${r.unit_name}`} onClick={e => { e.stopPropagation(); setDetail(r); }}><ChevronRight size={15} /></button></td></tr>)}</tbody></table>{!loading && recent.length === 0 && <div className="empty-state"><Search size={26} /><h3>No matching submissions</h3><p>Try another division, period, status, or search term.</p></div>}</div>
    <div className="table-footer"><span>Showing {surveys.total ? page * pageSize + 1 : 0}-{Math.min(page * pageSize + recent.length, surveys.total)} of {fmt(surveys.total)} records</span><div><button className="icon-btn" disabled={page === 0} aria-label="Previous page" onClick={() => setPage(page - 1)}><ChevronLeft size={15} /></button><span>{page + 1}</span><button className="icon-btn" disabled={(page + 1) * pageSize >= surveys.total} aria-label="Next page" onClick={() => setPage(page + 1)}><ChevronRight size={15} /></button></div></div>
  </Panel>;

  return <div className="app-shell">
    {sidebar && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebar(false)} />}
    <aside className={`sidebar ${sidebar ? "sidebar-open" : ""}`}>
      <a className="brand" href="/" aria-label="Punjab Industries dashboard"><span className="brand-mark"><Factory size={27} strokeWidth={1.5} /><span className="brand-mark-ring" /></span><span><b>INDUSTRIES</b><small>GOVERNMENT OF PUNJAB</small></span></a>
      <div className="workspace-label"><span className="workspace-avatar">PI</span><div><b>Punjab Industrial Survey</b><small>Field monitoring workspace</small></div><ChevronDown size={13} /></div>
      <nav>{navigation.map(group => {
        const links = group.links.filter(([name]) =>
          name === "Role Permissions"
            ? hasPermission("permissions.manage") && hasPermission("page.roles.view")
            : hasPermission(NAV_PERMISSIONS[name] ?? "page.dashboard.view"),
        );
        return links.length ? <div className="nav-group" key={group.group}><p>{group.group}</p>{links.map(([name, Icon]) => <button key={name} onClick={() => navigate(name)} className={`nav-link ${nav === name ? "active" : ""}`}><Icon size={17} strokeWidth={1.7} /><span>{name}</span>{name === "Dashboard" && <span className="nav-active-dot" />}{name === "Data Validation" && totals.pending > 0 && <span className="nav-count">{totals.pending > 999 ? "999+" : totals.pending}</span>}</button>)}</div> : null;
      })}</nav>
      <div className="sidebar-bottom"><div className="survey-round"><span><i className="live-dot" />SURVEY ROUND 2026</span><b>Building Punjab&apos;s industrial future.</b><div className="sidebar-round-progress"><span style={{ width: `${elapsedPct}%` }} /></div><small>Day {elapsedDays} of {totalDays}</small></div><div className="partner"><span className="nespak-mark">N</span><span>NESPAK<small>Engineering a better tomorrow</small></span><ShieldCheck size={17} /></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="topbar-left"><button className="icon-btn mobile-menu" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={21} /></button><div className="breadcrumb">Punjab Industrial Survey <ChevronRight size={12} /><span>{nav}</span></div></div><div className="topbar-right"><span className={`prototype-badge live-badge live-${live}`} title={live === "live" ? "Receiving real-time updates" : "Real-time connection lost; refreshing periodically"}><i />{liveLabel}</span><NotificationBell onOpenComplaint={id => { setComplaintId(id); if (hasPermission("page.complaints.view")) navigate("Complaints"); }} /><div className="header-divider" /><div className="user-avatar">{user?.full_name?.slice(0, 2).toUpperCase() ?? "?"}</div><div className="user-info"><b>{user?.full_name}</b><span>{user?.role_name}</span></div><button className="dashboard-sign-out" onClick={logout}>Sign out</button></div></header>
      <main>
        <div className="page-heading"><div><div className="eyebrow"><span />FIELD MONITORING DASHBOARD</div><h1>{nav === "Dashboard" ? "Industrial Survey - Punjab" : nav}</h1><p>One province. Every industry. <span>A clearer picture of progress.</span></p></div><Can perm="export.excel"><button className="btn btn-white" disabled={exporting} onClick={exportCsv}><ArrowDownToLine size={15} />{exporting ? "Exporting..." : "Export report"}</button></Can></div>
        <div className="filter-bar"><div className="filter-left"><span className="filter-label"><SlidersHorizontal size={15} />Filter by</span><label className="filter-select"><MapPin size={14} /><select aria-label="Division" value={selected ?? ""} onChange={e => changeDivision(e.target.value ? Number(e.target.value) : null)}><option value="">All divisions</option>{divisionOptions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className="filter-select date-select"><CalendarDays size={14} /><select aria-label="Reporting period" value={period} onChange={e => { setPeriod(e.target.value); setPage(0); }}><option value="full">{longDate(surveyPeriod.start)} - {longDate(surveyPeriod.end)}</option><option value="month">This month</option><option value="week">Last 7 days</option><option value="today">Today only</option></select></label>{(selected !== null || period !== "full") && <button className="text-btn" onClick={() => { changeDivision(null); setPeriod("full"); }}>Reset <X size={12} /></button>}</div><span className="snapshot-label"><i className="live-dot" />{updatedAt ? `Live data · ${updatedAt.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" })}` : "Loading live data..."}</span></div>
        {error && <div className="filter-note load-error" role="alert"><X size={14} />{error}<button className="text-btn" onClick={() => void reload()}><RefreshCw size={12} />Retry</button></div>}
        {period !== "full" && <div className="filter-note"><ListFilter size={14} />Date filter applies to the survey register, activity log and exports. Coverage indicators are cumulative totals.</div>}
        <div className="kpi-grid">
          <Can perm="widget.kpi_coverage.view"><Kpi title="Total industrial units" value={fmt(totals.registered)} detail="Registered by field teams" percent={totals.registered ? 100 : 0} color="#327bd3" icon={Factory} foot="REGISTERED" /></Can>
          <Can perm="widget.kpi_coverage.view"><Kpi title="Surveys confirmed" value={fmt(totals.confirmed)} detail={`${pct}% of registered units`} percent={pct} color="#11a57c" icon={CircleCheck} foot={`${pct}%`} /></Can>
          <Can perm="widget.kpi_coverage.view"><Kpi title="In progress" value={fmt(totals.inProgress)} detail="Draft / returned for correction" percent={percent(totals.inProgress, totals.registered)} color="#ed9738" icon={Clock3} foot="IN FIELD" /></Can>
          <Can perm="widget.kpi_pending_reviews.view"><Kpi title="Awaiting review" value={fmt(totals.pending)} detail="Submitted, pending supervisor decision" percent={percent(totals.pending, totals.registered)} color="#e16872" icon={ClipboardList} foot="PENDING" /></Can>
          <Can perm="widget.kpi_surveyors.view"><Kpi title="Active enumerators" value={`${fmt(enumerators.active)} / ${fmt(enumerators.assigned)}`} detail={`${activePct}% active in last 7 days`} percent={activePct} color="#8c63d7" icon={Users} foot="DEPLOYED" /></Can>
          <Can perm="widget.kpi_coverage.view"><Kpi title="Days elapsed" value={`${elapsedDays} / ${totalDays}`} detail={`${longDate(surveyPeriod.start)} - ${longDate(surveyPeriod.end)}`} percent={elapsedPct} color="#2a669c" icon={CalendarDays} foot={`${elapsedPct}%`} /></Can>
        </div>
        {adminNotice ? <Panel title={nav} icon={CircleHelp} className="information-panel"><span className="info-hero"><ShieldCheck size={35} /></span><h2>{nav === "Help & Support" ? "Your survey command center" : `${nav} is not yet available here`}</h2><p>{nav === "Help & Support" ? "Filter by division or period, click a district on the map, open a submission to review and approve or reject it, and export the filtered register as CSV. Figures update automatically when field teams sync." : "This section is not yet connected to the dashboard. Role permissions are managed on the Roles & Permissions page."}</p><button className="btn btn-primary" onClick={() => navigate("Dashboard")}>Back to dashboard <ArrowRight size={15} /></button></Panel> :
        nav === "Complaints" ? <ComplaintCenter openId={complaintId} onClose={clearComplaintId} /> :
        mapView ? mapPanel :
        nav === "Enumerator Tracking" ? <Panel title="Enumerator deployment by division" subtitle="Assigned surveyors and those active in the last 7 days" icon={Users}><div className="table-scroll"><table className="deployment-table"><thead><tr><th>DIVISION</th><th>ASSIGNED</th><th>ACTIVE</th><th>NOT ACTIVE</th><th>DEPLOYMENT</th></tr></thead><tbody>{divisions.map(d => <tr key={d.id}><td>{d.name}</td><td>{fmt(d.surveyors)}</td><td>{fmt(d.active)}</td><td>{fmt(Math.max(0, d.surveyors - d.active))}</td><td><span className="status status-confirmed">{percent(d.active, d.surveyors)}%</span></td></tr>)}</tbody></table></div><div className="panel-footnote"><span><span className="tiny-dot" />Surveyors assigned to several districts are counted once per district.</span></div></Panel> :
        nav === "Reports & Exports" ? <Panel title="Survey reporting center" icon={FileChartColumn} className="reports-panel"><div className="report-card"><FileChartColumn size={35} /><h3>Survey submission register</h3><p>Download {fmt(surveys.total)} live records for {selectedName.toLowerCase()}. Includes geography, unit details, surveyor and review status.</p><Can perm="export.excel"><button className="btn btn-primary" disabled={exporting} onClick={exportCsv}><ArrowDownToLine size={16} />{exporting ? "Preparing..." : "Download CSV"}</button></Can><small>Live data · CSV format · Current filters applied · Max 10,000 rows</small></div></Panel> :
        <><div className={`dashboard-grid ${progressView ? "progress-view" : ""}`}>
          {mapPanel}{summaryPanel}
          <Panel title="Monthly progress" subtitle="Confirmed survey trend · last 6 months" icon={TrendingUp} className="monthly-panel" action={<select aria-label="Monthly chart metric" value={monthlyMode} onChange={e => setMonthlyMode(e.target.value)}><option value="monthly">Monthly</option><option value="cumulative">Cumulative</option></select>}><div className="monthly-highlight"><strong>{fmt(latestMonth?.confirmed ?? 0)}</strong><span><TrendingUp size={12} />Confirmed this month</span></div><div className="monthly-chart"><MonthlyChart monthly={monthly} mode={monthlyMode} /></div><div className="chart-legend"><span><i style={{ background: "#3d8fe8" }} />Confirmed surveys</span><span><i className="line-key" />Share of 6-month total</span></div></Panel>
          <div className="donut-grid">
            <Panel title="Enumerator deployment" className="donut-panel" action={<Users size={15} />}><div className="donut-content"><DonutChart values={[enumerators.active, idle, enumerators.unassigned]} colors={["#20b889", "#4b9beb", "#f5b954"]} labels={["Active", "Idle", "Unassigned"]} total={enumeratorTotal} label="Surveyors" /><div className="donut-legend"><LegendItem color="#20b889" label="Active (7 days)" value={`${fmt(enumerators.active)} (${activePct}%)`} /><LegendItem color="#4b9beb" label="Assigned, idle" value={fmt(idle)} /><LegendItem color="#f5b954" label="Unassigned" value={fmt(enumerators.unassigned)} /></div></div></Panel>
            <Panel title="Questionnaire completeness" className="donut-panel" action={<ClipboardCheck size={15} />}><div className="empty-state"><ClipboardCheck size={26} /><h3>Unavailable</h3><p>Section-level completeness scoring is not yet recorded for submissions.</p></div></Panel>
            <Panel title="Industrial operation status" className="donut-panel" action={<Factory size={15} />}>{operationTotal === 0 ? <div className="empty-state"><Factory size={26} /><h3>No data yet</h3><p>Operation status appears once surveys record Section B.</p></div> : <div className="donut-content"><DonutChart values={operationEntries.map(([, v]) => v)} colors={operationEntries.map(([c]) => OPERATION_COLORS[c])} labels={operationEntries.map(([c]) => operationLabels[c])} total={operationTotal} label="Units" /><div className="donut-legend">{operationEntries.map(([code, value]) => <LegendItem key={code} color={OPERATION_COLORS[code]} label={operationLabels[code]} value={`${percent(value, operationTotal, 1)}%`} />)}</div></div>}</Panel>
          </div>
        </div><div className="bottom-grid">{surveysPanel}<Panel title="Field activity log" subtitle="Latest actions from the survey workspace" icon={Activity} action={<span className="subtle-tag">LIVE</span>} className="activity-panel"><div className="activity-list">{recent.slice(0, 5).map(r => <button className="activity-item" key={r.id} onClick={() => setDetail(r)}><span className={`activity-icon activity-${r.status === "CONFIRMED" ? 0 : r.status === "PENDING_CONFIRMATION" ? 1 : 2}`}>{r.status === "CONFIRMED" ? <Check size={13} /> : r.status === "PENDING_CONFIRMATION" ? <ClipboardCheck size={13} /> : <Flag size={13} />}</span><div><p><b>{r.surveyor_name ?? "A surveyor"}</b> {r.status === "CONFIRMED" ? "had a survey confirmed" : r.status === "PENDING_CONFIRMATION" ? "submitted for review" : r.status === "REJECTED" ? "had a survey rejected" : r.status === "RETURNED" ? "has a survey returned" : "updated a draft"}</p><span>{r.unit_name} · {r.district_name ?? "—"}</span></div><time>{r.last_activity_at ? new Date(r.last_activity_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }) : ""}</time></button>)}{!loading && recent.length === 0 && <p className="empty-state">No activity for the selected filters.</p>}</div><div className="activity-footer"><ShieldCheck size={13} />Updates in real time as field teams sync</div></Panel></div></>}
        <footer className="page-footer"><span>Directorate General of Industries, Punjab <i />Technical partner: <b>NESPAK</b></span><span>MIS dashboard v1.0 <i />Live data{summary ? ` · generated ${displayDate(summary.generated_at)} PKT` : ""}</span></footer>
      </main>
    </div>
    {detail && <SurveyDetail record={detail} onClose={() => setDetail(null)} onChanged={() => { setDetail(null); void reload(); }} />}
  </div>;
}

function SurveyDetail({ record, onClose, onChanged }: { record: SurveyRecord; onClose: () => void; onChanged: () => void }) {
  const { token } = useDashboardAuth();
  const [rejecting, setRejecting] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reviewable = record.status === "PENDING_CONFIRMATION";
  const act = async (action: "approve" | "reject") => {
    if (!token) return;
    if (action === "reject" && remarks.trim().length < 10) { setError("Give a reason of at least 10 characters."); return; }
    setBusy(true);
    setError("");
    try {
      if (action === "approve") await dashboardApi.approveUnit(token, record.unit_id, record.id);
      else await dashboardApi.rejectUnit(token, record.unit_id, record.id, remarks.trim());
      onChanged();
    } catch (e) {
      setError((e as Error).message || "Action failed.");
      setBusy(false);
    }
  };
  return <div className="modal-backdrop" onClick={onClose}><section className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={e => e.stopPropagation()}><div className="modal-header"><span className="kpi-icon"><Factory size={25} /></span><button className="icon-btn" autoFocus aria-label="Close survey details" onClick={onClose}><X size={20} /></button></div><span className="eyebrow">SURVEY SUBMISSION · REVISION {record.revision}</span><h2 id="detail-title">{record.unit_name}</h2><p className="detail-id">{record.response_code ?? record.id}{record.unit_code ? ` · ${record.unit_code}` : ""}</p><Status status={record.status} /><dl>{[["Division", record.division_name], ["District", record.district_name], ["Tehsil", record.tehsil_name], ["Surveyor", record.surveyor_name], ["Submitted", record.submitted_at ? `${displayDate(record.submitted_at)} (PKT)` : "Not yet submitted"], ["Operation status", record.operation_status ? operationLabels[record.operation_status] ?? record.operation_status : "Not recorded"], ...(record.confirmed_at ? [["Confirmed", `${displayDate(record.confirmed_at)} (PKT)`]] : []), ...(record.rejection_reason ? [["Reason", record.rejection_reason]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? "—"}</dd></div>)}</dl>
    {reviewable && rejecting && <textarea className="reject-remarks" aria-label="Rejection reason" placeholder="Reason for rejection (sent to the surveyor)" value={remarks} maxLength={2000} onChange={e => setRemarks(e.target.value)} />}
    {error && <div className="modal-notice load-error" role="alert"><X size={16} /><span>{error}</span></div>}
    {reviewable ? <div className="modal-actions">
      {!rejecting && <Can perm="surveys.approve"><button className="btn btn-primary" disabled={busy} onClick={() => void act("approve")}><Check size={15} />{busy ? "Saving..." : "Approve"}</button></Can>}
      <Can perm="surveys.reject">{rejecting ? <><button className="btn btn-white" disabled={busy} onClick={() => { setRejecting(false); setError(""); }}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={() => void act("reject")}><X size={15} />{busy ? "Saving..." : "Confirm reject"}</button></> : <button className="btn btn-white" disabled={busy} onClick={() => setRejecting(true)}><X size={15} />Reject</button>}</Can>
    </div> : <><div className="modal-notice"><ShieldCheck size={16} /><span>Only submissions awaiting review can be approved or rejected.</span></div><button className="btn btn-primary" onClick={onClose}>Close details</button></>}
  </section></div>;
}

function LegendItem({ color, label, value }: { color: string; label: string; value: string }) {
  return <div className="legend-item"><i style={{ background: color }} /><div><span>{label}</span><b>{value}</b></div></div>;
}
