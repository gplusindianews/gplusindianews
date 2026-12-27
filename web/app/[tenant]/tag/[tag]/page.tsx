import type { Metadata } from "next";
import { getVideos } from "../../../lib/data";
import { Header, Chips, Footer } from "../../../components/Chrome";
import { Section } from "../../../components/VideoCard";
import { SITE_NAME } from "../../../lib/site";

export const revalidate = 300;

type Params = { tenant: string; tag: string };

function title(id: string): string {
  return id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const name = title(params.tag);
  const videos = await getVideos({ tenantId: params.tenant, category: params.tag, limit: 1 });
  return {
    title: `${name} News — Video Updates`,
    description: `${name} video news and updates on ${SITE_NAME}.`,
    alternates: { canonical: `/${params.tenant}/tag/${params.tag}` },
    robots: videos.length === 0 ? { index: false, follow: true } : undefined,
  };
}

export default async function TagPage(props: { params: Promise<Params> }) {
  const params = await props.params;
  const videos = await getVideos({ tenantId: params.tenant, category: params.tag, limit: 48 });
  const name = title(params.tag);

  return (
    <>
      <Header />
      <main className="wrap">
        <Chips active={name} />
        <h1 style={{ fontSize: 20, padding: "16px 0 0" }}>{name} news</h1>
        <Section title={name} items={videos} />
        {videos.length === 0 && (
          <p style={{ padding: "40px 0", color: "var(--ink-soft)" }}>No {name} videos right now.</p>
        )}
      </main>
      <Footer />
    </>
  );
}
