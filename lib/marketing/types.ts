// The marketing plan above the single pieces (TASKS-MARKETING M-1): for the next
// four weeks, who first, with what offer, where, for how much, one test, and
// the day the results are read. Code chooses from the business's own facts and
// figures; every choice carries what it rests on, and what is not known is one
// question to answer, never a guess. Shared by the engine, the API and the
// screen, so it imports nothing that only runs on the server.

import type { Money } from "../core/money";

/** What a choice rests on: a fact the owner gave, or a figure that was measured. */
export interface Because {
  kind: "answer" | "measured" | "worked_out";
  /** The fact's key, or the measurement's; the screen links an answer to it. */
  key: string;
  /** Catalogue key under marketingPlan.because, with its values. Never English text. */
  say: string;
  values?: Readonly<Record<string, string | number>>;
}

/** Something the plan can't choose without: one question, asked in place. */
export interface Missing {
  part: PlanPart;
  /** The bank question that would settle it, and the fact it writes. */
  question_id: string;
  field_key: string;
  /** The question has an answer that doesn't settle it, so that answer is opened to be changed. */
  answered?: true;
  /** Answers in the owner's own words that couldn't settle it, each quoted. */
  because?: readonly Because[];
}

export type PlanPart = "goal" | "audience" | "offer" | "channels" | "money" | "test";

export interface Choice<T> {
  value: T;
  because: readonly Because[];
}

/** A channel's key as the calendar knows it (lib/content/plan.ts), and the owner's name for it. */
export interface PlanChannel {
  channel: string;
  name: string;
  /** Pieces a week, held to the hours the owner has. */
  per_week: number;
}

/** What each piece of the calendar is for: the funnel's three stages, seen, trusted, bought (./funnel). */
export type PieceJob = "get_noticed" | "build_trust" | "ask_for_the_sale";

export interface PlanMoney {
  /** What is left of a first order after its costs: the most a new customer may cost. */
  profit_per_order: Money | null;
  /** Return on ad spend at which an ad earns back what it costs (1 / margin). */
  break_even_roas: number | null;
  /** The whole test's budget, all of which may be lost. Null: this plan spends nothing on ads. */
  test_budget: Money | null;
  /** The owner's own monthly limit it is held under, when they gave one. */
  ceiling: Money | null;
}

/** Set before it starts: what changes, and the lines that call it. */
export interface PlanTest {
  /** Catalogue key under marketingPlan.test.what, with values. */
  what: string;
  values: Readonly<Record<string, string | number>>;
  measure: "orders" | "enquiries" | "visits" | "roas";
  pass_at_least: number;
  /** Under this many it stops; 0 when no number is few enough to say so. */
  stop_below: number;
  /** The lines stand where chance alone seldom gets (chance.ts). A plan stored without it keeps its own words. */
  lines?: "chance";
  /** The test before it, of the same thing, was too close to call: so is this one, and it stops. */
  again?: true;
  /** ISO day. */
  read_on: string;
}

/** What the business's own pages held when the plan was drawn up. */
export type AccountStart = "empty" | "running";

/** Why the pieces are shared out as they are, and whether an ad may run yet (M-8). */
export interface PlanFunnel {
  /** Null: nobody has said, and nothing was published from here. */
  account: AccountStart | null;
  /** held: the money is there, but there is nothing to see behind the ad yet. */
  ad: "held" | "planned" | "none";
  because: readonly Because[];
}

export interface MarketingPlanBody {
  version: 1;
  /** ISO days, four weeks. */
  from: string;
  to: string;
  goal: Choice<{ field_key: string; text: string }> | null;
  audience: Choice<{ text: string; near_km: number | null }> | null;
  offer: Choice<{
    offer_id: string;
    name: string;
    /** How it is put forward without a discount. */
    way: "as_it_is" | "bundle" | "first_visit" | "guarantee";
  }> | null;
  channels: Choice<{
    main: PlanChannel;
    second: PlanChannel | null;
    /** Left alone for these four weeks, each with its own reason. */
    leave: readonly { channel: string; name: string; because: Because }[];
  }> | null;
  money: Choice<PlanMoney> | null;
  /** How many pieces of each job over the four weeks. */
  jobs: Readonly<Record<PieceJob, number>>;
  /** M-8: what the stages were weighed on; absent on a plan stored before it. */
  funnel?: PlanFunnel;
  test: Choice<PlanTest> | null;
  /** What holds the business back, in the owner's own words: to weigh beside the plan. No choice rests on it. */
  holds_back?: { field_key: string; text: string };
  missing: readonly Missing[];
}

/** What a test's result says to do; not_run when no ad ran, which says nothing about the ad. */
export type TestVerdict = "keep" | "change" | "stop" | "not_run";

/** The test read on its day (lib/marketing/result). */
export interface TestResult {
  /** Null when it never ran. */
  orders: number | null;
  verdict: TestVerdict;
  /** Counted by a connection, or the owner's own number. */
  source: "measured" | "owner";
}

export type PlanStatus = "draft" | "approved" | "ended" | "replaced";

/** GET /api/marketing-plan answers { plan: MarketingPlanView | null, can_decide: boolean }. */
export interface MarketingPlanView {
  id: string;
  status: PlanStatus;
  body: MarketingPlanBody;
  created_at: string;
  approved_at: string | null;
  /** Something the plan rests on has changed since it was drawn up. */
  outdated: boolean;
  /** Its four weeks are over. */
  over: boolean;
  /** How the test came out, once it has been read. */
  result: TestResult | null;
  /** The day to read the test has come, and no connection could count it: the owner is asked. */
  result_due: boolean;
}
