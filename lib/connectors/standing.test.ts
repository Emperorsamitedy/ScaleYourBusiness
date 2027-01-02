// Where each platform stands (TASKS-TEDI 159), held to the page itself: for
// the same connections, the menu's figures are the rows and the heading of
// /connections, and the list's own states. No database.

import { describe, expect, it } from "vitest";
import type { WriteConnection } from "../../components/connections/patch";
import { headline } from "../../components/connections/patch";
import type { PostingPlatform } from "../../components/connections/posting";
import { SERVICE_ID } from "../../components/connections/posting";
import { WRITE_CARDS, WRITE_CARD_IDS } from "../../components/connections/raise";
import type { ListInput } from "../../components/connections/rows";
import { listRows } from "../../components/connections/rows";
import type { Connection, ProviderOption } from "../../components/connections/types";
import type { CnTr } from "../../components/connections/words";
import type { PostingCard } from "../execution/posting-service-login";
import { englishTr } from "../i18n/tr";
import type { HeldRow } from "./standing";
import { EMAIL_ROW, countStandings, standings } from "./standing";

const measure = (provider: string, over: Partial<HeldRow> = {}): HeldRow => ({
  provider,
  purpose: "measure",
  status: "connected",
  last_error: null,
  last_sync_at: null,
  ...over,
});
const execute = (provider: string, over: Partial<HeldRow> = {}): HeldRow =>
  measure(provider, { purpose: "execute", ...over });

const provider = (id: string): ProviderOption => ({
  id,
  label: id,
  scope_verification: "reported",
  guide: [],
  credential_fields: [],
  matching: null,
  one_button: null,
});
const words = Object.assign((key: string) => key, {
  rich: () => null,
  has: () => true,
}) as unknown as CnTr;

