import React, { useEffect, useMemo, useState } from "react";
import { LANGS, makeT, TKey } from "./i18n";
import PhoneAlerts from "./PhoneAlerts";
import { CONTINENTS, ComplaintKind, EMPTY_SETTINGS, SiteSettings, Story, fileComplaint, loadGlobalStories, loadSettings, loadStory } from "./newsroomData";
import { Prefs, Saved, setPrefs, toggleSaved, usePrefs, useSaved } from "./prefs";
import { STATES, districtName, districtsOf, stateName } from "./places";
import { UTILITY_SERVICES, UtilityKey } from "./Utility";

// Reader-facing pieces shared by the portal tabs. Colours are the portal's CSS
// variables so light and dark themes come from one place.
export const BRAND = "#E01B22";
export const INK = "var(--p-ink)";
export const INK_SOFT = "var(--p-soft)";
export const LINE = "var(--p-line)";
export const PANEL = "var(--p-panel)";
export const WASH = "var(--p-wash)";

export const PORTAL_CSS = `
  .portal { --p-ink:#111418; --p-soft:#5B6470; --p-line:#E7E9EC; --p-panel:#FFFFFF; --p-wash:#F6F7F9; color-scheme: light; }
  .portal[data-theme="dark"] { --p-ink:#EEF1F5; --p-soft:#A7AFBA; --p-line:#2A2F37; --p-panel:#15181D; --p-wash:#0D0F12; color-scheme: dark; }
  .portal select, .portal input, .portal textarea { background: var(--p-panel); color: var(--p-ink); border: 1px solid var(--p-line); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 15px; width: 100%; }
  .portal .story-body p { margin: 0 0 1em; }
  .portal .lead { display: grid; grid-template-columns: 1fr; gap: 14px; }
  @media (min-width: 760px) { .portal .lead { grid-template-columns: 1fr 1fr; } }
`;

