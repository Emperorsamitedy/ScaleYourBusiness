// A page made safe to read with plain patterns: what is on it stays, what
// could stall a reader is gone, and codes are the letters they stand for.

import { describe, expect, it } from "vitest";
import { visibleText } from "./audit/links";
import { stripHtml } from "./html-text";
import { codePoint, decodeEntities, tagEnds, tidyHtml } from "./tidy";

describe("tidyHtml", () => {
  it("leaves an ordinary page saying what it said", () => {
    const html = `<!DOCTYPE html><html><head><title>Kávé &amp; tea</title><style>p{}</style></head>
      <body><!-- note --><p class="x">Kávé: <b>900 Ft</b></p><script>var a = "<p>no</p>";</script>
      <ul><li>Tea</li><li>5 < 6 &lt;b&gt;</li></ul><noscript>no</noscript></body></html>`;
    const lines = (s: string) =>
      stripHtml(s.replace(/\s+/g, " "))
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    expect(lines(tidyHtml(html))).toEqual(["Kávé & tea", "Kávé: 900 Ft", "Tea", "5 < 6 <b>"]);
    expect(tidyHtml(html)).toMatch(/<p class="x">.*<\/html>$/s);
  });

  it("drops the rest of a page from where something was never closed", () => {
    for (const open of ["<!-- ", "<script>", "<style>", "<title>"]) {
      expect(tidyHtml(`<p>a</p>${open} b</html>`), open).toBe("<p>a</p>");
    }
    expect(tidyHtml("<p>a</p><a href=/x b")).toBe("<p>a</p>");
    expect(tidyHtml("<p>abc</p></html>", 6)).toBe("<p>abc");
  });

  it("keeps structured data whole, its own tags harmless", () => {
    const data = '{"name":"<b>Tea</b>"}';
    const out = tidyHtml(`<script type="application/ld+json"><!-- ${data} --></script>`);
    expect(JSON.parse(/>([^<]*)<\/script>$/.exec(out)![1]!)).toEqual({ name: "<b>Tea</b>" });
  });

  it("ends a tag outside its quotes, and leaves no '<' inside one", () => {
    expect(tidyHtml('<a title="1 > 0 <b" href="/x">x</a>')).toBe(
      '<a title="1 &gt; 0 b" href="/x">x</a>'.replace("0 b", "0  b"),
    );
    expect(tagEnds('<a title="never closed>x')(0)).toBe(23 - 1);
  });

  it("breaks an endless line", () => {
    const longest = Math.max(
      ...visibleText(tidyHtml("a <b>b</b>".repeat(5_000)))
        .split("\n")
        .map((l) => l.length),
    );
    expect(longest).toBeLessThan(5_000);
  });
});

describe("codes", () => {
  it("are the letters they stand for, and never markup", () => {
    expect(
      decodeEntities("T&ouml;r&ouml;k &Eacute;tel &odblac; &#337; &#x151; &ndash; &#150;"),
    ).toBe("Török Étel ő ő ő – –");
    expect(decodeEntities("&#60;b&#62; &lt; &amp;lt; &#34;")).toBe(
      "&lt;b&gt; &lt; &amp;lt; &quot;",
    );
    expect(decodeEntities("&unknown; a & b")).toBe("&unknown; a & b");
  });

  it("that stand for nothing are marked, not thrown", () => {
    for (const n of [0, 0xd800, 0x110000, 9_999_999_999]) expect(codePoint(n)).toBe("\uFFFD");
    expect(codePoint(337)).toBe("ő");
    expect(visibleText("<p>&#9999999999;</p>")).toBe("\uFFFD");
  });
});
