// "Missing something?" (TASKS-TEDI 137): asked once, answered with a price,
// decided once by an owner, and never seen by another business.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const resolveAccess = vi.hoisted(() => vi.fn());
vi.mock("../auth/access", () => ({ resolveAccess }));

import { db } from "../../db";
import { accounts, featureRequests } from "../../db/schema";
import { GET, POST } from "../../app/api/requests/route";
import {
  REQUEST_RULES,
  answerRequest,
  askForFeature,
  decideRequest,
  requestsForOps,
  requestsOf,
} from "./service";

const made: string[] = [];
async function account(): Promise<string> {
  const [row] = await db
    .insert(accounts)
    .values({ reporting_currency: "EUR" })
    .returning({ id: accounts.id });
  made.push(row!.id);
  return row!.id;
}
const ask = (accountId: string, words = "Tell me when a parcel is late") =>
  askForFeature({ accountId, userId: null, words });
const reply = (id: string, over: Partial<Parameters<typeof answerRequest>[0]> = {}) =>
  answerRequest({
    id,
    answer: "Yes, in two weeks.",
    price: "49.50",
    currency: "eur",
    every: "month",
    actor: "Sam",
    ...over,
  });

afterAll(async () => {
  if (made.length > 0) await db.delete(accounts).where(inArray(accounts.id, made));
});

describe("asking", () => {
  it("keeps the words once, however often it is pressed", async () => {
    const a = await account();
    expect(await Promise.all([ask(a), ask(a)])).toEqual(["kept", "kept"]);
    expect(await requestsOf(a)).toMatchObject([
      { words: "Tell me when a parcel is late", answer: null, price: null, accepted: null },
    ]);
  });

  it("refuses nothing said, too much said, and more than can wait at once", async () => {
    const a = await account();
    expect(await ask(a, "  ")).toBe("empty");
    expect(await ask(a, "a".repeat(REQUEST_RULES.max_words + 1))).toBe("long");
    for (let i = 0; i < REQUEST_RULES.max_open; i += 1) await ask(a, `idea ${i}`);
    expect(await ask(a, "one more")).toBe("full");
    // An answer makes room again.
    await reply((await requestsOf(a))[0]!.id);
    expect(await ask(a, "one more")).toBe("kept");
  });
});

describe("the answer and the yes", () => {
  it("is a price an owner decides on once, and then stands", async () => {
    const [a, other] = [await account(), await account()];
    await ask(a);
    const { id } = (await requestsOf(a))[0]!;
    // Nothing to say yes to before there is a price.
    expect(await decideRequest({ accountId: a, id, accept: true })).toBe(false);
    await reply(id);
    expect((await requestsOf(a))[0]).toMatchObject({
      answer: "Yes, in two weeks.",
      price: { amount_minor: 4950, currency: "EUR", every: "month" },
    });
    // The price they read can't change under them, before their yes or after.
    await expect(reply(id, { price: "99" })).rejects.toThrow(/already/);
    expect(await decideRequest({ accountId: other, id, accept: true })).toBe(false);
    expect(await decideRequest({ accountId: a, id, accept: true })).toBe(true);
    expect(await decideRequest({ accountId: a, id, accept: false })).toBe(false);
    expect((await requestsOf(a))[0]!.accepted).toBe(true);
    expect((await requestsForOps()).find((r) => r.id === id)).toMatchObject({ accepted: true });
    expect(await requestsOf(other)).toEqual([]);
  });

  it("may have no price, and refuses one it can't read", async () => {
    const a = await account();
    await ask(a);
    const { id } = (await requestsOf(a))[0]!;
    await expect(reply(id, { price: "cheap" })).rejects.toThrow(/price/);
    await expect(reply(id, { currency: "euros" })).rejects.toThrow(/currency/);
    // HUF shows in whole forints, so half of one would show as another price.
    await expect(reply(id, { price: "100.50", currency: "HUF" })).rejects.toThrow(/whole HUF/);
    await expect(reply(id, { every: "week" })).rejects.toThrow(/every month/);
    await expect(reply(id, { actor: " " })).rejects.toThrow(/who/);
    await reply(id, { price: "" });
    expect((await requestsOf(a))[0]).toMatchObject({ answer: "Yes, in two weeks.", price: null });
    expect(await decideRequest({ accountId: a, id, accept: true })).toBe(false);
  });
});

describe("the list", () => {
  it("keeps a price that waits for a yes in sight, however much is asked after it", async () => {
    const a = await account();
    await ask(a, "the first");
    const { id } = (await requestsOf(a))[0]!;
    await reply(id);
    for (let i = 0; i < REQUEST_RULES.shown; i += 1) await ask(a, `later ${i}`);
    expect((await requestsOf(a))[0]!.id).toBe(id);
    await decideRequest({ accountId: a, id, accept: false });
    // What they said stands where they said it, not gone with the press.
    expect((await requestsOf(a))[0]).toMatchObject({ id, accepted: false });
  });
});

describe("the routes", () => {
  const as = (accountId: string, role: "owner" | "manager" | "viewer") =>
    resolveAccess.mockResolvedValue({
      account_id: accountId,
      session: {
        account_id: accountId,
        user_id: null,
        role,
        language: "en",
        email: "team@syb.test",
      },
    });
  const post = (body: object) =>
    POST(
      new NextRequest("https://syb.test/api/requests", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  beforeEach(() => resolveAccess.mockReset());

  it("ask for a sign-in", async () => {
    resolveAccess.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await post({ words: "x" })).status).toBe(401);
  });

  it("let anybody on the team ask, and only an owner say yes", async () => {
    const a = await account();
    as(a, "viewer");
    const asked = await post({ words: "A Saturday reminder" });
    expect(asked.status).toBe(200);
    const { requests } = (await asked.json()) as { requests: { id: string }[] };
    const id = requests[0]!.id;
    await reply(id);
    expect((await post({ id, accept: true })).status).toBe(403);
    as(a, "manager");
    expect((await post({ id, accept: true })).status).toBe(403);
    expect((await requestsOf(a))[0]!.accepted).toBeNull();
    as(a, "owner");
    expect((await post({ id, accept: true })).status).toBe(200);
    expect((await requestsOf(a))[0]!.accepted).toBe(true);
    expect((await post({ words: "" })).status).toBe(422);
    expect((await post({ id: "1", accept: true })).status).toBe(422);
  });

  it("take the team's answer with the key only", async () => {
    const a = await account();
    await ask(a);
    const { id } = (await requestsOf(a))[0]!;
    const route = await import("../../app/api/ops/feature-request/route");
    const send = (key: string) => {
      const body = new FormData();
      const form = { key, id, answer: "Yes.", price: "", currency: "EUR", every: "once" };
      for (const [k, v] of Object.entries({ ...form, actor: "Sam" })) body.set(k, v);
      return route.POST(
        new NextRequest("https://syb.test/api/ops/feature-request", { method: "POST", body }),
      );
    };
    vi.stubEnv("OPS_KEY", "ops-test-key-for-requests");
    try {
      expect((await send("wrong")).status).toBe(404);
      expect((await requestsOf(a))[0]!.answer).toBeNull();
      expect((await send("ops-test-key-for-requests")).status).toBe(303);
      expect((await requestsOf(a))[0]!.answer).toBe("Yes.");
    } finally {
      vi.unstubAllEnvs();
    }
    const rows = await db
      .select({ by: featureRequests.answered_by })
      .from(featureRequests)
      .where(inArray(featureRequests.id, [id]));
    expect(rows).toEqual([{ by: "Sam" }]);
  });
});
