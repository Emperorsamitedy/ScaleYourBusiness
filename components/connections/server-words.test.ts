// L-4c: what the server says on /connections (a refusal, a stored last
// error) in the reader's language — said again only when it is one of
// SYB's own sentences, byte for byte; anything else shown as it came.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRACTICE_RUN } from "../../lib/execution/practice-words";
import { AD_NEEDS_FIRST_POST, AD_NEEDS_PAGE, AD_PAGE_NEEDS_FIXING } from "../../lib/ads/adcreate";
import { INSTAGRAM_NO_UNDO, PAGE_SIGN_IN_GONE } from "../../lib/content/publishing";
import { AD_PAGE_REFUSED } from "../../lib/execution/providers/meta";
import {
  SERVICE_BUSY,
  SERVICE_TEAM,
  serviceTakenBack,
} from "../../lib/execution/providers/posting-service";
import { mapBalanceHeader } from "../../lib/balance/import";
import { DECIMAL_STYLE_MESSAGES } from "../../lib/core/money";
import { EXECUTION_SCOPE_REGISTRY } from "../../lib/execution/scopes";
import { LOCALES } from "../../lib/i18n/locales";
import { localeTr } from "../../lib/i18n/request-tr";
import { englishTr } from "../../lib/i18n/tr";
import { GOOGLE_AUTH_LOST, GOOGLE_NOT_MANAGED } from "../../lib/google-business/read";
import { refusedAt } from "./fix";
import en from "../../messages/en.json";
import { CONNECTIONS_WORDS, parseServer, sayServer, serverKey } from "./server-words";

/** The permissions /connections shows; the rest are approved one by one, elsewhere. */
const PERMISSIONS_SHOWN = {
  meta_publish: 1,
  tiktok_publish: 1,
  instagram_publish: 1,
  instagram_service: 1,
  facebook_service: 1,
  tiktok_service: 1,
  meta_ads: 1,
  tiktok_ads: 1,
  email_campaign: 1,
  google_business_reviews: 1,
  google_ads: 1,
  shopify_write: 1,
};

const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

describe("connectionsWords English is the code's own", () => {
  it("holds the stored sentences to the code that writes them", () => {
    const en = englishTr(CONNECTIONS_WORDS);
    expect(en("said.route.notFound")).toBe("connection not found");
    expect(source("lib/connectors/service.ts")).toContain('"connection not found"');
    // Every provider writes the same network-failure sentence.
    expect(en("said.source.netFailure", { provider: "shopify", attempts: 3 })).toBe(
      "shopify: network failure after 3 attempts",
    );
    expect(source("lib/connectors/providers/shopify.ts")).toContain(
      "`shopify: network failure after ${attempt} attempts`",
    );
  });

  it("leaves English exactly as it came", () => {
    const en = englishTr(CONNECTIONS_WORDS);
    const stored = "ProviderError: shopify: network failure after 3 attempts";
    expect(sayServer(stored, en, "en")).toBe(stored);
    expect(parseServer("shopify: network failure after 3 attempts")).toEqual({
      key: "said.source.netFailure",
      values: { provider: "shopify", attempts: 3 },
    });
  });
});

describe("what the bank file's import refuses (lib/balance/import.ts)", () => {
  const code = [
    "lib/balance/import.ts",
    "lib/core/money.ts",
    "app/api/bank-statement/route.ts",
  ].map(source);
  const bank = Object.entries(
    (
      JSON.parse(source("messages/en.json")) as {
        connectionsWords: { said: { bank: Record<string, string> } };
      }
    ).connectionsWords.said.bank,
  );
  /** The words as the code has them, whatever stands for the figure or the example. */
  const written = (text: string) =>
    text.split(/\{\w+\}/).every((part) => code.some((file) => file.includes(part)));

  it("is the code's own English, and every refusal of the file is there", () => {
    for (const [key, text] of bank) expect(written(text), key).toBe(true);
    expect(written("no such refusal")).toBe(false);
    const literal = [...code[0]!.matchAll(/BalanceImportError\(\s*"([^"]+)"/g)].map((m) => m[1]!);
    expect(literal.length).toBeGreaterThan(12);
    for (const text of [...literal, ...Object.values(DECIMAL_STYLE_MESSAGES)]) {
      expect(parseServer(text)?.key, text).toMatch(/^said\.(bank|connect)\./);
    }
    expect(parseServer("one import takes up to 20000 rows: split the file")).toEqual({
      key: "said.bank.tooManyRows",
      values: { max: 20_000 },
    });
  });

  it("names only headings the import finds, in every language", async () => {
    const named = (text: string) =>
      (/[(（]([^)）]+)[)）]/.exec(text)?.[1] ?? "").split(/[,、，]/).map((h) => h.trim());
    for (const locale of LOCALES) {
      const tr = await localeTr(locale, CONNECTIONS_WORDS);
      for (const h of named(tr("said.bank.noDate"))) {
        expect(mapBalanceHeader([h]).date, `${locale} ${h}`).toBe(0);
      }
      for (const h of named(tr("said.bank.noBalance"))) {
        expect(mapBalanceHeader([h]).balance, `${locale} ${h}`).toBe(0);
      }
    }
    expect(mapBalanceHeader(["the day"]).date).toBe(-1);
  });

  it("is said in every other language", async () => {
    for (const locale of LOCALES) {
      if (locale === "en") continue;
      const tr = await localeTr(locale, CONNECTIONS_WORDS);
      for (const [key, text] of bank) {
        const stored = text.replace("{max}", "400");
        expect(sayServer(stored, tr, locale), `${locale} ${key}`).not.toBe(stored);
      }
    }
  });
});

