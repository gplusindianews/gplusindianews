import type { Metadata } from "next";
import { getVideos } from "../../../lib/data";
import { Header, Chips, Footer } from "../../../components/Chrome";
import { Section } from "../../../components/VideoCard";
import { SITE_NAME } from "../../../lib/site";

export const revalidate = 300;

type Params = { tenant: string; districtId: string };

function title(id: string): string {
  return id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const name = title(params.districtId);
  const videos = await getVideos({ tenantId: params.tenant, districtId: params.districtId, limit: 1 });
  return {
    title: `${name} News — Latest Local Video Reports`,
    description: `Latest video news from ${name} — civic reports, breaking news and local voices on ${SITE_NAME}.`,
    alternates: { canonical: `/${params.tenant}/district/${params.districtId}` },
    // An empty district page is thin content; keep it out of the index (and
    // the sitemap already skips it) until reports exist.
    robots: videos.length === 0 ? { index: false, follow: true } : undefined,
  };
}

export default async function DistrictPage(props: { params: Promise<Params> }) {
  const params = await props.params;
  const videos = await getVideos({ tenantId: params.tenant, districtId: params.districtId, limit: 48 });
  const name = title(params.districtId);

  return (
    <>
      <Header active={name} />
      <main className="wrap">
        <Chips />
        <h1 style={{ fontSize: 20, padding: "16px 0 0" }}>{name} news — latest local video reports</h1>
        <Section title={`News from ${name}`} items={videos} />
        {videos.length === 0 && (
          <p style={{ padding: "40px 0", color: "var(--ink-soft)" }}>
            No videos yet from {name}. Be the first to report — install the app.
          </p>
        )}
      </main>
      <Footer />
    </>
  );
}
