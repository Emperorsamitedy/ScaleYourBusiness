// What Lex knows about ScaleX itself (the owner's fourth round, 2026-11-20:
// "lex should be aware of everything on scalex so he can guide the user
// too", and "when the user asks how to do smth ... lex should provide short
// and concise explanations").
//
// One entry per screen of the owner app: its address, the menu's own name
// for it, what it is for in one line, and how the usual things on it are
// done. Lex's answers are given this as a block of their prompt
// (lib/chat/service.ts), so an answer about ScaleX comes from here and from
// nowhere else: a screen, a button or a setting that is not written here is
// one Lex must say it does not know.
//
// Kept as data, like the change catalogue beside it (rule 4's spirit): a
// new screen gets a row, and the test fails for a menu item without one.
// It holds no business's figures and nothing a reader may not know, so it
// is the same for every business and safe to send to a browser, which
// uses it to turn a screen Lex names into a button (components/chat).

import { FIGURE_KEYS, figurePath, type FigureKey } from "../graphs/kinds";

export interface GuideScreen {
  /** The owner screen's route: app<route>/page.tsx exists (tested). */
  route: string;
  /** The menu's message key for its name (nav.item.<nav>), or null for a screen the menu does not list. */
  nav: string | null;
  /** Its name in English, as the menu says it. */
  name: string;
  /** Where it sits: the place at the top of the app, or how it is reached. */
  place: string;
  /** What it is for, in one line. */
  what: string;
  /** How the usual things on it are done; each one a short instruction. */
  how?: readonly string[];
}

/** The card of the business's own pages, found and waiting for a yes: a part of Connected platforms (lib/own-pages). */
export const OWN_PAGES_PATH = "/connections/pages";

