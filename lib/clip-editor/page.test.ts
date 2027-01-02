// The editor's page as it is sent: nothing in it is code, its data can't break
// out, its policy is the strict one, and every place its scripts write to is there.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { blockOf, editorPage, editorWords } from "./page";
import { EDITOR_DIR } from "./stage";

const page = editorPage({ projectId: "p-1", locale: "en", words: {} });

describe("the page", () => {
  it("has no script but files of ours, no style of its own and no handler", () => {
    const scripts = [...page.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]!);
    for (const s of scripts.filter((s) => !s.includes("application/json"))) {
      expect(s).toMatch(/^ defer src="\/clip-editor\/[\w-]+\.js"$/);
    }
    expect(page).not.toMatch(/<style|\son\w+=|javascript:/i);
  });

  it("names only files that are there", () => {
    const files = [...page.matchAll(/(?:src|href)="\/clip-editor\/([^"]+)"/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => !existsSync(join(EDITOR_DIR, f)))).toEqual([]);
    const css = readFileSync(join(EDITOR_DIR, "editor.css"), "utf8");
    const fonts = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(fonts).toHaveLength(3);
    expect(fonts.filter((f) => !existsSync(join(EDITOR_DIR, f)))).toEqual([]);
  });

  it("has every place boot.js and its neighbours reach for at the start", () => {
    const boot = ["boot", "ui", "store", "player", "timeline"].map((f) =>
      readFileSync(join(EDITOR_DIR, `${f}.js`), "utf8"),
    );
    const made = new Set([
      "find-in",
      "find-list",
      "link",
      "x-clip",
      "x-stage",
      "lane-head",
      "zoom",
    ]);
    const ids = new Set(
      boot.flatMap((c) => [...c.matchAll(/\$\("#([\w-]+)"\)/g)].map((m) => m[1]!)),
    );
    expect([...ids].filter((id) => !made.has(id) && !page.includes(`id="${id}"`))).toEqual([]);
  });

  it("keeps its data inside its block, whatever is in it", () => {
    const block = blockOf({ a: "</script><script>alert(1)</script><!--", b: "\u2028" });
    expect(block).not.toMatch(/[<>\u2028]/);
    expect(JSON.parse(block)).toEqual({ a: "</script><script>alert(1)</script><!--", b: "\u2028" });
  });

  it("says the words of the page's language, and English where there are none", async () => {
    const hu = editorPage({ projectId: "p", locale: "hu-HU", words: { Undo: 'Vissza "egyet"' } });
    expect(hu).toContain('<html lang="hu-HU">');
    expect(hu).toContain('aria-label="Vissza &quot;egyet&quot;"');
    expect(hu).toContain('aria-label="Redo"');
    expect(await editorWords("en")).toEqual({});
    expect((await editorWords("hu-HU")).Undo).toBe("Visszavon\u00e1s");
  });
});

describe("its policy (next.config.ts)", () => {
  const headers = async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const mine = rules.filter((r) => r.source.startsWith("/studio/editor/"));
    expect(mine).toHaveLength(1);
    return Object.fromEntries(mine[0]!.headers.map((h) => [h.key, h.value]));
  };

  it("runs our scripts only and talks to us and the file store only", async () => {
    const csp = (await headers())["Content-Security-Policy"]!;
    const rule = (name: string) =>
      csp
        .split("; ")
        .find((d) => d.startsWith(name + " "))
        ?.slice(name.length + 1);
    expect(rule("default-src")).toBe("'none'");
    expect(rule("script-src")).toBe("'self'");
    expect(rule("style-src")).toBe("'self'");
    expect(rule("frame-ancestors")).toBe("'none'");
    expect(rule("form-action")).toBe("'none'");
    for (const to of rule("connect-src")!
      .split(" ")
      .filter((s) => s.startsWith("http"))) {
      expect(to).toMatch(
        /^https:\/\/(\*\.public\.blob\.vercel-storage\.com|vercel\.com\/api\/blob\/)$/,
      );
    }
  });

  it("may ask for the camera, the microphone and the screen, for itself only", async () => {
    const policy = (await headers())["Permissions-Policy"]!;
    for (const f of ["camera", "microphone", "display-capture"])
      expect(policy).toContain(`${f}=(self)`);
    expect(policy).toContain("geolocation=()");
  });

  it("lets a browser keep a file of ours for good only under the mark that changes with it", async () => {
    const rules = ((await nextConfig.headers?.()) ?? []).filter((r) =>
      r.source.startsWith("/clip-editor/"),
    );
    expect(rules.map((r) => r.source)).toEqual([
      "/clip-editor/:path*",
      "/clip-editor/fonts/:path*",
    ]);
    expect(rules[0]!.has).toEqual([{ type: "query", key: "v" }]);
    for (const r of rules) expect(r.headers[0]!.value).toContain("immutable");
  });
});
