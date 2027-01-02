// The one list of /connections (TASKS-TEDI 140, 142): each platform once, with
// all there is about it in its own row. Pure, so it is tested. A row's reading
// key and its permission to change things stay two connections with two
// consents (rule 13); this only says which stand in the same row.

import type { WantedPlatform } from "../../lib/connectors/wanted";
import { isOptionalGrant } from "../../lib/connectors/scopes";
import type { HeldConnection, Raise } from "../../lib/execution/raises";
import type { AppLocale } from "../../lib/i18n/locales";
import { needsFixing } from "./fix";
import { accessGiven, newestRead, offersMore } from "./given";
import type { CountedConnection, SocialRow } from "./patch";
import { canConnect, joinSentences, lastRead, listParts, socialRows } from "./patch";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import { SERVICE_ID, isPostingPlatform, serviceStands } from "./posting";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, WRITE_CARD_IDS, returnCard } from "./raise";
import type { Connection, ProviderOption } from "./types";
import type { CnTr, GuideEntry } from "./words";
import { givesText, sentence } from "./words";

/** One platform of the list, whichever way it is connected. */
export interface ListRow {
  id: string;
  label: string;
  /** What it gives, in a few words. */
  gives: string;
  /** Connected, for reading, for changes or for both. */
  held: boolean;
  broken: boolean;
  /** False when it can't be connected here yet: nothing to press. */
  available: boolean;
  /** Where it stands couldn't be read just now: nothing to press either. */
  unread: boolean;
  /** When it was last read, as the row prints it; null when it isn't, or never was. */
  at: string | null;
  /** It works, but its last read failed or none has run yet; null where neither is so, or nothing reads. */
  read: "failed" | "never" | null;
  /** False where only its permission to change things is held, so nothing of it is read yet. */
  reading: boolean;
  /** The key that reads it, and its form. */
  source: { provider: ProviderOption | null; connection: Connection | null } | null;
  /** Its permission to change things: the card drawn in its row. */
  card: WriteCardId | null;
  /** Its reading key and its permission are two connections, and the permission is held and working. */
  changes: boolean;
  /** The row that holds its connection, where that isn't its own: Instagram, through the Page. */
  through: "facebook" | null;
  /** Its button's own words, where "Connect" doesn't say it all; null elsewhere. */
  connect: string | null;
  /** Through the posting service: how much was really given (TASKS-TEDI 191); absent elsewhere. */
  given?: Access | null;
  /** What ScaleX can do there without connecting it, and where; absent elsewhere. */
  instead?: { words: string; href: string };
}

type Status = CountedConnection["status"];
interface SignIn {
  configured: boolean;
  connection: { status: Status; last_error: string | null } | null;
}
type ReadingSignIn = SignIn & {
  last_read: string | null;
  /** The last read said it failed, where the connection's own last error doesn't. */
  read_failed?: boolean;
};

export interface ListInput {
  providers: readonly ProviderOption[];
  /** The reading connections still held. */
  live: readonly Connection[];
  /** The permissions to change things still held; what a card's own data says comes first. */
  writes: readonly { provider: string; status: Status }[];
  /** The cards that could be read, so can be drawn. */
  drawn: ReadonlySet<WriteCardId>;
  /** Meta's connection has the Page's Instagram account with it. */
  metaHasInstagram: boolean;
  /** When that connection last read how the posts did; null while there is none. */
  metaRead?: { last_read?: string | null; last_read_failed?: boolean } | null;
  instagram: SignIn | null;
  tiktok: (SignIn & { audited: boolean }) | null;
  google: ReadingSignIn | null;
  gads: (ReadingSignIn & { access_level?: string | null }) | null;
  ttads: ReadingSignIn | null;
  email: { configured: boolean; connection: { status: Status } | null } | null;
  /** Instagram, the Facebook Page and TikTok through the posting service; empty where it isn't set up. */
  posting: readonly PostingCard[];
  /** Cards asked for by the address: their row is there, set up or not. */
  shown: ReadonlySet<WriteCardId>;
  /** The platforms the owner's answers name. */
  wanted: readonly WantedPlatform[];
  /** The weekly summary can go out on WhatsApp here. */
  whatsapp?: boolean;
}

/** The permission card behind each social connection. */
const SOCIAL_CARD: Readonly<Record<SocialRow["via"], WriteCardId>> = {
  meta_publish: "meta_publish",
  instagram: "instagram_publish",
  tiktok: "tiktok_publish",
  instagram_service: "instagram_service",
  facebook_service: "facebook_service",
  tiktok_service: "tiktok_service",
};

