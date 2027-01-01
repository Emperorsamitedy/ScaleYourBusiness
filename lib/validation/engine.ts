// Validation engine — P0-78/81 (steps 32-33).
//
// Runs on EVERY field write, never as a batch: field-store calls
// runValidationForWrite after each committed write (dynamic import there
// breaks the module cycle — this module reads back through the store).
// Only rules whose trigger prefixes match the written key re-evaluate,
// so an unrelated write costs nothing.
//
// Lifecycle per rule: firing with no open finding → insert; clean with
// an open finding → auto-resolve; firing while already open → leave the
// original detection in place (first detection is the honest timestamp),
// unless it quotes words the owner has since replaced: then it closes and a
// new one opens with what they say now.
// Resolved findings accumulate as history — the open-uniqueness partial
// index allows the same rule to fire again later.

import { logSafeError } from "../core/log-safe";
import { kindFor } from "../core/own-words";
import { isOwnersAnswer } from "../core/source-ref";
import { and, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import { db } from "../../db";
import { costItems, fieldRecords, offers, suppliers, validationFindings } from "../../db/schema";
import { readOwnersChoices } from "../profile/choices";
import { listKeysOf, rowsStillNamed } from "../profile/named-rows";
import type { RuleContext } from "./rules";
import { RULES, RULES_VERSION } from "./rules";

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface FindingResolution {
  resolved_at: string;
  method: "owner_corrected" | "owner_confirmed" | "auto_resolved" | "dismissed";
  note: string | null;
}

/** The owner's words a finding's message quotes; "" when it quotes none. */
const quoted = (message: unknown): string => {
  const words = (message as { args?: { words?: unknown } } | null)?.args?.words;
  return typeof words === "string" ? words : "";
};

function contextFor(profileId: string): RuleContext {
  /** A row its list's answer no longer names is history (lib/profile/named-rows). */
  const stillNamed = async (spine: string, rows: readonly { id: string }[]) => {
    const table = spine === "costs" ? "cost_items" : spine;
    const keys = listKeysOf(table);
    if (keys.length === 0 || rows.length === 0) return [...rows];
    const [answers, buckets] = await Promise.all([
      db
        .select({
          key: fieldRecords.field_key,
          status: fieldRecords.status,
          value: fieldRecords.value,
        })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            inArray(fieldRecords.field_key, keys),
            isNull(fieldRecords.superseded_at),
          ),
        ),
      table === "cost_items"
        ? db
            .select({ id: costItems.id, bucket: costItems.bucket })
            .from(costItems)
            .where(eq(costItems.profile_id, profileId))
        : [],
    ]);
    const bucketOf = new Map<string, string>(buckets.map((b) => [b.id, b.bucket]));
    return rowsStillNamed(
      table,
      rows,
      (key) => answers.find((a) => a.key === key),
      (row) => bucketOf.get(row.id) ?? "",
    );
  };
  return {
    async scalar(key) {
      const rows = await db
        .select({
          value: fieldRecords.value,
          status: fieldRecords.status,
          source: fieldRecords.source,
        })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            eq(fieldRecords.field_key, key),
            isNull(fieldRecords.superseded_at),
          ),
        );
      const row = rows[0];
      return isOwnersAnswer(row) ? row.value : null;
    },
    async kind(key) {
      return kindFor(key, await readOwnersChoices(profileId, [key]));
    },
    async observedAt(key) {
      const rows = await db
        .select({
          observed_at: fieldRecords.observed_at,
          status: fieldRecords.status,
          source: fieldRecords.source,
        })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            eq(fieldRecords.field_key, key),
            isNull(fieldRecords.superseded_at),
          ),
        );
      const row = rows[0];
      return isOwnersAnswer(row) ? row.observed_at : null;
    },
    async entities(spine) {
      const rows = await db
        .select({ key: fieldRecords.field_key, value: fieldRecords.value })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            like(fieldRecords.field_key, `${spine}.%`),
            isNull(fieldRecords.superseded_at),
            eq(fieldRecords.status, "answered"),
          ),
        );
      const byEntity = new Map<string, Record<string, unknown>>();
      for (const row of rows) {
        // spine.<uuid>.<subKey...> — scalar keys under the same prefix
        // (e.g. costs.gross_margin) have no uuid segment and are skipped.
        const rest = row.key.slice(spine.length + 1);
        const dot = rest.indexOf(".");
        if (dot < 0) continue;
        const entityId = rest.slice(0, dot);
        if (!UUID_SEGMENT.test(entityId)) continue;
        const subKey = rest.slice(dot + 1);
        const bucket = byEntity.get(entityId) ?? {};
        bucket[subKey] = row.value;
        byEntity.set(entityId, bucket);
      }
      const kept = await stillNamed(
        spine,
        [...byEntity.keys()].map((id) => ({ id })),
      );
      return new Map(kept.map(({ id }) => [id, byEntity.get(id)!]));
    },
    async entityCount(spine) {
      const table = spine === "offers" ? offers : suppliers;
      const rows = await db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.profile_id, profileId));
      return (await stillNamed(spine, rows)).length;
    },
    async products() {
      const rows = await db
        .select({ id: offers.id })
        .from(offers)
        .where(and(eq(offers.profile_id, profileId), eq(offers.kind, "physical")))
        .orderBy(offers.created_at, offers.id);
      return (await stillNamed("offers", rows)).map((r) => r.id);
    },
    saidRight: (ruleId) => confirmedKeys(profileId, ruleId),
    now: () => new Date(),
  };
}

