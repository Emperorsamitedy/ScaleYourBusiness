import { describe, expect, it } from "vitest";
import { SiteFetchError } from "../site/fetch";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import type { SiteRead } from "./read";
import { READ_LIMITS, productFetcher, readNextPages, readSiteProducts } from "./read";
import { SITE_PRODUCT_LIMITS } from "./types";

const HOME = "https://shop.example/";
type Answer =
  | string
  | { status?: number; html?: string; url?: string; headers?: Record<string, string> }
  | Error;

/** A site of a few addresses; anything else is a 404. */
function site(pages: Record<string, Answer> | ((url: string) => Answer | undefined)) {
  const asked: string[] = [];
  const fetcher: PageFetcher = async (url): Promise<FetchedPage> => {
    asked.push(url);
    const a = typeof pages === "function" ? pages(url) : pages[url];
    if (a instanceof Error) throw a;
    const page = typeof a === "string" ? { html: a } : (a ?? { status: 404 });
    return {
      url: page.url ?? url,
      status: page.status ?? 200,
      html: page.html ?? "",
      headers: page.headers ?? {},
      duration_ms: 1,
    };
  };
  return { fetcher, asked };
}
const run = (
  s: ReturnType<typeof site>,
  over: Partial<Parameters<typeof readSiteProducts>[0]> = {},
) => readSiteProducts({ website: "shop.example", currency: "EUR", fetcher: s.fetcher, ...over });
const products = (r: SiteRead) => (r.why === null ? r.products : []);
const ld = (name: string, price = "10") =>
  `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name, offers: { price, priceCurrency: "EUR" } })}</script>`;
const shopify = (n: number, from = 0) =>
  JSON.stringify({
    products: Array.from({ length: n }, (_, i) => ({
      title: `Item ${from + i}`,
      handle: `i${from + i}`,
      variants: [{ price: "5.00" }],
    })),
  });

describe("a shop's own listing", () => {
  const front = `<script src="https://cdn.shopify.com/x.js"></script><script>Shopify.currency = {"active":"EUR","rate":"1.0"}</script>`;
  const store = (n: number) =>
    site((url) => {
      if (url === HOME) return front;
      if (url === `${HOME}meta.json`)
        return JSON.stringify({ currency: "EUR", published_products_count: n });
      const page = /products\.json\?limit=50&page=(\d+)$/.exec(url)?.[1];
      if (page === undefined) return undefined;
      const from = (Number(page) - 1) * 50;
      return shopify(Math.max(0, Math.min(50, n - from)), from);
    });

  it("gives 6, 60 and 500 products, and says how many more there are past 500", async () => {
    for (const n of [6, 60, 500]) {
      const r = await run(store(n));
      expect(products(r), String(n)).toHaveLength(n);
      expect(r).toMatchObject({ why: null, beyond: 0, rest: [] });
    }
    const big = store(730);
    const r = await run(big);
    expect(products(r)).toHaveLength(SITE_PRODUCT_LIMITS.products);
    expect(r).toMatchObject({ beyond: 230 });
    expect(big.asked.length).toBeLessThan(15);
  });
});

describe("product pages", () => {
  const pages = (n: number, body: (i: number) => string) => ({
    [HOME]: "<p>Welcome</p>",
    [`${HOME}robots.txt`]:
      "User-agent: *\nDisallow: /product/3\nSitemap: https://shop.example/map.xml",
    [`${HOME}map.xml`]: `<sitemapindex><loc>${HOME}posts.xml</loc><loc>${HOME}product-sitemap.xml</loc></sitemapindex>`,
    [`${HOME}product-sitemap.xml`]: `<urlset>${Array.from({ length: n }, (_, i) => `<loc>${HOME}product/${i}</loc>`).join("")}</urlset>`,
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`${HOME}product/${i}`, body(i)])),
  });

  it("opens them from the sitemap, leaves out what robots.txt closes, and keeps the rest for next time", async () => {
    const s = site(pages(150, (i) => ld(`Mug ${i}`)));
    const r = await run(s);
    // /product/3 and /product/30 to 39 are closed; 60 pages were due.
    expect(products(r)).toHaveLength(49);
    expect(s.asked).not.toContain(`${HOME}product/3`);
    expect(s.asked).not.toContain(`${HOME}posts.xml`);
    if (r.why !== null) throw new Error("unread");
    expect(r.rest).toHaveLength(90);
    const more = await readNextPages({ rest: r.rest, fetcher: s.fetcher });
    expect(more.products).toHaveLength(60);
    expect(more.rest).toHaveLength(30);
  });

  it("stops after a few when the pages declare nothing", async () => {
    const s = site(pages(400, () => "<p>nothing here</p>"));
    expect(await run(s)).toEqual({ why: "none" });
    expect(s.asked.filter((u) => u.includes("/product/")).length).toBeLessThanOrEqual(
      READ_LIMITS.trial + READ_LIMITS.at_once,
    );
  });

  it("never makes more requests than its limit, whatever the site lists", async () => {
    const s = site((url) =>
      url.endsWith(".xml")
        ? `<sitemapindex>${Array.from({ length: 900 }, (_, i) => `<loc>${HOME}m${i}.xml</loc>`).join("")}</sitemapindex>`
        : url === HOME
          ? Array.from({ length: 900 }, (_, i) => `<a href="/product/${i}">p</a>`).join("")
          : ld(url),
    );
    await run(s);
    expect(s.asked.length).toBeLessThanOrEqual(READ_LIMITS.requests);
  });
});

