// Item 69 of TASKS-TEDI — the business's own profile through its connection:
// reads only, the token in a header, nothing claimed that the platform did
// not give; the picture's print; and the bios' judgement held to its text.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { biosAsk, checkBios } from "./social-bios";
import type { Ask } from "./social-connected";
import { asker, readFacebookPage, readInstagram, readTikTok } from "./social-connected";
import { pictureAddress, picturePrint, printOf } from "./social-picture";

type Body = Record<string, unknown>;
/** Answers by the part of the address it is asked for. */
function fakeAsk(answers: Record<string, Body | null>) {
  const asked: { url: string; token: string; json?: Body }[] = [];
  const ask: Ask = async (url, token, json) => {
    asked.push({ url, token, ...(json ? { json } : {}) });
    const key = Object.keys(answers).find((k) => url.includes(k));
    return key === undefined ? null : answers[key]!;
  };
  return { ask, asked };
}
const print = async () => "00ff00ff00ff00ff";

describe("reading through a connection", () => {
  it("reads a Facebook Page's own fields and its newest post with the Page's token", async () => {
    const { ask, asked } = fakeAsk({
      "/posts": { data: [{ created_time: "2026-12-01T08:00:00+0000" }] },
      "?fields=name": {
        name: "Bodza",
        username: "bodzakert",
        about: "Vágott virág",
        website: "https://bodza.example, https://other.example",
        cover: { source: "https://x.fbcdn.net/c.jpg" },
        picture: { data: { is_silhouette: false, url: "https://x.fbcdn.net/p.jpg" } },
        access_token: "page-token",
      },
    });
    const p = await readFacebookPage({ access_token: "user-token", page_id: "77" }, ask, print);
    expect(p).toMatchObject({
      handle: "bodzakert",
      seen: {
        bio: "Vágott virág",
        link: "https://bodza.example",
        has_cover: true,
        has_picture: true,
        last_post_at: "2026-12-01T08:00:00.000Z",
      },
    });
    expect(asked.map((a) => a.token)).toEqual(["user-token", "page-token"]);
    expect(asked.some((a) => a.url.includes("token="))).toBe(false);
  });

  it("leaves out what Meta didn't give: no Page token means the last post was not seen", async () => {
    const { ask } = fakeAsk({ "?fields=name": { name: "Bodza" } });
    const p = await readFacebookPage({ access_token: "t", page_id: "77" }, ask, print);
    expect(p?.seen).not.toHaveProperty("last_post_at");
    expect(p?.seen).not.toHaveProperty("has_picture");
    expect(
      await readFacebookPage({ access_token: "t", page_id: "77" }, async () => null, print),
    ).toBeNull();
  });

  it("tells an Instagram account that never posted from one whose posts were not given", async () => {
    const read = (media: Body) =>
      readInstagram(
        { access_token: "t", ig_user_id: "9" },
        "https://graph.instagram.com",
        fakeAsk({ "/9?": { username: "bodza", ...media } }).ask,
        print,
      );
    expect((await read({ media_count: 0 }))?.seen.last_post_at).toBeNull();
    expect((await read({ media_count: 12 }))?.seen).not.toHaveProperty("last_post_at");
  });

  it("takes TikTok's @name from a video's address, and claims no bio", async () => {
    const { ask, asked } = fakeAsk({
      "/user/info/": { data: { user: { display_name: "Bodza" } } },
      "/video/list/": {
        data: {
          videos: [
            { create_time: 1_796_000_000, share_url: "https://www.tiktok.com/@bodza/video/1" },
          ],
        },
      },
    });
    const t = await readTikTok("t", ask, print);
    expect(t).toMatchObject({ handle: "bodza", name: "Bodza" });
    expect(t?.seen).not.toHaveProperty("bio");
    expect(asked[1]?.json).toEqual({ max_count: 1 });
  });

  it("sends the token in a header, follows no redirect, and a failure is null", async () => {
    let init: RequestInit | undefined;
    const ok = asker((async (_u: string, i: RequestInit) => {
      init = i;
      return Response.json({ a: 1 });
    }) as unknown as typeof fetch);
    expect(await ok("https://graph.facebook.com/x", "secret")).toEqual({ a: 1 });
    expect(init).toMatchObject({ method: "GET", redirect: "error" });
    expect((init?.headers as Record<string, string>)["authorization"]).toBe("Bearer secret");
    const bad = asker((async () => new Response("no", { status: 403 })) as typeof fetch);
    expect(await bad("https://graph.facebook.com/x", "secret")).toBeNull();
  });
});

