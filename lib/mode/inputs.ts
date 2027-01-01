// Assembling ModeDecisionInputs from the profile — Session H (P1-42).
//
// §9 keeps the input set explicit and small; this module is the only
// place that knows which field keys feed the decision. Missing fields
// become honest nulls/defaults, never invented values — the deferral
// rule (completeness) is what guards against deciding on too little.

import type { EnumValue } from "../core/enum-value";
import { OTHER_CODE } from "../core/enum-value";
import type { Money } from "../core/money";
import { isOwnersKind, kindFor, nearestKey } from "../core/own-words";
import { readCurrentField } from "../profile/field-store";
import { computeCompleteness } from "../scorer/completeness";
import { applicableQuestions } from "../resolver/applicability";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { and, eq, isNull, inArray } from "drizzle-orm";
import type { ModeDecisionInputs } from "./decide";

const asCode = (v: unknown): string | null => {
  if (typeof v === "string" && v !== "") return v;
  if (v !== null && typeof v === "object" && typeof (v as EnumValue).code === "string") {
    return (v as EnumValue).code;
  }
  return null;
};

const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const asBoolean = (v: unknown): boolean => v === true;

function monthsSince(iso: string | null): number | null {
  if (!iso) return null;
  const start = Date.parse(iso);
  if (!Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((Date.now() - start) / (30.44 * 86_400_000)));
}

/** Mean confidence over responded core-question fields (§9 data_confidence). */
async function coreDataConfidence(profileId: string): Promise<number> {
  const core = (await applicableQuestions(profileId)).filter((q) => q.priority === "core");
  if (core.length === 0) return 0;
  const keys = core.map((q) => q.writes_to);
  const rows = await db
    .select({ confidence: fieldRecords.confidence, status: fieldRecords.status })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        inArray(fieldRecords.field_key, keys),
        isNull(fieldRecords.superseded_at),
      ),
    );
  const responded = rows.filter(
    (r) => r.status === "answered" || r.status === "inferred" || r.status === "unknown",
  );
  if (responded.length === 0) return 0;
  const sum = responded.reduce((a, r) => a + Number(r.confidence), 0);
  return sum / responded.length;
}

/**
 * §9 employee_count from 1.6's team size and 9.2's rows (audit S7). The
 * team size counts everyone "including you"; every 9.2 row engaged as
 * "owner" is an owner too, not staff — three co-owners are a team of
 * three with no employees. So is a "partner": the question says that is
 * someone who owns part of the business (TASKS-TEDI 40). Those rows are roles, not people (one owner can
 * hold two), so they never cancel out staff the list names: any "employee"
 * row means at least one. With no team size, the rows engaged as
 * "employee" are the count, and so are those in the owner's own words
 * ("other"), until the owner says which they are: the wait is the safe side.
 */
export function employeeCount(
  teamSize: number | null,
  engagements: readonly (string | null)[] | null,
): number {
  const owners = (engagements ?? []).filter((e) => e === "owner" || e === "partner").length;
  const employees = (engagements ?? []).filter((e) => e === "employee").length;
  if (teamSize === null)
    return employees + (engagements ?? []).filter((e) => e === OTHER_CODE).length;
  return Math.max(employees > 0 ? 1 : 0, teamSize - Math.max(1, owners));
}

/**
 * 9.2's engagement codes, one per row; null when the team list was never given.
 * Own words are the code the owner said yes to, and "other" until then: what
 * they are merely nearest to counts nobody in or out.
 */
async function staffEngagements(profileId: string): Promise<(string | null)[] | null> {
  const marker = await readCurrentField<unknown>(profileId, "operations.staff");
  if (!marker || marker.status !== "answered" || marker.value === null) return null;
  const ids = (marker.value as { entity_ids?: unknown }).entity_ids;
  if (!Array.isArray(ids)) return null;
  return Promise.all(
    ids
      .filter((id): id is string => typeof id === "string")
      .map(async (id) => {
        const key = `operations.${id}.engagement`;
        const f = await readCurrentField<unknown>(profileId, key);
        if (!f || f.status !== "answered") return null;
        if (asCode(f.value) !== OTHER_CODE) return asCode(f.value);
        const beside = await readCurrentField<unknown>(profileId, nearestKey(key));
        const kind = kindFor(key, (k) => (k === key ? f : k === nearestKey(key) ? beside : null));
        return isOwnersKind(kind) ? kind.code : OTHER_CODE;
      }),
  );
}

export interface AssembledInputs {
  inputs: ModeDecisionInputs;
  /** marketing.monthly_ad_spend in minor units, when given — feeds the 8-week rule. */
  ad_spend_minor: number | null;
}

export async function assembleInputs(profileId: string): Promise<AssembledInputs> {
  const [
    stage,
    generates,
    orders,
    founded,
    teamSize,
    adStatus,
    adSpend,
    support,
    automations,
    completeness,
    confidence,
    engagements,
  ] = await Promise.all([
    readCurrentField<unknown>(profileId, "identity.stage"),
    readCurrentField<unknown>(profileId, "revenue.generates_revenue"),
    readCurrentField<unknown>(profileId, "revenue.order_count_monthly"),
    readCurrentField<unknown>(profileId, "identity.founded"),
    readCurrentField<unknown>(profileId, "identity.team_size"),
    readCurrentField<unknown>(profileId, "marketing.advertising_status"),
    readCurrentField<unknown>(profileId, "marketing.monthly_ad_spend"),
    readCurrentField<unknown>(profileId, "operations.has_support_process"),
    readCurrentField<unknown>(profileId, "tooling.has_automations"),
    computeCompleteness(profileId),
    coreDataConfidence(profileId),
    staffEngagements(profileId),
  ]);

  const teamSizeValue = asNumber(teamSize?.value ?? null);
  const spend = (adSpend?.value ?? null) as Money | null;

  return {
    inputs: {
      stage: asCode(stage?.value ?? null),
      has_revenue: asCode(generates?.value ?? null) === "yes",
      monthly_order_count: asNumber(orders?.value ?? null),
      months_operating: monthsSince(typeof founded?.value === "string" ? founded.value : null),
      // team_size includes the owner (1.6 asks "including you") and every
      // co-owner 9.2 lists; §9's employee_count counts none of them.
      employee_count: employeeCount(teamSizeValue, engagements),
      has_active_ad_spend: asCode(adStatus?.value ?? null) === "yes",
      has_customer_support_process: asBoolean(support?.value ?? null),
      has_existing_automations: asBoolean(automations?.value ?? null),
      data_confidence: confidence,
      completeness: completeness.overall,
    },
    ad_spend_minor:
      spend !== null && typeof spend === "object" && typeof spend.amount_minor === "number"
        ? spend.amount_minor
        : null,
  };
}