/** The business's own sign-in in each of those rows. */
export const OWN_CARD: Readonly<Record<PostingCard["platform"], WriteCardId>> = {
  instagram: "instagram_publish",
  facebook: "meta_publish",
  tiktok: "tiktok_publish",
};

/**
 * Pure: whether the business's own sign-in is offered where the posting
 * service's stands. Until the platform has opened ScaleX's own app to
 * everyone, that sign-in turns away whoever isn't invited, so it is there only
 * for who holds it, or just used it.
 */
export function offersOwnWay(i: {
  /** The service's sign-in stands in the row. */
  aside: boolean;
  held: boolean;
  used: boolean;
  /** The platform has opened ScaleX's own app to everyone. */
  open: boolean;
}): boolean {
  return !i.aside || i.held || i.used || i.open;
}

/** The permission in the row of a platform a key reads; null where there is none. */
const cardApart = (id: string): WriteCardId | null =>
  WRITE_CARD_IDS.find((c) => WRITE_CARDS[c].row === id && WRITE_CARDS[c].reads === "apart") ?? null;

/** Pure: what a row says of its last read; nothing where the row itself is to be put right. */
const readState = (works: boolean, failed: boolean, at: string | null): ListRow["read"] =>
  !works ? null : failed ? "failed" : at === null ? "never" : null;

/** Pure: comments and messages are read there, or will be once it is connected. */
function readsWhatPeopleWrite(card: PostingCard): boolean {
  const parts = ["comments", "messaging"] as const;
  return card.connection_id === null
    ? parts.every((a) => card.can_ask?.includes(a) === true)
    : parts.every((a) => card.areas?.[a] === "granted");
}

