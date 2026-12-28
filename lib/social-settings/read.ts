// The account settings a connection already lets ScaleX see (task 123 of
// TASKS-TEDI, specs/account-settings-v1.md).
//
// READS ONLY, with the permissions the posting and review connections already
// hold: a Facebook Page's own fields, an Instagram professional account's own
// fields, TikTok's creator_info (through the posting module, which reads it
// before every post) and the Google listing the reviews are read from. No
// setting is ever changed from here, no public profile page is opened
// (specs/social-profiles-v1.md), and read.test.ts scans this source for any
// other address or method. Tokens travel in a header and are never logged.
//
// Google is read only when a person asks for it: the consent they gave names
// reviews, replies and hours, not a monthly look at the whole listing.

import { META_GRAPH_ORIGIN } from "../connectors/providers/meta-ads";
import { dbPublishBackend } from "../content/publishing";
import type { TikTokCreatorView } from "../content/tiktok-publish";
import { tiktokCreatorView } from "../content/tiktok-publish";
import { googleBusinessEnv } from "../env";
import { activeExecutionConnection, executionSecret } from "../execution/connections";
import { INSTAGRAM_GRAPH_ORIGIN, META_EXEC_API_VERSION } from "../execution/providers/meta";
import type { GbpListing } from "../google-business/client";
import { readListing, refreshAccess } from "../google-business/client";
import { GOOGLE_PROVIDER, readGoogleSecret } from "../google-business/consent";
import type { Ask } from "../research/social-connected";
import { asker } from "../research/social-connected";
import { profileUrl } from "../research/social-profiles";
import type { Facts, SeenAccount } from "./rules";
import type { SettingPlatform } from "./types";

type Body = Record<string, unknown>;

/** A field's text; undefined when the answer didn't hold it. */
const text = (b: Body, k: string): string | undefined =>
  typeof b[k] === "string" ? (b[k] as string) : undefined;
const has = (v: string | undefined): boolean | undefined =>
  v === undefined ? undefined : v.trim() !== "";
/** Only what was said is kept: a key with undefined would read as an answer once stored. */
const said = (f: { [K in keyof Facts]: Facts[K] | undefined }): Facts =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as Facts;

export async function readPageSettings(
  cred: { access_token: string; page_id: string },
  ask: Ask,
  at: string,
): Promise<SeenAccount | null> {
  const page = await ask(
    `${META_GRAPH_ORIGIN}/${META_EXEC_API_VERSION}/${cred.page_id}?fields=name,username,about,is_published,category,category_list,location,single_line_address`,
    cred.access_token,
  );
  if (page === null) return null;
  const list = Array.isArray(page["category_list"]) ? (page["category_list"] as Body[]) : [];
  const names = list.flatMap((c) => (typeof c?.["name"] === "string" ? [c["name"]] : []));
  const loc = page["location"] as Body | undefined;
  const line = text(page, "single_line_address");
  const username = text(page, "username");
  const handle = username || text(page, "name") || null;
  return {
    platform: "facebook",
    handle,
    url: profileUrl("facebook", username || cred.page_id),
    at,
    facts: said({
      ...(typeof page["is_published"] === "boolean" ? { published: page["is_published"] } : {}),
      category: names.length > 0 ? names.join(", ") : text(page, "category"),
      place:
        loc === undefined && line === undefined
          ? undefined
          : Boolean(line?.trim() || (typeof loc?.["street"] === "string" && loc["street"].trim())),
      about: has(text(page, "about")),
      username: has(username),
    }),
  };
}

export async function readInstagramSettings(
  cred: { access_token: string; ig_user_id: string },
  origin: string,
  ask: Ask,
  at: string,
): Promise<SeenAccount | null> {
  const me = await ask(
    `${origin}/${META_EXEC_API_VERSION}/${cred.ig_user_id}?fields=username,name,biography`,
    cred.access_token,
  );
  const username = me && text(me, "username");
  if (!me || !username) return null;
  return {
    platform: "instagram",
    handle: username,
    url: profileUrl("instagram", username),
    at,
    facts: said({ professional: true, name: text(me, "name"), bio: text(me, "biography") }),
  };
}

