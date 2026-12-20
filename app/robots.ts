import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-origin";

// Lets search engines read the public pages and points them at the sitemap.
// Everything behind a sign-in already answers with the sign-in page.
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/ops"] }],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
