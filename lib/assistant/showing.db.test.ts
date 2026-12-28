// TASKS-TEDI 126 on the database: the row, the claim and the yes, with the
// real store and the real approval. The provider side is ./showing.test.ts.

import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accountModules,
  accounts,
  assistantChanges,
  businessProfiles,
  decisionLog,
  fieldRecords,
  intakeEvents,
  limitActions,
  promptApprovals,
  proposals,
  users,
  utterances,
} from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import { createProposal } from "../proposals/service";
import { lexShowsOn, waitsForPress } from "./on-word";
import { LEX_SHOWS_MODULE } from "./show";
import type { Reader } from "./showing";
import { keepShown, pressShown, readyToShow, viewsOf } from "./showing";

const created: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length === 0) return;
  await db.delete(assistantChanges).where(inArray(assistantChanges.profile_id, ids));
  // prompt_approvals is append-only: its rows outlive the test, as they outlive a profile.
  await db.delete(limitActions).where(inArray(limitActions.profile_id, ids));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(utterances).where(inArray(utterances.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) {
    await db.delete(accountModules).where(eq(accountModules.account_id, s.account_id));
    await db.delete(users).where(eq(users.account_id, s.account_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

/** One business, one owner, one drafted ad change waiting beside a reply. */
async function waiting() {
  const s = await bootstrapIntake();
  created.push(s);
  const [user] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `tedi-126-${crypto.randomUUID()}@test.local`,
      display_name: "Presser",
      role: "owner",
    })
    .returning();
  const say = async (role: "owner" | "system", text: string) => {
    const [row] = await db
      .insert(utterances)
      .values({
        profile_id: s.profile_id,
        thread_id: s.profile_id,
        role,
        text,
        at: new Date().toISOString(),
      })
      .returning();
    return row!.id;
  };
  const said = await say("owner", "Lower the budget on the spring ad");
  const reply = await say("system", "Drafted.");
  const proposal = await createProposal({
    profile_id: s.profile_id,
    module: "marketing",
    action: {
      kind: "paid_ads_decrease_or_pause",
      summary: "Lower the daily budget of Spring by a fifth",
      detail: { campaign_name: "Spring", change: "decrease" },
    },
    scenario: {
      assumptions: [],
      base_case: { case: "base", statement: "t", profit_delta_monthly: null, formula: null },
      downside_case: {
        case: "downside",
        statement: "t",
        profit_delta_monthly: null,
        formula: null,
      },
      upside_case: { case: "upside", statement: "t", profit_delta_monthly: null, formula: null },
      breakeven_condition: "none",
    } as never,
    reversibility: { level: "easy", if_you_change_your_mind: "undo restores it" },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const ready = await readyToShow({
    runner: "ad_changes",
    utteranceId: said,
    profileId: s.profile_id,
    accountId: s.account_id,
    proposal,
  });
  const row = await keepShown({ ...ready!, profileId: s.profile_id, replyId: reply });
  const who: Reader = { role: "owner", userId: user!.id, locale: "en" };
  const [view] = await viewsOf([row], who);
  const press = (seen: unknown) =>
    pressShown({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: row.id,
      seen,
      who,
    });
  const statusOf = async () =>
    (await db.select().from(proposals).where(eq(proposals.id, proposal.id)))[0]!.status;
  const yeses = () =>
    db.select().from(promptApprovals).where(eq(promptApprovals.proposal_id, proposal.id));
  return { s, said, proposal, row, view: view!, press, statusOf, yeses };
}

describe("a drafted action on the database", () => {
  it("waits: the proposal is pending, no yes is recorded, and station 4 is held off it", async () => {
    const w = await waiting();
    expect(w.view).toMatchObject({ state: "waiting", leaves: true });
    expect(w.view.exact?.where).toBe("Meta, Spring");
    expect(await w.statusOf()).toBe("pending");
    expect(await w.yeses()).toHaveLength(0);
    expect(await waitsForPress(w.proposal.id)).toBe(true);
  });

  it("three presses at once: one yes, in the presser's name, from the message that asked", async () => {
    const w = await waiting();
    await Promise.all([w.press(w.view.stamp), w.press(w.view.stamp), w.press(w.view.stamp)]);
    expect(await w.statusOf()).toBe("approved");
    const yes = await w.yeses();
    expect(yes).toHaveLength(1);
    expect(yes[0]!.utterance_id).toBe(w.said);
    const log = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.ref_id, w.proposal.id), eq(decisionLog.kind, "approval")));
    expect(log).toHaveLength(1);
    expect(await waitsForPress(w.proposal.id)).toBe(false);
  });

  it("a proposal that changed since is shown again, and stays pending", async () => {
    const w = await waiting();
    await db
      .update(proposals)
      .set({
        action: {
          kind: "paid_ads_decrease_or_pause",
          summary: "Lower the daily budget of Spring by half",
          detail: { campaign_name: "Spring", change: "decrease" },
        },
      })
      .where(eq(proposals.id, w.proposal.id));
    const moved = await w.press(w.view.stamp);
    expect(moved.view.state).toBe("moved");
    expect(moved.view.exact?.text).toContain("by half");
    expect(await w.statusOf()).toBe("pending");
    await w.press(moved.view.stamp);
    expect(await w.statusOf()).toBe("approved");
  });

  it("an id that is no id is not found, never an error of ours", async () => {
    const w = await waiting();
    await expect(
      pressShown({
        profileId: w.s.profile_id,
        accountId: w.s.account_id,
        changeId: "not-an-id",
        seen: w.view.stamp,
        who: { role: "owner", userId: "u", locale: "en" },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("the switch", () => {
  it("is on with no row, and off when the owner turned it off", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    expect(await lexShowsOn(s.account_id)).toBe(true);
    await db
      .insert(accountModules)
      .values({ account_id: s.account_id, module: LEX_SHOWS_MODULE, enabled: false });
    expect(await lexShowsOn(s.account_id)).toBe(false);
  });
});
