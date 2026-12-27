// "Check on my website" against the database (TASKS-TEDI 50): a reading
// writes no fact, only what was ticked is added, once, as what the site said,
// and one business can neither see nor add from another's reading.

import "dotenv/config";
import { and, eq, isNull, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  decisionLog,
  fieldRecords,
  offers,
  productReads,
  profileSnapshots,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { bootstrapIntake, submitEntities } from "../intake/service";
import { readCurrentField } from "../profile/field-store";
import { businessContext } from "../chat/service";
import { buildDiagnosisPrompt } from "../diagnosis/findings";
import { ensureSnapshot } from "../profile/snapshot";
import {
  ProductReadError,
  RUN_MS,
  productSources,
  readMoreProducts,
  readProducts,
} from "./products";
import type { SiteRead } from "./read";
import type { FoundProduct } from "./types";
import { SITE_PRODUCT_LIMITS } from "./types";

const made: { account_id: string; profile_id: string }[] = [];
let me: { account_id: string; profile_id: string };

const item = (name: string, minor: number | null, currency = "EUR"): FoundProduct => ({
  name,
  url: `https://shop.example/product/${encodeURIComponent(name)}`,
  price: minor === null ? null : { amount_minor: minor, currency },
  from: false,
});
const reading = (items: FoundProduct[], rest: string[] = []): (() => Promise<SiteRead>) => {
  return async () => ({ why: null, products: items, beyond: 0, rest });
};
const readFor = (who: typeof me, items: FoundProduct[], rest: string[] = []) =>
  readProducts({
    accountId: who.account_id,
    profileId: who.profile_id,
    currency: "EUR",
    from: { website: "shop.example" },
    read: reading(items, rest),
    model: async () => [],
  });
const add = (
  who: typeof me,
  readId: string,
  picks: unknown,
  rows: Record<string, unknown>[] = [],
) =>
  submitEntities(who.account_id, who.profile_id, "3.1", rows, undefined, "en", {
    products: { read_id: readId, picks },
  });
const code = (run: Promise<unknown>) =>
  run.then(
    () => "taken",
    (e: { code?: string; why?: string }) => e.code ?? e.why,
  );
const names = async (who: typeof me) =>
  (
    await db
      .select({ value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, who.profile_id),
          like(fieldRecords.field_key, "offers.%.name"),
          isNull(fieldRecords.superseded_at),
        ),
      )
  )
    .map((r) => r.value as string)
    .sort();
const business = async () => {
  const s = await bootstrapIntake({ currency: "EUR" });
  const b = { account_id: s.account_id, profile_id: s.profile_id };
  made.push(b);
  return b;
};

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});
beforeEach(async () => {
  me = await business();
});
afterAll(async () => {
  for (const b of made) {
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, b.profile_id));
    await db.delete(offers).where(eq(offers.profile_id, b.profile_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, b.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profile_id));
    await db.delete(accounts).where(eq(accounts.id, b.account_id));
  }
});

describe("reading", () => {
  it("writes no product and no answer", async () => {
    const view = await readFor(me, [item("Mug", 1250), item("Bowl", null)]);
    expect(view).toMatchObject({ from: "shop.example", found: 2, left: 0 });
    expect(await names(me)).toEqual([]);
    expect(await readCurrentField(me.profile_id, "offers")).toBeNull();
  });

  it("says why it found nothing, and stops at the day's limit", async () => {
    const none = () =>
      readProducts({
        accountId: me.account_id,
        profileId: me.profile_id,
        currency: "EUR",
        from: { website: "shop.example" },
        read: async () => ({ why: "refused" }),
      });
    for (let i = 0; i < SITE_PRODUCT_LIMITS.reads_per_day; i += 1)
      expect(await code(none())).toBe("refused");
    expect(await code(none())).toBe("cap");
  });

  it("offers a shop only when one is connected", async () => {
    expect(await productSources(me.account_id, me.profile_id)).toEqual({
      website: null,
      shop: null,
    });
    const run = readProducts({
      accountId: me.account_id,
      profileId: me.profile_id,
      currency: "EUR",
      from: { shop: true },
    });
    await expect(run).rejects.toBeInstanceOf(ProductReadError);
  });

  it("reads the next pages onto the end of the same list", async () => {
    const first = await readFor(me, [item("Mug", 1250)], ["https://shop.example/product/2"]);
    expect(first).toMatchObject({ found: 2, left: 1 });
    const more = await readMoreProducts({
      profileId: me.profile_id,
      readId: first.read_id,
      read: async () => ({ products: [item("mug", 1), item("Bowl", 900)], rest: [] }),
    });
    expect(more.products.map((p) => p.name)).toEqual(["Mug", "Bowl"]);
    expect(more.left).toBe(0);
  });
});

