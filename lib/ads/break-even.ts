// Where an ad breaks even, from the business's own margin (TASKS-MARKETING
// M-3, M-5). A sale keeps its margin, so an ad has earned back what it cost
// when its attributed sales × margin equal the spend: a return of 1 ÷ margin.
// At a 25% margin that is 4.00, and one fixed line for every business would
// put more money into ads that lose it.
//
//   the margin   the simulator's reading (lib/simulate/model marginInput):
//                worked out from prices and costs, or the owner's own answer.
//                When both are on record and differ, the careful one is used
//                each way: a pause needs a loss at the higher of the two, more
//                spend needs a profit at the lower.
//   per sale     what every sale costs besides the product (card fees,
//                packing: question 5.2) comes off the margin first, as the
//                marketing plan does. At 65% before and 46.5% after them,
//                break-even is 2.15 and not 1.54
//   whose        the offer an ad sells, when ScaleX built the ad from an item
//                about one offer with a known margin; else the business's
//   more spend   from 1.25 times break-even: ScaleX's own line, not a
//                figure anybody measured. In between, nothing is suggested
//   no margin    no more spend is suggested. Below a return of 1.00 an ad
//                loses money at any margin, so that pause stays
//
// Every comparison is a cross-product of integers (hard rule 1), so a return
// exactly on a line lands on it. The sentences are the "queueWords.adWhy"
// catalogue's English: a proposal stores them, and the queue reads them back
// in the reader's language. Read-only; no model call.

import { and, eq, isNotNull, isNull, like, or } from "drizzle-orm";
import { db } from "../../db";
import {
  accounts,
  adBuilds,
  businessProfiles,
  contentItems,
  costItems,
  fieldRecords,
  offers,
} from "../../db/schema";
import { isOwnersAnswer } from "../core/source-ref";
import type { Assumption } from "../diagnosis/recommendations";
import { computeEconomics, saleCostsBp, uncountedSaleCosts } from "../economics/unit-economics";
import { englishTr } from "../i18n/tr";
import type { FieldRecordRow } from "../profile/field-codec";
import { rowToField } from "../profile/field-codec";
import { rowsStillNamed } from "../profile/named-rows";
import type { MarginRaw } from "../simulate/model";
import { marginInput } from "../simulate/model";
import type { AdMargin, Returned } from "./margin";
import { WHOLE_BP, breakEvenReturn, losesMoney, marginPoints, raiseFrom } from "./margin";

export * from "./margin";

const MARGIN_KEY = "costs.gross_margin";

/** Pure: a margin on record as the ads read it; null when none is, or it isn't a share of the price. */
export function adMarginOf(raw: MarginRaw, offer: string | null = null): AdMargin | null {
  const range = marginInput(raw).range;
  if (range === null || range.high > 1) return null;
  const bp = (points: number | null) => (points === null ? null : Math.round(points * 100));
  return {
    low_bp: Math.round(range.low * WHOLE_BP),
    high_bp: Math.round(range.high * WHOLE_BP),
    offer,
    sale_costs_bp: bp(raw.sale_costs_pct ?? null) ?? 0,
    stated_bp: bp(raw.stated_pct),
    computed_bp: bp(raw.computed_pct),
    ...(typeof raw.sale_costs_uncounted === "string"
      ? { uncounted: raw.sale_costs_uncounted }
      : {}),
  };
}

/* ── the card's words ── */

export type WhyAsked = "pause" | "more" | "asked";

/** Pure: the margin the decision was taken on. */
const usedBp = (margin: AdMargin, asked: WhyAsked) =>
  asked === "pause" ? margin.high_bp : margin.low_bp;

/** Pure: why, in one line with the sum in it; then whose margin and which, when there is a choice. */
export function whyAssumptions(
  w: Returned & { roas: number | null },
  margin: AdMargin | null,
  asked: WhyAsked,
): Assumption[] {
  const t = englishTr("queueWords");
  const line = (statement: string, source: Partial<Assumption> = {}): Assumption => ({
    statement,
    value: null,
    source_field: null,
    sensitivity: "high",
    ...source,
  });
  if (margin === null) {
    return [
      line(
        asked === "pause" && losesMoney(w, null)
          ? t("adWhy.lossAtAny", { even: "1.00" })
          : t("adWhy.notKnown"),
      ),
    ];
  }
  const bp = usedBp(margin, asked);
  const even = breakEvenReturn(bp);
  const from = raiseFrom(margin);
  const values = {
    margin: marginPoints(bp),
    whole: "100",
    even: even === null ? "" : even.toFixed(2),
    roas: w.roas === null ? "-" : w.roas.toFixed(2),
  };
  const sum =
    even === null
      ? t("adWhy.never", { margin: values.margin })
      : asked === "pause" && losesMoney(w, margin)
        ? t("adWhy.loses", values)
        : asked === "more" && from !== null
          ? t("adWhy.more", { ...values, from: from.toFixed(2) })
          : t("adWhy.sum", values);
  // Where the margin came from: worked out from prices and costs, or the owner's own answer.
  const before = bp + margin.sale_costs_bp;
  const computed = margin.computed_bp !== null && margin.computed_bp === before;
  const out = [
    line(sum, computed ? { measured: t("adWhy.fromPrices") } : { source_field: MARGIN_KEY }),
  ];
  if (margin.sale_costs_bp > 0) {
    out.push(
      line(
        t("adWhy.saleCosts", {
          margin: marginPoints(bp),
          before: marginPoints(before),
          costs: marginPoints(margin.sale_costs_bp),
        }),
        { source_field: "costs.variable", sensitivity: "medium" },
      ),
    );
  }
  if (margin.uncounted !== undefined) {
    out.push(
      line(
        margin.uncounted === ""
          ? t("adWhy.uncounted")
          : t("adWhy.uncountedNamed", { names: margin.uncounted }),
        { source_field: "costs.variable" },
      ),
    );
  }
  if (margin.offer !== null) {
    out.push(
      line(t("adWhy.offer", { name: margin.offer }), {
        measured: t("adWhy.fromPrices"),
        sensitivity: "medium",
      }),
    );
  }
  if (margin.low_bp !== margin.high_bp) {
    out.push(
      line(
        t("adWhy.two", {
          stated: marginPoints(margin.stated_bp ?? before),
          computed: marginPoints(margin.computed_bp ?? before),
        }),
        { source_field: MARGIN_KEY, sensitivity: "medium" },
      ),
    );
  }
  return out;
}

