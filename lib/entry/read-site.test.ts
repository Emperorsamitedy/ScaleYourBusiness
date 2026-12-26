// The free check's website block (TASKS-TEDI 7): what is said is on the
// page or in its answer; a "we didn't see" only when everything that could
// hold it was read whole; and every way a site can fail ends in one plain
// line. Every fetch is faked; the network is never reached.

import { describe, expect, it } from "vitest";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import { SiteFetchError } from "../site/fetch";
import {
  asksNotToBeListed,
  hintsAtHours,
  hintsAtPrices,
  lacksPhoneSetting,
  pricesToShow,
  readSite,
  siteAddress,
  type SiteReading,
} from "./read-site";

type Fake = Partial<FetchedPage> | Error;

/** A fake web: address → page or error; anything else is a 404. */
function web(pages: Record<string, Fake>) {
  const asked: string[] = [];
  const fetcher: PageFetcher = (url) => {
    asked.push(url);
    const p = pages[url] ?? (url.endsWith("/robots.txt") ? { status: 404 } : undefined);
    if (p instanceof Error) return Promise.reject(p);
    return Promise.resolve({
      url: p?.url ?? url,
      status: p?.status ?? (p ? 200 : 404),
      html: p?.html ?? "",
      headers: { "content-type": "text/html; charset=utf-8", ...p?.headers },
      duration_ms: 1,
    });
  };
  return { fetcher, asked };
}

const FILL_HU =
  "<p>A kávézó a téren van, ahol reggel friss péksütemény, délben leves várja a vendégeket. A kávét magunk pörköljük, a teákat kis termelőktől vesszük. Az asztalokat nem kell lefoglalni, a kutyákat is szívesen látjuk. A teraszon nyáron sokáig lehet ülni, télen pokróc is jár a székekhez. A sütemények egy része glutén nélkül készül, erről a pultnál mindenki szívesen mesél.</p><p>Gyere be, ülj le, és maradj, ameddig jólesik.</p>";
const page = (body: string, head = '<meta name="viewport" content="width=device-width">') =>
  `<!doctype html><html lang="hu"><head><title>Minta</title>${head}</head><body>${body}${FILL_HU}</body></html>`;

const at = "https://minta.hu/";
const LINKS =
  '<nav><a href="/etlap">Étlap</a> <a href="/nyitvatartas">Nyitvatartás</a> <a href="/rolunk">Rólunk</a></nav>';
const cafe = {
  [at]: { html: page(LINKS) },
  "https://minta.hu/etlap": { html: page("<ul><li>Lángos: 1 800 Ft</li></ul>") },
  "https://minta.hu/nyitvatartas": { html: page("<p>H-P 9-18</p>") },
  "https://minta.hu/rolunk": { html: page("") },
};
const read = (pages: Record<string, Fake>, address = "minta.hu", sector = "cafe") =>
  readSite({ address, sector, fetcher: web(pages).fetcher });
const codes = (r: SiteReading | null) => (r?.status === "read" ? r.facts.map((f) => f.code) : r);

describe("the address", () => {
  it("takes what people type, and refuses what is no web address", () => {
    expect(siteAddress("www.minta.hu")).toEqual({ url: "https://www.minta.hu/", host: "minta.hu" });
    expect(siteAddress("http://minta.hu/rolunk")?.url).toBe("https://minta.hu/rolunk");
    for (const bad of ["", "minta", "a@minta.hu", "http://10.0.0.1/", "http://localhost:3000"]) {
      expect(siteAddress(bad), bad).toBeNull();
    }
  });

  it("never opens a social page", async () => {
    const w = web({});
    const r = await readSite({
      address: "https://www.instagram.com/minta",
      sector: "cafe",
      fetcher: w.fetcher,
    });
    expect(r).toEqual({ status: "social", platform: "Instagram" });
    expect(w.asked).toEqual([]);
  });
});

