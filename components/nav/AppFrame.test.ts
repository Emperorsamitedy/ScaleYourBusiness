import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { NavAccess, NavCounts } from "../../app/api/nav/route";
import { SIZE_BANDS } from "../../lib/core/size-features";
import {
  GROUPS,
  INSIGHT_SECTIONS,
  NEAR,
  PLACES,
  Rail,
  SideColumn,
  connectionsCount,
  groupFor,
  groupHome,
  menuItems,
  nearItems,
  onItem,
  placeFor,
  placeGroups,
  placeHome,
  roleLine,
  showsNav,
  sideSections,
  stripStop,
  supportCount,
  visibleGroups,
  waitsForSetUp,
} from "./AppFrame";
import en from "../../messages/en.json";
import { BusinessKicker, SettingsKicker } from "./BusinessKicker";
import { BusinessNameProvider, RelatedProvider } from "./NavContext";
import { RelatedLinks } from "./RelatedLinks";
import { PLACE_ICONS, SCREEN_ICONS } from "./nav-icons";

vi.mock("next/navigation", () => ({
  usePathname: () => "/profile",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const COUNTS: NavCounts = {
  set_up: true,
  business: "Fernhill Ceramics",
  business_type: null,
  watch: null,
  pending: 0,
  by_module: {},
  goals: 0,
  facts: 381,
  open_questions: 7,
  connections: 0,
  reading: 0,
  needs_reconnect: 0,
  support_open: 0,
  plan_waiting: 0,
  size_band: null,
  stock: false,
  team: false,
  pipeline: false,
  carts: false,
  access: { role: "owner", signed_in: true, businesses: [] },
};

// The owner's menu design, reorganised 2026-11-15: six labelled groups, Today first.
describe("app navigation", () => {
  it("has the six groups of the menu design, Today first", () => {
    expect(GROUPS.map((g) => g.label)).toEqual([
      "Today",
      "To approve",
      "Insights",
      "Grow",
      "Keep customers", // 2026-11-23: Grow's second half, said plainly
      "Your business",
    ]);
  });

  it("opens each group on its first screen", () => {
    const home = Object.fromEntries(GROUPS.map((g) => [g.key, groupHome(g)]));
    expect(home).toEqual({
      today: "/home",
      approve: "/proposals",
      insights: "/report",
      grow: "/grow", // 2026-11-23: Grow opens on its front page
      customers: "/customers",
      business: "/profile",
    });
    expect(groupHome({ items: [] })).toBe("/home");
  });

  it("places every owner screen in exactly one group", () => {
    const hrefs = GROUPS.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) expect(groupFor(href)).not.toBeNull();
    expect(groupFor("/customers")?.key).toBe("customers");
    expect(groupFor("/site")?.key).toBe("grow");
    expect(groupFor("/simulate")?.key).toBe("grow");
    expect(groupFor("/cash")?.key).toBe("insights");
  });

  it("puts owner screens and the chat inside the frame", () => {
    expect(showsNav("/watch")).toBe(true);
    expect(showsNav("/home")).toBe(true);
    expect(showsNav("/chat")).toBe(true);
  });

  // 2026-11-20: the shadow summary is opened from "What I may do" and had no
  // frame around it, because no menu item's address starts "/shadow".
  it("keeps a screen's page inside the frame when it lives at an address of its own", () => {
    const ladder = GROUPS.flatMap((g) => g.items).find((i) => i.href === "/ladder")!;
    expect(onItem("/shadow", ladder)).toBe(true);
    expect(onItem("/ladder", ladder)).toBe(true);
    expect(onItem("/shadowy", ladder)).toBe(false);
    expect(showsNav("/shadow")).toBe(true);
    expect(groupFor("/shadow")?.key).toBe(groupFor("/ladder")?.key);
    // A stranger's copy of it is still outside: it is somebody else's page.
    expect(showsNav("/shared/shadow/abc")).toBe(false);
    // And no page is claimed by two screens.
    const pages = GROUPS.flatMap((g) => g.items.flatMap((i) => i.pages ?? []));
    expect(new Set(pages).size).toBe(pages.length);
    const hrefs = GROUPS.flatMap((g) => g.items.map((i) => i.href));
    for (const p of pages) expect(hrefs).not.toContain(p);
  });

  // TASKS-TEDI 86: the place's own screens, in their titled groups, in the second column.
  it("lists each place's screens in its groups, six at most in each", () => {
    const listed = (place: (typeof PLACES)[number]["key"]) =>
      sideSections(place, GROUPS).map((s) => [s.title, s.items.map((i) => i.label)]);
    expect(listed("grow")).toEqual([
      [null, ["All tools"]],
      ["marketing", ["Marketing plan", "Posts", "Ads and videos", "Website", "Test an idea"]],
      ["customers", ["Customer list", "Reviews", "Abandoned carts", "Business deals", "Messages"]],
    ]);
    expect(listed("insights")).toEqual([
      ["doing", ["Report", "Charts", "Watching", "Goals"]],
      [
        "running",
        ["Cash flow", "Payments", "Stock", "Trading hours", "Team cover", "Seasons & bundles"],
      ],
      ["compare", ["Similar businesses", "Competitors", "Missing from your site"]],
    ]);
    expect(listed("decisions")).toEqual([[null, ["Waiting for you", "What Lex may do"]]]);
    for (const p of PLACES)
      for (const s of sideSections(p.key, GROUPS)) expect(s.items.length).toBeLessThanOrEqual(6);
  });

  it("has no second column on Home and the business's own pages", () => {
    expect(sideSections("home", GROUPS)).toEqual([]);
    expect(sideSections("business", GROUPS)).toEqual([]);
  });

  // TASKS-TEDI 87: nothing waits behind "N more".
  it("leaves out no screen the business has, for any size, and lists none twice", () => {
    for (const band of [null, ...SIZE_BANDS]) {
      const groups = visibleGroups(band, { ...COUNTS, carts: true, team: true });
      for (const p of PLACES.filter((x) => x.key !== "home" && x.key !== "business")) {
        const there = sideSections(p.key, groups).flatMap((s) => s.items.map((i) => i.href));
        const has = placeGroups(p.key, groups).flatMap((g) => menuItems(g).map((i) => i.href));
        expect([...there].sort(), `${p.key}, ${band}`).toEqual([...has].sort());
      }
    }
    // a new Insights screen has to be given a group, or it would be listed nowhere
    const insights = GROUPS.find((g) => g.key === "insights")!.items.map((i) => i.href);
    expect(INSIGHT_SECTIONS.flatMap((s) => s.hrefs).sort()).toEqual([...insights].sort());
  });

  it("lists no screen this business does not have, and drops a group left empty", () => {
    const hrefs = sideSections("insights", visibleGroups(null, COUNTS)).flatMap((s) =>
      s.items.map((i) => i.href),
    );
    expect(hrefs).not.toContain("/stock");
    expect(hrefs).not.toContain("/team");
    const without = GROUPS.filter((g) => g.key !== "customers");
    expect(sideSections("grow", without).map((s) => s.key)).toEqual(["front", "grow"]);
  });

  // The owner, 2026-11-18: "up to 4 max" across the top.
  it("has four places across the top and one behind the business's name", () => {
    expect(PLACES.filter((p) => p.top).map((p) => p.key)).toEqual([
      "home",
      "decisions",
      "insights",
      "grow",
    ]);
    expect(PLACES.filter((p) => !p.top).map((p) => p.key)).toEqual(["business"]);
    expect(PLACES.filter((p) => p.top).length).toBeLessThanOrEqual(4);
  });

  it("puts every group in exactly one place, so every screen has one", () => {
    const placed = PLACES.flatMap((p) => p.groups);
    expect([...placed].sort()).toEqual(GROUPS.map((g) => g.key).sort());
    expect(new Set(placed).size).toBe(placed.length);
    for (const g of GROUPS)
      for (const i of g.items) expect(placeFor(i.href), i.href).not.toBeNull();
  });

  it("finds a screen's place: Customers inside Grow, the conversation at Home", () => {
    expect(placeFor("/home")).toBe("home");
    expect(placeFor("/chat")).toBe("home");
    expect(placeFor("/proposals")).toBe("decisions");
    expect(placeFor("/ladder")).toBe("decisions");
    expect(placeFor("/cash")).toBe("insights");
    expect(placeFor("/content")).toBe("grow");
    expect(placeFor("/customers")).toBe("grow");
    expect(placeFor("/support")).toBe("grow");
    expect(placeFor("/profile")).toBe("business");
    expect(placeFor("/settings/language")).toBe("business");
    expect(placeFor("/")).toBeNull();
    expect(placeFor("/login")).toBeNull();
  });

  it("opens each place on its first screen", () => {
    expect(placeHome("home", GROUPS)).toBe("/home");
    expect(placeHome("decisions", GROUPS)).toBe("/proposals");
    expect(placeHome("insights", GROUPS)).toBe("/report");
    expect(placeHome("grow", GROUPS)).toBe("/grow");
    expect(placeHome("business", GROUPS)).toBe("/profile");
    expect(placeHome("grow", [])).toBe("/home"); // nothing to open: Home
  });

  it("lists a place's groups in the place's order: Grow, then Customers", () => {
    expect(placeGroups("grow", GROUPS).map((g) => g.key)).toEqual(["grow", "customers"]);
    expect(placeGroups("insights", GROUPS).map((g) => g.key)).toEqual(["insights"]);
    // a group this business does not see is simply absent
    const without = GROUPS.filter((g) => g.key !== "customers");
    expect(placeGroups("grow", without).map((g) => g.key)).toEqual(["grow"]);
  });

  // The owner: "all tabs having their own icons".
  it("has an icon for every screen and every place across the top", () => {
    for (const g of GROUPS)
      for (const i of g.items) expect(SCREEN_ICONS[i.href], i.href).toBeDefined();
    for (const p of PLACES.filter((x) => x.top)) expect(PLACE_ICONS[p.key], p.key).toBeDefined();
    expect(SCREEN_ICONS["/nowhere"]).toBeUndefined();
  });

  it("puts the emergency stop in the bar on every screen", () => {
    expect(stripStop("/home")).toBe(true);
    expect(stripStop("/watch")).toBe(true);
    expect(stripStop("/content")).toBe(true); // 2026-12-27: Posts gave its own up too
    expect(stripStop("/site")).toBe(true); // 2026-11-23: the Website page gave its own up
  });

  it("files What I may do under To approve, beside the queue", () => {
    expect(groupFor("/ladder")?.key).toBe("approve");
    expect(groupFor("/home")?.key).toBe("today");
  });

  // The owner, 2026-11-18: from the screens that filled the window "there's no
  // clear way to go back". The queue and the report are inside the frame now.
  it("keeps the queue and the report inside the frame", () => {
    expect(showsNav("/report")).toBe(true);
    expect(showsNav("/proposals")).toBe(true);
  });

  it("keeps the frame off public pages", () => {
    for (const p of ["/", "/intake", "/login", "/ops", "/support/test", "/shared/abc"]) {
      expect(showsNav(p)).toBe(false);
    }
  });

  // P3-24b: the needs-you flag is a count beside an item, in words, no icon.
  it("says how many connections need fixing beside Connections, else the connected count", () => {
    expect(connectionsCount({ connections: 3, needs_reconnect: 1 })).toBe("1 to fix");
    expect(connectionsCount({ connections: 3, needs_reconnect: 2 })).toBe("2 to fix");
    expect(connectionsCount({ connections: 3, needs_reconnect: 0 })).toBe("3");
    expect(connectionsCount({ connections: 0, needs_reconnect: 0 })).toBeNull();
    const item = GROUPS.flatMap((g) => g.items).find((i) => i.href === "/connections");
    expect(item?.count).toBe(connectionsCount);
  });

  // P4-11: the open-ticket count sits on the existing Support item, in words.
  it("puts open tickets beside Support, else the pending support proposals", () => {
    expect(supportCount({ support_open: 2, by_module: { support: 1 } })).toBe("2");
    expect(supportCount({ support_open: 0, by_module: { support: 1 } })).toBe("1");
    expect(supportCount({ support_open: 0, by_module: {} })).toBeNull();
    const item = GROUPS.flatMap((g) => g.items).find((i) => i.href === "/support");
    expect(item?.count).toBe(supportCount);
  });

  // Size: the menu reads the size-feature table; an unknown band shows everything.
  it("shows every item when the size band is unknown", () => {
    expect(visibleGroups(null)).toEqual(GROUPS);
  });

  it("shows each band a deterministic menu, every group still holding an item", () => {
    for (const band of SIZE_BANDS) {
      const a = visibleGroups(band);
      expect(visibleGroups(band)).toEqual(a);
      for (const g of a) expect(g.items.length).toBeGreaterThan(0);
    }
  });

  // P5-18 (rule 28): the team module is off by default, so its item is too.
  it("leaves Team cover out of the menu unless the team module is switched on", () => {
    const counts: NavCounts = {
      set_up: true,
      business: "Lumen Hair Studio",
      business_type: null,
      watch: null,
      pending: 0,
      by_module: {},
      goals: 0,
      facts: 0,
      open_questions: 0,
      connections: 0,
      reading: 0,
      needs_reconnect: 0,
      support_open: 0,
      plan_waiting: 0,
      size_band: null,
      stock: false,
      team: false,
      pipeline: false,
      carts: false,
      access: { role: "owner", signed_in: true, businesses: [] },
    };
    const hrefs = (c: NavCounts | null) =>
      visibleGroups(null, c).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(counts)).not.toContain("/team");
    expect(hrefs(null)).not.toContain("/team"); // still loading: hidden, never guessed
    expect(hrefs({ ...counts, team: true })).toContain("/team");
    expect(groupFor("/team")?.key).toBe("insights");
  });

  // Idea 47: Abandoned carts sits under Customers, only with a store connection that reads carts.
  it("shows Abandoned carts under Customers only when a shop connection reads carts", () => {
    const counts: NavCounts = {
      set_up: true,
      business: "Fernhill Ceramics",
      business_type: null,
      watch: null,
      pending: 0,
      by_module: {},
      goals: 0,
      facts: 0,
      open_questions: 0,
      connections: 1,
      reading: 0,
      needs_reconnect: 0,
      support_open: 0,
      plan_waiting: 0,
      size_band: null,
      stock: true,
      team: false,
      pipeline: false,
      carts: false,
      access: { role: "owner", signed_in: true, businesses: [] },
    };
    const hrefs = (c: NavCounts | null) =>
      visibleGroups(null, c).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(counts)).not.toContain("/carts");
    expect(hrefs(null)).not.toContain("/carts"); // still loading: hidden, never guessed
    expect(hrefs({ ...counts, carts: true })).toContain("/carts");
    expect(groupFor("/carts")?.key).toBe("customers");
  });

  // Idea 45: Reviews sits under Customers, for every business, right after Customers.
  it("shows Reviews under Customers for every business", () => {
    const customers = GROUPS.find((g) => g.key === "customers")!;
    const hrefs = customers.items.map((i) => i.href);
    expect(hrefs.indexOf("/reviews")).toBe(hrefs.indexOf("/customers") + 1);
    expect(groupFor("/reviews")?.key).toBe("customers");
    expect(customers.items.find((i) => i.href === "/reviews")?.appliesTo).toBeUndefined();
  });
});

