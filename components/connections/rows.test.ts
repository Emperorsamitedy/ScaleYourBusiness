// The one list of /connections (TASKS-TEDI 140, 142): each platform once, its
// permission to change things in its own row, the owner's own platforms first,
// and every old address landing on the right row.

import { describe, expect, it } from "vitest";
import type { WantedPlatform } from "../../lib/connectors/wanted";
import { PLATFORMS, NAMED_PLATFORMS } from "../../lib/connectors/named-tools";
import type { Raise } from "../../lib/execution/raises";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import type { PostingPlatform } from "./posting";
import { SERVICE_ID } from "./posting";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, WRITE_CARD_IDS } from "./raise";
import type { ListInput, ListRow } from "./rows";
import {
  PAGE_PARTS,
  couldGive,
  landing,
  landingLater,
  leadRow,
  listRows,
  pageParts,
  showsChanges,
  standingCard,
} from "./rows";
import type { Connection, ProviderOption } from "./types";
import type { CnTr } from "./words";

/** The words by their own key: which one is said is what matters here. */
const t = Object.assign((key: string) => key, {
  rich: () => null,
  has: () => true,
}) as unknown as CnTr;
const NOW = Date.parse("2026-12-28T12:00:00Z");

const provider = (id: string): ProviderOption => ({
  id,
  label: id,
  scope_verification: "reported",
  guide: [],
  credential_fields: [],
  matching: null,
  one_button: null,
});
const read = (id: string, over: Partial<Connection> = {}): Connection => ({
  id: `c-${id}`,
  provider: id,
  label: id,
  status: "connected",
  scope_verification: "reported",
  granted_scopes: [],
  cursor: null,
  last_sync_at: null,
  failure_count: 0,
  last_error: null,
  created_at: "2026-12-20T10:00:00Z",
  disconnected_at: null,
  history_days: 60,
  matching: null,
  ...over,
});
const off = { configured: true, connection: null };
const list = (over: Partial<ListInput> = {}): ListRow[] =>
  listRows(
    {
      providers: ["stripe", "shopify", "ga4", "meta_ads", "square"].map(provider),
      live: [],
      writes: [],
      drawn: new Set(WRITE_CARD_IDS),
      metaHasInstagram: false,
      instagram: off,
      tiktok: { ...off, audited: true },
      google: { ...off, last_read: null },
      gads: { ...off, last_read: null },
      ttads: { ...off, last_read: null },
      email: { connection: null },
      posting: [],
      shown: new Set(),
      wanted: [],
      ...over,
    },
    t,
    "en",
    NOW,
  );
