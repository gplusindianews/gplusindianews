import React from "react";

// Small building blocks for the dark staff screens.
export const input: React.CSSProperties = { width: "100%", minHeight: 42, padding: "9px 12px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel-2)", color: "var(--chrome)", font: "inherit", fontSize: 14, colorScheme: "dark" };

export function Btn({ main, danger, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { main?: boolean; danger?: boolean }) {
  return <button {...rest} style={{ minHeight: 38, padding: "0 16px", borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: rest.disabled ? "not-allowed" : "pointer", opacity: rest.disabled ? 0.45 : 1, border: `1px solid ${main ? "#C8171E" : danger ? "#7f2a2e" : "var(--line)"}`, background: main ? "#C8171E" : "transparent", color: danger ? "#FF9A9E" : "#E9ECF0", ...rest.style }} />;
}
export const Card = ({ children }: { children: React.ReactNode; key?: React.Key }) => <div style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, padding: 16 }}>{children}</div>;
export const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, color: "var(--chrome-soft)" }}>{label}{children}</label>;

const GOOD = ["published", "approved", "paid", "resolved", "active", "issued"];
const BAD = ["rejected", "withdrawn", "void", "ended", "suspended", "cancelled", "overdue"];
export function Status({ value }: { value: string }) {
  const color = GOOD.includes(value) ? "#4ADE80" : BAD.includes(value) ? "#FF9A9E" : "#FBBF24";
  return <span style={{ fontSize: 12, fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 999, padding: "2px 10px", whiteSpace: "nowrap", height: "fit-content" }}>{value}</span>;
}
