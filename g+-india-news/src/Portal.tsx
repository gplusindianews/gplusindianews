import React, { useEffect, useMemo, useRef, useState } from "react";
import { AdPlacements, DEFAULT_AD_PLACEMENTS, SponsoredAd } from "./adConfig";
import { LogoImage } from "./BrandLogo";
import { Lang, LANGS, makeT } from "./i18n";
import { nearestDistrict } from "./districts";
import UtilityView, { UTILITY_SERVICES, UtilityKey } from "./Utility";
import { installApp } from "./pwa";
import { firebaseEnabled, api, platform, DEFAULT_TENANT, FeedItem, VideoComment } from "./api";

// ============================================================
// WEB PORTAL — public.app-style desktop news portal (light).
// The public SEO/web surface: region nav, trending tags, quick
// links, and district/category grids of published videos from Firebase.
// ============================================================

const BRAND = "#E01B22";
const INK = "#111418";
const INK_SOFT = "#6B7280";
const LINE = "#E7E9EC";
const PANEL = "#FFFFFF";
const WASH = "#F6F7F9";

type Article = {
  id: string;
  headline: string;
  place: string;
  date: string;
  region: string; // district or "National"
  state: string; // "West Bengal" | "India"
  category: string; // Breaking | Police | Civic | Politics | Viral | Accident | Sports
  seed: string; // deterministic photo seed
  isLive?: boolean;
  likeCount: number;
  commentCount: number;
};

// Map a backend feed item to the portal's Article shape.
function mapFeed(items: FeedItem[]): Article[] {
  return items.map((it) => ({
    id: it.id,
    headline: it.headline,
    place: it.districtId,
    date: it.publishedAt ? new Date(it.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "",
    region: it.districtId,
    state: "",
    category: it.category,
    seed: it.id,
    isLive: it.isLive,
    likeCount: it.likeCount,
    commentCount: it.commentCount,
  }));
}

const REGIONS = [
  "Home",
  "Durgapur",
  "Asansol",
  "Kolkata",
  "Bardhaman",
  "Bankura",
  "West Bengal",
  "Bihar",
  "Jharkhand",
  "Delhi",
  "National",
];

const CHIPS = ["All", "Breaking", "Police", "Civic", "Politics", "Viral", "Accident", "Sports"];

const CATEGORIES: { label: string; emoji: string; bg: string }[] = [
  { label: "Horoscope", emoji: "🔮", bg: "#1F2937" },
  { label: "Panchang", emoji: "📜", bg: "#B45309" },
  { label: "Commodities", emoji: "🧺", bg: "#F59E0B" },
  { label: "Fuel", emoji: "⛽", bg: "#16A34A" },
  { label: "Gold", emoji: "🥇", bg: "#CA8A04" },
  { label: "Weather", emoji: "⛅", bg: "#0EA5E9" },
  { label: "Jobs", emoji: "💼", bg: "#DC2626" },
  { label: "Electricity", emoji: "⚡", bg: "#EAB308" },
  { label: "Schemes", emoji: "🏛️", bg: "#0F7B5A" },
];

const GRADIENTS = [
  "linear-gradient(135deg,#1B2A3D,#33506F)",
  "linear-gradient(135deg,#2E2340,#5B4A7A)",
  "linear-gradient(135deg,#10332C,#1F6B57)",
  "linear-gradient(135deg,#3D1F1F,#7A3B3B)",
  "linear-gradient(135deg,#3A2E12,#6E571F)",
  "linear-gradient(135deg,#122A3A,#255873)",
];

function thumbUrl(seed: string, w = 480, h = 360): string {
  return `https://picsum.photos/seed/gplus-${seed}/${w}/${h}`;
}

function compact(n: number): string {
  return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "K" : String(n);
}

function PlayBadge({ size = 46 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "999px",
        backgroundColor: BRAND,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: "0 4px 14px rgba(224,27,34,0.5)",
      }}
    >
      <svg width={size * 0.4} height={size * 0.4} viewBox="0 0 24 24" fill="#fff" aria-hidden>
        <path d="M8 5v14l11-7z" />
      </svg>
    </div>
  );
}

function Thumb({ seed, tint, radius = 10 }: { seed: string; tint: string; radius?: number; key?: React.Key }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: "4 / 3",
        borderRadius: radius,
        background: tint,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        border: `1px solid ${LINE}`,
      }}
    >
      {!failed && (
        <img
          src={thumbUrl(seed)}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      )}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(0,0,0,0.35))" }} />
      <PlayBadge />
    </div>
  );
}

