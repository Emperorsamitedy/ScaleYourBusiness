// Hook patterns — how a short video opens (the owner, 2026-11-30: "now build
// the hook patterns and winner rule into the briefs"; D101).
//
// Every hook a brief writes names one pattern from this closed list, and a
// brief's hooks use different patterns, so each brief tests openings against
// each other instead of writing the same one three times. The list is the
// research of 2026-11-30, cut to what a brief can honour from its sources:
// a "social proof" opening ("I didn't expect this to work") is left out,
// because no source here carries a real customer's words and the brief may
// never invent a testimonial.
//
// 2026-12-16 (owner: "the one that u created doesnt really have any hook in
// it so any normal user will just scroll past"): three openings from the reels
// the owner sent, and OPENING_RULES, the first second every hook has to spell
// out (specs/hook-playbook-v1.md, D110).
//
// Pure: no database, no model. ./winners.ts reads which patterns won.

import { overlapWords } from "./overlap";
import { wordCount } from "./word-count";

export const HOOK_PATTERN_IDS = [
  "problem",
  "result_first",
  "contrarian",
  "pov",
  "silent_demo",
  "transformation",
  "tension",
  "cold_open",
] as const;

export type HookPatternId = (typeof HOOK_PATTERN_IDS)[number];

export interface HookPattern {
  id: HookPatternId;
  /** The owner's word for it. */
  name: string;
  /** How the first two seconds go, for the model and for the owner. */
  opens: string;
}

export const HOOK_PATTERNS: Readonly<Record<HookPatternId, HookPattern>> = {
  problem: {
    id: "problem",
    name: "Problem",
    opens:
      "Names the everyday annoyance the product fixes, then shows the product in use by second 2.",
  },
  result_first: {
    id: "result_first",
    name: "Result first",
    opens: "Shows the end result in the first frame, then how it was got.",
  },
  contrarian: {
    id: "contrarian",
    name: "Contrarian",
    opens:
      "Pushes back on a common habit or belief about the category, then shows the product as the answer.",
  },
  pov: {
    id: "pov",
    name: "POV",
    opens: 'Puts the viewer in the moment the problem is solved: "POV: …".',
  },
  silent_demo: {
    id: "silent_demo",
    name: "Silent demo",
    opens:
      "A close-up of the product working, with one line of on-screen text and no talking needed.",
  },
  transformation: {
    id: "transformation",
    name: "Transformation",
    opens:
      "Starts mid-change: the before is already turning into the after in frame one (mess into order, dark into lit).",
  },
  tension: {
    id: "tension",
    name: "Tension",
    opens:
      "Opens on something about to happen (falling, spilling, snapping) so the viewer stays to see it land, and the product is what lands.",
  },
  cold_open: {
    id: "cold_open",
    name: "Cold open",
    opens:
      "Opens on an odd little scene that seems unrelated, with a new caption every second, then turns it into the product.",
  },
};

/**
 * D110: the first second of every hook, from specs/hook-playbook-v1.md.
 * A brief's hook carries an opening and ./brief.ts refuses one that breaks these.
 */
export const OPENING_RULES = {
  /** Rule 3: the product, the change or the result is on screen by then. */
  max_payoff_seconds: 3,
  /** A cold open turns into the product later: by this share of the video. */
  cold_open_payoff_share: 0.6,
  /** Rule 5: one short line, readable on mute. */
  max_on_screen_words: 8,
  max_cta_words: 12,
} as const;

/**
 * Rule 1: phrases that mean frame one stands still, in the seven languages a
 * brief's owner may read. Compared as ./overlap.ts compares words (lower case,
 * no accents), and only in the first words: a logo later in the scene is not a
 * still opening. A bare "static" is not here, because a balloon crackling with
 * static electricity moves.
 */