export function useDark(theme: Prefs["theme"]): boolean {
  const [system, setSystem] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setSystem(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return theme === "dark" || (theme === "auto" && system);
}

export const btn: React.CSSProperties = { minHeight: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${LINE}`, background: PANEL, color: INK, fontWeight: 600, fontSize: 14, cursor: "pointer" };
export const primary: React.CSSProperties = { ...btn, background: BRAND, border: `1px solid ${BRAND}`, color: "#fff" };
export const chip = (on: boolean): React.CSSProperties => ({ ...btn, minHeight: 36, padding: "0 14px", fontSize: 13, flex: "none", whiteSpace: "nowrap", ...(on ? { background: BRAND, border: `1px solid ${BRAND}`, color: "#fff" } : {}) });

const LOCALE = { en: "en-IN", hi: "hi-IN", bn: "bn-IN" } as const;
export const when = (ms: number | null, lang: keyof typeof LOCALE = "en") =>
  ms ? new Date(ms).toLocaleString(LOCALE[lang], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const placeOf = (s: Story) =>
  s.kind === "global" ? s.country || s.continent : s.districtId ? districtName(s.districtId) : s.stateId ? stateName(s.stateId) : "India";

function Tag({ children, tone }: { children: React.ReactNode; tone?: "brand" }) {
  return <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, border: `1px solid ${tone ? BRAND : LINE}`, background: tone ? BRAND : WASH, color: tone ? "#fff" : INK_SOFT }}>{children}</span>;
}

export function StoryCard({ story, onOpen }: { story: Story; onOpen: (s: Story) => void; key?: React.Key }) {
  const { dataSaver } = usePrefs();
  return (
    <button onClick={() => onOpen(story)} lang={story.language} style={{ display: "flex", gap: 14, textAlign: "left", background: PANEL, border: `1px solid ${LINE}`, borderRadius: 14, padding: 14, cursor: "pointer", color: INK, width: "100%" }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {story.breaking && <Tag tone="brand">BREAKING</Tag>}
          {story.verdict && <Tag>Fact check: {story.verdict}</Tag>}
          <Tag>{story.category}</Tag>
        </div>
        <h3 style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.35 }}>{story.title}</h3>
        <p style={{ fontSize: 14, color: INK_SOFT, lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{story.summary}</p>
        <span style={{ fontSize: 12, color: INK_SOFT }}>{placeOf(story)} · {when(story.publishAt, story.language)}</span>
      </div>
      {story.imageUrl && !dataSaver && <img src={story.imageUrl} alt="" loading="lazy" style={{ width: 104, height: 104, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />}
    </button>
  );
}

export function StoryList({ stories, onOpen, empty }: { stories: Story[]; onOpen: (s: Story) => void; empty: string }) {
  if (stories.length === 0) return <p style={{ padding: "28px 18px", textAlign: "center", color: INK_SOFT, border: `1px dashed ${LINE}`, borderRadius: 14 }}>{empty}</p>;
  return <div className="lead">{stories.map((s) => <StoryCard key={s.id} story={s} onOpen={onOpen} />)}</div>;
}

export const Heading = ({ children }: { children: React.ReactNode }) => <h2 style={{ fontSize: 21, fontWeight: 800, margin: "26px 0 12px", color: INK }}>{children}</h2>;

function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, zIndex: 75, background: WASH, color: INK, overflowY: "auto" }}>
      <div style={{ position: "sticky", top: 0, zIndex: 2, background: PANEL, borderBottom: `1px solid ${LINE}`, padding: "8px 16px", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onClose} aria-label="Back" style={{ ...btn, width: 40, padding: 0 }}>←</button>
        <strong style={{ fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</strong>
      </div>
      <div style={{ maxWidth: 720, margin: "0 auto", padding: "20px 18px 60px" }}>{children}</div>
    </div>
  );
}

// ---- Story page ----

export function StoryView({ story, others, onOpen, onClose, onReport }: { story: Story; others: Story[]; onOpen: (s: Story) => void; onClose: () => void; onReport: () => void }) {
  const prefs = usePrefs();
  const saved = useSaved().some((s) => s.id === story.id);
  const t = makeT(prefs.lang);
  const [speaking, setSpeaking] = useState(false);
  const [note, setNote] = useState("");
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  const size = [15, 17, 21][prefs.textSize];

  useEffect(() => {
    setSpeaking(false);
    setNote("");
    return () => { if (canSpeak) window.speechSynthesis.cancel(); };
  }, [story.id, canSpeak]);

  const speak = () => {
    window.speechSynthesis.cancel();
    if (speaking) return setSpeaking(false);
    // Long utterances are cut off by some browsers, so speak by paragraph.
    const parts = [story.title, story.summary, ...story.body.split(/\n+/)].filter((p) => p.trim());
    parts.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LOCALE[story.language];
      if (i === parts.length - 1) u.onend = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    });
    setSpeaking(true);
  };
  const share = async () => {
    const url = `${window.location.origin}/news/${encodeURIComponent(story.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: story.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote("Link copied");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote(url);
    }
  };

  const versions = story.group ? others.filter((s) => s.group === story.group && s.id !== story.id) : [];
  const related = others
    .filter((s) => s.id !== story.id && !versions.includes(s) && s.kind === story.kind && (s.category === story.category || (story.districtId && s.districtId === story.districtId)))
    .slice(0, 4);

  return (
    <Overlay title={story.kind === "global" ? "Global" : placeOf(story)} onClose={onClose}>
      <article lang={story.language}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {story.breaking && <Tag tone="brand">BREAKING</Tag>}
          <Tag>{story.category}</Tag>
          {story.aiAssisted && <Tag>{story.kind === "global" ? "AI-assisted Global News" : "AI-assisted"}</Tag>}
        </div>
        <h1 style={{ fontSize: size + 12, lineHeight: 1.25, fontWeight: 800 }}>{story.title}</h1>
        <p style={{ fontSize: 13, color: INK_SOFT, margin: "10px 0 14px" }}>
          {story.authorName || "G+ India News"} · {placeOf(story)} · {when(story.publishAt, story.language)}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          <button style={btn} aria-pressed={saved} onClick={() => toggleSaved({ id: story.id, title: story.title, summary: story.summary, kind: story.kind })}>{saved ? `★ ${t("savedOn")}` : `☆ ${t("save")}`}</button>
          <button style={btn} onClick={() => void share()}>{t("share")}</button>
          {canSpeak && <button style={btn} onClick={speak}>{speaking ? t("stop") : t("listen")}</button>}
          <button style={btn} aria-label={t("textSize")} onClick={() => setPrefs({ textSize: ((prefs.textSize + 1) % 3) as Prefs["textSize"] })}>A±</button>
          {versions.map((v) => <button key={v.id} style={btn} onClick={() => onOpen(v)}>{{ en: "English", hi: "हिन्दी", bn: "বাংলা" }[v.language]}</button>)}
        </div>
        {note && <p role="status" style={{ fontSize: 13, color: INK_SOFT, marginBottom: 12, wordBreak: "break-all" }}>{note}</p>}
        {story.verdict && <p style={{ border: `2px solid ${BRAND}`, borderRadius: 12, padding: "12px 14px", fontWeight: 700, marginBottom: 16 }}>Fact check verdict: {story.verdict}</p>}
        {story.imageUrl && !prefs.dataSaver && <img src={story.imageUrl} alt="" style={{ width: "100%", borderRadius: 14, marginBottom: 16 }} />}
        <p style={{ fontSize: size + 1, fontWeight: 600, lineHeight: 1.55, marginBottom: 16 }}>{story.summary}</p>
        <div className="story-body" style={{ fontSize: size, lineHeight: 1.7 }}>
          {story.body.split(/\n+/).filter((p) => p.trim()).map((p, i) => <p key={i}>{p}</p>)}
        </div>
      </article>
      {story.corrections.length > 0 && (
        <section style={{ borderLeft: `4px solid ${BRAND}`, paddingLeft: 14, margin: "18px 0" }}>
          <strong>{t("corrections")}</strong>
          {story.corrections.map((c, i) => <p key={i} style={{ fontSize: 14, marginTop: 6 }}>{when(c.at)}: {c.note}</p>)}
        </section>
      )}
      {story.sources.length > 0 && (
        <section style={{ margin: "18px 0" }}>
          <strong>{t("sources")}</strong>
          <ul style={{ margin: "8px 0 0 18px" }}>
            {story.sources.map((s) => <li key={s.url} style={{ marginBottom: 6 }}><a href={/^https?:\/\//.test(s.url) ? s.url : undefined} target="_blank" rel="noopener noreferrer nofollow" style={{ color: INK, textDecoration: "underline" }}>{s.name || s.url}</a></li>)}
          </ul>
        </section>
      )}
      <button style={btn} onClick={onReport}>{t("reportError")}</button>
      {related.length > 0 && <><Heading>{t("related")}</Heading><StoryList stories={related} onOpen={onOpen} empty="" /></>}
    </Overlay>
  );
}

// ---- Places ----

export function PlacePicker({ stateId, districtId, onChange, t }: { stateId: string; districtId: string; onChange: (p: { stateId: string; districtId: string }) => void; t: (k: TKey) => string }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      <label style={{ fontSize: 13 }}>{t("state")}
        <select value={stateId} onChange={(e) => onChange({ stateId: e.target.value, districtId: "" })}>
          <option value="">{t("allIndia")}</option>
          {STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label style={{ fontSize: 13 }}>{t("district")}
        <select value={districtId} disabled={!stateId} onChange={(e) => onChange({ stateId, districtId: e.target.value })}>
          <option value="">{stateId ? t("wholeState") : t("chooseState")}</option>
          {districtsOf(stateId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
    </div>
  );
}

const LangRow = ({ value }: { value: Prefs["lang"] }) => (
  <div style={{ display: "flex", gap: 8 }}>
    {LANGS.map((l) => <button key={l.code} aria-pressed={value === l.code} style={chip(value === l.code)} onClick={() => setPrefs({ lang: l.code })}>{{ en: "English", hi: "हिन्दी", bn: "বাংলা" }[l.code]}</button>)}
  </div>
);

/** First visit: language and place, no account needed. */
export function Welcome() {
  const prefs = usePrefs();
  const t = makeT(prefs.lang);
  return (
    <div role="dialog" aria-modal="true" aria-label={t("welcome")} style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 520, background: PANEL, color: INK, borderRadius: "20px 20px 0 0", padding: "24px 20px 28px", display: "flex", flexDirection: "column", gap: 18 }}>
        <h2 style={{ fontSize: 22, fontWeight: 800 }}>{t("welcome")}</h2>
        <LangRow value={prefs.lang} />
        <PlacePicker stateId={prefs.stateId} districtId={prefs.districtId} onChange={setPrefs} t={t} />
        <button style={{ ...primary, minHeight: 48, fontSize: 16 }} onClick={() => setPrefs({ onboarded: true })}>{t("start")}</button>
      </div>
    </div>
  );
}

// ---- Global tab: English only, whatever the app language ----

export function GlobalTab({ onOpen }: { onOpen: (s: Story, all: Story[]) => void }) {
  const [stories, setStories] = useState<Story[] | null>(null);
  const [continent, setContinent] = useState("World");
  const [country, setCountry] = useState("");
  const [category, setCategory] = useState("");
  useEffect(() => { void loadGlobalStories().then(setStories); }, []);

  const inArea = useMemo(() => (stories ?? []).filter((s) => continent === "World" || s.continent === continent), [stories, continent]);
  const countries = [...new Set(inArea.map((s) => s.country).filter(Boolean))].sort();
  const categories = [...new Set(inArea.map((s) => s.category))].sort();
  const shown = inArea.filter((s) => (!country || s.country === country) && (!category || s.category === category));

  return (
    <section lang="en">
      <Heading>Global news</Heading>
      <p style={{ fontSize: 14, color: INK_SOFT, marginBottom: 14 }}>World news in English. Every story is approved by an editor and links to its original source.</p>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 12 }}>
        {CONTINENTS.map((c) => <button key={c} aria-pressed={c === continent} style={chip(c === continent)} onClick={() => { setContinent(c); setCountry(""); setCategory(""); }}>{c}</button>)}
      </div>
      {inArea.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
          <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}><option value="">All countries</option>{countries.map((c) => <option key={c}>{c}</option>)}</select>
          <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
      )}
      {stories === null ? <p style={{ color: INK_SOFT }}>Loading…</p> : <StoryList stories={shown} onOpen={(s) => onOpen(s, stories)} empty="No global stories published yet." />}
    </section>
  );
}

