// The business's own pages: what is known, what waits, and the person's word
// on each (task 121 of TASKS-TEDI, specs/own-pages-v1.md).
//
// Nothing here is a fact before a yes. A yes writes the interview's own
// answer, marketing.social_accounts, through the profile service: the
// addresses said yes to, as the owner's statement, with where each was found
// in the note (rules 1 to 3 of the project). The answer is always made again
// from every page said yes to, so two yeses in a row lose nothing. An answer
// the person wrote themselves is never touched.

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import { connections, ownPageLooks, ownPages } from "../../db/schema";
import type { Field } from "../core/field";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isOwnersAnswer } from "../core/source-ref";
import { isPostingServiceProvider } from "../execution/posting-service-route";
import { TOWN_RE } from "../ideas/towns";
import { ownerConfidence } from "../intake/basis";
import { PRESENCE_FIELDS } from "../presence/detect";
import { readCurrentField, runFieldValidation, writeField } from "../profile/field-store";
import { profilesInAnswer } from "../research/social-profiles";
import type { OwnPlatform, PageLink } from "./rules";
import { OWN_PLATFORMS, OWN_PLATFORM_NAME, pageLink, shortAddress } from "./rules";
import { townInAddress, townInWords } from "./town";
import type { PageChoice, PagesProblem, PagesView } from "./types";

export const SOCIAL_KEY = PRESENCE_FIELDS.social.field;
export const GOOGLE_KEY = "presence.google_listing";
export const TOWN_KEY = "presence.town";
/** How the note of an answer made from these pages begins: that answer may be added to here. */
export const OWN_PAGES_NOTE = "confirmed by the owner, page by page: ";

export const WEEK_MS = 7 * 86_400_000;
/** A look that never came back is taken for dead after this. */
export const STALE_MS = 3 * 60_000;
/** A look that couldn't search for a cap's sake is tried once more after this. */
const CAPPED_MS = 86_400_000;

export type OwnPageRow = typeof ownPages.$inferSelect;
export type LookRow = typeof ownPageLooks.$inferSelect;

export class OwnPagesError extends Error {
  constructor(readonly code: PagesProblem) {
    super(code);
  }
}

/** The publishing and reading connections that already hold a page of the business's. */
const CONNECTED: Readonly<Record<string, OwnPlatform>> = {
  meta_publish: "facebook",
  instagram_publish: "instagram",
  instagram_service: "instagram",
  facebook_service: "facebook",
  tiktok_publish: "tiktok",
  tiktok_service: "tiktok",
  google_business_reviews: "google",
};

export interface Known {
  name: string | null;
  country: string | null;
  town: string | null;
  website: string | null;
  /** The pages question: open, answered here page by page, or in the person's own words. */
  answer: "open" | "ours" | "own";
  said: string | null;
  pages: OwnPageRow[];
  /** Platforms a connection already holds. */
  connected: OwnPlatform[];
  /** Of those, the ones only the posting service holds: it posts there and reads no account settings. */
  posting_only: OwnPlatform[];
  look: LookRow | null;
}

const words = (f: Field<unknown> | null): string | null =>
  isOwnersAnswer(f) && typeof f.value === "string" && f.value.trim() !== "" ? f.value.trim() : null;

const isOurs = (f: Field<unknown> | null): boolean =>
  f !== null && f.status === "answered" && (f.note ?? "").startsWith(OWN_PAGES_NOTE);

