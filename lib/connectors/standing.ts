// Where each platform on /connections stands: the one answer the menu, the
// bell, Home, Getting started and Lex give (TASKS-TEDI 159). A platform is one
// row however many connections it holds, a file brought in is none, and one
// that waits for its owner isn't counted as connected. Pure and safe in the
// browser; standing-read.ts reads one business. standing.test.ts holds this to
// the page's own rows (components/connections/rows.ts) and its heading.

import { BOOKINGS_IMPORT_PROVIDER } from "../bookings/source";
import { needsFixing } from "./needs-fixing";
import { isPostingServiceProvider } from "../execution/posting-service-route";
import type { WantedId } from "./wanted";
import { WANTED_NAMES } from "./wanted";

export type RowState =
  | "connected"
  /** It stopped, or was refused something its owner can put right. */
  | "needs_fixing"
  /** Only its permission to change things is held: nothing reads it. */
  | "not_reading"
  | "not_connected";

/** A row of the connections table, as far as this needs it. */
export interface HeldRow {
  provider: string;
  purpose: string;
  status: string;
  last_error: string | null;
  last_sync_at: string | null;
}

export interface PlatformStanding {
  /** The id of its row on /connections. */
  id: string;
  /** Its own name, the same in every language; campaign email's is said by the reader's catalogue. */
  label: string;
  state: RowState;
  /**
   * Its figures or reviews are being read now, whatever its permission to change
   * things is waiting for. A sign-in that only posts reads none; one through the
   * posting service reads the account too (TASKS-TEDI 189).
   */
  reads: boolean;
  /** A permission to change things is held, working or not. */
  acts: boolean;
  last_read: string | null;
}

/** Read with a key or a sign-in of their own. */
const KEY_ROWS = [
  "shopify",
  "woocommerce",
  "stripe",
  "square",
  "ga4",
  "search_console",
  "meta_ads",
] as const satisfies readonly WantedId[];

/** The second permission, to change things, in the same row. */
const CHANGES: Partial<Record<(typeof KEY_ROWS)[number], string>> = {
  shopify: "shopify_write",
  meta_ads: "meta_ads",
};

/** One sign-in that both reads and acts. */
const SIGN_IN_ROWS = [
  "google_business_reviews",
  "google_ads",
  "tiktok_ads",
] as const satisfies readonly WantedId[];

/** The campaign emails' row, which no answer names. */
export const EMAIL_ROW = "email_campaign";

/** Rows there are only while they are held. */
const OTHER_NAMES: Readonly<Record<string, string>> = { nav_online_szamla: "NAV Online Számla" };

/** Pure: every row, once, with where it stands. */
export function standings(
  rows: readonly HeldRow[],
  i: {
    /** The connected Facebook Page has its Instagram account with it. */
    pageHasInstagram: boolean;
  },
): PlatformStanding[] {
  const held = rows.filter((r) => r.status !== "disconnected");
  const find = (purpose: string, provider: string): HeldRow | null =>
    held.find((r) => r.purpose === purpose && r.provider === provider) ?? null;
  const state = (on: HeldRow | null, error: string | null = null): RowState =>
    on === null ? "not_connected" : needsFixing(on.status, error) ? "needs_fixing" : "connected";
  const works = (r: HeldRow | null) => r?.status === "connected";

  const keyRow = (id: string, label: string, changes: string | null): PlatformStanding => {
    const key = find("measure", id);
    const change = changes === null ? null : find("execute", changes);
    const broken =
      state(key, key?.last_error) === "needs_fixing" || state(change) === "needs_fixing";
    return {
      id,
      label,
      state: broken
        ? "needs_fixing"
        : key !== null
          ? "connected"
          : change !== null
            ? "not_reading"
            : "not_connected",
      reads: state(key, key?.last_error) === "connected",
      acts: change !== null,
      last_read: key?.last_sync_at ?? null,
    };
  };
  const signIn = (id: (typeof SIGN_IN_ROWS)[number]): PlatformStanding => {
    const on = find("execute", id);
    return {
      id,
      label: WANTED_NAMES[id],
      state: state(on, on?.last_error),
      reads: state(on, on?.last_error) === "connected",
      acts: on !== null,
      last_read: on?.last_sync_at ?? null,
    };
  };
  const posting = (
    id: "instagram" | "facebook" | "tiktok" | typeof EMAIL_ROW,
    label: string,
    on: HeldRow | null,
  ): PlatformStanding => {
    const reading = on !== null && isPostingServiceProvider(on.provider);
    return {
      id,
      label,
      state: state(on),
      reads: reading && works(on),
      acts: on !== null,
      last_read: reading ? on.last_sync_at : null,
    };
  };
  const page = find("execute", "meta_publish");
  const pageInstagram = works(page) && i.pageHasInstagram ? page : null;
  const instagram = find("execute", "instagram_publish");
  const tiktok = find("execute", "tiktok_publish");
  /** The business's own sign-in comes first, unless posts already go through the service. */
  const throughService = (id: string, own: HeldRow | null, ownWorks: boolean) =>
    ownWorks ? own : (find("execute", id) ?? own);

  const known = new Set<string>(KEY_ROWS);
  return [
    posting(
      "instagram",
      WANTED_NAMES.instagram,
      throughService(
        "instagram_service",
        instagram ?? pageInstagram,
        works(instagram) || pageInstagram !== null,
      ),
    ),
    posting(
      "facebook",
      WANTED_NAMES.facebook,
      throughService("facebook_service", page, works(page)),
    ),
    posting("tiktok", WANTED_NAMES.tiktok, throughService("tiktok_service", tiktok, works(tiktok))),
    ...KEY_ROWS.map((id) => keyRow(id, WANTED_NAMES[id], CHANGES[id] ?? null)),
    ...SIGN_IN_ROWS.map(signIn),
    posting(EMAIL_ROW, "Campaign email", find("execute", EMAIL_ROW)),
    ...held
      .filter(
        (r) =>
          r.purpose === "measure" &&
          !known.has(r.provider) &&
          // Appointments from a file have their own sheet, and no row.
          r.provider !== BOOKINGS_IMPORT_PROVIDER,
      )
      .map((r) => keyRow(r.provider, OTHER_NAMES[r.provider] ?? r.provider, null)),
  ];
}

export interface StandingCounts {
  /** Connected and working: the page's own figure. */
  connected: number;
  needs_fixing: number;
  /** Those whose figures or reviews are being read. */
  reading: number;
}

/** Pure: how many there are of each. */
export function countStandings(list: readonly PlatformStanding[]): StandingCounts {
  const of = (state: RowState) => list.filter((s) => s.state === state).length;
  return {
    connected: of("connected"),
    needs_fixing: of("needs_fixing"),
    reading: list.filter((s) => s.reads).length,
  };
}