const STILL_WORDS = 3;
const STILL_OPENINGS: readonly string[] = [
  // English
  ...["logo", "title card", "title screen", "brand card", "brand intro", "intro"],
  ...["static shot", "still shot", "still frame", "fade in", "fades in"],
  // Hungarian
  ...["logónk", "logója", "logót", "logónkkal", "címkártya", "címkép", "főcím", "márkaintró"],
  ...["intró", "állókép", "statikus felvétel", "statikus kép", "felúsztatás"],
  // German
  ...["firmenlogo", "titelkarte", "titelbild", "titeltafel", "markenintro", "standbild"],
  ...["statische aufnahme", "statische einstellung", "einblendung", "aufblende"],
  // Spanish
  ...["logotipo", "tarjeta de título", "pantalla de título", "cortinilla", "plano fijo"],
  ...["plano estático", "imagen fija", "fundido desde negro", "fundido de entrada"],
  // French
  ...["carton titre", "carton de titre", "écran titre", "écran de titre", "générique de début"],
  ...["générique d'ouverture", "plan fixe", "image fixe", "fondu d'ouverture"],
  ...["ouverture en fondu"],
  // Russian
  ...["логотип", "лого", "титр", "титры", "заставка", "интро", "статичный кадр", "статичный план"],
  ...["неподвижный кадр", "стоп-кадр", "плавное появление", "из затемнения"],
].map((p) => overlapWords(p).join(" "));

/**
 * A black screen is only sometimes a still opening: it can flash on as a phone
 * falls, and a "black screen protector" is an object. It counts when the phrase
 * stands alone in its clause, when a cut, a fade or what is on it comes next
 * ("with white text"), or when text or a logo is within the next three words,
 * for the languages that join them without a word ("fehér szöveggel").
 */
const BLACK_SCREENS: readonly string[] = [
  ...["black screen", "fekete képernyő", "schwarzbild", "schwarzer bildschirm"],
  ...["fekete képernyőn", "schwarzem bildschirm", "schwarzen bildschirm"],
  ...["pantalla negra", "pantalla en negro", "écran noir", "чёрный экран", "чёрном экране"],
].map((p) => overlapWords(p).join(" "));
const AFTER_BLACK: ReadonlySet<string> = new Set(
  overlapWords(
    "then and fade fades fading majd aztán utána és felúsztatás dann und blendet einblendung " +
      "y luego después fundido puis et ensuite fondu затем потом и плавно " +
      "with mit con avec с",
  ),
);
/** What a black screen is there to carry. */
const ON_BLACK =
  /^(?:text|texts|title|titles|logo|logos|lettering|words|szoveg|szoveggel|felirat|felirattal|logoval|logonkkal|cim|cimmel|schrift|schriftzug|titel|texto|textos|letras|titulo|logotipo|texte|lettres|titre|текст|текстом|надпись|надписью|буквы|логотип|логотипом)$/u;
const CLAUSE_END = /[,.;:!?…–—]/;

/** Chinese has no spaces, so its phrases are looked for in the first characters. */
const STILL_CHARS = 6;
const STILL_OPENINGS_ZH: readonly string[] = [
  ...[
    "logo",
    "品牌标志",
    "公司标志",
    "我们的标志",
    "店铺标志",
    "标志特写",
    "徽标",
    "标题卡",
    "标题画面",
  ],
  ...["片头", "品牌介绍", "静态镜头", "静态画面", "静止画面", "定格画面", "淡入"],
];
const BLACK_ZH =
  /^.{0,4}(黑屏|黑场)(?=$|[\s，。、；：！？,.;:!?…]|[然接再后之渐淡上中配带白字文])/u;

/** Pure: the black screen a first frame really opens on, or null. */
function blackOpening(first_frame: string): string | null {
  const zh = BLACK_ZH.exec(first_frame.trim());
  if (zh) return zh[1]!;
  let before = 0;
  for (const clause of first_frame.split(CLAUSE_END)) {
    const words = overlapWords(clause);
    for (let i = 0; i < words.length && before + i < STILL_WORDS; i += 1) {
      const phrase = BLACK_SCREENS.find((p) => `${words.slice(i).join(" ")} `.startsWith(`${p} `));
      if (!phrase) continue;
      const after = words.slice(i + phrase.split(" ").length);
      if (after.length === 0 || AFTER_BLACK.has(after[0]!)) return phrase;
      if (after.slice(0, 3).some((w) => ON_BLACK.test(w))) return phrase;
    }
    before += words.length;
  }
  return null;
}

