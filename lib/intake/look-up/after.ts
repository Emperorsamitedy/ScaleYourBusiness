// Start looking after a response (TASKS-TEDI 101): the person who pressed
// "check it yourself" has the next question already. Outside a request (a
// script, a test) `after` throws, and the daily pass does it instead.

import { after } from "next/server";
import { logSafeError } from "../../core/log-safe";
import type { AppLocale } from "../../i18n/locales";
import { runLookUps } from "./run";

/** Run what waits for this business. Called after any answer: with nothing waiting it is one read. */
export function scheduleLookUps(accountId: string, profileId: string, locale: AppLocale): void {
  try {
    after(async () => {
      try {
        await runLookUps({ accountId, profileId, locale });
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "look_up_failed",
            account_id: accountId,
            ...logSafeError(error),
          }),
        );
      }
    });
  } catch {
    // Not inside a request.
  }
}
