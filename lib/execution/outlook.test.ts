// What really happens to an approved post at its time (TASKS-TEDI 182): each
// reason it doesn't go out, beside the same business where it does, and the
// engine agreeing with both. A fake of the posting service, the real database.

import "dotenv/config";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  assistantChanges,
  authSessions,
  businessProfiles,
  measurementPlans,
  modeDecisions,
  promptApprovals,
  proposals,
  subscriptions,
  utterances,
} from "../../db/schema";
import type { Reader } from "../assistant/showing";
import { keepShown, pressShown, readyToShow, viewsOf } from "../assistant/showing";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../auth/access";
import {
  cleanUpServiceBusinesses,
  itemRow,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { setStation } from "../ladder/ladder";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { writeField } from "../profile/field-store";
import { haltExecutions, resumeExecutions } from "./engine";
import type { PostingServiceView } from "./posting-service-login";
import { type Hold, holdOn, holdWords } from "./outlook";
import { practisedOf } from "./practice";
import { PRACTICE_RUN } from "./practice-words";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: () => undefined,
    delete: () => undefined,
  }),
  headers: async () => new Headers(),
}));

const NAMES = ["SESSION_D_REAL_WRITES", "ZERNIO_API_KEY", "STRIPE_SECRET_KEY"];
const saved = NAMES.map((n) => [n, process.env[n]] as const);
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY);
const CAPABILITY = "facebook_service";

let service = fakePostingService();
beforeEach(() => {
  service = fakePostingService();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
  put("SESSION_D_REAL_WRITES", "on");
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("STRIPE_SECRET_KEY", undefined);
  jar.clear();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  saved.forEach(([n, v]) => put(n, v));
  await cleanUpServiceBusinesses();
});

const business = (mode: "instant" | "watching" = "instant") =>
  serviceBusiness(service, { connect: ["facebook"], mode });
type Business = Awaited<ReturnType<typeof business>>;
const ask = (b: Business, at?: Date, proposalId?: string) =>
  holdOn({
    profileId: b.profile_id,
    accountId: b.account_id,
    capability: CAPABILITY,
    ...(at ? { at } : {}),
    ...(proposalId ? { proposalId } : {}),
  });
const profile = (b: Business, set: Partial<typeof businessProfiles.$inferInsert>) =>
  db.update(businessProfiles).set(set).where(eq(businessProfiles.id, b.profile_id));
