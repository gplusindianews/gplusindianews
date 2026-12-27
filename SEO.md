# SEO architecture & runbook

## Current architecture

Two frontends share this repo:

| App | Path | Rendering | Deployed? |
|---|---|---|---|
| Reader/reporter app | `g+-india-news/` | Vite SPA, client-only, single URL | **Yes** — root `vercel.json` → https://gplusindianews.vercel.app |
| Public news site | `web/` | Next.js 14, ISR + SSR | Not yet |

The SPA has no per-article URLs, so it can never rank individual reports.
The Next.js app is built exactly for that (per-video pages, district/state/tag
pages, metadata, structured data, sitemaps) — it just is not deployed.

## Chosen approach

**Keep the SPA deployed untouched; make `web/` production-ready and deploy it
as a second Vercel project.** Replacing the SPA was rejected (it carries auth,
onboarding, moderation, admin and advertiser flows the Next.js app does not
have), and mixing both frameworks in one Vercel project is fragile.

Target end state:

- `web/` → main public domain (crawlable news site)
- SPA → `app.` subdomain (or keeps the current URL)
- The SPA's "Install App" / deep links can point at each other later.

## Deploying `web/` (one-time)

1. Vercel → **Add New Project** → import this repo again.
2. **Root Directory:** `web` · Framework preset: Next.js (auto).
3. Environment variables:
   - `NEXT_PUBLIC_SITE_URL` = the real production URL of *this* project
   - `FIREBASE_SERVICE_ACCOUNT` = service-account JSON, single line
     (Firebase Console → Project settings → Service accounts → Generate key)
   - `FIREBASE_PROJECT_ID` = `gplusindianews-95a4b` (optional, default)
   - `VERCEL_REVALIDATE_SECRET` = same value as the backend secret
   - `NEXT_PUBLIC_DEFAULT_TENANT` = `gplus` (optional, default)
4. Deploy, then set the backend param `VERCEL_REVALIDATE_URL` to
   `https://<this-project-domain>/api/revalidate` so publishes rebuild pages.

Never commit the service-account JSON; it lives only in Vercel env vars.

## Site URL configuration

All absolute URLs come from `web/app/lib/site.ts` (`NEXT_PUBLIC_SITE_URL`,
fallback `https://gplusindianews.vercel.app`, trailing slash stripped). The old
hard-coded `news-channel-one.vercel.app` is gone. The Vite app's canonical/OG
URLs are static in `g+-india-news/index.html` — update them if the SPA moves
domains.

## What is indexed

- Homepage, video pages, and district/state/tag pages **that have published
  content**. Empty listing pages return `noindex, follow` and are excluded
  from the sitemap until reports exist (no doorway/thin pages).
- `/sitemap.xml` — homepage + populated listings + up to 1000 newest published
  videos, with real `lastModified` from `publishedAt`. Split into multiple
  sitemaps when the archive outgrows this.
- `/news-sitemap.xml` — Google News format, rolling 48-hour window of
  published reports with real timestamps.
- Firestore reads only ever query `status == "published"`; drafts, moderation
  queues and profiles are never exposed. Missing credentials degrade to an
  empty feed, never an error page.

## Structured data

- Site-wide `NewsMediaOrganization` (layout).
- Per video: `NewsArticle` (+ author/dates only when Firestore has them),
  `VideoObject` only when a playable `playbackUrl` exists (ISO `uploadDate`),
  and `BreadcrumbList`. Display dates stay human ("24 Aug 2026"); machine
  dates are ISO from `publishedAtIso`.

## URL structure

`/video/{id}` is kept as the canonical article URL — existing shared links
keep working and nothing double-indexes. Slug URLs
(`/news/{state}/{district}/{headline-slug}`) would need a `slug` field written
at publish time plus 301s from the old URLs; do that as a follow-up in
`onVideoPublished`, not by breaking current URLs.

## Search Console checklist

1. Verify the domain property (DNS TXT) in Google Search Console.
2. Submit `https://<domain>/sitemap.xml` and `https://<domain>/news-sitemap.xml`.
3. URL-Inspect the homepage and one video page; request indexing.
4. Rich Results test on a video page (NewsArticle + VideoObject should pass
   once real `publishedAt` data exists).
5. Google News: publisher eligibility is applied for via Publisher Center —
   inclusion is Google's decision, not guaranteed by any of this.

## Known limitations

- The SPA remains client-rendered; its single URL ranks only for brand terms.
  Real article SEO comes from deploying `web/`.
- `web/` currently uses `picsum.photos` placeholders when a video has no
  thumbnail; replace with a branded OG image asset for production polish.
- OG image is an SVG logo; some scrapers prefer raster — add a 1200×630 PNG
  when brand assets exist.

## Rollback

The SPA deployment is untouched by this branch. If the `web/` project
misbehaves, delete that Vercel project (or point the domain back); nothing in
the SPA depends on it. Reverting the branch restores the previous metadata.
