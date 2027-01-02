// A proposal's title in the reader's language: ScaleX's own titles are said
// again, and a person's or a model's stay exactly as written. English is
// held to the code that writes each title, so a changed sentence fails here
// instead of quietly arriving in English.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { calendarSummary } from "../content/calendar";
import { winbackUpside } from "../crm/segment-proposals";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { englishPatterns } from "../i18n/stored";
import { followUpSummary } from "../pipeline/followups";
import { titleIn, proposalIn } from "./title-words";

const OTHERS = LOCALES.filter((l) => l !== "en");
/** Intl writes no-break spaces; the assertions read plain ones. */
const sp = (s: string | null) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
const hu = (summary: string, detail?: unknown) => sp(titleIn({ summary, detail }, "hu-HU"));

/** Every title ScaleX writes, as it is stored, and what a Hungarian owner reads. */
const TITLES: readonly [string, string, string][] = [
  [
    "adRun",
    'Run "Autumn mugs" as a Meta ad: €12.50 a day for 7 days, created paused',
    "„Autumn mugs” futtatása Meta-hirdetésként: napi 12,50 EUR, 7 napon át, szüneteltetve létrehozva",
  ],
  [
    "adLive",
    'Put "Autumn mugs" live on Meta: 4 500 Ft a day for 7 days'.replace(/ (?=500|Ft)/g, "\u00a0"),
    "„Autumn mugs” élesítése a Metán: napi 4 500 Ft, 7 napon át",
  ],
  [
    "adPauseSpent",
    'Pause "Autumn mugs": it spent more than Meta says it brought back over 14 days',
    "„Autumn mugs” szüneteltetése: 14 nap alatt többet költött, mint amennyit a Meta szerint visszahozott",
  ],
  [
    "adPause",
    'Pause "Autumn mugs": return on ad spend 1.12 over 14 days',
    "„Autumn mugs” szüneteltetése: 14 nap hirdetési megtérülése 1,12",
  ],
  [
    "adResume",
    'Resume "Autumn mugs": it returned 3.40 on ad spend over its last 14 active days, then stopped 9 days ago',
    "„Autumn mugs” folytatása: az utolsó 14 aktív napján 3,40 volt a hirdetési megtérülése, majd 9 napja leállt",
  ],
  [
    "adRaise",
    'Raise "Autumn mugs"\'s daily budget by 20%: return on ad spend 4.10 over 14 days',
    "„Autumn mugs” napi keretének emelése 20%-kal: 14 nap hirdetési megtérülése 4,10",
  ],
  [
    "adCut",
    'Cut "Autumn mugs"\'s daily budget by 20%: return on ad spend 0.90 over 14 days',
    "„Autumn mugs” napi keretének csökkentése 20%-kal: 14 nap hirdetési megtérülése 0,90",
  ],
  [
    "bundleShow",
    'Show "Mug" and "Plate" together, both at full price',
    "„Mug” és „Plate” együtt bemutatva, mindkettő teljes áron",
  ],
  [
    "bundleOffer",
    'Offer "Cut" and "Colour" together in one visit, at full price',
    "„Cut” és „Colour” együtt felkínálva egy látogatás során, teljes áron",
  ],
  [
    "editedVideo",
    'Keep the edited video "Autumn mugs" as a draft',
    "A megvágott „Autumn mugs” videó megtartása piszkozatként",
  ],
  [
    "shotList",
    "A shot list for “Mug secrets”: 6 shots from your creative brief, cut for Instagram",
    "Felvételi lista ehhez: „Mug secrets”. 6 felvétel a kreatív terve alapján, erre a csatornára vágva: Instagram",
  ],
  [
    "shotListOffer",
    "A shot list for Blue Mug: 7 shots, filmed by you, cut for TikTok",
    "Felvételi lista ehhez: Blue Mug. 7 felvétel, amelyet Ön forgat le, erre a csatornára vágva: TikTok",
  ],
  [
    "clips",
    'Generate 3 AI video candidates (8 seconds each) for "Autumn": about $3.60 in all; you pick one, because there\'s no footage for it',
    "3 MI-videóváltozat generálása (egyenként 8 másodperc) ehhez: „Autumn”. Összesen nagyjából 3,60 USD; Ön választ egyet, mert nincs hozzá felvétel",
  ],
  [
    "clipsPhoto",
    'Generate 3 AI video candidates (8 seconds each) for "Autumn", starting from your photo "shelf": about $3.60 in all; you pick one, because there\'s no footage for it',
    "3 MI-videóváltozat generálása (egyenként 8 másodperc) ehhez: „Autumn”, az Ön „shelf” fotójából kiindulva. Összesen nagyjából 3,60 USD; Ön választ egyet, mert nincs hozzá felvétel",
  ],
  [
    "genImage",
    'Generate an image for "Autumn" with AI: about $0.04, because there\'s no footage for it',
    "Kép generálása MI-vel ehhez: „Autumn”. Nagyjából 0,04 USD, mert nincs hozzá felvétel",
  ],
  [
    "genClip",
    'Generate a 8-second clip for "Autumn" with AI: about $1.20, because there\'s no footage for it',
    "8 másodperces klip generálása MI-vel ehhez: „Autumn”. Nagyjából 1,20 USD, mert nincs hozzá felvétel",
  ],
  [
    "calendar",
    "A 2-week content calendar: 6 pieces across 1 channel",
    "2 hetes tartalomnaptár: 6 tartalom 1 csatornán",
  ],
  [
    "calendars",
    "A 2-week content calendar: 12 pieces across 2 channels",
    "2 hetes tartalomnaptár: 12 tartalom 2 csatornán",
  ],
  [
    "calendarAhead",
    "Ahead of your busy weeks from 16 Nov: a 2-week content calendar: 6 pieces across 1 channel",
    "A forgalmas hetei előtt (kezdetük: nov. 16.): 2 hetes tartalomnaptár, 6 tartalom 1 csatornán",
  ],
  [
    "calendarsAhead",
    "Ahead of your busy weeks from 16 Nov: a 2-week content calendar: 12 pieces across 2 channels",
    "A forgalmas hetei előtt (kezdetük: nov. 16.): 2 hetes tartalomnaptár, 12 tartalom 2 csatornán",
  ],
  [
    "firstPosts",
    "Your first 3 posts on your new Page, next week",
    "Az első 3 bejegyzése az új oldalán, a jövő héten",
  ],
  [
    "publish",
    'Publish "Autumn mugs" to Instagram on 2026-12-28 at 18:00 (Europe/Budapest)',
    "„Autumn mugs” közzététele itt: Instagram, 2026. dec. 28., 18:00 (Europe/Budapest)",
  ],
  [
    "itemMove",
    "Move “Autumn mugs” from 2026-12-20 to 2026-12-28",
    "„Autumn mugs” áthelyezése másik napra: 2026. dec. 20. helyett 2026. dec. 28.",
  ],
  [
    "itemPlace",
    "Move “Autumn mugs” from no day to 2026-12-28",
    "„Autumn mugs” beütemezése erre a napra: 2026. dec. 28. (eddig nem volt napja)",
  ],
  [
    "itemRename",
    "Rename “Autumn mugs” to “Winter mugs”",
    "„Autumn mugs” átnevezése, az új cím: „Winter mugs”",
  ],
  [
    "trialOpen",
    "Open at 08:00 on Mondays for 4 weeks (a trial)",
    "Nyitás ekkor: 08:00 (hétfő), 4 héten át (próba)",
  ],
  [
    "trialClose",
    "Close at 01:00 after midnight on Fridays, one hour sooner, for 4 weeks (a trial)",
    "Zárás ekkor: 01:00 (éjfél után) (péntek), egy órával korábban, 4 héten át (próba)",
  ],
  [
    "trialBackOpening",
    "Put your opening time on Mondays back to 09:00 on Google: the 4-week trial has ended",
    "A nyitás idejének visszaállítása a Google-on (hétfő): 09:00. A 4 hetes próba véget ért",
  ],
  [
    "trialBackClosing",
    "Put your closing time on Fridays back to midnight on Google: the 4-week trial has ended",
    "A zárás idejének visszaállítása a Google-on (péntek): éjfél. A 4 hetes próba véget ért",
  ],
  [
    "payment",
    "Prepare a payment to Midland Clay for your bank",
    "Fizetés előkészítése az Ön bankjához, kedvezményezett: Midland Clay",
  ],
  [
    "quietDay",
    "Follow up a quiet deal: qualified, 1 day since you last spoke",
    "Elakadt üzlet utókövetése: minősített, 1 napja nem beszéltek",
  ],
  [
    "quietDays",
    "Follow up a quiet deal: proposal sent, 23 days since you last spoke",
    "Elakadt üzlet utókövetése: ajánlat elküldve, 23 napja nem beszéltek",
  ],
  [
    "quietAddedDay",
    "Follow up a quiet deal: lead, 1 day since you added it, with no word recorded",
    "Elakadt üzlet utókövetése: érdeklődő, 1 napja vette fel, és azóta nincs rögzített kapcsolatfelvétel",
  ],
  [
    "quietAddedDays",
    "Follow up a quiet deal: lead, 15 days since you added it, with no word recorded",
    "Elakadt üzlet utókövetése: érdeklődő, 15 napja vette fel, és azóta nincs rögzített kapcsolatfelvétel",
  ],
  [
    "website",
    "Give the business a website: one page drafted from your answers",
    "Weboldal a vállalkozásnak: egy oldal, amelyet a válaszaiból fogalmazok meg",
  ],
  [
    "pageSetup",
    "Set up a Facebook Page and Instagram for the business",
    "Facebook-oldal és Instagram létrehozása a vállalkozásnak",
  ],
  [
    "tiktokSetup",
    "Set up a TikTok account for the business",
    "TikTok-fiók létrehozása a vállalkozásnak",
  ],
  [
    "margin",
    "Review your prices and costs: your operating margin is 6.4 points under similar businesses'",
    "Az árak és a költségek áttekintése: a működési árrése 6,4 ponttal elmarad a hasonló vállalkozásokétól",
  ],
  [
    "poCancel",
    "Email Midland Clay to cancel purchase order PO-0007, sent on 2026-12-20",
    "PO-0007 számú megrendelés lemondása e-mailben, címzett: Midland Clay (elküldve: 2026. dec. 20.)",
  ],
  [
    "poReplace",
    "Email Midland Clay to cancel purchase order PO-0007, sent on 2026-12-20, to be replaced by a new order",
    "PO-0007 számú megrendelés lemondása e-mailben, címzett: Midland Clay (elküldve: 2026. dec. 20.). Helyette új megrendelés következik",
  ],
  [
    "poCancelUnnamed",
    "Email Your supplier to cancel purchase order PO-0007, sent on 2026-12-20",
    "PO-0007 számú megrendelés lemondása e-mailben az Ön beszállítójánál (elküldve: 2026. dec. 20.)",
  ],
  [
    "poReplaceUnnamed",
    "Email Your supplier to cancel purchase order PO-0007, sent on 2026-12-20, to be replaced by a new order",
    "PO-0007 számú megrendelés lemondása e-mailben az Ön beszállítójánál (elküldve: 2026. dec. 20.). Helyette új megrendelés következik",
  ],
  [
    "poSendUnnamed",
    "Email purchase order PO-0007 to Your supplier: 40 × Blue Mug, prices to be confirmed by the supplier",
    "PO-0007 számú megrendelés elküldése e-mailben az Ön beszállítójának. 40 × Blue Mug, az árakat a beszállító erősíti meg",
  ],
  [
    "poSend",
    "Email purchase order PO-0007 to Midland Clay: 3 items, €1,240.00 at the prices on file for 2 lines, 1 line to be priced by the supplier",
    "PO-0007 számú megrendelés elküldése e-mailben, címzett: Midland Clay. 3 termék, 1240,00 EUR a nyilvántartott árakon (2 tétel), a beszállító árazza be: 1 tétel",
  ],
  ["answerComment", "Answer a comment on Instagram", "Válasz egy hozzászólásra itt: Instagram"],
  ["answerMessage", "Answer a message on Facebook", "Válasz egy üzenetre itt: Facebook"],
  ["hideComment", "Hide a comment on TikTok", "Egy hozzászólás elrejtése itt: TikTok"],
  [
    "showComment",
    "Show a comment on Instagram again",
    "Egy hozzászólás újbóli megjelenítése itt: Instagram",
  ],
  [
    "replyStars",
    "Post your reply to a 2-star review on Google",
    "Az Ön válaszának közzététele egy 2 csillagos Google-értékelésre",
  ],
  [
    "reply",
    "Post your reply to a review on Google",
    "Az Ön válaszának közzététele egy Google-értékelésre",
  ],
  [
    "featureVideo",
    'Feature "Blue Mug" in a short video on TikTok',
    "„Blue Mug” bemutatása egy rövid videóban, itt: TikTok",
  ],
  [
    "featurePost",
    'Feature "Blue Mug" in a post on Instagram',
    "„Blue Mug” bemutatása egy bejegyzésben, itt: Instagram",
  ],
  [
    "pair",
    'Pair "Blue Mug" with a best seller, both at full price',
    "„Blue Mug” párosítása egy sikertermékkel, mindkettő teljes áron",
  ],
  ["markdown", 'Mark "Blue Mug" down by 20%', "„Blue Mug” leárazása 20%-kal"],
  [
    "sellOff",
    'Sell off "Blue Mug" or send it back to the supplier: advice only',
    "„Blue Mug” kiárusítása vagy visszaküldése a beszállítónak: csak tanács",
  ],
  [
    "emailAbout",
    'Email customers who said yes about "Blue Mug"',
    "E-mail a hozzájáruló ügyfeleknek erről: „Blue Mug”",
  ],
  [
    "emailOne",
    "Email 1 customer who said yes about Blue Mug",
    "E-mail 1 hozzájáruló ügyfélnek erről: Blue Mug",
  ],
  [
    "emailMany",
    "Email 12 customers who said yes about Blue Mug",
    "E-mail 12 hozzájáruló ügyfélnek erről: Blue Mug",
  ],
  [
    "reorderFrom",
    "Reorder 40 × Blue Mug from Midland Clay: a note for you, not an order",
    "Utánrendelés: 40 × Blue Mug, beszállító: Midland Clay. Emlékeztető Önnek, nem megrendelés",
  ],
  [
    "reorder",
    "Reorder 40 × Blue Mug: a note for you, not an order",
    "Utánrendelés: 40 × Blue Mug. Emlékeztető Önnek, nem megrendelés",
  ],
  [
    "investigate",
    "Investigate: Revenue (EUR) is back within its usual range as of 2026-12-21.",
    "Utánajárás: Árbevétel (EUR) 2026. dec. 21. óta ismét a szokásos tartományán belül van.",
  ],
];

