// Session Q — the rules of data-model §7, each with a passing and a
// firing case (P0-80). Every scenario is driven through writeField alone:
// a finding appearing here proves the engine runs on every field write,
// not as a batch (P0-81). Auto-resolution and persisted resolutions
// (P0-84) are asserted the same way.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  fieldRecords,
  offers,
  suppliers,
  validationFindings,
} from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { nearestKey, nearestNote } from "../core/own-words";
import type { NearestSays } from "../core/own-words";
import { writeField } from "../profile/field-store";
import { trFor } from "../i18n/server-tr";
import { confirmedKeys, resolveFinding, runValidationForWrite } from "./engine";
import { RULES, RULES_VERSION } from "./rules";
import { findingWords } from "./words";

const HUF = "HUF";
const createdAccounts: string[] = [];
const createdProfiles: string[] = [];

async function newProfile(): Promise<string> {
  const [account] = await db
    .insert(accounts)
    .values({ reporting_currency: HUF, locale: "hu-HU" })
    .returning();
  if (!account) throw new Error("account insert failed");
  const [profile] = await db
    .insert(businessProfiles)
    .values({ account_id: account.id, schema_version: "1.0.0" })
    .returning();
  if (!profile) throw new Error("profile insert failed");
  createdAccounts.push(account.id);
  createdProfiles.push(profile.id);
  return profile.id;
}

/** Write an answered owner fact — the ONLY way scenarios touch the DB. */
async function w(
  profileId: string,
  key: string,
  value: unknown,
  observedAt?: string,
): Promise<void> {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: observedAt ? isoDateTime(observedAt) : at,
      recorded_at: at,
    }),
  );
}

async function open(profileId: string, ruleId: string) {
  const rows = await db
    .select()
    .from(validationFindings)
    .where(
      and(
        eq(validationFindings.profile_id, profileId),
        eq(validationFindings.rule_id, ruleId),
        isNull(validationFindings.resolution),
      ),
    );
  return rows[0] ?? null;
}

async function latest(profileId: string, ruleId: string) {
  const rows = await db
    .select()
    .from(validationFindings)
    .where(
      and(eq(validationFindings.profile_id, profileId), eq(validationFindings.rule_id, ruleId)),
    );
  return rows[rows.length - 1] ?? null;
}

const money = (major: number) => ({ amount_minor: major * 100, currency: HUF });
const uuid = () => crypto.randomUUID();

afterAll(async () => {
  for (const id of createdProfiles) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, id));
    await db.delete(suppliers).where(eq(suppliers.profile_id, id));
    await db.delete(offers).where(eq(offers.profile_id, id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, id));
  }
  for (const id of createdAccounts) {
    await db.delete(accounts).where(eq(accounts.id, id));
  }
});

describe("the rule set is declarative and versioned (P0-78/79)", () => {
  it("carries eleven rules and a version", () => {
    expect(RULES).toHaveLength(11);
    expect(RULES_VERSION).toBe("1.4.0");
    for (const rule of RULES) {
      expect(rule.triggers.length).toBeGreaterThan(0);
    }
  });
});

