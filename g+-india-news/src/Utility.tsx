import React from "react";

const BRAND = "#E01B22";
const INK = "#111418";
const INK_SOFT = "#6B7280";
const LINE = "#E7E9EC";
const PANEL = "#FFFFFF";
const WASH = "#F6F7F9";

export type UtilityKey =
  | "horoscope"
  | "gold"
  | "fuel"
  | "weather"
  | "panchang"
  | "jobs"
  | "mandi"
  | "bijli"
  | "commodities"
  | "schemes";

export const UTILITY_SERVICES: { key: UtilityKey; label: string; emoji: string; bg: string }[] = [
  { key: "horoscope", label: "Horoscope", emoji: "🔮", bg: "#1F2937" },
  { key: "panchang", label: "Panchang", emoji: "📜", bg: "#B45309" },
  { key: "gold", label: "Gold", emoji: "🥇", bg: "#CA8A04" },
  { key: "fuel", label: "Fuel", emoji: "⛽", bg: "#16A34A" },
  { key: "weather", label: "Weather", emoji: "⛅", bg: "#0EA5E9" },
  { key: "mandi", label: "Mandi", emoji: "🌾", bg: "#65A30D" },
  { key: "jobs", label: "Jobs", emoji: "💼", bg: "#DC2626" },
  { key: "bijli", label: "Electricity", emoji: "⚡", bg: "#EAB308" },
  { key: "schemes", label: "Schemes", emoji: "🏛️", bg: "#0F7B5A" },
];

const TITLES: Record<UtilityKey, string> = {
  horoscope: "Daily Horoscope",
  gold: "Gold & Silver Rates",
  fuel: "Fuel Prices",
  weather: "Weather",
  panchang: "Today's Panchang",
  jobs: "Jobs Near You",
  mandi: "Mandi Prices",
  bijli: "Electricity",
  commodities: "Commodities",
  schemes: "Government Schemes",
};

export default function UtilityView({
  service,
  district,
  onBack,
}: {
  service: UtilityKey;
  district: string;
  onBack: () => void;
}) {
  const selected = UTILITY_SERVICES.find((item) => item.key === service);

  return (
    <div style={{ minHeight: "100%", background: WASH }}>
      <div style={{ maxWidth: "900px", margin: "0 auto", padding: "20px" }}>
        <button
          onClick={onBack}
          style={{ display: "flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: BRAND, fontWeight: 700, fontSize: "14px", cursor: "pointer", marginBottom: "12px" }}
        >
          ‹ Back to news
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
          <span style={{ fontSize: "26px" }}>{selected?.emoji ?? "🗂️"}</span>
          <h1 style={{ fontSize: "24px", fontWeight: 800, color: INK }}>{TITLES[service]}</h1>
        </div>
        <p style={{ fontSize: "13px", color: INK_SOFT, marginBottom: "18px" }}>📍 {district}</p>
        <div style={{ background: PANEL, border: `1px dashed ${LINE}`, borderRadius: "12px", padding: "42px 24px", textAlign: "center" }}>
          <h2 style={{ fontSize: "18px", fontWeight: 700, color: INK }}>No verified information available yet</h2>
          <p style={{ fontSize: "14px", color: INK_SOFT, marginTop: "8px" }}>
            This section will show real updates when a live data source is connected.
          </p>
        </div>
      </div>
    </div>
  );
}
