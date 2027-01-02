// A watch-log line in the language of the person it is sent to: rebuilt from
// the figures kept beside it, or read back from its own English; as stored
// when neither can say it whole. The sentences here come from the code that
// logs them, so a changed one fails instead of quietly arriving in English.

import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { checkDetail } from "../care/progress-words";
import { TODAY, baseInputs, cost, daily, eur } from "../cash/fixtures";
import { forecastCash } from "../cash/model";
import { costLines } from "../cash/inputs";
import { clearedSentence, tightReasons, tightWeek } from "../cash/warnings";
import { changeSentence } from "../competitors/changes";
import { askedAgainLine } from "../content/posting-service-publish";
import { INSTAGRAM_SIGN_IN_LAPSED } from "../content/publishing";
import { classifyTikTokError } from "../execution/providers/tiktok";
import { serviceSignInEnded } from "../execution/providers/posting-service";
import { RULES_UNREAD } from "../execution/engine";
import { resumedLine } from "../execution/pause";
import { EXECUTION_SCOPE_REGISTRY } from "../execution/scopes";
import { dayList } from "../hours/findings";
import { WEEKDAYS } from "../hours/schedule";
import { LOCALES } from "../i18n/locales";
import { englishPatterns } from "../i18n/stored";
import { RULES_BY_HAND_LINE, RULES_WAIT_LINE } from "../proposals/hard-limits";
import { told } from "../proposals/new-rule";
import { alertLine } from "../reviews/alert";
import type { StockWarningFacts } from "../stock/cover";
import { warningSentence } from "../stock/cover";
import { hoursDetail } from "./job";
import { lineIn, ruleHeldIn } from "./line";

const OTHERS = LOCALES.filter((l) => l !== "en");
/** Intl writes no-break spaces; the assertions read plain ones. */
const sp = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const hu = (kind: string, detail: string, meta: unknown = {}) =>
  sp(lineIn({ kind, detail, meta }, "hu-HU"));

/** A stored row's meta has been through JSON. */
const stored = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function tight(over: Parameters<typeof baseInputs>[0] = {}) {
  const f = forecastCash(
    baseInputs({
      revenue: daily(TODAY, 120, () => 10_000),
      costs: [cost("ÁFA", 9000, "quarterly"), cost("Rent", 1200, "monthly")],
      ...over,
    }),
  );
  if (f.status !== "ready") throw new Error(f.headline);
  return { f, t: tightWeek(f)! };
}

