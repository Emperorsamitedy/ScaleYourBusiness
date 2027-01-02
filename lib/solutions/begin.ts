// What ScaleX begins by itself when a plan is started (TASKS-TEDI 173): one
// entry per STARTS value. Each goes through the part's own front door, so the
// watch (rule 15), the owner's limits (rule 14) and one waiting at a time all
// hold, and each only leaves a suggestion that waits for its own yes.

import { ContentError, proposeContentPlan } from "../content/plan";
import { proposeShotList } from "../content/shotlist";
import { drawUp } from "../marketing/plan-service";
import type { Start } from "./types";

export interface BeginFor {
  profileId: string;
  userId: string | null;
}
/** Begins one thing and says where it waits. */
export type Begin = (start: Start, who: BeginFor) => Promise<{ href: string }>;

const BEGIN: Readonly<Record<Start, (who: BeginFor) => Promise<{ href: string }>>> = {
  posts: async ({ profileId }) => {
    try {
      return { href: `/proposals/${(await proposeContentPlan(profileId)).id}` };
    } catch (error) {
      // One is waiting already: that is where the posts begin.
      if (error instanceof ContentError && error.waiting !== null) {
        return { href: `/proposals/${error.waiting}` };
      }
      throw error;
    }
  },
  filming: async ({ profileId }) => ({
    href: `/proposals/${(await proposeShotList(profileId)).id}`,
  }),
  marketing_plan: async ({ profileId, userId }) => {
    await drawUp(profileId, userId);
    return { href: "/plan" };
  },
};

export const beginLive: Begin = (start, who) => BEGIN[start](who);