describe("margin_mismatch", () => {
  it("passes while inputs are consistent, fires on a >10pt gap, auto-resolves", async () => {
    const p = await newProfile();
    await w(p, "costs.gross_margin", 20);
    expect(await open(p, "margin_mismatch")).toBeNull(); // no offers yet — passing

    const o = uuid();
    await w(p, `offers.${o}.price`, money(4990));
    await w(p, `offers.${o}.cost_to_deliver`, money(2050)); // computed ≈ 59%
    const finding = await open(p, "margin_mismatch");
    expect(finding?.kind).toBe("contradiction");
    expect(finding?.rule_version).toBe(RULES_VERSION);
    expect((finding?.message as { en: string }).en).toContain("gross margin");

    await w(p, "costs.gross_margin", 59); // owner corrects — rule goes quiet
    expect(await open(p, "margin_mismatch")).toBeNull();
    const resolved = await latest(p, "margin_mismatch");
    expect((resolved?.resolution as { method: string }).method).toBe("auto_resolved");
  });

  it("weighs each offer by what it brings in, when the sales of all of them are known", async () => {
    const p = await newProfile();
    const [big, little] = [uuid(), uuid()];
    // Ten at 1,000 keeping 10% and ten at 10 keeping 90% leave about 11% of the takings, not 50%.
    await w(p, `offers.${big}.price`, money(100_000));
    await w(p, `offers.${big}.cost_to_deliver`, money(90_000));
    await w(p, `offers.${big}.volume_period`, 10);
    await w(p, `offers.${little}.price`, money(1_000));
    await w(p, `offers.${little}.cost_to_deliver`, money(100));
    await w(p, `offers.${little}.volume_period`, 10);
    await w(p, "costs.gross_margin", 11);
    expect(await open(p, "margin_mismatch")).toBeNull();
    await w(p, "costs.gross_margin", 50);
    expect((await open(p, "margin_mismatch"))?.message).toMatchObject({
      args: { stated: 50, computed: 11 },
    });
  });
});

// Levi's list of 30 December, point 6.
describe("product_costs_nothing", () => {
  const offer = async (p: string, kind: "physical" | "service", name: string, cost: number) => {
    const [row] = await db.insert(offers).values({ profile_id: p, kind }).returning();
    await w(p, `offers.${row!.id}.name`, name);
    await w(p, `offers.${row!.id}.price`, money(4990));
    await w(p, `offers.${row!.id}.cost_to_deliver`, money(cost));
    return `offers.${row!.id}.cost_to_deliver`;
  };

  it("asks about a thing that costs 0, and goes quiet once it has a cost", async () => {
    const p = await newProfile();
    await offer(p, "service", "Haircut", 0); // a service can cost nothing to give
    await offer(p, "physical", "Mug", 900);
    expect(await open(p, "product_costs_nothing")).toBeNull();

    const lamp = await offer(p, "physical", "Cube lamp", 0);
    const finding = await open(p, "product_costs_nothing");
    expect(finding).toMatchObject({ kind: "implausible", field_keys: [lamp] });
    const said = finding?.message as { en: string; args: Record<string, string> };
    expect(said.en).toContain("You told me Cube lamp costs you nothing.");
    // The catalogue holds the very same sentence.
    expect(trFor("en", "validationWords")("product_costs_nothing", said.args)).toBe(said.en);

    await w(p, lamp, money(1200));
    expect(await open(p, "product_costs_nothing")).toBeNull();

    // Several put down as 0 before this was asked: the report asks about them in one.
    await w(p, lamp, money(0));
    const vase = await offer(p, "physical", "Vase", 0);
    await resolveFinding((await open(p, "product_costs_nothing"))!.id, "dismissed", null);
    await runValidationForWrite(p, "offers.", ["product_costs_nothing"]);
    const both = await open(p, "product_costs_nothing");
    expect(both?.field_keys).toEqual([lamp, vase]);
    const two = both?.message as { en: string; args: Record<string, string> };
    expect(two.en).toContain("Cube lamp and other products cost you nothing");
    expect(trFor("en", "validationWords")("product_costs_nothing", two.args)).toBe(two.en);
  });

  it("never asks again about a 0 the owner said is right, but asks about the next one", async () => {
    const p = await newProfile();
    const gift = await offer(p, "physical", "Sticker", 0);
    await resolveFinding(
      (await open(p, "product_costs_nothing"))!.id,
      "owner_confirmed",
      "both are right",
    );
    await w(p, `offers.${gift.split(".")[1]}.volume_period`, 12);
    expect(await open(p, "product_costs_nothing")).toBeNull();
    expect(await confirmedKeys(p, "product_costs_nothing")).toEqual(new Set([gift]));

    const lamp = await offer(p, "physical", "Cube lamp", 0);
    const next = await open(p, "product_costs_nothing");
    expect((next?.message as { en: string }).en).toContain("Cube lamp costs you nothing");
    expect(next?.field_keys).toEqual([lamp]);
    const said = next?.message as { en: string; args: Record<string, string> };
    expect(trFor("en", "validationWords")("product_costs_nothing", said.args)).toBe(said.en);
  });
});