describe("a cash warning", () => {
  it("is said again from its figures, amounts and dates the reader's way", () => {
    const { t } = tight();
    const said = hu("cash_warning", t.sentence, stored({ facts: t.facts }));
    expect(said).toContain("dec. 29.");
    expect(said).toContain("9000 EUR");
    expect(said).toContain("ÁFA"); // the owner's own word for a cost stays
    expect(said).not.toMatch(/Money|tight|week|cautious|quarterly|€/);
  });

  it("is in the reader's words in all six languages, with no English left", () => {
    const { t } = tight({ buffer: { status: "missing" } });
    for (const l of OTHERS) {
      const said = lineIn(
        { kind: "cash_warning", detail: t.sentence, meta: { facts: t.facts } },
        l,
      );
      expect(said, l).not.toMatch(/cashWords|undefined|NaN|\b(balance|because|Why|week of)\b/);
      expect(said, l).not.toBe(t.sentence);
    }
    expect(
      lineIn({ kind: "cash_warning", detail: t.sentence, meta: { facts: t.facts } }, "en"),
    ).toBe(t.sentence);
  });

  it("stands under the line in Hungarian and German, not moving to it", () => {
    const { t } = tight({ buffer: { status: "known", fact: eur(2000) } });
    expect(hu("cash_warning", t.sentence, { facts: t.facts })).toContain(
      "a megtartani kívánt 2000 EUR alatt",
    );
    const de = sp(
      lineIn({ kind: "cash_warning", detail: t.sentence, meta: { facts: t.facts } }, "de-DE"),
    );
    expect(de).toContain("unter dem Puffer von 2.000 €");
    const zero = tight({ buffer: { status: "missing" } }).t;
    expect(hu("cash_warning", zero.sentence, { facts: zero.facts })).toContain(
      "nulla alatt, vagyis a számla mínuszba kerül",
    );
  });

  it("a cost with no name of its own is said by its category, in the reader's words", () => {
    // The lines as the profile gives them: a label, a category only, and neither.
    const field = (value: unknown) => ({ value, status: "answered", source: "owner" });
    const facts = new Map(
      Object.entries({
        "costs.a.label": field("ÁFA"),
        "costs.a.category": field("other"),
        "costs.b.category": field({ code: "insurance" }),
      }),
    ) as unknown as Parameters<typeof costLines>[0];
    const items = ["a", "b", "c"].map((id) => ({ id, bucket: "fixed" as const }));
    const costs = costLines(facts, items).map((c) => ({
      ...c,
      amount: eur(9000),
      cadence: "quarterly",
    }));
    const { t } = tight({ costs });
    // The stored English is what it was.
    expect(t.sentence).toContain("ÁFA (€9,000, quarterly), Insurance (€9,000, quarterly)");
    expect(t.sentence).toContain("A cost you haven't named (€9,000, quarterly)");
    const meta = stored({ facts: t.facts });
    const said = hu("cash_warning", t.sentence, meta);
    expect(said).toContain("ÁFA (9000 EUR, negyedéves)");
    expect(said).toContain("Biztosítás (9000 EUR, negyedéves)");
    expect(said).toContain("Még meg nem nevezett költség (9000 EUR, negyedéves)");
    for (const l of OTHERS) {
      const line = lineIn({ kind: "cash_warning", detail: t.sentence, meta }, l);
      expect(line, l).toContain("ÁFA");
      expect(line, l).not.toMatch(/Insurance|A cost/);
    }
  });

  it("every amount kept is a whole number of minor units", () => {
    const { f } = tight();
    const week = (low: number) => ({
      ...f.weeks[0]!,
      due: [],
      last_year: null,
      net: { low, high: low },
    });
    const uneven = { ...f, weeks: [week(-100), week(-101), week(-100)] };
    expect(tightReasons(uneven, 2)).toEqual([{ kind: "outrun", amount_minor: 100 }]);
    const { t } = tight();
    const amounts = [t.facts, ...t.facts.reasons].flatMap((x) =>
      Object.entries(x).filter(([k, v]) => k.endsWith("_minor") && v !== null),
    );
    expect(amounts.length).toBeGreaterThan(2);
    for (const [k, v] of amounts) expect(Number.isSafeInteger(v), k).toBe(true);
  });

  it("an entry from before the figures were kept, or with a figure missing, stays as stored", () => {
    const { t } = tight();
    const partial = { ...t.facts, week_start: undefined };
    for (const meta of [{}, null, { facts: null }, { facts: {} }, { facts: partial }]) {
      expect(hu("cash_warning", t.sentence, meta)).toBe(sp(t.sentence));
    }
    expect(
      hu("cash_warning", t.sentence, { facts: { ...t.facts, reasons: [{ kind: "new_reason" }] } }),
    ).toBe(sp(t.sentence));
  });

  it("the all-clear is read back from its own sentence", () => {
    const { f } = tight({ buffer: { status: "known", fact: eur(2000) } });
    expect(hu("cash_warning", clearedSentence(f))).toBe(
      "Pénz: a következő 13 hét egyikében sem csökken már az egyenleg az Ön 2000 EUR összegű tartaléka alá, óvatos becsléssel sem.",
    );
    const none = tight({ buffer: { status: "missing" } }).f;
    expect(hu("cash_warning", clearedSentence(none))).toBe(
      "Pénz: a következő 13 hét egyikében sem csökken már az egyenleg nulla alá, óvatos becsléssel sem.",
    );
  });
});