function VideoCard({ article, tint, onOpen }: { article: Article; tint: string; onOpen: (a: Article) => void; key?: React.Key }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      onClick={() => onOpen(article)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        textAlign: "left",
        background: "none",
        border: "none",
        padding: 0,
        cursor: "pointer",
        color: "inherit",
        transform: hover ? "translateY(-2px)" : "none",
        transition: "transform 140ms ease",
      }}
    >
      <div style={{ boxShadow: hover ? "0 10px 26px rgba(17,20,24,0.18)" : "0 1px 2px rgba(17,20,24,0.06)", borderRadius: "10px", transition: "box-shadow 140ms ease" }}>
        <Thumb seed={article.seed} tint={tint} />
      </div>
      <h3
        style={{
          fontSize: "14px",
          lineHeight: 1.35,
          fontWeight: 600,
          color: INK,
          display: "-webkit-box",
          WebkitLineClamp: 3,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {article.headline}
      </h3>
      <span style={{ fontSize: "12px", color: INK_SOFT }}>
        {article.place} · {article.date}
      </span>
    </button>
  );
}

function SponsoredCard({ ad, tint }: { ad: SponsoredAd; tint: string; key?: React.Key }) {
  const [hover, setHover] = useState(false);
  return (
    <a
      href={ad.url}
      target="_blank"
      rel="noopener noreferrer"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{ display: "flex", flexDirection: "column", gap: "8px", textDecoration: "none", color: "inherit" }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: "4 / 3",
          borderRadius: "10px",
          background: tint,
          overflow: "hidden",
          border: `1px solid ${LINE}`,
          transform: hover ? "translateY(-2px)" : "none",
          boxShadow: hover ? "0 10px 26px rgba(17,20,24,0.16)" : "0 1px 2px rgba(17,20,24,0.06)",
          transition: "transform 140ms ease, box-shadow 140ms ease",
        }}
      >
        <img src={`https://picsum.photos/seed/gplus-${ad.seed}/480/360`} alt="" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <span style={{ position: "absolute", top: "8px", left: "8px", fontSize: "10px", fontWeight: 800, letterSpacing: "0.05em", color: "#111", background: "rgba(255,255,255,0.92)", padding: "2px 7px", borderRadius: "4px" }}>SPONSORED</span>
      </div>
      <h3 style={{ fontSize: "14px", lineHeight: 1.35, fontWeight: 600, color: INK, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{ad.headline}</h3>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <span style={{ fontSize: "12px", color: INK_SOFT }}>{ad.advertiser}</span>
        <span style={{ fontSize: "12px", fontWeight: 700, color: "#fff", background: BRAND, padding: "3px 10px", borderRadius: "999px", whiteSpace: "nowrap" }}>{ad.cta}</span>
      </div>
    </a>
  );
}

function Grid({ items, onOpen, sponsoredEvery, ad }: { items: Article[]; onOpen: (a: Article) => void; sponsoredEvery?: number; ad?: SponsoredAd }) {
  const cells: React.ReactNode[] = [];
  items.forEach((a, i) => {
    cells.push(<VideoCard key={a.id} article={a} tint={GRADIENTS[i % GRADIENTS.length]} onOpen={onOpen} />);
    if (ad && sponsoredEvery && sponsoredEvery > 0 && (i + 1) % sponsoredEvery === 0) {
      cells.push(<SponsoredCard key={`ad-${i}`} ad={ad} tint={GRADIENTS[(i + 3) % GRADIENTS.length]} />);
    }
  });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "22px 18px" }}>
      {cells}
    </div>
  );
}

function SectionHeader({ title, onMore }: { title: string; onMore?: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
      <h2 style={{ fontSize: "22px", fontWeight: 800 }}>{title}</h2>
      {onMore && (
        <button onClick={onMore} style={{ background: "none", border: "none", fontSize: "14px", fontWeight: 700, color: BRAND, cursor: "pointer" }}>
          View More
        </button>
      )}
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", background: PANEL, border: `1px dashed ${LINE}`, borderRadius: "12px" }}>
      <div style={{ fontSize: "34px", marginBottom: "8px" }}>📍</div>
      <h3 style={{ fontSize: "16px", fontWeight: 700, color: INK }}>No videos yet in {label}</h3>
      <p style={{ fontSize: "13px", color: INK_SOFT, marginTop: "4px" }}>Be the first to report from here — sign in and post a video.</p>
    </div>
  );
}

