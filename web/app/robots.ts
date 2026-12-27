import type { MetadataRoute } from "next";
import { SITE_URL } from "./lib/site";

// Public news pages are crawlable; the only non-content route this app serves
// is the revalidation API. (Blocking a path here is not access control — the
// API is protected by its shared secret, this just keeps crawlers out.)
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/"] },
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/news-sitemap.xml`],
  };
}