// ---- Complaints, corrections, feedback ----

export function ComplaintForm({ story, onClose }: { story?: Story | null; onClose: () => void }) {
  const t = makeT(usePrefs().lang);
  const [kind, setKind] = useState<ComplaintKind>(story ? "correction" : "grievance");
  const [form, setForm] = useState({ message: "", name: "", contact: "" });
  const [state, setState] = useState<{ busy?: boolean; ref?: string; error?: string }>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      setState({ ref: await fileComplaint({ kind, ...form, articleId: story?.id }) });
    } catch (err) {
      console.warn("Unable to send the message", err);
      setState({ error: "Could not send your message. Check your connection and try again." });
    }
  };
  return (
    <Overlay title={story ? t("reportError") : t("help")} onClose={onClose}>
      {state.ref ? <p role="status" style={{ fontSize: 17 }}>{t("sent")}: <strong>{state.ref}</strong></p> : (
        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {story && <p style={{ color: INK_SOFT }}>{story.title}</p>}
          <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as ComplaintKind)}>
            <option value="grievance">Grievance</option><option value="correction">Correction</option><option value="report">Report content</option><option value="feedback">Feedback</option>
          </select>
          <label>{t("yourMessage")}<textarea required minLength={10} maxLength={2000} rows={6} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
          <label>{t("name")} ({t("optional")})<input maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>{t("contact")} ({t("optional")})<input maxLength={120} value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></label>
          {state.error && <p role="alert" style={{ color: BRAND }}>{state.error}</p>}
          <button disabled={state.busy || form.message.trim().length < 10} style={{ ...primary, opacity: state.busy || form.message.trim().length < 10 ? 0.5 : 1 }}>{t("send")}</button>
        </form>
      )}
    </Overlay>
  );
}