async function legalForm(b: Business, value: string) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    b.profile_id,
    createField({
      id: fieldId("legal.entity_type"),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

describe("what happens to an approved post", () => {
  it("goes out for a business with nothing holding it", async () => {
    expect(await ask(await business())).toBeNull();
  });

  it("the first month: practised until its last day, and a post due after it goes out", async () => {
    const b = await business();
    await profile(b, { shadow_until: days(30).toISOString() });
    const hold = await ask(b, days(3));
    expect(hold?.reason).toBe("first_month");
    expect(Math.round((Date.parse(hold!.until!) - Date.now()) / DAY)).toBe(30);
    expect(await ask(b, days(31))).toBeNull();
    await profile(b, { shadow_until: days(-1).toISOString() });
    expect(await ask(b)).toBeNull();
  });

  it("a marked test store in its first month: goes out, a sole trader's too", async () => {
    const b = await business();
    await profile(b, { shadow_until: days(30).toISOString() });
    await legalForm(b, "sole_trader");
    expect((await ask(b))?.reason).toBe("sole_trader");
    await profile(b, { test_store_since: new Date().toISOString() });
    expect(await ask(b)).toBeNull();
  });

  it("a sole trader: practised, in the first month and after it; a company's goes out", async () => {
    const b = await business();
    await legalForm(b, "sole_trader");
    expect(await ask(b, days(60))).toEqual({ reason: "sole_trader", until: null });
    await legalForm(b, "llc_ltd");
    expect(await ask(b, days(60))).toBeNull();
  });

  it("the Watch plan: practised; the Act plan's goes out", async () => {
    const b = await business();
    put("STRIPE_SECRET_KEY", "sk_test_not_a_key");
    const onPlan = (tier: "watch" | "act") => ({
      profile_id: b.profile_id,
      tier,
      billing_country: "HU",
      vat_country: "HU",
      currency: "EUR",
      price_amount_minor: 1900,
      price_book_id: crypto.randomUUID(),
    });
    await db.insert(subscriptions).values(onPlan("watch"));
    expect(await ask(b)).toEqual({ reason: "plan", until: null });
    // A plan's row never changes its price or tier: another business has the other plan.
    const act = await business();
    await db.insert(subscriptions).values({ ...onPlan("act"), profile_id: act.profile_id });
    expect(await ask(act)).toBeNull();
  });

  it("a platform held lower by itself: not sent, and only there", async () => {
    const b = await business();
    await setStation({
      profileId: b.profile_id,
      capability: CAPABILITY,
      station: 2,
      by: b.user_id,
    });
    expect(await ask(b)).toEqual({ reason: "set", until: null });
    const other = { profileId: b.profile_id, accountId: b.account_id };
    expect(await holdOn({ ...other, capability: "instagram_service" })).toBeNull();
  });

  it("no decision on how Lex works: not sent", async () => {
    const b = await business();
    await db.delete(modeDecisions).where(eq(modeDecisions.profile_id, b.profile_id));
    expect(await ask(b)).toEqual({ reason: "no_decision", until: null });
  });

  it("while Lex watches: not sent, except one approved by asking Lex", async () => {
    const b = await business("watching");
    const proposalId = crypto.randomUUID();
    expect(await ask(b, undefined, proposalId)).toEqual({ reason: "watching", until: null });
    await db.insert(promptApprovals).values({
      proposal_id: proposalId,
      profile_id: b.profile_id,
      user_id: b.user_id,
      utterance_id: crypto.randomUUID(),
    });
    expect(await ask(b, undefined, proposalId)).toBeNull();
    expect((await ask(b))?.reason).toBe("watching");
  });

  it("real posts switched off, and everything stopped: not sent until they are back", async () => {
    const b = await business();
    put("SESSION_D_REAL_WRITES", undefined);
    expect(await ask(b)).toEqual({ reason: "switched_off", until: null });
    put("SESSION_D_REAL_WRITES", "on");
    await haltExecutions({ accountId: b.account_id, userId: b.user_id });
    expect(await ask(b)).toEqual({ reason: "stopped", until: null });
    await resumeExecutions(b.account_id, b.user_id);
    expect(await ask(b)).toBeNull();
  });
});

describe("what the owner reads", () => {
  /** The owner, signed in with this business open. */
  const signIn = async (b: Business) => {
    const token = crypto.randomUUID();
    await db.insert(authSessions).values({
      account_id: b.account_id,
      user_id: b.user_id,
      token_hash: createHash("sha256").update(token).digest("hex"),
      expires_at: days(1).toISOString(),
    });
    jar.set(INTAKE_COOKIE, signProfileCookie(b.profile_id));
    jar.set(AUTH_COOKIE, token);
  };
  const content = async () =>
    (await (await (await import("../../app/api/content/route")).GET()).json()) as {
      items: { id: string; held?: string; practised?: boolean }[];
    };
  const queue = async () =>
    (await (await import("../../app/api/proposals/route")).GET()).json() as Promise<{
      outlook: Record<string, { why: string; until: string | null }>;
    }>;
  const sent = () => service.calls.filter((c) => c.method === "POST" && /posts/.test(c.path));

  it("Lex gives an approved post a time only when it goes out then", async () => {
    const b = await business();
    const say = async (role: "owner" | "system", text: string) => {
      const at = new Date().toISOString();
      const [row] = await db
        .insert(utterances)
        .values({ profile_id: b.profile_id, thread_id: b.profile_id, role, text, at })
        .returning();
      return row!.id;
    };
    const who: Reader = { role: "owner", userId: b.user_id, locale: "en" };
    const proposal = (await b.propose((await b.draft("facebook")).id)).created[0]!;
    const ids = { profileId: b.profile_id, accountId: b.account_id };
    const utteranceId = await say("owner", "Publish the autumn menu");
    const ready = await readyToShow({ runner: "publish_post", utteranceId, proposal, ...ids });
    const replyId = await say("system", "Drafted.");
    const row = await keepShown({ ...ready!, profileId: b.profile_id, replyId });
    const [view] = await viewsOf([row], who);
    const out = await pressShown({ ...ids, changeId: row.id, seen: view!.stamp, who });
    expect(out.view.said).toMatch(/^It has your yes\. It goes out /);

    const again = async () => {
      const rows = await db.select().from(assistantChanges).where(eq(assistantChanges.id, row.id));
      return (await viewsOf(rows, who))[0]!;
    };
    await profile(b, { shadow_until: days(30).toISOString() });
    const held = await again();
    expect(held.state).toBe("done");
    expect(held.said).toMatch(/^Approved\. Until \d+ \w+ ScaleX only practises/);
    expect(held.said).not.toContain("goes out");
    // Over before the post is due: it has its time again.
    await profile(b, { shadow_until: days(1).toISOString() });
    expect((await again()).said).toMatch(/It goes out /);
    await legalForm(b, "sole_trader");
    expect((await again()).said).toMatch(/^Approved\. For a sole trader/);
    // Its time came while it was practised: it never goes out, also once the month is over.
    await profile(b, { shadow_until: days(30).toISOString() });
    const [decided] = await db.select().from(proposals).where(eq(proposals.id, proposal.id));
    const due = () => new Date(Date.parse(decided!.execute_not_before!) + 3_600_000);
    await b.run({ now: due, providers: { facebook_service: b.provider("facebook", due) } });
    await profile(b, { shadow_until: days(-1).toISOString() });
    expect((await again()).said).toBe(PRACTICE_RUN);
    await db.delete(measurementPlans).where(eq(measurementPlans.proposal_id, proposal.id));

    await db.delete(assistantChanges).where(eq(assistantChanges.profile_id, b.profile_id));
    await db.delete(utterances).where(eq(utterances.profile_id, b.profile_id));
  });

  it("before the yes, after it, and after its time: practised, never late", async () => {
    const b = await business();
    await signIn(b);
    const waiting = await b.draft("facebook");
    const proposal = (await b.propose(waiting.id)).created[0]!;
    expect((await queue()).outlook).toEqual({});

    await profile(b, { shadow_until: days(30).toISOString() });
    const before = (await queue()).outlook[proposal.id];
    expect(before?.why).toMatch(/^Until \d+ \w+ ScaleX only practises: it checks this post/);
    expect(before?.until).not.toBeNull();

    const { item_id, proposal_id } = await b.approved("facebook");
    const shown = async () => (await content()).items.find((i) => i.id === item_id);
    expect(await shown()).toMatchObject({ practised: false });
    expect((await shown())?.held).toMatch(/^Approved\. Until \d+ \w+ ScaleX only practises/);

    // Its time comes: the engine practises it, and nothing reaches the platform.
    await b.run();
    expect([...(await practisedOf([proposal_id]))]).toEqual([proposal_id]);
    expect(await shown()).toMatchObject({ held: PRACTICE_RUN, practised: true });
    expect(sent()).toEqual([]);

    // Long past it: what is stored says what it was, not that it was late.
    const later = () => days(2);
    await b.run({
      now: later,
      providers: { facebook_service: b.provider("facebook", later) },
    });
    expect((await itemRow(item_id)).last_error).toBe(PRACTICE_RUN);
    expect(await shown()).toMatchObject({ held: PRACTICE_RUN, practised: true });
  });

  it("past its first month it reads as it always did, and goes out", async () => {
    const b = await business();
    await signIn(b);
    await profile(b, { shadow_until: days(-1).toISOString() });
    const { item_id, proposal_id } = await b.approved("facebook");
    expect((await content()).items.find((i) => i.id === item_id)?.held).toBeUndefined();
    await b.run();
    expect((await practisedOf([proposal_id])).size).toBe(0);
    expect(sent().length).toBeGreaterThan(0);
  });

  it("the connection's own row: what holds the posts there, and nothing once they go out", async () => {
    const b = await business();
    await signIn(b);
    await profile(b, { test_store_since: null, shadow_until: days(30).toISOString() });
    const { GET } = await import("../../app/api/connections/posting-service/route");
    const row = async () =>
      ((await (await GET()).json()) as PostingServiceView).cards.find(
        (c) => c.platform === "facebook",
      );
    expect((await row())?.held).toMatch(
      /^Until \d+ \w+ ScaleX only practises: it checks the posts/,
    );
    await profile(b, { shadow_until: days(-1).toISOString() });
    expect((await row())?.held).toBeNull();
  });

  it("the business's own sign-ins: each says what holds its posts, and nothing once they go out", async () => {
    const b = await business();
    await signIn(b);
    const instagram = await import("../../app/api/connections/instagram/route");
    const tiktok = await import("../../app/api/connections/tiktok-posting/route");
    const execute = await import("../../app/api/connections/execute/route");
    const read = async () => {
      const own = (await (await execute.GET()).json()) as {
        providers: { id: string; held: string | null; goes_ahead: boolean }[];
      };
      const of = (id: string) => own.providers.find((p) => p.id === id);
      return {
        posts: [
          ((await (await instagram.GET()).json()) as { held: string | null }).held,
          ((await (await tiktok.GET()).json()) as { held: string | null }).held,
          of("meta_publish")?.held,
        ],
        goes: own.providers.map((p) => p.goes_ahead),
        ads: of("meta_ads")?.held,
      };
    };
    await profile(b, { shadow_until: days(30).toISOString() });
    const held = await read();
    for (const line of held.posts) {
      expect(line).toMatch(/^Until \d+ \w+ ScaleX only practises: it checks the posts/);
    }
    expect(held.goes.length).toBeGreaterThan(1);
    expect(held.goes).not.toContain(true);
    // Its words speak of posts, so an ad's card has none.
    expect(held.ads).toBeNull();

    await profile(b, { shadow_until: days(-1).toISOString() });
    const open = await read();
    expect(open.posts).toEqual([null, null, null]);
    expect(open.goes).not.toContain(false);
  });

  it("every reason has its words in every language, the day in the reader's", () => {
    const reasons = [
      "stopped",
      "no_decision",
      "watching",
      "switched_off",
      "sole_trader",
      "legal_form",
      "plan",
      "set",
    ] as const;
    const holds: Hold[] = [
      ...reasons.map((reason) => ({ reason, until: null })),
      { reason: "first_month", until: "2027-01-31T10:00:00Z" },
    ];
    for (const locale of LOCALES) {
      const lines = holds.map((h) => holdWords(h, trFor(locale, "outlookWords"), locale));
      lines.push(...holds.map((h) => holdWords(h, trFor(locale, "outlookWords"), locale, "posts")));
      expect(new Set(lines).size, locale).toBe(holds.length * 2);
      expect(lines.join(" "), locale).not.toMatch(/outlookWords|[{}]/);
    }
    const first = holds.at(-1)!;
    expect(holdWords(first, trFor("en", "outlookWords"), "en")).toBe(
      "Until 31 January ScaleX only practises: it checks this post and doesn't send it.",
    );
    expect(holdWords(first, trFor("hu-HU", "outlookWords"), "hu-HU")).toContain("január 31");
  });
});
