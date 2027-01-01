// The public side of a story: its own web page and the sitemaps, for search
// engines and for the preview card in WhatsApp, Facebook and X.
import { readFileSync } from "node:fs";
import { HttpError, ORIGIN, TENANT, firestore } from "./core.js";

const NAME = "G+ India News";
const CARD = `${ORIGIN}/og.png`; // 1200x630; messengers do not show SVG
const db = firestore(null); // signed out: the rules give published stories only

const ENTITY = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ENTITY[c]);
export const storyUrl = (id) => `${ORIGIN}/news/${id}`;
const web = (url) => (/^https:\/\//.test(url ?? "") ? url : "");
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

/** One published story, or null when it does not exist or is not public. */
export async function publicStory(id) {
  if (!/^[\w-]{1,80}$/.test(id)) return null;
  try {
    const s = await db.get(`articles/${id}`);
    return s?.tenantId === TENANT && s.status === "published" ? s : null;
  } catch (e) {
    if (e instanceof HttpError && e.status === 403) return null;
    throw e;
  }
}
export const publicStories = (limit, kinds = ["local", "national", "global"]) =>
  db.list("articles", [["status", "EQUAL", "published"], ["kind", "IN", kinds], ["publishAt", "LESS_THAN_OR_EQUAL", new Date(Date.now() - 5000)]], ["publishAt", "DESCENDING"], limit);

let shell;
/** The built app page. Without it the story is still a readable page. */
function appShell() {
  try {
    shell ??= readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
  } catch (e) {
    console.error("The app page is missing from this function", e);
  }
  return shell ?? '<!doctype html><html lang="en-IN"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head><body><div id="root"></div></body></html>';
}

/** The app page with this head and, until the app starts, this content. */
function page({ head, body = "", lang }) {
  return appShell()
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta\s+(?:name|property)="(?:description|og:[^"]*|twitter:[^"]*)"[^>]*>/g, "")
    .replace(/<link\s+rel="canonical"[^>]*>/, "")
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace(/<noscript>[\s\S]*?<\/noscript>/, "")
    .replace(/<html lang="[^"]*"/, () => `<html lang="${esc(lang ?? "en-IN")}"`)
    .replace("</head>", () => `${head}</head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
}

export const missingPage = () => page({ head: `<title>Story not found | ${NAME}</title><meta name="robots" content="noindex" />` });

export function storyPage(s, more) {
  const url = storyUrl(s.id);
  const image = web(s.imageUrl);
  const summary = clip(s.summary || s.body || "", 300);
  const author = String(s.authorName || "").replace(/ via (Claude|ChatGPT)$/, "");
  const publisher = { "@type": "NewsMediaOrganization", name: NAME, url: ORIGIN, logo: { "@type": "ImageObject", url: `${ORIGIN}/icons/icon-512.png` } };
  const data = {
    "@context": "https://schema.org", "@type": "NewsArticle", mainEntityOfPage: url, url, headline: clip(s.title, 110), description: summary,
    image: [image || CARD], datePublished: s.publishAt, dateModified: s.updatedAt > s.publishAt ? s.updatedAt : s.publishAt,
    inLanguage: s.language, articleSection: s.category, author: author ? { "@type": "Person", name: author } : publisher, publisher,
  };
  const meta = [
    ["name", "description", summary], ["name", "robots", "max-image-preview:large"],
    ["property", "og:site_name", NAME], ["property", "og:type", "article"], ["property", "og:title", s.title], ["property", "og:description", summary],
    ["property", "og:url", url], ["property", "og:image", image || CARD],
    ...(image ? [] : [["property", "og:image:width", "1200"], ["property", "og:image:height", "630"]]),
    ["property", "og:locale", { hi: "hi_IN", bn: "bn_IN" }[s.language] ?? "en_IN"],
    ["property", "article:published_time", s.publishAt], ["property", "article:section", s.category],
    ["name", "twitter:card", "summary_large_image"], ["name", "twitter:title", s.title], ["name", "twitter:description", summary], ["name", "twitter:image", image || CARD],
  ];
  const head = `<title>${esc(s.title)} | ${NAME}</title><link rel="canonical" href="${url}" />`
    + meta.map(([k, name, value]) => `<meta ${k}="${name}" content="${esc(value)}" />`).join("")
    + `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

  const day = (v) => new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const list = (title, items) => (items.length ? `<h2>${title}</h2><ul>${items.join("")}</ul>` : "");
  const body = `<main style="max-width:720px;margin:0 auto;padding:24px 16px;line-height:1.7"><p><a href="/">${NAME}</a></p><article>`
    + `<h1>${esc(s.title)}</h1><p>${esc(s.authorName || NAME)} · <time datetime="${esc(s.publishAt)}">${esc(day(s.publishAt))}</time>${s.aiAssisted ? " · AI-assisted" : ""}</p>`
    + (image ? `<img src="${esc(image)}" alt="" style="width:100%" />` : "")
    + `<p><strong>${esc(s.summary)}</strong></p>${String(s.body ?? "").split(/\n+/).filter((p) => p.trim()).map((p) => `<p>${esc(p)}</p>`).join("")}`
    + list("Corrections", (s.corrections ?? []).map((c) => `<li>${esc(day(c.at))}: ${esc(c.note)}</li>`))
    + list("Sources", (s.sources ?? []).filter((x) => /^https?:\/\//.test(x.url)).map((x) => `<li><a href="${esc(x.url)}" rel="nofollow noopener">${esc(x.name || x.url)}</a></li>`))
    + `</article>${list("More news", more.map((m) => `<li><a href="/news/${esc(m.id)}">${esc(m.title)}</a></li>`))}</main>`;
  return page({ head, body, lang: s.language });
}

export function sitemap(stories) {
  const entry = (loc, rest = "") => `<url><loc>${esc(loc)}</loc>${rest}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`
    + ["/", "/about.html", "/privacy.html", "/terms.html"].map((p) => entry(ORIGIN + p)).join("")
    + stories.map((s) => entry(storyUrl(s.id), `<lastmod>${esc(s.updatedAt > s.publishAt ? s.updatedAt : s.publishAt)}</lastmod>`)).join("")
    + "</urlset>";
}
/** Google News reads only the last two days. */
export function newsSitemap(stories) {
  const since = new Date(Date.now() - 48 * 3_600_000).toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">`
    + stories.filter((s) => s.publishAt > since).map((s) => `<url><loc>${esc(storyUrl(s.id))}</loc><news:news><news:publication><news:name>${NAME}</news:name><news:language>${esc(s.language)}</news:language></news:publication><news:publication_date>${esc(s.publishAt)}</news:publication_date><news:title>${esc(s.title)}</news:title></news:news></url>`).join("")
    + "</urlset>";
}

/** Answers GET and HEAD; a short shared cache keeps the database reads low. */
export const publicPage = (type, work) => async (req, res) => {
  const answer = (status, text, cache) => {
    res.statusCode = status;
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", cache);
    res.end(req.method === "HEAD" ? undefined : text);
  };
  if (req.method !== "GET" && req.method !== "HEAD") return answer(405, "", "no-store");
  try {
    const { status = 200, text } = await work(new URL(req.url, ORIGIN).searchParams, req.query ?? {});
    answer(status, text, "public, max-age=0, s-maxage=60");
  } catch (e) {
    console.error(e);
    // People still get the app, which loads the story itself; search engines come back later.
    answer(503, type.startsWith("text/html") ? page({ head: `<title>${NAME}</title>` }) : "", "no-store");
  }
};
