// A business's own profile, read through the account it connected (task 69
// of TASKS-TEDI, specs/social-profiles-v1.md).
//
// READS ONLY. Four requests exist here: a Facebook Page's own fields and its
// newest post, an Instagram professional account's own fields with its
// newest post, TikTok's user info and TikTok's list of the account's videos
// (a POST by TikTok's design, which reads). Nothing is written to a platform,
// and social-connected.test.ts scans this source for any other address.
//
// The tokens are the ones the posting connections already hold, used within
// the read permissions they were granted (lib/execution/scopes.ts). They
// travel in a header, never in an address, and are never logged. A
// connection that is missing, paused or refused is "not connected" here,
// and no new permission is asked for. Reading a credential goes through the
// posting connections' own code, which may renew a token that is due.

import { META_GRAPH_ORIGIN } from "../connectors/providers/meta-ads";
import { postingServiceAssets } from "../content/publish";
import { dbPublishBackend } from "../content/publishing";
import { freshTikTokCredential } from "../content/tiktok-publish";
import { INSTAGRAM_GRAPH_ORIGIN, META_EXEC_API_VERSION } from "../execution/providers/meta";
import { TIKTOK_API_ORIGIN, tiktokExecution } from "../execution/providers/tiktok";
import { picturePrint } from "./social-picture";
import type { ProfileSeen, SocialPlatform } from "./social-profiles";
import { profileUrl } from "./social-profiles";

const TIMEOUT_MS = 10_000;

export interface ConnectedProfile {
  platform: SocialPlatform;
  handle: string;
  url: string;
  seen: ProfileSeen;
}

type Body = Record<string, unknown>;
export type Ask = (url: string, token: string, json?: Body) => Promise<Body | null>;

