// Which connected accounts can be given more access (TASKS-TEDI 103): the
// table is held to both registries, and only what can really be given is offered.

import { describe, expect, it } from "vitest";
import { SCOPE_REGISTRY } from "../connectors/scopes";
import type { HeldConnection } from "./raises";
import { NO_READ_SIDE, RAISES, raises } from "./raises";
import { EXECUTION_SCOPE_REGISTRY, isExecutionProviderId } from "./scopes";

const raisable: readonly string[] = Object.values(RAISES).flat();

describe("the table between what is read and what may be changed", () => {
  it("names only connections and permissions that exist", () => {
    for (const [read, writes] of Object.entries(RAISES)) {
      expect(Object.hasOwn(SCOPE_REGISTRY, read), read).toBe(true);
      for (const id of writes) expect(isExecutionProviderId(id), id).toBe(true);
    }
    for (const id of Object.keys(NO_READ_SIDE)) expect(isExecutionProviderId(id), id).toBe(true);
    expect(isExecutionProviderId("shopify")).toBe(false);
  });

  it("reaches every permission, or says why nothing leads to it, never both", () => {
    for (const id of Object.keys(EXECUTION_SCOPE_REGISTRY)) {
      const listed = Object.hasOwn(NO_READ_SIDE, id);
      expect(raisable.includes(id) !== listed, id).toBe(true);
    }
    for (const why of Object.values(NO_READ_SIDE)) expect(why).not.toBe("");
  });
});

describe("what can be given now", () => {
  const on = (...ids: string[]): HeldConnection[] =>
    ids.map((provider) => ({ provider, status: "connected" }));
  const all = () => true;
  const ids = (i: Partial<Parameters<typeof raises>[0]>) =>
    raises({ reads: [], writes: [], offered: all, ...i }).map((r) => r.write);

  it("offers a connected account its permissions: Meta's one account has three", () => {
    expect(ids({ reads: on("shopify", "meta_ads", "stripe") })).toEqual([
      "shopify_write",
      "meta_ads",
      "meta_publish",
      "instagram_publish",
    ]);
  });

  it("offers nothing before anything is connected, or for an account not being read", () => {
    expect(ids({})).toEqual([]);
    expect(ids({ reads: on("stripe", "ga4") })).toEqual([]);
    for (const status of ["paused", "failed", "disconnected"] as const) {
      expect(ids({ reads: [{ provider: "shopify", status }] }), status).toEqual([]);
    }
  });

  it("leaves out what is given already, and offers it again once taken back", () => {
    const reads = on("shopify");
    expect(ids({ reads, writes: on("shopify_write") })).toEqual([]);
    expect(ids({ reads, writes: [{ provider: "shopify_write", status: "disconnected" }] })).toEqual(
      ["shopify_write"],
    );
  });

  it("leaves out what this server can't ask for, and what another permission covers", () => {
    const reads = on("meta_ads");
    expect(ids({ reads, offered: (id) => id !== "instagram_publish" })).not.toContain(
      "instagram_publish",
    );
    expect(ids({ reads, covered: new Set(["instagram_publish"] as const) })).toEqual([
      "meta_ads",
      "meta_publish",
    ]);
  });

  it("puts a paused permission first, to reconnect, whether or not the account is read", () => {
    expect(
      raises({
        reads: on("shopify"),
        writes: [{ provider: "tiktok_publish", status: "paused" }],
        offered: all,
      }),
    ).toEqual([
      { write: "tiktok_publish", from: null, how: "reconnect" },
      { write: "shopify_write", from: "shopify", how: "allow" },
    ]);
    // Working, it has nothing to ask for.
    expect(ids({ writes: on("tiktok_publish") })).toEqual([]);
  });

  it("leaves out a paused permission this server can't ask for again: its button would lead nowhere", () => {
    const writes: HeldConnection[] = [
      { provider: "tiktok_publish", status: "paused" },
      { provider: "instagram_publish", status: "paused" },
    ];
    expect(ids({ writes, offered: (id) => id !== "tiktok_publish" })).toEqual([
      "instagram_publish",
    ]);
  });

  it("offers a permission given under earlier wording once more, read or not, and only then", () => {
    const google = (earlier_consent: boolean): HeldConnection[] => [
      { provider: "google_business_reviews", status: "connected", earlier_consent },
    ];
    expect(raises({ reads: [], writes: google(true), offered: all })).toEqual([
      { write: "google_business_reviews", from: null, how: "renew" },
    ]);
    expect(ids({ writes: google(false) })).toEqual([]);
    expect(ids({ writes: google(true), offered: () => false })).toEqual([]);
  });

  it("offers nothing while the write side is unread: what is missing isn't known", () => {
    expect(ids({ reads: on("shopify"), writes: null })).toEqual([]);
  });
});
