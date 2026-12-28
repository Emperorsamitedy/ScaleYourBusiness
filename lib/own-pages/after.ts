// Start a look after a response (task 121 of TASKS-TEDI): the person already
// has the next question, or a card that says it is looking.

import { after } from "next/server";
import { logSafeError } from "../core/log-safe";
import { lookByItself, runLook } from "./run";
import type { LookRow } from "./store";

const later = (accountId: string, work: () => Promise<unknown>): void => {
  try {
    after(async () => {
      try {
        await work();
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "own_pages_failed",
            account_id: accountId,
            ...logSafeError(error),
          }),
        );
      }
    });
  } catch {
    // Not inside a request (a script, a test).
  }
};

/** After an answer: the name, the country and the town may just have become known. */
export const scheduleOwnPages = (accountId: string, profileId: string): void =>
  later(accountId, () => lookByItself(accountId, profileId));

/** After the card asked: the look it has already taken. */
export const scheduleLook = (accountId: string, profileId: string, look: LookRow): void =>
  later(accountId, () => runLook({ accountId, profileId, look }));