describe("a stock warning", () => {
  const facts: StockWarningFacts = {
    name: "Blue Mug",
    low: 7,
    high: 10,
    supplier: "Midland Clay",
    lead_days: 7,
    stretch: null,
  };
  it("is said again from its figures; the item's and supplier's names stay", () => {
    const said = hu("stock_warning", warningSentence(facts), { facts });
    expect(said).toMatch(/Blue Mug/);
    expect(said).toMatch(/Midland Clay/);
    expect(said).toMatch(/7.*10/);
    expect(said).not.toMatch(/runs out|about|takes|days/);
  });
  it("an unnamed supplier is the reader's 'your supplier', not the English", () => {
    const f = { ...facts, supplier: en.stockWords.lead.yourSupplier };
    for (const l of OTHERS) {
      const said = lineIn(
        { kind: "stock_warning", detail: warningSentence(f), meta: { facts: f } },
        l,
      );
      expect(said, l).not.toContain("Your supplier");
    }
    const said = (l: "hu-HU" | "ru-RU") =>
      sp(lineIn({ kind: "stock_warning", detail: warningSentence(f), meta: { facts: f } }, l));
    expect(said("hu-HU")).toContain("; az Ön beszállítójának szállítási ideje 7 nap.");
    expect(said("ru-RU")).toContain("; у вашего поставщика поставка занимает 7 дней.");
  });
  it("without its figures it stays as stored", () => {
    const detail = warningSentence(facts);
    expect(hu("stock_warning", detail, { key: "c:mug" })).toBe(detail);
    expect(hu("stock_warning", detail, { facts: { ...facts, low: "7" } })).toBe(detail);
  });
});

describe("a goal's check and a competitor's change", () => {
  it("a goal's weekly check from the figures stored with it; without them, as stored", () => {
    const explain = { kind: "few_days", measured: 9, window: 30, min: 14 } as const;
    const detail = checkDetail("too_early", explain);
    expect(hu("goal_progress", detail, { verdict: "too_early", explain })).not.toMatch(
      /Too early|measured|days/,
    );
    expect(hu("goal_progress", detail, {})).toBe(detail);
    // A figure this version doesn't know is never guessed at.
    expect(hu("goal_progress", detail, { verdict: "too_early", explain: { kind: "later" } })).toBe(
      detail,
    );
  });

  it("a competitor's change; the offer's own name stays", () => {
    const at = (major: number) => ({
      price: { amount_minor: major * 100, currency: "EUR" },
      from: false,
    });
    const facts = { who: "Studio Nova", name: "Haircut", before: at(45), after: at(39) };
    const detail = changeSentence("CHEAPER", facts);
    const said = hu("competitor_change", detail, { flag: "CHEAPER", facts });
    expect(said).toContain("Studio Nova");
    expect(said).toContain("Haircut");
    expect(said).not.toBe(detail);
    expect(hu("competitor_change", detail, {})).toBe(detail);
  });
});

