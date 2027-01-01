import React, { useEffect, useRef, useState } from "react";
import { signInForConnector } from "./firebase";
import { Btn, Card } from "./deskUi";
import { DESKS } from "./roles";

type Answer = { service?: string; email?: string; owner?: boolean; blocked?: string[]; redirect?: string; error_description?: string };

/** Where Claude or ChatGPT sends a person to approve the connection. */
export default function Connect() {
  const params = useRef(Object.fromEntries(new URLSearchParams(window.location.search))).current;
  const [info, setInfo] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = useRef("");

  const ask = async (extra: { refreshToken?: string; allow?: boolean }) => {
    const res = await fetch("/api/oauth/grant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params, ...extra }) });
    const data = (await res.json().catch(() => ({}))) as Answer;
    if (!res.ok) throw new Error(data.error_description || "The connection could not be checked. Try again.");
    return data;
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") setError(code === "auth/popup-blocked" ? "Your browser blocked the sign-in window. Allow pop-ups for this site and try again." : e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void run(async () => setInfo(await ask({}))); }, []);

  const choose = () => run(async () => {
    const refreshToken = await signInForConnector();
    setInfo(await ask({ refreshToken }));
    token.current = refreshToken;
  });
  const allow = () => run(async () => {
    const { redirect } = await ask({ refreshToken: token.current, allow: true });
    window.location.assign(redirect!);
  });
  const service = info?.service;

  return (
    <div style={{ height: "100%", overflowY: "auto", background: "var(--void)", color: "var(--chrome)", padding: "64px 16px" }}>
      <div style={{ maxWidth: 520, margin: "0 auto" }}>
        <Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start", overflowWrap: "anywhere" }}>
            <h1 style={{ fontSize: 22 }}>{service ? `Connect ${service} to G+ India News` : "Connect to G+ India News"}</h1>
            {!info && !error && <p>Checking the request…</p>}
            {service && !info?.email && <>
              <p>Sign in with your Super Admin account, or with an account that has the position “AI assistant with owner access”.</p>
              <Btn main disabled={busy} onClick={() => void choose()}>{busy ? "Please wait…" : "Choose Google account"}</Btn>
            </>}
            {info?.email && <>
              <p>Account: <strong>{info.email}</strong></p>
              <p>{service} will be able to read the newsroom, write and publish stories, and work on videos, complaints, ads and site settings, {info.owner ? "in your name" : "except what is blocked below"}. It cannot approve payouts, change staff, or publish sensitive stories.</p>
              {info.owner ? <p>This is a Super Admin account, so nothing can be blocked. To be able to block areas, use a separate AI account.</p> : <p>Blocked: {info.blocked?.length ? DESKS.filter((d) => info.blocked!.includes(d.id)).map((d) => d.label).join(", ") : "nothing"}. A Super Admin can change this at any time in Newsroom, Staff.</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn main disabled={busy} onClick={() => void allow()}>{busy ? "Please wait…" : `Allow ${service}`}</Btn>
                <Btn disabled={busy} onClick={() => void choose()}>Use another account</Btn>
                <Btn disabled={busy} onClick={() => window.location.assign("/")}>Cancel</Btn>
              </div>
            </>}
            {error && <p role="alert" style={{ color: "#FF9A9E" }}>{error}</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