describe("a good site", () => {
  it("a Hungarian café: nothing wrong, its prices read, H-P 9-18 understood", async () => {
    const r = await read(cafe);
    expect(r).toMatchObject({ status: "read", host: "minta.hu", pages: 3, facts: [] });
    if (r?.status !== "read") throw new Error("not read");
    expect(r.looked).toEqual([
      "noindex",
      "insecure",
      "dead_link",
      "no_viewport",
      "hours",
      "prices",
    ]);
    expect(r.prices).toEqual([
      { name: "Lángos", amount_minor: 180_000, currency: "HUF", from: false },
    ]);
  });

  it("a German salon with a sign-in box in its header is still read", async () => {
    const r = await read(
      {
        "https://muster.de/": {
          html: page(
            '<form><input type="password"></form><a href="/preise">Preise</a><p>Mo bis Fr von 9 bis 18 Uhr</p>',
          ),
        },
        "https://muster.de/preise": { html: page("<ul><li>Damenschnitt: 45 €</li></ul>") },
      },
      "muster.de",
      "salon_beauty",
    );
    expect(r).toMatchObject({ status: "read", pages: 2, facts: [] });
  });

  it("asks for nothing that acts like a buyer or a member", async () => {
    const w = web({
      ...cafe,
      [at]: {
        html: page(
          `${LINKS}<a href="/kosar">Kosár</a><a href="/penztar">Pénztár</a><a href="/cart/add?id=1">Kosárba</a><a href="/login">Belépés</a><a href="/checkout">Checkout</a>`,
        ),
      },
    });
    await readSite({ address: "minta.hu", sector: "cafe", fetcher: w.fetcher });
    expect(w.asked.join()).not.toMatch(/kosar|penztar|cart|login|checkout/);
    expect(w.asked.length).toBeLessThan(12);
  });
});