describe("many at once", () => {
  it("holds no connection while sites are read: more businesses than the pool has all finish", async () => {
    const many = await Promise.all(Array.from({ length: 14 }, business));
    let here = 0;
    let open = () => {};
    const all = new Promise<void>((resolve) => (open = resolve));
    const read = async (): Promise<SiteRead> => {
      if ((here += 1) === many.length) open();
      await all;
      return { why: null, products: [item("Mug", 1)], beyond: 0, rest: [] };
    };
    const views = await Promise.all(
      many.map((b) =>
        readProducts({
          accountId: b.account_id,
          profileId: b.profile_id,
          currency: "EUR",
          from: { website: "shop.example" },
          read,
        }),
      ),
    );
    expect(views.map((v) => v.found)).toEqual(many.map(() => 1));
  });

  it("one business has one reading at a time, and a reading cut off frees its place", async () => {
    let finish = () => {};
    const wait = new Promise<void>((resolve) => (finish = resolve));
    let began = () => {};
    const started = new Promise<void>((resolve) => (began = resolve));
    const slow = readProducts({
      accountId: me.account_id,
      profileId: me.profile_id,
      currency: "EUR",
      from: { website: "shop.example" },
      read: async () => {
        began();
        await wait;
        return { why: "slow" };
      },
    });
    await started;
    expect(await code(readFor(me, [item("Mug", 1)]))).toBe("busy");
    // The process that held it is gone: two minutes on, the next may start.
    const later = readProducts({
      accountId: me.account_id,
      profileId: me.profile_id,
      currency: "EUR",
      from: { website: "shop.example" },
      read: reading([item("Mug", 1)]),
      now: new Date(Date.now() + RUN_MS + 1000),
    });
    expect((await later).found).toBe(1);
    finish();
    expect(await code(slow)).toBe("slow");
    expect(await code(readFor(me, [item("Mug", 1)]))).toBe("taken");
  });
});

describe("a long list in a prompt", () => {
  it("is thirty products and one line for the rest, for the report and for Lex", async () => {
    const all = [
      ...Array.from({ length: 480 }, (_, i) => item(`Item ${i}`, 100 + i)),
      ...Array.from({ length: 19 }, (_, i) => item(`Darab ${i}`, 50_000, "HUF")),
      item("No price", null),
    ];
    const view = await readFor(me, all);
    await add(
      me,
      view.read_id,
      all.map((_, i) => ({ i })),
    );
    const context = await businessContext(me.profile_id);
    const snapshot = await ensureSnapshot(me.profile_id, "report");
    const prompt = await buildDiagnosisPrompt(me.profile_id, snapshot.id);
    for (const text of [context, prompt.user]) {
      expect(text.length).toBeLessThan(15_000);
      expect(text).toContain("470 more products of 500");
      expect(text).toMatch(/from \S+ EUR to 5\.79 EUR/);
    }
    expect(context).toContain("- offers: 500 products");
    // A short list is given whole, with no such line.
    const small = await business();
    const few = await readFor(small, [item("Mug", 1250)]);
    await add(small, few.read_id, [{ i: 0 }]);
    const whole = await businessContext(small.profile_id);
    expect(whole).toContain("- name: Mug");
    expect(whole).not.toContain("more products");
  });
});