/** Pure: the still phrase a first frame opens on, or null when it moves. */
function stillOpening(first_frame: string): string | null {
  const black = blackOpening(first_frame);
  if (black) return black;
  const words = overlapWords(first_frame);
  if (/\p{Script=Han}/u.test(first_frame)) {
    const start = words.join("").slice(0, STILL_CHARS);
    return STILL_OPENINGS_ZH.find((p) => start.includes(p)) ?? null;
  }
  return (
    STILL_OPENINGS.find((p) =>
      words
        .slice(0, STILL_WORDS)
        .some((_, i) => `${words.slice(i).join(" ")} `.startsWith(`${p} `)),
    ) ?? null
  );
}

export interface HookOpening {
  /** What is already moving in frame one. */
  first_frame: string;
  /** The question it puts in the viewer's head. */
  question: string;
  /** The second the product, change or result is on screen. */
  payoff_at: number;
  /** The one line on screen, top third. */
  on_screen_text: string;
  /** The one action the video ends on. */
  cta: string;
  /**
   * cold_open only: the shape, object or motion carried from the opening
   * scene into the product (the owner's format of 2026-12-18).
   */
  bridge?: string;
}

/**
 * Pure: an opening checked against OPENING_RULES. Either the opening, or every
 * reason it breaks the playbook, worded for the next attempt.
 */
export function checkOpening(
  raw: unknown,
  where: string,
  /** The hook's pattern, and how long its shots run in all (null when a shot gives no time). */
  video: { pattern?: HookPatternId | null; total_seconds?: number | null } = {},
): { ok: true; opening: HookOpening } | { ok: false; reasons: string[] } {
  const o =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  if (!o) return { ok: false, reasons: [`${where} has no opening: say what moves in frame one`] };
  const reasons: string[] = [];
  const text = (k: string, label: string) => {
    const v = o[k];
    if (typeof v !== "string" || v.trim() === "") {
      reasons.push(`${where}: the opening's ${label} is missing`);
      return "";
    }
    return v.trim();
  };
  const first_frame = text("first_frame", "first frame");
  const question = text("question", "question");
  const on_screen_text = text("on_screen_text", "on-screen line");
  const cta = text("cta", "closing action");
  const coldOpen = video.pattern === "cold_open";
  const bridge = coldOpen ? text("bridge", "bridge into the product") : "";
  const still = stillOpening(first_frame);
  if (still) {
    reasons.push(
      `${where} opens on "${still}": frame one must already be moving (a hand mid-action, something falling, text typing in)`,
    );
  }
  if (question !== "" && !/[?？]$/.test(question)) {
    reasons.push(`${where}: the opening's question must be a question the viewer asks`);
  }
  const at = o["payoff_at"];
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    reasons.push(`${where}: say the second the payoff is on screen (payoff_at)`);
  } else if (coldOpen) {
    const total = video.total_seconds ?? null;
    if (total !== null && at > total * OPENING_RULES.cold_open_payoff_share) {
      reasons.push(
        `${where} turns into the product at ${at} s of ${total}: a cold open turns by ${Math.round(OPENING_RULES.cold_open_payoff_share * 100)}% of the video`,
      );
    }
  } else if (at > OPENING_RULES.max_payoff_seconds) {
    reasons.push(
      `${where} pays off at ${at} s: show the product, change or result by second ${OPENING_RULES.max_payoff_seconds}`,
    );
  }
  if (wordCount(on_screen_text) > OPENING_RULES.max_on_screen_words) {
    reasons.push(
      `${where}: the on-screen line is ${wordCount(on_screen_text)} words; at most ${OPENING_RULES.max_on_screen_words}, readable on mute`,
    );
  }
  if (wordCount(cta) > OPENING_RULES.max_cta_words) {
    reasons.push(`${where}: the closing action is longer than one short ask`);
  }
  if (reasons.length > 0) return { ok: false, reasons };
  return {
    ok: true,
    opening: {
      first_frame,
      question,
      payoff_at: at as number,
      on_screen_text,
      cta,
      ...(coldOpen ? { bridge } : {}),
    },
  };
}