export async function readKnown(accountId: string, profileId: string): Promise<Known> {
  const read = (key: string) => readCurrentField<unknown>(profileId, key);
  const [name, country, town, address, description, website, social, pages, held, looks] =
    await Promise.all([
      read("identity.legal_name"),
      read("legal.country"),
      read(TOWN_KEY),
      read("legal.postal_address"),
      read("identity.description"),
      read(PRESENCE_FIELDS.website.field),
      read(SOCIAL_KEY),
      db.select().from(ownPages).where(eq(ownPages.profile_id, profileId)),
      db
        .select({ provider: connections.provider })
        .from(connections)
        .where(
          and(
            eq(connections.account_id, accountId),
            eq(connections.status, "connected"),
            inArray(connections.provider, Object.keys(CONNECTED)),
          ),
        ),
      db
        .select()
        .from(ownPageLooks)
        .where(eq(ownPageLooks.profile_id, profileId))
        .orderBy(desc(ownPageLooks.started_at))
        .limit(1),
    ]);
  const at = words(address);
  const about = words(description);
  const answered = social !== null && social.status === "answered";
  return {
    name: words(name),
    country: words(country),
    town: words(town) ?? (at && townInAddress(at)) ?? (about && townInWords(about)) ?? null,
    website: words(website),
    answer: isOurs(social) ? "ours" : answered ? "own" : "open",
    said: words(social),
    pages,
    connected: held.flatMap((c) => CONNECTED[c.provider] ?? []),
    posting_only: held.flatMap((c) => {
      const p = CONNECTED[c.provider];
      const own = held.some(
        (o) => !isPostingServiceProvider(o.provider) && CONNECTED[o.provider] === p,
      );
      return p === undefined || own ? [] : [p];
    }),
    look: looks[0] ?? null,
  };
}

/* ── when to look ── */

const running = (look: LookRow, now: Date) =>
  look.finished_at === null && now.getTime() - Date.parse(look.started_at) < STALE_MS;

/**
 * Pure: whether a look may start by itself. Once, when the name, the country
 * and either the town or a website are known; and once more when that look
 * searched nothing (no town was known, or a cap was reached).
 */
export function dueByItself(k: Known, now: Date): boolean {
  if (k.answer !== "open" || k.name === null || k.country === null) return false;
  if (k.town === null && k.website === null) return false;
  const last = k.look;
  if (last === null) return true;
  if (running(last, now) || last.searches > 0) return false;
  if (last.town === null) return k.town !== null;
  return k.pages.length === 0 && now.getTime() - Date.parse(last.started_at) >= CAPPED_MS;
}

/** Pure: whether the person may ask for another look: a week after the last one. */
export function mayLookAgain(k: Known, now: Date): boolean {
  if (k.answer !== "open" || k.name === null || k.country === null || k.look === null) return false;
  if (k.town === null && k.website === null) return false;
  return !running(k.look, now) && now.getTime() - Date.parse(k.look.started_at) >= WEEK_MS;
}