describe("a connection that paused itself, or is back", () => {
  const label = EXECUTION_SCOPE_REGISTRY.tiktok_publish.label;
  const why = classifyTikTokError(401, "access_token_invalid").owner_sentence;
  it("a line stored under the page's old name reads the same", () => {
    const now = `${label} paused itself. ${why} 2 posts are waiting for the reconnect.`;
    const then = now.replace("Connected platforms", "Connections");
    expect(then).not.toBe(now);
    expect(hu("connection_paused", then)).toBe(hu("connection_paused", now));
  });

  it("its label, reason and count are the reader's", () => {
    expect(
      hu(
        "connection_paused",
        `${label} paused itself. ${why} 2 posts are waiting for the reconnect.`,
      ),
    ).toBe(
      "TikTok-közzététel: automatikusan szünetel. A TikTok már nem fogadja el a ScaleX bejelentkezését. Kapcsolja össze újra a TikTokot az Összekapcsolt platformok oldalon. 2 bejegyzés vár az újbóli összekapcsolásra.",
    );
    const ig = EXECUTION_SCOPE_REGISTRY.instagram_publish.label;
    expect(hu("connection_paused", `${ig} paused itself. ${INSTAGRAM_SIGN_IN_LAPSED}`)).toBe(
      "Instagram-közzététel (Instagram-bejelentkezéssel): automatikusan szünetel. Az Instagram-bejelentkezés lejárt vagy visszavonták, ezért semmi sem lett közzétéve. Jelentkezzen be újra az Instagrammal az Összekapcsolt platformok oldalon.",
    );
    // TASKS-TEDI 144: through the posting service, the same in every language.
    const service = EXECUTION_SCOPE_REGISTRY.facebook_service.label;
    for (const l of OTHERS) {
      const line = `${service} paused itself. ${serviceSignInEnded("facebook")}`;
      expect(lineIn({ kind: "connection_paused", detail: line }, l), l).not.toMatch(
        /posting service|sign-in|Connected platforms/,
      );
    }
  });
  it("back again, in every language", () => {
    for (const what of [
      "1 post is back in the queue and go",
      "3 posts are back in the queue and go",
      "1 ad change goes",
      "3 ad changes go",
      "1 shop change goes",
      "3 shop changes go",
    ]) {
      const line = `${label} is reconnected. ${what} out on the next run, through every check again.`;
      for (const l of OTHERS) {
        expect(lineIn({ kind: "connection_resumed", detail: line }, l), l).not.toMatch(
          /reconnected|queue|next run|TikTok posting/,
        );
      }
    }
  });
  it("back with nothing, one or more waiting, as it is written now", () => {
    for (const line of [
      resumedLine(label, "post", 0),
      resumedLine(label, "post", 1),
      resumedLine(label, "post", 4),
      resumedLine(label, "ad change", 1),
      resumedLine(label, "ad change", 4),
      resumedLine(label, "shop change", 1),
      resumedLine(label, "shop change", 4),
    ]) {
      for (const l of OTHERS) {
        expect(
          lineIn({ kind: "connection_resumed", detail: line }, l),
          `${l}: ${line}`,
        ).not.toMatch(/reconnected|queue|next run|TikTok posting/);
      }
    }
  });
  it("posts that need approving again, one or more", () => {
    for (const count of [1, 4]) {
      const line = askedAgainLine("facebook", count);
      for (const l of OTHERS) {
        const said = lineIn({ kind: "publish_asked_again", detail: line }, l);
        expect(said, l).toContain("Facebook");
        expect(said, l).toContain(String(count));
        expect(said, l).not.toMatch(/approving|sign-in|used any more/);
      }
    }
  });
  it("a reason ScaleX didn't write keeps the whole line as stored", () => {
    const line = `${label} paused itself. Something TikTok said.`;
    expect(hu("connection_paused", line)).toBe(line);
  });
});

