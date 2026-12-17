"use client";

import { MapContainer, TileLayer, CircleMarker, Tooltip } from "react-leaflet";
import type { ComplaintRow, ComplaintStatus } from "@/lib/api";

const PIN_COLOR: Record<ComplaintStatus, string> = { OPEN: "#d64545", IN_PROGRESS: "#e8b44d", RESOLVED: "#12a889", CLOSED: "#7d8b99" };

export default function ComplaintMap({ rows, onSelect }: { rows: ComplaintRow[]; onSelect: (id: string) => void }) {
  const pins = rows.filter(r => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)) && r.lat !== null && r.lng !== null);
  return <div className="complaint-map" style={{ height: 300, width: "100%", marginBottom: 12, borderRadius: 8, overflow: "hidden" }}>
    <MapContainer center={[31.1, 72.25]} zoom={6.3} zoomSnap={0.1} minZoom={5} maxZoom={17} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      {pins.map(r => <CircleMarker key={r.id} center={[Number(r.lat), Number(r.lng)]} radius={7}
        pathOptions={{ fillColor: PIN_COLOR[r.status], fillOpacity: 0.9, color: "#fff", weight: 2 }}
        eventHandlers={{ click: () => onSelect(r.id) }}>
        <Tooltip direction="top" offset={[0, -5]}><strong>{r.complaint_code}</strong> · {r.category.replaceAll("_", " ")} · {r.status.replace("_", " ")}</Tooltip>
      </CircleMarker>)}
    </MapContainer>
  </div>;
}