function UtilityPanel({ label, emoji, onBack }: { label: string; emoji: string; onBack: () => void }) {
  return (
    <div style={{ padding: "44px 24px", textAlign: "center", background: PANEL, border: `1px solid ${LINE}`, borderRadius: "12px" }}>
      <div style={{ fontSize: "44px", marginBottom: "10px" }}>{emoji}</div>
      <h3 style={{ fontSize: "20px", fontWeight: 800, color: INK }}>{label}</h3>
      <p style={{ fontSize: "14px", color: INK_SOFT, marginTop: "6px", maxWidth: "460px", marginLeft: "auto", marginRight: "auto" }}>
        {label} for your district is coming soon. We're wiring live data feeds for this section.
      </p>
      <button onClick={onBack} style={{ marginTop: "18px", height: "40px", padding: "0 20px", borderRadius: "999px", border: "none", background: BRAND, color: "#fff", fontWeight: 700, cursor: "pointer" }}>
        Back to news
      </button>
    </div>
  );
}

function DetailModal({ article, onClose, sponsored, onOpenFeed }: { article: Article; onClose: () => void; sponsored?: SponsoredAd | null; onOpenFeed?: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: "640px", maxHeight: "90vh", overflowY: "auto", background: PANEL, borderRadius: "16px", overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,0.4)" }}
      >
        <button
          onClick={() => onOpenFeed?.()}
          style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", background: GRADIENTS[0], display: "flex", alignItems: "center", justifyContent: "center", border: "none", padding: 0, cursor: "pointer" }}
          aria-label="Play in feed"
        >
          {!failed && (
            <img
              src={thumbUrl(article.seed, 960, 540)}
              alt=""
              onError={() => setFailed(true)}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
            />
          )}
          <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.25)" }} />
          <PlayBadge size={66} />
        </button>
        <div style={{ position: "relative" }}>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ position: "absolute", top: "-52px", right: "12px", width: "34px", height: "34px", borderRadius: "999px", border: "none", background: "rgba(0,0,0,0.5)", color: "#fff", cursor: "pointer", fontSize: "16px" }}
          >
            ✕
          </button>
        </div>
        <div style={{ padding: "18px 20px 22px" }}>
          <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "#fff", background: BRAND, padding: "3px 10px", borderRadius: "999px" }}>{article.category}</span>
            <span style={{ fontSize: "11px", fontWeight: 700, color: INK, background: WASH, padding: "3px 10px", borderRadius: "999px", border: `1px solid ${LINE}` }}>{article.region}</span>
          </div>
          <h2 style={{ fontSize: "20px", fontWeight: 800, color: INK, lineHeight: 1.3 }}>{article.headline}</h2>
          <p style={{ fontSize: "13px", color: INK_SOFT, marginTop: "8px" }}>{article.place} · {article.date}</p>
          <p style={{ fontSize: "13px", color: INK_SOFT, marginTop: "14px", lineHeight: 1.5 }}>
            Video playback connects to the reporter feed once the Bunny Stream backend is live. This preview shows how a published
            report appears to readers on the web.
          </p>

          {sponsored && (
            <a
              href={sponsored.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: "flex", gap: "12px", alignItems: "center", marginTop: "18px", padding: "12px", borderRadius: "12px", border: `1px solid ${LINE}`, background: WASH, textDecoration: "none" }}
            >
              <div style={{ position: "relative", width: "96px", flexShrink: 0, aspectRatio: "1 / 1", borderRadius: "8px", overflow: "hidden", background: GRADIENTS[2] }}>
                <img src={thumbUrl(sponsored.seed, 240, 240)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              </div>
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: "10px", fontWeight: 800, letterSpacing: "0.05em", color: INK_SOFT }}>SPONSORED · YOU MIGHT LIKE</span>
                <div style={{ fontSize: "14px", fontWeight: 700, color: INK, lineHeight: 1.3, margin: "4px 0" }}>{sponsored.headline}</div>
                <span style={{ fontSize: "12px", color: INK_SOFT }}>{sponsored.advertiser}</span>
              </div>
              <span style={{ fontSize: "12px", fontWeight: 700, color: "#fff", background: BRAND, padding: "8px 14px", borderRadius: "999px", whiteSpace: "nowrap" }}>{sponsored.cta}</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

