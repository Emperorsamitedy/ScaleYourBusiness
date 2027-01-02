// Each connection's walk through the platform's own screens (TASKS-MARKETING
// G-4, G-5, G-6), by connection, in the order the screens come. Nothing here is
// drawn (TASKS-TEDI 141): a step shows the platform's own page from a real
// screenshot (guide/shots.ts), and until there is one, says how to tell that
// this is the page and where on it to look. Both are from what somebody saw
// there or the platform's own help page says, in
// specs/connect-screens-google-meta-tiktok-v1.md and
// specs/connect-screens-shops-and-devices-v1.md. Where neither says where a
// button stands, the step says only what it reads; docs/CONNECT-GUIDE-PICTURES.md
// lists the pictures still to take.
//
// The words are keys under "connections" (sayGuide reads them there), nearly
// all under connections.guides. An address or a title is the platform's own as
// it is; one that starts with "say:" is such a key too.
//
// Every place a refused key sends the owner back to (POINTS, fix.ts) has to be
// the id of a step in that connection's walk: guide-data.test.ts holds it.

import type {
  ConnectGuide,
  DoneStep,
  GuideAsk,
  OpenPage,
  Place,
  StepStuck,
  StepVariant,
  StepVersion,
  WalkStep,
} from "./guide";
import type { ConnectId } from "./openings";

/** The connections, Facebook's own sign-in for each of Meta's two, and the bank's file. */
export type WalkId = ConnectId | "facebook.meta_publish" | "facebook.meta_ads" | "bank_statement";

export type GuideData = Readonly<Partial<Record<WalkId, ConnectGuide<string>>>>;

type Step = WalkStep<string>;
type Devices = NonNullable<Step["devices"]>;

/* ── words ── */

const key = (at: string) => `guides.${at}`;

const way = (at: string): StepVariant<string> => ({
  when: key(`${at}.when`),
  do: key(`${at}.do`),
});
const trouble = (at: string, putRight = at): StepStuck<string> => ({
  says: key(`${at}.says`),
  do: key(`${putRight}.do`),
});

/** How to tell the page: how its address begins, and what stands at its top where that is known. */
type Page = Pick<Place<string>, "address" | "top">;

interface StepParts {
  open?: OpenPage;
  here?: true;
  /** Where a word stands when it isn't under the step's own place. */
  name?: string;
  expect?: string;
  do?: string;
  where?: string;
  /** Null where nothing follows that could be told. */
  then?: string | null;
  variants?: readonly StepVariant<string>[];
  stuck?: readonly StepStuck<string>[];
  devices?: Devices;
}

function step(id: string, at: string, page: Page, parts: StepParts = {}): Step {
  const { where, then, name, expect, do: press, ...rest } = parts;
  return {
    ...rest,
    id,
    name: key(name ?? `${at}.name`),
    expect: key(expect ?? `${at}.expect`),
    do: key(press ?? `${at}.do`),
    place: {
      ...page,
      where: key(where ?? `${at}.where`),
      ...(then === null ? {} : { then: key(then ?? `${at}.then`) }),
    },
  };
}

/* ── the pages a step starts from ── */

// Only where a step begins on a page of its own: opened again halfway through a
// form, the page would come up empty. WooCommerce's are on the owner's own
// site, so no address can be given.
const OPEN = {
  stripe: { name: "Stripe", address: "dashboard.stripe.com/apikeys" },
  shopify: { name: "Shopify", address: "dev.shopify.com/dashboard" },
  cloud: { name: "Google Cloud", address: "console.cloud.google.com" },
  project: { name: "Google Cloud", address: "console.cloud.google.com/projectcreate" },
  analytics: { name: "Google Analytics", address: "analytics.google.com" },
  console: { name: "Search Console", address: "search.google.com/search-console" },
  square: { name: "Square", address: "developer.squareup.com/apps" },
  meta: { name: "Meta", address: "developers.facebook.com" },
  metaApp: { name: "Meta", address: "developers.facebook.com/apps/creation" },
  metaSettings: { name: "Meta", address: "business.facebook.com/settings" },
  metaAds: { name: "Meta", address: "adsmanager.facebook.com" },
  instagram: { name: "Instagram", address: "instagram.com" },
} as const satisfies Record<string, OpenPage>;

