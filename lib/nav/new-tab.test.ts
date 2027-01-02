// Whatever leads to a page is a real link, so the middle button, Ctrl, Cmd or
// Shift with a click and the right click's menu open it in a new tab
// (TASKS-TEDI 128). The second half reads every screen's source: a button that
// takes the person to a page fails here, and so does a link that keeps a
// modified click for itself.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { InPlaceLink } from "../../components/ui/InPlaceLink";
import { askedOpen, isPlainClick, openAt } from "./new-tab";

const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

describe("a click this page may answer itself", () => {
  it("is the plain left click", () => {
    expect(isPlainClick(plain)).toBe(true);
  });

  it("is never the middle or right button, or a click with a key held", () => {
    for (const other of [
      { button: 1 },
      { button: 2 },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ]) {
      expect(isPlainClick({ ...plain, ...other }), JSON.stringify(other)).toBe(false);
    }
  });
});

describe("a page's address with something open on it", () => {
  it("is read back as it was written, whatever is in it", () => {
    const href = openAt("/support", { thread: "ticket:a&b", focus: "sp-open" });
    expect(href).toBe("/support?thread=ticket%3Aa%26b&focus=sp-open");
    expect(askedOpen(href.slice(href.indexOf("?")), "thread")).toBe("ticket:a&b");
  });

  it("names nothing when the address doesn't", () => {
    expect(askedOpen("", "thread")).toBeNull();
    expect(askedOpen("?thread=", "thread")).toBeNull();
    expect(askedOpen("?contact=1", "thread")).toBeNull();
  });
});

describe("a link that also opens in place", () => {
  type Click = typeof plain & { preventDefault: () => void };
  /** Presses the link the way React does; says whether it opened here and whether the browser was held back. */
  const press = (how: Partial<typeof plain>) => {
    let opened = 0;
    let held = 0;
    const link = InPlaceLink({ href: "/proposals/1", onOpen: () => opened++, children: "Open" });
    const { onClick } = link.props as { onClick: (e: Click) => void };
    onClick({ ...plain, ...how, preventDefault: () => held++ });
    return { opened, held };
  };

  it("is an ordinary link to the page", () => {
    const out = renderToStaticMarkup(
      createElement(InPlaceLink, { href: "/proposals/1", onOpen: () => undefined }, "Open"),
    );
    expect(out).toContain('href="/proposals/1"');
    expect(out).toContain("data-in-place");
  });

  it("opens here on a plain click", () => {
    expect(press({})).toEqual({ opened: 1, held: 1 });
  });

  it("leaves every other click to the browser", () => {
    for (const how of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      expect(press(how), JSON.stringify(how)).toEqual({ opened: 0, held: 0 });
    }
  });
});

/* ── every screen's source ── */