describe("a site that can't be read says why", () => {
  const why = async (pages: Record<string, Answer>, website = "shop.example") =>
    (await run(site(pages), { website })).why;

  it("each its own reason", async () => {
    expect(await why({}, "not a site")).toBe("no_address");
    expect(await why({}, "localhost")).toBe("no_address");
    expect(await why({ [`${HOME}robots.txt`]: "User-agent: *\nDisallow: /", [HOME]: "x" })).toBe(
      "refused",
    );
    expect(await why({ [HOME]: { status: 403 } })).toBe("refused");
    expect(await why({ [HOME]: { status: 401 } })).toBe("password");
    expect(await why({ [HOME]: { url: `${HOME}password`, html: '<input type="password">' } })).toBe(
      "password",
    );
    expect(await why({ [HOME]: '<h1>Opening soon</h1><input type="password">' })).toBe("password");
    expect(await why({ [HOME]: { status: 500 } })).toBe("unreachable");
    expect(
      await why({ [`${HOME}robots.txt`]: new SiteFetchError('"shop.example" doesn\'t resolve.') }),
    ).toBe("unreachable");
    expect(await why({ [HOME]: new DOMException("slow", "TimeoutError") })).toBe("slow");
    expect(await why({ [HOME]: "<p>We are a law firm.</p>" })).toBe("none");
  });

  it("a site that never answers is left at the time limit", async () => {
    let now = 0;
    const s = site({});
    const r = await run(s, { clock: () => (now += READ_LIMITS.total_ms) });
    expect(r).toEqual({ why: "slow" });
    expect(s.asked).toEqual([]);
  });

  it("the live reader refuses private and internal addresses", async () => {
    for (const website of [
      "http://127.0.0.1/",
      "http://10.0.0.5",
      "http://169.254.169.254/latest",
      "https://[::ffff:10.0.0.1]/",
      "http://192.168.1.1:8080",
    ]) {
      const r = await readSiteProducts({ website, currency: "EUR", fetcher: productFetcher });
      expect(["private", "no_address"], website).toContain(r.why);
    }
    const s = site({
      [`${HOME}robots.txt`]: new SiteFetchError(
        "that address points inside a private network: refusing to fetch it",
      ),
    });
    expect((await run(s)).why).toBe("private");
  });

  it("a page that sends the reader to another site is not read as this one", async () => {
    const s = site({
      [HOME]: '<a href="/product/1">1</a>',
      [`${HOME}product/1`]: { url: "https://other.example/x", html: ld("Not ours") },
    });
    expect(await run(s)).toEqual({ why: "none" });
  });
});

describe("the model is the last resort", () => {
  const text = `<p>${"Our treatments are given by appointment in a quiet room. ".repeat(4)}</p><p>Hand facial</p>`;
  const model = (calls: string[]) => async (pages: readonly { url: string; text: string }[]) => {
    calls.push(...pages.map((p) => p.url));
    return [{ name: "Hand facial", url: HOME, price: null, from: false }];
  };

  it("is asked once, and only when nothing else was read", async () => {
    const calls: string[] = [];
    expect(products(await run(site({ [HOME]: text }), { model: model(calls) }))).toHaveLength(1);
    expect(calls).toEqual([HOME]);
    const none: string[] = [];
    await run(site({ [HOME]: ld("Mug") + text }), { model: model(none) });
    expect(none).toEqual([]);
  });

  it("its failure is no products, not an error", async () => {
    const r = await run(site({ [HOME]: text }), {
      model: async () => {
        throw new Error("over the allowance");
      },
    });
    expect(r).toEqual({ why: "none" });
  });
});