/** The page at an address, with its title where somebody saw one. */
const page = (address: string, top?: string): Page => ({
  address,
  ...(top === undefined ? {} : { top }),
});
/** A page of no website: ScaleX itself, a window of files, an inbox, the bank. */
const NO_ADDRESS: Page = {};

/* ── what differs by device (G-5) ── */

const by = (of: "copy" | "find", device: string): StepVariant<string> => ({
  when: key(`device.${of}.when`),
  do: key(`device.${of}.${device}`),
});

/** Something copied from the page: the keys for it differ when there is no copy button. */
function copied(
  ...others: StepVariant<string>[]
): Pick<StepParts, "variants" | "devices" | "then"> {
  const on = (device: string): StepVersion<string> => ({
    variants: [...others, by("copy", device)],
  });
  return {
    then: "common.box.then",
    variants: [...others, by("copy", "computer")],
    devices: { windows: on("ctrl"), linux: on("ctrl"), mac: on("mac"), phone: on("phone") },
  };
}

/** A file saved from the page: where it went differs. */
const saved = (...others: StepVariant<string>[]): Pick<StepParts, "variants" | "devices"> => ({
  variants: [...others, by("find", "computer")],
  devices: {
    windows: { variants: [...others, by("find", "windows")] },
    mac: { variants: [...others, by("find", "mac")] },
    phone: { variants: [...others, by("find", "phone")] },
  },
});

/** That file chosen in ScaleX: the window that opens differs. */
const chooseFile = (at: string): Step =>
  step("file", at, NO_ADDRESS, {
    expect: "device.file.see",
    do: "device.file.computer",
    then: "device.file.then",
    stuck: [trouble("device.file.pale")],
    devices: {
      windows: { do: key("device.file.windows") },
      mac: { do: key("device.file.mac") },
      linux: { do: key("device.file.linux") },
      phone: { do: key("device.file.phone") },
    },
  });

/* ── what the sign-ins share ── */

/** ScaleX's own word of consent, then its button. */
const WORD_STEP: Step = step("word", "common.word", NO_ADDRESS, {
  here: true,
  stuck: [trouble("common.word.pale")],
});

/** The page that asks for a yes: nobody has confirmed what its button says. */
const AGREE = { where: "common.agree.where", then: "common.back.then" } as const;

/** One picked from ScaleX's own list. */
const PICK = { where: "common.list.where", then: "common.list.then" } as const;

/** Where the platform's own app may open instead of its page. */
const inTheApp = (...others: StepVariant<string>[]): Devices => ({
  phone: { variants: [...others, way("common.app_opened")] },
});

const signedIn = (platform: string, ...stuck: StepStuck<string>[]): DoneStep<string> => ({
  platform,
  do: key("common.done.do"),
  stuck: [...stuck, trouble("common.late")],
});

/** The same through the posting service, whose sign-in stays open longer. */
const throughService = (platform: string): DoneStep<string> => ({
  platform,
  do: key("common.done.do"),
  stuck: [trouble("common.late", "posting.late")],
});

/* ── Google Cloud, for Analytics and Search Console ── */

const CLOUD = "console.cloud.google.com";
const GOOGLE = "accounts.google.com";

const cloudStart: readonly Step[] = [
  step("start", "cloud.start", page(GOOGLE), {
    open: OPEN.cloud,
    where: "google.sign_in.where",
    variants: [way("cloud.start.terms"), way("cloud.start.second")],
  }),
  step("project", "cloud.project", page(OPEN.project.address, "New Project"), {
    open: OPEN.project,
    variants: [way("cloud.project.have")],
  }),
];

