// The free check's website block (TASKS-TEDI 7): what is said is on the
// page or in its answer; a "we didn't see" only when everything that could
// hold it was read whole; and every way a site can fail ends in one plain
// line. Every fetch is faked; the network is never reached.

import { describe, expect, it } from "vitest";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import { SiteFetchError } from "../site/fetch";
import { tidyHtml } from "../site/tidy";
import {
  asksNotToBeListed,
  hoursOn,
  lacksPhoneSetting,
  pricesOn,
  pricesToShow,
  readSite,
  refuseSocial,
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

/** A site whose https ends in this error and that answers over http. */
const onlyHttp = (error: Error): Record<string, Fake> => ({
  "https://minta.hu/robots.txt": error,
  [at]: error,
  "http://minta.hu/": { html: page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>") },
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
    for (const code of ["ECONNREFUSED", "ECONNRESET"]) {
      const r = await read(onlyHttp(new TypeError("fetch failed", { cause: { code } })));
      expect(codes(r), code).toEqual(["insecure"]);
    }
    const both = { errors: [{ code: "ECONNREFUSED" }, { code: "ECONNREFUSED" }] };
    expect(codes(await read(onlyHttp(new TypeError("fetch failed", { cause: both }))))).toEqual([
      "insecure",
    ]);
  });

  it("says it too when https itself sends people on to http", async () => {
    const r = await read({
      [at]: { url: "http://minta.hu/", html: page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>") },
    });
    expect(codes(r)).toEqual(["insecure"]);
  });

  it("claims nothing about https after a slow answer or a certificate only we refuse", async () => {
    for (const error of [
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      }),
      new TypeError("fetch failed", { cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" } }),
      new TypeError("fetch failed", {
        cause: { errors: [{ code: "ECONNREFUSED" }, { code: "ETIMEDOUT" }] },
      }),
    ]) {
      const r = await read(onlyHttp(error));
      expect(r).toMatchObject({ status: "read", facts: [] });
      expect(r?.status === "read" && r.looked).not.toContain("insecure");
    }
  });

  it("leaves Cloudflare's hidden email links alone: they work for every visitor", async () => {
    const w = web({
      [at]: {
        html: page(
          `${LINKS}<a href="/cdn-cgi/l/email-protection#a1b2"><span class="__cf_email__">[email&#160;protected]</span></a>`,
        ),
      },
    });
    const pages = { ...cafe };
    const r = await readSite({
      address: "minta.hu",
      sector: "cafe",
      fetcher: (url) => {
        if (url === at || url.includes("cdn-cgi")) return w.fetcher(url);
        return web(pages).fetcher(url);
      },
    });
    expect(codes(r)).toEqual([]);
    expect(w.asked.join()).not.toContain("cdn-cgi");
  });

  it("writes a dead link's words as letters, not as codes", async () => {
    const r = await read({
      ...cafe,
      [at]: { html: page(`${LINKS}<a href="/regi">R&eacute;gi oldal &raquo;</a>`) },
    });
    expect(r).toMatchObject({ facts: [{ code: "dead_link", text: "Régi oldal »" }] });
  });

  it("reads robots tags for everyone, not another robot's", () => {
    expect(asksNotToBeListed("", { "x-robots-tag": "noindex" })).toBe(true);
    expect(asksNotToBeListed("", { "x-robots-tag": "otherbot: noindex" })).toBe(false);
    expect(asksNotToBeListed("", { "x-robots-tag": "googlebot: noindex" })).toBe(true);
    expect(asksNotToBeListed("", { "x-robots-tag": "max-image-preview: none" })).toBe(false);
    expect(asksNotToBeListed("", { "x-robots-tag": "nofollow, none" })).toBe(true);
    const hidden = tidyHtml('<!-- <meta name="robots" content="noindex"> -->');
    expect(asksNotToBeListed(hidden, {})).toBe(false);
    const preview = '<meta name="robots" content="index, follow, max-image-preview: none">';
    expect(asksNotToBeListed(preview, {})).toBe(false);
    expect(asksNotToBeListed("<meta content=NONE name=robots>", {})).toBe(true);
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
    const few = "Szia, ez egy rövid oldal. ".repeat(5);
    const cut = plain.replace("</body></html>", "");
    const garbled = plain.replace("kávézó", "k\uFFFDv\uFFFDz\uFFFD");
    const short = '<html><head><meta name="viewport"></head><body>FEW</body></html>'.replace(
      "FEW",
      few,
    );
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

  const on = (f: typeof hoursOn, line: string) => f(tidyHtml(`<p>${line}</p>`));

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
      "Nyitva: 8 és 18 között",
      "9 órától este 6-ig",
      "reggel 7-től este 8-ig",
      "Nyitva reggeltől estig",
      "Ouvert de 9 heures à 18 heures",
      "a las 9 hasta las 18",
      "с 9 утра до 6 вечера",
      "9.00 17.00",
      "9&ndash;18",
      "9 &#8211; 18",
      "9 &#150; 18",
      "9<sup>00</sup>-18<sup>00</sup>",
      "Tel. +36 30 123 4567, H-P 9-18",
      "Éjjel-nappal nyitva tartunk.",
      "Éjjel-nappal várjuk",
      "A hét minden napján, egész nap nyitva vagyunk.",
      "Minden nap nyitva",
      "Nyitva egész nap",
      "Szombat zárva",
      "Nyitva kilenctől hatig",
      "Szombaton reggeltől estig",
      "Open all day",
      "Montag geschlossen",
      "Ganztägig geöffnet",
      "Abierto todo el día",
      "Ouvert toute la journée",
      "Fermé le lundi",
      "Открыто весь день",
      "全天营业",
      "Ｈ-Ｐ ９-１８",
      '<div id="openingHours"></div>',
    ]) {
      expect(on(hoursOn, s), s).not.toBe("none");
    }
    for (const s of [
      "Hívjon minket: +36 30 123 4567",
      "Nyitvatartás | Kapcsolat | +36 1 234 5678",
      "Appelez le 01 23 45 67 89",
      "Frissítve: 2026. 10. 12.",
      "Burger 12 €, pizza 10 €",
      "Nyitvatartás",
      "Unsere Öffnungszeiten",
      "Naponta friss péksütemény.",
    ]) {
      expect(on(hoursOn, s), s).toBe("none");
    }
  });

  it("is sure of hours only beside a day or an opening word", () => {
    for (const s of [
      "H-P 9-18",
      "Hétfőtől péntekig 8 órától 16 óráig",
      "Nyitvatartás: 9:00–18:00",
      "Mo bis Fr von 9 bis 18 Uhr",
      "Open 9am to 5pm",
      "Пн-Пт с 9 до 18",
      '<span itemprop="openingHours">Mo-Fr</span>',
      "Hétfő 9-18 Kedd 9-17 Szombat zárva",
      "H-P 9-12, 13-18",
      "Nyitva: 9-től 18-ig",
      "Mo-Fr 9-18 Sa 9-13",
      "lunes a viernes de 9 a 18 h",
      "营业时间 9-18",
    ]) {
      expect(on(hoursOn, s), s).toBe("there");
    }
    for (const s of [
      "2-3 percre a metrótól",
      "Mi 2-3 percre vagyunk a metrótól",
      "9-18",
      "Nyitvatartás Kapcsolat 2-3 percre a metrótól",
      "Szombaton 10-12 éves gyerekeknek tartunk foglalkozást",
      "Szombaton 10-12. osztályosoknak",
      "Szombaton 2-3 órás túra",
      "Hétfőn 2-3 új étel",
      "Open positions: 2-3 years of experience",
      '<div id="openingHours"></div>',
    ]) {
      expect(on(hoursOn, s), s).toBe("maybe");
    }
  });

  it("knows a price however it is written", () => {
    for (const s of [
      "Lángos 1 800 Ft",
      "Női hajvágás 3500 forint",
      "€ 4.50",
      "4,50 €",
      "4,50 &euro;",
      "от 300 руб",
      "炒饭 ￥30",
      "炒饭 ３０元",
    ]) {
      expect(on(pricesOn, s), s).toBe("there");
    }
    for (const s of [
      "1800,-",
      "Espresso 590",
      "35 Fr.",
      "35 лв",
      "35 lv",
      "50 rubel",
      "Áraink: hajvágás 9 ezertől",
      "Budapest, 1051",
      "Kiszállítás 990 Ft",
      '<a href="/etlap.pdf">Étlap</a>',
      "<a href=/etlap.pdf>Étlap</a>",
      "Espresso......590",
      "Espresso … 4",
      "Espresso 4",
      "Kaffee 3",
      "Női hajvágás 6000-9000",
      "Festés 12 000–18 000",
      "Hajvágás:4500",
      "Hajvágás: 5 ezer",
      "Hajvágás ötezer forint",
      "Damenschnitt ab 45",
      "Hajvágás 45-től",
      "Lángos 1990",
      "Lángos 590.",
      "炒饭30。面条25",
      "Espresso 590, cappuccino 790, tejjel is.",
      "H-P 9-18, espresso 590",
      "Kaffee 3, Tee 2, Kuchen 4 und mehr",
      "Árlista</h2><p>A hajvágás 45, mosással együtt.",
      '<span data-price="590">Espresso</span>',
    ]) {
      expect(on(pricesOn, s), s).toBe("maybe");
    }
    expect(on(pricesOn, "35 Franken")).toBe("there");
    expect(on(pricesOn, "Alapítva 1998-ban, a főtéren.")).toBe("none");
    for (const s of [
      "Áraink | Kapcsolat | +36 1 234 5678",
      "1051 Budapest, Fő utca 12.",
      "Fő utca 12.",
      "Hauptstraße 12",
      "Calle Mayor 12",
      '<a href="/araink">Áraink</a> Minden vendéget szívesen látunk, bejelentkezés nélkül is, a főtér sarkán: 1051 Budapest, Fő utca 12.',
      "H-P 9-12, 13-18, Szo 9:30-14:00",
      "Nyitva: H-P 9-18, Szo 9:30-14:00",
      "© 2019-2026 Minta",
      "Adószám: 12345678-2-42, cégjegyzékszám: 01-09-123456",
    ]) {
      expect(on(pricesOn, s), s).toBe("none");
    }
  });

  it("says nothing of a menu or a price list with no currency, or of a place that never closes", async () => {
    const all = async (body: string, sector = "cafe") =>
      codes(await read({ [at]: { html: page(body) } }, "minta.hu", sector));
    const hours = "<p>H-P 9-18</p>";
    expect(await all(`${hours}<p>Espresso......590<br>Cappuccino......790</p>`)).toEqual([]);
    expect(await all(`${hours}<p>炒饭 ￥30</p>`)).toEqual([]);
    const list =
      "<h2>Árlista</h2><p>Minden ár tájékoztató.</p><table><tr><td>Női hajvágás</td><td>6000-9000</td></tr></table>";
    expect(await all(hours + list, "salon_beauty")).toEqual([]);
    for (const s of ["Éjjel-nappal nyitva tartunk.", "A hét minden napján, egész nap nyitva."]) {
      expect(await all(`<p>${s}</p><p>Kávé: 900 Ft</p>`), s).toEqual([]);
    }
  });

  it("names no all-clear for what it only half saw", async () => {
    const r = await read({
      [at]: { html: page("<p>2-3 percre a metrótól</p><p>Budapest, 1051</p>") },
    });
    expect(r).toMatchObject({ facts: [], looked: ["noindex", "insecure", "no_viewport"] });
    const kids = await read({
      [at]: { html: page("<p>Szombaton 10-12 éves gyerekeknek tartunk foglalkozást.</p>") },
    });
    expect(kids?.status === "read" && kids.looked).not.toContain("hours");
  });

  it("reads the page behind “Áraink”, and says nothing when that is a picture", async () => {
    const link = (to: string) => page(`<p>H-P 9-18</p><a href=${to}>Áraink</a>`);
    const read1 = await read(
      {
        [at]: { html: link("/araink") },
        "https://minta.hu/araink": { html: page("<ul><li>Női hajvágás 9 000 Ft</li></ul>") },
      },
      "minta.hu",
      "salon_beauty",
    );
    expect(read1).toMatchObject({ pages: 2, facts: [], prices: [{ name: "Női hajvágás" }] });
    expect(codes(await read({ [at]: { html: link("/letoltes/arszabaly-2026.png") } }))).toEqual([]);
    // Inside a longer word it is not chosen, but it is reason enough to say nothing.
    const zimmer = page('<p>H-P 9-18</p><a href="/x.png">Zimmerpreise</a>');
    expect(codes(await read({ [at]: { html: zimmer } }))).toEqual([]);
  });

  it("counts a page of what is sold as one that could hold the prices", async () => {
    const two = '<a href="/szolgaltatasok">Szolgáltatások</a><a href="/termekek">Termékek</a>';
    const pages = {
      [at]: { html: page(`<p>H-P 9-18</p>${two}`) },
      "https://minta.hu/szolgaltatasok": { html: page("") },
      "https://minta.hu/termekek": { html: page("") },
    };
    expect(codes(await read(pages))).toEqual([]);
    pages[at] = { html: page('<p>H-P 9-18</p><a href="/szolgaltatasok">Szolgáltatások</a>') };
    expect(await read(pages)).toMatchObject({ pages: 2, facts: [{ code: "prices" }] });
  });

  it("says nothing of prices a script holds", async () => {
    const r = await read({
      [at]: { html: page('<p>H-P 9-18</p><script>var p=[{"price":900}]</script>') },
    });
    expect(codes(r)).toEqual([]);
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

  it("a robot check, a forward and an empty front page are not the page people see", async () => {
    const imperva =
      '<html><head><META NAME="ROBOTS" CONTENT="NOINDEX, NOFOLLOW"><script src="/_Incapsula_Resource?x=1"></script></head><body><iframe src="/_Incapsula_Resource?y">Request unsuccessful. Incapsula incident ID: 877000220176293443-308439483859</iframe></body></html>';
    const waiting = `<html><head><meta name="robots" content="noindex"></head><body><h1>Checking your browser before you go on to minta.hu.</h1><p>This takes a few seconds; you are sent on by yourself when it is done.</p></body></html>`;
    const captcha =
      '<html><head><meta http-equiv="refresh" content="0;/.well-known/sgcaptcha/?r=%2F"></head></html>';
    expect(await why({ [at]: { html: imperva } })).toBe("built");
    expect(await why({ [at]: { html: waiting } })).toBe("built");
    expect(await why({ [at]: { status: 202, html: captcha } })).toBe("built");
    expect(await why({ [at]: { status: 202, html: page("") } })).toBe("built");
  });

  it("follows a front page that forwards to another one, once", async () => {
    const to = (url: string) =>
      `<html><head><meta http-equiv="refresh" content="0;url=${url}"></head><body></body></html>`;
    const r = await read({
      [at]: { html: to("/hu/index.html") },
      "https://minta.hu/hu/index.html": { html: page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>") },
    });
    expect(r).toMatchObject({ status: "read", pages: 1, facts: [] });
    const twice = { [at]: { html: to("/a") }, "https://minta.hu/a": { html: to("/b") } };
    expect(await why(twice)).toBe("built");
    expect(await read({ [at]: { html: to("https://www.facebook.com/minta") } })).toEqual({
      status: "social",
      platform: "Facebook",
    });
    // A page that only reloads itself, or a slide show, is the page.
    for (const refresh of ["300", "300;url=/kepek"]) {
      const slow = page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>").replace(
        "</head>",
        `<meta http-equiv="refresh" content="${refresh}"></head>`,
      );
      expect(await why({ [at]: { html: slow } })).toEqual([]);
    }
  });

  it("an address that forwards to a social page is that page, and names no other", async () => {
    for (const url of ["https://www.instagram.com/minta", "https://www.facebook.com/minta"]) {
      expect(await read({ [at]: { url, html: page("") } })).toMatchObject({ status: "social" });
      const robots = { html: "User-agent: *\nDisallow: /" };
      const closed = { [at]: { url }, [`${new URL(url).origin}/robots.txt`]: robots };
      expect(await read(closed)).toMatchObject({ status: "social" });
      expect(() => refuseSocial(new URL(url))).toThrow();
    }
    expect(() => refuseSocial(new URL("https://www.minta.hu/"))).not.toThrow();
    // Stopped before it opened, at robots.txt already.
    const stop = await Promise.resolve()
      .then(() => refuseSocial(new URL("https://www.tiktok.com/@minta")))
      .catch((e: Error) => e);
    const stopped = { "https://minta.hu/robots.txt": stop as Error, [at]: stop as Error };
    expect(await read(stopped)).toEqual({ status: "social", platform: "TikTok" });
  });

  it("an address that forwards to another site names the site it read", async () => {
    const r = await read({
      [at]: { url: "https://www.masik.hu/", html: page("<p>H-P 9-18</p><p>Kávé: 900 Ft</p>") },
    });
    expect(r).toMatchObject({ status: "read", host: "masik.hu", facts: [] });
  });

  it("a badly written link or code is read past, and nothing unforeseen is left out", async () => {
    for (const bad of [
      '<a href="/%E1rlista.html">Árlista</a>',
      '<a href="/kupon-20%-akcio">Kupon</a>',
      '<a href="https://x.hu/?q=100%">X</a>',
      "<p>&#9999999999; &#xFFFFFFFF; &#0;</p>",
    ]) {
      expect(await read({ ...cafe, [at]: { html: page(LINKS + bad) } }), bad).toMatchObject({
        status: "read",
      });
    }
    const odd = await read({ [at]: { url: "not an address", html: page("") } });
    expect(odd).toEqual({ status: "failed", host: "minta.hu", why: "built" });
  });

  it("a page made to hurt is read as fast as any other", async () => {
    const SIZE = 600_000;
    for (const piece of [
      "<!--",
      "<script ",
      "<script>",
      "<a ",
      "<a href=/x>",
      '<a href="',
      "<title>",
      "<meta name=",
      '<script type="application/ld+json">',
      "&#160;",
      "9 ",
      "111 ",
      "+1",
      "00 ",
      ".",
      'alt="',
      "<",
      "<p>9 ",
      "<meta name=a>",
      "nyitva ",
      "a&ndash;",
      "hetfo ",
      "hetfo 9-",
      "H-P 9-18, ",
      "nyitva 9-18 a ",
      "9-18, ",
      "1,2 ",
      "111.111",
      "\uFDFA",
      "<p>nyitva \uFDFA",
      "<a href=/x>9",
    ]) {
      const html = page(LINKS) + piece.repeat(SIZE / piece.length);
      const before = process.cpuUsage(); // our own work, whatever else the machine does
      const r = await read({ ...cafe, [at]: { html } });
      const { user, system } = process.cpuUsage(before);
      const took = (user + system) / 1_000;
      // A few hundred ms on a quiet machine; before, minutes. The room is for a busy one.
      expect(took, piece).toBeLessThan(5_000);
      expect(r?.status, piece).toBe("read");
    }
  }, 120_000);

  it("so is a robots.txt made to hurt, and it is never opened as a page", async () => {
    const SIZE = 600_000;
    const rules = "https://minta.hu/robots.txt";
    const timed = async (html: string, address: string) => {
      const before = process.cpuUsage();
      const r = await read({ ...cafe, [rules]: { html } }, address);
      const { user, system } = process.cpuUsage(before);
      expect((user + system) / 1_000, html.slice(0, 10)).toBeLessThan(5_000);
      return r;
    };
    for (const end of ["\u2028x", "\rx"]) {
      expect(await timed("#".repeat(SIZE) + end, "minta.hu")).toMatchObject({ status: "read" });
    }
    // Typed itself, it is the site's front page that is read.
    for (const piece of ["<script ", "<a "]) {
      const r = await timed(piece.repeat(SIZE / piece.length), "minta.hu/robots.txt");
      expect(r).toMatchObject({ status: "read", pages: 3 });
    }
  }, 600_000);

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
  it("never calls the made-up shop's figures on ScaleX's own page prices", async () => {
    const body = `${FILL_HU}<p>Revenue, 28 days</p><p>€56,012</p>`;
    const other = await read({ [at]: { html: page(body) } });
    expect(other?.status === "read" && other.prices.length).toBe(1);
    for (const host of ["scalex.hu", "www.scalex.hu"]) {
      const own = await read({ [`https://${host}/`]: { html: page(body) } }, host);
      expect(own).toMatchObject({ status: "read", prices: [] });
      expect(own?.status === "read" && own.looked).not.toContain("prices");
    }
  });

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
      "Minimális rendelés",
      "Futárszolgálat",
      "GLS házhoz",
      "Foxpost csomagautomata",
      "Utánvét",
      "Törzstőke",
      "Frais de port",
      "Porto",
      "Nachnahme",
      "Gastos de gestión",
      "Contra reembolso",
      "Самовывоз",
      "Почта России",
      "邮费",
      "Lángos",
      "Kávé",
      "Tea",
      "Leves",
    ];
    const shown = pricesToShow(names.map((n) => offer(n)) as never);
    expect(shown.map((p) => p.name)).toEqual(["Lángos", "Kávé", "Tea"]);
  });

  it("names what is sold in letters, and leaves out a name it can't", async () => {
    const list =
      "<ul><li>T&ouml;r&ouml;k k&aacute;v&eacute; 1 200 Ft</li><li>Sajt &amp; sonka &ndash; 900 Ft</li><li>Tea &#8211; 600 Ft</li></ul>";
    const r = await read({ ...cafe, "https://minta.hu/etlap": { html: page(list) } });
    expect(r?.status === "read" && r.prices.map((p) => p.name)).toEqual([
      "Török kávé",
      "Sajt & sonka",
      "Tea",
    ]);
    expect(pricesToShow([offer("Tea &amp;foo;"), offer("Kávé")] as never)).toMatchObject([
      { name: "Kávé" },
    ]);
  });
});
