import type { MetadataRoute } from "next";

// Web app manifest — what makes the "Install App" CTA installable.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "G+ India News",
    short_name: "G+ News",
    description: "Hyperlocal district video news from across India.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#E01B22",
    categories: ["news", "video"],
    icons: [
      { src: "/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