const apiStep = (at: string): Step =>
  step("api", at, page(CLOUD, "Product details"), {
    expect: "cloud.api.expect",
    where: "cloud.api.where",
    then: "cloud.api.then",
    stuck: [trouble("cloud.api.other")],
  });

const READERS = page(CLOUD, "say:guides.top.service_accounts");

/** The reader and its key file; the address step's id differs where "address" is another place. */
const cloudReader = (addressId: string, ...have: StepVariant<string>[]): readonly Step[] => [
  step("make_reader", "cloud.make_reader", READERS, { variants: have }),
  step("name_reader", "cloud.name_reader", page(CLOUD)),
  step(addressId, "cloud.address", READERS, { ...copied(), then: "cloud.address.then" }),
  step("keys", "cloud.keys", page(CLOUD)),
  step("copy_key", "cloud.copy_key", page(CLOUD), {
    ...saved(),
    stuck: [trouble("cloud.copy_key.blocked"), trouble("cloud.copy_key.lost")],
  }),
];

const ANALYTICS = "analytics.google.com";
const CONSOLE = "search.google.com/search-console";

/* ── Google's sign-in, for Ads and the Business Profile ── */

const googleSignIn = (at: string): readonly Step[] => [
  WORD_STEP,
  step("sign_in", `${at}.sign_in`, page(GOOGLE), {
    name: "google.sign_in.name",
    expect: "google.sign_in.expect",
    where: "google.sign_in.where",
    then: "google.sign_in.then",
    stuck: [trouble("google.sign_in.inside")],
  }),
  step("second_step", "google.second", page(GOOGLE), {
    then: "common.allow.then",
    variants: [way("google.second.none")],
    stuck: [trouble("google.second.off")],
  }),
  step("permissions", "google.permissions", page(GOOGLE), {
    then: "common.back.then",
    variants: [way("google.permissions.box"), way("google.permissions.unchecked")],
    stuck: [trouble("google.permissions.blocked"), trouble("google.permissions.company")],
  }),
];

/* ── Meta: the owner's own app, and its key ── */

const META_APP = page(OPEN.metaApp.address);
/** The portfolio's settings; the address may go on another way after the site's name. */
const META_SETTINGS = page("business.facebook.com", "Settings");

const META = {
  /** Reads what the ads cost. */
  read: { use: {}, portfolio: {}, reader: {} },
  ads: {
    use: { do: "meta.use_case.ads.do" },
    portfolio: {},
    reader: { expect: "meta.reader.ads.expect", do: "meta.reader.ads.do" },
  },
  page: {
    use: { do: "meta.use_case.page.do", where: "meta.use_case.page.where" },
    portfolio: { do: "meta.portfolio.page.do" },
    reader: {
      name: "meta.reader.page.name",
      expect: "meta.reader.page.expect",
      do: "meta.reader.page.do",
      where: "meta.reader.page.where",
    },
  },
} as const satisfies Record<string, Record<string, StepParts>>;

