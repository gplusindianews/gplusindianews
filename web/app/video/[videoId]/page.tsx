import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getVideo } from "../../lib/data";
import { Header, Footer } from "../../components/Chrome";
import VideoPlayer from "../../components/VideoPlayer";
import { absUrl, SITE_NAME } from "../../lib/site";

export const revalidate = 300;

type Params = { videoId: string };

function metaDescription(v: NonNullable<Awaited<ReturnType<typeof getVideo>>>): string {
  // Prefer the reporter's own description; fall back to real context, never
  // fabricated copy.
  if (v.description) return v.description.slice(0, 160);
  const bits = [v.districtName || v.place, v.state, v.category].filter(Boolean).join(", ");
  return `${v.headline} — ${bits ? `${bits}. ` : ""}Watch the report on ${SITE_NAME}.`;
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const v = await getVideo(params.videoId);
  if (!v) return { title: "Video not found", robots: { index: false, follow: false } };
  const img = v.thumbnailUrl ?? `https://picsum.photos/seed/gplus-${v.seed}/1200/630`;
  return {
    title: v.headline,
    description: metaDescription(v),
    alternates: { canonical: `/video/${v.id}` },
    openGraph: {
      title: v.headline,
      description: metaDescription(v),
      url: `/video/${v.id}`,
      images: [img],
      type: "video.other",
    },
    twitter: { card: "summary_large_image", title: v.headline, images: [img] },
  };
}

export default async function VideoPage(props: { params: Promise<Params> }) {
  const params = await props.params;
  const v = await getVideo(params.videoId);
  if (!v) notFound();

  const pageUrl = absUrl(`/video/${v.id}`);
  const img = v.thumbnailUrl ?? `https://picsum.photos/seed/gplus-${v.seed}/1200/630`;

  // NewsArticle for the report itself; dates only when Firestore has them —
  // structured data is never fabricated.
  const articleJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: v.headline,
    mainEntityOfPage: pageUrl,
    image: [img],
    publisher: {
      "@type": "NewsMediaOrganization",
      name: SITE_NAME,
      logo: { "@type": "ImageObject", url: absUrl("/logo.svg") },
    },
  };
  if (v.description) articleJsonLd.description = v.description;
  if (v.creatorName) articleJsonLd.author = { "@type": "Person", name: v.creatorName };
  if (v.publishedAtIso) {
    articleJsonLd.datePublished = v.publishedAtIso;
    articleJsonLd.dateModified = v.publishedAtIso;
  }

  // VideoObject only when there is an actual playable video.
  const videoJsonLd: Record<string, unknown> | null = v.playbackUrl
    ? {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: v.headline,
        thumbnailUrl: [img],
        contentUrl: v.playbackUrl,
        ...(v.description ? { description: v.description } : {}),
        ...(v.publishedAtIso ? { uploadDate: v.publishedAtIso } : {}),
      }
    : null;

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absUrl("/") },
      ...(v.districtId
        ? [
            {
              "@type": "ListItem",
              position: 2,
              name: v.districtName || v.districtId,
              item: absUrl(`/gplus/district/${v.districtId}`),
            },
          ]
        : []),
      { "@type": "ListItem", position: v.districtId ? 3 : 2, name: v.headline, item: pageUrl },
    ],
  };

  return (
    <>
      <Header />
      <main className="wrap">
        <article className="detail">
          <VideoPlayer video={v} playbackUrl={v.playbackUrl} />
          <div className="tagrow">
            <span className="pill brand">{v.category}</span>
            {v.districtId && (
              <Link href={`/gplus/district/${v.districtId}`} className="pill">
                {v.districtName}
              </Link>
            )}
          </div>
          <h1>{v.headline}</h1>
          <p style={{ color: "var(--ink-soft)", marginTop: 8 }}>
            {[v.creatorName, v.place].filter(Boolean).join(" · ")}
            {v.date && (
              <>
                {[v.creatorName, v.place].some(Boolean) && " · "}
                {v.publishedAtIso ? <time dateTime={v.publishedAtIso}>{v.date}</time> : v.date}
              </>
            )}
          </p>
          {v.description && (
            <p style={{ marginTop: 16, lineHeight: 1.6, color: "var(--ink-soft)" }}>{v.description}</p>
          )}
        </article>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }} />
        {videoJsonLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(videoJsonLd) }} />
        )}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      </main>
      <Footer />
    </>
  );
}