/** Pure: every platform once. */
export function listRows(i: ListInput, t: CnTr, locale: AppLocale, now: number): ListRow[] {
  const at = (read: string | null) => (read === null ? null : lastRead(read, now, locale));
  const source = (
    id: string,
    label: string,
    provider: ProviderOption | null,
    connection: Connection | null,
  ): ListRow => {
    const apart = cardApart(id);
    const change = i.writes.find((w) => w.provider === apart)?.status ?? null;
    const changeBroken = change !== null && needsFixing(change, null);
    const readBroken = connection !== null && needsFixing(connection.status, connection.last_error);
    return {
      id,
      label,
      gives: t.has(`panel.gives.${id}`)
        ? t(`panel.gives.${id}`)
        : provider === null
          ? ""
          : givesText(t, id, provider.guide, locale),
      held: connection !== null || change !== null,
      broken: changeBroken || readBroken,
      available:
        connection !== null || change !== null || canConnect(id, provider?.one_button != null),
      unread: false,
      at: at(connection?.last_sync_at ?? null),
      read: readState(
        connection !== null && !readBroken,
        connection?.last_error != null,
        connection?.last_sync_at ?? null,
      ),
      reading: connection !== null || change === null,
      source: { provider, connection },
      card: apart !== null && i.drawn.has(apart) ? apart : null,
      changes: change !== null && !changeBroken,
      through: null,
      connect: null,
    };
  };
  const signIn = (
    card: "google_business_reviews" | "google_ads" | "tiktok_ads",
    /** The platform's own name, the same in every language. */
    label: string,
    view: ReadingSignIn | null,
  ): ListRow[] => {
    if (view === null) return [];
    const on = view.connection;
    if (!view.configured && on === null && !i.shown.has(card)) return [];
    return [
      {
        id: card,
        label,
        // Google refuses every real ad account until it has approved ScaleX.
        gives:
          card === "google_ads" && on === null && i.gads?.access_level === "test"
            ? joinSentences(
                [sentence(t(`panel.gives.${card}`), locale), t("panel.testOnly")],
                locale,
              )
            : t(`panel.gives.${card}`),
        held: on !== null,
        broken: on !== null && needsFixing(on.status, on.last_error),
        available: view.configured || on !== null,
        unread: false,
        at: at(view.last_read),
        read: readState(
          on !== null && !needsFixing(on.status, on.last_error),
          on?.last_error != null || view.read_failed === true,
          view.last_read,
        ),
        reading: true,
        source: null,
        card,
        changes: false,
        through: null,
        connect: null,
      },
    ];
  };
  const social = socialRows({
    meta: i.writes.find((w) => w.provider === "meta_publish")?.status ?? null,
    metaHasInstagram: i.metaHasInstagram,
    instagram:
      i.instagram === null
        ? null
        : {
            configured: i.instagram.configured,
            status: i.instagram.connection?.status ?? null,
          },
    tiktok:
      i.tiktok === null
        ? null
        : { configured: i.tiktok.configured, status: i.tiktok.connection?.status ?? null },
    service: {
      instagram: i.posting.find((p) => p.platform === "instagram") ?? null,
      facebook: i.posting.find((p) => p.platform === "facebook") ?? null,
      tiktok: i.posting.find((p) => p.platform === "tiktok") ?? null,
    },
  }).map((s): ListRow => {
    const card = SOCIAL_CARD[s.via];
    const through = s.id === "instagram" && s.via === "meta_publish" ? "facebook" : null;
    const service = i.posting.find((p) => SERVICE_ID[p.platform] === s.via);
    // The business's own sign-in posts, and the service's would give more (TASKS-TEDI 191).
    const instead = i.posting.some((p) => p.platform === s.id && offersMore(p));
    const posts = t(
      service !== undefined && readsWhatPeopleWrite(service)
        ? "panel.social.postsAndPeople"
        : s.reads
          ? "panel.social.postsAndReads"
          : "panel.social.posts",
    );
    // Whose reading of the posts' figures is told here: the posting service's and the Page's own.
    const figures = service ?? (s.via === "meta_publish" ? i.metaRead : null) ?? null;
    const read = service === undefined ? (figures?.last_read ?? null) : newestRead(service);
    return {
      id: s.id,
      label: s.label,
      gives: !s.available
        ? t("panel.tiktok.soon")
        : s.via === "tiktok" && i.tiktok?.audited === false
          ? joinSentences([sentence(posts, locale), t("panel.tiktok.private")], locale)
          : posts,
      held: s.status !== null,
      broken: s.status !== null && needsFixing(s.status, null),
      available: s.available,
      unread: s.available && !i.drawn.has(card),
      at: at(read),
      read: readState(
        figures !== null && s.status === "connected",
        figures?.last_read_failed === true,
        read,
      ),
      reading: true,
      source: null,
      card: through === null && i.drawn.has(card) ? card : null,
      changes: false,
      through,
      connect: service === undefined ? null : t(`posting.connect.${service.platform}`),
      ...(service !== undefined
        ? { given: accessGiven(service) }
        : instead
          ? { given: "part" as const }
          : {}),
    };
  });
  const rows: ListRow[] = [
    ...i.providers.map((p) =>
      source(p.id, p.label, p, i.live.find((c) => c.provider === p.id) ?? null),
    ),
    // A live connection to a source no longer offered still gets its row.
    ...i.live
      .filter((c) => !i.providers.some((p) => p.id === c.provider))
      .map((c) => source(c.provider, c.label, null, c)),
    ...social,
    // Google's and TikTok's own sign-ins, where this server has them.
    ...signIn("google_business_reviews", "Google Business Profile", i.google),
    ...signIn("google_ads", "Google Ads", i.gads),
    ...signIn("tiktok_ads", "TikTok Ads", i.ttads),
    ...(i.email === null
      ? []
      : [
          {
            id: "email_campaign",
            label: t("write.label.email_campaign"),
            gives: t("panel.gives.email_campaign"),
            held: i.email.connection !== null,
            broken: i.email.connection !== null && needsFixing(i.email.connection.status, null),
            available: i.email.configured || i.email.connection !== null,
            unread: false,
            at: null,
            read: null,
            reading: true,
            source: null,
            card: "email_campaign" as const,
            changes: false,
            through: null,
            connect: null,
          },
        ]),
  ];
  // Named in an answer, with no row above: ScaleX can't connect it, or it couldn't be read.
  for (const w of i.wanted) {
    if (rows.some((r) => r.id === w.id)) continue;
    const known = w.state !== "not_yet" && w.state !== "not_needed";
    rows.push({
      id: w.id,
      label: w.label,
      // One this server can't connect yet: what it will give, and what to do until then.
      gives:
        !known && t.has(`panel.meanwhile.${w.id}`)
          ? joinSentences(
              [sentence(t(`panel.gives.${w.id}`), locale), t(`panel.meanwhile.${w.id}`)],
              locale,
            )
          : "",
      held: false,
      broken: false,
      available: known,
      unread: known,
      at: null,
      read: null,
      reading: true,
      source: null,
      card: null,
      changes: false,
      through: null,
      connect: null,
      // Not a connection to their WhatsApp: a message to the owner, set up on Watching.
      ...(w.id === "whatsapp" && i.whatsapp === true
        ? { instead: { words: t("panel.whatsapp"), href: "/watch" } }
        : {}),
    });
  }
  return rows;
}