// Idea 52: the team screen exists once someone has signed up; the role is said quietly.
describe("several businesses and the team", () => {
  const base = {
    set_up: true,
    business: "Fernhill Ceramics",
    business_type: null,
    watch: null,
    pending: 0,
    by_module: {},
    goals: 0,
    facts: 0,
    open_questions: 0,
    connections: 0,
    reading: 0,
    needs_reconnect: 0,
    support_open: 0,
    plan_waiting: 0,
    size_band: null,
    stock: false,
    team: false,
    pipeline: false,
    carts: false,
  };
  const hrefs = (c: NavCounts) => visibleGroups(null, c).flatMap((g) => g.items.map((i) => i.href));

  it("lists Team access under Your business for a signed-in person only", () => {
    const signedIn: NavCounts = {
      ...base,
      access: { role: "viewer", signed_in: true, businesses: [] },
    };
    const anonymous: NavCounts = {
      ...base,
      access: { role: "owner", signed_in: false, businesses: [] },
    };
    expect(hrefs(signedIn)).toContain("/settings/team");
    expect(hrefs(anonymous)).not.toContain("/settings/team");
    expect(groupFor("/settings/team")?.key).toBe("business");
    expect(showsNav("/settings/team")).toBe(true);
    // Counts from before idea 52 (no access field) hide it rather than throw.
    expect(hrefs(base as unknown as NavCounts)).not.toContain("/settings/team");
  });

  // Least privilege (the owner's decision of 2026-11-09): /api/payments refuses them, so the menu hides it.
  it("lists Payments for an owner only, never a manager or a viewer", () => {
    const as = (role: "owner" | "manager" | "viewer", signed_in = true): NavCounts => ({
      ...base,
      access: { role, signed_in, businesses: [] },
    });
    expect(hrefs(as("owner"))).toContain("/payments");
    expect(hrefs(as("owner", false))).toContain("/payments"); // the interview's own person
    expect(hrefs(as("manager"))).not.toContain("/payments");
    expect(hrefs(as("viewer"))).not.toContain("/payments");
    expect(hrefs(base as unknown as NavCounts)).not.toContain("/payments");
    expect(groupFor("/payments")?.key).toBe("insights");
  });

  it("says the role in plain words, and nothing before sign-up", () => {
    const line = (role: "owner" | "manager" | "viewer", signed_in = true) =>
      roleLine({ role, signed_in, businesses: [] });
    expect(line("owner")).toBe("You're an owner here");
    expect(line("manager")).toBe("You're a manager here");
    expect(line("viewer")).toBe("You're a viewer here: you can read, and press stop");
    expect(line("owner", false)).toBeNull();
    expect(roleLine(null)).toBeNull();
  });
});

