// presence_site — a business's one page, hosted by ScaleX (TASKS-PRESENCE.md
// P-4a; the owner, 2026-11-23: "i dont want it blocked, i want it to be open
// and actually working").
//
// publish_site puts the page the owner approved on the web at /s/<slug>:
// one row in presence_sites, copied from the approved proposal (never from
// the caller and never re-rendered from the live fact sheet). The page's
// fingerprint and its AI label are checked first (./../../presence/publish
// pageRefusal). A business has one live page: publishing a newer one takes
// the older one down in the same transaction, and the undo payload says
// which, so undo puts it back (rule 16, kept for good). ScaleX's own server,
// so `external` is unset: no platform of anyone else's is written to.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../../db";
import { presenceSites, proposals } from "../../../db/schema";
import { PUBLISH_SITE_OP, pageRefusal, storedPage } from "../../presence/publish";
import type { ExecutionProvider } from "./fixture";

interface UndoPayload {
  proposal_id: string;
  /** The live page this one replaced, put back on undo; null when there was none. */
  replaced_id: string | null;
}

export const presenceSiteExecutor: ExecutionProvider = {
  id: "presence_site",

  async captureUndo(op, params, ctx) {
    if (op !== PUBLISH_SITE_OP) return null;
    const [live] = await db
      .select({ id: presenceSites.id, proposal_id: presenceSites.proposal_id })
      .from(presenceSites)
      .where(
        and(eq(presenceSites.profile_id, ctx.profile_id), isNull(presenceSites.taken_down_at)),
      );
    const proposalId = String(params.proposal_id);
    const payload: UndoPayload = {
      proposal_id: proposalId,
      replaced_id: live && live.proposal_id !== proposalId ? live.id : null,
    };
    return payload;
  },

  async execute(op, params, ctx) {
    if (op !== PUBLISH_SITE_OP) throw new Error(`presence_site: unknown op "${op}"`);
    const proposalId = String(params.proposal_id);
    const [proposal] = await db
      .select({ id: proposals.id, profile_id: proposals.profile_id, action: proposals.action })
      .from(proposals)
      .where(and(eq(proposals.id, proposalId), eq(proposals.profile_id, ctx.profile_id)));
    if (!proposal) throw new Error("presence_site: no such proposal for this business");
    const page = storedPage(proposal.action);
    if (!page) throw new Error("presence_site: the approved proposal holds no page");
    const refused = pageRefusal(page);
    if (refused) throw new Error(`presence_site: ${refused}`);

    return db.transaction(async (tx) => {
      const [already] = await tx
        .select({ id: presenceSites.id, slug: presenceSites.slug })
        .from(presenceSites)
        .where(and(eq(presenceSites.proposal_id, proposalId), isNull(presenceSites.taken_down_at)));
      // A retry after a lost answer: the page is already up.
      if (already) return { site_id: already.id, slug: already.slug };
      await tx
        .update(presenceSites)
        .set({ taken_down_at: new Date().toISOString() })
        .where(
          and(eq(presenceSites.profile_id, ctx.profile_id), isNull(presenceSites.taken_down_at)),
        );
      const [row] = await tx
        .insert(presenceSites)
        .values({
          profile_id: ctx.profile_id,
          proposal_id: proposalId,
          slug: page.slug,
          html: page.html,
        })
        .returning({ id: presenceSites.id, slug: presenceSites.slug });
      if (!row) throw new Error("presence_site: the page could not be recorded");
      console.log(
        JSON.stringify({
          event: "presence_site_published",
          account_id: ctx.account_id,
          profile_id: ctx.profile_id,
          proposal_id: proposalId,
          slug: row.slug,
        }),
      );
      return { site_id: row.id, slug: row.slug };
    });
  },

  async undo(op, undoPayload, ctx) {
    if (op !== PUBLISH_SITE_OP) throw new Error(`presence_site: "${op}" has no undo`);
    const { proposal_id, replaced_id } = undoPayload as UndoPayload;
    return db.transaction(async (tx) => {
      const down = await tx
        .update(presenceSites)
        .set({ taken_down_at: new Date().toISOString() })
        .where(
          and(
            eq(presenceSites.profile_id, ctx.profile_id),
            eq(presenceSites.proposal_id, proposal_id),
            isNull(presenceSites.taken_down_at),
          ),
        )
        .returning({ id: presenceSites.id });
      let restored: string | null = null;
      if (replaced_id) {
        const [back] = await tx
          .update(presenceSites)
          .set({ taken_down_at: null })
          .where(
            and(eq(presenceSites.id, replaced_id), eq(presenceSites.profile_id, ctx.profile_id)),
          )
          .returning({ id: presenceSites.id });
        restored = back?.id ?? null;
      }
      console.log(
        JSON.stringify({
          event: "presence_site_taken_down",
          account_id: ctx.account_id,
          profile_id: ctx.profile_id,
          proposal_id,
          restored,
        }),
      );
      return { taken_down: down.map((d) => d.id), restored };
    });
  },
};