export type PagePart = "yours" | "connected" | "start" | "more";
export const PAGE_PARTS: readonly PagePart[] = ["yours", "connected", "start", "more"];

/** `source` is null where the sign-in itself may change things, so it counts as more access. */
type Placed = Pick<ListRow, "id" | "held" | "broken" | "available" | "changes" | "source">;

/**
 * Pure: where each row stands, once. The owner's own platforms come first:
 * what must be put right, what is connected, what is left to connect, and
 * what ScaleX can't connect yet. Of what is connected, what ScaleX may also
 * change stands before what it only reads. "Best to connect first" is there
 * only when none of their own is left to connect.
 */
export function pageParts<T extends Placed>(
  rows: readonly T[],
  first: readonly string[],
  wanted: readonly Pick<WantedPlatform, "id" | "state">[],
): Record<PagePart, T[]> {
  const named = wanted.filter((w) => w.state !== "not_needed").map((w) => w.id);
  const own = named.flatMap((id) => rows.filter((r) => r.id === id));
  const rest = listParts(
    rows.filter((r) => !named.includes(r.id)),
    first,
  );
  const left = own.filter((r) => !r.held && r.available);
  const yours = [
    ...byAccess(own.filter((r) => r.held)),
    ...left,
    ...own.filter((r) => !r.held && !r.available),
  ];
  const connected = byAccess(rest.connected);
  return left.length > 0
    ? { yours, connected, start: [], more: [...rest.start, ...rest.more] }
    : { yours, ...rest, connected };
}

