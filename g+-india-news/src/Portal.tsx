import React, { useEffect, useMemo, useRef, useState } from "react";
import { AdPlacements, DEFAULT_AD_PLACEMENTS, SponsoredAd } from "./adConfig";
import { LogoImage } from "./BrandLogo";
import { TKey, makeT } from "./i18n";
import { nearestDistrict } from "./districts";
import UtilityView, { UtilityKey } from "./Utility";
import { installApp } from "./pwa";
import { api, platform, DEFAULT_TENANT, FeedItem, VideoComment } from "./api";
import { Story, loadHomeStories, loadStory } from "./newsroomData";
import { districtName, stateName, stateOfDistrict } from "./places";
import PhoneAlerts from "./PhoneAlerts";
import { setPrefs, usePrefs } from "./prefs";
import { syncPush } from "./push";
import Player from "./Player";
import {
  BRAND, ComplaintForm, GlobalTab, Heading, INK, INK_SOFT, LINE, MoreTab, PANEL, PORTAL_CSS, StoryList, StoryView, WASH, Welcome, PlacePicker, btn, chip, primary, useDark,
} from "./Reader";

// ============================================================
// READER APP — Home · Local · Videos · Global · More.
// Stories and videos come from Firestore; nothing here is sample data.
// ============================================================

type Article = {
  id: string;
  headline: string;
  districtId: string;
  stateId: string;
  place: string;
  date: string;
  category: string;
  thumbnailUrl: string | null;
  playbackUrl: string | null;
  creatorName: string;
  isLive?: boolean;
  likeCount: number;
  commentCount: number;
};

