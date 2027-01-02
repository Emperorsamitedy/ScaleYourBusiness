// Who an ad is shown to, and what kind of ad it is — P3-54 (Session K). Pure:
// no database, no network. The proposal builder (lib/ads/adcreate.ts) shapes
// an ad from these tables, and the executor (lib/execution/providers/meta.ts)
// checks the same tables again before anything is sent, so the two can never
// disagree about what an ad may target.
//
// The choices, each conservative on purpose and recorded in TASKS-PHASE3:
//
//   location   the owner's country, or a radius only when real coordinates
//              are given (a brief's "Budapest" is not a place on a map yet)
//   age        18–65+ unless the owner says narrower; never under 18
//   interests  left broad: the owner's words are shown, never sent — Meta
//              finds the people, and nothing narrows an audience on a guess
//   placements Facebook feed and Instagram feed (and Reels for a video),
//              named, rather than Meta's automatic placements
//   automation Advantage+ audience OFF, so the age band and place SYB shows
//              the owner are the ones Meta uses
//
// SPECIAL AD CATEGORIES — no bypass. Housing, employment and credit ads are
// legal to run, with Meta's restricted targeting: no age band, no narrow
// radius, nothing detailed. SYB sets the category and that targeting. Social
// issues, elections and politics need Meta's own authorisation and a "paid
// for by" disclaimer, and gambling needs Meta's written permission: SYB
// refuses those outright rather than half-run them. Which business falls in
// which category is data (rule 4), read from the profile and the item.

import type { Kind } from "../core/own-words";

export const SPECIAL_AD_CATEGORIES = [
  "HOUSING",
  "EMPLOYMENT",
  "FINANCIAL_PRODUCTS_SERVICES",
  "ISSUES_ELECTIONS_POLITICS",
  "ONLINE_GAMBLING_AND_GAMING",
] as const;
export type SpecialAdCategory = (typeof SPECIAL_AD_CATEGORIES)[number];

/** What SYB does with each category: set it with Meta's restricted targeting, or refuse the ad. */
export const SPECIAL_CATEGORY_HANDLING: Readonly<Record<SpecialAdCategory, "restrict" | "refuse">> =
  {
    HOUSING: "restrict",
    EMPLOYMENT: "restrict",
    FINANCIAL_PRODUCTS_SERVICES: "restrict",
    ISSUES_ELECTIONS_POLITICS: "refuse",
    ONLINE_GAMBLING_AND_GAMING: "refuse",
  };

export const SPECIAL_CATEGORY_WORD: Readonly<Record<SpecialAdCategory, string>> = {
  HOUSING: "housing",
  EMPLOYMENT: "employment",
  FINANCIAL_PRODUCTS_SERVICES: "credit and financial products",
  ISSUES_ELECTIONS_POLITICS: "social issues, elections or politics",
  ONLINE_GAMBLING_AND_GAMING: "gambling",
};

/** business_type vocabulary value → the category every ad of that business falls in. */
export const BUSINESS_TYPE_CATEGORY: Readonly<Partial<Record<string, SpecialAdCategory>>> = {
  real_estate: "HOUSING",
};

/**
 * Words that put an ad in a category, read in the owner's answer to 11.3
 * (advertising restrictions) and in the item's own caption. Broad on purpose:
 * a false match restricts the targeting or refuses the ad, both safe; a
 * missed one would run a regulated ad with targeting Meta forbids.
 */
