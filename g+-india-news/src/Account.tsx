import React, { useEffect, useState } from "react";
import { DEFAULT_TENANT, deleteAccount, getCurrentUserRole, onAuthChange, platform, signOutUser, type AccountRole, type FollowedCreator, type User } from "./api";
import { Btn, Card, Field, Status, input } from "./deskUi";
import { loadAccess } from "./newsroomData";
import { POSITIONS, deskFor, hasAnyDesk, type Access } from "./roles";
import { STATES, districtName, districtsOf } from "./places";
import { usePrefs } from "./prefs";

const soft: React.CSSProperties = { fontSize: 13, color: "var(--chrome-soft)" };
const LABEL: Record<AccountRole, string> = { viewer: "Reader", reporter: "Reporter", moderator: "Moderator", admin: "Admin", superadmin: "Super Admin" };
type Reports = Awaited<ReturnType<typeof platform.listCreatorVideos>>;

export default function Account({ onNavigate }: { onNavigate: (screen: "C" | "D" | "F") => void }) {
  const prefs = usePrefs();
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AccountRole>("viewer");
  const [access, setAccess] = useState<Access | null>(null);
  const [reports, setReports] = useState<Reports>([]);
  const [following, setFollowing] = useState<FollowedCreator[]>([]);
  const [name, setName] = useState("");
  const [apply, setApply] = useState({ stateId: prefs.stateId, districtId: prefs.districtId });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => onAuthChange((next) => {
    setUser(next);
    if (!next) return;
    setName(next.displayName ?? "");
    void platform.getProfile().then((p) => p?.displayName && setName(p.displayName));
    void getCurrentUserRole().then(setRole);
    void loadAccess().then(setAccess);
    void platform.listFollowing().then(setFollowing).catch(() => {});
    void platform.listCreatorVideos(next.uid).then(setReports).catch(() => setNote("Could not load your reports."));
  }), []);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      setNote(done);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  const staff = role !== "viewer" || (access && hasAnyDesk(access));
  const position = POSITIONS.find((p) => p.id === access?.position)?.label ?? LABEL[role];
  const count = (status: string) => reports.filter((r) => r.status === status).length;

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "62px 16px 32px", color: "var(--chrome)", display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 style={{ fontSize: 24, fontWeight: 800 }}>Account</h1>
      <Card>
        <strong style={{ fontSize: 18 }}>{name || user?.email || "Your account"}</strong>
        <p style={soft}>{user?.email}</p>
        <p style={soft}>{position}</p>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input aria-label="Display name" style={input} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          <Btn disabled={busy || name.trim().length < 2} onClick={() => void run(() => platform.updateProfile({ displayName: name.trim() }), "Name saved.")}>Save</Btn>
        </div>
      </Card>

      {note && <p role="status" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px" }}>{note}</p>}

      {staff && (
        <Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Btn main onClick={() => onNavigate("F")}>Open newsroom</Btn>
            {access && deskFor(access).videos && <Btn onClick={() => onNavigate("C")}>Video review queue</Btn>}
            {access && (deskFor(access).staff || deskFor(access).settings) && ["admin", "superadmin"].includes(role) && <Btn onClick={() => onNavigate("D")}>Admin console</Btn>}
          </div>
        </Card>
      )}

      {role === "viewer" && !staff && (
        <Card>
          <strong>Become a reporter</strong>
          <p style={{ ...soft, margin: "6px 0 12px" }}>Choose your district. An administrator reviews each application, and every report is checked before it goes live.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Field label="State"><select style={input} value={apply.stateId} onChange={(e) => setApply({ stateId: e.target.value, districtId: "" })}><option value="">Choose</option>{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="District"><select style={input} disabled={!apply.stateId} value={apply.districtId} onChange={(e) => setApply({ ...apply, districtId: e.target.value })}><option value="">Choose</option>{districtsOf(apply.stateId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Btn main disabled={busy || !apply.districtId} onClick={() => void run(async () => {
              try {
                await platform.requestReporter(DEFAULT_TENANT, apply.districtId);
              } catch (e) {
                // The rules allow one application per person, created once.
                throw (e as { code?: string }).code === "permission-denied" ? new Error("You have already applied. An administrator will review it.") : e;
              }
            }, "Application sent.")}>Apply to report</Btn>
          </div>
        </Card>
      )}

      {(reports.length > 0 || role === "reporter") && (
        <Card>
          <strong>Your video reports</strong>
          <p style={soft}>{count("published")} published · {count("pending")} in review · {count("rejected")} rejected</p>
          {reports.map((r) => (
            <div key={r.id} style={{ borderTop: "1px solid var(--line)", marginTop: 10, paddingTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span>{r.headline}</span><Status value={r.status} /></div>
              <p style={soft}>{districtName(r.district)}{r.reason ? ` · ${r.reason}` : ""}</p>
            </div>
          ))}
        </Card>
      )}

      {following.length > 0 && (
        <Card>
          <strong>Following</strong>
          {following.map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
              <span>{p.name}</span>
              <Btn onClick={() => void run(async () => { await platform.unfollow(p.id); setFollowing((l) => l.filter((x) => x.id !== p.id)); }, "Unfollowed.")}>Unfollow</Btn>
            </div>
          ))}
        </Card>
      )}

      <Btn onClick={() => void signOutUser().then(() => window.location.assign("/"))}>Sign out</Btn>
      {!confirming ? <Btn danger onClick={() => setConfirming(true)}>Delete account</Btn> : (
        <Card>
          <p style={{ marginBottom: 12 }}>This removes your sign-in for good. Reports and comments you already posted stay until our staff remove them: ask through Complaints & feedback.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn danger disabled={busy} onClick={() => void run(async () => { await deleteAccount(); window.location.assign("/"); }, "")}>Delete my account</Btn>
            <Btn onClick={() => setConfirming(false)}>Keep it</Btn>
          </div>
        </Card>
      )}
    </div>
  );
}
