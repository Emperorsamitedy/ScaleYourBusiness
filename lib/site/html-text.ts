// Visible text out of HTML — pure, no DOM, no dependency. Shared by
// competitor research (lib/research/live.ts) and the competitor reader
// (lib/competitors/extract.ts); moved here so a pure parser need not
// import the network or the database to use it.

/**
 * A page as far as its last ">", and what follows. In the first part every
 * "<" has a ">" after it, so a pattern that reads "<… up to the next >" ends
 * there each time. On a page of tags that never close it would otherwise read
 * the whole page once for every tag, and nothing can stop it half-way.
 */
export function closedPart(html: string): [closed: string, rest: string] {
  const end = html.lastIndexOf(">") + 1;
  return [html.slice(0, end), html.slice(end)];
}

const inClosed = (html: string, read: (closed: string) => string): string => {
  const [closed, rest] = closedPart(html);
  return read(closed) + rest;
};

/** Without what `open` … `close` encloses; one that never closes stays, and is looked for once. */
const without = (html: string, open: RegExp, close: RegExp): string =>
  inClosed(html, (page) => {
    let out = "";
    let from = 0;
    for (let m = open.exec(page); m !== null; m = open.exec(page)) {
      close.lastIndex = open.lastIndex;
      if (close.exec(page) === null) break;
      out += `${page.slice(from, m.index)} `;
      from = close.lastIndex;
      open.lastIndex = from;
    }
    return out + page.slice(from);
  });

/** Visible text from an HTML document. No DOM, no dependency — enough
 * for price lists and delivery pages, which is all we read. */
export function stripHtml(html: string): string {
  let shown = without(html, /<script/gi, /<\/script[^>]*>/gi);
  shown = without(shown, /<style/gi, /<\/style[^>]*>/gi);
  shown = without(shown, /<noscript/gi, /<\/noscript[^>]*>/gi);
  shown = without(shown, /<!--/g, /-->/g);
  shown = inClosed(shown, (page) =>
    page.replace(/<\/?(?:p|div|li|tr|br|h[1-6]|section|article|table)[^>]*>/gi, "\n"),
  );
  shown = inClosed(shown, (page) => page.replace(/<[^>]+>/g, " "));
  return shown
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? stripHtml(m[1]!).slice(0, 200) : "";
}