describe("revenue_vs_offers", () => {
  it("fires when offer arithmetic misses stated revenue by >20%", async () => {
    const p = await newProfile();
    const o = uuid();
    await w(p, "revenue.monthly_revenue", money(4_500_000));
    await w(p, `offers.${o}.price`, money(4990));
    await w(p, `offers.${o}.volume_period`, 100); // 499k vs 4.5M — fires
    expect((await open(p, "revenue_vs_offers"))?.kind).toBe("contradiction");

    await w(p, `offers.${o}.volume_period`, 900); // 4.49M — within 20%
    expect(await open(p, "revenue_vs_offers")).toBeNull();
  });
});

describe("costs_exceed_revenue", () => {
  it("fires only while the trend claims growth", async () => {
    const p = await newProfile();
    const c = uuid();
    await w(p, "revenue.monthly_revenue", money(10_000));
    await w(p, `costs.${c}.amount`, money(15_000));
    await w(p, `costs.${c}.cadence`, { code: "monthly" });
    expect(await open(p, "costs_exceed_revenue")).toBeNull(); // no trend — passing

    await w(p, "revenue.trend", { code: "growing" });
    expect((await open(p, "costs_exceed_revenue"))?.kind).toBe("implausible");

    await w(p, "revenue.trend", { code: "declining" });
    expect(await open(p, "costs_exceed_revenue")).toBeNull();
  });
});

describe("inventory_without_supplier", () => {
  it("fires on inventory with zero suppliers, clears when one is recorded", async () => {
    const p = await newProfile();
    await w(p, "offers.physical.holds_inventory", { code: "yes" });
    expect((await open(p, "inventory_without_supplier"))?.kind).toBe("gap");

    await db.insert(suppliers).values({ profile_id: p });
    await w(p, `suppliers.${uuid()}.name`, "Elderflower Bt.");
    expect(await open(p, "inventory_without_supplier")).toBeNull();
  });
});

describe("channel_without_revenue", () => {
  it("fires on a primary channel without any revenue figure", async () => {
    const p = await newProfile();
    await w(p, "channels.primary_id", { code: "webshop" });
    expect((await open(p, "channel_without_revenue"))?.kind).toBe("gap");

    await w(p, `channels.${uuid()}.revenue_monthly`, money(800_000));
    expect(await open(p, "channel_without_revenue")).toBeNull();
  });
  it("stays quiet when no single channel was named (TASKS-TEDI 154)", async () => {
    const p = await newProfile();
    await w(p, "channels.primary_id", { code: "all_of_them" });
    expect(await open(p, "channel_without_revenue")).toBeNull();
    await w(p, "channels.primary_id", { code: "other", label_raw: "word of mouth" });
    expect(await open(p, "channel_without_revenue")).toBeNull();
  });
});

describe("key_person_undocumented", () => {
  it("fires on single-point-of-failure with no SOPs", async () => {
    const p = await newProfile();
    await w(p, "service.key_person_dependency", { code: "single_point_of_failure" });
    expect(await open(p, "key_person_undocumented")).toBeNull(); // SOPs unknown — passing

    await w(p, "operations.has_sops", false);
    expect((await open(p, "key_person_undocumented"))?.kind).toBe("gap");

    await w(p, "operations.has_sops", true);
    expect(await open(p, "key_person_undocumented")).toBeNull();
  });
});

describe("stage_vs_revenue", () => {
  it("fires when an idea-stage business reports revenue", async () => {
    const p = await newProfile();
    await w(p, "identity.stage", { code: "idea" });
    expect(await open(p, "stage_vs_revenue")).toBeNull(); // no revenue claim — passing

    await w(p, "revenue.generates_revenue", { code: "yes" });
    const finding = await open(p, "stage_vs_revenue");
    expect(finding?.kind).toBe("contradiction");
    expect((finding?.message as { en: string }).en).toContain("idea");

    await w(p, "identity.stage", { code: "operating" });
    expect(await open(p, "stage_vs_revenue")).toBeNull();
  });
});

