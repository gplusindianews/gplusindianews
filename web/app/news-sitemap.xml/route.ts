import { getVideos } from "../lib/data";
import { SITE_URL, SITE_NAME } from "../lib/site";

const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT ?? "gplus";
const TWO_DAYS_MS = 48 * 60 * 60 * 1000;

export const revalidate = 300;

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Google News sitemap. News sitemaps must only carry articles from the last
 * 48 hours, so this is a rolling window over published reports with a real
 * publication timestamp — an empty urlset is valid when nothing is recent.
 */
export async function GET() {
  const videos = await getVideos({ tenantId: TENANT, limit: 1000 });
  const cutoff = Date.now() - TWO_DAYS_MS;
  const recent = videos.filter(
    (v) => v.publishedAtIso && new Date(v.publishedAtIso).getTime() >= cutoff && v.headline,
  );

  const items = recent
    .map(
      (v) => `  <url>
    <loc>${SITE_URL}/video/${xmlEscape(v.id)}</loc>
    <news:news>
      <news:publication>
        <news:name>${xmlEscape(SITE_NAME)}</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${v.publishedAtIso}</news:publication_date>
      <news:title>${xmlEscape(v.headline)}</news:title>
    </news:news>
  </url>`,
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${items}
</urlset>
`;

  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