function metaSteps(forWhat: keyof typeof META): readonly Step[] {
  const of = META[forWhat];
  return [
    step("start", "meta.start", page(OPEN.meta.address), {
      open: OPEN.meta,
      variants: [way("meta.start.login"), way("meta.start.done")],
    }),
    step("app", "meta.app", META_APP, { open: OPEN.metaApp }),
    step("use_case", "meta.use_case", META_APP, {
      ...of.use,
      variants: [way("meta.use_case.other")],
    }),
    step("portfolio", "meta.portfolio", META_APP, {
      ...of.portfolio,
      variants: [way("meta.portfolio.none")],
    }),
    step("dashboard", "meta.dashboard", META_APP),
    step("system_users", "meta.system_users", META_SETTINGS, {
      open: OPEN.metaSettings,
      variants: [way("meta.system_users.other")],
      stuck: [trouble("meta.system_users.none")],
    }),
    step("new_user", "meta.new_user", META_SETTINGS, { stuck: [trouble("meta.new_user.pale")] }),
    step("assign_app", "meta.assign_app", META_SETTINGS, {
      variants: [way("meta.assign_app.missing")],
    }),
    step("reader", "meta.reader", META_SETTINGS, {
      ...of.reader,
      variants: [way(forWhat === "page" ? "meta.reader.page.missing" : "meta.reader.missing")],
    }),
    step("make_key", "meta.make_key", META_SETTINGS, {
      variants: [way("meta.make_key.back"), way("meta.make_key.sixty")],
      stuck: [trouble("meta.make_key.none")],
    }),
    step(
      "permissions",
      "meta.permissions",
      META_SETTINGS,
      forWhat === "read"
        ? { stuck: [trouble("meta.permissions.beyond")] }
        : {
            name: "meta.permissions.own.name",
            do: "meta.permissions.own.do",
            where: "meta.permissions.own.where",
          },
    ),
    step("copy_key", "meta.copy_key", META_SETTINGS, {
      ...copied(way("meta.copy_key.again")),
      stuck: [trouble("meta.copy_key.refused")],
    }),
    forWhat === "page"
      ? step(
          "number",
          "meta.number.page",
          page("www.facebook.com"),
          copied(way("meta.number.page.insta")),
        )
      : step("number", "meta.number", page(OPEN.metaAds.address), {
          open: OPEN.metaAds,
          ...copied(way("meta.number.hidden")),
          stuck: [trouble("meta.number.other")],
        }),
  ];
}

/* ── Facebook's sign-in, with ScaleX's app ── */

const FACEBOOK = page("www.facebook.com");

function facebookSteps(asset: "page" | "ad"): readonly Step[] {
  return [
    WORD_STEP,
    step("sign_in", "fb.sign_in", FACEBOOK, {
      where: "common.login.where",
      devices: inTheApp(),
    }),
    step("go_on", "fb.go_on", FACEBOOK, {
      where: AGREE.where,
      variants: [way("fb.go_on.again")],
      stuck: [trouble("fb.go_on.off")],
    }),
    step("pick", `fb.pick.${asset}`, FACEBOOK, {
      name: "fb.pick.name",
      then: "fb.pick.then",
      variants: [way(`fb.pick.${asset}.missing`)],
    }),
    step("permissions", "fb.permissions", FACEBOOK, {
      ...AGREE,
      stuck: [trouble("tiktok.permissions.missing")],
    }),
    step("account", `fb.account.${asset}`, NO_ADDRESS, {
      ...PICK,
      ...(asset === "page" ? {} : { name: "gads.account.name", expect: "gads.account.expect" }),
    }),
  ];
}

/* ── Shopify: one app to read, another to change ── */

const DEV = "dev.shopify.com";
const ADMIN = "admin.shopify.com";

function shopifySteps(forWhat: "read" | "write"): readonly Step[] {
  const reads = forWhat === "read";
  return [
    step("start", "shopify.start", page(OPEN.shopify.address), {
      open: OPEN.shopify,
      ...(reads ? {} : { expect: "shopify.start.write.expect" }),
      variants: [way("shopify.start.org"), way("shopify.start.admin")],
      stuck: [trouble("shopify.start.role")],
    }),
    step("name", "shopify.name", page(DEV), reads ? {} : { do: "shopify.name.write.do" }),
    step("app_url", "shopify.app_url", page(DEV)),
    step("permissions", "shopify.permissions", page(DEV), {
      ...(reads
        ? { variants: [way("shopify.permissions.carts")] }
        : { do: "shopify.permissions.write.do" }),
      stuck: [trouble("shopify.permissions.missing")],
    }),
    step("create", "shopify.create", page(DEV)),
    ...(reads
      ? [
          step("customer_data", "shopify.customer_data", page(DEV, "Settings")),
          step("request", "shopify.request", page(DEV, "Protected customer data access"), {
            variants: [way("shopify.request.included"), way("shopify.request.carts")],
            stuck: [trouble("shopify.request.refused")],
          }),
        ]
      : []),
    step("install", "shopify.install", page(DEV, reads ? "ScaleX" : "ScaleX changes")),
    step("pick_store", "shopify.pick_store", page(ADMIN, "Install app"), {
      variants: [way("shopify.pick_store.missing")],
    }),
    step("copy_key", "shopify.copy_key", page(DEV, "Settings"), {
      ...copied(),
      stuck: [trouble("shopify.copy_key.refused")],
    }),
    step("secret", "shopify.secret", page(DEV, "Settings"), copied()),
    step(
      "address",
      "shopify.address",
      page(ADMIN, "Domains"),
      copied(way("shopify.address.other")),
    ),
  ];
}

