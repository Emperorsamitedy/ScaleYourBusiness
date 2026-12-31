// A shop's web address as an owner types it, made whole, and the addresses
// this server must never call. Pure, and safe in the browser: the paste box
// (components/connections/key-kind.ts) holds an address to the same rule.

/** True for a hostname this server must never call. */
export function isForbiddenHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true; // IPv4 literal
  if (h.includes(":") || h.startsWith("[")) return true; // IPv6 literal
  if (!h.includes(".")) return true; // single-label intranet names
  return false;
}

/**
 * The shop's address as it was typed, made whole; null when it can't be a
 * public website. "/shop" is most often the shop's page and not where
 * WordPress lives, so it is dropped, unless `keepShop` asks for it as typed.
 */
export function shopAddress(typed: unknown, keepShop = false): string | null {
  if (typeof typed !== "string" || typed.length > 300) return null;
  const text = typed.trim();
  if (text === "" || /\s/.test(text)) return null;
  // A shop's address is typed without its beginning; http is asked for over https.
  const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text.replace(/^http:\/\//i, "https://")
    : `https://${text}`;
  let url: URL;
  try {
    url = new URL(whole);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (isForbiddenHost(url.hostname)) return null;
  // The WordPress address, not a page of its admin or shop that was copied.
  const page = keepShop
    ? /\/(wp-admin|wp-login\.php)(\/.*)?$/i
    : /\/(wp-admin|wp-login\.php|shop)(\/.*)?$/i;
  return `${url.origin}${url.pathname.replace(page, "").replace(/\/+$/, "")}`;
}