/** The page's rows and heading for these connections, as ConnectionsScreen builds them. */
function page(rows: readonly HeldRow[], pageHasInstagram: boolean) {
  const live = rows.filter((r) => r.status !== "disconnected");
  const reads = live.filter((r) => r.purpose === "measure" && r.provider !== "bookings_import");
  const writes = live.filter((r) => r.purpose === "execute");
  const signIn = (id: string) => {
    const on = writes.find((w) => w.provider === id) ?? null;
    return {
      configured: true,
      connection:
        on === null
          ? null
          : { status: on.status as Connection["status"], last_error: on.last_error },
    };
  };
  const works = (id: string) => writes.some((w) => w.provider === id && w.status === "connected");
  const posting = (["instagram", "facebook", "tiktok"] as const).map(
    (platform: PostingPlatform): PostingCard => {
      const on = writes.find((w) => w.provider === SERVICE_ID[platform]);
      // As the server says it (posting-service-login.ts): a working sign-in of their own comes first.
      const own =
        platform === "tiktok"
          ? works("tiktok_publish")
          : works("meta_publish") && platform === "facebook"
            ? true
            : platform === "instagram" &&
              (works("instagram_publish") || (works("meta_publish") && pageHasInstagram));
      const stopped = on !== undefined && on.status !== "connected";
      return {
        platform,
        name: ({ instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" } as const)[
          platform
        ],
        state:
          own || (on !== undefined && !stopped)
            ? "connected"
            : stopped
              ? "sign_in_again"
              : "not_connected",
        route: own ? "own" : on !== undefined && !stopped ? "service" : null,
        as: null,
        connection_id: on === undefined ? null : "s1",
        connected_at: null,
        trouble: null,
        next: "sign_in",
        can_take_down: false,
        consent: [],
      };
    },
  );
  const input: ListInput = {
    providers: [
      "shopify",
      "woocommerce",
      "stripe",
      "square",
      "ga4",
      "search_console",
      "meta_ads",
    ].map(provider),
    live: reads.map((r): Connection => ({
      id: r.provider,
      provider: r.provider,
      label: r.provider,
      status: r.status as Connection["status"],
      scope_verification: "reported",
      granted_scopes: [],
      cursor: null,
      last_sync_at: r.last_sync_at,
      failure_count: 0,
      last_error: r.last_error,
      created_at: "2026-12-20T10:00:00Z",
      disconnected_at: null,
      history_days: 60,
      matching: null,
    })),
    writes: writes.map((w) => ({ provider: w.provider, status: w.status as Connection["status"] })),
    drawn: new Set(WRITE_CARD_IDS),
    // Read from a working connection only, so a stopped Page's is not known.
    metaHasInstagram: pageHasInstagram && works("meta_publish"),
    instagram: signIn("instagram_publish"),
    tiktok: { ...signIn("tiktok_publish"), audited: true },
    google: { ...signIn("google_business_reviews"), last_read: null },
    gads: { ...signIn("google_ads"), last_read: null },
    ttads: { ...signIn("tiktok_ads"), last_read: null },
    email: { configured: true, connection: signIn(EMAIL_ROW).connection },
    posting,
    shown: new Set(),
    wanted: [],
  };
  const list = listRows(input, words, "en", Date.parse("2026-12-28T12:00:00Z"));
  const said = headline(
    list,
    writes.map((w): WriteConnection => ({
      provider: w.provider,
      label: w.provider,
      status: w.status as WriteConnection["status"],
    })),
  );
  return { list, said };
}

const CASES: [string, HeldRow[], { connected: number; needs_fixing: number }, boolean?][] = [
  ["nothing", [], { connected: 0, needs_fixing: 0 }],
  [
    "a file brought in, and appointments from one",
    [measure("bookings_import", { purpose: "import" }), measure("bookings_import")],
    { connected: 0, needs_fixing: 0 },
  ],
  [
    "a shop read and changed, one platform",
    [measure("shopify"), execute("shopify_write")],
    { connected: 1, needs_fixing: 0 },
  ],
  [
    "only the permission to change",
    [execute("shopify_write"), execute("meta_ads")],
    { connected: 0, needs_fixing: 0 },
  ],
  [
    "a permission to change that stopped",
    [measure("shopify"), execute("shopify_write", { status: "failed" })],
    { connected: 0, needs_fixing: 1 },
  ],
  ["a Page with its Instagram", [execute("meta_publish")], { connected: 2, needs_fixing: 0 }, true],
  ["a Page alone", [execute("meta_publish")], { connected: 1, needs_fixing: 0 }],
  [
    "a Page and Instagram's own sign-in",
    [execute("meta_publish"), execute("instagram_publish")],
    { connected: 2, needs_fixing: 0 },
    true,
  ],
  [
    "Instagram and Facebook through the posting service",
    [execute("instagram_service"), execute("facebook_service")],
    { connected: 2, needs_fixing: 0 },
  ],
  [
    "TikTok through the posting service",
    [execute("tiktok_service")],
    { connected: 1, needs_fixing: 0 },
  ],
  [
    "TikTok through the posting service, stopped",
    [execute("tiktok_service", { status: "paused" })],
    { connected: 0, needs_fixing: 1 },
  ],
  [
    "TikTok's own sign-in working, the service's stopped",
    [execute("tiktok_publish"), execute("tiktok_service", { status: "paused" })],
    { connected: 1, needs_fixing: 0 },
  ],
  [
    "TikTok's own sign-in stopped, while posts go through the service",
    [execute("tiktok_publish", { status: "paused" }), execute("tiktok_service")],
    { connected: 1, needs_fixing: 0 },
  ],
  [
    "Instagram through the posting service, stopped",
    [execute("instagram_service", { status: "paused" })],
    { connected: 0, needs_fixing: 1 },
  ],
  [
    "their own sign-ins stopped, while posts go through the service",
    [
      execute("instagram_publish", { status: "paused" }),
      execute("meta_publish", { status: "paused" }),
      execute("instagram_service"),
      execute("facebook_service"),
    ],
    { connected: 2, needs_fixing: 0 },
  ],
  [
    "a Page that stopped, and took its Instagram with it",
    [execute("meta_publish", { status: "paused" })],
    { connected: 0, needs_fixing: 1 },
    true,
  ],
  [
    "a working Page with its Instagram, and the service's stopped",
    [execute("meta_publish"), execute("instagram_service", { status: "paused" })],
    { connected: 2, needs_fixing: 0 },
    true,
  ],
  [
    "sources that stopped, by themselves or paused",
    [measure("stripe", { status: "failed" }), measure("ga4", { status: "paused" })],
    { connected: 0, needs_fixing: 2 },
  ],
  [
    "sign-ins of their own, one of them stopped",
    [
      execute("google_business_reviews"),
      execute("google_ads", { status: "failed" }),
      execute("tiktok_ads"),
      execute("tiktok_publish"),
    ],
    { connected: 3, needs_fixing: 1 },
  ],
  [
    "campaign email and NAV",
    [execute(EMAIL_ROW), measure("nav_online_szamla")],
    { connected: 2, needs_fixing: 0 },
  ],
  [
    "one disconnected",
    [measure("stripe"), measure("square", { status: "disconnected" })],
    { connected: 1, needs_fixing: 0 },
  ],
];

describe("the figures", () => {
  it.each(CASES)("are the page's own: %s", (_name, rows, want, pageHasInstagram = false) => {
    const got = standings(rows, { pageHasInstagram });
    expect(countStandings(got)).toMatchObject(want);

    const { list, said } = page(rows, pageHasInstagram);
    const tr = englishTr("connections");
    const parts = [
      want.connected > 0 ? tr("headline.connected", { count: want.connected }) : "",
      want.needs_fixing > 0 ? tr("headline.broken", { count: want.needs_fixing }) : "",
      want.connected + want.needs_fixing === 0 ? tr("headline.none") : "",
    ].filter((p) => p !== "");
    expect(said.startsWith(parts.join(" "))).toBe(true);

    // Row by row, too.
    const state = (id: string) => {
      const row = list.find((r) => r.id === id);
      if (row === undefined || !row.held) return "not_connected";
      return row.broken ? "needs_fixing" : row.reading === false ? "not_reading" : "connected";
    };
    for (const s of got) expect(s.state, s.id).toBe(state(s.id));
    for (const r of list.filter((x) => x.held)) expect(got.map((s) => s.id)).toContain(r.id);
  });

  it("count a connected one that was refused as needing fixing, not a night that failed", () => {
    const one = (last_error: string) =>
      countStandings(standings([measure("stripe", { last_error })], { pageHasInstagram: false }));
    const refused = englishTr("connectionsWords")("said.source.stripeRejected", {
      provider: "Stripe",
    });
    expect(one(refused)).toMatchObject({ connected: 0, needs_fixing: 1 });
    expect(one("The network was slow tonight.")).toMatchObject({ connected: 1, needs_fixing: 0 });
  });

  it("count as reading only what reads: a sign-in that posts doesn't", () => {
    const read = (...rows: HeldRow[]) =>
      countStandings(standings(rows, { pageHasInstagram: false })).reading;
    expect(read(execute("tiktok_publish"), execute(EMAIL_ROW))).toBe(0);
    expect(read(execute("google_ads"), execute("tiktok_ads"), measure("stripe"))).toBe(3);
    expect(read(measure("stripe", { status: "failed" }))).toBe(0);
    // Its orders still come in, so Home doesn't ask to connect a shop again.
    expect(read(measure("shopify"), execute("shopify_write", { status: "paused" }))).toBe(1);
    expect(read(execute("shopify_write"))).toBe(0);
  });

  it("count an account through the posting service, which is read as well, while it works", () => {
    const at = "2027-01-01T04:50:00Z";
    const of = (...rows: HeldRow[]) => standings(rows, { pageHasInstagram: false });
    const all = of(
      execute("instagram_service", { last_sync_at: at }),
      execute("facebook_service"),
      execute("tiktok_service", { status: "paused" }),
    );
    expect(countStandings(all).reading).toBe(2);
    expect(all.find((s) => s.id === "instagram")).toMatchObject({ reads: true, last_read: at });
    // The business's own sign-in there only posts.
    const own = of(execute("instagram_publish", { last_sync_at: at }));
    expect(own.find((s) => s.id === "instagram")).toMatchObject({ reads: false, last_read: null });
  });
});

describe("the permission to make changes", () => {
  it("stands in the platform's own row for exactly the cards that are read apart", () => {
    const apart = WRITE_CARD_IDS.filter((id) => WRITE_CARDS[id].reads === "apart");
    for (const id of apart) {
      const states = standings([execute(id)], { pageHasInstagram: false }).map((s) => s.state);
      expect(
        states.filter((s) => s === "not_reading"),
        id,
      ).toHaveLength(1);
      expect(states, id).not.toContain("connected");
    }
    const shop = standings([measure("shopify")], { pageHasInstagram: false });
    expect(shop.some((s) => s.state === "not_reading")).toBe(false);
  });
});
