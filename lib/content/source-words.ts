// What a creative brief was written from, as a person reads it. A source is
// stored as the model was given it ("offers.<uuid>.price = 34 EUR", "Hollow
// Oak: image, running 8 days, …") and is never rewritten; the studio shows the
// fact's name instead of its key, and ScaleX's own words in the reader's
// language. The owner's sentences, a finding and an ad's own text stay as they
// are, and so does a line that doesn't read.

import type { FactWords } from "../bank/fact-words";
import type { BriefSource } from "./brief";
import { keyWords } from "../../components/report/figures";
import type { AppLocale } from "../i18n/locales";
import { moneyAgain } from "../i18n/stored";
import { dayMonthYear } from "../i18n/format";
import { trFor } from "../i18n/server-tr";
import type { Tr } from "../i18n/tr";
import { changeIn } from "../competitors/changes";
import { marketParts, marketSaid } from "./market-source";

const FACT = /^([a-z_]+(?:\.[a-z0-9_-]+)+)(?: \(background\))?( \(estimate\))? = (.*)$/s;
const OFFER_NAME = /^offers\.([0-9a-f-]{36})\.name = (.*)$/s;
const AD =
  /^(.+?)( \(a competitor you listed\))?: (video|image|several cards or versions), running (\d+) days?( and still live)?, (\d+) versions?((?:; .*)?)$/s;
const COMPETITOR = /^(.+?): ((?:sells|prices|strong at|weak at|rated) .+)$/s;

/** What a brief's reference points at, by its prefix; any other is the owner's own words. */
const SOURCE_OF: Readonly<Record<string, string>> = {
  account: "fact",
  ad: "ad",
  finding: "finding",
  competitor: "competitor",
  change: "competitor",
  market: "market",
  trend: "trend",
  post: "post",
  performance: "post",
  hooks: "post",
  video: "post",
};

const capital = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
/** "Name: value", or the bank's question and its answer after it. */
const pair = (label: string, value: string) =>
  /[?？.:]$/.test(label.trim()) ? `${label.trim()} ${value}` : `${label.trim()}: ${value}`;

/** A fact's name in the reader's language: the bank's words, else the key's own in English. */
export function factName(key: string, fw: FactWords, entityName: string | null = null): string {
  const said = fw.label(key, entityName);
  if (said) return said;
  const words = capital(keyWords(key));
  return entityName ? `${entityName} · ${keyWords(key)}` : words;
}

const listed = (rest: string, tr: Tr): string =>
  rest
    .split(/; (?=(?:opens with|offer|call to action): )/)
    .filter((p) => p !== "")
    .map((p) => {
      const [, name, text] = /^(opens with|offer|call to action): (.*)$/s.exec(p) ?? [];
      if (!name || text === undefined) return p;
      const key = name === "opens with" ? "opens" : name === "offer" ? "offer" : "cta";
      return tr(`sourceText.${key}`, { text: text.replace(/^"(.*)"$/s, "$1") });
    })
    .join("; ");

/** One source's text for the screen; `tr` is over "studio", `offers` names each offer by id. */
export function sourceText(
  text: string,
  offers: ReadonlyMap<string, string>,
  fw: FactWords,
  tr: Tr,
  locale: AppLocale,
): string {
  const goal = /^Campaign goal: (.*)$/s.exec(text);
  if (goal) return tr("sourceText.goal", { goal: goal[1] ?? "" });
  const fact = FACT.exec(text);
  if (fact) {
    const [, key = "", estimate, value = ""] = fact;
    const id = key.split(".")[1] ?? "";
    const isName = key.endsWith(".name");
    const said = fw.textValue(key, value) ?? moneyAgain(value, locale);
    const line = pair(factName(key, fw, isName ? null : (offers.get(id) ?? null)), said);
    return estimate ? tr("sourceText.estimate", { line }) : line;
  }
  const market = marketParts(text);
  if (market) {
    const { state, read_on, line } = market;
    return tr("sourceText.market", {
      state,
      day: dayMonthYear(read_on, locale),
      text: marketSaid(line),
    });
  }
  const ad = AD.exec(text);
  if (ad) {
    const [, page = "", yours, format, days, live, versions, rest = ""] = ad;
    const facts = tr("sourceText.ad", {
      format: tr(`format.${format === "several cards or versions" ? "multi" : format}`),
      days: Number(days),
      live: live ? "yes" : "no",
      versions: Number(versions),
    });
    const extra = listed(rest.replace(/^; /, ""), tr);
    const who = yours ? tr("sourceText.listed", { name: page }) : page;
    return extra ? `${who}: ${facts}; ${extra}` : `${who}: ${facts}`;
  }
  const competitor = COMPETITOR.exec(text);
  if (competitor && locale !== "en") {
    const [, name = "", rest = ""] = competitor;
    const parts = rest.split(/; (?=(?:prices|strong at|weak at|rated) )/).map((p) => {
      const [, kind, said = ""] = /^(sells|prices|strong at|weak at|rated) (.*)$/s.exec(p) ?? [];
      const bare = said.replace(/\.$/, "");
      if (kind === "rated") {
        const r = /^([\d.]+)\/([\d.]+)(?: from (\d+) reviews)?$/.exec(bare);
        return r
          ? tr("sourceText.rated", { rating: r[1]!, best: r[2]!, count: Number(r[3] ?? 0) })
          : p;
      }
      const key =
        kind === "sells"
          ? "sells"
          : kind === "prices"
            ? "prices"
            : kind === "strong at"
              ? "strong"
              : "weak";
      return tr(`sourceText.${key}`, { text: bare });
    });
    return `${name}: ${parts.join("; ")}`;
  }
  return text;
}

/** A brief's sources with their text read for the screen, in the same order. */
export function sourcesIn<T extends { text: string; change?: BriefSource["change"] }>(
  sources: readonly T[],
  fw: FactWords,
  tr: Tr,
  locale: AppLocale,
): Omit<T, "change">[] {
  const offers = new Map(
    sources.flatMap((s) => {
      const m = OFFER_NAME.exec(s.text);
      return m ? [[m[1]!, m[2]!] as const] : [];
    }),
  );
  return sources.map(({ change, ...s }) => ({
    ...s,
    // A competitor's change is said again from its stored parts.
    text: change
      ? tr("sourceText.dated", {
          day: dayMonthYear(change.on, locale),
          text: changeIn(change.detail, change.meta, {
            tr: trFor(locale, "competitorsWords"),
            locale,
          }),
        })
      : sourceText(s.text, offers, fw, tr, locale),
  }));
}

/** What an item was written from, by key: a fact's name, or the kind of source it is. */
export function evidenceWords(
  items: readonly { provenance: unknown }[],
  fw: FactWords,
  studio: Tr,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of items) {
    const p = item.provenance as { evidence?: unknown; item?: { focus?: unknown } } | null;
    if (!Array.isArray(p?.evidence)) continue;
    const focus = typeof p.item?.focus === "string" ? p.item.focus : null;
    for (const key of p.evidence) {
      if (typeof key !== "string" || key in out) continue;
      const kind = /^([a-z_]+):/.exec(key)?.[1];
      if (kind) {
        out[key] = studio(`source.${SOURCE_OF[kind] ?? "voice"}`);
      } else {
        out[key] = factName(key, fw, key.startsWith("offers.") ? focus : null);
      }
    }
  }
  return out;
}
