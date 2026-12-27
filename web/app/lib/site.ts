// Single source of truth for the public site URL. Every absolute URL in
// metadata, robots, sitemaps and JSON-LD must come from here — never a
// hard-coded host.
//
// The fallback is the deployment that is live today. When this Next.js app is
// deployed to its production domain, set NEXT_PUBLIC_SITE_URL there; nothing
// else needs to change.
const RAW = process.env.NEXT_PUBLIC_SITE_URL || "https://gplusindianews.vercel.app";

/** Origin without a trailing slash, e.g. https://example.com */
export const SITE_URL = RAW.replace(/\/+$/, "");

export const SITE_NAME = "G+ India News";
export const SITE_TAGLINE = "Sach Ka Saamna, Sach Ke Sath";

/** Absolute URL for a site path. Pass a path starting with "/". */
export function absUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
