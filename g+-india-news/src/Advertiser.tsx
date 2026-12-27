import React, { useEffect, useState } from "react";
import { onAuthChange } from "./api";
import { Row, myBookings, requestBooking, setBooking } from "./newsroomData";
import { STATES, districtsOf } from "./places";
import { Btn, Card, Field, Status, input } from "./deskUi";

// Advertisers send a booking request; the ads desk reviews it, and only an
// approved booking becomes a live, labelled ad. No wallet or online payment:
// finance raises an invoice for approved bookings.

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const EMPTY = () => ({ name: "", headline: "", url: "", imageUrl: "", cta: "Learn more", dailyBudget: 500, stateId: "", districtId: "", start: today(), end: inDays(30) });

export default function Advertiser({ onSignIn }: { onSignIn: () => void }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const set = (patch: Partial<ReturnType<typeof EMPTY>>) => setForm((f) => ({ ...f, ...patch }));

  const refresh = () => myBookings().then(setRows).catch(() => setNote("Could not load your bookings."));
  useEffect(() => onAuthChange((user) => {
    setSignedIn(Boolean(user));
    if (user) void refresh();
  }), []);

  const problem =
    form.name.trim().length < 2 ? "Enter your business name."
    : form.headline.trim().length < 5 ? "Enter an ad headline."
    : !/^https:\/\/\S+\.\S+/.test(form.url) ? "The link must start with https://"
    : form.imageUrl && !/^https:\/\//.test(form.imageUrl) ? "The image link must start with https://"
    : !(form.dailyBudget >= 100) ? "The minimum daily budget is ₹100."
    : form.end < form.start ? "The end date is before the start date." : "";

  const submit = async () => {
    setBusy(true);
    try {
      await requestBooking({ ...form, dailyBudget: Math.round(form.dailyBudget) });
      setForm(EMPTY());
      setNote("Request sent. The ads desk will review it.");
      await refresh();
    } catch (e) {
      console.warn("Booking request failed", e);
      setNote("Could not send the request. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", background: "var(--void)", color: "var(--chrome)", padding: "64px 16px 48px" }}>
      <div style={{ maxWidth: 720, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <h1 style={{ fontSize: 26, fontWeight: 800 }}>Advertise with G+ India News</h1>
        <p style={{ color: "var(--chrome-soft)" }}>Reach readers in one district, one state or all of India. Every ad is reviewed first and carries a SPONSORED label.</p>
        {signedIn === false && <Card><p style={{ marginBottom: 12 }}>Sign in to send a booking request and follow its status.</p><Btn main onClick={onSignIn}>Sign in</Btn></Card>}
        {signedIn && (
          <Card>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
              <Field label="Business name"><input style={input} maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Ad headline"><input style={input} maxLength={90} value={form.headline} onChange={(e) => set({ headline: e.target.value })} /></Field>
              <Field label="Link (https)"><input style={input} type="url" value={form.url} onChange={(e) => set({ url: e.target.value })} /></Field>
              <Field label="Image link (optional)"><input style={input} type="url" value={form.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} /></Field>
              <Field label="Button text"><input style={input} maxLength={24} value={form.cta} onChange={(e) => set({ cta: e.target.value })} /></Field>
              <Field label="Daily budget (₹)"><input style={input} type="number" min={100} value={form.dailyBudget} onChange={(e) => set({ dailyBudget: Number(e.target.value) })} /></Field>
              <Field label="State"><select style={input} value={form.stateId} onChange={(e) => set({ stateId: e.target.value, districtId: "" })}><option value="">All India</option>{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <Field label="District"><select style={input} disabled={!form.stateId} value={form.districtId} onChange={(e) => set({ districtId: e.target.value })}><option value="">Whole state</option>{districtsOf(form.stateId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label="Start"><input style={input} type="date" min={today()} value={form.start} onChange={(e) => set({ start: e.target.value })} /></Field>
              <Field label="End"><input style={input} type="date" min={form.start} value={form.end} onChange={(e) => set({ end: e.target.value })} /></Field>
            </div>
            <p style={{ fontSize: 13, color: "var(--chrome-soft)", margin: "14px 0 10px" }}>{problem || "Ready to send. Nothing is charged now."}</p>
            <Btn main disabled={busy || Boolean(problem)} onClick={() => void submit()}>Send booking request</Btn>
          </Card>
        )}
        {note && <p role="status">{note}</p>}
        {rows.map((r) => (
          <Card key={r.id}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><strong>{r.headline}</strong><Status value={r.status} /></div>
            <p style={{ fontSize: 13, color: "var(--chrome-soft)", margin: "6px 0 10px" }}>₹{r.dailyBudget}/day · {r.start} to {r.end}</p>
            {r.status === "requested" && <Btn onClick={() => void setBooking(r.id, "cancelled").then(refresh)}>Cancel request</Btn>}
          </Card>
        ))}
      </div>
    </div>
  );
}
