/** The site's public origin for search engines and share cards: APP_URL, else the production domain. */
export function siteOrigin(): string {
  const raw = process.env.APP_URL?.trim() ?? "";
  try {
    if (raw) return new URL(raw).origin;
  } catch {
    // fall through to the production domain
  }
  return "https://scalex.hu";
}
