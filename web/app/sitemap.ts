import type { MetadataRoute } from "next";
import { getVideos, slug } from "./lib/data";
import { REGIONS, CHIPS } from "./lib/types";
import { SITE_URL } from "./lib/site";

const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT ?? "gplus";
const STATES = new Set(["West Bengal", "Bihar", "Jharkhand", "Delhi", "National"]);
const MAX_VIDEOS = 1000; // well under the 50k/sitemap limit; split when the archive outgrows it

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // One query drives everything: listing pages are only included when they
  // actually have published content, so we never point crawlers at empty
  // "no videos yet" pages.
  const videos = await getVideos({ tenantId: TENANT, limit: MAX_VIDEOS });

  const newest = videos.find((v) => v.publishedAtIso)?.publishedAtIso;
  const entries: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: newest ? new Date(newest) : undefined, changeFrequency: "hourly", priority: 1 },
  ];

  const districtsWithContent = new Set(videos.map((v) => v.districtId).filter(Boolean));
  const statesWithContent = new Set(videos.map((v) => slug(v.state)).filter(Boolean));
  const categoriesWithContent = new Set(videos.map((v) => slug(v.category)).filter(Boolean));

  const lastFor = (pick: (v: (typeof videos)[number]) => boolean): Date | undefined => {
    const iso = videos.find((v) => pick(v) && v.publishedAtIso)?.publishedAtIso;
    return iso ? new Date(iso) : undefined;
  };

  for (const r of REGIONS) {
    if (STATES.has(r)) {
      const stateSlug = slug(r === "National" ? "India" : r);
      if (!statesWithContent.has(stateSlug)) continue;
      entries.push({
        url: `${SITE_URL}/${TENANT}/state/${stateSlug}`,
        lastModified: lastFor((v) => slug(v.state) === stateSlug),
        changeFrequency: "hourly",
        priority: 0.8,
      });
    } else {
      const districtSlug = slug(r);
      if (!districtsWithContent.has(districtSlug)) continue;
      entries.push({
        url: `${SITE_URL}/${TENANT}/district/${districtSlug}`,
        lastModified: lastFor((v) => v.districtId === districtSlug),
        changeFrequency: "hourly",
        priority: 0.8,
      });
    }
  }

  for (const c of CHIPS) {
    if (!categoriesWithContent.has(slug(c))) continue;
    entries.push({
      url: `${SITE_URL}/${TENANT}/tag/${slug(c)}`,
      lastModified: lastFor((v) => slug(v.category) === slug(c)),
      changeFrequency: "daily",
      priority: 0.6,
    });
  }

  for (const v of videos) {
    entries.push({
      url: `${SITE_URL}/video/${v.id}`,
      lastModified: v.publishedAtIso ? new Date(v.publishedAtIso) : undefined,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  return entries;
}
