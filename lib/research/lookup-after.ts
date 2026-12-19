// Start the competitor look-up after a response (D109). A route that just
// saved competitor names, or showed the fact sheet a competitor still to
// look up, calls this; the owner never waits on the web. Outside a request
// (a script, a test) `after` throws and the weekly run picks it up.

import { after } from "next/server";
import { livePageFetcher, liveSearchProvider } from "./live";
import { lookUpCompetitorsQuietly } from "./pending";

export function scheduleCompetitorLookUp(accountId: string, profileId: string): void {
  try {
    after(() =>
      lookUpCompetitorsQuietly({
        accountId,
        profileId,
        search: liveSearchProvider,
        fetchPage: livePageFetcher,
      }),
    );
  } catch {
    // Not inside a request: the weekly competitor run does it instead.
  }
}