/** Take the next look, so two at once do the work once; null when none may start. */
export async function claimLook(
  accountId: string,
  profileId: string,
  by: "itself" | "person",
  now: Date = new Date(),
): Promise<LookRow | null> {
  const known = await readKnown(accountId, profileId);
  const may = dueByItself(known, now) || (by === "person" && mayLookAgain(known, now));
  if (!may) return null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`own-pages:${profileId}`}))`);
    const [newest] = await tx
      .select({ id: ownPageLooks.id })
      .from(ownPageLooks)
      .where(eq(ownPageLooks.profile_id, profileId))
      .orderBy(desc(ownPageLooks.started_at))
      .limit(1);
    // Somebody took it between the reading and the lock.
    if ((newest?.id ?? null) !== (known.look?.id ?? null)) return null;
    const [row] = await tx
      .insert(ownPageLooks)
      .values({ profile_id: profileId, started_at: now.toISOString(), town: known.town })
      .returning();
    return row ?? null;
  });
}

/* ── what the card shows ── */

const order = (p: OwnPlatform) => OWN_PLATFORMS.indexOf(p);

/** Pure: platforms with a yes, a "we don't have one" or a connection: nothing is asked of them. */
export function settledPlatforms(k: Pick<Known, "pages" | "connected">): Set<OwnPlatform> {
  return new Set([
    ...k.connected,
    ...k.pages.filter((p) => p.state === "confirmed" || p.state === "none").map((p) => p.platform),
  ]);
}

/** Pure: the card, from what is known. */
export function pagesView(k: Known, now: Date): PagesView {
  const settled = settledPlatforms(k);
  const waiting =
    k.answer === "own"
      ? []
      : k.pages
          .filter((p) => p.state === "waiting" && !settled.has(p.platform))
          .sort((a, b) => order(a.platform) - order(b.platform) || b.score - a.score)
          .map((p) => ({
            id: p.id,
            platform: p.platform,
            label: OWN_PLATFORM_NAME[p.platform],
            name: p.name ?? (p.handle ? `@${p.handle}` : OWN_PLATFORM_NAME[p.platform]),
            address: shortAddress(p.url),
            url: p.url,
            why: p.why,
            town: p.town,
          }));
  const kept = k.pages
    .filter((p) => p.state === "confirmed")
    .sort((a, b) => order(a.platform) - order(b.platform))
    .map((p) => ({
      platform: p.platform,
      label: OWN_PLATFORM_NAME[p.platform],
      address: shortAddress(p.url),
      url: p.url,
    }));
  const due = dueByItself(k, now);
  const state: PagesView["state"] =
    k.answer === "own"
      ? "closed"
      : k.look !== null && running(k.look, now)
        ? "looking"
        : waiting.length > 0
          ? "found"
          : k.answer === "ours"
            ? "closed"
            : k.name === null || k.country === null
              ? "soon"
              : due
                ? "looking"
                : k.town === null && (k.look?.searches ?? 0) === 0
                  ? "town"
                  : "nothing";
  return {
    state,
    due,
    waiting,
    kept: k.answer === "own" ? [] : kept,
    said: k.answer === "own" ? k.said : null,
    again: mayLookAgain(k, now),
  };
}

export async function loadPagesView(
  accountId: string,
  profileId: string,
  now: Date = new Date(),
): Promise<PagesView> {
  return pagesView(await readKnown(accountId, profileId), now);
}

/* ── the person's word ── */

const FOUND_ON: Readonly<Record<OwnPageRow["why"], string>> = {
  site: "linked from their website",
  given: "given as their website",
  name_town: "found by web search",
  part_town: "found by web search",
  name: "found by web search",
  said: "given by the owner",
};

const noteOf = (pages: readonly OwnPageRow[]): string =>
  OWN_PAGES_NOTE +
  pages.map((p) => `${shortAddress(p.url).slice(0, 200)} (${FOUND_ON[p.why]})`).join("; ");

const ownersFact = (key: string, value: string, note: string | null, at: string) =>
  createField<unknown>({
    id: fieldId(key),
    value,
    status: "answered",
    confidence: ownerConfidence("answered"),
    source: { kind: "owner_input" },
    observed_at: isoDateTime(at),
    recorded_at: isoDateTime(at),
    note,
  });

/** One person's word at a time for a business; an answer written meanwhile in their own words stands. */
async function onTheirWord(
  profileId: string,
  change: (tx: DbTx, at: string) => Promise<boolean>,
): Promise<void> {
  const written = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`own-pages:${profileId}`}))`);
    const social = await readCurrentField<unknown>(profileId, SOCIAL_KEY);
    if (social?.status === "answered" && !isOurs(social)) throw new OwnPagesError("moved");
    const at = new Date().toISOString();
    if (!(await change(tx, at))) return [];
    const yes = (
      await tx
        .select()
        .from(ownPages)
        .where(and(eq(ownPages.profile_id, profileId), eq(ownPages.state, "confirmed")))
    ).sort(
      (a, b) =>
        order(a.platform) - order(b.platform) ||
        Date.parse(a.created_at) - Date.parse(b.created_at),
    );
    const keys: string[] = [];
    const put = async (key: string, pages: OwnPageRow[], value: string) => {
      const now = await readCurrentField<unknown>(profileId, key);
      if (now?.status === "answered" && now.value === value) return;
      await writeField(profileId, ownersFact(key, value, noteOf(pages), at), { tx });
      keys.push(key);
    };
    const social_pages = yes.filter((p) => p.platform !== "google");
    if (social_pages.length > 0) {
      await put(SOCIAL_KEY, social_pages, social_pages.map((p) => shortAddress(p.url)).join(", "));
    }
    const listing = yes.filter((p) => p.platform === "google");
    if (listing.length > 0) await put(GOOGLE_KEY, listing.slice(-1), listing.at(-1)!.url);
    return keys;
  });
  for (const key of written) await runFieldValidation(profileId, key);
}