describe("what a permission allows (lib/execution/scopes.ts)", () => {
  const lines = Object.entries(EXECUTION_SCOPE_REGISTRY)
    .filter(([id]) => id in PERMISSIONS_SHOWN)
    .flatMap(([, spec]) => spec.consent.map((c) => c.why));

  it("says every line shown on the screen in every other language", async () => {
    expect(lines.length).toBeGreaterThan(20);
    for (const locale of LOCALES) {
      if (locale === "en") continue;
      const tr = await localeTr(locale, CONNECTIONS_WORDS);
      for (const line of lines) {
        const shown = sayServer(line, tr, locale);
        expect(shown, `${locale}: ${line}`).not.toBe(line);
        // The sender's place is kept, to be filled with the owner's own.
        expect(shown.includes("{sender}")).toBe(line.includes("{sender}"));
      }
    }
  });

  it("shows a line the registry doesn't hold as it came", async () => {
    const hu = await localeTr("hu-HU", CONNECTIONS_WORDS);
    const other = "ScaleX may do something new.";
    expect(sayServer(other, hu, "hu-HU")).toBe(other);
  });
});

describe("why a post or an ad didn't go out", () => {
  const code = [
    "lib/ads/adcreate.ts",
    "lib/content/posting-service-publish.ts",
    "lib/content/publishing.ts",
    "lib/content/tiktok-publish.ts",
    "lib/execution/meta-errors.ts",
    "lib/execution/providers/meta.ts",
    "lib/execution/providers/posting-service.ts",
    "lib/execution/providers/tiktok.ts",
    "lib/execution/stale.ts",
    "lib/execution/practice-words.ts",
  ]
    .map(source)
    .join("\n");
  const said = Object.entries({
    ...en.connectionsWords.said.post,
    ...en.connectionsWords.said.tail,
  });

  it("every sentence in the catalogue is one the code still writes", () => {
    expect(said.length).toBeGreaterThan(90);
    for (const [key, text] of said) {
      // Its longest piece without a value in it; a sentence put together in the code starts the same.
      const pieces = text.replace(/''/g, "'").split(/\{[^}]*\}/);
      const longest = pieces.reduce((a, b) => (b.length > a.length ? b : a)).trim();
      expect(code.includes(longest) || code.includes(longest.slice(0, 18)), key).toBe(true);
    }
  });

  it("is said in every other language, whole", async () => {
    const lines = [
      SERVICE_BUSY,
      SERVICE_TEAM,
      serviceTakenBack("instagram"),
      INSTAGRAM_NO_UNDO,
      PAGE_SIGN_IN_GONE,
      AD_NEEDS_PAGE,
      AD_PAGE_NEEDS_FIXING,
      AD_NEEDS_FIRST_POST,
      AD_PAGE_REFUSED,
      // Two sentences: what went wrong, and what became of it.
      "TikTok flagged the caption. Nothing was published.",
      "You approved this for a different Facebook account than the one connected now. Nothing was sent; it needs approving again.",
      "I didn't post this: it was due on 29 December; propose it again if it still fits.",
      PRACTICE_RUN,
    ];
    for (const locale of LOCALES) {
      if (locale === "en") continue;
      const tr = await localeTr(locale, CONNECTIONS_WORDS);
      for (const line of lines) {
        const shown = sayServer(line, tr, locale);
        expect(shown, `${locale}: ${line}`).not.toBe(line);
        expect(shown, `${locale}: ${line}`).not.toMatch(/Nothing was|approv|\bpost\b|29 December/i);
      }
    }
  });

  it("a platform's own words stay as they came, whatever ends the line", async () => {
    const de = await localeTr("de-DE", CONNECTIONS_WORDS);
    const line = "Error 36003: aspect ratio not supported. Nothing was published.";
    expect(sayServer(line, de, "de-DE")).toBe(line);
  });
});