function mapFeed(items: FeedItem[]): Article[] {
  return items.map((it) => ({
    id: it.id,
    headline: it.headline,
    districtId: it.districtId.toLowerCase().replace(/\s+/g, "-"),
    stateId: stateOfDistrict(it.districtId.toLowerCase().replace(/\s+/g, "-")),
    place: districtName(it.districtId.toLowerCase().replace(/\s+/g, "-")),
    date: it.publishedAt ? new Date(it.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "",
    category: it.category,
    thumbnailUrl: it.thumbnailUrl,
    playbackUrl: it.playbackUrl,
    creatorName: it.creatorName,
    isLive: it.isLive,
    likeCount: it.likeCount,
    commentCount: it.commentCount,
  }));
}

const GRADIENT = "linear-gradient(135deg,#1B2A3D,#33506F)";

function compact(n: number): string {
  return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "K" : String(n);
}

function VideoCard({ article, onOpen }: { article: Article; onOpen: (a: Article) => void; key?: React.Key }) {
  const { dataSaver } = usePrefs();
  const [failed, setFailed] = useState(false);
  return (
    <button onClick={() => onOpen(article)} style={{ display: "flex", flexDirection: "column", gap: 8, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", color: INK }}>
      <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", borderRadius: 12, overflow: "hidden", background: GRADIENT, border: `1px solid ${LINE}` }}>
        {article.thumbnailUrl && !failed && !dataSaver && <img src={article.thumbnailUrl} alt="" loading="lazy" onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        <span aria-hidden style={{ position: "absolute", inset: 0, margin: "auto", width: 46, height: 46, borderRadius: 999, background: BRAND, color: "#fff", display: "grid", placeItems: "center" }}>▶</span>
        {article.isLive && <span style={{ position: "absolute", top: 8, left: 8, fontSize: 11, fontWeight: 800, color: "#fff", background: BRAND, padding: "2px 8px", borderRadius: 4 }}>● LIVE</span>}
      </div>
      <h3 style={{ fontSize: 15, lineHeight: 1.35, fontWeight: 600 }}>{article.headline}</h3>
      <span style={{ fontSize: 12, color: INK_SOFT }}>{article.place} · {article.date}</span>
    </button>
  );
}

function SponsoredCard({ ad }: { ad: SponsoredAd; key?: React.Key }) {
  const { dataSaver } = usePrefs();
  return (
    <a href={ad.url} target="_blank" rel="noopener noreferrer sponsored" style={{ display: "flex", flexDirection: "column", gap: 8, textDecoration: "none", color: INK }}>
      <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", borderRadius: 12, background: GRADIENT, overflow: "hidden", border: `1px solid ${LINE}` }}>
        {ad.imageUrl && !dataSaver && <img src={ad.imageUrl} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        <span style={{ position: "absolute", top: 8, left: 8, fontSize: 11, fontWeight: 800, color: "#111", background: "#fff", padding: "2px 8px", borderRadius: 4 }}>SPONSORED</span>
      </div>
      <h3 style={{ fontSize: 15, lineHeight: 1.35, fontWeight: 600 }}>{ad.headline}</h3>
      <span style={{ fontSize: 12, color: INK_SOFT }}>{ad.advertiser} · {ad.cta}</span>
    </a>
  );
}

function VideoGrid({ items, onOpen, ads = [], every = 0 }: { items: Article[]; onOpen: (a: Article) => void; ads?: SponsoredAd[]; every?: number }) {
  const cells: React.ReactNode[] = [];
  items.forEach((a, i) => {
    cells.push(<VideoCard key={a.id} article={a} onOpen={onOpen} />);
    const slot = every ? (i + 1) / every : 0;
    if (ads.length && slot && Number.isInteger(slot)) cells.push(<SponsoredCard key={`ad-${i}`} ad={ads[(slot - 1) % ads.length]} />);
  });
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: "22px 16px" }}>{cells}</div>;
}

// Canonical link for one report. The SPA reopens ?video=<id> on load, so a
// shared link lands the reader on the same reel.
function shareUrl(articleId: string): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/?video=${encodeURIComponent(articleId)}`;
}

// Like / comment / share for one reel. Likes are one document per reader
// (videos/{id}/likes/{uid}); the aggregate likeCount is a server-side counter,
// so the displayed total is that counter plus whatever this reader changed in
// this session — never a double count of a like the counter already holds.
function FeedRail({ article, commentDelta, onOpenComments }: { article: Article; commentDelta: number; onOpenComments: () => void }) {
  const [liked, setLiked] = useState(false);
  const [likedAtLoad, setLikedAtLoad] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    void platform.hasLiked(article.id).then((value) => {
      if (cancelled) return;
      setLiked(value);
      setLikedAtLoad(value);
    });
    return () => {
      cancelled = true;
    };
  }, [article.id]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), 2600);
    return () => clearTimeout(timer);
  }, [note]);

  const handleLike = async () => {
    setBusy(true);
    try {
      setLiked(await platform.toggleLike(article.id));
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not save your like.");
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    const url = shareUrl(article.id);
    try {
      if (navigator.share) {
        await navigator.share({ title: article.headline, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote("Link copied");
    } catch {
      setNote("Could not share this report.");
    }
  };

  const btn: React.CSSProperties = { width: "44px", height: "44px", borderRadius: "999px", background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", fontSize: "20px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" };

  return (
    <div style={{ position: "absolute", right: "12px", bottom: "96px", display: "flex", flexDirection: "column", gap: "18px", alignItems: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
        <button
          type="button"
          onClick={() => void handleLike()}
          disabled={busy}
          aria-pressed={liked}
          aria-label={liked ? "Unlike" : "Like"}
          style={{ ...btn, color: liked ? BRAND : "#fff" }}
        >
          ♥
        </button>
        <span style={{ fontSize: "11px", color: "#fff", fontWeight: 600 }}>
          {compact(Math.max(0, article.likeCount + (likedAtLoad === null ? 0 : Number(liked) - Number(likedAtLoad))))}
        </span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
        <button type="button" onClick={onOpenComments} aria-label="Comments" style={btn}>
          💬
        </button>
        <span style={{ fontSize: "11px", color: "#fff", fontWeight: 600 }}>{compact(article.commentCount + commentDelta)}</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
        <button type="button" onClick={() => void handleShare()} aria-label="Share" style={btn}>
          ↪
        </button>
        <span style={{ fontSize: "11px", color: "#fff", fontWeight: 600 }}>Share</span>
      </div>

      {note && (
        <span style={{ position: "absolute", right: 0, bottom: "-34px", whiteSpace: "nowrap", fontSize: "11px", color: "#fff", background: "rgba(0,0,0,0.7)", padding: "6px 10px", borderRadius: "999px" }}>
          {note}
        </span>
      )}
    </div>
  );
}

// Comment sheet for a reel. Reads videos/{id}/comments and posts new ones as
// the signed-in reader.
function CommentsPanel({ article, onPosted, onClose }: { article: Article; onPosted: () => void; onClose: () => void }) {
  const [items, setItems] = useState<VideoComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void platform.listComments(article.id).then((list) => {
      if (cancelled) return;
      setItems(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [article.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setPosting(true);
    try {
      const created = await platform.addComment(article.id, text);
      setItems((prev) => [created, ...prev]);
      setText("");
      onPosted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post your comment.");
    } finally {
      setPosting(false);
    }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 95, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: "480px", maxHeight: "70vh", background: PANEL, borderRadius: "16px 16px 0 0", padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: "15px", color: INK }}>Comments</strong>
          <button onClick={onClose} aria-label="Close comments" style={{ background: "none", border: "none", color: INK_SOFT, cursor: "pointer", fontSize: "16px" }}>
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px" }}>
          {loading && <span style={{ fontSize: "13px", color: INK_SOFT }}>Loading…</span>}
          {!loading && items.length === 0 && <span style={{ fontSize: "13px", color: INK_SOFT }}>No comments yet. Be the first.</span>}
          {items.map((c) => (
            <div key={c.id} style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: INK }}>{c.name}</span>
              <span style={{ fontSize: "13px", color: INK }}>{c.body}</span>
            </div>
          ))}
        </div>

        {error && <span style={{ fontSize: "12px", color: BRAND }}>{error}</span>}

        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", gap: "8px" }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            placeholder="Add a comment"
            style={{ flex: 1, height: "40px", borderRadius: "999px", border: `1px solid ${LINE}`, padding: "0 14px", fontSize: "13px", color: INK, background: WASH }}
          />
          <button
            type="submit"
            disabled={posting || !text.trim()}
            style={{ height: "40px", padding: "0 18px", borderRadius: "999px", border: "none", background: text.trim() ? BRAND : LINE, color: "#fff", fontWeight: 700, cursor: text.trim() ? "pointer" : "not-allowed" }}
          >
            Post
          </button>
        </form>
      </div>
    </div>
  );
}

type FeedSlide = { kind: "video"; article: Article } | { kind: "ad"; ad: SponsoredAd };

function VideoSlide({ article: a, active, commentDelta, onComments }: { article: Article; active: boolean; commentDelta: number; onComments: () => void; key?: React.Key }) {
  const { dataSaver } = usePrefs();
  const [broken, setBroken] = useState(false);
  const playable = a.playbackUrl && !broken;
  return (
    <div style={{ height: "100%", scrollSnapAlign: "start", position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", background: GRADIENT }}>
      {playable
        ? <Player src={a.playbackUrl!} poster={dataSaver ? undefined : a.thumbnailUrl ?? undefined} active={active} dataSaver={dataSaver} onError={() => setBroken(true)} />
        : <>
            {a.thumbnailUrl && !dataSaver && <img src={a.thumbnailUrl} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
            <p role="status" style={{ position: "absolute", top: "42%", left: 0, right: 0, textAlign: "center", color: "#fff", fontSize: 14 }}>{broken ? "This video could not be played." : "The video file is not available yet."}</p>
          </>}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(180deg, rgba(0,0,0,0.3), rgba(0,0,0,0) 35%, rgba(0,0,0,0.75))" }} />
      <FeedRail article={a} commentDelta={commentDelta} onOpenComments={onComments} />
      <div style={{ position: "relative", pointerEvents: "none", padding: "20px 76px 64px 20px", display: "flex", flexDirection: "column", gap: 6, color: "#fff" }}>
        <span style={{ alignSelf: "flex-start", fontSize: 11, fontWeight: 700, background: BRAND, padding: "2px 8px", borderRadius: 999 }}>{a.category}</span>
        <h2 style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.35 }}>{a.headline}</h2>
        <span style={{ fontSize: 12, opacity: 0.85 }}>{[a.creatorName, a.place, a.date].filter(Boolean).join(" · ")}</span>
      </div>
    </div>
  );
}

function VerticalFeed({ items, startIndex, ads, every, embedded, onClose }: { items: Article[]; startIndex: number; ads: SponsoredAd[]; every: number; embedded?: boolean; onClose?: () => void; key?: React.Key }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [commentsFor, setCommentsFor] = useState<Article | null>(null);
  const [commentDelta, setCommentDelta] = useState<Record<string, number>>({});

  const slides = useMemo<FeedSlide[]>(() => {
    const out: FeedSlide[] = [];
    items.forEach((article, i) => {
      out.push({ kind: "video", article });
      if (ads.length && every && (i + 1) % every === 0) out.push({ kind: "ad", ad: ads[((i + 1) / every - 1) % ads.length] });
    });
    return out;
  }, [items, ads, every]);

  useEffect(() => {
    const start = Math.max(0, slides.findIndex((s) => s.kind === "video" && s.article.id === items[startIndex]?.id));
    const el = scroller.current;
    if (el) el.scrollTop = start * el.clientHeight;
    setCurrent(start);
    // Only when opened: a background refresh must not move the reader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIndex]);

  return (
    <div style={{ position: embedded ? "relative" : "fixed", inset: 0, height: embedded ? "100%" : undefined, background: "#000", zIndex: embedded ? 0 : 80, display: "flex", justifyContent: "center" }}>
      {onClose && <button onClick={onClose} aria-label="Close feed" style={{ position: "absolute", top: 16, left: 16, zIndex: 3, width: 40, height: 40, borderRadius: 999, border: "none", background: "rgba(0,0,0,0.5)", color: "#fff", fontSize: 18, cursor: "pointer" }}>✕</button>}
      <div ref={scroller} onScroll={(e) => setCurrent(Math.round(e.currentTarget.scrollTop / Math.max(1, e.currentTarget.clientHeight)))} style={{ width: "100%", maxWidth: 480, height: "100%", overflowY: "auto", scrollSnapType: "y mandatory" }}>
        {slides.map((slide, i) => slide.kind === "ad" ? (
          <div key={`ad-${i}`} style={{ height: "100%", scrollSnapAlign: "start", display: "flex", alignItems: "center", padding: 24, background: "#111", color: "#fff" }} className="portal" data-theme="dark">
            <div style={{ width: "100%" }}><SponsoredCard ad={slide.ad} /></div>
          </div>
        ) : (
          <VideoSlide key={slide.article.id} article={slide.article} active={i === current} commentDelta={commentDelta[slide.article.id] ?? 0} onComments={() => setCommentsFor(slide.article)} />
        ))}
      </div>
      {commentsFor && (
        <CommentsPanel
          article={commentsFor}
          onPosted={() => setCommentDelta((prev) => ({ ...prev, [commentsFor.id]: (prev[commentsFor.id] ?? 0) + 1 }))}
          onClose={() => setCommentsFor(null)}
        />
      )}
    </div>
  );
}

// ---- Search: stories and videos, by category and place ----

function SearchOverlay({ stories, videos, t, onStory, onVideo, onClose }: { stories: Story[]; videos: Article[]; t: (k: TKey) => string; onStory: (s: Story) => void; onVideo: (a: Article) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [place, setPlace] = useState({ stateId: "", districtId: "" });
  const q = text.trim().toLowerCase();
  const active = Boolean(q || category || place.stateId);
  const fits = (x: { category: string; stateId: string; districtId: string }, ...fields: string[]) =>
    (!q || fields.some((f) => f.toLowerCase().includes(q))) && (!category || x.category === category) &&
    (!place.stateId || x.stateId === place.stateId) && (!place.districtId || x.districtId === place.districtId);
  const foundStories = active ? stories.filter((s) => fits(s, s.title, s.summary, s.body, s.category, districtName(s.districtId), stateName(s.stateId))) : [];
  const foundVideos = active ? videos.filter((v) => fits(v, v.headline, v.place, v.category)) : [];
  const categories = [...new Set([...stories, ...videos].map((x) => x.category))].sort();
  return (
    <div role="dialog" aria-modal="true" aria-label={t("searchPh")} style={{ position: "fixed", inset: 0, zIndex: 90, background: WASH, overflowY: "auto" }}>
      <div style={{ maxWidth: 720, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 10 }}>
          <input autoFocus type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("searchPh")} aria-label={t("searchPh")} />
          <button onClick={onClose} aria-label="Close search" style={btn}>✕</button>
        </div>
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        <PlacePicker {...place} onChange={setPlace} t={t} />
        {active && foundStories.length + foundVideos.length === 0 && <p style={{ color: INK_SOFT }}>{t("noStories")}</p>}
        {foundStories.length > 0 && <StoryList stories={foundStories} onOpen={onStory} empty="" />}
        {foundVideos.length > 0 && <VideoGrid items={foundVideos} onOpen={onVideo} />}
      </div>
    </div>
  );
}

// ---- Shell ----

const TABS = ["home", "local", "videos", "global", "more"] as const;
type Tab = (typeof TABS)[number];
const TAB_META: Record<Tab, { label: TKey; path: string }> = {
  home: { label: "navHome", path: "M3 11l9-8 9 8v10h-6v-6H9v6H3z" },
  local: { label: "navLocal", path: "M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.500 7 12 7 12zm0-9.500a2.500 2.500 0 110-5 2.500 2.500 0 010 5z" },
  videos: { label: "navVideos", path: "M4 5h16v14H4zM10 9v6l5-3z" },
  global: { label: "navGlobal", path: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" },
  more: { label: "navMore", path: "M4 6h16M4 12h16M4 18h16" },
};

export default function Portal({ onNavigate, adPlacements = DEFAULT_AD_PLACEMENTS }: { onNavigate?: (screen: "A" | "B" | "C" | "D" | "E") => void; adPlacements?: AdPlacements }) {
  const prefs = usePrefs();
  const t = makeT(prefs.lang);
  const dark = useDark(prefs.theme);
  const [tab, setTab] = useState<Tab>("home");
  const [category, setCategory] = useState("");
  const [videos, setVideos] = useState<Article[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [allAds, setAds] = useState<SponsoredAd[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<{ story: Story; others: Story[] } | null>(null);
  const [feedStart, setFeedStart] = useState<{ items: Article[]; index: number } | null>(null);
  const [service, setService] = useState<UtilityKey | null>(null);
  const [searching, setSearching] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [reporting, setReporting] = useState<Story | null>(null);
  const [placeNote, setPlaceNote] = useState("");
  const main = useRef<HTMLElement>(null);
  // Someone who arrived on a shared link sees that story first, not the setup sheet.
  const [link] = useState(() => (typeof window === "undefined" ? { story: null, video: null } : (() => {
    const p = new URLSearchParams(window.location.search);
    return { story: /^\/news\/([\w-]+)\/?$/.exec(window.location.pathname)?.[1] ?? p.get("story"), video: p.get("video") };
  })()));

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.getFeed({ tenantId: DEFAULT_TENANT, districtId: "", scope: "all", limit: 100 }).then((r) => mapFeed(r.items)),
      loadHomeStories(),
      platform.listLiveAds(DEFAULT_TENANT),
      link.story ? loadStory(link.story) : null,
    ]).then(([v, s, a, linked]) => {
      if (cancelled) return;
      setVideos(v);
      setStories(s);
      setAds(a);
      setLoading(false);
      if (linked) setOpen({ story: linked, others: s });
      const index = link.video ? v.findIndex((x) => x.id === link.video) : -1;
      if (index >= 0) setFeedStart({ items: v, index });
    });
    return () => { cancelled = true; };
  }, [link]);

  // The address bar names the open story, so it can be copied and shared.
  const shownStory = open?.story;
  const hadStory = useRef(false);
  useEffect(() => {
    if (!shownStory && !hadStory.current) return; // a shared link is still loading
    hadStory.current = Boolean(shownStory);
    window.history.replaceState(null, "", shownStory ? `/news/${encodeURIComponent(shownStory.id)}` : "/");
    document.title = shownStory ? `${shownStory.title} | G+ India News` : "G+ India News";
  }, [shownStory]);

  const go = (next: Tab) => {
    setTab(next);
    setCategory("");
    main.current?.scrollTo({ top: 0 });
  };
  const openStory = (story: Story, others: Story[] = stories) => setOpen({ story, others });
  const openVideo = (items: Article[]) => (a: Article) => setFeedStart({ items, index: Math.max(0, items.findIndex((x) => x.id === a.id)) });

  // A story appears once per group, in the reader's language when we have it.
  const mine = useMemo(() => stories.filter((s) => {
    if (!s.group || s.language === prefs.lang) return true;
    const versions = stories.filter((x) => x.group === s.group);
    return !versions.some((x) => x.language === prefs.lang) && versions[0].id === s.id;
  }).sort((a, b) => Number(b.language === prefs.lang) - Number(a.language === prefs.lang) || (b.publishAt ?? 0) - (a.publishAt ?? 0)), [stories, prefs.lang]);

  const here = (x: { stateId: string; districtId: string }) =>
    prefs.allIndia || !prefs.stateId || (prefs.districtId ? x.districtId === prefs.districtId : x.stateId === prefs.stateId);
  const byCategory = <X extends { category: string },>(xs: X[]): X[] => (category ? xs.filter((x) => x.category === category) : xs);
  const localStories = byCategory(mine.filter((s) => (s.kind === "local" || prefs.allIndia || !prefs.stateId) && here(s)));
  const localVideos = byCategory(videos.filter(here));
  const homeStories = byCategory(mine);
  const homeVideos = byCategory(videos);
  const lead = category ? [] : homeStories.filter((s) => s.featured).slice(0, 4);
  const breaking = mine.filter((s) => s.breaking && (s.publishAt ?? 0) > Date.now() - 24 * 3_600_000);
  const alerts = prefs.alerts ? breaking.filter((s) => s.kind === "national" || here(s)) : [];
  const pushPlace = { stateId: prefs.allIndia ? "" : prefs.stateId, districtId: prefs.allIndia ? "" : prefs.districtId };
  useEffect(() => void syncPush(pushPlace).catch((e) => console.warn(e)), [pushPlace.stateId, pushPlace.districtId]);
  const unseen = alerts.filter((s) => (s.publishAt ?? 0) > prefs.alertsSeenAt).length;
  const live = videos.filter((v) => v.isLive);
  const categories = [...new Set([...(tab === "local" ? mine.filter(here) : mine), ...(tab === "local" ? videos.filter(here) : videos)].map((x) => x.category))].sort();
  const areaName = prefs.allIndia || !prefs.stateId ? t("allIndia") : prefs.districtId ? districtName(prefs.districtId) : stateName(prefs.stateId);
  // An ad booked for one place is shown only to readers who chose that place.
  const ads = useMemo(() => allAds.filter((a) => (!a.stateId || a.stateId === prefs.stateId) && (!a.districtId || a.districtId === prefs.districtId)), [allAds, prefs.stateId, prefs.districtId]);
  const every = Math.max(3, adPlacements.frequency);

  const locate = () => {
    setPlaceNote(t("detecting"));
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        const districtId = nearestDistrict(coords.latitude, coords.longitude);
        if (!districtId) return setPlaceNote(t("farAway"));
        setPrefs({ districtId, stateId: stateOfDistrict(districtId), allIndia: false });
        setPlaceNote("");
      },
      () => setPlaceNote(t("farAway")),
      { timeout: 8000, maximumAge: 600_000 },
    );
  };

  const chips = categories.length > 1 && (
    <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "14px 0 4px" }}>
      <button aria-pressed={!category} style={chip(!category)} onClick={() => setCategory("")}>All</button>
      {categories.map((c) => <button key={c} aria-pressed={c === category} style={chip(c === category)} onClick={() => setCategory(c)}>{c}</button>)}
    </div>
  );
  const round: React.CSSProperties = { ...btn, width: 40, padding: 0, position: "relative", display: "grid", placeItems: "center" };

  return (
    <div className="portal" data-theme={dark ? "dark" : "light"} style={{ height: "100%", display: "flex", flexDirection: "column", background: WASH, color: INK, fontFamily: "'Archivo','Anek Bangla','Anek Devanagari',sans-serif" }}>
      <style>{PORTAL_CSS}</style>
      <header style={{ flex: "none", background: PANEL, borderBottom: `1px solid ${LINE}` }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", height: 60, padding: "0 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          {/* The logo is never recoloured, so it always sits on white. */}
          <button onClick={() => go("home")} aria-label="G+ India News, home" style={{ background: "#fff", border: "none", borderRadius: 8, padding: "4px 6px", cursor: "pointer", display: "flex" }}><LogoImage height={36} /></button>
          <div style={{ display: "flex", gap: 8 }}>
            <button style={round} onClick={() => setSearching(true)} aria-label="Search">🔍</button>
            <button style={round} onClick={() => setAlertsOpen(true)} aria-label={`${t("notifications")} (${unseen})`}>
              🔔{unseen > 0 && <span style={{ position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 999, background: BRAND, color: "#fff", fontSize: 11, lineHeight: "18px" }}>{unseen}</span>}
            </button>
            <button style={round} onClick={() => onNavigate?.("A")} aria-label="Account">👤</button>
          </div>
        </div>
        {breaking.length > 0 && tab !== "videos" && (
          <button onClick={() => openStory(breaking[0])} style={{ display: "block", width: "100%", border: "none", background: BRAND, color: "#fff", padding: "9px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
            <strong>{t("breaking")}:</strong> {breaking[0].title}
          </button>
        )}
      </header>

      <main ref={main} style={{ flex: 1, minHeight: 0, overflowY: tab === "videos" ? "hidden" : "auto" }}>
        {tab === "videos" ? (
          videos.length > 0
            ? <VerticalFeed embedded items={videos} startIndex={0} ads={adPlacements.inFeed ? ads : []} every={every} />
            : <p style={{ padding: 48, textAlign: "center", color: INK_SOFT }}>{loading ? "…" : t("noVideos")}</p>
        ) : (
          <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 16px 40px" }}>
            {tab === "home" && (
              <>
                {chips}
                {live.length > 0 && !category && <><Heading>{t("liveNow")}</Heading><VideoGrid items={live} onOpen={openVideo(live)} /></>}
                {lead.length > 0 && <><Heading>{t("topStories")}</Heading><StoryList stories={lead} onOpen={openStory} empty="" /></>}
                <Heading>{t("latest")}</Heading>
                {loading ? <p style={{ color: INK_SOFT }}>…</p> : <StoryList stories={homeStories.filter((s) => !lead.includes(s)).slice(0, 30)} onOpen={openStory} empty={t("noStories")} />}
                {homeVideos.length > 0 && <><Heading>{t("videos")}</Heading><VideoGrid items={homeVideos.slice(0, 12)} onOpen={openVideo(homeVideos)} ads={adPlacements.homeSponsored ? ads : []} every={every} /></>}
                <div style={{ marginTop: 30, display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button style={primary} onClick={() => void installApp().then((ok) => { if (!ok) onNavigate?.("A"); })}>{t("install")}</button>
                </div>
              </>
            )}
            {tab === "local" && (
              <>
                <Heading>{areaName}</Heading>
                <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                  <button aria-pressed={!prefs.allIndia} style={chip(!prefs.allIndia)} onClick={() => setPrefs({ allIndia: false })}>{t("myArea")}</button>
                  <button aria-pressed={prefs.allIndia} style={chip(prefs.allIndia)} onClick={() => setPrefs({ allIndia: true })}>{t("allIndia")}</button>
                  <button style={chip(false)} onClick={locate}>{t("useLoc")}</button>
                </div>
                {placeNote && <p role="status" style={{ fontSize: 13, color: INK_SOFT, marginBottom: 10 }}>{placeNote}</p>}
                {!prefs.allIndia && <PlacePicker stateId={prefs.stateId} districtId={prefs.districtId} onChange={setPrefs} t={t} />}
                {chips}
                <Heading>{t("latest")}</Heading>
                <StoryList stories={localStories} onOpen={openStory} empty={t("noStories")} />
                {localVideos.length > 0 && <><Heading>{t("videos")}</Heading><VideoGrid items={localVideos} onOpen={openVideo(localVideos)} ads={adPlacements.districtPages ? ads : []} every={every} /></>}
              </>
            )}
            {tab === "global" && <GlobalTab onOpen={openStory} />}
            {tab === "more" && <MoreTab stories={stories} onOpen={openStory} onService={setService} onAccount={() => onNavigate?.("A")} onAdvertise={() => onNavigate?.("E")} />}
          </div>
        )}
      </main>

      <nav aria-label="Main" style={{ flex: "none", background: PANEL, borderTop: `1px solid ${LINE}`, paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div style={{ maxWidth: 620, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(5, 1fr)" }}>
          {TABS.map((id) => (
            <button key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined} style={{ minHeight: 58, background: "none", border: "none", cursor: "pointer", color: tab === id ? BRAND : INK_SOFT, fontSize: 12, fontWeight: 700, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={TAB_META[id].path} /></svg>
              {t(TAB_META[id].label)}
            </button>
          ))}
        </div>
      </nav>

      {feedStart && <VerticalFeed items={feedStart.items} startIndex={feedStart.index} ads={adPlacements.inFeed ? ads : []} every={every} onClose={() => setFeedStart(null)} />}
      {service && <div style={{ position: "fixed", inset: 0, zIndex: 70, overflowY: "auto", background: WASH }}><UtilityView service={service} district={areaName} onBack={() => setService(null)} /></div>}
      {searching && <SearchOverlay stories={mine} videos={videos} t={t} onStory={(s) => { setSearching(false); openStory(s); }} onVideo={(v) => { setSearching(false); setFeedStart({ items: videos, index: videos.indexOf(v) }); }} onClose={() => setSearching(false)} />}
      {open && !reporting && <StoryView story={open.story} others={open.others} onOpen={(s) => openStory(s, open.others)} onClose={() => setOpen(null)} onReport={() => setReporting(open.story)} />}
      {reporting && <ComplaintForm story={reporting} onClose={() => setReporting(null)} />}
      {alertsOpen && (
        <div role="dialog" aria-label={t("notifications")} onClick={() => { setAlertsOpen(false); setPrefs({ alertsSeenAt: Date.now() }); }} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(0,0,0,0.45)", padding: "64px 12px 12px" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480, marginLeft: "auto", background: WASH, borderRadius: 16, padding: 16, maxHeight: "80vh", overflowY: "auto" }}>
            <strong style={{ display: "block", marginBottom: 12 }}>{t("notifications")}</strong>
            <PhoneAlerts t={t} {...pushPlace} />
            <StoryList stories={alerts} onOpen={(s) => { setAlertsOpen(false); setPrefs({ alertsSeenAt: Date.now() }); openStory(s); }} empty={t("noAlerts")} />
          </div>
        </div>
      )}
      {!prefs.onboarded && !link.story && !link.video && <Welcome />}
    </div>
  );
}
