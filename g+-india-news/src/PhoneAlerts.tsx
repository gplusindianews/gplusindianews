import React, { useEffect, useState } from "react";
import type { TKey } from "./i18n";
import { needsHomeScreen, pushOn, pushSupported, turnPushOff, turnPushOn } from "./push";

/** The reader's switch for phone notifications. */
export default function PhoneAlerts({ t, stateId, districtId }: { t: (k: TKey) => string; stateId: string; districtId: string }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<TKey | null>(null);
  useEffect(() => void pushOn().then(setOn).catch(() => {}), []);
  if (!pushSupported()) return needsHomeScreen() ? <p style={{ fontSize: 13, padding: "14px 16px" }}>{t("pushIphone")}</p> : null;

  const change = async (next: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      await (next ? turnPushOn({ stateId, districtId }) : turnPushOff());
      setOn(next);
    } catch (e) {
      console.warn(e);
      setNote((e as Error).message === "denied" ? "pushBlocked" : "pushFailed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ padding: "14px 16px" }}>
      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, cursor: "pointer" }}>
        <span>{t("pushAlerts")}</span>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} style={{ width: 22, height: 22, accentColor: "#C8102E" }} />
      </label>
      {note && <p role="alert" style={{ fontSize: 13, marginTop: 6 }}>{t(note)}</p>}
    </div>
  );
}
