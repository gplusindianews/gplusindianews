import Link from "next/link";
import { getVideos, slug } from "./lib/data";
import { Header, Chips, Tiles, Footer } from "./components/Chrome";
import { Section } from "./components/VideoCard";
import { SITE_NAME, SITE_TAGLINE } from "./lib/site";
import { REGIONS } from "./lib/types";

export const revalidate = 300; // ISR — rebuilt on publish via /api/revalidate

const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT ?? "gplus";
const STATES = new Set(["West Bengal", "Bihar", "Jharkhand", "Delhi", "National"]);

export default async function Home() {
  const all = await getVideos({ tenantId: TENANT, limit: 48 });
  const top = all.filter((v) => v.category === "Breaking" || v.state === "India").slice(0, 5);
  const durgapur = all.filter((v) => v.districtId === "durgapur").slice(0, 5);
  const viral = all.filter((v) => v.category === "Viral").slice(0, 5);
  const kolkata = all.filter((v) => v.districtId === "kolkata").slice(0, 5);

  return (
    <>
      <Header />
      <main className="wrap">
        {/* Crawlable identity block: real H1 + intro that exists in the
            server-rendered HTML, not injected by client JS. */}
        <section className="section" style={{ paddingTop: 16 }}>
          <h1 style={{ fontSize: 22, lineHeight: 1.3 }}>
            {SITE_NAME} — local, district &amp; breaking video news across India
          </h1>
          <p style={{ marginTop: 6, color: "var(--ink-soft)", maxWidth: 720, lineHeight: 1.55 }}>
            {SITE_TAGLINE}. Hyperlocal video reports filed by verified district reporters — civic issues, breaking
            news, politics, weather and more from your neighbourhood.
          </p>
        </section>
        <Chips />
        <Tiles />
        <Section title="Top stories" items={top.length ? top : all.slice(0, 5)} />
        <Section title="Durgapur" items={durgapur} moreHref={`/${TENANT}/district/durgapur`} />
        <Section title="Viral" items={viral} moreHref={`/${TENANT}/tag/viral`} />
        <Section title="Kolkata" items={kolkata} moreHref={`/${TENANT}/district/kolkata`} />
        {all.length === 0 && (
          <p style={{ padding: "24px 0", color: "var(--ink-soft)" }}>
            Fresh reports are on the way. Browse districts and states from the navigation above.
          </p>
        )}
        {/* Internal links to every region page so crawlers can reach the
            listing pages from the homepage even before sections fill in. */}
        <nav aria-label="Browse by region" className="section">
          <h2 style={{ fontSize: 15 }}>Browse news by region</h2>
          <p style={{ marginTop: 8, lineHeight: 2 }}>
            {REGIONS.map((r) => {
              const href = STATES.has(r)
                ? `/${TENANT}/state/${slug(r === "National" ? "India" : r)}`
                : `/${TENANT}/district/${slug(r)}`;
              return (
                <Link key={r} href={href} className="pill" style={{ marginRight: 8 }}>
                  {r} news
                </Link>
              );
            })}
          </p>
        </nav>
      </main>
      <Footer />
    </>
  );
}
