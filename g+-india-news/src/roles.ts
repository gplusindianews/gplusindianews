import type { AccountRole } from "./api";

// Job positions on top of the five platform ranks. The rank decides generic
// access; the position decides which desks a person works on. firestore.rules
// enforces the same table — this file only decides what the UI shows.

export type Position =
  | "" | "super_admin" | "owner" | "ai_owner" | "publisher_admin" | "editor_in_chief" | "national_editor" | "state_editor"
  | "bureau_chief" | "reporter" | "video_editor" | "ai_manager" | "compliance_officer" | "ad_manager"
  | "sales_executive" | "finance_manager" | "regional_partner" | "citizen_reporter";

export const POSITIONS: { id: Exclude<Position, "">; label: string; rank: AccountRole; seniorOnly?: boolean; scope?: "state" | "district" }[] = [
  { id: "super_admin", label: "Super Admin", rank: "superadmin", seniorOnly: true },
  { id: "owner", label: "Owner / Executive", rank: "viewer", seniorOnly: true },
  { id: "ai_owner", label: "AI assistant with owner access (Claude / ChatGPT)", rank: "admin", seniorOnly: true },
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
  blocked: DeskId[];
};

// Everything that can be switched off for one person, with what it covers.
export const DESKS = [
  { id: "write", label: "Write stories" },
  { id: "review", label: "Edit and publish Indian stories" },
  { id: "global", label: "Global desk" },
  { id: "videos", label: "Review and publish videos" },
  { id: "compliance", label: "Complaints, audit log, sensitive stories" },
  { id: "staff", label: "Staff, user emails, reporter approvals" },
  { id: "partners", label: "Partners" },
  { id: "ads", label: "Approve ads" },
  { id: "finance", label: "Finance (all invoices, payments, payouts)" },
  { id: "payouts", label: "Approve payouts" },
  { id: "settings", label: "Site settings and Global on/off" },
] as const;
export type DeskId = (typeof DESKS)[number]["id"];
export type Desk = Record<DeskId, boolean> & { publishGlobal: boolean };

export function deskFor({ role, position, blocked }: Pick<Access, "role" | "position" | "blocked">): Desk {
  const top = role === "admin" || role === "superadmin";
  const is = (...list: Position[]) => list.includes(position);
  const open = (id: DeskId) => !blocked.includes(id);
  const money = role === "superadmin" || is("owner", "ai_owner", "finance_manager");
  const review = top || is("editor_in_chief", "national_editor", "state_editor", "bureau_chief");
  return {
    write: open("write") && (review || role === "reporter" || role === "moderator"),
    review: open("review") && review,
    global: open("global") && (top || is("editor_in_chief", "national_editor", "ai_manager")),
    publishGlobal: open("global") && (top || is("editor_in_chief", "national_editor")),
    videos: open("videos") && (top || role === "moderator"),
    compliance: open("compliance") && (top || is("editor_in_chief", "compliance_officer")),
    staff: open("staff") && top,
    partners: open("partners") && (top || (money && open("finance"))),
    ads: open("ads") && (top || money || is("ad_manager", "sales_executive")),
    finance: open("finance") && money,
    payouts: open("finance") && open("payouts") && (role === "superadmin" || is("owner", "ai_owner")),
    settings: open("settings") && top,
  };
}

export const hasAnyDesk = (access: Pick<Access, "role" | "position" | "blocked">) => Object.values(deskFor(access)).some(Boolean);