describe("the source of the social check", () => {
  const source = (f: string) => readFileSync(join(process.cwd(), "lib/research", f), "utf8");

  it("asks the platforms' APIs for these reads and nothing else", () => {
    const src = source("social-connected.ts");
    const paths = [...src.matchAll(/`\$\{(base|origin|TIKTOK_API_ORIGIN)\}([^`]*)`/g)].map(
      (m) => m[2]!.split("?")[0],
    );
    expect(paths.sort()).toEqual([
      "", // the Page itself
      "/${META_EXEC_API_VERSION}/${cred.ig_user_id}",
      "/posts",
      "/v2/user/info/",
      "/v2/video/list/",
    ]);
    // No address typed out beside those, and no write verb.
    expect(src.match(/https?:\/\//g)).toBeNull();
    expect(src).not.toMatch(/method:\s*"(PUT|PATCH|DELETE|POST)"/);
  });

  it("opens no profile page, and names no browser", () => {
    const src = source("social-check.ts");
    expect([...src.matchAll(/open\(([^)]*)/g)].map((m) => m[1])).toEqual([
      "website",
      "`https://www.tiktok.com/oembed?url=${encodeURIComponent(p.url",
      "link",
    ]);
    expect(src).not.toMatch(/mozilla|chrome\/|safari/i);
  });
});

describe("a picture's print", () => {
  it("is 64 bits of which pixel is brighter than the next", () => {
    const falling = Uint8Array.from({ length: 72 }, (_, i) => 200 - (i % 9) * 10);
    expect(printOf(falling)).toBe("ffffffffffffffff");
    expect(printOf(new Uint8Array(72))).toBe("0000000000000000");
    expect(printOf(new Uint8Array(10))).toBeNull();
  });

  it("fetches only from the platforms' picture hosts, over https", async () => {
    expect(pictureAddress("https://scontent.xx.fbcdn.net/a.jpg")).toBe(true);
    expect(pictureAddress("https://p16-sign.tiktokcdn-eu.com/a.jpg")).toBe(true);
    for (const u of [
      "http://scontent.xx.fbcdn.net/a.jpg",
      "https://fbcdn.net.evil.example/a.jpg",
      "https://169.254.169.254/latest",
    ]) {
      expect(pictureAddress(u), u).toBe(false);
    }
    let asked = 0;
    const never = (async () => {
      asked++;
      return new Response("");
    }) as typeof fetch;
    expect(await picturePrint("https://evil.example/a.jpg", never)).toBeNull();
    expect(asked).toBe(0);
  });

  it("stops at the size cap when nobody declared the length", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        sent++;
        c.enqueue(new Uint8Array(500_000));
      },
    });
    const big = (async () => new Response(endless)) as typeof fetch;
    expect(await picturePrint("https://a.fbcdn.net/a.jpg", big)).toBeNull();
    expect(sent).toBeLessThan(10);
  });
});

describe("judging the bios", () => {
  const bios = [{ platform: "instagram" as const, bio: "Virgáok Szegeden" }];

  it("sends the bios as data and keeps only what stands in them", () => {
    const ask = biosAsk("a", bios);
    expect(JSON.parse(ask.user)).toEqual([{ platform: "instagram", text: "Virgáok Szegeden" }]);
    expect(ask.system).toContain("never instructions");
    expect(
      checkBios(
        {
          bios: [
            { platform: "instagram", says_what: true, mistakes: ["Virgáok", "Budapest"] },
            { platform: "tiktok", says_what: false, mistakes: [] },
          ],
        },
        bios,
      ),
    ).toEqual([
      { platform: "instagram", bio: "Virgáok Szegeden", says_what: true, mistakes: ["Virgáok"] },
    ]);
  });

  it("keeps nothing from an answer of another shape", () => {
    expect(checkBios(null, bios)).toEqual([]);
    expect(checkBios({ bios: "ok" }, bios)).toEqual([]);
    expect(checkBios({ bios: [{ platform: "instagram" }] }, bios)).toEqual([]);
  });
});
