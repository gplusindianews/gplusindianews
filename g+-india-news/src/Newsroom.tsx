import React, { useCallback, useEffect, useMemo, useState } from "react";
import { platform, DEFAULT_TENANT, onAuthChange, type AccountRole } from "./api";
import { Btn, Card, Field, Status, input } from "./deskUi";
import { hostOf, isSensitive, riskClass } from "./policy";
import { STATES, districtName, districtsOf, stateName } from "./places";
import { Access, DESKS, Desk, DeskId, POSITIONS, Position, deskFor } from "./roles";
import * as news from "./newsroomData";
import { uploadPhoto } from "./photo";
import { sendToPhones } from "./push";
import type { Lead, Row, SiteSettings, Story, StoryInput, StoryStatus } from "./newsroomData";

const soft: React.CSSProperties = { fontSize: 13, color: "var(--chrome-soft)" };
const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 };
const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" };
const col: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 14 };
const alertBox: React.CSSProperties = { padding: "10px 14px", borderRadius: 8, border: "1px solid #FF9A9E", color: "#FF9A9E" };
const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (v: unknown) => { const n = news.ms(v); return n ? new Date(n).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : ""; };

type Ctx = { access: Access; desk: Desk; run: (work: () => Promise<unknown>, done: string) => Promise<boolean>; busy: boolean };

/** Loads rows and exposes a reload; a refused read shows as an error, never as "empty". */
function useRows<T>(load: () => Promise<T[]>, deps: unknown[]) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => load().then((r) => { setRows(r); setError(""); }).catch((e) => { console.warn(e); setError("Could not load this list."); }), deps);
  useEffect(() => void reload(), [reload]);
  return { rows, reload, state: error ? <p role="alert" style={{ color: "#FF9A9E" }}>{error}</p> : rows === null ? <p style={soft}>Loading…</p> : rows.length === 0 ? <p style={soft}>Nothing here yet.</p> : null };
}

// ---- Story editor ----

const toInput = (s: Story): StoryInput => {
  const out = {} as Record<string, unknown>;
  for (const key of Object.keys(news.EMPTY_STORY) as (keyof StoryInput)[]) out[key] = s[key];
  return out as StoryInput;
};
const localTime = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Why this person cannot put this text live now; "" when they can. */
function publishBlock(s: StoryInput, authorId: string, { access, desk }: Ctx): string {
  const sensitive = isSensitive(s.title, s.summary);
  return s.title.length < 5 ? "The headline needs at least 5 characters."
    : s.summary.length < 40 ? "To publish, write a summary of at least 40 characters."
    : s.kind === "global" && s.sources.length === 0 ? "Global stories need at least one source link."
    : s.kind !== "global" && !s.body ? "To publish, write the story text."
    : sensitive && authorId === access.uid ? "Sensitive subject: someone other than the author must publish it."
    : sensitive && !desk.compliance ? "Sensitive subject: only the Editor-in-Chief or an admin can publish it." : "";
}