export const GUIDE: readonly GuideScreen[] = [
  {
    route: "/home",
    nav: "home",
    name: "Home",
    place: "Home",
    what: "The first screen: what needs your yes, what Lex is doing now, today's readings (sales, cash, the month), and the conversation with Lex.",
    how: [
      "To ask Lex anything: press Lex's face at the right edge of any screen. Lex opens beside the page, which moves left to make room.",
      "To answer a decision without leaving Home: press Approve or Decline on its card, or Open to read it first.",
    ],
  },
  {
    route: "/proposals",
    nav: "proposals",
    name: "Waiting for you",
    place: "Decisions",
    what: "The queue of proposals: each is one change Lex wants to make, with its expected range, the evidence behind it and how to undo it. Nothing runs without an approval.",
    how: [
      "To approve or decline: open the proposal, read Why, then press Approve or Decline. A reason for a decline is recorded and Lex learns from it.",
      "To choose when it may run: pick the time under the decision buttons before approving. With no time set, approving only records the yes.",
      "There is no un-approve. Stop everything, at the top right, halts whatever is running or about to run.",
    ],
  },
  {
    route: "/ladder",
    nav: "ladder",
    name: "What Lex may do",
    place: "Decisions",
    what: "One line per kind of action, saying how much ScaleX may do with it: watch only, suggest, act after your yes, or act within limits you set.",
    how: [
      "To let ScaleX do more with one kind of action: raise its line; that needs the record shown under it. Lowering a line never needs anything.",
      "Stop everything sends every line back to watching.",
    ],
  },
  {
    route: "/report",
    nav: "report",
    name: "Report",
    place: "Insights",
    what: "The diagnosis: what is costing the business money, how much, and what to do about it. Every figure says how it was worked out, and every finding lists the facts it rests on under Why.",
    how: [
      "To see how a figure was worked out: press Why beside it.",
      "To answer a recommendation: Look into this, or Not for us with a reason.",
      "To print it or save a PDF: Print / PDF. To send it to someone: Share this report at the bottom makes a link that stops working after the days you choose.",
    ],
  },
  {
    route: "/charts",
    nav: "charts",
    name: "Charts",
    place: "Insights",
    what: "The business in up to thirteen charts, each with its answer in one sentence above it: cash ahead, where the money goes, what each part brings, prices, ads, busy hours, stock, goals and how past forecasts turned out.",
    how: [
      "To read a chart: press How to read this under it. Numbered marks appear on the chart with a short line for each. Pointing at the chart, or the arrow keys on it, reads one place at a time.",
      "A chart that needs more numbers is one line at the end of the page, saying what it needs, with a link to give it.",
    ],
  },
  {
    route: "/watch",
    nav: "watch",
    name: "Watching",
    place: "Insights",
    what: "The signals ScaleX reads every day (revenue, orders, ad spend and others) against their usual range, and anything that moved outside it.",
  },
  {
    route: "/progress",
    nav: "goals",
    name: "Goals",
    place: "Insights",
    what: "Your goals and whether each is on its path.",
    how: [
      "To set a goal: open Goals and press Set a goal (or Set a new goal), then give its target.",
    ],
  },
  {
    route: "/cash",
    nav: "cash",
    name: "Cash flow",
    place: "Insights",
    what: "A forecast of cash week by week from your bank statement and what is known to come in and go out, if sales are slow and if they are good: the lowest point ahead and any week that runs short.",
    how: [
      "To bring it up to date: import a newer bank statement on Connected platforms, under Your own files. When it starts from a balance you gave, the link Update today's balance asks for it again.",
      "To set the least you want to keep in the account: Cash flow has a link to that question when none is stated; a week under that line is marked Under that amount, and a week that can go below zero is marked Overdrawn.",
      "Public holidays in the weeks ahead are named under the week they fall in, with the law they come from under the table. They change no figure. They show for a business whose country is on the Fact sheet and has a calendar here (Hungary so far); another country is told there is no calendar yet.",
    ],
  },
  {
    route: "/hours",
    nav: "hours",
    name: "Trading hours",
    place: "Insights",
    what: "Sales by weekday and hour against your opening hours: where opening earlier or closing later might pay.",
  },
  {
    route: "/team",
    nav: "team",
    name: "Team cover",
    place: "Insights",
    what: "Hours of cover by role against how busy each hour is. It is off until switched on, and it is by role, never about a person.",
    how: ["To switch it on: Settings, the last row of Modules."],
  },
  {
    route: "/patterns",
    nav: "patterns",
    name: "Seasons & bundles",
    place: "Insights",
    what: "Busy and quiet stretches ahead, read from last year, and products often bought together.",
  },
  {
    route: "/payments",
    nav: "payments",
    name: "Payments",
    place: "Insights",
    what: "Payments ScaleX has prepared for you to make in your own bank. ScaleX never sends money itself.",
  },
  {
    route: "/stock",
    nav: "stock",
    name: "Stock",
    place: "Insights",
    what: "What runs out and when, what sits unsold, and purchase orders waiting for your yes.",
    how: [
      "To see which public holidays fall inside a delivery time: open the line under that time in the table. They are named, never counted in the delivery time; whether a supplier's days include them is yours to know.",
    ],
  },
  {
    route: "/blindspots",
    nav: "blindspots",
    name: "Missing from your site",
    place: "Insights",
    what: "What customers searched or asked for that your site does not show, most asked first, with where Lex looked and how to fix one.",
    how: [
      "To fix one: add the answer to your site where people land, or change the words on Website, where nothing changes until you say yes. Lex reads your site again every 30 days and a fixed one drops off the list.",
    ],
  },
  {
    route: "/competitors",
    nav: "competitors",
    name: "Competitors",
    place: "Insights",
    what: "The competitors you named or ScaleX found: their prices and pages, read again every Monday.",
    how: ["To add one: on the Fact sheet, in Competitors, press Find my competitors."],
  },
  {
    route: "/benchmarks",
    nav: "benchmarks",
    name: "Similar businesses",
    place: "Insights",
    what: "How your figures compare with businesses of your kind and size, from official statistics, and with peers if you choose to contribute.",
  },
  {
    route: "/grow",
    nav: "grow",
    name: "All tools",
    place: "Grow",
    what: "Every tool under Grow on one page, each with one line on what it does and whether it is ready, waiting for a connection or not set up yet.",
    how: [
      "To open a tool: press its card. Each tool's own page starts with what it does and what it needs.",
    ],
  },
  {
    route: "/plan",
    nav: "plan",
    name: "Marketing plan",
    place: "Grow",
    what: "The marketing plan for the next four weeks: who to go after first, with what offer, on which channels, for how much, the one test and the day its results are read. Its first picture shows the plan in three stages (people see you, people trust you, people buy): what is out, what is next, and what was counted at each.",
    how: [
      "To get one: open Marketing plan and press Draw up my plan. Each choice shows the answer or figure it rests on, and a part that is missing has an Answer button.",
      "To use it: press Approve plan. That posts, sends and spends nothing: each post, email and ad still asks for its own yes.",
      "To count each stage: connect Instagram or Facebook for views, Google Analytics for visits and the shop for orders. With enough of all three, the picture marks the step where most people stop.",
    ],
  },
  {
    route: "/content",
    nav: "content",
    name: "Posts",
    place: "Grow",
    what: "The posts and campaigns drafted for you: what is a draft, what needs your yes, what is scheduled and what was posted.",
    how: [
      'To see what a draft was written from: open it; "Written from" lists the facts it rests on and, once your posts have been measured, which of your own posts did better or worse than usual.',
      'To check that people can find your accounts: "Is your account set up to be found?", under the posts, lists the settings to change on each account with where to tap, and asks about the ones ScaleX cannot see. ScaleX never changes them itself.',
    ],
  },
  {
    route: "/studio",
    nav: "studio",
    name: "Ads and videos",
    place: "Grow",
    what: "Research on what businesses like yours advertise, and the briefs, pictures and films made for your posts. Its second tab, Your own ads, holds films about your own products.",
  },
  {
    route: "/site",
    nav: "site",
    name: "Website",
    place: "Grow",
    what: "Your website as a customer sees it: how fast it loads, how easy it is to buy, how it looks on a phone, and the text changes Lex suggests. A Shopify store can take an approved change directly; for Wix and Squarespace you get the steps to make it yourself; ScaleX never edits a site's code.",
  },
  {
    route: "/simulate",
    nav: "simulate",
    name: "Test an idea",
    place: "Grow",
    what: "Where a business plan is made and tested: a campaign or a price change tried on paper before any money is spent, from the business's own numbers.",
    how: [
      "To start making and testing a business plan, once the business's facts are in: 1. Open Test an idea and pick two to four campaign options (an email, an ad budget, a content calendar); two are picked already. 2. Read them side by side: what each is likely to bring over four weeks, its worst case, and what is still missing. 3. Press Propose this under the one you want: it goes to Waiting for you, and nothing runs until it is approved. An option that can't be proposed yet says why.",
      "When a fact a plan needs is missing: the top of Test an idea names it, with a link to give it. The rest are on the Fact sheet.",
      "To test a price: open What-if pricing on the same screen and pick a product or service. It shows how many sales a new price can lose, or must win, and still pay. It changes no price.",
    ],
  },
  {
    route: "/customers",
    nav: "customers",
    name: "Customer list",
    place: "Grow",
    what: "Your customers in three parts: the list with each one's record, segments with email campaigns, and bringing customers in from a file.",
    how: [
      "To add customers: Customer list, the third part, and upload or paste your list.",
      "An email campaign goes only to people whose consent is on record.",
    ],
  },
  {
    route: "/reviews",
    nav: "reviews",
    name: "Reviews",
    place: "Grow",
    what: "Your reviews, with a reply drafted for each that you approve before it is posted.",
  },
  {
    route: "/carts",
    nav: "carts",
    name: "Abandoned carts",
    place: "Grow",
    what: "Baskets that were filled and not paid for, and what winning them back is worth.",
  },
  {
    route: "/pipeline",
    nav: "pipeline",
    name: "Business deals",
    place: "Grow",
    what: "Deals with other businesses and their follow-ups. It is for a business that sells to businesses.",
  },
  {
    route: "/support",
    nav: "support",
    name: "Messages",
    place: "Grow",
    what: "Customers' questions from chat, email and phone, with answers drafted or given inside the rules you set. Support never carries anything out.",
  },
  {
    route: "/profile",
    nav: "factsheet",
    name: "Fact sheet",
    place: "Your business (the left bar, under the business's own name)",
    what: "Everything ScaleX knows about the business: the questions still open and the ones answered Not sure at the top, then every fact with where it came from and its date. A changed fact keeps its earlier value under it.",
    how: [
      "To change a fact: tell Lex the change in one sentence (for example: set our opening hours to 9 to 5 on weekdays) and confirm the card it drafts, or answer the question again in the interview.",
      "To answer something you were not sure about: Not sure yet, on the Fact sheet, then Answer beside the question.",
      "To find a fact: Search the facts, or pick its section. Changed this month shows only what changed.",
      "To give the money figures to whoever keeps the books: Money figures, Excel or PDF, beside All facts on the Fact sheet.",
    ],
  },
  {
    route: "/connections",
    nav: "connections",
    name: "Connected platforms",
    place: "Your business (the left bar, under the business's own name)",
    what: "One list: each platform once, with everything about it in its own row (connecting it, its settings, letting ScaleX make changes there). The ones your answers name come first. Your own files (bookings, a bank statement) are further down.",
    how: [
      "To connect a platform: Connected platforms, then Connect beside its name, and follow the steps. Reading never changes anything there.",
      "To let ScaleX post or change something: Connected platforms, press Give more access in that platform's row (or Connect, if it isn't connected yet), and give that one permission. It is separate from reading, and every change still needs your yes.",
      "To import bookings or a bank statement: Connected platforms, Your own files, under the list.",
      `ScaleX looks for the business's own Instagram, Facebook, TikTok, YouTube, LinkedIn and Google Business pages by itself and shows what it found for a yes. When the owner asks about that, answer in one sentence and cite [${OWN_PAGES_PATH}]: the card is drawn under your reply. Never name a page as theirs yourself.`,
      "No Facebook Page or professional Instagram account yet: Connected platforms, then Connect beside Facebook, See the set-up guide. ScaleX cannot create one for you (no app may), so it gives you what to type from your fact sheet and you make it on Facebook and Instagram yourself. It never asks for your password there, and the guide is free.",
    ],
  },
  {
    route: "/statement",
    nav: "statement",
    name: "Monthly statement",
    place: "Your business (the left bar, under the business's own name)",
    what: "The month on one page: what was done, what it brought, and what ScaleX charged.",
  },
  {
    route: "/history",
    nav: "history",
    name: "History",
    place: "Your business (the left bar, under the business's own name)",
    what: "Every suggestion, decision, run and changed fact, kept for good, with how each forecast turned out.",
  },
  {
    route: "/mode",
    nav: "mode",
    name: "How Lex works",
    place: "Your business (the left bar, under the business's own name)",
    what: "Whether Lex watches your numbers first or suggests changes from the first read, for how long, and what in your answers decided it.",
    how: ["To watch longer: press Watch for 8 weeks instead. A shorter watch is not offered here."],
  },
  {
    route: "/growth",
    nav: null,
    name: "Your own ads",
    place: "Grow, the second tab of Ads and videos",
    what: "Films about your own products made from your own figures, how ScaleX describes your voice, and what your figures say to promote. Nothing is published without your yes.",
  },
  {
    route: "/billing",
    nav: "billing",
    name: "Plan and billing",
    place: "Your business (the left bar, under the business's own name)",
    what: "Your plan, its price and what was charged.",
  },
  {
    route: "/settings/team",
    nav: "team_access",
    name: "Team access",
    place: "Your business (the left bar, under the business's own name), then Settings",
    what: "Who else may use this business in ScaleX, and as what: owner, manager or viewer.",
    how: [
      "To invite someone: Settings, Team access, enter their email and their role; they get a link.",
    ],
  },
  {
    route: "/settings",
    nav: "settings",
    name: "Settings",
    place: "Your business (the left bar, under the business's own name)",
    what: "The weekly summary, warnings by email, phone notifications and the modules, and the way to language and currency, team access, accountants and agencies, and deleting the business.",
    how: [
      'To get, or stop, an email the day a warning appears (money, stock, a goal, a season): Settings, Weekly summary, "Email me a warning when:".',
      "To get notifications on a phone: open Settings on that phone, Phone notifications, Switch on for this device.",
      "To change the hours without phone notifications (an owner): Settings, Phone notifications, Quiet from and Quiet until. They hold for every phone of the business.",
    ],
  },
  {
    route: "/settings/language",
    nav: "language",
    name: "Language and currency",
    place: "Your business (the left bar, under the business's own name), then Settings",
    what: "Your own language, and the business's language and currency.",
  },
  {
    route: "/settings/mandates",
    nav: "mandates",
    name: "Accountants and agencies",
    place: "Your business (the left bar, under the business's own name), then Settings",
    what: "The accountants or agencies you allowed to help with this business, what each may do, and taking that back.",
  },
  {
    route: "/settings/data",
    nav: "erasure",
    name: "Delete this business",
    place:
      "Your business (the left bar, under the business's own name), then Settings, its last line",
    what: "Asking for this business and its data to be deleted.",
  },
  {
    route: "/partner",
    nav: "partner",
    name: "Partner console",
    place: "Your business (the left bar, under the business's own name)",
    what: "For an accountant or a firm: the businesses that gave them access.",
  },
  {
    route: "/intake",
    nav: null,
    name: "The interview",
    place: "From Home while the business is new, or from any open question on the Fact sheet",
    what: "The questions that build the Fact sheet: fourteen parts, one question at a time. Each question says how many are left in its part and about how long they take, and it can be stopped and continued.",
    how: [
      "To do the interview: Start the interview opens the form; Do it with Lex asks the same questions here in the conversation, one at a time, with the choices as buttons. Asked for the interview, Lex gives both buttons. Both ways write the same facts.",
      "With Lex every kind of question is answered in the conversation: a date is typed the way you would write it, and a list (what you sell, your suppliers) is built one entry at a time. Under each question, All parts asks from another part; beside an answer you gave, Change this answer asks it again.",
      "To answer a question: pick one of the choices (when the choices show numbers, which is when there are nine or fewer, the number keys pick too), or type in the box and press Next.",
      "If you do not know: choose Not sure. If you would rather not answer now: Skip for now. Both are real answers and nothing breaks; the question can be answered later.",
      "An estimate is fine: say what you think, and it is kept as an estimate until something measures it.",
      "To change an earlier answer: Back, or open that fact on the Fact sheet. The old answer is kept in the history.",
      "To stop and continue later: Finish later, at the top right. Your answers are kept in your account; come back from Home whenever you like.",
      "All parts, at the top, shows every part and lets you answer from another one.",
    ],
  },
  {
    route: "/chat",
    nav: null,
    name: "The conversation",
    place: "Open the full conversation, from Lex's pop-up",
    what: "The whole conversation with Lex, oldest first.",
  },
];