/** What a proposal keeps beside its title, for the titles read with it. */
const DETAILS: Readonly<Record<string, unknown>> = {
  reorderFrom: { note_only: true, stock: { name: "Blue Mug" } },
};

describe("a title ScaleX wrote is said in the reader's language", () => {
  it.each(TITLES)("%s, in Hungarian", (key, stored, said) => {
    expect(hu(stored, DETAILS[key])).toBe(said);
  });

  it("covers every title in the catalogue, and none stays in English in any language", () => {
    expect(new Set(TITLES.map(([k]) => k))).toEqual(new Set(Object.keys(en.queueWords.title)));
    for (const [key, stored] of TITLES) {
      expect(titleIn({ summary: stored }, "en"), key).toBe(stored);
      for (const l of OTHERS) {
        const said = titleIn({ summary: stored, detail: DETAILS[key] }, l)!;
        expect(said, `${l} ${key}`).not.toBe(stored);
        expect(said, `${l} ${key}`).not.toMatch(/queueWords|undefined|NaN|\{/);
        // A date that ends in a full stop doesn't double the sentence's own.
        expect(said, `${l} ${key}`).not.toMatch(/\.\./);
        // The names in the title stay as they are; the words around them don't.
        expect(said, `${l} ${key}`).not.toMatch(
          /\b(the|your|you|with|from|over|says|both|items?|lines?|weeks?|days?|since|back)\b/i,
        );
      }
    }
  });

  it("says a customer email's title from the module's own words", () => {
    const said = hu("Win back 3 lapsed customers who said yes to email");
    expect(said).toBe(
      sp(trFor("hu-HU", "customersWords")("campaign.summary.winback", { count: 3, n: "3" })),
    );
  });

  it("says how a win-back was worded once in today's words, in English too", () => {
    const once = { summary: "Win back 1 lapsed customer who said yes to email" };
    expect(titleIn(once, "en")).toBe(
      "Win back 1 customer who stopped buying and said yes to email",
    );
    expect(sp(titleIn(once, "hu-HU")!)).toBe(
      sp(trFor("hu-HU", "customersWords")("campaign.summary.winback", { count: 1, n: "1" })),
    );
  });

  it("says a website change's title, the site's own words as they are", () => {
    expect(hu("On shop.example: “Free delivery” → “Free delivery over €50”")).toBe(
      "Oldal: shop.example, „Free delivery” → „Free delivery over €50”",
    );
  });

  it("lists the names of a stock email when the proposal keeps them", () => {
    const summary = "Email 12 customers who said yes about Salt and Pepper Set and Blue Mug";
    const stock = [{ name: "Salt and Pepper Set" }, { name: "Blue Mug" }];
    expect(hu(summary, { stock })).toBe(
      "E-mail 12 hozzájáruló ügyfélnek erről: Salt and Pepper Set és Blue Mug",
    );
    // Not kept: the names are not guessed apart.
    expect(hu(summary)).toContain("Salt and Pepper Set and Blue Mug");
  });

  it("a reorder note's item may have “from” in its name: no supplier is made of it", () => {
    const note = (from: string) =>
      `Reorder 40 × Honey from Tihany${from}: a note for you, not an order`;
    const detail = { note_only: true, stock: { name: "Honey from Tihany" } };
    expect(hu(note(""), detail)).toBe(
      "Utánrendelés: 40 × Honey from Tihany. Emlékeztető Önnek, nem megrendelés",
    );
    expect(hu(note(" from Midland Clay"), detail)).toBe(
      "Utánrendelés: 40 × Honey from Tihany, beszállító: Midland Clay. Emlékeztető Önnek, nem megrendelés",
    );
    // A supplier with no name on file adds nothing to the note.
    expect(hu(note(" from Your supplier"), detail)).toBe(
      "Utánrendelés: 40 × Honey from Tihany. Emlékeztető Önnek, nem megrendelés",
    );
    // The item's name isn't kept, or isn't the title's: where to split is not guessed.
    for (const d of [undefined, { stock: {} }, { stock: { name: "Salt" } }]) {
      for (const l of OTHERS) {
        expect(titleIn({ summary: note(""), detail: d }, l)).toBe(note(""));
      }
    }
  });

  it("a calendar item's new day or name is said from what its writer writes", () => {
    const move = { op: "reschedule", from: "2026-12-20", to: "2026-12-28" } as const;
    expect(hu(calendarSummary("Autumn mugs", move))).toBe(
      "„Autumn mugs” áthelyezése másik napra: 2026. dec. 20. helyett 2026. dec. 28.",
    );
    expect(hu(calendarSummary("Autumn mugs", { ...move, from: null }))).toBe(
      "„Autumn mugs” beütemezése erre a napra: 2026. dec. 28. (eddig nem volt napja)",
    );
    const rename = { op: "retitle", from: "Autumn mugs", to: "Winter mugs" } as const;
    expect(hu(calendarSummary("Autumn mugs", rename))).toBe(
      "„Autumn mugs” átnevezése, az új cím: „Winter mugs”",
    );
  });

  it("a rename too long for a title is read from the whole request; an unclear one stays", () => {
    const long = `Rename “${"Autumn mugs ".repeat(8).trim()}” to “Winter mugs for everyone at home”`;
    const stored = `${long.slice(0, 117)}…`;
    expect(hu(stored, { requested_change: long })).toContain("„Winter mugs for everyone at home”");
    expect(hu(stored, { requested_change: "Something else" })).toBe(stored);
    expect(hu(stored)).toBe(stored);
    // A person's own request is shown whole in every language, English too.
    const own = `Please write to everyone who bought a mug last year and ${"offer them a set ".repeat(5)}now`;
    const cut = { summary: `${own.slice(0, 117)}…`, detail: { requested_change: own } };
    expect([titleIn(cut, "en"), titleIn(cut, "hu-HU")]).toEqual([own, own]);
    expect(titleIn({ ...cut, detail: {} }, "en")).toBe(cut.summary);
    // The new name could start at either "to".
    const unclear = "Rename “From “A” to “B”” to “C”";
    expect(hu(unclear)).toBe(unclear);
    expect(
      hu(unclear, { calendar_edit: { op: "retitle", from: "From “A” to “B”", to: "C" } }),
    ).toBe("„From “A” to “B”” átnevezése, az új cím: „C”");
  });

  it("two full stops inside a name stay as they are", () => {
    expect(hu('Pause "Wait.. what": return on ad spend 1.10 over 14 days')).toBe(
      "„Wait.. what” szüneteltetése: 14 nap hirdetési megtérülése 1,10",
    );
  });

  it("a purchase order's items may hold a comma, and its prices may be open", () => {
    expect(
      hu(
        "Email purchase order PO-1 to Midland Clay: 40 × Mug, blue, prices to be confirmed by the supplier",
      ),
    ).toBe(
      "PO-1 számú megrendelés elküldése e-mailben, címzett: Midland Clay. 40 × Mug, blue, az árakat a beszállító erősíti meg",
    );
  });
});

describe("anything else stays as written", () => {
  it.each([
    "Raise the cut price to €42",
    "Take a deposit on first bookings",
    "Pause the weakest ad",
    "Investigate: a thing a person noticed",
    'Pause "Autumn mugs" for a while',
  ])("%s", (summary) => {
    for (const l of OTHERS) expect(titleIn({ summary }, l)).toBe(summary);
  });

  it("no title is null, and never made up", () => {
    for (const l of LOCALES) {
      expect(titleIn(null, l)).toBeNull();
      expect(titleIn({ summary: "  " }, l)).toBeNull();
      expect(titleIn({ summary: 7 }, l)).toBeNull();
    }
  });
});

/* ── English is the writers' own ── */

/** Titles written as one template in one file: the catalogue's English, found there word for word. */
const WRITTEN_IN: Readonly<Record<string, readonly string[]>> = {
  "lib/ads/adcreate.ts": ["adRun", "adLive"],
  "lib/ads/proposals.ts": ["adPauseSpent", "adPause", "adResume", "adRaise", "adCut"],
  "lib/bundles/propose.ts": ["bundleShow", "bundleOffer"],
  "lib/clips/finish.ts": ["editedVideo"],
  "lib/content/brief.ts": ["shotList"],
  "lib/content/plan.ts": ["firstPosts"],
  "lib/content/publish.ts": ["publish"],
  "lib/hours/trials.ts": ["trialOpen", "trialClose"],
  "lib/payments/store.ts": ["payment"],
  "lib/presence/propose.ts": ["website", "pageSetup", "tiktokSetup"],
  "lib/stock/propose.ts": ["pair", "markdown", "sellOff", "emailAbout"],
  "lib/proposals/generate.ts": ["investigate"],
  "lib/support-desk/social-send.ts": [
    "answerComment",
    "answerMessage",
    "hideComment",
    "showComment",
  ],
};

describe("the catalogue's English is what the code writes", () => {
  const patterns = new Map(englishPatterns("queueWords.title").map(([k, text]) => [k, text]));
  it.each(Object.entries(WRITTEN_IN))("%s", (file, keys) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    for (const key of keys) {
      const text = patterns.get(key)!.replace(/''/g, "'");
      const re = text
        .split(/\{\w+\}/)
        .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\$\\{[^`]+?\\}");
      expect(source, key).toMatch(new RegExp(`["\`]${re}["\`]`));
    }
  });

  it("no writer of proposals is left out", () => {
    // Every file that creates one: its titles are in TITLES or said by their
    // own module's words above, or are a person's or a model's, kept as written.
    const known = [
      ...Object.keys(WRITTEN_IN),
      "lib/assistant/changes.ts", // itemMove, itemPlace, itemRename
      "lib/content/candidates.ts", // clips, clipsPhoto
      "lib/content/generation.ts", // genImage, genClip
      "lib/content/shotlist.ts", // shotListOffer
      "lib/crm/knowledge.ts", // supportWords
      "lib/crm/segment-proposals.ts", // customersWords
      "lib/crm/today-send.ts", // the day's list: campaign.today.*
      "lib/pipeline/followups.ts", // quiet*
      "lib/proposals/margin-review.ts", // margin
      "lib/purchasing/cancel.ts", // poCancel, poReplace
      "lib/purchasing/propose.ts", // poSend
      "lib/review-desk/post.ts", // reply, replyStars
      "lib/site/changes.ts", // siteWords
      "lib/stock/reorder.ts", // reorder, reorderFrom
      "lib/care/review.ts", // a model's
      "lib/chat/service.ts", // the owner's own request
      "lib/assistant/proposal.ts", // passes on what it is given
      "lib/proposals/service.ts", // passes on what it is given
      "lib/content/readback-fixture.ts", // test data
      "lib/clips/test-business.ts", // test data
      "lib/content/posting-service-fixture.ts", // test data
    ];
    const lib = join(process.cwd(), "lib");
    const writers = readdirSync(lib, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .filter((f) =>
        /\b(createProposal|createOnce|proposeFromChat)\(/.test(readFileSync(join(lib, f), "utf8")),
      )
      .map((f) => `lib/${f.replace(/\\/g, "/")}`);
    expect(writers.filter((f) => !known.includes(f))).toEqual([]);
  });

  it("a quiet deal's title, from its own writer", () => {
    const age = { days_quiet: 23, quiet_from: "last_contact" } as Parameters<
      typeof followUpSummary
    >[1];
    const stored = followUpSummary("proposal_sent", age);
    expect(hu(stored)).toBe("Elakadt üzlet utókövetése: ajánlat elküldve, 23 napja nem beszéltek");
    const added = followUpSummary("lead", { ...age, quiet_from: "added" } as typeof age);
    expect(titleIn({ summary: added }, "de-DE")).not.toBe(added);
  });
});

describe("a proposal as a screen reads it", () => {
  const ours = {
    id: "p1",
    action: {
      kind: "ad",
      summary: 'Pause "Autumn mugs": it spent more than Meta says it brought back over 14 days',
      detail: { a: 1 },
    },
  };

  it("says ScaleX's title in the reader's language and leaves the rest, and the stored row, alone", () => {
    const before = structuredClone(ours);
    const read = proposalIn(ours, "hu-HU");
    expect(sp(read.action.summary)).toContain("szüneteltetése");
    expect(read).toEqual({ ...ours, action: { ...ours.action, summary: read.action.summary } });
    expect(ours).toEqual(before);
  });

  it("does not touch a title a person wrote", () => {
    const theirs = { id: "p2", action: { summary: "Ring the kiln man about Tuesday" } };
    for (const l of LOCALES) expect(proposalIn(theirs, l)).toEqual(theirs);
  });

  it("titles a website change by its page, and keeps the page's own words in its detail", () => {
    for (const [find, replace] of [
      ["0045", "12900"],
      ["2026-12-24", "2026-12-31"],
    ] as const) {
      const summary = `On x.example: “${find}” → “${replace}”`;
      const detail = { url: "https://x.example", find, replace };
      for (const l of ["en", ...OTHERS] as const) {
        const read = proposalIn({ module: "site", action: { summary, detail } }, l);
        expect(read.action.summary, l).not.toContain(find);
        expect(read.action.summary, l).not.toContain(summary);
        expect(read.action.detail, l).toEqual(detail);
      }
    }
  });

  it("says a win-back's outcomes in the reader's language, the way it was worded before too", () => {
    const outcomes = (base: string, upside: string) => ({
      module: "crm",
      action: { summary: "Win back 3 lapsed customers who said yes to email" },
      scenario: { base_case: { statement: base }, upside_case: { statement: upside } },
    });
    const base = "Some of them come back; the readback counts the orders that follow.";
    const earlier = "A lapsed customer is cheaper to win back than a stranger is to win.";
    for (const upside of [
      earlier,
      winbackUpside(1),
      winbackUpside(1_200),
      winbackUpside(null),
      winbackUpside(0),
    ]) {
      const stored = outcomes(base, upside);
      expect(proposalIn(stored, "en").scenario).toEqual(stored.scenario);
      for (const l of OTHERS) {
        const said = proposalIn(stored, l).scenario;
        expect(said.base_case.statement, l).not.toBe(base);
        expect(said.upside_case.statement, `${l} ${upside}`).not.toBe(upside);
      }
    }
    expect(
      sp(proposalIn(outcomes(base, winbackUpside(12)), "hu-HU").scenario.upside_case.statement),
    ).toBe("Újra vásárolni kezdenek. Az adatai szerint eddig 12 rendelés érkezett tőlük.");
    // Words of anyone else's stay as they are, and no new proposal says the old sentence.
    const theirs = outcomes("They will love it", "Best month yet");
    expect(proposalIn(theirs, "hu-HU").scenario).toEqual(theirs.scenario);
    expect(readFileSync(join("lib", "crm", "segment-proposals.ts"), "utf8")).not.toContain(earlier);
  });

  it("says a website change's own sentences too, and leaves another module's as written", () => {
    const change = {
      module: "site",
      action: {
        summary: "Dishwasher line",
        detail: {
          url: "https://x.example",
          rationale:
            "Approving queues the change; applying goes through the engine with the page's previous state stored forever, one click from restored.",
        },
      },
      scenario: {
        base_case: { statement: "The page says the new thing; nothing else about it changes." },
        assumptions: [
          { statement: "Baseline load 240ms at proposal time: the auto-rollback reference" },
          { statement: "My own note" },
        ],
        breakeven_condition: "no spend: one line of copy",
      },
      reversibility: {
        level: "easy",
        if_you_change_your_mind:
          "One click: the page's previous state is stored permanently, not for a window.",
      },
    };
    const read = proposalIn(change, "hu-HU");
    // A title the owner wrote stays the owner's.
    expect(read.action.summary).toBe("Dishwasher line");
    expect(read.action.detail.url).toBe("https://x.example");
    expect(read.action.detail.rationale).toContain("A jóváhagyás");
    expect(read.scenario.base_case.statement).toContain("Az oldalon az új szöveg jelenik meg");
    expect(read.scenario.assumptions[0]!.statement).toContain("240 ms");
    expect(read.scenario.assumptions[1]!.statement).toBe("My own note");
    expect(read.scenario.breakeven_condition).toContain("Nincs költség");
    expect(read.reversibility.level).toBe("easy");
    expect(read.reversibility.if_you_change_your_mind).toContain(
      "Egy kattintással bármikor visszaáll",
    );
    const other = { ...change, module: "diagnosis" };
    expect(proposalIn(other, "hu-HU").scenario).toEqual(change.scenario);
  });
});