describe("launched_without_sales_answer", () => {
  it("puts the money question again when the stage moved on and its answer did not", async () => {
    const p = await newProfile();
    await w(p, "revenue.generates_revenue", { code: "not_launched" });
    for (const stage of ["preparing_to_launch", "paused"]) {
      await w(p, "identity.stage", { code: stage });
      expect(await open(p, "launched_without_sales_answer")).toBeNull();
    }
    await w(p, "identity.stage", { code: "recently_launched" });
    const finding = await open(p, "launched_without_sales_answer");
    expect(finding?.kind).toBe("contradiction");
    // The one field named is the one to correct: 4.1.
    expect(finding?.field_keys).toEqual(["revenue.generates_revenue"]);

    await w(p, "revenue.generates_revenue", { code: "no" });
    expect(await open(p, "launched_without_sales_answer")).toBeNull();
  });
});

describe("stale_financials", () => {
  it("fires when the newest revenue point is older than 90 days", async () => {
    const p = await newProfile();
    const old = new Date(Date.now() - 120 * 86_400_000).toISOString();
    await w(p, "revenue.monthly_revenue", money(2_000_000), old);
    expect((await open(p, "stale_financials"))?.kind).toBe("stale");

    await w(p, "revenue.monthly_revenue", money(2_100_000)); // fresh observation
    expect(await open(p, "stale_financials")).toBeNull();
  });
});

describe("single_supplier_top_offer", () => {
  it("fires on exactly one supplier with no alternative", async () => {
    const p = await newProfile();
    const s = uuid();
    await db.insert(suppliers).values({ profile_id: p });
    await w(p, `suppliers.${s}.has_alternative`, false);
    expect((await open(p, "single_supplier_top_offer"))?.kind).toBe("gap");

    await w(p, `suppliers.${s}.has_alternative`, true);
    expect(await open(p, "single_supplier_top_offer")).toBeNull();
  });

  it("holds back when the owner's own words say more than the one row (TASKS-TEDI 153)", async () => {
    const p = await newProfile();
    const [row] = await db
      .insert(suppliers)
      .values({ profile_id: p })
      .returning({ id: suppliers.id });
    const entity_ids = [row!.id];
    await w(p, `suppliers.${row!.id}.name`, "Nord");
    await w(p, "suppliers", { entity_ids, in_words: "Nord, and nine others I didn't list" });
    expect(await open(p, "single_supplier_top_offer")).toBeNull();
    // The words are that one name: it is a single supplier after all.
    await w(p, "suppliers", { entity_ids, in_words: "nord." });
    expect((await open(p, "single_supplier_top_offer"))?.kind).toBe("gap");
  });
});

describe("resolutions persist (P0-84)", () => {
  it("owner_confirmed sticks, and a resolved finding is never re-resolved", async () => {
    const p = await newProfile();
    await w(p, "identity.stage", { code: "idea" });
    await w(p, "revenue.generates_revenue", { code: "yes" });
    const finding = await open(p, "stage_vs_revenue");
    if (!finding) throw new Error("expected an open finding");

    await resolveFinding(finding.id, "owner_confirmed", "both are right");
    const after = await latest(p, "stage_vs_revenue");
    const resolution = after?.resolution as { method: string; note: string | null };
    expect(resolution.method).toBe("owner_confirmed");
    expect(resolution.note).toBe("both are right");
    expect(await open(p, "stage_vs_revenue")).toBeNull();

    // Second resolve is a no-op — the isNull guard protects history.
    await resolveFinding(finding.id, "dismissed", "should not overwrite");
    const final = await latest(p, "stage_vs_revenue");
    expect((final?.resolution as { method: string }).method).toBe("owner_confirmed");
  });
});