describe("waitsForSetUp: the journey (ux-spec §7.0)", () => {
  const notYet = { set_up: false };
  const ready = { set_up: true };

  it("dims the screens that read the business's data until its first diagnosis", () => {
    expect(waitsForSetUp("insights", { href: "/cash" }, notYet)).toBe(true);
    expect(waitsForSetUp("grow", { href: "/content" }, notYet)).toBe(true);
    expect(waitsForSetUp("customers", { href: "/customers" }, notYet)).toBe(true);
    expect(waitsForSetUp("approve", { href: "/proposals" }, notYet)).toBe(true);
  });

  it("never dims Home, the report itself, or the business's own settings", () => {
    expect(waitsForSetUp("today", { href: "/home" }, notYet)).toBe(false);
    expect(waitsForSetUp("insights", { href: "/report" }, notYet)).toBe(false);
    expect(waitsForSetUp("business", { href: "/connections" }, notYet)).toBe(false);
    expect(waitsForSetUp("business", { href: "/profile" }, notYet)).toBe(false);
  });

  it("dims nothing once set up, or while the counts are still loading", () => {
    expect(waitsForSetUp("insights", { href: "/cash" }, ready)).toBe(false);
    expect(waitsForSetUp("insights", { href: "/cash" }, null)).toBe(false);
  });
});

