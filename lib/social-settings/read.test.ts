// Task 123 of TASKS-TEDI — reading an account's settings through its
// connection: the fields already allowed, the token in a header, nothing
// claimed that the platform left out; and the source holds no way to change
// a setting or to open a public profile.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GbpListing } from "../google-business/client";
import type { Ask } from "../research/social-connected";
import { googleSettings, readInstagramSettings, readPageSettings, tiktokSettings } from "./read";

type Body = Record<string, unknown>;
const AT = "2026-12-28T10:00:00.000Z";
const one = (body: Body | null) => {
  const asked: { url: string; token: string; json?: unknown }[] = [];
  const ask: Ask = async (url, token, json) => {
    asked.push({ url, token, ...(json ? { json } : {}) });
    return body;
  };
  return { ask, asked };
};

describe("a Facebook Page", () => {
  const cred = { access_token: "secret-token", page_id: "77" };
  it("gives its published state, categories, address, description and username", async () => {
    const { ask, asked } = one({
      name: "Bodza",
      username: "bodzakert",
      about: "Virágok",
      is_published: true,
      category: "Florist",
      category_list: [{ name: "Florist" }, { name: "Gift Shop" }],
      single_line_address: "Kárász utca, Szeged",
    });
    const p = await readPageSettings(cred, ask, AT);
    expect(p).toMatchObject({ handle: "bodzakert", url: "https://www.facebook.com/bodzakert" });
    expect(p?.facts).toEqual({
      published: true,
      category: "Florist, Gift Shop",
      place: true,
      about: true,
      username: true,
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ token: "secret-token" });
    expect(asked[0]!.url).not.toContain("secret-token");
    expect(asked[0]).not.toHaveProperty("json");
  });

  it("claims nothing about a field Meta left out, and nothing at all without an answer", async () => {
    expect((await readPageSettings(cred, one({ name: "Bodza" }).ask, AT))?.facts).toEqual({});
    const empty = await readPageSettings(cred, one({ about: "", location: {} }).ask, AT);
    expect(empty?.facts).toEqual({ about: false, place: false });
    expect(await readPageSettings(cred, one(null).ask, AT)).toBeNull();
  });
});

describe("an Instagram account", () => {
  const cred = { access_token: "t", ig_user_id: "5" };
  const read = (b: Body | null) =>
    readInstagramSettings(cred, "https://graph.instagram.com", one(b).ask, AT);
  it("gives its name and bio, and is professional because it could be connected", async () => {
    expect((await read({ username: "bodza", name: "Bodza", biography: "" }))?.facts).toEqual({
      professional: true,
      name: "Bodza",
      bio: "",
    });
  });
  it("is no account without a username", async () => {
    expect(await read({ name: "Bodza" })).toBeNull();
    expect(await read(null)).toBeNull();
  });
});

describe("a TikTok account", () => {
  const view = {
    username: "bodza",
    nickname: "Bodza",
    tiktok_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"] as never[],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: false,
  };
  it("is public when posts may be public, and needs both Duet and Stitch", () => {
    expect(tiktokSettings(view, AT).facts).toEqual({ public: true, comments: true, remix: true });
    expect(tiktokSettings({ ...view, stitch_disabled: true }, AT).facts.remix).toBe(false);
    expect(tiktokSettings({ ...view, comment_disabled: true }, AT).facts.comments).toBe(false);
  });
  it("is private when posts go to followers only, and says nothing of a list it doesn't know", () => {
    const priv = tiktokSettings(
      { ...view, tiktok_options: ["FOLLOWER_OF_CREATOR"] as never[], duet_disabled: true },
      AT,
    ).facts;
    expect(priv.public).toBe(false);
    expect(priv).not.toHaveProperty("remix");
    expect(tiktokSettings({ ...view, tiktok_options: [] }, AT).facts).not.toHaveProperty("public");
  });
});

describe("a Google listing", () => {
  const full: GbpListing = {
    title: "Bodza",
    category: "Florist",
    has_phone: true,
    has_website: false,
    has_hours: true,
    special_days: ["2027-01-01"],
    has_place: true,
    has_description: false,
    open: true,
    verified: true,
  };
  it("becomes facts, and what Google didn't say stays unsaid", () => {
    expect(googleSettings(full, "https://maps.google.com/x", AT).facts).toMatchObject({
      verified: true,
      open: true,
      phone: true,
      website: false,
      about: false,
    });
    const quiet = googleSettings({ ...full, open: null, verified: null, category: null }, null, AT);
    for (const k of ["open", "verified", "category"]) expect(quiet.facts).not.toHaveProperty(k);
  });
});

describe("the source", () => {
  const dir = join(process.cwd(), "lib", "social-settings");
  /** Pure: what may not stand in the module's code. */
  const faults = (src: string): string[] => {
    const code = src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    return [
      ...(code.match(/["'`](POST|PUT|PATCH|DELETE)["'`]|\bmethod:/g) ?? []),
      ...(code.match(/\bfetch\(/g) ?? []),
      ...(code.match(
        /https?:\/\/(?!business\.google\.com\/")[^"'`\s]*(instagram|facebook|tiktok|youtube|google)[^"'`\s]*/g,
      ) ?? []),
      ...(code.match(/putReply|deleteReply|patchRegularHours|publishPost/g) ?? []),
    ];
  };
  it("has no way to change a setting and opens no public profile", () => {
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(4);
    for (const f of files) expect(faults(readFileSync(join(dir, f), "utf8")), f).toEqual([]);
  });
  it("would catch either", () => {
    expect(faults(`await go(url, { method: "POST" })`).length).toBeGreaterThan(0);
    expect(faults("await fetch(url)").length).toBeGreaterThan(0);
    expect(faults(`open("https://www.instagram.com/bodza")`).length).toBeGreaterThan(0);
  });
});