/* ── every walk ── */

const STRIPE = "dashboard.stripe.com";
const WORDPRESS = "say:guides.page.wp";
const TIKTOK = page("www.tiktok.com");
const TIKTOK_ADS = page("business-api.tiktok.com");
const INSTAGRAM = page("www.instagram.com");
const SQUARE = "developer.squareup.com";

/** Only a professional account can be posted to: how to have one, before the sign-in. Shown to who hasn't. */
const professionalAccount: readonly Step[] = [
  step("account", "ig.account", INSTAGRAM, {
    open: OPEN.instagram,
    // A professional account has its own tools where this line would be.
    variants: [way("ig.account.already"), way("ig.account.none")],
    devices: {
      phone: {
        // There it is done in Instagram's own app.
        open: null,
        expect: key("ig.account.phone.expect"),
        do: key("ig.account.phone.do"),
        place: { where: key("ig.account.phone.where"), then: key("ig.account.then") },
      },
    },
  }),
  step("switch", "ig.switch", INSTAGRAM, {
    variants: [way("ig.switch.already"), way("ig.switch.facebook")],
    // The step before opened Instagram's own app there.
    devices: {
      phone: { place: { where: key("ig.switch.where"), then: key("ig.switch.then") } },
    },
  }),
];
/** Asked first (TASKS-TEDI 147): who has one already is shown no step of the switch. */
const PROFESSIONAL: GuideAsk<string> = {
  id: "instagram_professional",
  question: key("ig.ask.question"),
  means: key("ig.ask.means"),
  // Where it is switched is the place that tells: Instagram names it by the kind of account.
  find: { step: "account", tells: key("ig.ask.tells") },
  answers: {
    yes: { note: key("ig.ask.yes"), skips: professionalAccount.map((s) => s.id) },
    no: { note: key("ig.ask.no"), skips: [] },
  },
};
/** Instagram's page shows an account that isn't the shop's. */
const ANOTHER_ACCOUNT: StepVariant<string> = {
  when: key("tiktok.permissions.other.when"),
  do: key("ig.permissions.other.do"),
};