describe("answers in the owner's own words (TASKS-TEDI 185, 186)", () => {
  const own = (label_raw: string) => ({ code: "other", label_raw });
  const nearest = async (
    pid: string,
    key: string,
    code: string,
    says: NearestSays,
    said: string,
  ) => {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      pid,
      createField<unknown>({
        id: fieldId(nearestKey(key)),
        value: { code },
        status: "inferred",
        confidence: 0.5,
        source: { kind: "inferred", derived_from: [fieldId(key)], method: "nearest option" },
        observed_at: at,
        recorded_at: at,
        note: nearestNote(says, said),
      }),
    );
  };

  it("asks about the one person by their words when they plainly mean it, and not when loosely", async () => {
    const words = "only my brother could, and he lives abroad";
    const key = "service.key_person_dependency";
    for (const says of ["same_kind", "loosely"] as const) {
      const pid = await newProfile();
      await w(pid, key, own(words));
      await nearest(pid, key, "single_point_of_failure", says, words);
      await w(pid, "operations.has_sops", false);
      const found = await open(pid, "key_person_undocumented");
      expect(found !== null).toBe(says === "same_kind");
      if (found) {
        expect((found.message as { en: string }).en).toContain(words);
        expect(found.field_keys).toContain(nearestKey(key));
      }
    }
  });

  it("makes a month of a cost in own words, and says at least where one can't be read", async () => {
    const pid = await newProfile();
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    await w(pid, "revenue.monthly_revenue", money(1_000));
    await w(pid, "revenue.trend", { code: "growing" });
    await w(pid, `costs.${a}.amount`, money(600));
    await w(pid, `costs.${a}.cadence`, own("every week"));
    const first = await open(pid, "costs_exceed_revenue");
    expect((first!.message as { en: string }).en).toContain("about 2");
    const other = await newProfile();
    await w(other, "revenue.monthly_revenue", money(1_000));
    await w(other, "revenue.trend", { code: "growing" });
    await w(other, `costs.${b}.amount`, money(10));
    await w(other, `costs.${b}.cadence`, own("now and then"));
    expect(await open(other, "costs_exceed_revenue")).toBeNull();
    await w(other, `costs.${a}.amount`, money(2_000));
    await w(other, `costs.${a}.cadence`, { code: "monthly" });
    const second = await open(other, "costs_exceed_revenue");
    expect((second!.message as { en: string }).en).toContain("at least");
  });

  it("quotes what the owner says now when a rule still fires, and keeps the finding when it is the same", async () => {
    const pid = await newProfile();
    const key = "service.key_person_dependency";
    const say = async (said: string) => {
      await w(pid, key, own(said));
      await nearest(pid, key, "single_point_of_failure", "same_kind", said);
    };
    const first = "only me";
    await w(pid, "operations.has_sops", false);
    await say(first);
    const before = (await open(pid, "key_person_undocumented"))!;
    // Nothing it quotes changed: the first detection stays.
    await runValidationForWrite(pid, "operations.has_sops");
    expect((await open(pid, "key_person_undocumented"))!.id).toBe(before.id);
    // As one write with both records in it: the rule runs once, after them.
    const second = "nobody but me can run it";
    await db
      .update(validationFindings)
      .set({ message: { en: `“${second}”`, args: { said: "words", words: second } } })
      .where(eq(validationFindings.id, before.id));
    await runValidationForWrite(pid, key);
    const after = (await open(pid, "key_person_undocumented"))!;
    expect(after.id).not.toBe(before.id);
    expect((after.message as { en: string }).en).toContain(first);
    const [closed] = await db
      .select()
      .from(validationFindings)
      .where(eq(validationFindings.id, before.id));
    expect(closed!.resolution).toMatchObject({ method: "auto_resolved" });
  });

  it("reads a finding stored before its words were kept, in another language", () => {
    const tr = trFor("de-DE", "validationWords");
    const before = findingWords("key_person_undocumented", { en: "x" }, tr, "de-DE");
    expect(before).toContain("Person");
    const args = { said: "words", words: "nur mein Bruder" };
    expect(findingWords("key_person_undocumented", { en: "x", args }, tr, "de-DE")).toContain(
      "nur mein Bruder",
    );
  });
});