/** The answers the owner was asked about by this rule and said are right, by their keys. */
export async function confirmedKeys(profileId: string, ruleId: string): Promise<Set<string>> {
  const rows = await db
    .select({ keys: validationFindings.field_keys, resolution: validationFindings.resolution })
    .from(validationFindings)
    .where(
      and(
        eq(validationFindings.profile_id, profileId),
        eq(validationFindings.rule_id, ruleId),
        isNotNull(validationFindings.resolution),
      ),
    );
  return new Set(
    rows
      .filter((r) => (r.resolution as FindingResolution | null)?.method === "owner_confirmed")
      .flatMap((r) => r.keys as string[]),
  );
}

/**
 * Re-evaluate every rule triggered by a write to `fieldKey` and reconcile
 * the open-findings table with the result. Failures are contained — a
 * validation bug must never turn into a failed profile write.
 */
export async function runValidationForWrite(
  profileId: string,
  fieldKey: string,
  /** Only these rules, for a caller that isn't a write (the report, as it starts). */
  only?: readonly string[],
): Promise<void> {
  const triggered = RULES.filter(
    (r) => r.triggers.some((t) => fieldKey.startsWith(t)) && (!only || only.includes(r.id)),
  );
  if (triggered.length === 0) return;
  const ctx = contextFor(profileId);
  for (const rule of triggered) {
    try {
      const firing = await rule.evaluate(ctx);
      const open = await db
        .select({ id: validationFindings.id, message: validationFindings.message })
        .from(validationFindings)
        .where(
          and(
            eq(validationFindings.profile_id, profileId),
            eq(validationFindings.rule_id, rule.id),
            isNull(validationFindings.resolution),
          ),
        );
      const before = open[0];
      const reworded =
        firing !== null && before !== undefined && quoted(before.message) !== quoted(firing);
      if (before && (!firing || reworded)) {
        const resolution: FindingResolution = {
          resolved_at: new Date().toISOString(),
          method: "auto_resolved",
          note: null,
        };
        await db
          .update(validationFindings)
          .set({ resolution })
          .where(and(eq(validationFindings.id, before.id), isNull(validationFindings.resolution)));
      }
      if (firing && (!before || reworded)) {
        await db
          .insert(validationFindings)
          .values({
            profile_id: profileId,
            kind: rule.kind,
            severity: rule.severity,
            field_keys: firing.field_keys,
            rule_id: rule.id,
            rule_version: RULES_VERSION,
            // L-4a: the figures beside the English, for the reader's language.
            message: firing.args
              ? { en: firing.message, args: firing.args }
              : { en: firing.message },
          })
          // A racing writer may have inserted the same open finding; the
          // partial unique index arbitrates and losing is fine.
          .onConflictDoNothing();
      }
    } catch (error) {
      // Contained by design; the write has already committed.
      console.error(
        JSON.stringify({
          msg: "validation rule failed",
          profile_id: profileId,
          rule_id: rule.id,
          ...logSafeError(error),
        }),
      );
    }
  }
}

/** Open findings for a profile, newest first. */
export async function openFindings(profileId: string) {
  return db
    .select()
    .from(validationFindings)
    .where(and(eq(validationFindings.profile_id, profileId), isNull(validationFindings.resolution)))
    .orderBy(sql`${validationFindings.detected_at} DESC`);
}

/** Persist a resolution on an open finding (P0-84). */
export async function resolveFinding(
  findingId: string,
  method: FindingResolution["method"],
  note: string | null,
): Promise<void> {
  const resolution: FindingResolution = {
    resolved_at: new Date().toISOString(),
    method,
    note,
  };
  await db
    .update(validationFindings)
    .set({ resolution })
    .where(and(eq(validationFindings.id, findingId), isNull(validationFindings.resolution)));
}