export const GUIDE_DATA: Readonly<Record<WalkId, ConnectGuide<string>>> = {
  stripe: {
    id: "stripe",
    steps: [
      step("start", "stripe.start", page(OPEN.stripe.address, "API keys"), {
        open: OPEN.stripe,
        variants: [way("stripe.start.sandbox"), way("stripe.start.older")],
        stuck: [trouble("stripe.start.role")],
      }),
      step("make_key", "stripe.make_key", page(STRIPE, "Choose how you’ll use this key"), {
        variants: [way("stripe.make_key.level")],
      }),
      step("permissions", "stripe.permissions", page(STRIPE, "Assign permissions to your key"), {
        variants: [way("stripe.permissions.name_first")],
      }),
      step("balance", "stripe.balance", page(STRIPE, "Assign permissions to your key"), {
        stuck: [trouble("stripe.balance.missing")],
      }),
      step("create", "stripe.create", page(STRIPE, "Name and review your key"), {
        variants: [way("stripe.create.code")],
      }),
      step("copy_key", "stripe.copy_key", page(STRIPE, "API keys"), {
        ...copied(),
        stuck: [trouble("stripe.copy_key.other"), trouble("stripe.copy_key.gone")],
      }),
    ],
    done: { platform: "Stripe", form: true },
  },

  shopify: {
    id: "shopify",
    steps: shopifySteps("read"),
    done: {
      platform: "Shopify",
      form: true,
      stuck: [trouble("shopify.request.refused", "shopify.done.refused")],
    },
  },

  woocommerce: {
    id: "woocommerce",
    steps: [
      step("permalinks", "woo.permalinks", page(WORDPRESS, "Permalink Settings"), {
        then: null,
        variants: [way("woo.permalinks.folded")],
      }),
      step("make_key", "woo.make_key", page(WORDPRESS), {
        variants: [way("woo.make_key.missing")],
      }),
      step("permissions", "woo.permissions", page(WORDPRESS, "Key details"), {
        stuck: [trouble("woo.permissions.missing")],
      }),
      step("copy_key", "woo.copy_key", page(WORDPRESS, "Key details"), copied()),
      step("secret", "woo.secret", page(WORDPRESS, "Key details"), {
        ...copied(),
        stuck: [trouble("woo.secret.gone")],
      }),
      step("address", "woo.address", page("say:guides.page.shop"), {
        ...copied(),
        stuck: [trouble("woo.address.missing")],
      }),
    ],
    done: { platform: "WooCommerce", form: true },
  },

  ga4: {
    id: "ga4",
    steps: [
      ...cloudStart,
      apiStep("ga.api"),
      ...cloudReader("address"),
      step("access", "ga.access", page(ANALYTICS), {
        open: OPEN.analytics,
        variants: [way("ga.access.older"), way("ga.access.empty")],
      }),
      step("add_user", "ga.add_user", page(ANALYTICS, "say:guides.top.access"), {
        variants: [way("ga.add_user.pale")],
      }),
      step("reader", "ga.reader", page(ANALYTICS), {
        stuck: [trouble("ga.reader.new"), trouble("ga.reader.other")],
      }),
      step(
        "number",
        "ga.number",
        page(ANALYTICS, "say:guides.top.property"),
        copied(way("ga.number.tag")),
      ),
      chooseFile("cloud.file"),
    ],
    done: { platform: "Google Analytics", form: true },
  },

  // Square's own token opens the whole account, and ScaleX, which takes only
  // reading, will most likely refuse it. The first step says so.
  square: {
    id: "square",
    steps: [
      step("start", "square.start", page(OPEN.square.address, "Applications"), {
        open: OPEN.square,
      }),
      step("credentials", "square.credentials", page(SQUARE, "Credentials")),
      step("copy_key", "square.copy_key", page(SQUARE, "Credentials"), {
        ...copied(),
        stuck: [trouble("square.copy_key.beyond"), trouble("square.copy_key.other")],
      }),
    ],
    done: { platform: "Square", form: true, stuck: [trouble("square.copy_key.beyond")] },
  },

  search_console: {
    id: "search_console",
    steps: [
      ...cloudStart,
      apiStep("sc.api"),
      ...cloudReader("reader_address", way("sc.same")),
      step("settings", "sc.settings", page(CONSOLE), {
        open: OPEN.console,
        variants: [way("sc.settings.welcome")],
      }),
      step("people", "sc.people", page(CONSOLE, "say:guides.top.settings"), {
        variants: [way("sc.people.missing")],
      }),
      step("reader", "sc.reader", page(CONSOLE), {
        name: "ga.reader.name",
        stuck: [trouble("sc.reader.new", "ga.reader.new")],
      }),
      step("address", "sc.address", page(CONSOLE), {
        ...copied(way("sc.address.domain")),
        stuck: [trouble("sc.address.other")],
      }),
      chooseFile("cloud.file"),
    ],
    done: { platform: "Search Console", form: true },
  },

  meta_ads: {
    id: "meta_ads",
    steps: metaSteps("read"),
    done: { platform: "Meta Ads", form: true },
  },

  instagram: {
    id: "instagram",
    ask: PROFESSIONAL,
    steps: [
      ...professionalAccount,
      WORD_STEP,
      step("sign_in", "ig.sign_in", INSTAGRAM, {
        where: "common.login.where",
        then: "common.allow.then",
        devices: inTheApp(),
      }),
      step("permissions", "ig.permissions", INSTAGRAM, {
        ...AGREE,
        do: "tiktok.permissions.do",
        variants: [ANOTHER_ACCOUNT],
        stuck: [trouble("ig.permissions.invite"), trouble("tiktok.permissions.missing")],
      }),
    ],
    done: signedIn("say:instagram.label"),
  },

  // The same account through the posting service: its app is approved, so nobody
  // is invited first, and the page names the service.
  instagram_service: {
    id: "instagram_service",
    ask: PROFESSIONAL,
    steps: [
      ...professionalAccount,
      WORD_STEP,
      step("sign_in", "ig.sign_in", INSTAGRAM, {
        where: "common.login.where",
        then: "common.allow.then",
        devices: inTheApp(),
        stuck: [trouble("posting.ig.asked")],
      }),
      step("permissions", "posting.ig.permissions", INSTAGRAM, {
        ...AGREE,
        name: "ig.permissions.name",
        do: "tiktok.permissions.do",
        variants: [ANOTHER_ACCOUNT],
        stuck: [trouble("tiktok.permissions.missing"), trouble("posting.ig.quiet")],
      }),
    ],
    done: throughService("Instagram"),
  },

  facebook_service: {
    id: "facebook_service",
    steps: [
      WORD_STEP,
      step("sign_in", "fb.sign_in", FACEBOOK, {
        where: "common.login.where",
        then: "posting.fb.sign_in.then",
        devices: inTheApp(),
      }),
      step("go_on", "fb.go_on", FACEBOOK, {
        expect: "posting.fb.go_on.expect",
        where: AGREE.where,
        variants: [way("fb.go_on.again")],
      }),
      step("permissions", "posting.fb.permissions", FACEBOOK, {
        name: "fb.pick.name",
        where: "fb.pick.page.where",
        variants: [way("fb.pick.page.missing"), way("posting.fb.permissions.portfolio")],
        stuck: [trouble("tiktok.permissions.missing")],
      }),
      // The service's own list of Pages. Nobody has confirmed its address.
      step("account", "posting.fb.account", NO_ADDRESS, AGREE),
    ],
    done: throughService("Facebook"),
  },

  // With the service's own TikTok app. Nobody has confirmed its sign-in page's address.
  tiktok_service: {
    id: "tiktok_service",
    steps: [
      WORD_STEP,
      step("sign_in", "tiktok.sign_in", NO_ADDRESS, {
        then: "common.allow.then",
        variants: [way("tiktok.sign_in.phone")],
        devices: inTheApp(way("tiktok.sign_in.phone")),
      }),
      step("permissions", "posting.tt.permissions", NO_ADDRESS, {
        ...AGREE,
        name: "tiktok.permissions.name",
        do: "tiktok.permissions.do",
        variants: [way("tiktok.permissions.other")],
        stuck: [trouble("tiktok.permissions.missing")],
      }),
    ],
    done: throughService("TikTok"),
  },

  tiktok_publish: {
    id: "tiktok_publish",
    steps: [
      WORD_STEP,
      step("sign_in", "tiktok.sign_in", TIKTOK, {
        then: "common.allow.then",
        variants: [way("tiktok.sign_in.phone")],
        devices: inTheApp(way("tiktok.sign_in.phone")),
      }),
      step("permissions", "tiktok.permissions", TIKTOK, {
        ...AGREE,
        variants: [way("tiktok.permissions.other")],
        stuck: [trouble("tiktok.permissions.missing")],
      }),
    ],
    done: signedIn("say:tiktok.label", trouble("tiktok.done.hidden")),
  },

  tiktok_ads: {
    id: "tiktok_ads",
    steps: [
      step("start", "tkads.inbox", NO_ADDRESS, {
        then: null,
        variants: [way("tkads.inbox.other")],
      }),
      WORD_STEP,
      // Nobody has confirmed the address of this sign-in page.
      step("sign_in", "tkads.sign_in", NO_ADDRESS, {
        name: "tiktok.sign_in.name",
        expect: "tiktok.sign_in.expect",
        then: "common.allow.then",
      }),
      step("permissions", "tkads.permissions", TIKTOK_ADS, {
        name: "tiktok.permissions.name",
        stuck: [trouble("tiktok.permissions.missing")],
      }),
      step("code", "tkads.code", TIKTOK_ADS, {
        then: "common.back.then",
        variants: [way("tkads.code.none")],
        stuck: [trouble("tkads.code.late")],
      }),
    ],
    done: signedIn("say:tiktokAds.label", trouble("tkads.done.none")),
  },

  google_ads: {
    id: "google_ads",
    steps: [
      ...googleSignIn("gads"),
      step("account", "gads.account", NO_ADDRESS, {
        ...PICK,
        variants: [way("gads.account.which"), way("gads.account.none")],
        stuck: [trouble("gads.account.role")],
      }),
    ],
    done: signedIn("say:googleAds.label"),
  },

  google_business_reviews: {
    id: "google_business_reviews",
    steps: [
      ...googleSignIn("gbp"),
      step("account", "gbp.account", NO_ADDRESS, {
        ...PICK,
        variants: [way("gbp.account.none"), way("gbp.account.unproved")],
      }),
    ],
    done: signedIn("say:google.label"),
  },

  "own_app.meta_publish": {
    id: "own_app.meta_publish",
    steps: metaSteps("page"),
    done: {
      platform: "say:write.label.meta_publish",
      form: true,
      button: "write.allowConnect",
      do: key("common.done.word"),
      stuck: [trouble("common.word.pale")],
    },
  },

  "own_app.meta_ads": {
    id: "own_app.meta_ads",
    steps: metaSteps("ads"),
    done: {
      platform: "say:write.label.meta_ads",
      form: true,
      button: "write.allowConnect",
      do: key("common.done.word"),
      stuck: [trouble("common.word.pale")],
    },
  },

  "own_app.shopify_write": {
    id: "own_app.shopify_write",
    steps: shopifySteps("write"),
    done: {
      platform: "say:write.label.shopify_write",
      form: true,
      button: "write.allowConnect",
      do: key("common.done.word"),
      stuck: [trouble("common.word.pale")],
    },
  },

  "facebook.meta_publish": {
    id: "facebook.meta_publish",
    steps: facebookSteps("page"),
    done: signedIn("say:write.label.meta_publish"),
  },

  "facebook.meta_ads": {
    id: "facebook.meta_ads",
    steps: facebookSteps("ad"),
    done: signedIn("say:write.label.meta_ads"),
  },

  // No connection: a file read once, so its end says imported, not connected.
  bank_statement: {
    id: "bank_statement",
    steps: [
      step("start", "bank.start", NO_ADDRESS),
      step("period", "bank.period", NO_ADDRESS),
      step("format", "bank.format", NO_ADDRESS, {
        ...saved(way("bank.format.excel"), way("bank.format.packed")),
      }),
      chooseFile("bank.file"),
      step("currency", "bank.currency", NO_ADDRESS),
    ],
    done: {
      platform: "say:guides.bank.statement",
      name: "guides.bank.done.name",
      form: true,
      button: "bank.submit",
      expect: key("bank.done.expect"),
      do: key("bank.done.do"),
      stuck: [trouble("bank.done.balance"), trouble("bank.done.lines"), trouble("bank.done.dates")],
    },
  },
};

/** A connection's walk, or null where the data given holds none. */
export function guideFor(id: WalkId, data: GuideData = GUIDE_DATA): ConnectGuide<string> | null {
  return data[id] ?? null;
}