/**
 * The question each chart answers (lib/graphs/kinds). Lex cites a chart by its
 * path, and the conversation draws it under the reply (chartIn, below).
 */
export const CHART_ANSWERS: Readonly<Record<FigureKey, string>> = {
  cash: "Will I run short of cash in the next thirteen weeks, when, and how likely is it?",
  flow: "Where does the money that comes in go, and what is left at the end?",
  map: "At which price and number of sales does one product make or lose money each month?",
  price: "Which price for one product is likely to leave the most?",
  moves: "Which one change would move my profit the most?",
  ads: "Do my ads earn back what they cost, and is there room to spend more?",
  duel: "Which of my ads or posts is really the better one, or is it too close to call?",
  parts: "What are my sales made of: the trend, the days of the week and the one-off days?",
  hours: "Which hours of the week are busy, and which are quiet?",
  arcs: "What do people buy together?",
  stock: "When does an item run out, and when should I order it again?",
  goal: "Will I reach my goal by its day, and how likely is it?",
  track: "How often have Lex's own forecasts come true?",
};

/** Things that are not one screen. */
const EVERYWHERE: readonly string[] = [
  "The four places at the top of every screen are Home, Decisions, Insights and Grow. Customer list, Reviews, Abandoned carts, Business deals and Messages are under Grow, and All tools lists every Grow tool on one page. The business's own screens (Fact sheet, Connected platforms, Monthly statement, History, How Lex works, Partner console, Plan and billing, Settings) are in the left column on every screen. Decisions, Insights and Grow list all their own screens in a second column beside it, or in a row above the page on a smaller screen.",
  "Search, at the top (Ctrl K), finds any screen by name.",
  "Stop everything, at the top right of every screen, asks once and then halts at once whatever ScaleX is doing or about to do. Start things up again, in the same place, is one press, for an owner. Both can also be typed to Lex.",
  "Lex only ever drafts: a change to a setting or a fact is a card you confirm, and anything that acts outside ScaleX is a proposal you approve.",
  "A number on any screen says where it came from: measured, stated by you, estimated, or worked out from other facts.",
];

