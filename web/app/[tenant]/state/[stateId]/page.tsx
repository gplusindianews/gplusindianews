import type { Metadata } from "next";
import { getVideos } from "../../../lib/data";
import { Header, Chips, Footer } from "../../../components/Chrome";
import { Section } from "../../../components/VideoCard";
import { SITE_NAME } from "../../../lib/site";

export const revalidate = 300;

type Params = { tenant: string; stateId: string };

function title(id: string): string {
  return id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const name = title(params.stateId);
  const videos = await getVideos({ tenantId: params.tenant, state: params.stateId, limit: 1 });
  return {
    title: `${name} News — District Video Reports`,
    description: `Video news from districts across ${name} on ${SITE_NAME}.`,
    alternates: { canonical: `/${params.tenant}/state/${params.stateId}` },
    robots: videos.length === 0 ? { index: false, follow: true } : undefined,
  };
}

export default async function StatePage(props: { params: Promise<Params> }) {
  const params = await props.params;
  const videos = await getVideos({ tenantId: params.tenant, state: params.stateId, limit: 48 });
  const name = title(params.stateId);

  return (
    <>
      <Header active={name} />
      <main className="wrap">
        <Chips />
        <h1 style={{ fontSize: 20, padding: "16px 0 0" }}>{name} news — district video reports</h1>
        <Section title={`${name} news`} items={videos} />
        {videos.length === 0 && (
          <p style={{ padding: "40px 0", color: "var(--ink-soft)" }}>No videos yet from {name}.</p>
        )}
      </main>
      <Footer />
    </>
  );
}