describe("connectionsWords in other languages", () => {
  it("says a known last error in German, and shows a provider's own words as stored", async () => {
    const de = await localeTr("de-DE", CONNECTIONS_WORDS);
    expect(sayServer("connection not found", de, "de-DE")).toBe("Verbindung nicht gefunden");
    expect(sayServer("ProviderError: shopify: network failure after 3 attempts", de, "de-DE")).toBe(
      "Shopify: Netzwerkfehler nach 3 Versuchen",
    );
    const foreign = "Shopify says: Invalid API key or access token (unrecognized login)";
    expect(sayServer(foreign, de, "de-DE")).toBe(foreign);
    // An older or altered wording isn't SYB's sentence any more: as stored.
    expect(sayServer("connection not found!", de, "de-DE")).toBe("connection not found!");
  });

  it("still says a line stored while the page was called Connections", async () => {
    const de = await localeTr("de-DE", CONNECTIONS_WORDS);
    const line = (page: string) =>
      `I couldn't reach Meta: the connection's sign-in expired. Reconnect it on ${page} and I'll pick up where I left off.`;
    const now = sayServer(line("Connected platforms"), de, "de-DE");
    expect(now).toContain("Verbundene Plattformen");
    expect(sayServer(line("Connections"), de, "de-DE")).toBe(now);
    expect(sayServer(line("Settings"), de, "de-DE")).toBe(line("Settings"));
  });

  it("says the signed-in reads' own sentences again, and a Google one stored in its older words", async () => {
    const de = await localeTr("de-DE", CONNECTIONS_WORDS);
    for (const [line, key] of [
      [GOOGLE_AUTH_LOST, "google.authLost"],
      [GOOGLE_NOT_MANAGED, "google.notManaged"],
      ["Google no longer accepts ScaleX's access.", "google.accessEnded"],
      [
        "TikTok didn't accept ScaleX's access. Connect TikTok Ads again on Connected platforms.",
        "tiktokAds.auth",
      ],
      [
        "TikTok says ScaleX's access can't do that on this ad account. Disconnect TikTok Ads, then connect it again and allow everything listed.",
        "tiktokAds.permission",
      ],
      ["Campaign email isn't available in ScaleX yet. Nothing was changed.", "emailNotReady"],
    ] as const) {
      expect(serverKey(line), key).toBe(key);
      expect(sayServer(line, de, "de-DE"), key).not.toBe(line);
    }
    const older =
      "Google no longer accepts ScaleX's access. Revoke it and connect again to keep reading reviews.";
    expect(serverKey(older)).toBe("google.authLost");
    // Either way it leads to the step that puts it right.
    expect(refusedAt(older)).toBe("sign_in");
    expect(refusedAt(GOOGLE_AUTH_LOST)).toBe("sign_in");
    expect(serverKey("Revoke it and connect again to somewhere else.")).toBeNull();
    for (const [stored, key] of [
      [
        "TikTok didn't accept ScaleX's access. It may have been revoked: reconnect TikTok on Connected platforms.",
        "tiktokAds.auth",
      ],
      [
        "TikTok says ScaleX's access can't do that on this ad account. Reconnect TikTok and allow the listed permissions.",
        "tiktokAds.permission",
      ],
      [
        "The Instagram sign-in is paused. Sign in again on Connected platforms; nothing was sent.",
        "post.instagramNeedsFixing",
      ],
      [
        "The Meta publishing connection is failed. Reconnect it on Connected platforms; nothing was sent.",
        "post.metaNeedsFixing",
      ],
    ] as const) {
      expect(serverKey(stored), key).toBe(key);
      expect(sayServer(stored, de, "de-DE"), key).not.toBe(stored);
    }
    expect(refusedAt(GOOGLE_NOT_MANAGED)).toBe("sign_in");
    // Held to the code that writes them.
    const tiktok = source("lib/tiktok/api.ts");
    const en = englishTr(CONNECTIONS_WORDS);
    expect(tiktok).toContain(en("said.tiktokAds.auth"));
    expect(tiktok).toContain(en("said.tiktokAds.permission"));
    expect(source("lib/google-ads/client.ts")).toContain(en("said.google.accessEnded"));
    expect(source("app/api/connections/email/route.ts")).toContain(en("said.emailNotReady"));
  });

  it("gives Russian its forms at 1, 3, 5 and 21", async () => {
    const ru = await localeTr("ru-RU", CONNECTIONS_WORDS);
    const say = (n: number) =>
      sayServer(`stripe: network failure after ${n} attempts`, ru, "ru-RU");
    expect(say(1)).toBe("Stripe: сбой сети после 1 попытки");
    expect(say(3)).toBe("Stripe: сбой сети после 3 попыток");
    expect(say(5)).toBe("Stripe: сбой сети после 5 попыток");
    expect(say(21)).toBe("Stripe: сбой сети после 21 попытки");
  });

  it("joins Chinese sentences with no space after full-width punctuation", async () => {
    const zh = await localeTr("zh-Hans", CONNECTIONS_WORDS);
    const out = sayServer(
      "That Facebook sign-in expired or was already used. Start again from Connected platforms.",
      zh,
      "zh-Hans",
    );
    expect(out).toBe("这次 Facebook 登录已过期或已被使用。请从“已连接的平台”重新开始。");
    expect(out).not.toMatch(/[。，：] /);
  });
});
