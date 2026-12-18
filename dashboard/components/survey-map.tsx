"use client";

import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, GeoJSON, Tooltip, CircleMarker, useMap } from "react-leaflet";
import type { FeatureCollection } from "geojson";
import type { Layer, Path, LeafletMouseEvent } from "leaflet";
import type { DistrictStats } from "@/lib/api";
import { completion, districtKey, divisionLabel, formatNumber, percent, progressColor, type DivisionStats } from "@/lib/dashboard-data";

function FitView({ division }: { division: DivisionStats | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (division) map.flyTo([division.lat, division.lng], 8, { duration: 0.7 });
    else map.flyTo([31.1, 72.25], 6.3, { duration: 0.7 });
  }, [division, map]);
  return null;
}

type Props = {
  districts: DistrictStats[];
  divisions: DivisionStats[];
  selected: number | null;
  onSelect: (divisionId: number) => void;
  layer: string;
};

export default function SurveyMap({ districts, divisions, selected, onSelect, layer }: Props) {
  const [geo, setGeo] = useState<FeatureCollection | null>(null);
  const [error, setError] = useState("");
  const byKey = useMemo(() => new Map(districts.map(d => [districtKey(d.district_name), d])), [districts]);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/data/pakistan-districts.geojson", { signal: abort.signal })
      .then(r => { if (!r.ok) throw new Error(`Map boundary request failed (${r.status})`); return r.json(); })
      .then((data: FeatureCollection) => setGeo(data))
      .catch((e: Error) => { if (e.name !== "AbortError") { console.error(e); setError("District boundaries could not be loaded. Division markers are still available."); } });
    return () => abort.abort();
  }, []);
  const punjab = useMemo(() => geo && { ...geo, features: geo.features.filter(f => byKey.has(districtKey(String(f.properties?.shapeName ?? "")))) }, [geo, byKey]);
  const dataKey = useMemo(() => districts.map(d => `${d.district_id}:${d.confirmed}:${d.registered_units}`).join(","), [districts]);
  const selectedDivision = divisions.find(d => d.id === selected);
  return <div className="map-canvas">
    {error && <div className="map-error" role="alert">{error}</div>}
    <MapContainer center={[31.1, 72.25]} zoom={6.3} zoomSnap={0.1} minZoom={5} maxZoom={12} scrollWheelZoom={false} attributionControl={true} style={{ height: "100%", width: "100%" }}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" opacity={0.38} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      {punjab && <GeoJSON key={`${selected}-${layer}-${dataKey}`} data={punjab} style={feature => {
        const d = byKey.get(districtKey(String(feature?.properties?.shapeName ?? "")));
        const value = d ? percent(d.confirmed, d.registered_units) : 0;
        return { color: "#fff", weight: 1.2, fillColor: d && d.registered_units > 0 ? progressColor(value) : "#b5c3d0", fillOpacity: selected === null || d?.division_id === selected ? 0.58 : 0.12 };
      }} onEachFeature={(feature, leafletLayer: Layer) => {
        const d = byKey.get(districtKey(String(feature.properties?.shapeName ?? "")));
        if (!d) return;
        leafletLayer.bindTooltip(`${d.district_name} · ${divisionLabel(d.division_name)} division · ${formatNumber(d.confirmed)} / ${formatNumber(d.registered_units)} confirmed`);
        leafletLayer.on({ click: () => onSelect(d.division_id), mouseover: (e: LeafletMouseEvent) => (e.target as Path).setStyle({ weight: 2, color: "#3269a1" }), mouseout: (e: LeafletMouseEvent) => (e.target as Path).setStyle({ weight: 1.2, color: "#fff" }) });
      }} />}
      {divisions.filter(d => selected === null || selected === d.id).map(d => <CircleMarker key={d.id} center={[d.lat, d.lng]} radius={layer === "units" ? 6 + Math.min(d.registered / 300, 14) : 4} pathOptions={{ fillColor: "#123d66", fillOpacity: 0.9, color: "#fff", weight: 2 }} eventHandlers={{ click: () => onSelect(d.id) }}>
        <Tooltip permanent direction="top" offset={[0, -5]} className="division-label"><strong>{d.name}</strong><span>{layer === "units" ? formatNumber(d.registered) : `${completion(d)}%`}</span></Tooltip>
      </CircleMarker>)}
      <FitView division={selectedDivision} />
    </MapContainer>
    <div className="map-north"><span>&#9650;</span>N</div>
    <div className="map-legend"><b>Confirmed % of registered units</b>{[["#e58d88", "< 60%"], ["#e8b44d", "60 - 64%"], ["#4198e4", "65 - 69%"], ["#12a889", "70% +"], ["#b5c3d0", "No units yet"]].map(([color, label]) => <span key={label}><i style={{ background: color }} />{label}</span>)}</div>
    <div className="map-source">District geography: geoBoundaries · Live survey data</div>
  </div>;
}