describe("the two columns as drawn", () => {
  const words = { fixing: (n: number) => `${n} to fix`, open: (n: number) => `${n} open` };
  const html = (node: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        node,
      ),
    );
  /** The main column. */
  const draw = (over: Partial<NavCounts> = {}, path = "/report", access: NavAccess | null = null) =>
    html(
      createElement(Rail, {
        title: "Fernhill Ceramics",
        group: GROUPS.find((g) => g.key === "business")!,
        path,
        counts: { ...COUNTS, ...over },
        words: words as never,
        access,
      }),
    );
  /** The second column. */
  const side = (place: "decisions" | "insights" | "grow", path: string) =>
    html(
      createElement(SideColumn, {
        title: "Insights",
        sections: sideSections(place, GROUPS),
        path,
        counts: COUNTS,
        words: words as never,
      }),
    );
  const current = (out: string) =>
    [...out.matchAll(/<a[^>]*aria-current="page"[^>]*>/g)].map(
      (m) => /href="([^"]+)"/.exec(m[0])![1],
    );

  it("lists the business's whole menu, in the same order whichever page is open", () => {
    const names = (path: string) =>
      [...draw({}, path).matchAll(/<span class="sx-item-label">([^<]+)</g)].map((m) => m[1]);
    expect(names("/report")).toEqual([
      "Fact sheet",
      "Connected platforms",
      "Monthly statement",
      "History",
      "How Lex works",
      "Partner console",
      "Plan and billing",
      "Settings",
    ]);
    for (const path of ["/home", "/content", "/proposals", "/history"])
      expect(names(path)).toEqual(names("/report"));
  });

  it("ends the main column with switching business and signing out", () => {
    const out = draw({}, "/report", {
      role: "owner",
      signed_in: true,
      businesses: [
        { account_id: "a", name: "Fernhill Ceramics", current: true },
        { account_id: "b", name: "Lumen Hair Studio", current: false },
      ] as never,
    });
    const foot = out.slice(out.indexOf("sx-rail-foot"));
    expect(foot).toContain("Lumen Hair Studio");
    expect(foot).not.toContain("Fernhill Ceramics");
    expect(foot.indexOf("Sign out")).toBeGreaterThan(foot.indexOf("Lumen Hair Studio"));
  });

  it("marks the open screen in the column that lists it, and in no other", () => {
    expect(current(draw({}, "/history"))).toEqual(["/history"]);
    expect(current(draw({}, "/hours"))).toEqual([]);
    expect(current(side("insights", "/hours"))).toEqual(["/hours"]);
    expect(current(side("grow", "/growth"))).toEqual(["/studio"]);
    expect(current(side("grow", "/reviews"))).toEqual(["/reviews"]);
  });

  it("titles the groups, drawn and spoken once each; a place with one group has no title", () => {
    const out = side("grow", "/content");
    for (const title of ["Bring in customers", "Keep customers"]) {
      expect(out).toContain(`<p class="sx-rail-sec" aria-hidden="true">${title}</p>`);
      expect(out).toContain(`<ul aria-label="${title}">`);
    }
    const insights = side("insights", "/cash");
    for (const title of ["How you&#x27;re doing", "Money and daily work", "How you compare"])
      expect(insights).toContain(`>${title}</p>`);
    expect(side("decisions", "/ladder")).not.toContain("sx-rail-sec");
  });

  it("holds nothing back: no button opens or closes any of either list", () => {
    for (const out of [draw(), side("insights", "/hours"), side("grow", "/grow")]) {
      expect(out).not.toContain("aria-expanded");
      expect(out).not.toMatch(/\d+ more|sx-fold|rail-folded|data-tip/);
    }
  });

  it("names each column for a screen reader and draws neither name", () => {
    expect(draw()).toContain('<nav class="sx-rail" aria-label="Fernhill Ceramics">');
    expect(draw().replace(/<[^>]+>/g, " ")).not.toContain("Fernhill Ceramics");
    const out = side("insights", "/report");
    expect(out).toContain('<nav class="sx-side" aria-label="Insights">');
    expect(out.replace(/<[^>]+>/g, " ")).not.toContain("Insights");
  });

  it("counts the open questions beside Fact sheet, said in full, never the facts recorded", () => {
    const out = draw();
    expect(out).toContain('title="7 questions still open"><span aria-hidden="true">7</span>');
    expect(out).toContain('<span class="sr-only">7 questions still open</span>');
    expect(out).not.toContain("381");
    expect(draw({ open_questions: 1 })).toContain("1 question still open");
  });

  it("shows no number at none, or while it isn't known", () => {
    expect(draw({ open_questions: 0 })).not.toContain("still open");
    expect(draw({ open_questions: null })).not.toContain("still open");
  });

  it("puts the business's own name above its screens' headings", () => {
    const kicker = (
      name: string | null,
      line = createElement(BusinessKicker, { screen: "mode" }),
    ) =>
      renderToStaticMarkup(
        createElement(
          NextIntlClientProvider,
          { locale: "en", messages: en, timeZone: "UTC" } as never,
          createElement(BusinessNameProvider, { value: name }, line),
        ),
      ).replace(/<[^>]+>/g, "");
    expect(kicker("Fernhill Ceramics")).toBe("Fernhill Ceramics · How Lex works");
    expect(kicker(null)).toBe("Your business · How Lex works");
    // Settings' own heading says its name; its pages say where they sit, never their own name twice.
    expect(kicker("Fernhill Ceramics", createElement(BusinessKicker))).toBe("Fernhill Ceramics");
    expect(kicker("Fernhill Ceramics", createElement(SettingsKicker))).toBe(
      "Fernhill Ceramics · Settings",
    );
  });

  it("lists Settings once, and none of its pages; they keep their address, frame and search", () => {
    const business = GROUPS.find((g) => g.key === "business")!;
    const pages = business.items.filter((i) => i.inSettings).map((i) => i.href);
    expect(pages).toEqual([
      "/settings/language",
      "/settings/team",
      "/settings/mandates",
      "/settings/data",
    ]);
    const listed = menuItems(business).map((i) => i.href);
    expect(listed.filter((h) => h.startsWith("/settings"))).toEqual(["/settings"]);
    for (const page of pages) {
      expect(showsNav(page), page).toBe(true);
      // The menu shows where the reader is: on Settings, never the page itself.
      const open = menuItems(business).filter((i) => onItem(page, i));
      expect(
        open.map((i) => i.href),
        page,
      ).toEqual(["/settings"]);
    }
    const drawn = draw({}, "/settings");
    expect(drawn).not.toContain("Delete this business");
  });
});

