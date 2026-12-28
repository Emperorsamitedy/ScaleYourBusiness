// "Which website is yours?" (task 120): what a Google account can see, said as
// websites. Pure: ./login.ts reads the lists, this puts them together.
//
// Google keeps a business's visitors (an Analytics property) and its searches
// (a Search Console site) apart, under names an owner never chose. One website
// is one choice here, with whichever of the two Google has for it.

export interface PropertySeen {
  id: string;
  name: string;
  /** The websites it measures; null when that wasn't looked up. */
  addresses: string[] | null;
}

export interface Website {
  /** What the browser sends back; looked up again in Google's own list. */
  id: string;
  /** Its address without www, or the property's own name where Google holds no address. */
  name: string;
  /** The Analytics property's name, where it says more than the address. */
  property_name: string | null;
  property_id: string | null;
  site_url: string | null;
  /** It is the address this business gave ScaleX. */
  own: boolean;
}

/** Pure: an address's host in small letters without www; null when it holds none. */
export function hostOf(address: string): string | null {
  const text = address.trim().replace(/^sc-domain:/i, "");
  if (text === "") return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** How well a Search Console site covers a host: smaller is better, null not at all. */
function coverage(site: string, host: string): number | null {
  const at = hostOf(site);
  if (at === null) return null;
  if (site.toLowerCase().startsWith("sc-domain:")) {
    return at === host ? 0 : host.endsWith(`.${at}`) ? 3 : null;
  }
  if (at !== host) return null;
  const url = new URL(site);
  if (url.pathname !== "/") return 4;
  return url.protocol === "https:" ? 1 : 2;
}

function bestSite(sites: readonly string[], host: string): string | null {
  const ranked = sites
    .map((site) => ({ site, rank: coverage(site, host) }))
    .filter((s): s is { site: string; rank: number } => s.rank !== null)
    .sort((a, b) => a.rank - b.rank || (a.site < b.site ? -1 : 1));
  return ranked[0]?.site ?? null;
}

const idOf = (property: string | null, site: string | null) => `${property ?? ""}|${site ?? ""}`;

/**
 * Pure: the websites to choose from, this business's own first. A property
 * that only measures an app is left out; one whose address isn't known is
 * listed by its name.
 */
export function websitesFrom(args: {
  properties: readonly PropertySeen[];
  sites: readonly string[];
  /** The business's own web address, as its owner gave it. */
  ownAddress: string | null;
}): Website[] {
  const own = args.ownAddress === null ? null : hostOf(args.ownAddress);
  const out: Website[] = [];
  const covered = new Set<string>();
  for (const p of args.properties) {
    if (p.addresses !== null && p.addresses.length === 0) continue;
    const hosts = (p.addresses ?? []).map(hostOf).filter((h): h is string => h !== null);
    const host = hosts.find((h) => h === own) ?? hosts[0] ?? null;
    const site = host === null ? null : bestSite(args.sites, host);
    if (host !== null) covered.add(host);
    const name = p.name.trim();
    out.push({
      id: idOf(p.id, site),
      name: host ?? (name || p.id),
      property_name: host !== null && name !== "" && hostOf(name) !== host ? name : null,
      property_id: p.id,
      site_url: site,
      own: host !== null && host === own,
    });
  }
  for (const site of args.sites) {
    const host = hostOf(site);
    if (host === null || covered.has(host)) continue;
    covered.add(host);
    const best = bestSite(args.sites, host) ?? site;
    out.push({
      id: idOf(null, best),
      name: host,
      property_name: null,
      property_id: null,
      site_url: best,
      own: host === own,
    });
  }
  // Two properties for one address are told apart by the names Google has for them.
  for (const w of out) {
    if (w.property_id === null || out.filter((o) => o.name === w.name).length < 2) continue;
    const seen = args.properties.find((p) => p.id === w.property_id);
    w.property_name = seen?.name.trim() || w.property_id;
  }
  const both = (w: Website) => w.property_id !== null && w.site_url !== null;
  return out.sort(
    (a, b) =>
      Number(b.own) - Number(a.own) ||
      Number(both(b)) - Number(both(a)) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

/** Pure: the one to have chosen already: the business's own, or the only one there is. */
export function preselected(websites: readonly Website[]): string | null {
  const own = websites.filter((w) => w.own);
  if (own.length > 0) return own[0]?.id ?? null;
  return websites.length === 1 ? (websites[0]?.id ?? null) : null;
}
