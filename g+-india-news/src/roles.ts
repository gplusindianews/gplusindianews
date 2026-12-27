import type { AccountRole } from "./api";

// Job positions on top of the five platform ranks. The rank decides generic
// access; the position decides which desks a person works on. firestore.rules
// enforces the same table — this file only decides what the UI shows.

export type Position =
  | "" | "super_admin" | "owner" | "publisher_admin" | "editor_in_chief" | "national_editor" | "state_editor"
  | "bureau_chief" | "reporter" | "video_editor" | "ai_manager" | "compliance_officer" | "ad_manager"
  | "sales_executive" | "finance_manager" | "regional_partner" | "citizen_reporter";

export const POSITIONS: { id: Exclude<Position, "">; label: string; rank: AccountRole; seniorOnly?: boolean; scope?: "state" | "district" }[] = [
  { id: "super_admin", label: "Super Admin", rank: "superadmin", seniorOnly: true },
  { id: "owner", label: "Owner / Executive", rank: "viewer", seniorOnly: true },
  { id: "publisher_admin", label: "Publisher Administrator", rank: "admin", seniorOnly: true },
  { id: "editor_in_chief", label: "Editor-in-Chief", rank: "moderator", seniorOnly: true },
  { id: "national_editor", label: "National News Editor", rank: "moderator" },
  { id: "state_editor", label: "State / Regional Editor", rank: "moderator", scope: "state" },
  { id: "bureau_chief", label: "District Bureau Chief", rank: "moderator", scope: "district" },
  { id: "reporter", label: "Reporter", rank: "reporter" },
  { id: "video_editor", label: "Video / Media Editor", rank: "moderator" },
  { id: "ai_manager", label: "AI Newsroom Manager", rank: "viewer" },
  { id: "compliance_officer", label: "Fact-Check / Compliance Officer", rank: "viewer" },
  { id: "ad_manager", label: "Advertising Manager", rank: "viewer" },
  { id: "sales_executive", label: "Sales Executive", rank: "viewer" },
  { id: "finance_manager", label: "Finance Manager", rank: "viewer", seniorOnly: true },
  { id: "regional_partner", label: "Regional Publisher / Partner", rank: "viewer" },
  { id: "citizen_reporter", label: "Verified Citizen Reporter", rank: "reporter" },
];

export type Access = {
  uid: string;
  role: AccountRole;
  position: Position;
  stateScope: string[];
  districtScope: string[];
};

export type Desk = {
  write: boolean; review: boolean; global: boolean; publishGlobal: boolean; compliance: boolean;
  staff: boolean; partners: boolean; ads: boolean; finance: boolean; approvePayouts: boolean; settings: boolean;
};

export function deskFor({ role, position }: Pick<Access, "role" | "position">): Desk {
  const top = role === "admin" || role === "superadmin";
  const is = (...list: Position[]) => list.includes(position);
  const finance = role === "superadmin" || is("owner", "finance_manager");
  return {
    write: top || role === "reporter" || role === "moderator" || is("editor_in_chief", "national_editor", "state_editor", "bureau_chief"),
    review: top || is("editor_in_chief", "national_editor", "state_editor", "bureau_chief"),
    global: top || is("editor_in_chief", "national_editor", "ai_manager"),
    publishGlobal: top || is("editor_in_chief", "national_editor"),
    compliance: top || is("editor_in_chief", "compliance_officer"),
    staff: top,
    partners: top || finance,
    ads: top || finance || is("ad_manager", "sales_executive"),
    finance,
    approvePayouts: role === "superadmin" || is("owner"),
    settings: top,
  };
}

export const hasAnyDesk = (access: Pick<Access, "role" | "position">) => Object.values(deskFor(access)).some(Boolean);
