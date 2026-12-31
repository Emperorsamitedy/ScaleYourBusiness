// The posting service refused for something only ScaleX's team can put right:
// its key, its plan or its bill (TASKS-TEDI 159). The owner is told the team
// has been told, so it has to be true: each refusal is kept as a dated mark,
// and /ops shows it (lib/ops/readiness.ts) until a sign-in goes through.

import { clearMark, marksUnder, setMark } from "../core/marks";
import { logSafeError } from "../core/log-safe";
import type { PostingServiceError } from "./client";

/** What the team has to look at: the bill (a card, the plan's limit) or the key. */
export type TeamTrouble = "billing" | "key";

const MARK = "posting_service_team:";

/** Pure: which of the two a refusal is about. */
export function teamTrouble(error: Pick<PostingServiceError, "status" | "code">): TeamTrouble {
  const billing =
    error.status === 402 ||
    error.code === "payment_required" ||
    error.code === "usage_limit_reached" ||
    error.code === "account_deletion_scheduled" ||
    error.code === "workspace_deletion_scheduled";
  return billing ? "billing" : "key";
}

/** Keep it for /ops, and say it in the log. Never throws: the owner's own answer comes first. */
export async function tellTeam(
  accountId: string | null,
  error: Pick<PostingServiceError, "status" | "code"> & { request?: string },
  now: Date = new Date(),
): Promise<void> {
  const trouble = teamTrouble(error);
  console.error(
    JSON.stringify({
      event: "posting_service_team_action",
      account_id: accountId,
      trouble,
      request: error.request ?? null,
      http_status: error.status,
      code: error.code,
    }),
  );
  try {
    await setMark(`${MARK}${trouble}`, now);
  } catch (failed) {
    console.error(
      JSON.stringify({
        event: "posting_service_team_mark_failed",
        account_id: accountId,
        ...logSafeError(failed),
      }),
    );
  }
}

/** The last refusal of each kind that hasn't been put right, newest first. */
export async function teamTroubles(): Promise<{ trouble: TeamTrouble; at: Date }[]> {
  return (await marksUnder(MARK)).flatMap(({ name, at }) => {
    const trouble = name.slice(MARK.length);
    return trouble === "billing" || trouble === "key" ? [{ trouble, at }] : [];
  });
}

/** A sign-in went through to the end: the key works and the bill allows it. */
export async function teamTroubleOver(): Promise<void> {
  await clearMark(`${MARK}billing`);
  await clearMark(`${MARK}key`);
}
