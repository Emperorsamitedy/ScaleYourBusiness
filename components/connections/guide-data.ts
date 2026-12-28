// Each connection's walk through the platform's own screens (TASKS-MARKETING
// G-4, G-5, G-6), by connection, in the order the screens come. What each
// screen shows is from specs/connect-screens-google-meta-tiktok-v1.md and
// specs/connect-screens-shops-and-devices-v1.md: a name those mark "not
// confirmed" is never drawn as a name, but said in brackets (guides.part).
//
// The words are keys under "connections" (sayGuide reads them there), nearly
// all under connections.guides; "say:" in a picture is such a key too.
//
// Every place a refused key sends the owner back to (POINTS, fix.ts) has to be
// the id of a step in that connection's walk: guide-data.test.ts holds it.

import type {
  ConnectGuide,
  DoneStep,
  OpenPage,
  Scene,
  SceneAction,
  SceneRow,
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
/** A name of the platform's that its page shows in the owner's language. */
const name = (of: string) => `say:guides.name.${of}`;
/** A part of a screen whose name nobody has confirmed, said in brackets. */
const part = (of: string) => `say:guides.part.${of}`;

const way = (at: string, scene?: Scene): StepVariant<string> => ({
  when: key(`${at}.when`),
  do: key(`${at}.do`),
  ...(scene === undefined ? {} : { scene }),
});
const trouble = (at: string, putRight = at): StepStuck<string> => ({
  says: key(`${at}.says`),
  do: key(`${putRight}.do`),
});

interface StepParts {
  open?: OpenPage;
  here?: true;
  /** Where a word stands when it isn't under the step's own place. */
  name?: string;
  expect?: string;
  do?: string;
  variants?: readonly StepVariant<string>[];
  stuck?: readonly StepStuck<string>[];
  devices?: Devices;
}

function step(id: string, at: string, scene: Scene | null, parts: StepParts = {}): Step {
  return {
    ...parts,
    id,
    name: key(parts.name ?? `${at}.name`),
    expect: key(parts.expect ?? `${at}.expect`),
    do: key(parts.do ?? `${at}.do`),
    scene,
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
  analytics: { name: "Google Analytics", address: "analytics.google.com" },
  console: { name: "Search Console", address: "search.google.com/search-console" },
  square: { name: "Square", address: "developer.squareup.com/apps" },
  meta: { name: "Meta", address: "developers.facebook.com" },
  metaApp: { name: "Meta", address: "developers.facebook.com/apps/creation" },
  metaSettings: { name: "Meta", address: "business.facebook.com/settings" },
  metaAds: { name: "Meta", address: "adsmanager.facebook.com" },
  instagram: { name: "Instagram", address: "instagram.com" },
} as const satisfies Record<string, OpenPage>;

/* ── pictures ── */

const row =
  (kind: SceneRow["kind"]) =>
  (text: string, typed?: string): SceneRow => ({
    kind,
    text,
    ...(typed === undefined ? {} : { typed }),
  });
const menu = row("menu");
const button = row("button");
const field = row("field");
const toggle = row("toggle");
const secret = row("key");
const text = row("text");
const file = row("file");
/** The one row the pointer goes to. */
const here = (of: SceneRow): SceneRow => ({ ...of, target: true });

const page = (address: string, title: string, action: SceneAction, ...rows: SceneRow[]): Scene => ({
  address,
  title,
  action,
  rows,
});

/* ── what differs by device (G-5) ── */

const by = (of: "copy" | "find", device: string): StepVariant<string> => ({
  when: key(`device.${of}.when`),
  do: key(`device.${of}.${device}`),
});

/** Something copied from the page: the keys for it differ when there is no copy button. */
function copied(...others: StepVariant<string>[]): Pick<StepParts, "variants" | "devices"> {
  const on = (device: string): StepVersion<string> => ({
    variants: [...others, by("copy", device)],
  });
  return {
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
const chooseFile = (at: string, fileName: string): Step =>
  step(
    "file",
    at,
    {
      ...page(
        part("downloads"),
        part("open_window"),
        "choose",
        here(file(fileName)),
        file(part("other_file")),
      ),
      frame: "files",
    },
    {
      expect: "device.file.see",
      do: "device.file.computer",
      stuck: [trouble("device.file.pale")],
      devices: {
        windows: { do: key("device.file.windows") },
        mac: { do: key("device.file.mac") },
        linux: { do: key("device.file.linux") },
        phone: { do: key("device.file.phone") },
      },
    },
  );

/* ── what the sign-ins share ── */

/** ScaleX's own word of consent, then its button. */
const wordStep = (platform: string, signIn: string): Step =>
  step(
    "word",
    "common.word",
    page(
      "ScaleX",
      platform,
      "type",
      here(field(part("word"), part("allow_word"))),
      button(`say:${signIn}`),
    ),
    { here: true, stuck: [trouble("common.word.pale")] },
  );

/** Where the platform's own app may open instead of its page. */
const inTheApp = (...others: StepVariant<string>[]): Devices => ({
  phone: { variants: [...others, way("common.app_opened")] },
});

const signedIn = (platform: string, ...stuck: StepStuck<string>[]): DoneStep<string> => ({
  platform,
  do: key("common.done.do"),
  stuck: [...stuck, trouble("common.late")],
});

const logIn = (address: string): Scene =>
  page(
    address,
    part("login_page"),
    "press",
    field(part("email")),
    field(part("password")),
    here(button(part("log_in"))),
  );

/* ── Google Cloud, for Analytics and Search Console ── */

const CLOUD = "console.cloud.google.com";
/** The reader's address, cut short: a real one names the owner's project. */
const READER = "scalex-reader@….iam.gserviceaccount.com";

const googleAccounts: Scene = page(
  "accounts.google.com",
  part("login_page"),
  "press",
  here(menu(part("your_account"))),
  menu(part("other_account")),
);

const cloudStart: readonly Step[] = [
  step("start", "cloud.start", googleAccounts, {
    open: OPEN.cloud,
    variants: [way("cloud.start.terms"), way("cloud.start.second")],
  }),
  step(
    "project",
    "cloud.project",
    page(
      CLOUD,
      "Create a Project",
      "press",
      field(part("name_box"), "ScaleX"),
      here(button(name("create"))),
    ),
    { variants: [way("cloud.project.have")] },
  ),
];

const apiStep = (at: string, api: string): Step =>
  step("api", at, page(CLOUD, name("library"), "press", text(api), here(button(name("enable")))), {
    expect: "cloud.api.expect",
    stuck: [trouble("cloud.api.other")],
  });

/** The reader and its key file; the address step's id differs where "address" is another place. */
const cloudReader = (addressId: string, ...have: StepVariant<string>[]): readonly Step[] => [
  step(
    "make_reader",
    "cloud.make_reader",
    page(
      CLOUD,
      name("service_accounts"),
      "press",
      menu("IAM & Admin"),
      menu(name("service_accounts")),
      here(button(name("create_reader"))),
    ),
    { variants: have },
  ),
  step(
    "name_reader",
    "cloud.name_reader",
    page(
      CLOUD,
      name("create_reader"),
      "type",
      here(field(part("name_box"), "scalex-reader")),
      button("Create and continue"),
      button(name("done")),
    ),
  ),
  step(
    addressId,
    "cloud.address",
    page(CLOUD, name("service_accounts"), "copy", here(text(READER))),
    copied(),
  ),
  step(
    "keys",
    "cloud.keys",
    page(
      CLOUD,
      part("reader_page"),
      "press",
      menu(name("keys")),
      button(name("add_key")),
      here(menu(name("new_key"))),
    ),
  ),
  step(
    "copy_key",
    "cloud.copy_key",
    page(
      CLOUD,
      name("new_key"),
      "press",
      toggle("JSON"),
      toggle("P12"),
      here(button(name("create"))),
    ),
    { ...saved(), stuck: [trouble("cloud.copy_key.blocked"), trouble("cloud.copy_key.lost")] },
  ),
];

const ANALYTICS = "analytics.google.com";
const CONSOLE = "search.google.com/search-console";

/* ── Google's sign-in, for Ads and the Business Profile ── */

const googleSignIn = (platform: string, signIn: string, at: string): readonly Step[] => [
  wordStep(platform, signIn),
  step("sign_in", `${at}.sign_in`, googleAccounts, {
    name: "google.sign_in.name",
    expect: "google.sign_in.expect",
    stuck: [trouble("google.sign_in.inside")],
  }),
  step(
    "second_step",
    "google.second",
    page(
      "accounts.google.com",
      part("code_page"),
      "type",
      here(field(part("code"))),
      button(part("go_on")),
    ),
    { variants: [way("google.second.none")], stuck: [trouble("google.second.off")] },
  ),
  step(
    "permissions",
    "google.permissions",
    page(
      "accounts.google.com",
      part("allow_page"),
      "press",
      text("ScaleX"),
      text(part("email")),
      toggle(part("asks")),
      here(button("Continue")),
    ),
    {
      variants: [
        way(
          "google.permissions.box",
          page(
            "accounts.google.com",
            part("allow_page"),
            "press",
            here(toggle(part("asks"))),
            button("Continue"),
          ),
        ),
        way("google.permissions.unchecked"),
      ],
      stuck: [trouble("google.permissions.blocked"), trouble("google.permissions.company")],
    },
  ),
];

/* ── Meta: the owner's own app, and its key ── */

const META_APP = "developers.facebook.com/apps/creation";
const META_SETTINGS = "business.facebook.com/settings";

const META = {
  /** Reads what the ads cost. */
  read: {
    use: "Measure ad performance data with Marketing API",
    useDo: undefined,
    portfolioDo: undefined,
    kind: "Ad accounts",
    asset: "your_ads",
    right: "look_right",
    reader: {},
  },
  ads: {
    use: "Create & manage ads with Marketing API",
    useDo: "meta.use_case.ads.do",
    portfolioDo: undefined,
    kind: "Ad accounts",
    asset: "your_ads",
    right: "ads_right",
    reader: { expect: "meta.reader.ads.expect", do: "meta.reader.ads.do" },
  },
  page: {
    use: part("use_page"),
    useDo: "meta.use_case.page.do",
    portfolioDo: "meta.portfolio.page.do",
    kind: "Pages",
    asset: "your_page",
    right: "post_right",
    reader: {
      name: "meta.reader.page.name",
      expect: "meta.reader.page.expect",
      do: "meta.reader.page.do",
    },
  },
} as const;

function metaSteps(forWhat: keyof typeof META): readonly Step[] {
  const of = META[forWhat];
  return [
    step(
      "start",
      "meta.start",
      page("developers.facebook.com", "Meta for Developers", "press", here(button("Get Started"))),
      { open: OPEN.meta, variants: [way("meta.start.login"), way("meta.start.done")] },
    ),
    step(
      "app",
      "meta.app",
      page(
        META_APP,
        part("your_app"),
        "type",
        here(field(part("name_box"), "ScaleX")),
        field(part("email")),
        button("Next"),
      ),
      { open: OPEN.metaApp },
    ),
    step(
      "use_case",
      "meta.use_case",
      page(META_APP, part("uses"), "choose", here(toggle(of.use)), button("Next")),
      {
        ...(of.useDo === undefined ? {} : { do: of.useDo }),
        variants: [
          way(
            "meta.use_case.other",
            page(META_APP, part("uses"), "choose", here(toggle("Other")), button("Next")),
          ),
        ],
      },
    ),
    step(
      "portfolio",
      "meta.portfolio",
      page(META_APP, part("your_app"), "choose", here(toggle(part("portfolio"))), button("Next")),
      {
        ...(of.portfolioDo === undefined ? {} : { do: of.portfolioDo }),
        variants: [way("meta.portfolio.none")],
      },
    ),
    step(
      "dashboard",
      "meta.dashboard",
      page(META_APP, part("your_app"), "press", text("ScaleX"), here(button("Go to dashboard"))),
    ),
    step(
      "system_users",
      "meta.system_users",
      page(META_SETTINGS, part("portfolio"), "press", menu("Users"), here(menu("System users"))),
      {
        open: OPEN.metaSettings,
        variants: [way("meta.system_users.other")],
        stuck: [trouble("meta.system_users.none")],
      },
    ),
    step(
      "new_user",
      "meta.new_user",
      page(
        META_SETTINGS,
        "Create system user",
        "press",
        field(part("name_box"), "ScaleX"),
        toggle("Employee"),
        here(button("Create system user")),
      ),
      { stuck: [trouble("meta.new_user.pale")] },
    ),
    step(
      "assign_app",
      "meta.assign_app",
      page(
        META_SETTINGS,
        "Assign assets",
        "press",
        menu("Apps"),
        toggle(part("your_app")),
        here(toggle("Manage app")),
        button("Assign assets"),
      ),
      { variants: [way("meta.assign_app.missing")] },
    ),
    step(
      "reader",
      "meta.reader",
      page(
        META_SETTINGS,
        "Assign assets",
        "press",
        menu(of.kind),
        toggle(part(of.asset)),
        here(toggle(part(of.right))),
        button("Assign assets"),
      ),
      {
        ...of.reader,
        variants: [way(forWhat === "page" ? "meta.reader.page.missing" : "meta.reader.missing")],
      },
    ),
    step(
      "make_key",
      "meta.make_key",
      page(
        META_SETTINGS,
        "Generate token",
        "choose",
        field("App", part("your_app")),
        here(field(part("lasts"), part("never"))),
      ),
      {
        variants: [way("meta.make_key.back"), way("meta.make_key.sixty")],
        stuck: [trouble("meta.make_key.none")],
      },
    ),
    step(
      "permissions",
      "meta.permissions",
      page(
        META_SETTINGS,
        "Generate token",
        "choose",
        here(toggle(forWhat === "read" ? "ads_read" : part("listed"))),
        button("Generate token"),
      ),
      forWhat === "read"
        ? { stuck: [trouble("meta.permissions.beyond")] }
        : { name: "meta.permissions.own.name", do: "meta.permissions.own.do" },
    ),
    step(
      "copy_key",
      "meta.copy_key",
      page(META_SETTINGS, "Generate token", "copy", here(secret("ScaleX"))),
      { ...copied(way("meta.copy_key.again")), stuck: [trouble("meta.copy_key.refused")] },
    ),
    forWhat === "page"
      ? step(
          "number",
          "meta.number.page",
          page(
            "facebook.com",
            "Transparency and privacy policy",
            "copy",
            text(part("your_page")),
            here(field("Page ID", "123456789012345")),
          ),
          copied(way("meta.number.page.insta")),
        )
      : step(
          "number",
          "meta.number",
          page(
            "adsmanager.facebook.com",
            part("your_ads"),
            "copy",
            here(field(part("number"), "1234567890")),
          ),
          {
            open: OPEN.metaAds,
            ...copied(way("meta.number.hidden")),
            stuck: [trouble("meta.number.other")],
          },
        ),
  ];
}

/* ── Facebook's sign-in, with ScaleX's app ── */

const FACEBOOK = "facebook.com";

function facebookSteps(asset: "page" | "ad"): readonly Step[] {
  const provider = asset === "page" ? "meta_publish" : "meta_ads";
  const label = `say:write.label.${provider}`;
  return [
    wordStep(label, `write.facebook.signInPick.${asset}`),
    step("sign_in", "fb.sign_in", logIn(FACEBOOK), { devices: inTheApp() }),
    step(
      "go_on",
      "fb.go_on",
      page(
        FACEBOOK,
        part("allow_page"),
        "press",
        text("ScaleX"),
        text(part("you")),
        here(button(part("go_on"))),
      ),
      {
        variants: [
          way(
            "fb.go_on.again",
            page(
              FACEBOOK,
              part("allow_page"),
              "press",
              text("ScaleX"),
              here(menu(part("edit_choice"))),
              button(part("go_on")),
            ),
          ),
        ],
        stuck: [trouble("fb.go_on.off")],
      },
    ),
    step(
      "pick",
      `fb.pick.${asset}`,
      asset === "page"
        ? page(
            FACEBOOK,
            part("allow_page"),
            "choose",
            here(toggle(part("your_page"))),
            toggle(part("your_insta")),
            button(part("go_on")),
          )
        : page(
            FACEBOOK,
            part("allow_page"),
            "choose",
            here(toggle(part("your_ads"))),
            button(part("go_on")),
          ),
      { name: "fb.pick.name", variants: [way(`fb.pick.${asset}.missing`)] },
    ),
    step(
      "permissions",
      "fb.permissions",
      page(FACEBOOK, part("allow_page"), "press", toggle(part("asks")), here(button(part("save")))),
      { stuck: [trouble("tiktok.permissions.missing")] },
    ),
    step(
      "account",
      `fb.account.${asset}`,
      page(
        "ScaleX",
        `say:write.pick.title.${asset}`,
        "choose",
        here(toggle(part(asset === "page" ? "your_page" : "your_ads"))),
        button(`say:write.pick.allow.${asset}`),
      ),
      asset === "page" ? {} : { name: "gads.account.name", expect: "gads.account.expect" },
    ),
  ];
}

/* ── Shopify: one app to read, another to change ── */

const DEV = "dev.shopify.com/dashboard";
const APP_HOME = "https://shopify.dev/apps/default-app-home";

function shopifySteps(forWhat: "read" | "write"): readonly Step[] {
  const reads = forWhat === "read";
  const app = reads ? "ScaleX" : "ScaleX changes";
  return [
    step(
      "start",
      "shopify.start",
      page(DEV, "Dev Dashboard", "press", menu("Apps"), here(button("Create app"))),
      {
        open: OPEN.shopify,
        ...(reads ? {} : { expect: "shopify.start.write.expect" }),
        variants: [
          way("shopify.start.org"),
          way(
            "shopify.start.admin",
            page(
              "admin.shopify.com",
              "Develop apps",
              "press",
              here(button("Build apps in Dev Dashboard")),
            ),
          ),
        ],
        stuck: [trouble("shopify.start.role")],
      },
    ),
    step(
      "name",
      "shopify.name",
      page(
        DEV,
        "Start from Dev Dashboard",
        "press",
        field(part("name_box"), app),
        here(button("Create")),
      ),
      reads ? {} : { do: "shopify.name.write.do" },
    ),
    step(
      "app_url",
      "shopify.app_url",
      page(DEV, app, "type", here(field("App URL", APP_HOME)), field("Allowed redirection URL(s)")),
    ),
    step(
      "permissions",
      "shopify.permissions",
      page(
        DEV,
        app,
        "type",
        here(
          field(
            "Scopes",
            reads ? "read_orders,read_products" : "write_products,write_online_store_pages",
          ),
        ),
      ),
      {
        ...(reads
          ? { variants: [way("shopify.permissions.carts")] }
          : { do: "shopify.permissions.write.do" }),
        stuck: [trouble("shopify.permissions.missing")],
      },
    ),
    step(
      "release",
      "shopify.release",
      page(DEV, app, "press", field("Scopes"), here(button("Release"))),
    ),
    ...(reads
      ? [
          step(
            "customer_data",
            "shopify.customer_data",
            page(
              DEV,
              "Settings",
              "press",
              text("Access requests"),
              text(part("protected")),
              here(button("Manage")),
            ),
          ),
          step(
            "request",
            "shopify.request",
            page(
              DEV,
              part("protected"),
              "press",
              toggle(part("first_kind")),
              here(button("Request access")),
            ),
            {
              variants: [way("shopify.request.included"), way("shopify.request.carts")],
              stuck: [trouble("shopify.request.refused")],
            },
          ),
        ]
      : []),
    step(
      "install",
      "shopify.install",
      page(DEV, app, "press", text("Installs"), here(button("Install app"))),
    ),
    step(
      "pick_store",
      "shopify.pick_store",
      page(
        "admin.shopify.com",
        app,
        "press",
        text(part("your_shop")),
        text(part("asks")),
        here(button("Install")),
      ),
      { variants: [way("shopify.pick_store.missing")] },
    ),
    step(
      "copy_key",
      "shopify.copy_key",
      page(DEV, "Credentials", "copy", here(field("Client ID")), secret("Client secret")),
      { ...copied(), stuck: [trouble("shopify.copy_key.refused")] },
    ),
    step(
      "secret",
      "shopify.secret",
      page(DEV, "Credentials", "copy", field("Client ID"), here(secret("Client secret"))),
      copied(),
    ),
    step(
      "address",
      "shopify.address",
      page(
        "admin.shopify.com",
        "Domains",
        "copy",
        text("www.your-shop.com"),
        here(text("your-shop.myshopify.com")),
      ),
      copied(way("shopify.address.other")),
    ),
  ];
}

/* ── every walk ── */

const STRIPE = "dashboard.stripe.com/apikeys";
const WORDPRESS = "your-shop.com/wp-admin";
const TIKTOK = "tiktok.com";
const TIKTOK_ADS = "business-api.tiktok.com";
const INSTAGRAM = "instagram.com";
const BANK = part("bank_site");

export const GUIDE_DATA: Readonly<Record<WalkId, ConnectGuide<string>>> = {
  stripe: {
    id: "stripe",
    steps: [
      step(
        "start",
        "stripe.start",
        page(STRIPE, "API keys", "press", here(button("Create secret key"))),
        {
          open: OPEN.stripe,
          variants: [
            way("stripe.start.sandbox"),
            way(
              "stripe.start.older",
              page(STRIPE, "API keys", "press", here(button("Create restricted key"))),
            ),
          ],
          stuck: [trouble("stripe.start.role")],
        },
      ),
      step(
        "make_key",
        "stripe.make_key",
        page(
          STRIPE,
          "Choose how you’ll use this key",
          "choose",
          here(toggle(part("third_party"))),
          toggle(part("agent")),
        ),
        { variants: [way("stripe.make_key.level")] },
      ),
      step(
        "permissions",
        "stripe.permissions",
        page(
          STRIPE,
          "Assign permissions to your key",
          "choose",
          toggle(part("template")),
          here(toggle(part("custom"))),
          toggle(part("full")),
        ),
        { variants: [way("stripe.permissions.name_first")] },
      ),
      step(
        "balance",
        "stripe.balance",
        page(
          STRIPE,
          part("custom"),
          "choose",
          field(part("search"), "balance"),
          here(field("balance transactions", "Read")),
        ),
        { stuck: [trouble("stripe.balance.missing")] },
      ),
      step(
        "create",
        "stripe.create",
        page(
          STRIPE,
          "Name and review your key",
          "press",
          field(part("name_box"), "ScaleX"),
          here(button("Create key")),
        ),
        {
          variants: [
            way(
              "stripe.create.code",
              page(STRIPE, part("code_page"), "type", here(field(part("code")))),
            ),
          ],
        },
      ),
      step(
        "copy_key",
        "stripe.copy_key",
        page(STRIPE, "API keys", "copy", here(secret("ScaleX"))),
        {
          ...copied(),
          stuck: [trouble("stripe.copy_key.other"), trouble("stripe.copy_key.gone")],
        },
      ),
    ],
    done: { platform: "Stripe", boxes: [{ name: "field.stripe.key.label" }] },
  },

  shopify: {
    id: "shopify",
    steps: shopifySteps("read"),
    done: {
      platform: "Shopify",
      boxes: [
        { name: "field.shopify.shop.label", typed: "your-shop.myshopify.com" },
        { name: "field.shopify.client_id.label" },
        { name: "field.shopify.client_secret.label" },
      ],
      stuck: [trouble("shopify.request.refused", "shopify.done.refused")],
    },
  },

  woocommerce: {
    id: "woocommerce",
    steps: [
      step(
        "permalinks",
        "woo.permalinks",
        page(
          WORDPRESS,
          "WordPress",
          "press",
          menu(name("wp_settings")),
          here(menu(name("wp_permalinks"))),
        ),
        { variants: [way("woo.permalinks.folded")] },
      ),
      step(
        "make_key",
        "woo.make_key",
        page(
          WORDPRESS,
          "WooCommerce",
          "press",
          menu(name("wp_advanced")),
          menu("REST API"),
          here(button("Create an API key")),
        ),
        { variants: [way("woo.make_key.missing")] },
      ),
      step(
        "permissions",
        "woo.permissions",
        page(
          WORDPRESS,
          "REST API",
          "choose",
          field(part("description"), "ScaleX"),
          field(part("user"), part("you")),
          here(field(name("wp_permissions"), name("wp_read"))),
          button(name("wp_generate")),
        ),
        { stuck: [trouble("woo.permissions.missing")] },
      ),
      step(
        "copy_key",
        "woo.copy_key",
        page(
          WORDPRESS,
          "REST API",
          "copy",
          here(secret("Consumer Key")),
          secret("Consumer Secret"),
        ),
        copied(),
      ),
      step(
        "secret",
        "woo.secret",
        page(
          WORDPRESS,
          "REST API",
          "copy",
          secret("Consumer Key"),
          here(secret("Consumer Secret")),
        ),
        { ...copied(), stuck: [trouble("woo.secret.gone")] },
      ),
      step(
        "address",
        "woo.address",
        page("your-shop.com", part("your_shop"), "copy", here(text("https://your-shop.com"))),
        { ...copied(), stuck: [trouble("woo.address.missing")] },
      ),
    ],
    done: {
      platform: "WooCommerce",
      boxes: [
        { name: "field.woocommerce.site_url.label", typed: "https://your-shop.com" },
        { name: "field.woocommerce.consumer_key.label" },
        { name: "field.woocommerce.consumer_secret.label" },
      ],
    },
  },

  ga4: {
    id: "ga4",
    steps: [
      ...cloudStart,
      apiStep("ga.api", "Google Analytics Data API"),
      ...cloudReader("address"),
      step(
        "access",
        "ga.access",
        page(
          ANALYTICS,
          name("admin"),
          "press",
          text(part("your_site")),
          here(menu(name("access"))),
        ),
        { open: OPEN.analytics, variants: [way("ga.access.older"), way("ga.access.empty")] },
      ),
      step(
        "add_user",
        "ga.add_user",
        page(ANALYTICS, name("access"), "press", button("+"), here(menu(name("add_users")))),
        { variants: [way("ga.add_user.pale")] },
      ),
      step(
        "reader",
        "ga.reader",
        page(
          ANALYTICS,
          name("add_users"),
          "press",
          field(part("reader"), READER),
          toggle(name("notify")),
          toggle(name("viewer")),
          here(button(name("add"))),
        ),
        { stuck: [trouble("ga.reader.new"), trouble("ga.reader.other")] },
      ),
      step(
        "number",
        "ga.number",
        page(
          ANALYTICS,
          name("property"),
          "copy",
          text(part("your_site")),
          here(field("Property ID", "123456789")),
        ),
        copied(way("ga.number.tag")),
      ),
      chooseFile("cloud.file", "scalex.json"),
    ],
    done: {
      platform: "Google Analytics",
      boxes: [
        { name: "field.ga4.property_id.label", typed: "123456789" },
        { name: "field.ga4.service_account_json.label" },
      ],
    },
  },

  // Not drawn: Square's own token opens the whole account, and ScaleX, which
  // takes only reading, will most likely refuse it. The first step says so.
  square: {
    id: "square",
    steps: [
      step("start", "square.start", null, { open: OPEN.square }),
      step("credentials", "square.credentials", null),
      step("copy_key", "square.copy_key", null, {
        ...copied(),
        stuck: [trouble("square.copy_key.beyond"), trouble("square.copy_key.other")],
      }),
    ],
    done: {
      platform: "Square",
      boxes: [
        { name: "field.square.access_token.label" },
        { name: "field.square.environment.label", typed: "production" },
      ],
      stuck: [trouble("square.copy_key.beyond")],
    },
  },

  search_console: {
    id: "search_console",
    steps: [
      ...cloudStart,
      apiStep("sc.api", "Google Search Console API"),
      ...cloudReader("reader_address", way("sc.same")),
      step(
        "settings",
        "sc.settings",
        page(
          CONSOLE,
          "Search Console",
          "press",
          text(part("your_site")),
          here(menu(name("settings"))),
        ),
        { open: OPEN.console, variants: [way("sc.settings.welcome")] },
      ),
      step(
        "people",
        "sc.people",
        page(CONSOLE, name("people"), "press", here(button(name("add_user")))),
        { variants: [way("sc.people.missing")] },
      ),
      step(
        "reader",
        "sc.reader",
        page(
          CONSOLE,
          name("add_user"),
          "choose",
          field(part("reader"), READER),
          here(field(part("permission"), name("restricted"))),
          button(part("add")),
        ),
        { name: "ga.reader.name", stuck: [trouble("sc.reader.new", "ga.reader.new")] },
      ),
      step(
        "address",
        "sc.address",
        page(CONSOLE, "Search Console", "copy", here(text("https://www.example.com/"))),
        { ...copied(way("sc.address.domain")), stuck: [trouble("sc.address.other")] },
      ),
      chooseFile("cloud.file", "scalex.json"),
    ],
    done: {
      platform: "Search Console",
      boxes: [
        { name: "field.search_console.site_url.label", typed: "https://www.example.com/" },
        { name: "field.search_console.service_account_json.label" },
      ],
    },
  },

  meta_ads: {
    id: "meta_ads",
    steps: metaSteps("read"),
    done: {
      platform: "Meta Ads",
      boxes: [
        { name: "field.meta_ads.ad_account_id.label", typed: "1234567890" },
        { name: "field.meta_ads.access_token.label" },
      ],
    },
  },

  instagram: {
    id: "instagram",
    steps: [
      step(
        "account",
        "ig.account",
        page(
          INSTAGRAM,
          "Settings",
          "press",
          menu("More"),
          menu("Settings"),
          here(menu(name("ig_type"))),
        ),
        {
          open: OPEN.instagram,
          devices: {
            phone: {
              // There it is done in Instagram's own app.
              open: null,
              expect: key("ig.account.phone.expect"),
              do: key("ig.account.phone.do"),
              scene: {
                ...page(
                  "Instagram",
                  part("your_account"),
                  "press",
                  menu(part("lines")),
                  here(menu(name("ig_type"))),
                ),
                frame: "app",
              },
            },
          },
        },
      ),
      step(
        "switch",
        "ig.switch",
        page(INSTAGRAM, name("ig_type"), "press", here(menu(name("ig_switch")))),
        {
          variants: [way("ig.switch.already"), way("ig.switch.facebook")],
          // The step before opened Instagram's own app there.
          devices: {
            phone: {
              scene: {
                ...page("Instagram", name("ig_type"), "press", here(menu(name("ig_switch")))),
                frame: "app",
              },
            },
          },
        },
      ),
      wordStep("say:instagram.label", "instagram.signIn"),
      step("sign_in", "ig.sign_in", logIn(INSTAGRAM), { devices: inTheApp() }),
      step(
        "permissions",
        "ig.permissions",
        page(
          INSTAGRAM,
          part("allow_page"),
          "press",
          text("ScaleX"),
          text(part("your_account")),
          toggle(part("asks")),
          here(button(part("agree"))),
        ),
        {
          do: "tiktok.permissions.do",
          variants: [
            { when: key("tiktok.permissions.other.when"), do: key("ig.permissions.other.do") },
          ],
          stuck: [trouble("ig.permissions.invite"), trouble("tiktok.permissions.missing")],
        },
      ),
    ],
    done: signedIn("say:instagram.label"),
  },

  tiktok_publish: {
    id: "tiktok_publish",
    steps: [
      wordStep("say:tiktok.label", "tiktok.signIn"),
      step("sign_in", "tiktok.sign_in", logIn(TIKTOK), {
        variants: [way("tiktok.sign_in.phone")],
        devices: inTheApp(way("tiktok.sign_in.phone")),
      }),
      step(
        "permissions",
        "tiktok.permissions",
        page(
          TIKTOK,
          part("allow_page"),
          "press",
          text(part("your_account")),
          toggle(part("asks")),
          here(button(part("agree"))),
        ),
        {
          variants: [way("tiktok.permissions.other")],
          stuck: [trouble("tiktok.permissions.missing")],
        },
      ),
    ],
    done: signedIn("say:tiktok.label", trouble("tiktok.done.hidden")),
  },

  tiktok_ads: {
    id: "tiktok_ads",
    steps: [
      step(
        "start",
        "tkads.inbox",
        page(part("mail"), part("mail"), "press", here(menu(part("email")))),
        { variants: [way("tkads.inbox.other")] },
      ),
      wordStep("say:tiktokAds.label", "tiktokAds.signIn"),
      step("sign_in", "tkads.sign_in", logIn(TIKTOK_ADS), {
        name: "tiktok.sign_in.name",
        expect: "tiktok.sign_in.expect",
      }),
      step(
        "permissions",
        "tkads.permissions",
        page(
          TIKTOK_ADS,
          part("allow_page"),
          "press",
          text("ScaleX"),
          toggle(part("asks")),
          here(button("Confirm")),
        ),
        { name: "tiktok.permissions.name", stuck: [trouble("tiktok.permissions.missing")] },
      ),
      step(
        "code",
        "tkads.code",
        page(
          TIKTOK_ADS,
          part("code_page"),
          "type",
          button("Send Code"),
          here(field(part("code"))),
          button("Confirm"),
        ),
        { variants: [way("tkads.code.none")], stuck: [trouble("tkads.code.late")] },
      ),
    ],
    done: signedIn("say:tiktokAds.label", trouble("tkads.done.none")),
  },

  google_ads: {
    id: "google_ads",
    steps: [
      ...googleSignIn("say:googleAds.label", "googleAds.signIn", "gads"),
      step(
        "account",
        "gads.account",
        page(
          "ScaleX",
          "say:googleAds.label",
          "choose",
          here(toggle(part("your_ads"))),
          button("say:googleAds.connectAccount"),
        ),
        {
          variants: [way("gads.account.which"), way("gads.account.none")],
          stuck: [trouble("gads.account.role")],
        },
      ),
    ],
    done: signedIn("say:googleAds.label"),
  },

  google_business_reviews: {
    id: "google_business_reviews",
    steps: [
      ...googleSignIn("say:google.label", "google.signIn", "gbp"),
      step(
        "account",
        "gbp.account",
        page(
          "ScaleX",
          "say:google.label",
          "choose",
          here(toggle(part("your_place"))),
          button("say:google.readLocation"),
        ),
        { variants: [way("gbp.account.none"), way("gbp.account.unproved")] },
      ),
    ],
    done: signedIn("say:google.label"),
  },

  "own_app.meta_publish": {
    id: "own_app.meta_publish",
    steps: metaSteps("page"),
    done: {
      platform: "say:write.label.meta_publish",
      boxes: [
        { name: "write.field.meta_publish.access_token.label" },
        { name: "write.field.meta_publish.page_id.label", typed: "123456789012345" },
      ],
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
      boxes: [
        { name: "write.field.meta_ads.access_token.label" },
        { name: "write.field.meta_ads.ad_account_id.label", typed: "1234567890" },
      ],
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
      boxes: [
        { name: "write.field.shopify_write.shop.label", typed: "your-shop.myshopify.com" },
        { name: "write.field.shopify_write.client_id.label" },
        { name: "write.field.shopify_write.client_secret.label" },
      ],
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
      step(
        "start",
        "bank.start",
        page(BANK, part("your_account"), "press", here(menu("say:guides.bank.pick"))),
      ),
      step(
        "period",
        "bank.period",
        page(
          BANK,
          "say:guides.bank.pick",
          "choose",
          field("say:guides.bank.from"),
          here(field("say:guides.bank.to", part("today"))),
        ),
      ),
      step(
        "format",
        "bank.format",
        page(
          BANK,
          "say:guides.bank.pick",
          "choose",
          toggle("PDF"),
          here(toggle("CSV")),
          toggle("Excel"),
          button(part("download")),
        ),
        saved(way("bank.format.excel"), way("bank.format.packed")),
      ),
      chooseFile("bank.file", "statement.csv"),
      step(
        "currency",
        "bank.currency",
        page(
          "ScaleX",
          "say:bank.title",
          "type",
          text("statement.csv"),
          here(field("say:bank.currency", part("currency_code"))),
          button("say:bank.submit"),
        ),
      ),
    ],
    done: {
      platform: "say:guides.bank.statement",
      name: "guides.bank.done.name",
      stands: "guides.bank.done.stands",
      label: "guides.bank.done.picture",
      boxes: [
        { name: "bank.file", typed: "statement.csv" },
        { name: "bank.currency", typed: part("currency_code") },
      ],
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
