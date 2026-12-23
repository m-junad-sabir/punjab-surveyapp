import type { DistrictStats, SurveyStatus } from "./api";

export type DivisionStats = {
  id: number;
  name: string;
  districts: number;
  registered: number;
  confirmed: number;
  pending: number;
  inProgress: number;
  rejected: number;
  surveyors: number;
  active: number;
  lat: number;
  lng: number;
};

// Label anchors for the map; the statistics themselves come from the API.
const DIVISION_ANCHORS: Record<string, [number, number]> = {
  Rawalpindi: [33.25, 73.05], Gujranwala: [32.25, 74.15], Gujrat: [32.65, 73.65], Lahore: [31.25, 74.1],
  Sargodha: [32.15, 72.25], Faisalabad: [31.25, 72.85], Sahiwal: [30.55, 73.2], Multan: [30.1, 71.7],
  Bahawalpur: [29.1, 72.15], "Dera Ghazi Khan": [30.3, 70.45],
};

export const formatNumber = (n: number) => new Intl.NumberFormat("en-PK").format(n);
export const percent = (part: number, whole: number, digits = 0) =>
  whole > 0 ? Math.round(part / whole * 100 * 10 ** digits) / 10 ** digits : 0;
export const completion = (d: Pick<DivisionStats, "confirmed" | "registered">) => percent(d.confirmed, d.registered);
export const progressColor = (value: number) => value >= 70 ? "#12a889" : value >= 65 ? "#4198e4" : value >= 60 ? "#e8b44d" : "#e58d88";
export const divisionLabel = (name: string) => name.replace(/\s+Division$/i, "");

/** Normalizes district names and the spelling variants used by the boundary file. */
export const districtKey = (name: string) => {
  const key = name.toLowerCase().replace(/[^a-z]/g, "");
  return ({ sheikhpura: "sheikhupura", vihari: "vehari", dgkhan: "deraghazikhan" } as Record<string, string>)[key] ?? key;
};

export function groupDivisions(districts: DistrictStats[]): DivisionStats[] {
  const byId = new Map<number, DivisionStats>();
  for (const d of districts) {
    const name = divisionLabel(d.division_name);
    const [lat, lng] = DIVISION_ANCHORS[name] ?? [31.1, 72.25];
    const row = byId.get(d.division_id) ?? { id: d.division_id, name, districts: 0, registered: 0, confirmed: 0, pending: 0, inProgress: 0, rejected: 0, surveyors: 0, active: 0, lat, lng };
    row.districts += 1;
    row.registered += d.registered_units;
    row.confirmed += d.confirmed;
    row.pending += d.pending_review;
    row.inProgress += d.in_progress;
    row.rejected += d.rejected;
    row.surveyors += d.surveyors;
    row.active += d.active_surveyors;
    byId.set(d.division_id, row);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function summarize(rows: DivisionStats[]) {
  return rows.reduce((a, d) => ({
    registered: a.registered + d.registered,
    confirmed: a.confirmed + d.confirmed,
    inProgress: a.inProgress + d.inProgress,
    pending: a.pending + d.pending,
  }), { registered: 0, confirmed: 0, inProgress: 0, pending: 0 });
}

export const statusLabels: Record<SurveyStatus, string> = {
  CONFIRMED: "Confirmed",
  PENDING_CONFIRMATION: "Pending review",
  DRAFT: "Draft",
  RETURNED: "Returned",
  REJECTED: "Rejected",
};

export const operationLabels: Record<string, string> = {
  RUNNING: "Running",
  OFF_SEASON: "Off season",
  TEMP_CLOSED: "Temporarily closed",
  PERM_CLOSED: "Permanently closed",
};

/** Calendar date in Pakistan time, as YYYY-MM-DD. */
export function pktDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