describe("certain facts", () => {
  it("says what the front page and its answer say", async () => {
    const r = await read({
      [at]: {
        html: page(
          '<p>H-P 9-18</p><p>Kávé: 900 Ft</p><a href="/regi">Régi oldal</a>',
          '<meta name="robots" content="noindex, follow">',
        ),
      },
    });
    expect(codes(r)).toEqual(["noindex", "dead_link", "no_viewport"]);
    if (r?.status !== "read") throw new Error("not read");
    expect(r.facts[1]).toEqual({
      code: "dead_link",
      url: "https://minta.hu/regi",
      text: "Régi oldal",
    });
  });

  it("calls a link dead only when it is gone twice", async () => {
    let first = true;
    const w = web({ ...cafe });
    const r = await readSite({
      address: "minta.hu",
      sector: "cafe",
      fetcher: (url) => {
        if (url.endsWith("/rolunk") && first) {
          first = false;
          return Promise.resolve({ url, status: 404, html: "", headers: {}, duration_ms: 1 });
        }
        return w.fetcher(url);
      },
    });
    expect(codes(r)).toEqual([]);
  });

  it("opens a site without https the old way, and says so", async () => {
    const down = new TypeError("fetch failed");
    const r = await read({
      "https://minta.hu/robots.txt": down,
      [at]: down,
      "http://minta.hu/": { html: page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>") },
    });
    expect(codes(r)).toEqual(["insecure"]);
  });

  it("reads robots tags for everyone, not another robot's", () => {
    expect(asksNotToBeListed("", { "x-robots-tag": "noindex" })).toBe(true);
    expect(asksNotToBeListed("", { "x-robots-tag": "otherbot: noindex" })).toBe(false);
    expect(asksNotToBeListed("", { "x-robots-tag": "googlebot: noindex" })).toBe(true);
    expect(asksNotToBeListed('<!-- <meta name="robots" content="noindex"> -->', {})).toBe(false);
    expect(asksNotToBeListed('<meta name="robots" content="index, follow">', {})).toBe(false);
  });

  it("judges the phone setting only on a head it read whole", () => {
    expect(lacksPhoneSetting("<html><head><title>x</title></head>")).toBe(true);
    expect(lacksPhoneSetting("<html><head><title>x")).toBe(false);
    expect(lacksPhoneSetting('<head><meta content="w" name=viewport></head>')).toBe(false);
  });
});

describe("we didn't see", () => {
  const plain = page('<a href="/rolunk">Rólunk</a>');
  const about = { "https://minta.hu/rolunk": { html: page("") } };

  it("is said when every page was read whole and nothing like it is there", async () => {
    expect(codes(await read({ [at]: { html: plain }, ...about }))).toEqual(["hours", "prices"]);
  });

  it("is said only for a trade whose customers look for it", async () => {
    const r = await read({ [at]: { html: plain }, ...about }, "minta.hu", "manufacturing");
    expect(codes(r)).toEqual([]);
  });

  it("is never said of a cut-off page, a garbled one, a short one or an unread one", async () => {
    const cut = plain.replace("</body></html>", "");
    const garbled = plain.replace("kávézó", "k\uFFFDv\uFFFDz\uFFFD");
    const short = '<html><head><meta name="viewport"></head><body>Minta</body></html>';
    for (const [name, html] of Object.entries({ cut, garbled, short })) {
      expect(codes(await read({ [at]: { html }, ...about })), name).toEqual([]);
    }
    const unread = { ...cafe, "https://minta.hu/nyitvatartas": { status: 500 } };
    expect(codes(await read(unread))).toEqual([]);
  });

  it("says the hours may be in a picture when only a picture could hold them", async () => {
    const r = await read({
      ...cafe,
      "https://minta.hu/nyitvatartas": { html: page('<img src="nyitva.jpg">') },
    });
    expect(codes(r)).toEqual(["hours"]);
  });

  it("knows hours however they are written, and doesn't take a phone number for them", () => {
    for (const s of [
      "H-P 9-18",
      "Hétfőtől péntekig 8 órától 16 óráig",
      "Mo-Fr 9:00 – 18:00 Uhr",
      "von 9 bis 18 Uhr",
      "9am to 5pm",
      "lunes a viernes de 9 a 18 h",
      "de 9h à 18h",
      "с 9 до 18",
      "上午9点至下午6点",
      "Nonstop",
    ]) {
      expect(hintsAtHours(`<p>${s}</p>`), s).toBe(true);
    }
    expect(hintsAtHours("<p>Hívjon minket: +36 30 123 4567</p>")).toBe(false);
  });

  it("knows a price however it is written", () => {
    for (const s of [
      "Lángos 1 800 Ft",
      "1800,-",
      "Espresso 590",
      "€ 4.50",
      "4,50 €",
      "от 300 руб",
      '<a href="/etlap.pdf">Étlap</a>',
    ]) {
      expect(hintsAtPrices(`<p>${s}</p>`), s).toBe(true);
    }
    expect(hintsAtPrices("<p>Alapítva 1998-ban, a főtéren.</p>")).toBe(false);
  });
});

describe("when it can't be read", () => {
  const why = async (pages: Record<string, Fake>) => {
    const r = await read(pages);
    return r?.status === "failed" ? r.why : codes(r);
  };

  it("a page drawn by its scripts says it is built so we can't read it", async () => {
    const html =
      '<html><head><meta name="viewport"></head><body><div id="root"></div><script src="a.js"></script></body></html>';
    expect(await why({ [at]: { html } })).toBe("built");
  });

  it("a short page that merely runs a script was read, and isn't called unreadable", async () => {
    const html = `<html><head><meta name="viewport" content="w"></head><body><p>${"Szia, ez egy rövid oldal. ".repeat(5)}</p><script src="s.js"></script></body></html>`;
    const r = await read({ [at]: { html } });
    expect(codes(r)).toEqual([]);
    expect(r).toMatchObject({ pages: 1, looked: ["noindex", "insecure", "no_viewport"] });
  });

  it("robots.txt and a refusal are respected", async () => {
    const robots = {
      html: "User-agent: *\nDisallow: /",
      headers: { "content-type": "text/plain" },
    };
    const w = web({ "https://minta.hu/robots.txt": robots, ...cafe });
    const r = await readSite({ address: "minta.hu", sector: "cafe", fetcher: w.fetcher });
    expect(r).toMatchObject({ status: "failed", why: "refused" });
    expect(w.asked).toEqual(["https://minta.hu/robots.txt"]);
    expect(await why({ [at]: { status: 403 } })).toBe("refused");
  });

  it("a slow site is slow", async () => {
    const slow = Object.assign(new Error("The operation was aborted due to timeout"), {
      name: "TimeoutError",
    });
    expect(
      await why({
        "https://minta.hu/robots.txt": slow,
        [at]: slow,
        "http://minta.hu/robots.txt": slow,
        "http://minta.hu/": slow,
      }),
    ).toBe("slow");
  });

  it("private, unknown and mistyped addresses all get the one answer", async () => {
    const all = await Promise.all(
      [
        new SiteFetchError("the address points into a private network"),
        new SiteFetchError("the address doesn't resolve"),
      ].map((e) =>
        read({
          "https://minta.hu/robots.txt": e,
          [at]: e,
        }),
      ),
    );
    all.push(await read({ [at]: { status: 404 } }));
    for (const r of all) {
      expect(r).toEqual({ status: "failed", host: "minta.hu", why: "unreachable" });
    }
  });
});

describe("the prices shown", () => {
  const offer = (name: string, key = name) => ({
    name,
    key,
    price: { amount_minor: 100_000, currency: "HUF" },
    from: false,
  });

  it("drops what sells nothing, in every language, and stops at three", () => {
    const names = [
      "Kiszállítás",
      "Ajándékutalvány",
      "Versandkosten",
      "Envío",
      "Livraison",
      "Доставка",
      "运费",
      "Free delivery over",
      "Lángos",
      "Kávé",
      "Tea",
      "Leves",
    ];
    const shown = pricesToShow(names.map((n) => offer(n)) as never);
    expect(shown.map((p) => p.name)).toEqual(["Lángos", "Kávé", "Tea"]);
  });
});