// ---- More tab ----

type Panel = "saved" | "facts" | "corrections" | "about" | "help" | null;

export function MoreTab({ stories, onOpen, onService, onAccount, onAdvertise }: { stories: Story[]; onOpen: (s: Story) => void; onService: (k: UtilityKey) => void; onAccount: () => void; onAdvertise: () => void }) {
  const prefs = usePrefs();
  const saved = useSaved();
  const t = makeT(prefs.lang);
  const [panel, setPanel] = useState<Panel>(null);
  const [site, setSite] = useState<SiteSettings>(EMPTY_SETTINGS);
  const [missing, setMissing] = useState("");
  useEffect(() => { if (panel === "about") void loadSettings().then(setSite); }, [panel]);

  const openSaved = async (s: Saved) => {
    const story = await loadStory(s.id);
    if (story) onOpen(story);
    else setMissing(s.id);
  };
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, padding: "14px 16px", borderStyle: "solid", borderColor: LINE, borderWidth: "0 0 1px", flexWrap: "wrap" };
  const box: React.CSSProperties = { background: PANEL, border: `1px solid ${LINE}`, borderRadius: 14, overflow: "hidden" };
  const link = (label: string, go: () => void) => <button key={label} onClick={go} style={{ ...row, width: "100%", background: "none", borderWidth: "0 0 1px", color: INK, fontSize: 15, cursor: "pointer", textAlign: "left" }}>{label}<span aria-hidden>›</span></button>;
  const toggle = (label: string, hint: string, key: "dataSaver" | "alerts") => (
    <label style={{ ...row, cursor: "pointer" }}>
      <span>{label}{hint && <span style={{ display: "block", fontSize: 13, color: INK_SOFT }}>{hint}</span>}</span>
      <input type="checkbox" checked={prefs[key]} onChange={(e) => setPrefs({ [key]: e.target.checked })} style={{ width: 22, height: 22, accentColor: BRAND }} />
    </label>
  );

  return (
    <section>
      <Heading>{t("settings")}</Heading>
      <div style={box}>
        <div style={row}><span>{t("language")}</span><LangRow value={prefs.lang} /></div>
        <div style={{ ...row, display: "block" }}><PlacePicker stateId={prefs.stateId} districtId={prefs.districtId} onChange={setPrefs} t={t} /></div>
        <div style={row}><span>{t("theme")}</span><div style={{ display: "flex", gap: 8 }}>{(["light", "dark", "auto"] as const).map((v) => <button key={v} aria-pressed={prefs.theme === v} style={chip(prefs.theme === v)} onClick={() => setPrefs({ theme: v })}>{t(v)}</button>)}</div></div>
        <div style={row}><span>{t("textSize")}</span><div style={{ display: "flex", gap: 8 }}>{([0, 1, 2] as const).map((v) => <button key={v} aria-label={`${t("textSize")} ${v + 1}`} aria-pressed={prefs.textSize === v} style={{ ...chip(prefs.textSize === v), fontSize: 12 + v * 4 }} onClick={() => setPrefs({ textSize: v })}>A</button>)}</div></div>
        {toggle(t("dataSaver"), t("dataSaverHint"), "dataSaver")}
        {toggle(t("alerts"), "", "alerts")}
        <PhoneAlerts t={t} stateId={prefs.allIndia ? "" : prefs.stateId} districtId={prefs.allIndia ? "" : prefs.districtId} />
      </div>

      <Heading>{t("services")}</Heading>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {UTILITY_SERVICES.map((s) => <button key={s.key} style={btn} onClick={() => onService(s.key)}>{s.emoji} {s.label}</button>)}
      </div>

      <Heading>{t("navMore")}</Heading>
      <div style={box}>
        {link(`${t("savedStories")} (${saved.length})`, () => setPanel("saved"))}
        {link(t("factChecks"), () => setPanel("facts"))}
        {link(t("corrections"), () => setPanel("corrections"))}
        {link(t("help"), () => setPanel("help"))}
        {link(t("about"), () => setPanel("about"))}
        {link(t("account"), onAccount)}
        {link(t("advertise"), onAdvertise)}
      </div>
      <p style={{ fontSize: 13, color: INK_SOFT, marginTop: 18, display: "flex", gap: 16 }}>
        {[["Terms", "/terms.html"], ["Privacy", "/privacy.html"]].map(([l, h]) => <a key={h} href={h} style={{ color: INK_SOFT }}>{l}</a>)}
      </p>

      {panel === "saved" && (
        <Overlay title={t("savedStories")} onClose={() => setPanel(null)}>
          {saved.length === 0 && <p style={{ color: INK_SOFT }}>{t("noStories")}</p>}
          {saved.map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", borderBottom: `1px solid ${LINE}`, padding: "12px 0" }}>
              <button onClick={() => void openSaved(s)} style={{ flex: 1, textAlign: "left", background: "none", border: "none", color: INK, cursor: "pointer", fontSize: 16, fontWeight: 600 }}>
                {s.title}<span style={{ display: "block", fontSize: 13, fontWeight: 400, color: INK_SOFT }}>{missing === s.id ? "This story is offline or no longer published." : s.summary}</span>
              </button>
              <button aria-label={`Remove ${s.title}`} style={btn} onClick={() => toggleSaved(s)}>✕</button>
            </div>
          ))}
        </Overlay>
      )}
      {panel === "facts" && <Overlay title={t("factChecks")} onClose={() => setPanel(null)}><StoryList stories={stories.filter((s) => s.verdict)} onOpen={onOpen} empty={t("noStories")} /></Overlay>}
      {panel === "corrections" && <Overlay title={t("corrections")} onClose={() => setPanel(null)}><StoryList stories={stories.filter((s) => s.corrections.length > 0)} onOpen={onOpen} empty={t("noStories")} /></Overlay>}
      {panel === "help" && <ComplaintForm onClose={() => setPanel(null)} />}
      {panel === "about" && (
        <Overlay title={t("about")} onClose={() => setPanel(null)}>
          <dl style={{ display: "grid", gap: 14, fontSize: 16 }}>
            {[["Publisher", site.publisherName], ["Address", site.publisherAddress], ["Grievance officer", site.officerName], ["Contact", site.officerContact]].map(([k, v]) => (
              <div key={k}><dt style={{ fontSize: 13, color: INK_SOFT }}>{k}</dt><dd>{v || "Not published yet"}</dd></div>
            ))}
          </dl>
          <p style={{ marginTop: 22, fontSize: 13, color: INK_SOFT }}>District list: TheMapsDaily (themapsdaily.com), CC BY 4.0. Global news discovery: The GDELT Project.</p>
        </Overlay>
      )}
    </section>
  );
}