export const CATEGORY_WORDS: readonly { category: SpecialAdCategory; pattern: RegExp }[] = [
  {
    category: "HOUSING",
    pattern:
      /\b(housing|real estate|estate agen\w*|letting agen\w*|lettings|flat to rent|for rent)\b/i,
  },
  {
    category: "EMPLOYMENT",
    pattern:
      /\b(we'?re hiring|now hiring|hiring|job openings?|vacanc(y|ies)|recruit\w*|apply now to join)\b/i,
  },
  {
    category: "FINANCIAL_PRODUCTS_SERVICES",
    pattern:
      /\b(credit|loans?|lending|mortgages?|financing|finance options?|insurance|pay later|instal?lments?)\b/i,
  },
  {
    category: "ISSUES_ELECTIONS_POLITICS",
    pattern: /\b(politic\w*|elections?|ballot|referendum|vote for|candidate)\b/i,
  },
  {
    category: "ONLINE_GAMBLING_AND_GAMING",
    pattern: /\b(gambl\w*|betting|casino|lottery|poker|sportsbook)\b/i,
  },
];

/**
 * The same for what the owner wrote when asked what kind of business it is and
 * what it sells, in the app's other six languages. Kept apart from the words
 * above: these name a trade, and are read in those two answers only. Many are
 * the end of a longer word that is the same trade (Kleinkredit,
 * lakásbiztosítás), so a word start isn't asked for; what only looks like one
 * is taken out first (NOT_A_TRADE).
 */
export const TRADE_WORDS: readonly { category: SpecialAdCategory; pattern: RegExp }[] = [
  {
    category: "HOUSING",
    pattern:
      /ingatlan|albérlet|lakáskiadás|immobili|makler|wohnungsvermiet|vermietung von wohnung|inmobiliari|alquiler de (?:pisos|viviendas|casas)|agence immobili|location d['’]appartements?|недвижим|риелтор|риэлтор|аренд\p{L}* (?:квартир|жиль)|房产|房屋(?:出租|租赁|买卖|销售|出售|中介|经纪|代理|管理)|(?:出租|租赁|买卖|出售|销售)房屋|租房|中介房|(?<!\p{L})landlord|(?<!\p{L})(?:rent|let)(?:s|ting|ing)?\s+(?:out\s+)?(?:\p{L}+\s+){0,2}(?:flats?|apartments?|houses?|homes?|rooms?|propert(?:y|ies)|studios?)(?!\p{L})|(?<!\p{L})(?:flats?|apartments?|houses?|homes?|rooms?|property)\s+(?:rentals?|lettings?|leasing|(?:to|for)\s+(?:rent|let))|leasing\s+(?:of\s+)?(?:flats|apartments|homes)|(?<!\p{L})(?:\p{L}*lakás|ház|szob|apartman|garzon)\p{L}*[^.;,]{0,30}(?:kiad|ki\s?ad|ad(?:ok|unk|ja|ás\p{L}*|nak)?\s+ki|bérbe|bérlet|bérel)|(?:kiad|bérbe)\p{L}*\s+(?:\p{L}+\s+)?(?:lakás|ház(?!hoz)|szob|apartman|garzon)|(?<!\p{L})(?:vermieter|hausverwaltung)|(?:miet|ferien)wohnung|zimmervermiet|(?:wohnung|häuser|zimmer|apartment)\p{L}*[^.;,]{0,20}(?:vermiet|zu\s+vermieten|zur\s+miete)|vermiet\p{L}*\s+(?:\p{L}+\s+)?(?:wohnung|häuser|zimmer|apartment)|alquil\p{L}*\s+(?:de\s+)?(?:mis\s+|nuestros\s+)?(?:pisos?|apartamentos?|viviendas?|casas?|habitaci|departamentos?)|(?:pisos?|apartamentos?|casas?|habitaciones)\s+en\s+alquiler|(?<!\p{L})bailleur|(?:location|lou(?:er?|ons|e))\s+(?:de\s+|d['’]|des\s+|mes\s+|nos\s+)?(?:appartement|maison|logement|chambre|studio)|сда\p{L}*\s+(?:в\s+аренду\s+)?(?:\p{L}+\s+)?(?:квартир|комнат|жиль|дом(?:а|ов)?(?!\p{L}))|(?:квартир|комнат|жиль)\p{L}*\s+(?:в\s+аренду|посуточно|внаём)|房东|出租(?:公寓|套房|房)|(?:公寓|套房|房间|房子)出租/iu,
  },
  {
    category: "EMPLOYMENT",
    pattern:
      /staffing|employment agenc|temp agenc|headhunt|munkaerő|fejvadász|munkaközvetít|personalvermitt|zeitarbeit|arbeitsvermitt|agencia de empleo|selección de personal|trabajo temporal|recrutement|intérim|подбор\p{L}* персонал|кадров\p{L}* агент|рекрут|招聘|猎头|人力资源|temping|temporary staff|(?<!\p{L})staff agenc|labou?r hire|job (?:board|agency|centre|center)|állásközvetít|diákszövetkezet|iskolaszövetkezet|diákmunka|toborz|személyzeti|állásportál|leiharbeit|arbeitnehmerüberlass|(?:personal|mitarbeiter)(?:überlass|dienstleist|leasing|verleih)|(?:stellen|job)(?:vermitt|börse|portal)|reclutamiento|reclutador|agencias? de colocaci[oó]n|bolsas? de (?:trabajo|empleo)|cesión de trabajadores|(?<!\p{L})ETT(?!\p{L})|agences? de placement|placement de personnel|chasseurs? de têtes|mise à disposition de personnel|portage salarial|аутстафф|аутсорсинг\p{L}* персонал|трудоустройств|ваканси|(?:аренда|лизинг|предоставление) персонала|劳务|人才(?:中介|派遣|服务|市场)|职业(?:中介|介绍)|(?:bér|vendég)?(?:munkás|dolgozó|munkavállaló|személyzet|ember|kezelő|szerelő|könyvelő|gépész|takarító|ápoló|diák)\p{L}{0,4}[\s-]*kölcsönz/iu,
  },
  {
    category: "FINANCIAL_PRODUCTS_SERVICES",
    pattern:
      /pawn ?(?:shop|brok)|hitel(?!es)|kölcsön|biztosítás|zálogház|kredit|darlehen|versicherung|pfandhaus|préstamo|hipotec|seguros|crédito|prêts?(?!\p{L}|-)|crédit|assurance|courtier en|кредит|займ|ипотек|страхов|ломбард|贷款|保险|信贷|典当|payday|money[ -]?lend|(?<!\p{L})lenders?(?!\p{L})|debt collect|cash advance|lízing|finanszíroz|pénzváltó|uzsora|faktor[áa]l|követeléskezel|finanzierung|inkasso|geldverleih|leasing|(?<!\p{L})financier[ao]s?(?!\p{L})|financiación|casas? de empeño|prestamista|financement|crédit-bail|prêteur|лизинг|микрофинанс|в долг|коллектор|融资|放贷|借贷|小贷/iu,
  },
  {
    category: "ISSUES_ELECTIONS_POLITICS",
    pattern:
      /politik|választási|wahlkampf|campaña electoral|polític|campagne électorale|politique|политич|избирательн|政治|竞选/iu,
  },
  {
    category: "ONLINE_GAMBLING_AND_GAMING",
    pattern:
      /szerencsejáték|fogadóiroda|kaszinó|glücksspiel|wettbüro|sportwetten|spielhalle|kasino|apuestas|paris sportifs|jeux d['’]argent|казино|букмекер|азартн|赌场|博彩|彩票/iu,
  },
];

/**
 * What those words are also part of and isn't the trade: read as if it weren't
 * there, so a real one beside it still counts ("plats prêts à emporter, prêt
 * immobilier"). A "prêt à" is ready for something unless a loan's own words
 * follow; "seguros" straight after another plural is the adjective, unless
 * that word is who sells it or how ("ofrecemos seguros").
 */
const NOT_A_TRADE: readonly RegExp[] = [
  /(?:akkredit|accr[eé]dit|аккредит(?!ив))\p{L}*/giu,
  /(?<!\p{L})(?:ap)?prêts?\s+à\s+(?!(?:taux|la consommation|court|moyen|long|usage)(?!\p{L}))|(?<!\p{L})apprêts?(?!\p{L})/giu,
  /(?:minőség|rendezvény|esemény)biztosítás\p{L}*|(?:quality|qa) assurance|assurance[- ]qualité/giu,
  /(?<!\p{L})(?!(?:los|nos|sus|mis|tus|[nv]uestros|unos|algunos|otros|varios|todos|muchos|nuevos|mejores|asesores|agentes|corredores|mediadores|gestores|\p{L}*[aei]mos)\s)\p{L}+s\s+(?:(?:más|muy)\s+)?seguros(?!\p{L})/giu,
  // Hiring one of these things out ("kerékpárkölcsönző", "prêt de vélos") is no loan.
  /(?<!\p{L})prêts?\s+(?:de\s+|d['’])(?:vélos?|trottinettes?|skis?|livres?|jouets?|jeux|outils?|costumes?|déguisements?|robes?|instruments?|vaisselle)(?!\p{L})/giu,
  /(?<!\p{L})préstamos?\s+de\s+(?:bicicletas?|bicis?|patines|patinetes?|esquís?|libros?|juguetes?|juegos?|herramientas?|disfraces|trajes?|vestidos?|instrumentos?)(?!\p{L})/giu,
  // A room for an afternoon is no home.
  /(?<!\p{L})(?:party|meeting|conference|function|event|rehearsal|practice|treatment|therapy|studio|class|seminar)[\s-]+rooms?(?!\p{L})/giu,
  // Leasing is taken to be of money unless it names one of these things; a car's is mostly finance.
  /(?<!\p{L})(?:bikes?|bicycles?|tools?|machinery|machines?|equipment|furniture|printers?|copiers?|plants?|instruments?|forklifts?|coffee\s+machines?)[\s-]+leasing(?!\p{L})|(?<!\p{L})leasing\s+(?:of\s+)?(?:bikes?|bicycles?|tools?|machinery|machines|equipment|furniture|printers|plants|instruments)(?!\p{L})/giu,
  /(?<!\p{L})(?:fahrrad|e-?bike|dienstrad|maschinen|geräte|werkzeug|möbel|drucker|kaffeemaschinen)-?leasing(?!\p{L})|(?<!\p{L})leasing\s+(?:von|de|d['’])\s*(?:fahrrädern|maschinen|geräten|möbeln|bicicletas|maquinaria|herramientas|muebles|vélos|machines|outils|meubles)(?!\p{L})/giu,
  /(?<!\p{L})(?:kerékpár|bicikli|gép|szerszám|bútor|nyomtató|kávégép)[\s-]?lízing\p{L}*|(?<!\p{L})лизинг\s+(?:велосипедов|оборудования|инструмент(?:а|ов)|мебели|станков)(?!\p{L})/giu,
  /immobili[sz](?!i[èe]r)\p{L}*/giu,
  /(?:ingatlan|immobilien)\p{L}{0,4}[\s-]*(?:takarít|karbantart|felújít|javít|reinigung|renovierung)\p{L}*/giu,
];
/** The same in Hungarian, where hire and lending are one word: only these things are hired out, and any other keeps the category. */
const THING_HIRED =
  /(?<!\p{L})(?:munka|kis|nagy|kerti|barkács|elektromos|gyerek|baba)?(?:kerékpár|bicikli|bringa|roller|robogó|motor|quad|szerszám|gép|jelmez|ruha|öltöny|kosztüm|szmoking|(?:személy|lakó|teher)?autó|személygépkocsi|gépkocsi|kocsi|kisbusz|busz|jármű|utánfutó|traktor|hajó|csónak|kajak|kenu|vitorlás|könyv|síléc|sí|snowboard|korcsolya|szánkó|sátor|játék|társasjáték|hangszer|gitár|eszköz|sporteszköz|sportszer|kamera|fényképezőgép|drón|film|bútor|szék|asztal|edény|babakocsi|létra|dekoráció)(?:(?:[aeoö]?k)?[\s-]+|)kölcsönz(?:ő|és)\p{L}*/giu;
/** Beside any of these it may be money, people or homes that are lent. */
const NO_MERE_THING =
  /munkaerő|személyzet|személyi|hitel|zálog|uzsora|pénz|érték(?!es[íi]t)|ingatlan|lakás|finansz|ember|dolgozó|munkás/iu;
/** The same beside a French or Spanish loan of things. */
const OF_MONEY = /dinero|efectivo|(?<!\p{L})argent(?!\p{L})/iu;
const asATrade = (words: string): string =>
  NOT_A_TRADE.reduce(
    (w, other) =>
      OF_MONEY.test(words) && /pr[êé]st/u.test(other.source) ? w : w.replace(other, " "),
    NO_MERE_THING.test(words) ? words : words.replace(THING_HIRED, " "),
  );

export interface CategoryVerdict {
  /** The categories the ad is created with — [] for an ordinary ad. */
  categories: SpecialAdCategory[];
  /** Why each was set, in words. */
  why: string[];
  /** Set when a category means SYB won't run the ad at all. */
  refused: string | null;
}

/** Pure: which special ad categories an ad falls in, from the profile and the item. */
export function specialCategories(args: {
  /**
   * The kind of business, picked or what the owner's own words come closest
   * to. A mere nearest counts here: it only ever adds a category.
   */
  kind: Pick<Kind, "code" | "words"> | null;
  /** What the owner wrote of their own about the kind of business and what it sells. */
  own_words: readonly string[];
  restrictions_text: string | null;
  item_text: string;
}): CategoryVerdict {
  const found = new Map<SpecialAdCategory, string>();
  const byType = args.kind ? BUSINESS_TYPE_CATEGORY[args.kind.code] : undefined;
  if (args.kind && byType) {
    const type = args.kind.code.replace(/_/g, " ");
    found.set(
      byType,
      args.kind.words === null
        ? `your business is ${type}`
        : `you wrote "${args.kind.words}", and the nearest kind of business is ${type}`,
    );
  }
  const reads = [
    ...CATEGORY_WORDS.map((c) => ({ ...c, of: (w: string) => w })),
    ...TRADE_WORDS.map((c) => ({ ...c, of: asATrade })),
  ];
  for (const { category, pattern, of } of reads) {
    const said = args.own_words.find((w) => pattern.test(of(w)));
    if (said !== undefined && !found.has(category)) {
      found.set(category, `you wrote "${said}" about your business`);
    }
  }
  for (const { category, pattern } of CATEGORY_WORDS) {
    if (found.has(category)) continue;
    const m =
      (args.restrictions_text ? pattern.exec(args.restrictions_text) : null) ??
      pattern.exec(args.item_text);
    if (m) found.set(category, `the words "${m[0]}"`);
  }
  const categories = SPECIAL_AD_CATEGORIES.filter((c) => found.has(c));
  const refusedBy = categories.find((c) => SPECIAL_CATEGORY_HANDLING[c] === "refuse");
  return {
    categories,
    why: categories.map(
      (c) => `${SPECIAL_CATEGORY_WORD[c]} (special ad category): ${found.get(c)}`,
    ),
    refused: refusedBy
      ? `This looks like an ad about ${SPECIAL_CATEGORY_WORD[refusedBy]} (${found.get(refusedBy)}). Meta needs its own authorisation for those, so ScaleX won't run it. You can set it up yourself in Ads Manager.`
      : null,
  };
}

/** Meta's age band: 18 at the youngest SYB targets, 65 meaning "65 and over". */
export const AD_AGE = { min: 18, max: 65 } as const;
/** A radius under a special category: Meta's 15-mile minimum (24.1 km), rounded up. */
export const SPECIAL_MIN_RADIUS_KM = 25;
/** Any radius: at least this, at most that. */
export const RADIUS_KM = { min: 1, max: 80 } as const;

/** The audience the owner (or a creative brief) asked for. Every part optional. */
export interface AdAudienceInput {
  location?: {
    /** As the owner typed it ("Hungary", "HU"). */
    country?: string;
    latitude?: number;
    longitude?: number;
    radius_km?: number;
    /** A place name — shown, not targeted, unless coordinates come with it. */
    label?: string;
  };
  age_min?: number;
  age_max?: number;
  /** Interests in words. Shown on the proposal, never sent: interests are left broad. */
  interests?: string;
}

export interface AdTargeting {
  geo_locations:
    | { countries: string[] }
    | {
        custom_locations: {
          latitude: number;
          longitude: number;
          radius: number;
          distance_unit: "kilometer";
        }[];
      };
  age_min: number;
  age_max: number;
  publisher_platforms: string[];
  facebook_positions: string[];
  instagram_positions?: string[];
  targeting_automation: { advantage_audience: 0 };
}

export interface TargetingResult {
  targeting: AdTargeting;
  /** The audience in the owner's words, for the proposal card. */
  words: { location: string; age: string; interests: string; placements: string };
  /** What was changed from what was asked, and why. */
  notes: string[];
}

/** "HU" → "Hungary", for the owner's card; the code itself when the runtime can't name it. */
function regionName(code: string): string {
  try {
    return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Pure: the targeting an ad is created with, or why there is none. */
export function buildTargeting(args: {
  audience: AdAudienceInput | null;
  /**
   * ISO alpha-2: the countries the business sells to (1.1c), else the one it
   * operates in (1.1b); empty when neither is known (D108).
   */
  profile_countries: readonly string[];
  categories: readonly SpecialAdCategory[];
  instagram: boolean;
  video: boolean;
  /** A country as the owner typed it → ISO alpha-2 (lib/hours/timezone's countryCode), or null. */
  countryCode: (raw: string) => string | null;
}): TargetingResult | { refused: string } {
  const notes: string[] = [];
  const special = args.categories.length > 0;
  const a = args.audience ?? {};
  const loc = a.location ?? {};

  let geo: AdTargeting["geo_locations"];
  let where: string;
  const asked = loc.country ? args.countryCode(loc.country) : null;
  if (finite(loc.latitude) && finite(loc.longitude) && finite(loc.radius_km)) {
    if (Math.abs(loc.latitude) > 90 || Math.abs(loc.longitude) > 180) {
      return { refused: "the location's coordinates aren't on the map" };
    }
    const floor = special ? SPECIAL_MIN_RADIUS_KM : RADIUS_KM.min;
    const radius = Math.min(RADIUS_KM.max, Math.max(floor, Math.round(loc.radius_km)));
    if (radius !== Math.round(loc.radius_km)) {
      notes.push(
        special && loc.radius_km < SPECIAL_MIN_RADIUS_KM
          ? `the radius is ${radius} km, Meta's minimum for this kind of ad`
          : `the radius is held to ${radius} km`,
      );
    }
    geo = {
      custom_locations: [
        {
          latitude: loc.latitude,
          longitude: loc.longitude,
          radius,
          distance_unit: "kilometer",
        },
      ],
    };
    where = `${radius} km around ${loc.label?.trim() || "the place you gave"}`;
  } else {
    const countries = asked ? [asked] : [...args.profile_countries];
    if (countries.length === 0) {
      return {
        refused:
          "I don't know which country to show it in: tell me the countries you sell to (question 1.1c), or pick one for this ad",
      };
    }
    const names = countries.map(regionName);
    const across =
      names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
    if (loc.label && loc.label.trim() !== "") {
      notes.push(
        `"${loc.label.trim()}" isn't a place I can put on Meta's map yet, so it shows across ${across}`,
      );
    }
    geo = { countries };
    where = `everyone in ${across}`;
  }

  let ageMin = finite(a.age_min) ? Math.round(a.age_min) : AD_AGE.min;
  let ageMax = finite(a.age_max) ? Math.round(a.age_max) : AD_AGE.max;
  if (ageMin < AD_AGE.min) {
    notes.push(`the youngest age is ${AD_AGE.min}`);
    ageMin = AD_AGE.min;
  }
  if (ageMax > AD_AGE.max) ageMax = AD_AGE.max;
  if (ageMax < ageMin) return { refused: "the age band's oldest age is under its youngest" };
  if (special && (ageMin !== AD_AGE.min || ageMax !== AD_AGE.max)) {
    notes.push("Meta doesn't allow an age band on this kind of ad, so it shows to 18 to 65+");
    ageMin = AD_AGE.min;
    ageMax = AD_AGE.max;
  }

  const fb = args.video ? ["feed", "facebook_reels"] : ["feed"];
  const ig = args.video ? ["stream", "reels"] : ["stream"];
  const targeting: AdTargeting = {
    geo_locations: geo,
    age_min: ageMin,
    age_max: ageMax,
    publisher_platforms: args.instagram ? ["facebook", "instagram"] : ["facebook"],
    facebook_positions: fb,
    ...(args.instagram ? { instagram_positions: ig } : {}),
    targeting_automation: { advantage_audience: 0 },
  };
  const interests = a.interests?.trim();
  return {
    targeting,
    words: {
      location: where,
      age: `${ageMin} to ${ageMax === AD_AGE.max ? "65+" : ageMax}`,
      interests: interests
        ? `left broad: "${interests}" is not sent; Meta finds the people`
        : "left broad: Meta finds the people",
      placements: [
        `Facebook ${args.video ? "feed and Reels" : "feed"}`,
        ...(args.instagram ? [`Instagram ${args.video ? "feed and Reels" : "feed"}`] : []),
      ].join(", "),
    },
    notes,
  };
}

/**
 * Pure, checked again by the executor before anything is sent: an ad set's
 * targeting must keep Meta's restrictions for its special categories, and
 * every ad set must keep SYB's own (no interest, behaviour or demographic
 * targeting at all — interests are left broad). Null = it may go.
 */
export function targetingViolation(
  categories: readonly string[],
  targeting: unknown,
): string | null {
  if (targeting === null || typeof targeting !== "object" || Array.isArray(targeting)) {
    return "the ad set has no targeting";
  }
  const t = targeting as Record<string, unknown>;
  const allowed = new Set([
    "geo_locations",
    "age_min",
    "age_max",
    "publisher_platforms",
    "facebook_positions",
    "instagram_positions",
    "targeting_automation",
  ]);
  for (const key of Object.keys(t)) {
    if (!allowed.has(key)) return `the targeting may not carry "${key}": interests are left broad`;
  }
  const geo = t["geo_locations"] as Record<string, unknown> | undefined;
  if (!geo || typeof geo !== "object") return "the targeting names no place";
  const geoKeys = Object.keys(geo);
  if (geoKeys.length !== 1 || !["countries", "custom_locations"].includes(geoKeys[0]!)) {
    return "the targeting's place is a country or one radius, nothing else";
  }
  const ageMin = t["age_min"];
  const ageMax = t["age_max"];
  if (!finite(ageMin) || !finite(ageMax) || ageMin < AD_AGE.min || ageMax > AD_AGE.max) {
    return `the age band is ${AD_AGE.min} to 65+ at its widest`;
  }
  for (const c of categories) {
    if (!(SPECIAL_AD_CATEGORIES as readonly string[]).includes(c)) {
      return `"${c}" isn't one of Meta's special ad categories`;
    }
    if (SPECIAL_CATEGORY_HANDLING[c as SpecialAdCategory] === "refuse") {
      return `ScaleX doesn't run ${SPECIAL_CATEGORY_WORD[c as SpecialAdCategory]} ads`;
    }
  }
  if (categories.length > 0) {
    if (ageMin !== AD_AGE.min || ageMax !== AD_AGE.max) {
      return "a special-category ad can't have an age band";
    }
    const locs = (geo as { custom_locations?: { radius?: unknown }[] }).custom_locations;
    if (
      Array.isArray(locs) &&
      locs.some((l) => !finite(l.radius) || l.radius < SPECIAL_MIN_RADIUS_KM)
    ) {
      return `a special-category ad's radius is at least ${SPECIAL_MIN_RADIUS_KM} km`;
    }
  }
  const automation = t["targeting_automation"] as { advantage_audience?: unknown } | undefined;
  if (!automation || automation.advantage_audience !== 0) {
    return "Advantage+ audience stays off, so the audience shown is the audience used";
  }
  return null;
}

/** The two kinds of ad SYB makes, as data: what each optimises for and where it sends people. */
export const AD_GOALS = {
  traffic: {
    objective: "OUTCOME_TRAFFIC",
    optimization_goal: "LINK_CLICKS",
    destination_type: "WEBSITE",
    call_to_action: "LEARN_MORE",
    words: "visits to your website",
  },
  awareness: {
    objective: "OUTCOME_AWARENESS",
    optimization_goal: "REACH",
    destination_type: null,
    call_to_action: null,
    words: "as many local people as possible seeing it",
  },
} as const;
export type AdGoal = keyof typeof AD_GOALS;

/** The optimisation goals an ad set may be sent with, per campaign objective. */
export const OPTIMIZATION_FOR_OBJECTIVE: Readonly<Record<string, string>> = {
  OUTCOME_TRAFFIC: "LINK_CLICKS",
  OUTCOME_AWARENESS: "REACH",
};

/**
 * EU and EEA countries (ISO alpha-2): an ad shown there must name who it is
 * for and who pays for it (the Digital Services Act; Meta's dsa_beneficiary
 * and dsa_payor) — _verify at build_ that Meta still refuses an EU ad set
 * without them.
 */
export const DSA_COUNTRIES: ReadonlySet<string> = new Set([
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  "IS",
  "LI",
  "NO",
]);