const row = (rows: readonly ListRow[], id: string): ListRow => {
  const found = rows.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no row ${id}`);
  return found;
};
const want = (id: string, state: WantedPlatform["state"]): WantedPlatform => ({
  id,
  label: id,
  why: "marketing",
  state,
});
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);

const isService = (id: string) => (Object.values(SERVICE_ID) as string[]).includes(id);
const card = (platform: PostingPlatform, over: Partial<PostingCard> = {}): PostingCard => ({
  platform,
  name: platform === "instagram" ? "Instagram" : "Facebook",
  state: "not_connected",
  route: null,
  as: null,
  connection_id: null,
  connected_at: null,
  trouble: null,
  next: "sign_in",
  can_take_down: platform === "facebook",
  consent: [],
  ...over,
});
const on: Partial<PostingCard> = { state: "connected", route: "service", connection_id: "s1" };

describe("Instagram and a Facebook Page through the posting service (TASKS-TEDI 144)", () => {
  const both = [card("instagram"), card("facebook")];

  it("each row has its own words on its button while nothing is connected there", () => {
    const rows = list({ posting: both });
    expect(row(rows, "instagram")).toMatchObject({
      card: "instagram_service",
      connect: "posting.connect.instagram",
      held: false,
      through: null,
    });
    expect(row(rows, "facebook")).toMatchObject({
      card: "facebook_service",
      connect: "posting.connect.facebook",
      held: false,
    });
    // Without the service nothing of it is there.
    expect(row(list(), "instagram")).toMatchObject({ card: "instagram_publish", connect: null });
  });

  it("the business's own sign-in comes first, also one that waits to be put right", () => {
    const meta = { provider: "meta_publish", status: "connected" } as const;
    const own = list({
      posting: [card("instagram", { route: "own" }), card("facebook", { route: "own" })],
      writes: [meta],
      metaHasInstagram: true,
    });
    expect(row(own, "facebook")).toMatchObject({ card: "meta_publish", connect: null });
    expect(row(own, "instagram").through).toBe("facebook");
    const paused = list({ posting: both, writes: [{ ...meta, status: "paused" }] });
    expect(row(paused, "facebook")).toMatchObject({ card: "meta_publish", broken: true });
    // The Page's own sign-in without its Instagram: Instagram connects by itself.
    const page = list({ posting: both, writes: [meta] });
    expect(row(page, "instagram").card).toBe("instagram_service");
  });

  it("connected through the service it is connected, and asks for a new sign-in when it must", () => {
    const rows = list({
      posting: [
        card("instagram", on),
        card("facebook", { ...on, state: "sign_in_again", route: null }),
      ],
    });
    expect(row(rows, "instagram")).toMatchObject({ held: true, broken: false });
    expect(row(rows, "facebook")).toMatchObject({ held: true, broken: true });
    expect(row(rows, "facebook").card).toBe("facebook_service");
  });

  it("an address naming either way in opens the one that stands", () => {
    const none = { instagram: false, facebook: false };
    const at = (id: WriteCardId, ownHeld = none, posting: PostingCard[] = both) =>
      standingCard(id, { posting, ownHeld });
    expect(at("meta_publish")).toBe("facebook_service");
    expect(at("instagram_publish")).toBe("instagram_service");
    expect(at("facebook_service", { ...none, facebook: true })).toBe("meta_publish");
    expect(at("instagram_service", none, [])).toBe("instagram_publish");
    expect(at("shopify_write")).toBe("shopify_write");
  });

  it("its return lands in its own row", () => {
    expect(landing("?posting=error&platform=facebook&reason=no_pages")).toEqual({
      row: "facebook",
      card: "facebook_service",
      form: false,
      bring: "card",
    });
  });
});

describe("one row for each platform", () => {
  it("lists none twice, whatever is connected and named", () => {
    const rows = list({
      live: [read("shopify"), read("woocommerce")],
      writes: [{ provider: "shopify_write", status: "connected" }],
      wanted: [
        want("shopify", "connected"),
        want("instagram", "to_connect"),
        want("etsy", "not_yet"),
      ],
    });
    expect(new Set(ids(rows)).size).toBe(rows.length);
    // A source no longer offered, and one ScaleX can't connect, have theirs too.
    expect(ids(rows)).toEqual(expect.arrayContaining(["woocommerce", "etsy", "email_campaign"]));
  });

  it("every permission stands in the row of its own platform", () => {
    const rows = list();
    const through = list({ posting: [card("instagram"), card("facebook")] });
    for (const id of WRITE_CARD_IDS) {
      const at = isService(id) ? through : rows;
      expect(row(at, WRITE_CARDS[id].row).card, id).toBe(id);
    }
    expect(row(rows, "stripe").card).toBeNull();
  });

  it("one that can't be connected here has nothing to press; one that couldn't be read says that instead", () => {
    const rows = list({
      tiktok: { configured: false, connection: null, audited: false },
      instagram: null,
      drawn: new Set(WRITE_CARD_IDS.filter((c) => c !== "instagram_publish")),
      gads: null,
      wanted: [want("etsy", "not_yet"), want("google_ads", "to_connect")],
    });
    expect(row(rows, "tiktok")).toMatchObject({ available: false, unread: false });
    expect(row(rows, "instagram")).toMatchObject({ available: true, unread: true, card: null });
    expect(row(rows, "etsy")).toMatchObject({ available: false, unread: false });
    expect(row(rows, "google_ads")).toMatchObject({ unread: true });
  });

  it("a sign-in this server doesn't have gets a row only when an address asks for it", () => {
    const gads = { configured: false, connection: null, last_read: null };
    expect(ids(list({ gads }))).not.toContain("google_ads");
    expect(row(list({ gads, shown: new Set(["google_ads"]) }), "google_ads").available).toBe(false);
  });

  it("Instagram held by the Page leads to Facebook's row, and never draws its permission twice", () => {
    const rows = list({
      metaHasInstagram: true,
      writes: [{ provider: "meta_publish", status: "connected" }],
    });
    expect(row(rows, "instagram")).toMatchObject({ held: true, through: "facebook", card: null });
    expect(row(rows, "facebook")).toMatchObject({
      held: true,
      through: null,
      card: "meta_publish",
    });
    expect(row(list(), "instagram").through).toBeNull();
  });
});

describe("reading and changing stay two permissions in one row (rule 13)", () => {
  const none: ReadonlySet<string> = new Set();

  it("connected for reading gives no permission to change", () => {
    const shop = row(list({ live: [read("shopify")] }), "shopify");
    expect(shop).toMatchObject({ held: true, changes: false });
    // It is offered there, not given.
    expect(showsChanges(shop, none, none)).toBe(true);
  });

  it("before it is read, the permission waits, unless it is held or asked for by name", () => {
    const shop = row(list(), "shopify");
    expect(showsChanges(shop, none, none)).toBe(false);
    expect(showsChanges(shop, new Set(["shopify_write"]), none)).toBe(true);
    expect(showsChanges(shop, none, new Set(["shopify_write"]))).toBe(true);
    expect(showsChanges(shop, none, new Set(["meta_ads"]))).toBe(false);
  });

  it("a platform only this permission connects always shows it; one without any never does", () => {
    const rows = list({ live: [read("stripe")] });
    for (const id of ["instagram", "facebook", "tiktok", "google_ads", "email_campaign"]) {
      expect(showsChanges(row(rows, id), none, none), id).toBe(true);
    }
    expect(showsChanges(row(rows, "stripe"), none, none)).toBe(false);
  });

  it("a permission that stopped marks its platform's row, though reading works", () => {
    const live = [read("shopify")];
    const with_ = (status: "connected" | "paused") =>
      row(list({ live, writes: [{ provider: "shopify_write", status }] }), "shopify");
    expect(with_("paused")).toMatchObject({ broken: true, changes: false });
    expect(with_("connected")).toMatchObject({ broken: false, changes: true });
  });

  it("the row says what could still be given, and nothing for one that only connects", () => {
    const more: Raise[] = [
      { write: "shopify_write", from: "shopify", how: "allow" },
      { write: "meta_publish", from: "meta_ads", how: "allow" },
      { write: "google_business_reviews", from: null, how: "renew" },
    ];
    const rows = list({ live: [read("shopify"), read("meta_ads")] });
    expect(couldGive(row(rows, "shopify"), more)).toBe("allow");
    expect(couldGive(row(rows, "google_business_reviews"), more)).toBe("renew");
    // Facebook's own button connects it.
    expect(couldGive(row(rows, "facebook"), more)).toBeNull();
    expect(couldGive(row(rows, "stripe"), more)).toBeNull();
    expect(couldGive(row(rows, "shopify"), [])).toBeNull();
  });
});

describe("the owner's own platforms first (TASKS-TEDI 140)", () => {
  const first = ["stripe", "google_business_reviews", "instagram", "shopify", "ga4"];

  it("what to put right, what to connect, what is connected, what can't be yet; then the rest", () => {
    const wanted = [
      want("etsy", "not_yet"),
      want("shopify", "connected"),
      want("instagram", "to_connect"),
      want("ga4", "to_connect"),
    ];
    const live = [read("shopify"), read("ga4", { status: "paused" }), read("stripe")];
    const rows = list({ live, wanted });
    const parts = pageParts(rows, first, wanted);
    expect(ids(parts.yours)).toEqual(["ga4", "instagram", "shopify", "etsy"]);
    expect(ids(parts.connected)).toEqual(["stripe"]);
    // One of their own is still to be connected: nothing else is recommended over it.
    expect(parts.start).toEqual([]);
    const all = PAGE_PARTS.flatMap((p) => ids(parts[p]));
    expect([...all].sort()).toEqual([...ids(rows)].sort());
    expect(leadRow(parts)?.id).toBe("ga4");
  });

  it("with all of theirs connected, the best of the rest is recommended again", () => {
    const wanted = [want("shopify", "connected")];
    const parts = pageParts(list({ live: [read("shopify")], wanted }), first, wanted);
    expect(ids(parts.yours)).toEqual(["shopify"]);
    expect(ids(parts.start)).toEqual(["stripe", "google_business_reviews", "instagram"]);
    expect(leadRow(parts)?.id).toBe("stripe");
  });

  it("one the owner doesn't need is with the rest, still there to take back", () => {
    const wanted = [want("instagram", "to_connect"), want("etsy", "not_needed")];
    const parts = pageParts(list({ wanted }), first, wanted);
    expect(ids(parts.yours)).toEqual(["instagram"]);
    expect(ids(parts.more)).toContain("etsy");
  });

  it("with nothing named it is the plain list, and what couldn't be read is never what to do next", () => {
    const parts = pageParts(list(), first, []);
    expect(parts.yours).toEqual([]);
    expect(parts.start).toHaveLength(3);
    const unread = { id: "a", held: false, broken: false, available: true, unread: true };
    expect(leadRow({ yours: [unread], connected: [], start: [], more: [] })).toBeNull();
  });
});

describe("where an address lands", () => {
  it("one to a permission opens its platform's row with that permission's form", () => {
    for (const id of WRITE_CARD_IDS) {
      expect(landing(`?tab=write&focus=${WRITE_CARDS[id].title}`), id).toEqual({
        row: WRITE_CARDS[id].row,
        card: id,
        form: true,
        bring: null,
      });
    }
  });

  it("a sign-in coming back opens the row that answers, without a form", () => {
    expect(landing("?instagram=connected")).toEqual({
      row: "instagram",
      card: "instagram_publish",
      form: false,
      bring: "card",
    });
    expect(landing("?meta=pick&provider=meta_ads")).toMatchObject({ row: "meta_ads" });
    expect(landing("?meta=pick&provider=meta_publish")).toMatchObject({ row: "facebook" });
    expect(landing("?gads=error&reason=denied")).toMatchObject({ card: "google_ads" });
  });

  it("one to a source opens its row, the page guide is with Facebook, and files are further down", () => {
    expect(landing("?tab=read&focus=cn-src-stripe")).toMatchObject({ row: "stripe", card: null });
    expect(landing("?guide=page")).toMatchObject({ row: "facebook", bring: "row" });
    expect(landing("?tab=files")).toMatchObject({ row: null, bring: "files" });
  });

  it("one that names no platform stays at the top; a card of the files is found by its own id", () => {
    for (const s of [
      "",
      "?tab=write",
      "?tab=read",
      "?reason=denied",
      "?tab=files&focus=bk-title",
    ]) {
      expect(landing(s), s).toBeNull();
    }
  });

  it("a link followed while the page is open goes to its row itself", () => {
    expect(landingLater(`tab=write&focus=${WRITE_CARDS.tiktok_publish.title}`)).toMatchObject({
      row: "tiktok",
      form: true,
      bring: "card",
    });
    expect(landingLater("focus=cn-src-stripe")).toMatchObject({ row: "stripe", bring: "row" });
    expect(landingLater("tab=files")).toMatchObject({ bring: "files" });
    expect(landingLater("")).toBeNull();
  });

  it("every link of the reminders leads to a row that is really there", () => {
    const rows = ids(
      list({
        providers: [
          "stripe",
          "shopify",
          "woocommerce",
          "square",
          "ga4",
          "search_console",
          "meta_ads",
        ].map(provider),
      }),
    );
    for (const p of NAMED_PLATFORMS) {
      const at = landing(PLATFORMS[p].href().split("/connections")[1] ?? "");
      expect(at?.row, p).not.toBeNull();
      expect(rows, p).toContain(at?.row);
    }
  });
});