// TASKS-TEDI 24: a page of another place that goes with this one is one press away.
describe("the pages that go with this one", () => {
  const hrefs = (path: string, counts: NavCounts | null) =>
    nearItems(path, visibleGroups(null, counts), counts).map((i) => i.href);

  it("links Report and Goals to Test an idea, and back", () => {
    for (const [path, near] of Object.entries(NEAR))
      expect(hrefs(path, COUNTS), path).toEqual(near);
  });

  it("names only pages of another place: the column lists the place's own", () => {
    for (const [path, near] of Object.entries(NEAR))
      for (const href of near) {
        expect(placeFor(href), href).not.toBeNull();
        expect(placeFor(href), href).not.toBe(placeFor(path));
      }
  });

  it("offers nothing where there is nowhere to go: another page, or before the first diagnosis", () => {
    expect(hrefs("/cash", COUNTS)).toEqual([]);
    expect(hrefs("/report", { ...COUNTS, set_up: false })).toEqual([]);
  });

  it("draws one line of links, and nothing without any", () => {
    const draw = (links: { href: string; label: string }[]) =>
      renderToStaticMarkup(
        createElement(
          NextIntlClientProvider,
          { locale: "en", messages: en, timeZone: "UTC" } as never,
          createElement(RelatedProvider, { value: links }, createElement(RelatedLinks)),
        ),
      );
    const out = draw([{ href: "/simulate", label: "Test an idea" }]);
    expect(out).toContain('aria-label="Related pages"');
    expect(out).toContain('href="/simulate"');
    expect(draw([])).toBe("");
  });
});