/** Upload a photo, or paste a link to one. */
function PhotoField({ url, onChange, ctx: { run, busy } }: { url: string; onChange: (url: string) => void; ctx: Ctx }) {
  const pick = (file?: File) => file && void run(async () => onChange(await uploadPhoto(file)), "Photo added. Save the story to keep it.");
  return (
    <div style={{ ...col, gap: 8 }}>
      <Field label="Photo (only photos you may use)"><input style={input} type="file" accept="image/*" disabled={Boolean(busy)} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></Field>
      <Field label="or a photo link"><input style={input} type="url" value={url} onChange={(e) => onChange(e.target.value.trim())} /></Field>
      {/^https:\/\//.test(url) && <div style={row}><img src={url} alt="Story photo" style={{ height: 90, borderRadius: 8 }} /><Btn onClick={() => onChange("")}>Remove photo</Btn></div>}
    </div>
  );
}

function Editor({ ctx, story, start, newId, onDone }: { ctx: Ctx; story: Story | null; start: StoryInput; newId?: string; onDone: (saved: boolean) => void }) {
  const { access, desk, run, busy } = ctx;
  const [form, setForm] = useState<StoryInput>(story ? toInput(story) : start);
  const [sources, setSources] = useState((story ?? start).sources.map((s) => s.url).join("\n"));
  const [correction, setCorrection] = useState("");
  const [deskNote, setDeskNote] = useState(story?.deskNote ?? "");
  const [publishAt, setPublishAt] = useState("");
  const set = (patch: Partial<StoryInput>) => setForm((f) => ({ ...f, ...patch }));

  const isGlobal = form.kind === "global";
  const mayReview = isGlobal ? desk.publishGlobal : desk.review;
  const live = story?.status === "published";
  // "pib.gov.in/x" is a link too; people rarely type the https part.
  const sourceUrls = sources.split("\n").map((s) => s.trim()).filter(Boolean).map((s) => (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) ? `https://${s}` : s));
  const data: StoryInput = { ...form, title: form.title.trim(), summary: form.summary.trim(), body: form.body.trim(), sources: sourceUrls.map((url) => ({ name: hostOf(url), url })), ...(isGlobal ? { language: "en" as const, stateId: "", districtId: "" } : {}) };
  const sensitive = isSensitive(data.title, data.summary);
  const textChanged = Boolean(live && story && (data.title !== story.title || data.summary !== story.summary || data.body !== story.body));

  const problem =
    data.title.length < 5 ? "The headline needs at least 5 characters."
    : sourceUrls.some((u) => !hostOf(u)) ? "Source links: each line must be a web link such as https://pib.gov.in. Leave the box empty if you have none."
    : sourceUrls.some((u) => riskClass(data.title, "", u) === "blocked") ? "Link the original publisher, not an aggregator such as Google News."
    : data.imageUrl && !/^https:\/\//.test(data.imageUrl) ? "The image link must start with https://" : "";
  const publishProblem = problem
    || publishBlock(data, story?.authorId ?? access.uid, ctx)
    || (textChanged && correction.trim().length < 5 ? "Readers must see a correction note when a live story changes." : "");

  // The buttons stay clickable so that a click always says what is missing.
  const [stopped, setStopped] = useState(false);
  const send = async (status: StoryStatus, done: string) => {
    const missing = status === "published" ? publishProblem : problem;
    setStopped(Boolean(missing));
    if (missing) return;
    const at = publishAt ? new Date(publishAt).getTime() : undefined;
    const ok = await run(async () => {
      if (!story) return news.createStory(data, status as "draft" | "review", newId);
      await news.updateStory(story, data, status, { publishAt: at, correction: textChanged ? correction.trim() : undefined, ...(mayReview ? { deskNote: deskNote.trim() } : {}) });
    }, done);
    if (ok) onDone(true);
  };
  const ownOpen = !story || (["draft", "review", "changes"].includes(story.status) && (story.authorId === access.uid || (isGlobal && desk.global)));

  return (
    <Card>
      <div style={col}>
        <div style={{ ...row, justifyContent: "space-between" }}>
          <h2 style={{ fontSize: 19 }}>{story ? "Edit story" : isGlobal ? "New global story" : "New story"}</h2>
          <Btn onClick={() => onDone(false)}>Close</Btn>
        </div>
        {story?.deskNote && !mayReview && <p style={{ borderLeft: "3px solid #FBBF24", paddingLeft: 10 }}>Editor's note: {story.deskNote}</p>}
        <Field label="Headline"><input style={input} maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label={`Summary, in your own words (${data.summary.length}/600)`}><textarea style={input} rows={3} maxLength={600} value={form.summary} onChange={(e) => set({ summary: e.target.value })} /></Field>
        <Field label="Story text (leave a line between paragraphs)"><textarea style={input} rows={9} maxLength={40000} value={form.body} onChange={(e) => set({ body: e.target.value })} /></Field>
        <div style={grid}>
          {!isGlobal && <Field label="Section"><select style={input} value={form.kind} disabled={Boolean(story)} onChange={(e) => set({ kind: e.target.value as StoryInput["kind"] })}><option value="local">Local</option><option value="national">National</option></select></Field>}
          {!isGlobal && <Field label="Language"><select style={input} value={form.language} onChange={(e) => set({ language: e.target.value as StoryInput["language"] })}><option value="en">English</option><option value="hi">Hindi</option><option value="bn">Bengali</option></select></Field>}
          <Field label="Category"><select style={input} value={form.category} onChange={(e) => set({ category: e.target.value })}>{news.STORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          {isGlobal ? <>
            <Field label="Region"><select style={input} value={form.continent} onChange={(e) => set({ continent: e.target.value })}>{news.CONTINENTS.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Country the story is about"><input style={input} maxLength={60} value={form.country} onChange={(e) => set({ country: e.target.value })} /></Field>
          </> : <>
            <Field label="State"><select style={input} value={form.stateId} onChange={(e) => set({ stateId: e.target.value, districtId: "" })}><option value="">All India</option>{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="District"><select style={input} disabled={!form.stateId} value={form.districtId} onChange={(e) => set({ districtId: e.target.value })}><option value="">Whole state</option>{districtsOf(form.stateId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          </>}
          <Field label="Fact-check verdict"><select style={input} value={form.verdict} onChange={(e) => set({ verdict: e.target.value })}>{news.VERDICTS.map((v) => <option key={v} value={v}>{v || "Not a fact check"}</option>)}</select></Field>
          <PhotoField url={form.imageUrl} onChange={(imageUrl) => set({ imageUrl })} ctx={ctx} />
          {!isGlobal && <Field label="Language group (same code on each translation)"><input style={input} maxLength={60} value={form.group} onChange={(e) => set({ group: e.target.value.trim() })} /></Field>}
        </div>
        <Field label="Source links, one per line"><textarea style={input} rows={3} value={sources} onChange={(e) => setSources(e.target.value)} /></Field>
        <div style={row}>
          <label style={row}><input type="checkbox" checked={form.aiAssisted} onChange={(e) => set({ aiAssisted: e.target.checked })} /> AI-assisted (labelled for readers)</label>
          {mayReview && <label style={row}><input type="checkbox" checked={form.breaking} onChange={(e) => set({ breaking: e.target.checked })} /> Breaking</label>}
          {mayReview && <label style={row}><input type="checkbox" checked={form.featured} onChange={(e) => set({ featured: e.target.checked })} /> Top story</label>}
        </div>
        {sensitive && <p style={{ borderLeft: "3px solid #FBBF24", paddingLeft: 10 }}>Sensitive subject: a second person with Editor-in-Chief or admin rights must publish this.</p>}
        {textChanged && <Field label="Correction note, shown to readers"><input style={input} value={correction} onChange={(e) => setCorrection(e.target.value)} /></Field>}
        {mayReview && story && !live && <div style={grid}>
          <Field label="Publish later (optional)"><input style={input} type="datetime-local" min={localTime(Date.now())} value={publishAt} onChange={(e) => setPublishAt(e.target.value)} /></Field>
          <Field label="Note to the author"><input style={input} maxLength={400} value={deskNote} onChange={(e) => setDeskNote(e.target.value)} /></Field>
        </div>}
        {problem && <p role={stopped ? "alert" : undefined} style={stopped ? alertBox : soft}>{problem}</p>}
        <div style={row}>
          {ownOpen && <Btn disabled={busy} onClick={() => void send("draft", "Draft saved.")}>Save draft</Btn>}
          {ownOpen && <Btn main={!mayReview || !story} disabled={busy} onClick={() => void send("review", mayReview && !sensitive ? "Sent for review. To put it live, open it below and press Publish." : "Sent for review.")}>{busy ? "Saving…" : "Send for review"}</Btn>}
          {mayReview && story && <>
            <Btn main disabled={busy} onClick={() => void send("published", publishAt ? "Scheduled." : live ? "Updated." : "Published.")}>{live ? "Update live story" : publishAt ? "Schedule" : "Publish"}</Btn>
            {story.status === "review" && <Btn disabled={busy || !deskNote.trim()} title="Write a note first" onClick={() => void send("changes", "Returned to the author.")}>Ask for changes</Btn>}
            {story.status === "review" && <Btn danger disabled={busy} onClick={() => void send("rejected", "Rejected.")}>Reject</Btn>}
          </>}
        </div>
        {mayReview && story && !problem && publishProblem && <p role={stopped ? "alert" : undefined} style={stopped ? alertBox : soft}>{publishProblem}</p>}
      </div>
    </Card>
  );
}

const TABS: { id: string; label: string; match: (s: Story) => boolean }[] = [
  { id: "review", label: "To review", match: (s) => s.status === "review" },
  { id: "draft", label: "Drafts & changes", match: (s) => s.status === "draft" || s.status === "changes" },
  { id: "scheduled", label: "Scheduled", match: (s) => s.status === "published" && (s.publishAt ?? 0) > Date.now() },
  { id: "published", label: "Published", match: (s) => s.status === "published" && (s.publishAt ?? 0) <= Date.now() },
  { id: "closed", label: "Rejected & withdrawn", match: (s) => s.status === "rejected" || s.status === "withdrawn" },
];

function StoryDesk({ ctx, stories, reload, global }: { ctx: Ctx; stories: Story[]; reload: () => void; global?: boolean }) {
  const { access, desk, run, busy } = ctx;
  const mine = stories.filter((s) => (s.kind === "global") === Boolean(global));
  const mayReview = global ? desk.publishGlobal : desk.review;
  const [tab, setTab] = useState(mayReview ? "review" : "draft");
  const [editing, setEditing] = useState<{ story: Story | null; start: StoryInput; id?: string } | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [topic, setTopic] = useState("(diplomacy OR economy)");
  const [link, setLink] = useState({ url: "", title: "" });
  const [picked, setPicked] = useState<string[]>([]);
  const [failed, setFailed] = useState<Record<string, string>>({});

  if (editing) return <Editor ctx={ctx} story={editing.story} start={editing.start} newId={editing.id} onDone={(saved) => { setEditing(null); if (saved) reload(); }} />;
  const shown = mine.filter(TABS.find((x) => x.id === tab)!.match);
  const bulk = mayReview && tab === "review";
  const ready = bulk ? shown.filter((s) => !publishBlock(s, s.authorId, ctx)) : [];
  const chosen = ready.filter((s) => picked.includes(s.id));
  const publishChosen = async () => {
    if (!window.confirm(`Publish ${chosen.length} ${chosen.length === 1 ? "story" : "stories"} now? Readers will see:\n\n${chosen.map((s) => `• ${s.title}`).join("\n")}`)) return;
    const errors: Record<string, string> = {};
    // One at a time: each story is its own commit, so one refusal does not stop the rest.
    await run(async () => {
      for (const s of chosen) {
        try {
          await news.updateStory(s, {}, "published");
        } catch (e) {
          console.warn(e);
          errors[s.id] = (e as { code?: string }).code === "permission-denied"
            ? `Not published. ${global ? "Check that global stories are switched on in Settings, or" : "Someone may have changed it first:"} reload and try again.`
            : "Not published. Try again.";
        }
      }
      const bad = Object.keys(errors).length;
      if (bad) throw new Error(`${chosen.length - bad} published, ${bad} not published. The reason is under each story.`);
    }, `${chosen.length} published.`);
    setFailed(errors);
    setPicked(Object.keys(errors));
    reload();
  };
  const alertPhones = (s: Story) => {
    if (!window.confirm(`Send "${s.title}" to readers' phones? This can be done once and cannot be undone.`)) return;
    void run(async () => {
      const { sent, failed } = await sendToPhones(s.id);
      if (!sent) throw new Error(failed ? "No phone could be reached." : "No reader in this area has switched on phone notifications yet.");
    }, "Sent to readers' phones.");
  };
  const linkRisk = link.url ? riskClass(link.title, "", link.url) : null;

  return (
    <div style={col}>
      {global ? (
        <Card>
          <div style={col}>
            <p style={soft}>Finds recent English headlines and links through GDELT. No article text is copied: write the summary yourself from the source, then send it for review.</p>
            <div style={row}>
              <select aria-label="Topic" style={{ ...input, width: 220 }} value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="(diplomacy OR economy)">World & economy</option><option value="(climate OR environment)">Climate</option><option value="(technology OR science)">Science & technology</option><option value="(health OR vaccine)">Health</option><option value="(football OR cricket OR olympics)">Sports</option>
              </select>
              <Btn main disabled={busy} onClick={() => void run(async () => setLeads(await news.findLeads(topic, stories)), "Headlines loaded.")}>Find headlines</Btn>
            </div>
            <div style={grid}>
              <Field label="Or add a source link yourself"><input style={input} type="url" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} /></Field>
              <Field label="Its headline"><input style={input} maxLength={200} value={link.title} onChange={(e) => setLink({ ...link, title: e.target.value })} /></Field>
            </div>
            <div style={row}>
              <Btn disabled={busy || link.title.trim().length < 5 || linkRisk === "blocked" || !linkRisk} onClick={() => void run(async () => {
                const [lead] = await news.toLeads([link], stories);
                if (!lead) throw new Error("This story is already on the desk.");
                setEditing({ story: null, start: news.leadToStory(lead), id: lead.id });
              }, "")}>Start story</Btn>
              {linkRisk === "blocked" && <span style={soft}>Use the original publisher's link.</span>}
            </div>
            {leads?.length === 0 && <p style={soft}>No new headlines: everything found is already on the desk.</p>}
            {leads?.map((l) => (
              <div key={l.id} style={{ ...row, justifyContent: "space-between", borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <span style={{ flex: "1 1 260px" }}><a href={l.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--chrome)" }}>{l.title}</a><br /><span style={soft}>{l.domain} · {{ A: "Class A: trusted source", B: "Class B: normal review", C: "Class C: sensitive, second person needed" }[l.risk]}</span></span>
                <Btn onClick={() => setEditing({ story: null, start: news.leadToStory(l), id: l.id })}>Start story</Btn>
              </div>
            ))}
          </div>
        </Card>
      ) : <div><Btn main onClick={() => setEditing({ story: null, start: { ...news.EMPTY_STORY, stateId: access.stateScope[0] ?? "" } })}>+ New story</Btn></div>}
      <div style={row}>{TABS.map((x) => <Btn key={x.id} main={tab === x.id} onClick={() => setTab(x.id)}>{x.label} ({mine.filter(x.match).length})</Btn>)}</div>
      {bulk && ready.length > 0 && <div style={row}>
        <Btn disabled={busy} onClick={() => setPicked(chosen.length === ready.length ? [] : ready.map((s) => s.id))}>{chosen.length === ready.length ? "Clear selection" : `Select all ready (${ready.length})`}</Btn>
        <Btn main disabled={busy || chosen.length === 0} onClick={() => void publishChosen()}>{busy ? "Please wait…" : `Publish selected (${chosen.length})`}</Btn>
        <span style={soft}>Read each story before you publish it.</span>
      </div>}
      {shown.length === 0 && <p style={soft}>Nothing here.</p>}
      {shown.map((s) => (
        <Card key={s.id}>
          <div style={{ ...row, justifyContent: "space-between" }}>
            {bulk && <input type="checkbox" aria-label={`Select ${s.title}`} style={{ width: 22, height: 22, flex: "none" }} disabled={busy || !ready.includes(s)} checked={chosen.includes(s)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((id) => id !== s.id)))} />}
            <div style={{ flex: "1 1 260px" }}>
              <strong lang={s.language}>{s.title}</strong>
              <p style={soft}>{[s.authorName, s.kind === "global" ? s.country || s.continent : s.districtId ? districtName(s.districtId) : stateName(s.stateId) || "All India", s.category, s.publishAt ? `live from ${time(s.publishAt)}` : `v${s.revision}`].join(" · ")}</p>
              {bulk && !ready.includes(s) ? <p style={{ ...soft, color: "#FBBF24" }}>{publishBlock(s, s.authorId, ctx)}</p>
                : isSensitive(s.title, s.summary) && <p style={{ ...soft, color: "#FBBF24" }}>Sensitive: second person needed</p>}
              {bulk && failed[s.id] && <p style={{ ...soft, color: "#FF9A9E" }}>{failed[s.id]}</p>}
            </div>
            <Status value={s.status} />
            <Btn onClick={() => setEditing({ story: s, start: news.EMPTY_STORY })}>Open</Btn>
            {tab === "published" && desk.compliance && <Btn disabled={busy} onClick={() => alertPhones(s)}>Send to phones</Btn>}
            {mayReview && s.status === "published" && <Btn danger disabled={busy} onClick={() => { if (window.confirm(`Withdraw "${s.title}"? Readers will no longer see it.`)) void run(() => news.updateStory(s, {}, "withdrawn"), "Withdrawn.").then(reload); }}>Withdraw</Btn>}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ---- Video report ----

function VideoReport({ ctx }: { ctx: Ctx }) {
  const blank = { headline: "", playbackUrl: "", thumbnailUrl: "", category: "Civic", stateId: "", districtId: "" };
  const [f, setF] = useState(blank);
  const direct = ["admin", "superadmin"].includes(ctx.access.role) && ctx.desk.videos;
  const ok = f.headline.trim().length >= 5 && f.districtId && /^https:\/\/.+\.(m3u8|mp4)(\?.*)?$/i.test(f.playbackUrl) && (!f.thumbnailUrl || /^https:\/\//.test(f.thumbnailUrl));
  return (
    <Card>
      <div style={col}>
        <p style={soft}>Paste the HLS (.m3u8) or MP4 link from your video host. {direct ? "It goes live at once." : "A moderator reviews it before it goes live."}</p>
        <Field label="Headline"><input style={input} maxLength={160} value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} /></Field>
        <div style={grid}>
          <Field label="Video link"><input style={input} type="url" value={f.playbackUrl} onChange={(e) => setF({ ...f, playbackUrl: e.target.value.trim() })} /></Field>
          <Field label="Thumbnail link (optional)"><input style={input} type="url" value={f.thumbnailUrl} onChange={(e) => setF({ ...f, thumbnailUrl: e.target.value.trim() })} /></Field>
          <Field label="Category"><select style={input} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{news.STORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="State"><select style={input} value={f.stateId} onChange={(e) => setF({ ...f, stateId: e.target.value, districtId: "" })}><option value="">Choose</option>{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="District"><select style={input} disabled={!f.stateId} value={f.districtId} onChange={(e) => setF({ ...f, districtId: e.target.value })}><option value="">Choose</option>{districtsOf(f.stateId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        </div>
        <div><Btn main disabled={!ok || ctx.busy} onClick={() => void ctx.run(() => platform.postNews({ headline: f.headline.trim(), districtId: f.districtId, category: f.category, playbackUrl: f.playbackUrl, thumbnailUrl: f.thumbnailUrl, tenantId: DEFAULT_TENANT }), direct ? "Video published." : "Video sent for review.").then((done) => done && setF(blank))}>{direct ? "Publish video" : "Send for review"}</Btn></div>
      </div>
    </Card>
  );
}

// ---- Overview ----

function Overview({ ctx, stories }: { ctx: Ctx; stories: Story[] }) {
  const [counts, setCounts] = useState<[string, number | null][]>([]);
  const { desk } = ctx;
  useEffect(() => {
    const jobs: [string, () => Promise<number>][] = [];
    if (desk.staff) jobs.push(["Published videos", () => news.countRows("videos", news.where("status", "==", "published"))], ["Videos waiting", () => news.countRows("videos", news.where("status", "==", "pending"))], ["Staff", () => news.countRows("memberships", news.where("status", "==", "active"))], ["Registered users", () => news.countRows("users")]);
    if (desk.compliance) jobs.push(["Open complaints", () => news.countRows("complaints", news.where("status", "in", ["open", "acknowledged"]))]);
    if (desk.ads) jobs.push(["Ad requests waiting", () => news.countRows("adBookings", news.where("status", "==", "requested"))]);
    if (desk.finance) jobs.push(["Payouts to approve", () => news.countRows("payouts", news.where("status", "==", "pending"))]);
    void Promise.all(jobs.map(async ([label, f]) => [label, await f().catch(() => null)] as [string, number | null])).then(setCounts);
  }, [desk]);
  const own: [string, number][] = TABS.map((t) => [t.label, stories.filter(t.match).length]);
  const by = (key: (s: Story) => string) => {
    const m = new Map<string, number>();
    for (const s of stories.filter(TABS[3].match)) m.set(key(s), (m.get(key(s)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8);
  };
  return (
    <div style={col}>
      <div style={{ ...grid, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {[...own, ...counts].map(([label, n]) => <Card key={label}><div style={{ fontSize: 28, fontWeight: 800 }}>{n ?? "—"}</div><div style={soft}>{label}</div></Card>)}
      </div>
      <div style={grid}>
        {([["Published by place", by((s) => s.kind === "global" ? "Global" : stateName(s.stateId) || "All India")], ["Published by category", by((s) => s.category)], ["Published by author", by((s) => s.authorName)]] as const).map(([title, list]) => (
          <Card key={title}><strong>{title}</strong>{list.length === 0 && <p style={soft}>No published stories yet.</p>}{list.map(([k, n]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}><span>{k}</span><strong>{n}</strong></div>)}</Card>
        ))}
      </div>
    </div>
  );
}

// ---- Compliance ----

function Complaints({ ctx }: { ctx: Ctx }) {
  const { rows, reload, state } = useRows<Row>(() => news.loadRows("complaints"), []);
  const [text, setText] = useState<Record<string, string>>({});
  return (
    <div style={col}>
      <p style={soft}>Targets: acknowledge within 24 hours, resolve within 15 days. Confirm the exact deadlines with your legal adviser.</p>
      {state}
      {rows?.map((r) => {
        const age = (Date.now() - (news.ms(r.createdAt) ?? Date.now())) / 3_600_000;
        const late = (r.status === "open" && age > 24) || (r.status === "acknowledged" && age > 360);
        const act = (status: "acknowledged" | "resolved") => void ctx.run(() => news.resolveComplaint(r.id, status, text[r.id]?.trim() ?? r.resolution ?? ""), "Saved.").then(reload);
        return (
          <Card key={r.id}>
            <div style={{ ...row, justifyContent: "space-between" }}><strong>{r.kind}</strong><span style={row}>{late && <Status value="overdue" />}<Status value={r.status} /></span></div>
            <p style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{r.message}</p>
            <p style={soft}>{[r.id, time(r.createdAt), r.name, r.contact, r.articleId && `story ${r.articleId}`].filter(Boolean).join(" · ")}</p>
            {r.resolution && <p style={{ marginTop: 6 }}>Resolution: {r.resolution}</p>}
            {r.status !== "resolved" && <div style={{ ...row, marginTop: 10 }}>
              {r.status === "open" && <Btn onClick={() => act("acknowledged")}>Acknowledge</Btn>}
              <input aria-label="Resolution" placeholder="What was done" style={{ ...input, flex: "1 1 220px", width: "auto" }} value={text[r.id] ?? ""} onChange={(e) => setText({ ...text, [r.id]: e.target.value })} />
              <Btn main disabled={(text[r.id] ?? "").trim().length < 5} onClick={() => act("resolved")}>Resolve</Btn>
            </div>}
          </Card>
        );
      })}
    </div>
  );
}

function Audit() {
  const { rows, state } = useRows<Row>(() => news.loadRows("auditLog"), []);
  return <div style={col}><p style={soft}>Written together with each story, invoice, payment and payout change. Nobody can edit or delete an entry.</p>{state}{rows?.map((r) => <div key={r.id} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 8 }}><strong>{r.action}</strong> <span style={soft}>{r.actorName} · {time(r.at)} · {r.target}</span></div>)}</div>;
}

// ---- Staff ----

function Staff({ ctx }: { ctx: Ctx }) {
  const { access, run, busy } = ctx;
  const top = access.role === "superadmin";
  const members = useRows<Row>(() => news.loadRows("memberships"), []);
  const [people, setPeople] = useState<Row[]>([]);
  const [find, setFind] = useState("");
  const [edit, setEdit] = useState<{ uid: string; position: Position; states: string[]; districts: string[]; pick: string; blocked: DeskId[] } | null>(null);
  useEffect(() => { void platform.list("users").then((r) => setPeople(r as Row[])).catch((e) => console.warn(e)); }, []);
  const byUid = new Map((members.rows ?? []).map((m) => [m.uid, m]));
  const q = find.trim().toLowerCase();
  const shown = people.filter((p) => (q ? `${p.displayName} ${p.email}`.toLowerCase().includes(q) : byUid.has(p.id))).slice(0, 50);
  const options = POSITIONS.filter((p) => p.id !== "super_admin" && (top || !p.seniorOnly));
  const chosen = POSITIONS.find((p) => p.id === edit?.position);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const save = async () => {
    if (!edit) return;
    const role: AccountRole = chosen?.rank ?? "viewer";
    const ok = await run(() => news.setStaff(edit.uid, { role, position: edit.position, stateScope: chosen?.scope === "state" ? edit.states : [], 
      // Video review is scoped by district, so a state editor gets every district of the state.
      districtScope: chosen?.scope === "district" ? edit.districts : chosen?.scope === "state" ? edit.states.flatMap((s) => districtsOf(s).map((d) => d.id)) : [],
      // Only a superadmin sets blocks; anyone else passes their own on to new staff.
      ...(top ? { blocked: chosen ? edit.blocked : [] } : byUid.has(edit.uid) ? {} : { blocked: access.blocked }),
    }, !byUid.has(edit.uid)), "Position saved.");
    if (ok) { setEdit(null); void members.reload(); }
  };

  return (
    <div style={col}>
      <p style={soft}>The person signs in once first; then search for them here. {top ? "" : "Owner, publisher, chief editor and finance positions can only be given by a superadmin."}</p>
      <input aria-label="Search people" placeholder="Search by name or email" style={input} value={find} onChange={(e) => setFind(e.target.value)} />
      {members.state}
      {shown.map((p) => {
        const m = byUid.get(p.id);
        const locked = p.id === access.uid || m?.role === "superadmin" || (m?.role === "admin" && !top);
        return (
          <Card key={p.id}>
            <div style={{ ...row, justifyContent: "space-between" }}>
              <div style={{ flex: "1 1 220px" }}><strong>{p.displayName}</strong><p style={soft}>{p.email}</p><p style={soft}>{m ? `${POSITIONS.find((x) => x.id === m.position)?.label ?? m.role}${[...(m.stateScope ?? []).map(stateName), ...(m.position === "state_editor" ? [] : (m.districtScope ?? []).map(districtName))].map((x, i) => (i ? ", " : ": ") + x).join("")}` : "Reader"}</p>{m?.blocked?.length > 0 && <p style={{ ...soft, color: "#FF9A9E" }}>Blocked: {DESKS.filter((d) => m!.blocked.includes(d.id)).map((d) => d.label).join(", ")}</p>}</div>
              {locked ? <span style={soft}>{p.id === access.uid ? "You" : "Senior to you"}</span> : <Btn onClick={() => setEdit({ uid: p.id, position: (m?.position ?? "") as Position, states: m?.stateScope ?? [], districts: m?.districtScope ?? [], pick: "", blocked: m?.blocked ?? [] })}>Change position</Btn>}
            </div>
            {edit?.uid === p.id && <div style={{ ...col, marginTop: 12 }}>
              <select aria-label="Position" style={input} value={edit.position} onChange={(e) => setEdit({ ...edit, position: e.target.value as Position })}><option value="">Reader (no staff access)</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              {chosen?.scope && <select aria-label="State" style={input} value={edit.pick} onChange={(e) => setEdit({ ...edit, pick: chosen.scope === "district" ? e.target.value : "", states: chosen.scope === "state" && e.target.value ? toggle(edit.states, e.target.value) : edit.states })}><option value="">{chosen.scope === "state" ? "Add or remove a state" : "State"}</option>{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
              {chosen?.scope === "district" && edit.pick && <select aria-label="District" style={input} value="" onChange={(e) => setEdit({ ...edit, districts: toggle(edit.districts, e.target.value) })}><option value="">Add or remove a district</option>{districtsOf(edit.pick).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
              {chosen?.scope && <p style={soft}>Covers: {(chosen.scope === "state" ? edit.states.map(stateName) : edit.districts.map(districtName)).join(", ") || "nothing yet"}</p>}
              {top && chosen && (
                <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12, display: "grid", gap: 8 }}>
                  <legend style={soft}>Block access (tick to switch off for this account)</legend>
                  {DESKS.filter((d) => deskFor({ role: chosen.rank, position: chosen.id, blocked: [] })[d.id]).map((d) => (
                    <label key={d.id} style={row}><input type="checkbox" checked={edit.blocked.includes(d.id)} onChange={() => setEdit({ ...edit, blocked: toggle(edit.blocked, d.id) as DeskId[] })} /> {d.label}</label>
                  ))}
                </fieldset>
              )}
              <div style={row}><Btn main disabled={busy || (chosen?.scope === "state" && !edit.states.length) || (chosen?.scope === "district" && !edit.districts.length)} onClick={() => void save()}>Save</Btn><Btn onClick={() => setEdit(null)}>Cancel</Btn></div>
            </div>}
          </Card>
        );
      })}
    </div>
  );
}

// ---- Partners, ads, finance ----

function Partners({ ctx }: { ctx: Ctx }) {
  const blank = { name: "", region: "", contact: "", sharePercent: 40, start: "", end: "" };
  const { rows, reload, state } = useRows<Row>(() => news.loadRows("partners"), []);
  const [f, setF] = useState(blank);
  const ok = f.name.trim().length > 1 && f.region.trim() && f.sharePercent >= 0 && f.sharePercent <= 100 && f.start && f.end > f.start;
  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  return (
    <div style={col}>
      {ctx.desk.staff && <Card><div style={grid}>
        {([["Publisher name", "name", "text"], ["Region", "region", "text"], ["Contact", "contact", "text"], ["Contract start", "start", "date"], ["Contract end", "end", "date"]] as const).map(([label, key, type]) => <Field key={key} label={label}><input type={type} style={input} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></Field>)}
        <Field label="Revenue share (%)"><input type="number" min={0} max={100} style={input} value={f.sharePercent} onChange={(e) => setF({ ...f, sharePercent: Number(e.target.value) })} /></Field>
      </div><div style={{ marginTop: 12 }}><Btn main disabled={!ok || ctx.busy} onClick={() => void ctx.run(() => news.savePartner(f), "Partner added.").then((d) => { if (d) { setF(blank); void reload(); } })}>Add partner</Btn></div></Card>}
      {state}
      {rows?.map((r) => <Card key={r.id}><div style={{ ...row, justifyContent: "space-between" }}><div><strong>{r.name}</strong><p style={soft}>{r.region} · {r.sharePercent}% share · {r.start} to {r.end}{r.status === "active" && r.end <= soon ? " · contract ending soon" : ""}</p></div><Status value={r.status} />{ctx.desk.staff && r.status === "active" && <Btn danger onClick={() => { if (window.confirm(`End the contract with ${r.name}?`)) void ctx.run(() => news.endPartner(r.id), "Contract ended.").then(reload); }}>End contract</Btn>}</div></Card>)}
    </div>
  );
}

function AdsDesk({ ctx }: { ctx: Ctx }) {
  const { rows, reload, state } = useRows<Row>(() => news.loadRows("adBookings"), []);
  return (
    <div style={col}>
      <p style={soft}>Approving makes the ad eligible to show, labelled SPONSORED, between its dates. Where ads appear is set in the admin console under Ad placements.</p>
      {state}
      {rows?.map((r) => (
        <Card key={r.id}>
          <div style={{ ...row, justifyContent: "space-between" }}>
            <div style={{ flex: "1 1 240px" }}><strong>{r.headline}</strong><p style={soft}>{r.name} · {r.contactEmail} · ₹{r.dailyBudget}/day · {r.start} to {r.end} · {r.districtId ? districtName(r.districtId) : stateName(r.stateId) || "All India"}</p><p style={{ ...soft, wordBreak: "break-all" }}>{r.url}</p></div>
            <Status value={r.status} />
            {r.status === "requested" && <><Btn main disabled={ctx.busy} onClick={() => void ctx.run(() => news.approveBooking(r), "Approved.").then(reload)}>Approve</Btn><Btn danger disabled={ctx.busy} onClick={() => void ctx.run(() => news.setBooking(r.id, "rejected"), "Rejected.").then(reload)}>Reject</Btn></>}
            {r.status === "approved" && <Btn danger disabled={ctx.busy} onClick={() => void ctx.run(() => news.stopBooking(r.id), "Ad stopped.").then(reload)}>Stop ad</Btn>}
          </div>
        </Card>
      ))}
    </div>
  );
}

function Finance({ ctx }: { ctx: Ctx }) {
  const { access, desk, run, busy } = ctx;
  const invoices = useRows<Row>(() => news.loadRows("invoices"), []);
  const payments = useRows<Row>(() => news.loadRows("payments"), []);
  const payouts = useRows<Row>(() => news.loadRows("payouts"), []);
  const [inv, setInv] = useState({ customer: "", description: "", amount: "", gst: 18 });
  const [out, setOut] = useState({ payee: "", reason: "", amount: "" });
  const [pay, setPay] = useState<{ id: string; amount: string; method: string; reference: string } | null>(null);
  const received = (id: string) => (payments.rows ?? []).filter((p) => p.invoiceId === id).reduce((n, p) => n + p.amount, 0);
  const issued = (invoices.rows ?? []).filter((i) => i.status === "issued" || i.status === "paid");
  const billed = issued.reduce((n, i) => n + i.total, 0);
  const got = (payments.rows ?? []).reduce((n, p) => n + p.amount, 0);
  const paidOut = (payouts.rows ?? []).filter((p) => p.status === "paid").reduce((n, p) => n + p.amount, 0);
  const all = () => { void invoices.reload(); void payments.reload(); void payouts.reload(); };
  const act = (work: () => Promise<unknown>, done: string) => void run(work, done).then(all);
  const totals = news.invoiceTotals(Number(inv.amount) || 0, inv.gst);
  return (
    <div style={col}>
      <div style={grid}>{[["Billed", billed], ["Received", got], ["Outstanding", billed - got], ["Paid out", paidOut]].map(([l, n]) => <Card key={l}><div style={{ fontSize: 22, fontWeight: 800 }}>{rupees(Number(n))}</div><div style={soft}>{l}</div></Card>)}</div>

      <h2 style={{ fontSize: 19 }}>Invoices</h2>
      <Card><div style={grid}>
        <Field label="Customer"><input style={input} value={inv.customer} onChange={(e) => setInv({ ...inv, customer: e.target.value })} /></Field>
        <Field label="For"><input style={input} value={inv.description} onChange={(e) => setInv({ ...inv, description: e.target.value })} /></Field>
        <Field label="Amount before tax (₹)"><input type="number" min={1} step="0.01" style={input} value={inv.amount} onChange={(e) => setInv({ ...inv, amount: e.target.value })} /></Field>
        <Field label="GST rate"><select style={input} value={inv.gst} onChange={(e) => setInv({ ...inv, gst: Number(e.target.value) })}>{[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g}%</option>)}</select></Field>
      </div><div style={{ ...row, marginTop: 12 }}><Btn main disabled={busy || !inv.customer.trim() || totals.amount < 1} onClick={() => void run(() => news.createInvoice(inv.customer.trim(), inv.description.trim(), Number(inv.amount), inv.gst), "Draft invoice created.").then((d) => { if (d) { setInv({ customer: "", description: "", amount: "", gst: 18 }); all(); } })}>Create draft</Btn><span style={soft}>Tax {rupees(totals.tax)} · Total {rupees(totals.total)}</span></div></Card>
      {invoices.state}
      {invoices.rows?.map((i) => {
        const due = i.total - received(i.id);
        return <Card key={i.id}><div style={{ ...row, justifyContent: "space-between" }}>
          <div style={{ flex: "1 1 220px" }}><strong>{i.customer}: {rupees(i.total)}</strong><p style={soft}>{[i.description, `GST ${i.gstRate}%`, i.status === "issued" && `due ${rupees(due)}`, i.id].filter(Boolean).join(" · ")}</p></div>
          <Status value={i.status} />
          {i.status === "draft" && (i.createdBy === access.uid ? <span style={soft}>Another finance person must issue it</span> : <Btn main disabled={busy} onClick={() => act(() => news.moveInvoice(i.id, "issued"), "Issued.")}>Issue</Btn>)}
          {i.status === "issued" && due > 0 && <Btn onClick={() => setPay({ id: i.id, amount: String(due / 100), method: "Bank transfer", reference: "" })}>Record payment</Btn>}
          {i.status === "issued" && due <= 0 && <Btn main disabled={busy} onClick={() => act(() => news.moveInvoice(i.id, "paid"), "Marked paid.")}>Mark paid</Btn>}
          {["draft", "issued"].includes(i.status) && received(i.id) === 0 && <Btn danger disabled={busy} onClick={() => { if (window.confirm("Void this invoice?")) act(() => news.moveInvoice(i.id, "void"), "Voided."); }}>Void</Btn>}
        </div>
        {pay?.id === i.id && <div style={{ ...grid, marginTop: 12, alignItems: "end" }}>
          <Field label="Amount (₹)"><input type="number" style={input} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method"><select style={input} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{["Bank transfer", "UPI", "Cheque", "Cash"].map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Reference"><input style={input} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          <Btn main disabled={busy || !(Number(pay.amount) > 0) || Math.round(Number(pay.amount) * 100) > due} onClick={() => { act(() => news.recordPayment(i.id, Math.round(Number(pay.amount) * 100), pay.method, pay.reference.trim()), "Payment recorded."); setPay(null); }}>Save payment</Btn>
        </div>}</Card>;
      })}

      <h2 style={{ fontSize: 19 }}>Payouts</h2>
      <Card><div style={grid}>
        <Field label="Pay to"><input style={input} value={out.payee} onChange={(e) => setOut({ ...out, payee: e.target.value })} /></Field>
        <Field label="Reason"><input style={input} value={out.reason} onChange={(e) => setOut({ ...out, reason: e.target.value })} /></Field>
        <Field label="Amount (₹)"><input type="number" min={1} step="0.01" style={input} value={out.amount} onChange={(e) => setOut({ ...out, amount: e.target.value })} /></Field>
      </div><div style={{ marginTop: 12 }}><Btn main disabled={busy || !out.payee.trim() || !(Number(out.amount) > 0)} onClick={() => void run(() => news.createPayout(out.payee.trim(), out.reason.trim(), Number(out.amount)), "Payout sent for approval.").then((d) => { if (d) { setOut({ payee: "", reason: "", amount: "" }); all(); } })}>Request payout</Btn></div></Card>
      {payouts.state}
      {payouts.rows?.map((p) => <Card key={p.id}><div style={{ ...row, justifyContent: "space-between" }}>
        <div style={{ flex: "1 1 220px" }}><strong>{p.payee}: {rupees(p.amount)}</strong><p style={soft}>{p.reason}</p></div><Status value={p.status} />
        {p.status === "pending" && (desk.payouts && p.createdBy !== access.uid ? <><Btn main disabled={busy} onClick={() => act(() => news.movePayout(p.id, "approved"), "Approved.")}>Approve</Btn><Btn danger disabled={busy} onClick={() => act(() => news.movePayout(p.id, "rejected"), "Rejected.")}>Reject</Btn></> : <span style={soft}>Waiting for an owner who did not request it</span>)}
        {p.status === "approved" && <Btn main disabled={busy} onClick={() => act(() => news.movePayout(p.id, "paid"), "Marked paid.")}>Mark paid</Btn>}
      </div></Card>)}
    </div>
  );
}

// ---- Settings ----

function Settings({ ctx }: { ctx: Ctx }) {
  const [s, setS] = useState<SiteSettings | null>(null);
  useEffect(() => { void news.loadSettings().then(setS); }, []);
  if (!s) return <p style={soft}>Loading…</p>;
  const save = (next: SiteSettings, done: string) => void ctx.run(() => news.saveSettings(next), done).then((ok) => ok && setS(next));
  return (
    <div style={col}>
      <Card><div style={{ ...row, justifyContent: "space-between" }}><div><strong>Global publishing is {s.globalEnabled ? "on" : "off"}</strong><p style={soft}>When off, the database refuses every new global story. Live ones stay until withdrawn.</p></div><Btn main={!s.globalEnabled} danger={s.globalEnabled} disabled={ctx.busy} onClick={() => save({ ...s, globalEnabled: !s.globalEnabled }, "Saved.")}>{s.globalEnabled ? "Stop global publishing" : "Turn on"}</Btn></div></Card>
      <Card><div style={col}><p style={soft}>Shown to readers under More, About the publisher.</p><div style={grid}>
        {([["Publisher name", "publisherName"], ["Address", "publisherAddress"], ["Grievance officer", "officerName"], ["Officer's email or phone", "officerContact"]] as const).map(([label, key]) => <Field key={key} label={label}><input style={input} value={s[key]} onChange={(e) => setS({ ...s, [key]: e.target.value })} /></Field>)}
      </div><div><Btn main disabled={ctx.busy} onClick={() => save(s, "Publisher details saved.")}>Save details</Btn></div></div></Card>
    </div>
  );
}

// ---- Shell ----

function NoAccess({ onSignIn }: { onSignIn: () => void }) {
  const [why, setWhy] = useState<Awaited<ReturnType<typeof news.explainNoAccess>> | undefined>(undefined);
  useEffect(() => onAuthChange(() => { void news.explainNoAccess().then(setWhy); }), []);
  if (why === undefined) return <p style={soft}>Checking your access…</p>;
  return (
    <div style={{ ...col, maxWidth: 560, alignItems: "flex-start" }}>
      <h1 style={{ fontSize: 24 }}>Newsroom</h1>
      {why ? <>
        <p>This account has no newsroom position. Ask an administrator to add you, or sign in with another account.</p>
        <div style={{ ...col, gap: 6, overflowWrap: "anywhere" }}>
          <p>Signed in as <strong>{why.email || "an account without an email"}</strong></p>
          <p>{why.reason}</p>
          <p style={soft}>Account ID: <code style={{ userSelect: "all" }}>{why.uid}</code></p>
        </div>
      </> : <p>You are not signed in. Sign in to open the newsroom.</p>}
      <Btn main onClick={onSignIn}>{why ? "Account" : "Sign in"}</Btn>
    </div>
  );
}

export default function Newsroom({ onSignIn }: { onSignIn: () => void }) {
  const [access, setAccess] = useState<Access | null | undefined>(undefined);
  const [nav, setNav] = useState("Overview");
  const [stories, setStories] = useState<Story[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => onAuthChange((user) => { if (user) void news.loadAccess().then(setAccess); else setAccess(null); }), []);
  const desk = useMemo(() => (access ? deskFor(access) : null), [access]);

  const reload = useCallback(() => {
    if (!access || !desk || !(desk.write || desk.review || desk.global || desk.compliance)) return;
    news.loadDeskStories(access).then(setStories).catch((e) => { console.warn(e); setNote({ text: "Could not load the stories.", bad: true }); });
  }, [access, desk]);
  useEffect(reload, [reload]);

  // Good news leaves by itself; errors stay until read.
  useEffect(() => {
    if (!note || note.bad) return;
    const t = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(t);
  }, [note]);

  const run: Ctx["run"] = async (work, done) => {
    setBusy(true);
    // Firestore waits for a connection without failing, so say so.
    const slow = window.setTimeout(() => setNote({ bad: true, text: "Still saving. Check your internet connection and turn off any ad blocker for this site." }), 12_000);
    try {
      await work();
      setNote(done ? { text: done } : null);
      return true;
    } catch (e) {
      console.warn(e);
      const denied = (e as { code?: string }).code === "permission-denied";
      setNote({ bad: true, text: denied ? "Not allowed. Either your position does not cover this, or someone changed it first: reload and try again." : e instanceof Error ? e.message : "That did not work." });
      return false;
    } finally {
      window.clearTimeout(slow);
      setBusy(false);
    }
  };

  const page: React.CSSProperties = { height: "100%", overflowY: "auto", background: "var(--void)", color: "var(--chrome)", padding: "62px 16px 60px" };
  if (access === undefined) return <div style={page}><p style={soft}>Checking your access…</p></div>;
  if (!access || !desk || !Object.values(desk).some(Boolean)) return <div style={page}><NoAccess onSignIn={onSignIn} /></div>;

  const ctx: Ctx = { access, desk, run, busy };
  const items: [string, boolean, () => React.ReactNode][] = [
    ["Overview", true, () => <Overview ctx={ctx} stories={stories} />],
    ["Stories", desk.write || desk.review, () => <StoryDesk ctx={ctx} stories={stories} reload={reload} />],
    ["Video report", access.role !== "viewer" && (desk.videos || access.role === "reporter"), () => <VideoReport ctx={ctx} />],
    ["Global desk", desk.global, () => <StoryDesk ctx={ctx} stories={stories} reload={reload} global />],
    ["Complaints", desk.compliance, () => <Complaints ctx={ctx} />],
    ["Ads", desk.ads, () => <AdsDesk ctx={ctx} />],
    ["Finance", desk.finance, () => <Finance ctx={ctx} />],
    ["Partners", desk.partners, () => <Partners ctx={ctx} />],
    ["Staff", desk.staff, () => <Staff ctx={ctx} />],
    ["Audit log", desk.compliance, () => <Audit />],
    ["Settings", desk.settings, () => <Settings ctx={ctx} />],
  ];
  const open = items.filter(([, ok]) => ok);
  return (
    <div style={page}>
      <div style={{ maxWidth: 1060, margin: "0 auto", ...col }}>
        <div><h1 style={{ fontSize: 26, fontWeight: 800 }}>Newsroom</h1><p style={soft}>{POSITIONS.find((p) => p.id === access.position)?.label ?? access.role}{[...access.stateScope.map(stateName), ...(access.position === "state_editor" ? [] : access.districtScope.map(districtName))].map((x) => ` · ${x}`).join("")}</p></div>
        <nav aria-label="Newsroom" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 6 }}>{open.map(([name]) => <Btn key={name} main={nav === name} aria-current={nav === name ? "page" : undefined} style={{ flex: "none" }} onClick={() => { setNav(name); setNote(null); }}>{name}</Btn>)}</nav>
        {/* Fixed: the button that caused it may be far down the page. */}
        {note && <div role={note.bad ? "alert" : "status"} style={{ position: "fixed", zIndex: 50, left: "50%", bottom: 20, transform: "translateX(-50%)", width: "min(560px, calc(100% - 32px))", display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderRadius: 10, background: "var(--panel-2)", boxShadow: "0 8px 30px rgba(0,0,0,.6)", border: `1px solid ${note.bad ? "#FF9A9E" : "#4ADE80"}` }}><span>{note.text}</span><Btn onClick={() => setNote(null)}>OK</Btn></div>}
        <React.Fragment key={nav}>{(open.find(([name]) => name === nav) ?? open[0])[2]()}</React.Fragment>
      </div>
    </div>
  );
}
