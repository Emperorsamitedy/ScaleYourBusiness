// The one list of /connections (TASKS-TEDI 140, 142): each platform once, its
// permission to change things in its own row, the owner's own platforms first,
// and every old address landing on the right row.

import { describe, expect, it } from "vitest";
import type { WantedPlatform } from "../../lib/connectors/wanted";
import { PLATFORMS, NAMED_PLATFORMS } from "../../lib/connectors/named-tools";
import { SCOPE_GUIDE, isProviderId } from "../../lib/connectors/scopes";
import type { HeldConnection, Raise } from "../../lib/execution/raises";
import { raises } from "../../lib/execution/raises";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import type { PostingPlatform } from "./posting";
import { POSTING_NAME, SERVICE_ID } from "./posting";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, WRITE_CARD_IDS } from "./raise";
import type { ListInput, ListRow } from "./rows";
import {
  PAGE_PARTS,
  accessOf,
  couldGive,
  landing,
  landingLater,
  leadRow,
  listRows,
  offersOwnWay,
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
      email: { configured: true, connection: null },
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
  name: POSTING_NAME[platform],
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
const AREAS = ["posting", "analytics", "comments", "messaging"] as const;
/** Connected, with everything ScaleX can ask for there given. */
const given: Partial<PostingCard> = {
  ...on,
  can_ask: [...AREAS],
  areas: { posting: "granted", analytics: "granted", comments: "granted", messaging: "granted" },
  areas_read_at: "2027-01-10T04:50:00Z",
  more: null,
};
/** Connected, with the messages kept back. */
const lessGiven: Partial<PostingCard> = {
  ...given,
  areas: { posting: "granted", analytics: "granted", comments: "granted", messaging: "missing" },
  more: { areas: ["messaging"], consent: [] },
};

describe("what the server can't connect (TASKS-TEDI 159)", () => {
  const none = { configured: false, connection: null };

  it("campaign email offers Connect only where the server can send it, or it is held", () => {
    expect(row(list(), "email_campaign").available).toBe(true);
    const cannot = list({ email: { configured: false, connection: null } });
    expect(row(cannot, "email_campaign").available).toBe(false);
    const held = list({ email: { configured: false, connection: { status: "connected" } } });
    expect(row(held, "email_campaign")).toMatchObject({ available: true, held: true });
  });

  it("one an answer names says what it gives and what to do until then; one that only failed to load doesn't", () => {
    const wanted = [want("google_business_reviews", "not_yet")];
    const google = { ...none, last_read: null };
    expect(row(list({ google, wanted }), "google_business_reviews").gives).toContain(
      "panel.meanwhile.google_business_reviews",
    );
    const unread = list({ google: null, wanted: [want("google_business_reviews", "to_connect")] });
    expect(row(unread, "google_business_reviews")).toMatchObject({ gives: "", unread: true });
  });

  it("Google Ads says so while only Google's test accounts can be connected", () => {
    const at = (access_level: string) =>
      row(list({ gads: { ...off, last_read: null, access_level } }), "google_ads").gives;
    expect(at("test")).toContain("panel.testOnly");
    expect(at("basic")).not.toContain("panel.testOnly");
  });

  it("WhatsApp leads to the weekly summary only where it can be sent, and is never one to connect", () => {
    const wanted = [want("whatsapp", "not_yet")];
    expect(row(list({ wanted, whatsapp: true }), "whatsapp")).toMatchObject({
      available: false,
      instead: { href: "/watch" },
    });
    expect(row(list({ wanted }), "whatsapp").instead).toBeUndefined();
  });
});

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
    const none = { instagram: false, facebook: false, tiktok: false };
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

describe("TikTok through the posting service", () => {
  const none = { configured: false, connection: null, audited: false };
  const unaudited = { ...off, audited: false };

  it("reads like Instagram's row, also where ScaleX has no TikTok app of its own", () => {
    for (const tiktok of [none, null, unaudited]) {
      const rows = list({ tiktok, posting: [card("tiktok")] });
      expect(row(rows, "tiktok")).toMatchObject({
        card: "tiktok_service",
        connect: "posting.connect.tiktok",
        gives: "panel.social.postsAndReads",
        available: true,
        unread: false,
        held: false,
      });
    }
    // Without the service it stays as it was.
    expect(row(list({ tiktok: none }), "tiktok")).toMatchObject({
      available: false,
      gives: "panel.tiktok.soon",
    });
    expect(row(list({ tiktok: unaudited }), "tiktok").gives).toContain("panel.tiktok.private");
  });

  it("connected, stopped, or with the business's own sign-in, which comes first", () => {
    const at = (over: Partial<PostingCard>, more: Partial<ListInput> = {}) =>
      row(list({ tiktok: none, posting: [card("tiktok", over)], ...more }), "tiktok");
    expect(at(on)).toMatchObject({ held: true, broken: false, card: "tiktok_service" });
    expect(at({ ...on, state: "sign_in_again", route: null })).toMatchObject({
      held: true,
      broken: true,
    });
    const own = { status: "connected" as const, last_error: null };
    const first = at({ route: "own" }, { tiktok: { ...off, audited: true, connection: own } });
    expect(first).toMatchObject({ held: true, card: "tiktok_publish", connect: null });
  });

  it("an address naming either way in opens the one that stands", () => {
    const ownHeld = { instagram: false, facebook: false, tiktok: false };
    const posting = [card("tiktok")];
    expect(standingCard("tiktok_publish", { posting, ownHeld })).toBe("tiktok_service");
    expect(standingCard("tiktok_service", { posting: [], ownHeld })).toBe("tiktok_publish");
    expect(landing("?posting=connected&platform=tiktok")).toMatchObject({
      row: "tiktok",
      card: "tiktok_service",
    });
  });
});

describe("the business's own sign-in beside the posting service's", () => {
  const no = { aside: true, held: false, used: false, open: false };

  it("is offered only where it lets an ordinary person in, or is theirs already", () => {
    expect(offersOwnWay(no)).toBe(false);
    for (const one of ["held", "used", "open"] as const) {
      expect(offersOwnWay({ ...no, [one]: true }), one).toBe(true);
    }
    // With nothing beside it, it is the only way there is.
    expect(offersOwnWay({ ...no, aside: false })).toBe(true);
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
    const through = list({ posting: [card("instagram"), card("facebook"), card("tiktok")] });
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

describe("what a row says of its last read (TASKS-TEDI 159)", () => {
  const READ = "2026-12-28T09:00:00Z";
  const of = (over: Partial<Connection>) => {
    const { read: said, reading } = row(list({ live: [read("stripe", over)] }), "stripe");
    return [said, reading];
  };

  it("a key's: failed, none yet, or nothing where it went well or is to be put right", () => {
    expect(of({ last_sync_at: READ })).toEqual([null, true]);
    expect(of({})).toEqual(["never", true]);
    expect(of({ last_sync_at: READ, last_error: "No answer." })[0]).toBe("failed");
    expect(of({ status: "paused", last_error: "No answer." })[0]).toBeNull();
    expect(row(list(), "stripe")).toMatchObject({ read: null, reading: true });
  });

  it("a sign-in's, by the connection or by the read itself", () => {
    const google = (over: object) =>
      row(
        list({
          google: {
            configured: true,
            connection: { status: "connected", last_error: null },
            last_read: READ,
            ...over,
          },
        }),
        "google_business_reviews",
      ).read;
    expect(google({})).toBeNull();
    expect(google({ read_failed: true })).toBe("failed");
    expect(google({ last_read: null })).toBe("never");
    expect(google({ connection: null, last_read: null })).toBeNull();
  });

  it("a Page's through the posting service or its own; Instagram's own sign-in says nothing of it", () => {
    const service = (over: Partial<PostingCard>) =>
      row(list({ posting: [card("facebook", { ...on, ...over })] }), "facebook");
    expect(service({ last_read: READ })).toMatchObject({ read: null });
    expect(service({ last_read: READ }).at).not.toBeNull();
    expect(service({ last_read: READ, last_read_failed: true }).read).toBe("failed");
    expect(service({}).read).toBe("never");
    // The account's own reading counts as well, whichever is newer (TASKS-TEDI 189).
    expect(service({ last_read_at: READ })).toMatchObject({ read: null });
    const own = (metaRead: NonNullable<ListInput["metaRead"]>) =>
      row(
        list({ writes: [{ provider: "meta_publish", status: "connected" }], metaRead }),
        "facebook",
      ).read;
    expect(own({ last_read: READ, last_read_failed: false })).toBeNull();
    expect(own({ last_read: null, last_read_failed: false })).toBe("never");
    const ig = { configured: true, connection: { status: "connected", last_error: null } } as const;
    const alone = list({
      instagram: ig,
      writes: [{ provider: "instagram_publish", status: "connected" }],
    });
    expect(row(alone, "instagram")).toMatchObject({ held: true, read: null, at: null });
  });

  it("only the permission to change is held: nothing is read", () => {
    const rows = list({ writes: [{ provider: "shopify_write", status: "connected" }] });
    expect(row(rows, "shopify")).toMatchObject({ held: true, reading: false, read: null });
    const both = list({
      live: [read("shopify", { last_sync_at: READ })],
      writes: [{ provider: "shopify_write", status: "connected" }],
    });
    expect(row(both, "shopify").reading).toBe(true);
  });
});

describe("how much access a row has (TASKS-TEDI 145)", () => {
  const offered = (id: string): ProviderOption => ({
    ...provider(id),
    guide: isProviderId(id) ? [...SCOPE_GUIDE[id]] : [],
  });
  /** A key with everything its guide asks for, but for the scopes left out. */
  const full = (id: string, without: string[] = [], over: Partial<Connection> = {}) =>
    read(id, {
      granted_scopes: offered(id)
        .guide.map((g) => g.scope)
        .filter((s) => !without.includes(s)),
      ...over,
    });
  const write = (id: string, over: Partial<HeldConnection> = {}): HeldConnection => ({
    provider: id,
    status: "connected",
    earlier_consent: false,
    ...over,
  });
  /** A row's access the way the screen asks for it: the list, and what can still be given. */
  const access = (
    id: string,
    i: {
      live?: Connection[];
      writes?: HeldConnection[] | null;
      may?: boolean;
      canAsk?: boolean;
      over?: Partial<ListInput>;
    } = {},
  ) => {
    const { live = [], writes = [], may = true, canAsk = true, over = {} } = i;
    const rows = list({
      providers: Object.keys(SCOPE_GUIDE).map(offered),
      live,
      writes: writes ?? [],
      ...over,
    });
    const more = raises({ reads: live, writes, offered: () => canAsk });
    return accessOf(row(rows, id), { may, writes, more });
  };
  const signedIn = { configured: true, connection: { status: "connected", last_error: null } };
  const shop = { live: [full("shopify")], writes: [write("shopify_write")] };

  it("a platform that is only ever read is at its highest once it is read", () => {
    for (const id of ["stripe", "woocommerce", "ga4", "search_console", "square"]) {
      expect(access(id, { live: [full(id)] }), id).toEqual("all");
    }
  });

  it("read and allowed to make changes, it has all it can have", () => {
    expect(access("shopify", shop)).toEqual("all");
    const ads = { live: [full("meta_ads")], writes: [write("meta_ads")] };
    expect(access("meta_ads", ads)).toEqual("all");
  });

  it("one permission for everything is all of it", () => {
    const google = { google: { ...signedIn, last_read: null } } as Partial<ListInput>;
    const writes = [write("google_business_reviews")];
    expect(access("google_business_reviews", { writes, over: google })).toEqual("all");
    const gads = { gads: { ...signedIn, last_read: null } } as Partial<ListInput>;
    expect(access("google_ads", { writes: [write("google_ads")], over: gads })).toEqual("all");
    const ttads = { ttads: { ...signedIn, last_read: null } } as Partial<ListInput>;
    expect(access("tiktok_ads", { writes: [write("tiktok_ads")], over: ttads })).toEqual("all");
    const tiktok = { tiktok: { ...signedIn, audited: true } } as Partial<ListInput>;
    expect(access("tiktok", { writes: [write("tiktok_publish")], over: tiktok })).toEqual("all");
    const email = {
      email: { configured: true, connection: { status: "connected" } },
    } as Partial<ListInput>;
    expect(access("email_campaign", { writes: [write("email_campaign")], over: email })).toEqual(
      "all",
    );
  });

  it("Facebook and Instagram have all, whichever way they were connected", () => {
    const page = { writes: [write("meta_publish")], over: { metaHasInstagram: true } };
    expect(access("facebook", page)).toEqual("all");
    expect(access("instagram", page)).toEqual("all");
    const service = {
      writes: [write("instagram_service"), write("facebook_service")],
      over: { posting: [card("instagram", given), card("facebook", given)] },
    };
    expect(access("facebook", service)).toEqual("all");
    // Each sign-in has all it can have; the opened row says posts come down in the app.
    expect(access("instagram", service)).toBe("all");
    const own = { instagram: signedIn } as Partial<ListInput>;
    expect(access("instagram", { writes: [write("instagram_publish")], over: own })).toBe("all");
    // …but not one that was given for less.
    const less = [write("instagram_publish", { earlier_consent: true })];
    expect(access("instagram", { writes: less, over: own })).toBeNull();
  });

  it("Facebook through the posting service is all, also where Meta Ads is used: an ad runs as that Page", () => {
    const over = { posting: [card("facebook", given)] };
    const page = write("facebook_service");
    expect(access("facebook", { writes: [page, write("meta_ads")], over })).toEqual("all");
    expect(access("facebook", { writes: [page], live: [full("stripe")], over })).toEqual("all");
  });

  it("through the posting service it goes by what was really given (TASKS-TEDI 191)", () => {
    const at = (over: Partial<PostingCard>) =>
      access("instagram", {
        writes: [write("instagram_service")],
        over: { posting: [card("instagram", over)] },
      });
    expect(at(given)).toBe("all");
    expect(at(lessGiven)).toBe("part");
    // What was given isn't known yet, or the sign-in stopped: neither is said.
    expect(at(on)).toBeNull();
    expect(at({ ...given, areas_read_at: null })).toBeNull();
    expect(at({ ...lessGiven, state: "sign_in_again" })).toBeNull();
    expect(at({ ...lessGiven, more: null })).toBeNull();
  });

  it("the business's own sign-in is not the highest access where the service's would give more (TASKS-TEDI 191)", () => {
    const instead = { areas: ["comments", "messaging"], consent: [], now: "posts", first: null };
    const at = (platform: "instagram" | "facebook", over: Partial<PostingCard>, by: string) =>
      access(platform, {
        writes: [write(by)],
        over: {
          ...(by === "instagram_publish"
            ? ({ instagram: signedIn } as Partial<ListInput>)
            : { metaHasInstagram: true }),
          posting: [card(platform, { route: "own", ...over })],
        },
      });
    for (const [platform, by] of [
      ["instagram", "instagram_publish"],
      ["instagram", "meta_publish"],
      ["facebook", "meta_publish"],
    ] as const) {
      const offer = { instead } as Partial<PostingCard>;
      expect(at(platform, offer, by), `${platform} ${by}`).toBe("part");
      // Closed to this business, or nothing more there: as it was.
      expect(at(platform, { instead: null }, by), `${platform} ${by}`).toBe("all");
      expect(at(platform, {}, by), `${platform} ${by}`).toBe("all");
    }
  });

  it("a row says comments and messages are read only where they are, or will be", () => {
    const gives = (over: Partial<PostingCard>) =>
      row(list({ posting: [card("instagram", over)] }), "instagram").gives;
    expect(gives(given)).toBe("panel.social.postsAndPeople");
    expect(gives({ can_ask: [...AREAS] })).toBe("panel.social.postsAndPeople");
    expect(gives(lessGiven)).toBe("panel.social.postsAndReads");
    expect(gives({ can_ask: ["posting", "analytics"] })).toBe("panel.social.postsAndReads");
  });

  it("a permission that was given and Shopify keeps back is still to be allowed there", () => {
    const kept = [full("shopify", [], { customer_data_withheld: true })];
    expect(access("shopify", { ...shop, live: kept })).toBe("part");
  });

  it("never calls a permission optional that the platform can't be read without", () => {
    expect(access("square", { live: [full("square", ["PAYMENTS_READ"])] })).toBeNull();
    const both = full("square", ["PAYMENTS_READ", "ORDERS_READ"]);
    expect(access("square", { live: [both] })).toBeNull();
  });

  it("an optional part that wasn't given is never called all; what one button never asks for isn't missing", () => {
    const carts = [full("shopify", ["read_customers"])];
    expect(access("shopify", { ...shop, live: carts })).toEqual("part");
    const button = [full("shopify", ["read_customers"], { one_button: true })];
    expect(access("shopify", { ...shop, live: button })).toBe("all");
    const square = full("square", ["APPOINTMENTS_READ", "APPOINTMENTS_ALL_READ", "ORDERS_READ"]);
    expect(access("square", { live: [square] })).toEqual("part");
  });

  it("says nothing while the permission to make changes can still be given: the link does", () => {
    expect(access("shopify", { live: [full("shopify")] })).toBeNull();
    // Not given, and this server can't ask for it now: still not all of it.
    expect(access("shopify", { live: [full("shopify")], canAsk: false })).toBeNull();
  });

  it("says nothing of a row that is broken, paused, not connected or couldn't be read", () => {
    for (const status of ["paused", "failed"] as const) {
      expect(access("stripe", { live: [full("stripe", [], { status })] }), status).toBeNull();
    }
    expect(
      access("shopify", { ...shop, writes: [write("shopify_write", { status: "paused" })] }),
    ).toBeNull();
    expect(access("stripe")).toBeNull();
    const drawn = new Set(WRITE_CARD_IDS.filter((c) => c !== "meta_publish"));
    const page = { writes: [write("meta_publish")], over: { drawn } };
    expect(access("facebook", page)).toBeNull();
  });

  it("says nothing while what can be given isn't known, also where the permission's card isn't drawn", () => {
    expect(access("stripe", { live: [full("stripe")], writes: null })).toBeNull();
    expect(access("shopify", { ...shop, writes: null })).toBeNull();
    const drawn = new Set(WRITE_CARD_IDS.filter((c) => c !== "shopify_write"));
    expect(access("shopify", { live: [full("shopify")], over: { drawn } })).toBeNull();
  });

  it("says nothing to someone who can't connect or give permissions, or while that isn't known", () => {
    expect(access("shopify", { ...shop, may: false })).toBeNull();
    expect(access("stripe", { live: [full("stripe")], may: false })).toBeNull();
  });

  it("says nothing when only the permission to change is held and nothing reads", () => {
    expect(access("shopify", { ...shop, live: [] })).toBeNull();
  });

  it("says nothing of a permission given for less, or one that couldn't be compared", () => {
    const google = { google: { ...signedIn, last_read: null } } as Partial<ListInput>;
    for (const earlier_consent of [true, null]) {
      const writes = [write("google_business_reviews", { earlier_consent })];
      for (const canAsk of [true, false]) {
        expect(access("google_business_reviews", { writes, canAsk, over: google })).toBeNull();
      }
    }
  });

  it("says nothing of a source no longer offered: what it could have isn't known", () => {
    expect(access("stripe", { live: [full("stripe")], over: { providers: [] } })).toBeNull();
  });
});

describe("the owner's own platforms first (TASKS-TEDI 140)", () => {
  const first = ["stripe", "google_business_reviews", "instagram", "shopify", "ga4"];

  it("what to put right, what is connected, what to connect, what can't be yet; then the rest", () => {
    const wanted = [
      want("etsy", "not_yet"),
      want("shopify", "connected"),
      want("instagram", "to_connect"),
      want("ga4", "to_connect"),
    ];
    const live = [read("shopify"), read("ga4", { status: "paused" }), read("stripe")];
    const rows = list({ live, wanted });
    const parts = pageParts(rows, first, wanted);
    expect(ids(parts.yours)).toEqual(["ga4", "shopify", "instagram", "etsy"]);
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
    // Nothing stopped: every "Connect" looks the same, none as if it were already pressed.
    expect(leadRow(parts)).toBeNull();
  });

  it("of what is connected, what ScaleX may also change stands before what it only reads", () => {
    const live = [read("stripe"), read("shopify")];
    const writes = [{ provider: "shopify_write", status: "connected" as const }];
    const wanted = [want("stripe", "connected"), want("shopify", "connected")];
    expect(ids(pageParts(list({ live, writes, wanted }), first, wanted).yours)).toEqual([
      "shopify",
      "stripe",
    ]);
    expect(ids(pageParts(list({ live, writes }), first, []).connected)).toEqual([
      "shopify",
      "stripe",
    ]);
  });

  it("one the owner doesn't need is with the rest, still there to take back", () => {
    const wanted = [want("instagram", "to_connect"), want("etsy", "not_needed")];
    const parts = pageParts(list({ wanted }), first, wanted);
    expect(ids(parts.yours)).toEqual(["instagram"]);
    expect(ids(parts.more)).toContain("etsy");
  });

  it("with nothing named it is the plain list", () => {
    const parts = pageParts(list(), first, []);
    expect(parts.yours).toEqual([]);
    expect(parts.start).toHaveLength(3);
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
