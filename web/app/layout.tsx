import type { Metadata } from "next";
import "./globals.css";
import { SITE_URL, SITE_NAME, SITE_TAGLINE, absUrl } from "./lib/site";

const DESC = `${SITE_TAGLINE}. Hyperlocal district video news from across India — civic reports, breaking news and voices from your neighbourhood.`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} | Latest Local, District & Breaking News Across India`,
    template: `%s · ${SITE_NAME}`,
  },
  description: DESC,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  openGraph: {
    siteName: SITE_NAME,
    title: `${SITE_NAME} | Latest Local, District & Breaking News Across India`,
    description: DESC,
    type: "website",
    locale: "en_IN",
    url: "/",
    images: [{ url: "/logo.svg" }],
  },
  twitter: { card: "summary_large_image", title: SITE_NAME, description: DESC },
  robots: { index: true, follow: true },
};

// Publisher identity for search engines. Kept to fields that are actually
// true for this site — no fabricated social profiles or contact points.
const publisherJsonLd = {
  "@context": "https://schema.org",
  "@type": "NewsMediaOrganization",
  name: SITE_NAME,
  alternateName: SITE_TAGLINE,
  url: SITE_URL,
  logo: { "@type": "ImageObject", url: absUrl("/logo.svg") },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@400;600&family=Anek+Devanagari:wght@400;600;700&family=Archivo:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(publisherJsonLd) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