/** The rules as the brief's prompt lists them. */
export function openingRuleLines(): string[] {
  return [
    `- first_frame: what is ALREADY MOVING in frame one (a hand mid-action, something falling, text typing in, the camera mid-swing). Never a logo, title, intro, still face or still product.`,
    `- question: the question that frame puts in the viewer's head, ending with "?".`,
    `- payoff_at: the second (0 to ${OPENING_RULES.max_payoff_seconds}) the product, the change or the result is on screen. A cold_open may turn into the product later, up to ${Math.round(OPENING_RULES.cold_open_payoff_share * 100)}% of the way through.`,
    `- on_screen_text: the one line on screen, at most ${OPENING_RULES.max_on_screen_words} words, in a person's voice, not a slogan.`,
    `- cta: the one action the video ends on, one of those under WHAT A CUSTOMER CAN DO. The last shot carries it. Never a silent brand card, and never a promise that a reply or a message comes by itself.`,
    `- bridge: for cold_open only, the shape, object or motion carried from the opening scene into the product, so the cut is one movement (a drone's lens closing on the code it scans). null for every other pattern.`,
    `- After the payoff, something new every 1 to 2 seconds: a cut, a reveal or a new caption.`,
  ];
}

export function isHookPattern(v: unknown): v is HookPatternId {
  return typeof v === "string" && (HOOK_PATTERN_IDS as readonly string[]).includes(v);
}

/**
 * D102: what a video opened with, for the winner rule. A trend-bridge video
 * (./trend.ts) opens on a trend the team picked and turns into the product;
 * it is never one of an ordinary brief's patterns.
 */
export const VIDEO_PATTERN_IDS = [...HOOK_PATTERN_IDS, "trend_bridge"] as const;
export type VideoPattern = (typeof VIDEO_PATTERN_IDS)[number];

export const VIDEO_PATTERN_NAMES: Readonly<Record<VideoPattern, string>> = {
  problem: HOOK_PATTERNS.problem.name,
  result_first: HOOK_PATTERNS.result_first.name,
  contrarian: HOOK_PATTERNS.contrarian.name,
  pov: HOOK_PATTERNS.pov.name,
  silent_demo: HOOK_PATTERNS.silent_demo.name,
  transformation: HOOK_PATTERNS.transformation.name,
  tension: HOOK_PATTERNS.tension.name,
  cold_open: HOOK_PATTERNS.cold_open.name,
  trend_bridge: "Trend bridge",
};

export function isVideoPattern(v: unknown): v is VideoPattern {
  return typeof v === "string" && (VIDEO_PATTERN_IDS as readonly string[]).includes(v);
}

/** The patterns as the brief's prompt lists them. */
export function hookPatternLines(): string[] {
  return HOOK_PATTERN_IDS.map((id) => `- ${id}: ${HOOK_PATTERNS[id].opens}`);
}

/** The brief id and hook index an item's provenance names, or null. */
export function briefRefOf(
  provenance: unknown,
): { brief_id: string; hook_index: number | null } | null {
  const p = provenance as { brief_id?: unknown; hook_index?: unknown } | null;
  if (typeof p?.brief_id !== "string" || !/^[0-9a-f-]{36}$/i.test(p.brief_id)) return null;
  return {
    brief_id: p.brief_id,
    hook_index: Number.isInteger(p.hook_index) ? (p.hook_index as number) : null,
  };
}

/**
 * D110: the first frame an AI clip may be asked to open on, or null. A demo,
 * a result and a before-and-after are the product's own proof, so AI is never
 * asked to stage them: those keep the plain product shots.
 */
const PROOF_PATTERNS: readonly VideoPattern[] = ["silent_demo", "result_first", "transformation"];

export function aiFirstFrame(
  hook: { pattern?: VideoPattern | null; opening?: HookOpening | null } | null | undefined,
): string | null {
  if (!hook?.opening) return null;
  if (hook.pattern && PROOF_PATTERNS.includes(hook.pattern)) return null;
  return hook.opening.first_frame;
}