/** Moving the page from code. */
const MOVES =
  /\brouter\.(?:push|replace)\(|\blocation\.(?:assign|replace)\(|\blocation(?:\.href)?\s*=(?!=)|\bwindow\.open\(/g;
/** Callbacks that open something which has a page of its own. */
const OPENERS = /\b(?:onReview|openReview|onOpen|onAsk)\(/;
/** Tags that are links, or draw one. */
const LINKS = new Set(["a", "Link", "InPlaceLink", "ConnectLink"]);

/** What code still moves the page, how often, and why it is not a link. */
const MAY_MOVE: Readonly<Record<string, readonly [times: number, why: string]>> = {
  "components/auth/InviteActions.tsx": [1, "joins the business, then goes to it"],
  "components/auth/Login.tsx": [2, "signs in; starts a sign-in on another site"],
  "components/billing/BillingButton.tsx": [1, "opens a payment"],
  "components/chat/LexShow.tsx": [1, "Lex goes to the page it is changing"],
  "components/clips/open-editor.ts": [1, "makes the edit, then goes to its own page"],
  "components/entry/EntryForm.tsx": [1, "keeps the answers, then begins"],
  "components/home/HomeScreen.tsx": [1, "the sign-in ended while the page was open"],
  "components/ideas/IdeaActions.tsx": [1, "keeps the idea, then goes to it"],
  "components/members/TeamAccessScreen.tsx": [1, "the person left the business"],
  "components/nav/AppFrame.tsx": [2, "signs out; the sign-in ended"],
  "components/nav/CommandPalette.tsx": [3, "rows are links; Enter in the field, and signing out"],
  "components/nav/Shortcuts.tsx": [1, "keys, not a click"],
  "components/partner/PostForm.tsx": [1, "saves a form, then goes on"],
  "components/profile/FactSheet.tsx": [1, "records a no, then opens the question"],
  "components/report/Report.tsx": [1, "opens a payment"],
  "components/site/OutsideScreen.tsx": [1, "a link; a plain click reopens the question first"],
};

const parse = (source: string) =>
  ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** A file without its comments, so a comment that names a call is not one. */
function code(file: ts.SourceFile): string {
  return ts.createPrinter({ removeComments: true }).printFile(file);
}

/** The words of a handler: itself, or the function in the same file it names. */
function handlerText(file: ts.SourceFile, handler: ts.Expression): string {
  if (!ts.isIdentifier(handler)) return handler.getText(file);
  let found = "";
  const look = (n: ts.Node): void => {
    const named = ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) ? n.name : undefined;
    if (named && ts.isIdentifier(named) && named.text === handler.text) found = n.getText(file);
    ts.forEachChild(n, look);
  };
  look(file);
  return found;
}

/** What in a file would leave a middle or modified click with nothing, in words. */
function wrongs(source: string): string[] {
  const file = parse(source);
  const out: string[] = [];
  const look = (n: ts.Node): void => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(file);
      for (const p of n.attributes.properties) {
        if (!ts.isJsxAttribute(p) || p.name.getText(file) !== "onClick") continue;
        const value = p.initializer;
        if (!value || !ts.isJsxExpression(value) || !value.expression) continue;
        const does = handlerText(file, value.expression);
        const line = file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1;
        if (LINKS.has(tag)) {
          if (/preventDefault\(/.test(does) && !/isPlainClick\(/.test(does)) {
            out.push(`${line}: a link that keeps every click for itself`);
          }
        } else if (OPENERS.test(does)) {
          out.push(`${line}: <${tag}> opens something that has a page: use InPlaceLink`);
        }
      }
    }
    ts.forEachChild(n, look);
  };
  look(file);
  return out;
}

const moves = (source: string): number => code(parse(source)).match(MOVES)?.length ?? 0;

/** The screens' own files: no tests, and no routes, which move nobody. */
function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return path === "app/api" ? [] : screens(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("the reader of the screens", () => {
  it("finds a link that swallows a modified click, written in place or by name", () => {
    expect(
      wrongs(`<Link href="/a" onClick={(e) => { e.preventDefault(); go(); }}>A</Link>`),
    ).toEqual(["1: a link that keeps every click for itself"]);
    expect(
      wrongs(
        `const go = (e) => { e.preventDefault(); };\nconst a = <a href="/a" onClick={go}>A</a>;`,
      ),
    ).toHaveLength(1);
    expect(
      wrongs(
        `<a href="/a" onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); }}>A</a>`,
      ),
    ).toEqual([]);
    expect(wrongs(`<Link href="/a" onClick={onClose}>A</Link>`)).toEqual([]);
  });

  it("finds a button that opens a thing with a page of its own", () => {
    expect(wrongs(`<button onClick={() => onReview(p.id)}>Open</button>`)).toHaveLength(1);
    expect(
      wrongs(`<InPlaceLink href="/a" onOpen={() => onReview(p.id)}>Open</InPlaceLink>`),
    ).toEqual([]);
    expect(wrongs(`<button onClick={() => save()}>Save</button>`)).toEqual([]);
  });

  it("counts what moves the page, and not a comparison or a comment", () => {
    expect(moves(`router.push("/a"); window.location.href = "/b"; location.assign("/c");`)).toBe(3);
    expect(moves(`// router.push("/a")\nif (location.href === "/b") go();`)).toBe(0);
  });
});

describe("every screen", () => {
  const files = [...screens("components"), ...screens("app")].map(
    (path) => [path, readFileSync(join(process.cwd(), path), "utf8")] as const,
  );

  it("leads to its pages by links", () => {
    const found = Object.fromEntries(
      files.flatMap(([path, source]) => {
        const n = source.match(MOVES) ? moves(source) : 0;
        return n > 0 ? [[path, n]] : [];
      }),
    );
    expect(found).toEqual(
      Object.fromEntries(Object.entries(MAY_MOVE).map(([path, [times]]) => [path, times])),
    );
  });

  it("leaves a middle or modified click to the browser", () => {
    const wrong = files.flatMap(([path, source]) =>
      source.includes("onClick") ? wrongs(source).map((w) => `${path}:${w}`) : [],
    );
    expect(wrong).toEqual([]);
  });
});