/** A yes, a no, or "we don't have one", to a page that was shown. */
export async function decidePage(profileId: string, id: string, choice: PageChoice): Promise<void> {
  await onTheirWord(profileId, async (tx, at) => {
    const [row] = await tx
      .update(ownPages)
      .set({ state: choice === "yes" ? "confirmed" : "declined", decided_at: at })
      .where(
        and(eq(ownPages.id, id), eq(ownPages.profile_id, profileId), eq(ownPages.state, "waiting")),
      )
      .returning();
    if (!row) throw new OwnPagesError("moved");
    if (choice === "none") {
      // The other one shown for this platform isn't theirs either.
      await tx
        .update(ownPages)
        .set({ state: "declined", decided_at: at })
        .where(
          and(
            eq(ownPages.profile_id, profileId),
            eq(ownPages.platform, row.platform),
            eq(ownPages.state, "waiting"),
          ),
        );
      await tx
        .insert(ownPages)
        .values({
          profile_id: profileId,
          platform: row.platform,
          key: "",
          url: "",
          why: "said",
          score: 0,
          state: "none",
          decided_at: at,
        })
        .onConflictDoNothing();
    }
    return choice === "yes";
  });
}

/** Pure: the pages a person typed: addresses, or a platform's name with an @name. */
export function pagesTyped(text: string): PageLink[] {
  const out: PageLink[] = [];
  const add = (link: PageLink | null) => {
    if (link && !out.some((o) => o.platform === link.platform && o.key === link.key)) {
      out.push(link);
    }
  };
  for (const word of text.slice(0, 1_000).split(/[\s,;]+/)) {
    if (/\.[a-z]{2,}\//i.test(word)) add(pageLink(word.replace(/[).]+$/, "")));
  }
  for (const p of profilesInAnswer(text.slice(0, 1_000))) add(pageLink(p.url));
  return out.slice(0, 10);
}

/** The pages the person gave themselves: a yes to each, whatever was said of it before. */
export async function givePages(profileId: string, text: string): Promise<void> {
  const links = pagesTyped(text);
  if (links.length === 0) throw new OwnPagesError("not_a_page");
  await onTheirWord(profileId, async (tx, at) => {
    for (const l of links) {
      await tx
        .insert(ownPages)
        .values({
          profile_id: profileId,
          platform: l.platform,
          key: l.key,
          handle: l.handle,
          url: l.url,
          name: l.name,
          why: "said",
          score: 0,
          state: "confirmed",
          decided_at: at,
        })
        .onConflictDoUpdate({
          target: [ownPages.profile_id, ownPages.platform, ownPages.key],
          set: { state: "confirmed", why: "said", url: l.url, decided_at: at },
        });
    }
    return true;
  });
}

/** "We have no pages": the question answered as the interview would take it. */
export async function haveNone(profileId: string): Promise<void> {
  const now = await readCurrentField<unknown>(profileId, SOCIAL_KEY);
  if (now?.status === "answered") throw new OwnPagesError("moved");
  await writeField(profileId, ownersFact(SOCIAL_KEY, "none", null, new Date().toISOString()));
}

/** The town, asked on the card when nothing on record or on the site says it. */
export async function giveTown(profileId: string, raw: string): Promise<void> {
  const town = raw.replace(/\s+/g, " ").trim();
  if (!TOWN_RE.test(town)) throw new OwnPagesError("not_a_town");
  await writeField(profileId, ownersFact(TOWN_KEY, town, null, new Date().toISOString()));
}

/** Where the answer was made page by page here: the platforms the person never said they have no page on. */
export async function platformsNotSaid(
  profileId: string,
): Promise<("facebook" | "instagram" | "tiktok")[]> {
  if (!isOurs(await readCurrentField<unknown>(profileId, SOCIAL_KEY))) return [];
  const none = await db
    .select({ platform: ownPages.platform })
    .from(ownPages)
    .where(and(eq(ownPages.profile_id, profileId), eq(ownPages.state, "none")));
  return (["facebook", "instagram", "tiktok"] as const).filter(
    (p) => !none.some((r) => r.platform === p),
  );
}
