// The five things that hold an approved post back, asked of an answer to a
// comment (TASKS-TEDI 190, O4): one business for each, under both settings. A
// post is held under both. What the setting never lifts is here too.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { businessProfiles, modeDecisions, subscriptions } from "../../db/schema";
import { cleanUpServiceBusinesses, serviceBusiness } from "../content/posting-service-fixture";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import {
  ExecutionRefused,
  executeProposal,
  haltExecutions,
  resumeExecutions,
} from "../execution/engine";
import { serviceInboxExecutor } from "../execution/providers/service-inbox";
import type { ExecutionProvider } from "../execution/providers/fixture";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { writeField } from "../profile/field-store";
import type * as Holds from "./answer-holds";
import type { AnswerHolds } from "./answer-holds";
import { setStation, standingOf } from "./ladder";

const now = vi.hoisted(() => ({ setting: "like_posts" as "like_posts" | "like_emails" }));
vi.mock("./answer-holds", async (actual) => {
  const real = await actual<typeof Holds>();
  return {
    ...real,
    holdsLifted: (capability: string, setting: AnswerHolds = now.setting) =>
      real.holdsLifted(capability, setting),
  };
});
const real = await vi.importActual<typeof Holds>("./answer-holds");

const NAMES = ["SESSION_D_REAL_WRITES", "ZERNIO_API_KEY", "STRIPE_SECRET_KEY"];
const saved = NAMES.map((n) => [n, process.env[n]] as const);
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
let service = fakePostingService();
beforeEach(() => {
  service = fakePostingService();
  now.setting = "like_posts";
  put("SESSION_D_REAL_WRITES", "on");
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("STRIPE_SECRET_KEY", undefined);
});
afterAll(async () => {
  saved.forEach(([n, v]) => put(n, v));
  await cleanUpServiceBusinesses();
});

const ALL = ["posting", "analytics", "comments", "messaging"] as const;
const business = (mode: "instant" | "watching" = "instant") =>
  serviceBusiness(service, { connect: ["instagram"], areas: ALL, mode });
type Business = Awaited<ReturnType<typeof business>>;

/** An approved action, carried out as an answer under a comment; what became of it. */
async function answerAs(b: Business): Promise<string> {
  const { proposal_id } = await b.approved("instagram");
  let sent = 0;
  const provider: ExecutionProvider = {
    ...serviceInboxExecutor,
    preflight: async () => null,
    // There is no thread behind this one: whether it is still wanted is service-inbox.test's.
    staleApproval: async () => null,
    captureUndo: async () => ({ comment: "c" }),
    execute: async () => {
      sent += 1;
      return { ok: true };
    },
  };
  try {
    await executeProposal({
      proposalId: proposal_id,
      provider,
      op: "reply_to_comment",
      params: { platform: "instagram" },
      sleep: async () => undefined,
    });
  } catch (error) {
    if (!(error instanceof ExecutionRefused)) throw error;
    expect(sent).toBe(0);
    return error.code;
  }
  expect(sent).toBe(1);
  return "sent";
}

/** The same answer under both settings, and the post, which neither setting lets through. */
async function bothWays(make: () => Promise<Business>) {
  const out: Partial<Record<AnswerHolds, string>> = {};
  for (const setting of ["like_posts", "like_emails"] as const) {
    now.setting = setting;
    const b = await make();
    out[setting] = await answerAs(b);
    await b.approved("instagram");
    await b.run();
    expect(service.posts, setting).toHaveLength(0);
  }
  return out;
}

const set = (b: Business, values: Partial<typeof businessProfiles.$inferInsert>) =>
  db.update(businessProfiles).set(values).where(eq(businessProfiles.id, b.profile_id));

describe("the setting", () => {
  it("is like posts until the owner decides, and is about answers alone", () => {
    expect(real.ANSWER_HOLDS).toBe("like_posts");
    expect(real.holdsLifted("service_inbox")).toBe(false);
    expect(real.holdsLifted("service_inbox", "like_emails")).toBe(true);
    for (const other of ["instagram_service", "meta_publish", "support_reply"]) {
      expect(real.holdsLifted(other, "like_emails"), other).toBe(false);
    }
  });

  it("with nothing holding the business, an answer goes out under both", async () => {
    for (const setting of ["like_posts", "like_emails"] as const) {
      now.setting = setting;
      expect(await answerAs(await business()), setting).toBe("sent");
    }
  });
});

describe("each of the five", () => {
  it("the first month", async () => {
    const make = async () => {
      const b = await business();
      await set(b, { shadow_until: new Date(Date.now() + 20 * 86_400_000).toISOString() });
      return b;
    };
    expect(await bothWays(make)).toEqual({ like_posts: "shadow", like_emails: "sent" });
  });

  it("a sole trader", async () => {
    const make = async () => {
      const b = await business();
      const at = isoDateTime(new Date().toISOString());
      await writeField(
        b.profile_id,
        createField({
          id: fieldId("legal.entity_type"),
          value: "sole_trader",
          status: "answered",
          confidence: confidence(0.75),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
        }),
      );
      return b;
    };
    expect(await bothWays(make)).toEqual({ like_posts: "shadow", like_emails: "sent" });
  });

  it("the Watch plan", async () => {
    const make = async () => {
      const b = await business();
      put("STRIPE_SECRET_KEY", "sk_test_not_a_key");
      await db.insert(subscriptions).values({
        profile_id: b.profile_id,
        tier: "watch",
        billing_country: "HU",
        vat_country: "HU",
        currency: "EUR",
        price_amount_minor: 1900,
        price_book_id: crypto.randomUUID(),
      });
      return b;
    };
    expect(await bothWays(make)).toEqual({ like_posts: "shadow", like_emails: "sent" });
  });

  it("a business still being watched", async () => {
    expect(await bothWays(() => business("watching"))).toEqual({
      like_posts: "watching",
      like_emails: "sent",
    });
  });

  it("no decision on how ScaleX works", async () => {
    const make = async () => {
      const b = await business();
      await db.delete(modeDecisions).where(eq(modeDecisions.profile_id, b.profile_id));
      return b;
    };
    expect(await bothWays(make)).toEqual({
      like_posts: "no_mode_decision",
      like_emails: "sent",
    });
  });
});

describe("what no setting lifts", () => {
  beforeEach(() => {
    now.setting = "like_emails";
  });

  it("a station the owner set lower", async () => {
    const b = await business();
    const to = { profileId: b.profile_id, capability: "service_inbox", by: null };
    await setStation({ ...to, station: 2 });
    expect(await standingOf(b.profile_id, "service_inbox")).toMatchObject({
      station: 2,
      held: { reason: "set" },
    });
    expect(await answerAs(b)).toBe("shadow");
    await setStation({ ...to, station: 1 });
    expect(await answerAs(b)).toBe("ladder_blocked");
  });

  it("the emergency stop, and real writes being off", async () => {
    const b = await business();
    put("SESSION_D_REAL_WRITES", "off");
    expect(await answerAs(b)).toBe("real_writes_off");
    put("SESSION_D_REAL_WRITES", "on");
    const { proposal_id } = await b.approved("instagram");
    await haltExecutions({ accountId: b.account_id, userId: b.user_id });
    await expect(
      executeProposal({
        proposalId: proposal_id,
        provider: serviceInboxExecutor,
        op: "reply_to_comment",
        params: { platform: "instagram" },
      }),
    ).rejects.toMatchObject({ code: "halted" });
    await resumeExecutions(b.account_id, b.user_id);
  });

  it("the consent: posting was allowed, answering wasn't", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    expect(await answerAs(b)).toBe("compliance");
  });
});
