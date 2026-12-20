import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-origin";

// The public pages, the ones a person can open without signing in.
const PUBLIC_PAGES = ["", "/pricing", "/idea", "/signup", "/login", "/privacy", "/terms"];

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return PUBLIC_PAGES.map((path) => ({
    url: `${origin}${path}`,
    changeFrequency: "weekly",
    priority: path === "" ? 1 : 0.6,
  }));
}