describe("adding", () => {
  it("writes what was ticked as read from its page, and what was changed as the person's own", async () => {
    const view = await readFor(me, [
      item("Mug", 1250, "GBP"),
      item("Bowl", null),
      item("Tray", 700),
    ]);
    const out = await add(me, view.read_id, [
      { i: 0 },
      { i: 1, name: "Big bowl", price: { amount_major: "19.90", currency: "EUR" } },
    ]);
    expect(out).toBeTruthy();
    expect(await names(me)).toEqual(["Big bowl", "Mug"]);
    const list = await readCurrentField(me.profile_id, "offers");
    const ids = (list?.value as { entity_ids: string[] }).entity_ids;
    expect(ids).toHaveLength(2);
    expect(await readCurrentField(me.profile_id, `offers.${ids[0]}.price`)).toMatchObject({
      value: { amount_minor: 1250, currency: "GBP" },
      confidence: 0.7,
      source: { kind: "web_research", researched_url: "https://shop.example/product/Mug" },
    });
    expect(await readCurrentField(me.profile_id, `offers.${ids[1]}.price`)).toMatchObject({
      value: { amount_minor: 1990, currency: "EUR" },
      source: { kind: "owner_input" },
    });
    const logged = await db
      .select()
      .from(decisionLog)
      .where(eq(decisionLog.profile_id, me.profile_id));
    expect(logged.length).toBeGreaterThanOrEqual(5);
  });

  it("a price that couldn't be read stays empty", async () => {
    const view = await readFor(me, [item("Bowl", null)]);
    await add(me, view.read_id, [{ i: 0 }]);
    const list = await readCurrentField(me.profile_id, "offers");
    const id = (list?.value as { entity_ids: string[] }).entity_ids[0];
    expect(await readCurrentField(me.profile_id, `offers.${id}.price`)).toBeNull();
  });

  it("never twice: not a second press, not one already listed, not one typed beside it", async () => {
    const view = await readFor(me, [item("Mug", 1250), item("Bowl", 900), item("Tray", 700)]);
    const both = await Promise.all([
      code(add(me, view.read_id, [{ i: 0 }, { i: 1 }], [{ name: "bowl" }])),
      code(add(me, view.read_id, [{ i: 0 }, { i: 1 }], [{ name: "bowl" }])),
    ]);
    expect(both.sort()).toEqual(["read_gone", "taken"].sort());
    expect((await names(me)).map((n) => n.toLowerCase()).sort()).toEqual(["bowl", "mug"]);

    const again = await readFor(me, [item("MUG", 1), item("Tray", 700)]);
    expect(again.products.map((p) => p.listed)).toEqual([true, false]);
  });

  it("five hundred go in together", async () => {
    const all = Array.from({ length: 500 }, (_, i) => item(`Item ${i}`, 100 + i));
    const view = await readFor(me, all);
    await add(
      me,
      view.read_id,
      all.map((_, i) => ({ i })),
    );
    const rows = await db.select().from(offers).where(eq(offers.profile_id, me.profile_id));
    expect(rows).toHaveLength(500);
  });

  it("refuses another business's reading, a made-up line and an unreadable price, and writes nothing", async () => {
    const view = await readFor(me, [item("Mug", 1250)]);
    const other = await business();
    expect(await code(add(other, view.read_id, [{ i: 0 }]))).toBe("read_gone");
    expect(
      await code(readMoreProducts({ profileId: other.profile_id, readId: view.read_id })),
    ).toBe("failed");
    expect(await code(add(me, view.read_id, [{ i: 7 }]))).toBe("invalid");
    expect(await code(add(me, view.read_id, []))).toBe("invalid");
    expect(
      await code(
        add(me, view.read_id, [{ i: 0, price: { amount_major: "lots", currency: "EUR" } }]),
      ),
    ).not.toBe("taken");
    expect(await names(me)).toEqual([]);
    expect(await names(other)).toEqual([]);
    // Refused before it was taken: the reading is still there to add from.
    expect(await code(add(me, view.read_id, [{ i: 0 }]))).toBe("taken");
  });

  it("a reading goes when the business does", async () => {
    const other = await business();
    await readFor(other, [item("Mug", 1)]);
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, other.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, other.profile_id));
    const left = await db
      .select()
      .from(productReads)
      .where(eq(productReads.profile_id, other.profile_id));
    expect(left).toEqual([]);
  });
});
