// A margin given in money, against the database (TASKS-TEDI 59): the
// amount and the percentage worked out from it are saved together, each
// saying where it came from, or nothing is saved at all.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, costItems, fieldRecords, offers } from "../../db/schema";
import { factLabel } from "../../components/intake/record";
import { loadBank } from "../bank/loader";
import { loadFactWords } from "../bank/words";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake, getIntakeState, IntakeError } from "../intake/service";
import { writeField } from "./field-store";
import { estimatedCell, OWNER_ESTIMATE } from "../intake/basis";
import { fillMarginInMoney, MarginError, sheetFillRows } from "./fill-rows";
import { moneyExportRows } from "./money-export";

let accountId: string;
let profileId: string;
let priced: string;
let unpriced: string;
let cost: string;

const at = () => isoDateTime(new Date().toISOString());
const stated = (key: string, value: unknown) =>
  writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at(),
      recorded_at: at(),
    }),
  );
const current = async (key: string) => {
  const [row] = await db
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, key),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return row;
};
const problemOf = async (run: Promise<unknown>) => {
  try {
    await run;
  } catch (e) {
    return e instanceof MarginError || e instanceof IntakeError ? e.code : e;
  }
  return null;
};

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "HUF" });
  accountId = s.account_id;
  profileId = s.profile_id;
  const rows = await db
    .insert(offers)
    .values([
      { profile_id: profileId, kind: "physical" },
      { profile_id: profileId, kind: "physical" },
    ])
    .returning({ id: offers.id });
  priced = `offers.${rows[0]!.id}`;
  unpriced = `offers.${rows[1]!.id}`;
  await stated("offers", { entity_ids: rows.map((r) => r.id) });
  await stated(`${priced}.name`, "Bögre");
  await stated(`${priced}.price`, { amount_minor: 1000000, currency: "HUF" });
  await stated(`${unpriced}.name`, "Tál");
  const [c] = await db
    .insert(costItems)
    .values({ profile_id: profileId, bucket: "fixed" })
    .returning({ id: costItems.id });
  cost = `costs.${c!.id}`;
  await stated("costs.fixed_monthly", { entity_ids: [c!.id] });
  await stated(`${cost}.category`, { code: "marketing" });
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
  await db.delete(offers).where(eq(offers.profile_id, profileId));
  await db.delete(costItems).where(eq(costItems.profile_id, profileId));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
});

describe("the rows the table reads", () => {
  it("carry a product's recorded price, and null where there is none", async () => {
    const rows = await sheetFillRows(profileId);
    expect(rows.find((r) => r.entity === priced)?.price).toEqual({
      amount_minor: 1000000,
      currency: "HUF",
    });
    expect(rows.find((r) => r.entity === unpriced)?.price).toBeNull();
    expect(rows.find((r) => r.entity === priced)?.category).toBeNull();
  });
  it("carry a cost's category, for the example its name box shows", async () => {
    const row = (await sheetFillRows(profileId)).find((r) => r.entity === cost);
    expect(row?.category).toBe("marketing");
    expect(row?.price).toBeNull();
  });
});

describe("a margin in money", () => {
  it("saves nothing while the product has no price", async () => {
    const run = fillMarginInMoney(profileId, unpriced, { amount_major: "3000" });
    expect(await problemOf(run)).toBe("margin_no_price");
    expect(await current(`${unpriced}.margin_stated`)).toBeUndefined();
    expect(await current(`${unpriced}.margin_amount_stated`)).toBeUndefined();
  });

  it("refuses another currency than the price's, and more than the price", async () => {
    expect(
      await problemOf(
        fillMarginInMoney(profileId, priced, { amount_major: "10", currency: "EUR" }),
      ),
    ).toBe("margin_other_currency");
    for (const amount_major of ["10001", "10000.02"]) {
      expect(await problemOf(fillMarginInMoney(profileId, priced, { amount_major }))).toBe(
        "margin_over_price",
      );
    }
    expect(await current(`${priced}.margin_stated`)).toBeUndefined();
  });

  it("keeps the amount as stated and the % as worked out, naming both inputs (rule 6)", async () => {
    const res = await fillMarginInMoney(profileId, priced, { amount_major: "3000" });
    expect(res.field_key).toBe(`${priced}.margin_stated`);

    const amount = await current(`${priced}.margin_amount_stated`);
    expect(amount?.value).toEqual({ amount_minor: 300000, currency: "HUF" });
    expect(amount?.status).toBe("answered");
    expect(amount?.source).toEqual({ kind: "owner_input" });

    const percent = await current(`${priced}.margin_stated`);
    expect(percent?.value).toBe(30);
    expect(percent?.status).toBe("inferred");
    expect(percent?.source).toMatchObject({
      kind: "inferred",
      derived_from: [`${priced}.margin_amount_stated`, `${priced}.price`],
      method: "margin = 3000.00 HUF margin per sale ÷ 10000.00 HUF price × 100",
    });
    expect(Number(percent?.confidence)).toBeLessThan(0.75);
  });

  it("is named in the reader's language in the interview's record and the spreadsheet", async () => {
    const key = `${priced}.margin_amount_stated`;
    const recorded = async (locale: "hu-HU" | "en") => {
      const { record } = await getIntakeState(accountId, profileId, undefined, undefined, locale);
      return factLabel(record.facts.find((f) => f.key === key)!);
    };
    const exported = async (locale: "hu-HU" | "en") => {
      const words = locale === "en" ? {} : { words: await loadFactWords(locale) };
      const rows = await moneyExportRows({
        accountId,
        profileId,
        part: "current",
        locale,
        ...words,
      });
      return rows.find((r) => r.field === key)?.label;
    };
    // The record says whose words it is; in the file a column of its own says that.
    expect(await recorded("hu-HU")).toBe("Bögre · Árrés eladásonként, ahogy megadta");
    expect(await exported("hu-HU")).toBe("Bögre · egy eladás nyeresége");
    expect(await recorded("en")).toBe("Bögre · margin per sale, as you gave it");
    expect(await exported("en")).toBe("Bögre · profit on one sale");
  });

  it("is refused once the product has a margin", async () => {
    expect(await problemOf(fillMarginInMoney(profileId, priced, { amount_major: "4000" }))).toBe(
      "not_askable",
    );
    expect((await current(`${priced}.margin_stated`))?.value).toBe(30);
  });
});

describe("a rough margin in money", () => {
  it("is an estimate, and so is the % worked out from it (TASKS-TEDI 45, 59)", async () => {
    const [o] = await db
      .insert(offers)
      .values({ profile_id: profileId, kind: "physical" })
      .returning({ id: offers.id });
    const rough = `offers.${o!.id}`;
    const ids = [priced, unpriced].map((e) => e.slice("offers.".length));
    await stated("offers", { entity_ids: [...ids, o!.id] });
    await stated(`${rough}.name`, "Váza");
    await stated(`${rough}.price`, { amount_minor: 1000000, currency: "HUF" });

    await fillMarginInMoney(profileId, rough, estimatedCell({ amount_major: "4000" }, true));
    const amount = await current(`${rough}.margin_amount_stated`);
    expect(amount?.value).toEqual({ amount_minor: 400000, currency: "HUF" });
    expect(Number(amount?.confidence)).toBe(OWNER_ESTIMATE);
    expect(amount?.note).toBe("owner marked as estimate");
    const percent = await current(`${rough}.margin_stated`);
    expect(percent?.value).toBe(40);
    expect(Number(percent?.confidence)).toBeLessThan(OWNER_ESTIMATE);
  });
});