// Full-screen vertical "Reels" feed. Videos scroll-snap one per screen; when the
// admin enables in-feed ads, a full-screen Sponsored slide is injected every
// N videos (adPlacements.frequency).
type FeedSlide = { kind: "video"; article: Article } | { kind: "ad"; ad: SponsoredAd };

// Canonical link for one report. The SPA reopens ?video=<id> on load, so a
// shared link lands the reader on the same reel.
function shareUrl(articleId: string): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}${window.location.pathname}?video=${encodeURIComponent(articleId)}`;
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

function VerticalFeed({ items, startIndex, adPlacements, onClose }: { items: Article[]; startIndex: number; adPlacements: AdPlacements; onClose: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [commentsFor, setCommentsFor] = useState<Article | null>(null);
  const [commentDelta, setCommentDelta] = useState<Record<string, number>>({});

  const slides = useMemo<FeedSlide[]>(() => {
    const out: FeedSlide[] = [];
    items.forEach((article, i) => {
      out.push({ kind: "video", article });
    });
    return out;
  }, [items, adPlacements]);

  // Slide index of the starting video (ads before it shift the position).
  const startSlide = useMemo(() => {
    let v = -1;
    for (let i = 0; i < slides.length; i++) {
      if (slides[i].kind === "video") v++;
      if (v === startIndex) return i;
    }
    return 0;
  }, [slides, startIndex]);

  useEffect(() => {
    const el = scroller.current?.children[startSlide] as HTMLElement | undefined;
    el?.scrollIntoView();
  }, [startSlide]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", zIndex: 80, display: "flex", justifyContent: "center" }}>
      <button
        onClick={onClose}
        aria-label="Close feed"
        style={{ position: "absolute", top: "16px", left: "16px", zIndex: 3, width: "40px", height: "40px", borderRadius: "999px", border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", fontSize: "18px", cursor: "pointer" }}
      >
        ✕
      </button>

      <div
        ref={scroller}
        style={{ width: "100%", maxWidth: "480px", height: "100%", overflowY: "auto", scrollSnapType: "y mandatory", background: "#000" }}
      >
        {slides.map((slide, i) => {
          if (slide.kind === "ad") {
            const ad = slide.ad;
            return (
              <div key={`ad-${i}`} style={{ height: "100%", scrollSnapAlign: "start", position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                <img src={thumbUrl(ad.seed, 720, 1280)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.4) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0.85) 100%)" }} />
                <span style={{ position: "absolute", top: "16px", right: "16px", fontSize: "11px", fontWeight: 800, letterSpacing: "0.05em", color: "#111", background: "rgba(255,255,255,0.92)", padding: "3px 10px", borderRadius: "6px" }}>SPONSORED</span>
                <div style={{ position: "relative", padding: "20px", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.85)" }}>{ad.advertiser}</span>
                  <h2 style={{ fontSize: "22px", fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>{ad.headline}</h2>
                  <a href={ad.url} target="_blank" rel="noopener noreferrer" style={{ alignSelf: "flex-start", marginTop: "6px", background: BRAND, color: "#fff", fontWeight: 700, fontSize: "15px", padding: "12px 24px", borderRadius: "999px", textDecoration: "none" }}>
                    {ad.cta} →
                  </a>
                </div>
              </div>
            );
          }
          const a = slide.article;
          return (
            <div key={a.id} style={{ height: "100%", scrollSnapAlign: "start", position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
              <img src={thumbUrl(a.seed, 720, 1280)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0.8) 100%)" }} />
              <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)" }}>
                <PlayBadge size={64} />
              </div>
              <FeedRail article={a} commentDelta={commentDelta[a.id] ?? 0} onOpenComments={() => setCommentsFor(a)} />
              <div style={{ position: "relative", padding: "20px 76px 24px 20px", display: "flex", flexDirection: "column", gap: "6px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <div style={{ width: "34px", height: "34px", borderRadius: "999px", background: BRAND, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700 }}>{a.region[0] ?? "G"}</div>
                  <span style={{ fontSize: "14px", fontWeight: 700, color: "#fff" }}>@{a.region.toLowerCase()}_reporter</span>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#fff", background: BRAND, padding: "2px 8px", borderRadius: "999px" }}>{a.category}</span>
                </div>
                <h2 style={{ fontSize: "16px", fontWeight: 700, color: "#fff", lineHeight: 1.35 }}>{a.headline}</h2>
                <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.8)" }}>{a.place} · {a.date}</span>
              </div>
            </div>
          );
        })}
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

function SearchOverlay({
  query,
  setQuery,
  results,
  placeholder,
  onPick,
  onClose,
}: {
  query: string;
  setQuery: (v: string) => void;
  results: Article[];
  placeholder: string;
  onPick: (a: Article) => void;
  onClose: () => void;
}) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 90, display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "12vh 16px 16px" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "620px", background: PANEL, borderRadius: "14px", overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,0.4)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "14px 16px", borderBottom: `1px solid ${LINE}` }}>
          <span style={{ color: INK_SOFT }}>🔍</span>
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} style={{ flex: 1, border: "none", outline: "none", fontSize: "16px", color: INK, background: "transparent" }} />
          <button onClick={onClose} style={{ background: "none", border: "none", color: INK_SOFT, cursor: "pointer", fontSize: "16px" }}>✕</button>
        </div>
        <div style={{ maxHeight: "60vh", overflowY: "auto" }}>
          {query.trim() === "" ? (
            <div style={{ padding: "24px", color: INK_SOFT, fontSize: "14px" }}>Type to search videos, districts and topics…</div>
          ) : results.length === 0 ? (
            <div style={{ padding: "24px", color: INK_SOFT, fontSize: "14px" }}>No results for “{query}”.</div>
          ) : (
            results.map((a) => (
              <button key={a.id} onClick={() => onPick(a)} style={{ width: "100%", textAlign: "left", display: "flex", gap: "12px", alignItems: "center", padding: "12px 16px", background: "none", border: "none", borderBottom: `1px solid ${LINE}`, cursor: "pointer" }}>
                <img src={`https://picsum.photos/seed/gplus-${a.seed}/120/90`} alt="" style={{ width: 56, height: 42, borderRadius: 6, objectFit: "cover", flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: "14px", fontWeight: 600, color: INK }}>{a.headline}</div>
                  <div style={{ fontSize: "12px", color: INK_SOFT }}>
                    {a.region} · {a.category}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function Portal({
  onNavigate,
  adPlacements = DEFAULT_AD_PLACEMENTS,
}: {
  onNavigate?: (screen: "A" | "B" | "C" | "D" | "E") => void;
  adPlacements?: AdPlacements;
}) {
  const homeAds = {};
  const pageAds = {};
  // Location-first: the feed opens on the user's district (refined by GPS below).
  const [region, setRegion] = useState("Durgapur");
  const [chip, setChip] = useState("All");
  const [service, setService] = useState<UtilityKey | null>(null);
  const [selected, setSelected] = useState<Article | null>(null);
  const [feedStart, setFeedStart] = useState<number | null>(null);
  const [lang, setLang] = useState<Lang>("en");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [located, setLocated] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [feed, setFeed] = useState<Article[]>([]);
  const t = makeT(lang);

  const data = feed;

  // A shared reel link (?video=<id>) opens straight onto that report once the
  // feed it belongs to has loaded.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || data.length === 0 || typeof window === "undefined") return;
    const wanted = new URLSearchParams(window.location.search).get("video");
    if (!wanted) return;
    const idx = data.findIndex((a) => a.id === wanted);
    if (idx < 0) return;
    deepLinked.current = true;
    setFeedStart(idx);
  }, [data]);

  const detectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const d = nearestDistrict(pos.coords.latitude, pos.coords.longitude);
        setLocated(d);
        setRegion(d);
        setService(null);
        setLocating(false);
      },
      () => setLocating(false),
      { timeout: 8000, maximumAge: 600000 },
    );
  };

  // Try to point the feed at the user's district as soon as the app opens.
  useEffect(() => {
    detectLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load the district's published videos from the backend when configured.
  useEffect(() => {
    if (!firebaseEnabled || region === "Home") {
      setFeed([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const res = await api.getFeed({ tenantId: DEFAULT_TENANT, districtId: region.toLowerCase(), scope: "district", limit: 20 });
      if (!cancelled) setFeed(res && Array.isArray(res.items) ? mapFeed(res.items) : []);
    })();
    return () => {
      cancelled = true;
    };
  }, [region]);

  const openFeedAt = (article: Article) => {
    const idx = data.findIndex((x) => x.id === article.id);
    setSelected(null);
    setFeedStart(idx >= 0 ? idx : 0);
  };

  const districtRegions = new Set(["Durgapur", "Asansol", "Kolkata", "Bardhaman", "Bankura", "National"]);

  const filtered = useMemo(() => {
    let list = data;
    if (region !== "Home") {
      list = list.filter((a) => (districtRegions.has(region) ? a.region === region : a.state === region));
    }
    if (chip !== "All") list = list.filter((a) => a.category === chip);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, chip, data]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return data.filter(
      (a) =>
        a.headline.toLowerCase().includes(q) ||
        a.place.toLowerCase().includes(q) ||
        a.region.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, data]);

  const liveArticles = useMemo(() => data.filter((a) => a.isLive), [data]);

  const goSignIn = () => onNavigate?.("A");

  return (
    <div style={{ width: "100%", minHeight: "100%", backgroundColor: WASH, color: INK, fontFamily: "'Archivo','Anek Bangla','Anek Devanagari',sans-serif" }}>
      <style>{`
        @keyframes gpTicker { 0% { transform: translateX(100%); } 100% { transform: translateX(-100%); } }
        @keyframes gpPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
      `}</style>
      {/* Header */}
      <header style={{ position: "sticky", top: 0, zIndex: 20, backgroundColor: PANEL, borderBottom: `1px solid ${LINE}` }}>
        <div style={{ maxWidth: "1400px", margin: "0 auto", height: "64px", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px" }}>
          <button
            onClick={() => { setRegion("Home"); setChip("All"); setService(null); }}
            style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "2px", background: "none", border: "none", cursor: "pointer" }}
          >
            <LogoImage height={40} />
            <span style={{ fontSize: "10px", fontWeight: 700, fontStyle: "italic", color: BRAND, letterSpacing: "0.01em", whiteSpace: "nowrap" }}>
              Sach Ka Saamna, Sach Ke Sath
            </span>
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button onClick={() => setSearchOpen(true)} aria-label="Search" style={{ width: "38px", height: "38px", borderRadius: "999px", border: `1px solid ${LINE}`, background: PANEL, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "16px" }}>
              🔍
            </button>

            {/* Language switcher */}
            <div style={{ display: "flex", border: `1px solid ${LINE}`, borderRadius: "999px", overflow: "hidden" }}>
              {LANGS.map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  style={{ height: "38px", padding: "0 10px", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: 700, background: lang === l.code ? BRAND : PANEL, color: lang === l.code ? "#fff" : INK_SOFT }}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <button onClick={() => setNotifOpen((v) => !v)} aria-label={t("notifications")} style={{ position: "relative", width: "38px", height: "38px", borderRadius: "999px", border: `1px solid ${LINE}`, background: PANEL, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "16px" }}>
              🔔
              <span style={{ position: "absolute", top: "6px", right: "7px", width: "8px", height: "8px", borderRadius: "999px", background: BRAND }} />
            </button>

            <button onClick={goSignIn} aria-label="Sign in" style={{ width: "38px", height: "38px", borderRadius: "999px", border: `1px solid ${LINE}`, background: PANEL, display: "flex", alignItems: "center", justifyContent: "center", color: INK_SOFT, cursor: "pointer" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c0-4 3.5-7 8-7s8 3 8 7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Location + actions bar */}
        <div style={{ borderTop: `1px solid ${LINE}`, background: WASH }}>
          <div style={{ maxWidth: "1400px", margin: "0 auto", padding: "8px 20px", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "13px", fontWeight: 700, color: INK }}>
              📍 {locating ? t("detecting") : region === "Home" ? t("nearYou") : region}
            </span>
            <button onClick={detectLocation} style={{ fontSize: "12px", fontWeight: 600, color: BRAND, background: "none", border: "none", cursor: "pointer" }}>
              {t("useLoc")}
            </button>
            <div style={{ flex: 1 }} />
            <button onClick={() => setFeedStart(0)} style={{ height: "32px", padding: "0 12px", borderRadius: "999px", border: `1px solid ${LINE}`, background: PANEL, color: INK, fontWeight: 700, fontSize: "13px", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px" }}>
              <span style={{ color: BRAND }}>▶</span> {t("reels")}
            </button>
            <button onClick={() => installApp().then((ok) => { if (!ok) goSignIn(); })} style={{ height: "32px", padding: "0 14px", borderRadius: "999px", border: "none", background: BRAND, color: "#fff", fontWeight: 700, fontSize: "13px", cursor: "pointer" }}>
              {t("install")}
            </button>
          </div>
        </div>

        {/* Breaking ticker */}
        <div style={{ background: BRAND, color: "#fff", overflow: "hidden" }}>
          <div style={{ maxWidth: "1400px", margin: "0 auto", padding: "6px 20px", display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ fontSize: "11px", fontWeight: 800, letterSpacing: "0.05em", background: "#fff", color: BRAND, padding: "2px 8px", borderRadius: "4px", flexShrink: 0 }}>
              🔴 {t("breaking")}
            </span>
            <div style={{ overflow: "hidden", whiteSpace: "nowrap", flex: 1 }}>
              <span style={{ display: "inline-block", fontSize: "13px", fontWeight: 600, animation: "gpTicker 22s linear infinite" }}>
                {data.filter((a) => a.category === "Breaking").map((a) => a.headline).join("     •     ")}
              </span>
            </div>
          </div>
        </div>

        {/* Region nav */}
        <nav style={{ borderTop: `1px solid ${LINE}` }}>
          <div style={{ maxWidth: "1400px", margin: "0 auto", padding: "0 12px", display: "flex", gap: "4px", overflowX: "auto" }}>
            {REGIONS.map((r) => {
              const on = r === region && !service;
              return (
                <button
                  key={r}
                  onClick={() => { setRegion(r); setService(null); }}
                  style={{
                    flex: "none",
                    background: "none",
                    border: "none",
                    padding: "14px 12px",
                    fontSize: "14px",
                    fontWeight: on ? 700 : 500,
                    color: on ? BRAND : INK,
                    borderBottom: on ? `3px solid ${BRAND}` : "3px solid transparent",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                  }}
                >
                  {r === "Home" ? "HOME" : r}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main style={{ maxWidth: "1400px", margin: "0 auto", padding: "0 20px 48px" }}>
        {/* Trending tags → category filter */}
        <div style={{ display: "flex", gap: "10px", overflowX: "auto", padding: "14px 0", borderBottom: `1px solid ${LINE}` }}>
          {CHIPS.map((t) => {
            const on = t === chip;
            return (
              <button
                key={t}
                onClick={() => { setChip(t); setService(null); }}
                style={{
                  flex: "none",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: on ? "#fff" : INK,
                  background: on ? BRAND : WASH,
                  border: `1px solid ${on ? BRAND : LINE}`,
                  borderRadius: "999px",
                  padding: "7px 14px",
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                }}
              >
                {t}
              </button>
            );
          })}
        </div>

        {/* Category quick links */}
        <div style={{ display: "flex", gap: "18px", overflowX: "auto", padding: "20px 0" }}>
          {UTILITY_SERVICES.map((c) => (
            <button
              key={c.key}
              onClick={() => setService(c.key)}
              style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "8px", width: "72px", background: "none", border: "none", cursor: "pointer", color: INK }}
            >
              <div style={{ width: "62px", height: "62px", borderRadius: "16px", background: c.bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "26px" }}>{c.emoji}</div>
              <span style={{ fontSize: "12px", fontWeight: 600, textAlign: "center", lineHeight: 1.2 }}>{c.label}</span>
            </button>
          ))}
        </div>

        {/* Live now */}
        {liveArticles.length > 0 && (
          <section style={{ marginTop: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px", fontWeight: 800, color: "#fff", background: BRAND, padding: "4px 10px", borderRadius: "999px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#fff", animation: "gpPulse 1.2s infinite" }} /> {t("liveNow")}
              </span>
            </div>
            <div style={{ display: "flex", gap: "12px", overflowX: "auto", paddingBottom: "4px" }}>
              {liveArticles.map((a) => (
                <button key={a.id} onClick={() => openFeedAt(a)} style={{ flex: "none", width: "220px", textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
                  <div style={{ position: "relative", width: "100%", aspectRatio: "16/9", borderRadius: "10px", overflow: "hidden", border: `1px solid ${LINE}` }}>
                    <img src={thumbUrl(a.seed, 400, 225)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                    <span style={{ position: "absolute", top: 8, left: 8, fontSize: 10, fontWeight: 800, color: "#fff", background: BRAND, padding: "2px 8px", borderRadius: 4 }}>● {t("live")}</span>
                  </div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: INK, marginTop: "6px" }}>{a.headline}</div>
                  <div style={{ fontSize: "12px", color: INK_SOFT }}>{a.region}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Body */}
        {region === "Home" && chip === "All" ? (
          // Curated home: sections like public.app
          <>
            <section style={{ marginTop: "12px" }}>
              <SectionHeader title={t("topStories")} />
              <Grid items={data.filter((a) => a.category === "Breaking" || a.region === "National").slice(0, 5)} onOpen={setSelected} {...homeAds} />
            </section>
            {["Durgapur", "Viral", "Kolkata"].map((title) => {
              const items =
                title === "Viral"
                  ? data.filter((a) => a.category === "Viral")
                  : data.filter((a) => a.region === title);
              if (items.length === 0) return null;
              return (
                <section key={title} style={{ marginTop: "28px" }}>
                  <SectionHeader title={title} onMore={() => (title === "Viral" ? setChip("Viral") : setRegion(title))} />
                  <Grid items={items} onOpen={setSelected} {...homeAds} />
                </section>
              );
            })}
          </>
        ) : (
          <section style={{ marginTop: "16px" }}>
            <SectionHeader title={chip !== "All" ? `${chip}${region !== "Home" ? " · " + region : ""}` : region} />
            {filtered.length > 0 ? <Grid items={filtered} onOpen={setSelected} {...pageAds} /> : <EmptyState label={region === "Home" ? chip : region} />}
          </section>
        )}
      </main>

      <footer style={{ borderTop: `1px solid ${LINE}`, backgroundColor: PANEL }}>
        <div style={{ maxWidth: "1400px", margin: "0 auto", padding: "24px 20px", display: "flex", flexWrap: "wrap", gap: "8px 20px", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: "13px", color: INK_SOFT }}>© 2026 G+ India News · Hyperlocal district video news</span>
          <div style={{ display: "flex", gap: "18px" }}>
            <button onClick={() => onNavigate?.("E")} style={{ background: "none", border: "none", fontSize: "13px", color: BRAND, fontWeight: 700, cursor: "pointer" }}>Advertise with us</button>
            <button onClick={goSignIn} style={{ background: "none", border: "none", fontSize: "13px", color: INK_SOFT, cursor: "pointer" }}>Reporter login</button>
            {[
              { label: "About", href: "/about.html" },
              { label: "Terms", href: "/terms.html" },
              { label: "Privacy", href: "/privacy.html" },
            ].map((l) => (
              <a key={l.label} href={l.href} style={{ fontSize: "13px", color: INK_SOFT, textDecoration: "none" }}>{l.label}</a>
            ))}
          </div>
        </div>
      </footer>

      {selected && (
        <DetailModal
          article={selected}
          onClose={() => setSelected(null)}
          sponsored={null}
          onOpenFeed={() => openFeedAt(selected)}
        />
      )}

      {feedStart !== null && (
        <VerticalFeed items={data} startIndex={feedStart} adPlacements={adPlacements} onClose={() => setFeedStart(null)} />
      )}

      {service && (
        <div style={{ position: "fixed", inset: 0, zIndex: 70, overflowY: "auto", background: WASH }}>
          <UtilityView service={service} district={region} onBack={() => setService(null)} />
        </div>
      )}

      {searchOpen && (
        <SearchOverlay
          query={query}
          setQuery={setQuery}
          results={searchResults}
          placeholder={t("searchPh")}
          onPick={(a) => {
            setSearchOpen(false);
            setQuery("");
            setSelected(a);
          }}
          onClose={() => {
            setSearchOpen(false);
            setQuery("");
          }}
        />
      )}

      {notifOpen && (
        <>
          <div onClick={() => setNotifOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div style={{ position: "fixed", top: "62px", right: "20px", width: "330px", maxWidth: "90vw", background: PANEL, border: `1px solid ${LINE}`, borderRadius: "12px", boxShadow: "0 20px 60px rgba(0,0,0,0.25)", zIndex: 41, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: `1px solid ${LINE}`, fontWeight: 700, fontSize: "14px", color: INK }}>{t("notifications")}</div>
            <div style={{ padding: "18px 16px", color: INK_SOFT, fontSize: "13px" }}>No notifications yet.</div>
          </div>
        </>
      )}
    </div>
  );
}