/** Pure: the proposal's break-even condition. */
export function breakEvenCondition(margin: AdMargin | null, asked: WhyAsked): string {
  const t = englishTr("queueWords");
  if (margin === null) return t("adWhy.conditionNotKnown");
  const bp = usedBp(margin, asked);
  const even = breakEvenReturn(bp);
  return even === null
    ? t("adWhy.never", { margin: marginPoints(bp) })
    : t("adWhy.condition", { even: even.toFixed(2), margin: marginPoints(bp) });
}

/* ── the reads ── */

export interface AdMargins {
  /** The business's own; null when none is on record. */
  business: AdMargin | null;
  /** The margin of what a campaign sells when ScaleX knows it, else the business's. */
  of(campaign: { platform?: string; campaign_ref: string }): AdMargin | null;
}

/** Pure: the one offer an item's evidence is about; null for none, or for several. */
export function offerOfItem(provenance: unknown): string | null {
  const evidence = (provenance as { evidence?: unknown } | null)?.evidence;
  if (!Array.isArray(evidence)) return null;
  const ids = new Set<string>();
  for (const key of evidence) {
    const m = typeof key === "string" ? /^offers\.([0-9a-f-]{36})\./.exec(key) : null;
    if (m) ids.add(m[1]!);
  }
  return ids.size === 1 ? [...ids][0]! : null;
}

/**
 * The margins one business's ads are judged by, from its current facts. The
 * economics engine does the sums over a view of those facts; nothing is
 * frozen or written, unlike the simulator's own snapshot.
 */
export async function loadAdMargins(profileId: string): Promise<AdMargins> {
  const [profile] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return { business: null, of: () => null };
  const [rows, spine, costs, builds] = await Promise.all([
    db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          isNull(fieldRecords.superseded_at),
          or(
            eq(fieldRecords.field_key, MARGIN_KEY),
            eq(fieldRecords.field_key, "revenue.order_count_monthly"),
            like(fieldRecords.field_key, "offers.%"),
            like(fieldRecords.field_key, "costs.%"),
          ),
        ),
      ),
    db
      .select({ id: offers.id, kind: offers.kind })
      .from(offers)
      .where(eq(offers.profile_id, profileId)),
    db
      .select({ id: costItems.id, kind: costItems.bucket })
      .from(costItems)
      .where(eq(costItems.profile_id, profileId)),
    db
      .select({ campaign_id: adBuilds.campaign_id, provenance: contentItems.provenance })
      .from(adBuilds)
      .innerJoin(contentItems, eq(contentItems.id, adBuilds.item_id))
      .where(and(eq(adBuilds.profile_id, profileId), isNotNull(adBuilds.campaign_id))),
  ]);
  const facts = new Map(
    rows.map((r) => [r.field_key, rowToField<unknown>(r as unknown as FieldRecordRow)]),
  );
  const economics = computeEconomics(
    {
      summary: {
        id: "current",
        profile_id: profileId,
        taken_at: new Date().toISOString(),
        content_hash: "",
        fact_count: facts.size,
        entity_count: spine.length + costs.length,
        reason: "manual",
      },
      facts,
      entities: [
        ...spine.map((o) => ({ spine: "offers" as const, id: o.id, kind: o.kind })),
        ...rowsStillNamed(
          "cost_items",
          costs,
          (key) => facts.get(key),
          (c) => c.kind,
        ).map((c) => ({ spine: "cost_items" as const, id: c.id, kind: c.kind as string })),
      ],
    },
    profile.currency,
  );
  const stated = facts.get(MARGIN_KEY);
  const statedPct =
    stated && isOwnersAnswer(stated) && stated.value !== null && stated.value !== ""
      ? Number(stated.value)
      : NaN;
  const business = adMarginOf({
    computed_pct: economics.blended_margin_pct?.value ?? null,
    computed_formula: null,
    stated_pct: Number.isFinite(statedPct) ? statedPct : null,
    stated_basis: null,
    sale_costs_pct: saleCostsBp(economics) / 100,
    sale_costs_uncounted: uncountedSaleCosts(economics),
  });
  const sold = new Map<string, AdMargin>();
  for (const b of builds) {
    const id = offerOfItem(b.provenance);
    const offer = id === null ? undefined : economics.offers.find((o) => o.offer_id === id);
    if (!offer?.margin_pct || b.campaign_id === null) continue;
    const margin = adMarginOf(
      {
        computed_pct: offer.margin_pct.value,
        computed_formula: null,
        stated_pct: null,
        stated_basis: null,
        sale_costs_pct: saleCostsBp(economics, id) / 100,
        sale_costs_uncounted: uncountedSaleCosts(economics),
      },
      offer.name,
    );
    if (margin) sold.set(b.campaign_id, margin);
  }
  return {
    business,
    // ScaleX builds ads on Meta only: another platform's campaign with that number is another campaign.
    of: (c) => ((c.platform ?? "meta") === "meta" ? sold.get(c.campaign_ref) : null) ?? business,
  };
}