/** The one request seam, over a given fetch. */
export const asker =
  (fetchFn: typeof fetch): Ask =>
  async (url, token, json) => {
    try {
      const res = await fetchFn(url, {
        method: json ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${token}`,
          ...(json ? { "content-type": "application/json" } : {}),
        },
        ...(json ? { body: JSON.stringify(json) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body: unknown = await res.json().catch(() => null);
      return res.ok && body !== null && typeof body === "object" ? (body as Body) : null;
    } catch {
      return null;
    }
  };

const obj = (v: unknown): Body => (v !== null && typeof v === "object" ? (v as Body) : {});
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;
const firstOf = (v: unknown): Body | undefined => {
  const list = obj(v)["data"];
  return Array.isArray(list) ? obj(list[0]) : undefined;
};
const instant = (v: unknown): string | null => {
  const t = typeof v === "number" ? v * 1000 : typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
type Print = (url: string) => Promise<string | null>;
const printed = async (v: unknown, print: Print) => {
  const url = str(v);
  return url === null ? null : print(url);
};

/** A Facebook Page's own fields, and the day of its newest post when Meta gives the Page's token. */
export async function readFacebookPage(
  cred: { access_token: string; page_id: string },
  ask: Ask,
  print: Print,
): Promise<ConnectedProfile | null> {
  const base = `${META_GRAPH_ORIGIN}/${META_EXEC_API_VERSION}/${cred.page_id}`;
  const page = await ask(
    `${base}?fields=name,username,about,website,cover,picture{is_silhouette,url},access_token`,
    cred.access_token,
  );
  if (page === null) return null;
  const picture = obj(obj(page["picture"])["data"]);
  const token = str(page["access_token"]);
  const posts = token ? await ask(`${base}/posts?limit=1&fields=created_time`, token) : null;
  const newest = posts && Array.isArray(posts["data"]) ? firstOf(posts) : undefined;
  const handle = str(page["username"]) ?? cred.page_id;
  const silhouette = picture["is_silhouette"];
  return {
    platform: "facebook",
    handle,
    url: profileUrl("facebook", handle),
    seen: {
      name: str(page["name"]),
      bio: str(page["about"]),
      // The field may hold several addresses; the first is the one shown first.
      link: str(page["website"])?.split(/[\s,]+/)[0] ?? null,
      has_cover: str(obj(page["cover"])["source"]) !== null,
      ...(typeof silhouette === "boolean" ? { has_picture: !silhouette } : {}),
      picture: silhouette === true ? null : await printed(picture["url"], print),
      ...(newest === undefined ? {} : { last_post_at: instant(newest["created_time"]) }),
    },
  };
}

/** An Instagram professional account's own fields and the day of its newest post. */
export async function readInstagram(
  cred: { access_token: string; ig_user_id: string },
  origin: string,
  ask: Ask,
  print: Print,
): Promise<ConnectedProfile | null> {
  const me = await ask(
    `${origin}/${META_EXEC_API_VERSION}/${cred.ig_user_id}?fields=username,name,biography,website,profile_picture_url,media_count,media.limit(1){timestamp}`,
    cred.access_token,
  );
  const username = me && str(me["username"]);
  if (!me || !username) return null;
  const newest = firstOf(me["media"]);
  const last =
    newest && Object.keys(newest).length > 0
      ? { last_post_at: instant(newest["timestamp"]) }
      : me["media_count"] === 0
        ? { last_post_at: null }
        : {};
  return {
    platform: "instagram",
    handle: username,
    url: profileUrl("instagram", username),
    seen: {
      name: str(me["name"]),
      bio: str(me["biography"]),
      link: str(me["website"]),
      has_picture: str(me["profile_picture_url"]) !== null,
      picture: await printed(me["profile_picture_url"], print),
      ...last,
    },
  };
}

/**
 * TikTok: the shown name, the picture and the newest video's day. The bio,
 * its link and the @name need a permission ScaleX does not hold
 * (user.info.profile), so they are left as not seen.
 */
export async function readTikTok(
  token: string,
  ask: Ask,
  print: Print,
): Promise<{ name: string | null; seen: ProfileSeen; handle: string | null } | null> {
  const info = await ask(
    `${TIKTOK_API_ORIGIN}/v2/user/info/?fields=open_id,display_name,avatar_url`,
    token,
  );
  const user = info && obj(obj(info["data"])["user"]);
  if (!user) return null;
  const list = await ask(
    `${TIKTOK_API_ORIGIN}/v2/video/list/?fields=id,create_time,share_url`,
    token,
    { max_count: 1 },
  );
  const data = obj(list?.["data"]);
  const videos = Array.isArray(data["videos"]) ? (data["videos"] as unknown[]) : null;
  const newest = videos && obj(videos[0]);
  const handle = /tiktok\.com\/@([^/?#]+)/i.exec(str(newest?.["share_url"]) ?? "")?.[1] ?? null;
  const name = str(user["display_name"]);
  return {
    name,
    handle,
    seen: {
      name,
      picture: await printed(user["avatar_url"], print),
      ...(videos === null
        ? {}
        : { last_post_at: videos.length === 0 ? null : instant(newest?.["create_time"]) }),
    },
  };
}

/** What the business's connections let ScaleX see of its own profiles. */
export interface ConnectedRead {
  profiles: ConnectedProfile[];
  /** TikTok's read when no video gave the @name: matched to the address the business gave. */
  tiktok: ProfileSeen | null;
  /** Connected, but the platform gave nothing back this time. */
  failed: SocialPlatform[];
  /** Connected through the posting service, which posts and shows no profile. */
  posting?: SocialPlatform[];
}

export type ConnectedReader = (accountId: string, now: Date) => Promise<ConnectedRead>;

/** The live reader over the posting connections. Never throws: a connection it can't use is skipped. */
export const liveConnectedReader: ConnectedReader = async (accountId, now) => {
  const ask = asker(fetch);
  const print: Print = (url) => picturePrint(url);
  const out: ConnectedRead = { profiles: [], tiktok: null, failed: [] };
  const keep = (platform: SocialPlatform, p: ConnectedProfile | null) => {
    if (p) out.profiles.push(p);
    else out.failed.push(platform);
  };
  const meta = await dbPublishBackend()
    .credential(accountId)
    .catch(() => null);
  if (meta && !("refused" in meta)) {
    if (meta.page_id) {
      keep(
        "facebook",
        await readFacebookPage(
          { access_token: meta.access_token, page_id: meta.page_id },
          ask,
          print,
        ),
      );
    }
    if (meta.ig_user_id) {
      keep(
        "instagram",
        await readInstagram(
          { access_token: meta.access_token, ig_user_id: meta.ig_user_id },
          META_GRAPH_ORIGIN,
          ask,
          print,
        ),
      );
    }
  }
  if (!out.profiles.some((p) => p.platform === "instagram")) {
    const ig = await dbPublishBackend({ provider: "instagram_publish" })
      .credential(accountId)
      .catch(() => null);
    if (ig && !("refused" in ig) && ig.ig_user_id) {
      out.failed = out.failed.filter((p) => p !== "instagram");
      keep(
        "instagram",
        await readInstagram(
          { access_token: ig.access_token, ig_user_id: ig.ig_user_id },
          INSTAGRAM_GRAPH_ORIGIN,
          ask,
          print,
        ),
      );
    }
  }
  const service = await postingServiceAssets(accountId).catch(() => null);
  if (service) {
    out.posting = (["instagram", "facebook", "tiktok"] as const).filter((p) => service[p] !== null);
  }
  const tiktok = await freshTikTokCredential(accountId, tiktokExecution.calls.fresh, now).catch(
    () => null,
  );
  if (tiktok && !("refused" in tiktok)) {
    const read = await readTikTok(tiktok.credential.access_token, ask, print);
    if (read === null) out.failed.push("tiktok");
    else if (read.handle === null) out.tiktok = read.seen;
    else {
      out.profiles.push({
        platform: "tiktok",
        handle: read.handle,
        url: profileUrl("tiktok", read.handle),
        seen: read.seen,
      });
    }
  }
  return out;
};