/** Pure: TikTok's creator_info into facts. The posts' audience options say which kind of account it is. */
export function tiktokSettings(
  v: Pick<
    TikTokCreatorView,
    | "username"
    | "nickname"
    | "tiktok_options"
    | "comment_disabled"
    | "duet_disabled"
    | "stitch_disabled"
  >,
  at: string,
): SeenAccount {
  const options: readonly string[] = v.tiktok_options;
  const open = options.includes("PUBLIC_TO_EVERYONE")
    ? true
    : options.includes("FOLLOWER_OF_CREATOR")
      ? false
      : undefined;
  return {
    platform: "tiktok",
    handle: v.username ?? v.nickname ?? null,
    url: v.username ? profileUrl("tiktok", v.username) : null,
    at,
    facts: said({
      public: open,
      comments: !v.comment_disabled,
      // A private account can't have them, whatever its switches say.
      remix: open === false ? undefined : !v.duet_disabled && !v.stitch_disabled,
    }),
  };
}

export function googleSettings(l: GbpListing, url: string | null, at: string): SeenAccount {
  return {
    platform: "google",
    handle: l.title,
    url,
    at,
    facts: said({
      verified: l.verified ?? undefined,
      open: l.open ?? undefined,
      category: l.category ?? undefined,
      hours: l.has_hours,
      special: l.special_days,
      phone: l.has_phone,
      website: l.has_website,
      place: l.has_place,
      about: l.has_description,
    }),
  };
}

export interface SettingsRead {
  accounts: SeenAccount[];
  failed: SettingPlatform[];
}

export interface ReadOpts {
  accountId: string;
  now: Date;
  /** Only these; all of them when left out. */
  only?: readonly SettingPlatform[];
  /** A person asked: then, and only then, the Google listing is read too. */
  asked: boolean;
}

export type SettingsReader = (opts: ReadOpts) => Promise<SettingsRead>;

/** The live reader. Never throws: a connection that is missing or refused is left out. */
export const liveSettingsReader: SettingsReader = async ({ accountId, now, only, asked }) => {
  const at = now.toISOString();
  const ask = asker(fetch);
  const out: SettingsRead = { accounts: [], failed: [] };
  const wants = (p: SettingPlatform) => only === undefined || only.includes(p);
  const keep = (p: SettingPlatform, seen: SeenAccount | null) => {
    if (seen) out.accounts.push(seen);
    else out.failed.push(p);
  };

  if (wants("facebook") || wants("instagram")) {
    const meta = await dbPublishBackend()
      .credential(accountId)
      .catch(() => null);
    if (meta && !("refused" in meta)) {
      if (meta.page_id && wants("facebook")) {
        const cred = { access_token: meta.access_token, page_id: meta.page_id };
        keep("facebook", await readPageSettings(cred, ask, at));
      }
      if (meta.ig_user_id && wants("instagram")) {
        const cred = { access_token: meta.access_token, ig_user_id: meta.ig_user_id };
        keep("instagram", await readInstagramSettings(cred, META_GRAPH_ORIGIN, ask, at));
      }
    }
  }
  if (wants("instagram") && !out.accounts.some((a) => a.platform === "instagram")) {
    const ig = await dbPublishBackend({ provider: "instagram_publish" })
      .credential(accountId)
      .catch(() => null);
    if (ig && !("refused" in ig) && ig.ig_user_id) {
      out.failed = out.failed.filter((p) => p !== "instagram");
      const cred = { access_token: ig.access_token, ig_user_id: ig.ig_user_id };
      keep("instagram", await readInstagramSettings(cred, INSTAGRAM_GRAPH_ORIGIN, ask, at));
    }
  }
  if (wants("tiktok") && (await activeExecutionConnection(accountId, "tiktok_publish"))) {
    const view = await tiktokCreatorView(accountId, { now }).catch(() => null);
    keep("tiktok", view && tiktokSettings(view, at));
  }
  if (asked && wants("google")) {
    const row = await activeExecutionConnection(accountId, GOOGLE_PROVIDER);
    const env = googleBusinessEnv();
    if (row && env) {
      keep(
        "google",
        await (async () => {
          const secret = readGoogleSecret(executionSecret(row));
          const { access_token } = await refreshAccess(env, secret.refresh_token);
          return googleSettings(
            await readListing(access_token, secret.location),
            secret.maps_uri,
            at,
          );
        })().catch(() => null),
      );
    }
  }
  return out;
};