describe("the lines read back from their own English", () => {
  const block = (titles: string[]) =>
    ({ findings: titles.map((title) => ({ title })) }) as unknown as Parameters<
      typeof hoursDetail
    >[0];
  it("a review that came in, its site named or not", () => {
    expect(hu("review_alert", alertLine("google", 2))).toMatch(
      /^Új, 2 csillagos értékelés érkezett itt: Google/,
    );
    expect(hu("review_alert", alertLine("other", null))).toBe(
      "Új értékelés érkezett itt: egy másik oldal. A szövegét érdemes elolvasnia.",
    );
  });

  it("trading hours: each finding, its days named", () => {
    const days = dayList(WEEKDAYS.slice(0, 3));
    expect(
      hu(
        "hours_findings",
        hoursDetail(
          block([
            `Demand probably starts before you open on ${days}`,
            `Too early to judge ${dayList(WEEKDAYS.slice(4, 5))}: about 1 more week of measured sales`,
          ]),
          false,
        ),
      ),
    ).toBe(
      "Nyitvatartás: valószínűleg már nyitás előtt van kereslet (hétfő, kedd és szerda); még korai megítélni (péntek): nagyjából 1 további hét mért eladás szükséges.",
    );
    expect(hu("hours_findings", hoursDetail(block([]), true))).toBe(
      "Nyitvatartás: a mért napokon már semmi sem utal változtatásra.",
    );
  });

  it("a competitor's first read", () => {
    expect(
      hu(
        "competitor_read",
        "I read Studio Nova's pages for the first time: 3 prices, rated 4.7 of 5 from 212 reviews.",
      ),
    ).toBe(
      "Először olvastam be ezeket az oldalakat: Studio Nova. Amit találtam: 3 ár, értékelés: 4,7 / 5, 212 értékelés alapján.",
    );
  });

  it("a shop, a listing and a lapsed approval: prices, clock times and days", () => {
    expect(
      hu(
        "content_published",
        'Created the bundle "Mug set" in Shopify at 49.00 EUR, the two items\' full price.',
      ),
    ).toContain("49,00 EUR");
    expect(
      hu(
        "content_published",
        "Changed your Google listing's closing time on Fridays from midnight to 23:00.",
      ),
    ).toBe("Módosítottam a zárás idejét a Google Cégprofilján (péntek): éjfél helyett 23:00.");
    expect(
      hu(
        "approval_lapsed",
        "I didn't post this: it was due on 23 October; propose it again if it still fits.",
      ),
    ).toBe(
      "Ezt nem tettem közzé: október 23. volt az esedékessége. Ha még aktuális, javasolja újra.",
    );
  });

  it("a model's own words stay inside a translated line", () => {
    expect(hu("alert_review", "Alert review: Bookings fell after the price rise.")).toBe(
      "Riasztás-felülvizsgálat: Bookings fell after the price rise.",
    );
  });

  it("two full stops in somebody's words stay; a date's own doesn't double the sentence's", () => {
    for (const l of OTHERS) {
      expect(lineIn({ kind: "note", detail: "Hm.. ok" }, l)).toBe("Hm.. ok");
      expect(lineIn({ kind: "alert_review", detail: "Alert review: Hm.. ok" }, l), l).toContain(
        "Hm.. ok",
      );
    }
    const facts: StockWarningFacts = {
      name: "Wait.. what",
      low: 7,
      high: 10,
      supplier: "Clay Co.. Ltd",
      lead_days: 7,
      stretch: { ends_on: "2026-12-28" },
    };
    const line = { kind: "stock_warning", detail: warningSentence(facts), meta: { facts } };
    const said = hu(line.kind, line.detail, line.meta);
    expect(said).toContain("Wait.. what");
    expect(said).toContain("Clay Co.. Ltd");
    expect(said).toMatch(/dec\. 28\.$/);
    expect(sp(lineIn(line, "de-DE"))).toMatch(/28\. Dez\.$/);
  });

  it("a line nobody's catalogue holds is printed as stored", () => {
    for (const l of OTHERS) {
      expect(lineIn({ kind: "note", detail: "A note the owner typed." }, l)).toBe(
        "A note the owner typed.",
      );
    }
  });

  it("no connection line in the catalogue is ambiguous with another", () => {
    const texts = englishPatterns("watchWords.conn").map(([, t]) => t);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe("a rule that held something", () => {
  it("is said in Hungarian, each way it can end, with the owner's words as they typed them", () => {
    for (const blocked of [true, false])
      for (const begun of [true, false]) {
        const line = told("A week of posts", ["Soha TikTok."], blocked, begun);
        const said = hu("held_by_rule", line);
        expect(said).toContain("„Soha TikTok”");
        expect(said).not.toMatch(/your rule|didn't|stopped|waits/);
        expect(ruleHeldIn(line, "hu-HU")).toBe(
          lineIn({ kind: "held_by_rule", detail: line, meta: {} }, "hu-HU"),
        );
        expect(ruleHeldIn(line, "en")).toBe(line);
      }
  });

  it("rules that aren't read yet have their own sentences", () => {
    expect(ruleHeldIn(RULES_UNREAD, "hu-HU")).toContain("nem olvastam el");
    for (const line of [RULES_WAIT_LINE, RULES_BY_HAND_LINE])
      expect(hu("rules_unread", line)).not.toBe(line);
  });

  it("leaves any other sentence as it came", () => {
    expect(ruleHeldIn("the emergency stop is on", "hu-HU")).toBe("the emergency stop is on");
  });
});