/** Pure: connected rows: what must be put right, then those with more access first. */
function byAccess<T extends Placed>(rows: readonly T[]): T[] {
  const rank = (r: T) => (r.broken ? 0 : r.changes || r.source === null ? 1 : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

/**
 * Pure: the one row whose button is filled: what stopped and must be put
 * right. Every other button looks the same, so none seems already pressed.
 */
export function leadRow<T extends Placed>(parts: Record<PagePart, readonly T[]>): T | null {
  return PAGE_PARTS.flatMap((p) => parts[p]).find((r) => r.broken) ?? null;
}

/**
 * Pure: whether a row shows its permission to change things. Where a key reads
 * the platform, connecting comes first: until then it is there only when it is
 * held, or was asked for by name.
 */
export function showsChanges(
  row: Pick<ListRow, "source" | "card">,
  writeHeld: ReadonlySet<string>,
  shown: ReadonlySet<string>,
): boolean {
  if (row.card === null) return false;
  if (row.source === null || row.source.connection !== null) return true;
  return writeHeld.has(row.card) || shown.has(row.card);
}

/**
 * Pure: what a connected row could still be given, said in the row itself:
 * the permission to change things, or the rest of one given for less. One that
 * stopped is the row's own "Fix".
 */
export function couldGive(
  row: Pick<ListRow, "source" | "card">,
  more: readonly Raise[],
): "allow" | "renew" | null {
  const how = more.find((r) => r.write === row.card)?.how ?? null;
  if (how === "renew") return "renew";
  return how === "allow" && row.source !== null ? "allow" : null;
}

/**
 * Pure: what ScaleX asks a platform to let it read that this connection wasn't
 * given: its optional parts. Shopify's one button never asks who left a cart,
 * so there it isn't missing.
 */
export function optionalLeft(
  provider: Pick<ProviderOption, "guide">,
  connection: Pick<Connection, "granted_scopes" | "provider" | "one_button">,
): GuideEntry[] {
  if (connection.provider === "shopify" && connection.one_button === true) return [];
  return provider.guide.filter(
    (g) => isOptionalGrant(g) && !connection.granted_scopes.includes(g.scope),
  );
}

/** How much access a row has: all this way of connecting can give, or some of it still left to give. */
export type Access = "all" | "part";

/**
 * Pure: how much access a connected, working row has (TASKS-TEDI 145). Null
 * wherever that isn't certain, or something can still be given in the row
 * (couldGive): then it says nothing of it.
 */
export function accessOf(
  row: Pick<
    ListRow,
    "id" | "held" | "broken" | "available" | "unread" | "source" | "card" | "through" | "given"
  >,
  i: {
    /** Whether this person may connect and give permissions; false while that isn't known. */
    may: boolean;
    /** The permissions to change things held; null when they couldn't be read. */
    writes: readonly HeldConnection[] | null;
    more: readonly Raise[];
  },
): Access | null {
  if (!i.may || i.writes === null) return null;
  if (!row.held || row.broken || !row.available || row.unread) return null;
  // By the platform, not by the card drawn: a card that couldn't be read isn't drawn.
  const permission =
    row.through !== null ? "meta_publish" : row.source === null ? row.card : cardApart(row.id);
  if (permission !== null) {
    const held = i.writes.find((w) => w.provider === permission && w.status !== "disconnected");
    // `false` only: null is an earlier consent that couldn't be checked.
    if (held?.status !== "connected" || held.earlier_consent !== false) return null;
    if (i.more.some((r) => r.write === permission)) return null;
  }
  // Through the posting service it goes by what was really given, never by what was asked.
  if (row.given !== undefined) return row.given;
  if (row.source === null) return permission === null ? null : "all";
  const { provider, connection } = row.source;
  if (provider === null || connection?.status !== "connected") return null;
  // Given, and kept back by Shopify until the owner allows customer data there too.
  if (connection.customer_data_withheld === true) return "part";
  // One it can't do without is missing: that is no optional part.
  const held = connection.granted_scopes;
  if (provider.guide.some((g) => !isOptionalGrant(g) && !held.includes(g.scope))) return null;
  return optionalLeft(provider, connection).length > 0 ? "part" : "all";
}

/** What an address is about, and what to bring into sight for it. */
export interface Landing {
  /** The row to open. */
  row: string | null;
  card: WriteCardId | null;
  /** Its form opens with it. */
  form: boolean;
  /** What is scrolled to; null where the page's own deep link does it (DeepLinkMark). */
  bring: "card" | "row" | "files" | null;
}

const ROW_PLACE = "cn-src-";

/**
 * Pure: where an address lands. The page once had three parts, and links and
 * emails still name them (`?tab=`): one to a permission opens its platform's
 * row with that permission in it, and one to the owner's files goes to them.
 */
export function landing(search: string): Landing | null {
  const q = new URLSearchParams(search);
  const focus = q.get("focus");
  const named = WRITE_CARD_IDS.find((id) => WRITE_CARDS[id].title === focus);
  if (named !== undefined) {
    return { row: WRITE_CARDS[named].row, card: named, form: true, bring: null };
  }
  const back = returnCard(search);
  if (back !== null) return { row: WRITE_CARDS[back].row, card: back, form: false, bring: "card" };
  if (q.get("guide") === "page") return { row: "facebook", card: null, form: false, bring: "row" };
  if (focus?.startsWith(ROW_PLACE)) {
    return { row: focus.slice(ROW_PLACE.length), card: null, form: false, bring: null };
  }
  if (q.get("tab") === "files" && focus === null) {
    return { row: null, card: null, form: false, bring: "files" };
  }
  return null;
}

/**
 * Pure: the card that stands in that one's row now. An address may name
 * Instagram's own sign-in where the posting service's stands, or the other way
 * round once the business has its own: it is the platform that was meant. A
 * return from a sign-in is that sign-in's own, and stays with it.
 */
export function standingCard(
  card: WriteCardId,
  i: {
    posting: readonly PostingCard[];
    /** The own sign-ins held, working or not. */
    ownHeld: Readonly<Record<PostingCard["platform"], boolean>>;
  },
): WriteCardId {
  const { row } = WRITE_CARDS[card];
  if (!isPostingPlatform(row)) return card;
  const service = i.posting.find((p) => p.platform === row) ?? null;
  if (serviceStands(service, i.ownHeld[row])) return SERVICE_ID[row];
  return card === SERVICE_ID[row] ? OWN_CARD[row] : card;
}

/**
 * Pure: the same for an address that comes while the page is open already (the
 * bell's link, or one of Lex's). Its row may only be unfolded, which the page's
 * own deep link doesn't see, so the screen goes to it itself.
 */
export function landingLater(search: string): Landing | null {
  const land = landing(search);
  if (land === null || land.bring !== null) return land;
  return { ...land, bring: land.card !== null ? "card" : "row" };
}
