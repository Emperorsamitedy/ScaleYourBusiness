// A page made safe to read with plain patterns: pure, no DOM, no dependency.
//
// The patterns that read a page (lib/site/html-text, lib/site/audit/links,
// lib/competitors/extract) are written for ordinary HTML. On a page made to
// hurt, thousands of tags that are opened and never closed, each of them
// scans to the end of the page again and again, and one page holds the
// server for minutes. tidyHtml walks the page once, from start to end, and
// hands on a page those patterns read in one pass: every "<" opens a tag
// that ends, comments and scripts are gone, no line and no attribute is
// endless, and letters and dashes written as codes are letters and dashes.

/** Accents by the end of their HTML name: "&eacute;" is an e and an acute. */
const MARKS: Readonly<Record<string, string>> = {
  acute: "\u0301",
  grave: "\u0300",
  circ: "\u0302",
  uml: "\u0308",
  tilde: "\u0303",
  cedil: "\u0327",
  ring: "\u030A",
  caron: "\u030C",
  dblac: "\u030B",
  ogon: "\u0328",
  breve: "\u0306",
  macr: "\u0304",
};
const ACCENTED = new RegExp(`^([a-z])(${Object.keys(MARKS).join("|")})$`, "i");

const NAMED: Readonly<Record<string, string>> = {
  ...{ nbsp: " ", ensp: " ", emsp: " ", thinsp: " " },
  ...{ shy: "", zwj: "", zwnj: "", lrm: "", rlm: "" },
  ...{ ndash: "–", mdash: "—", horbar: "―", minus: "−", hyphen: "-", dash: "-", hellip: "…" },
  ...{ lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„" },
  ...{ laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", bull: "•", middot: "·" },
  ...{ euro: "€", pound: "£", yen: "¥", dollar: "$", cent: "¢" },
  ...{ szlig: "ß", aelig: "æ", AElig: "Æ", oelig: "œ", OElig: "Œ", oslash: "ø", Oslash: "Ø" },
  ...{ lstrok: "ł", Lstrok: "Ł", dstrok: "đ", Dstrok: "Đ", ordf: "ª", ordm: "º" },
  ...{ times: "×", deg: "°", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³" },
  ...{ copy: "©", reg: "®", trade: "™", iexcl: "¡", iquest: "¿", rarr: "→", larr: "←" },
  ...{ colon: ":", comma: ",", period: ".", sol: "/", lpar: "(", rpar: ")", plus: "+" },
  apos: "'",
};

/** Characters that would change what the markup means stay written as codes. */
const KEPT: Readonly<Record<string, string>> = {
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Windows-1252's own characters at 128 to 159; the five it leaves empty stay
 * what they are. Written out: Node 20's decoder reads them as Latin-1.
 */
const WINDOWS =
  "\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F" +
  "\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178";
const UNSEEN = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;

/**
 * Pure: the character a numeric code stands for, "\uFFFD" when it stands
 * for none. 128 to 159 are Windows-1252's, as every browser reads them.
 */
export function codePoint(n: number): string {
  if (n >= 128 && n < 160) return WINDOWS.charAt(n - 128);
  const real = Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000);
  return real ? String.fromCodePoint(n) : "\uFFFD";
}

/** Pure: codes as the characters they stand for; a name not known here stays as it is. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]{1,20}));/gi,
    (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
      let c: string | undefined;
      if (name === undefined) c = codePoint(dec ? Number(dec) : Number.parseInt(hex!, 16));
      else {
        const m = ACCENTED.exec(name);
        c = m
          ? `${m[1]}${MARKS[m[2]!.toLowerCase()]}`.normalize("NFC")
          : (NAMED[name] ?? NAMED[name.toLowerCase()]);
      }
      return c === undefined ? whole : (KEPT[c] ?? c);
    },
  );
}

/**
 * Where the tag that opens at an index ends: the first ">" outside quotes,
 * or -1. Made once per page: it remembers when there is no quote left, so
 * the whole page is still walked only once.
 */
export function tagEnds(html: string): (from: number) => number {
  const none: Record<string, boolean> = {};
  const next = /=\s*["']|>/g;
  return (from) => {
    next.lastIndex = from;
    for (let m = next.exec(html); m; m = next.exec(html)) {
      if (m[0] === ">") return m.index;
      const quote = m[0].slice(-1);
      if (none[quote]) continue;
      const close = html.indexOf(quote, next.lastIndex);
      if (close === -1) none[quote] = true;
      else next.lastIndex = close + 1;
    }
    return -1;
  };
}

const MAX_LINE = 2_000;
const MAX_VALUE = 1_000;
const MAX_TAG = 10_000;

/** Elements whose inside is not markup: read to their own closing tag. */
const RAW = new Set("script style noscript title textarea iframe noembed noframes xmp".split(" "));
/** The tags stripHtml ends a line at. */
const BREAKS = /^(?:p|div|li|tr|br|h[1-6]|section|article|table)/;

const oneTag = (raw: string): string =>
  decodeEntities(
    raw
      .replace(/\s+/g, " ")
      .replace(/= ?"([^"]*)"|= ?'([^']*)'/g, (all, a?: string, b?: string) =>
        (a ?? b ?? "").length > MAX_VALUE ? `${all.slice(0, MAX_VALUE)}${all.slice(-1)}` : all,
      )
      .slice(0, MAX_TAG)
      .replace(/</g, " ")
      .replace(/>/g, "&gt;"),
  );

/**
 * Pure: the page as above. Something opened and never closed takes the rest
 * of the page with it, as in a browser, and so does `maxChars`: either way
 * the page no longer ends in </html>, which is how a reader knows it was cut.
 */
export function tidyHtml(html: string, maxChars = Number.POSITIVE_INFINITY): string {
  const endOf = tagEnds(html);
  const out: string[] = [];
  let size = 0;
  let line = 0;
  const put = (s: string) => {
    out.push(s);
    size += s.length;
  };
  const putText = (raw: string) => {
    const s = decodeEntities(raw).replace(UNSEEN, "").replace(/\s+/g, " ").replace(/>/g, "&gt;");
    for (let i = 0; i < s.length;) {
      const part = s.slice(i, i + MAX_LINE - line);
      put(part);
      i += part.length;
      line += part.length;
      if (line >= MAX_LINE) {
        put("<br>");
        line = 0;
      }
    }
  };

  for (let i = 0; i < html.length && size < maxChars;) {
    const lt = html.indexOf("<", i);
    putText(html.slice(i, lt === -1 ? undefined : lt));
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      const close = html.indexOf("-->", lt + 2);
      if (close === -1) break;
      put(" ");
      i = close + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(html.charAt(lt + 1))) {
      put("&lt;");
      i = lt + 1;
      continue;
    }
    const end = endOf(lt);
    if (end === -1) break;
    const inner = html.slice(lt + 1, end);
    const name = /^\/?[a-z][a-z0-9:-]*/i.exec(inner.slice(0, 40))?.[0].toLowerCase() ?? "";
    i = end + 1;
    if (name === "") {
      put(" "); // <!doctype …>, <?xml …>
      continue;
    }
    if (!RAW.has(name)) {
      if (BREAKS.test(name.replace("/", ""))) line = 0;
      put(`<${oneTag(inner)}>`);
      continue;
    }
    const closing = new RegExp(`</${name}(?=[\\s/>])`, "gi");
    closing.lastIndex = i;
    const close = closing.exec(html);
    if (!close) break;
    const inside = html.slice(i, close.index);
    if (name === "title") {
      put("<title>");
      putText(inside.replace(/</g, "&lt;"));
      put("</title>");
    } else if (name === "script" && /application\/ld\+json/i.test(inner)) {
      // Kept for the readers of structured data; "<" can only sit in its strings.
      const data = inside
        .replace(/^\s*(?:\/\/\s*)?<!(?:--|\[CDATA\[)/, "")
        .replace(/(?:\/\/\s*)?(?:--|\]\])>\s*$/, "")
        .replace(/</g, "\\u003c");
      put(`<${oneTag(inner)}>${data}</script>`);
    } else if (name === "iframe") {
      put(`<${oneTag(inner)}></iframe>`);
    } else put(" ");
    const closed = endOf(close.index);
    if (closed === -1) break;
    i = closed + 1;
  }
  return size < maxChars ? out.join("") : out.join("").slice(0, maxChars);
}
