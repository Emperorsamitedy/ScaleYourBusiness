// Presence: the one page going live (TASKS-PRESENCE.md P-4a).
//
// The owner, 2026-11-23: "i dont want it blocked, i want it to be open and
// actually working". A business with no website gets the page it approved,
// hosted by ScaleX at /s/<slug> (the default answer to P-4: it costs the
// business nothing and needs no domain). The page goes live only one way:
// the approved presence:website proposal runs through the execution engine
// as presence_site.publish_site, so the Trust Ladder, the ComplianceGate and
// the Proof Ledger see it like every other action (rule 12; architecture-v2).
//
// What is approved is what goes up: the proposal carries the exact HTML and
// its sha256, made when it was proposed, and the provider refuses a page
// whose fingerprint no longer matches or that has lost its AI label
// (rule 17). The live fact sheet is never rendered onto the public page.

import { createHash } from "node:crypto";
import type { DispatchPlan } from "../execution/due";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { ProposalRow } from "../proposals/service";
import { presenceRef } from "./detect";
import type { SiteDraft } from "./site";
import { renderSiteHtml } from "./site";

export const PRESENCE_SITE_PROVIDER = "presence_site" as const;
export const PUBLISH_SITE_OP = "publish_site";
/** The public path a live page is served at. */
export const SITE_PATH = "/s/";

/** The page a proposal carries: what the owner approves is exactly this. */
export interface StoredPage {
  slug: string;
  html: string;
  sha256: string;
}

export const pageSha = (html: string): string => createHash("sha256").update(html).digest("hex");

/** The label every page ends with (./site renders it in its footer). */
export const LABEL_MARK = '<footer class="wrap"><p class="label">';

/**
 * Pure: the page's address from the business's name. Small Latin letters and
 * digits with hyphens, at most 40, then six characters of the business's id
 * so two businesses with one name never share an address.
 */
export function siteSlug(name: string, profileId: string): string {
  const plain = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/ß/g, "ss")
    .replace(/[æ]/g, "ae")
    .replace(/[øœ]/g, "o")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let head = plain.slice(0, 40).replace(/-+$/g, "");
  if (head.length < 2) head = "site";
  const tail = profileId
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 6)
    .toLowerCase();
  return `${head}-${tail}`;
}

/** The page's own words in `locale`, from the presence catalogue. */
export function pageWords(locale: AppLocale) {
  const tr = trFor(locale, "presence");
  return {
    offers: tr("site.offers"),
    hours: tr("site.hours"),
    findUs: tr("site.findUs"),
    label: tr("site.label"),
    directions: tr("site.directions"),
    instagram: tr("site.instagram"),
    closed: tr("site.closed"),
    openNow: tr("site.openNow"),
    // The time and the day are filled when the page is served (./status).
    closesAt: tr("site.closesAt", { time: "{time}" }),
    closedNow: tr("site.closedNow"),
    opensAt: tr("site.opensAt", { time: "{time}" }),
    opensDay: tr("site.opensDay", { day: "{day}", time: "{time}" }),
  };
}

/** The page to propose for a ready draft, in the owner's language, with its fingerprint. */
export function pageFor(draft: SiteDraft, profileId: string, locale: AppLocale): StoredPage {
  const html = renderSiteHtml(draft, pageWords(locale), locale);
  return { slug: siteSlug(draft.name?.value ?? "", profileId), html, sha256: pageSha(html) };
}

/** Pure: the page a proposal's action stores, or null when it holds none. */
export function storedPage(action: unknown): StoredPage | null {
  const site = (action as { detail?: { site?: unknown } } | null)?.detail?.site as
    Partial<StoredPage> | undefined;
  if (!site || typeof site !== "object") return null;
  if (typeof site.slug !== "string" || !/^[a-z0-9-]{3,60}$/.test(site.slug)) return null;
  if (typeof site.html !== "string" || typeof site.sha256 !== "string") return null;
  return { slug: site.slug, html: site.html, sha256: site.sha256 };
}

/** Pure: why a stored page must not go up, or null when it may. */
export function pageRefusal(page: StoredPage): string | null {
  if (pageSha(page.html) !== page.sha256) {
    return "the page no longer matches the one you approved, so it was not published";
  }
  if (!page.html.includes(LABEL_MARK)) {
    return "the page has lost its AI label, so it was not published";
  }
  return null;
}

/**
 * The due runner's route for an approved website proposal: presence_site,
 * publish_site, the proposal's own id. Built from the approved row only;
 * one without a stored page is not routed.
 */
export function presencePlanFor(
  proposal: Pick<ProposalRow, "id" | "module" | "originating_finding" | "action">,
): DispatchPlan | null {
  if (proposal.module !== "presence") return null;
  if (proposal.originating_finding !== presenceRef("website")) return null;
  if (storedPage(proposal.action) === null) return null;
  return {
    provider: PRESENCE_SITE_PROVIDER,
    op: PUBLISH_SITE_OP,
    params: { proposal_id: proposal.id },
  };
}