/**
 * The block of Lex's prompt that holds the guide: the same text for every
 * business and every turn, so it is sent once and then read from cache.
 */
export function guideText(): string {
  const lines: string[] = [
    "THE GUIDE TO SCALEX (the product itself; the same for every business):",
    "",
    ...EVERYWHERE.map((line) => `- ${line}`),
    "",
    "Screens, each with its path:",
  ];
  for (const s of GUIDE) {
    lines.push(`- ${s.name} [${s.route}] (${s.place}): ${s.what}`);
    for (const h of s.how ?? []) lines.push(`    - ${h}`);
  }
  lines.push("", "Charts, each with its path and the question it answers:");
  for (const key of FIGURE_KEYS) lines.push(`- [${figurePath(key)}] ${CHART_ANSWERS[key]}`);
  return lines.join("\n");
}

/** Pure: the screen an address belongs to (its own, or the one it is a page of), or null. */
export function screenFor(path: string | null | undefined): GuideScreen | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  const clean = path.split(/[?#]/)[0] ?? "";
  let best: GuideScreen | null = null;
  for (const s of GUIDE) {
    if (clean === s.route || clean.startsWith(`${s.route}/`)) {
      if (best === null || s.route.length > best.route.length) best = s;
    }
  }
  return best;
}

const CITATION = /\[(\/[a-z0-9/_-]*)\]/gi;

/** Pure: the chart a cited path names ("/charts/cash"), or null. */
const chartAt = (path: string | undefined): FigureKey | null =>
  FIGURE_KEYS.find((key) => figurePath(key) === path) ?? null;

/** Pure: whether a reply cites that card; the conversation then draws it under the words. */
export const showsPages = (text: string): boolean =>
  [...text.matchAll(CITATION)].some((m) => m[1] === OWN_PAGES_PATH);

/** Pure: the screen a cited path opens: its own, Charts for a chart's, Connected platforms for the pages. */
const screenAt = (path: string | undefined): GuideScreen | undefined => {
  const route =
    chartAt(path) !== null ? "/charts" : path === OWN_PAGES_PATH ? "/connections" : path;
  return GUIDE.find((s) => s.route === route);
};

/**
 * Pure: the chart to draw under a reply: the first one it cites, and only that
 * one. Null when it cites none, or one that does not exist.
 */
export function chartIn(text: string): FigureKey | null {
  for (const m of text.matchAll(CITATION)) {
    const key = chartAt(m[1]);
    if (key !== null) return key;
  }
  return null;
}

/**
 * Pure: the screens a reply names by their path in square brackets
 * ("[/connections]"), in order, each once; a chart's path is the Charts
 * screen. Only a path of the guide counts: whatever else a model writes in
 * brackets is never made into a link.
 */
export function linksIn(text: string): GuideScreen[] {
  const out: GuideScreen[] = [];
  for (const m of text.matchAll(CITATION)) {
    const screen = screenAt(m[1]);
    if (screen && !out.includes(screen)) out.push(screen);
  }
  return out;
}

/** Pure: a reply's words without the paths it cites (they are drawn as buttons under it). */
export function withoutCitations(text: string): string {
  return text
    .replace(CITATION, (whole, path: string) => (screenAt(path) ? "" : whole))
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "");
}
