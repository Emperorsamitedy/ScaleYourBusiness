// What a sign-in to Instagram, Facebook or TikTok asks for, and which line of
// the consent each part of it stands on — TASKS-TEDI 189, rule 13. Pure.

import { expectedExecutionScopes } from "../execution/verify";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";
import { EXECUTION_SCOPE_REGISTRY } from "../execution/scopes";
import type { AreaState, ServiceArea, ServicePlatform } from "../posting-service/client";
import {
  POSTING_SERVICE_AREAS,
  POSTING_SERVICE_NEEDED,
  areaState,
} from "../posting-service/client";

export type Areas = Record<ServiceArea, AreaState>;

/**
 * Who may be asked for TikTok's comments. TikTok refuses a whole sign-in when
 * one thing is left out, and no page says whether an account from the EU can
 * give comments, so asking everybody could cost a business its posting. Once
 * an EU account on a team test store has given them, "everyone" opens it.
 */
export const TIKTOK_COMMENTS: "test_stores" | "everyone" = "test_stores" as
  "test_stores" | "everyone";

/** Where TikTok never lets an app read messages: the EEA, Switzerland and the UK. */
const NO_TIKTOK_MESSAGES: ReadonlySet<string> = new Set(
  (
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
    "IS LI NO CH GB"
  ).split(" "),
);

export interface AskingBusiness {
  /** ISO alpha-2, or null when the business hasn't said: then no messages are asked for. */
  country: string | null;
  testStore: boolean;
  /** "Give more access" instead of the first sign-in. */
  more: boolean;
}

/** Everything one sign-in asks for. The only place that says so. */
export function areasFor(platform: ServicePlatform, who: AskingBusiness): ServiceArea[] {
  if (platform !== "tiktok") return [...POSTING_SERVICE_AREAS];
  const asked: ServiceArea[] = [...POSTING_SERVICE_NEEDED];
  if (!who.more) return asked;
  if (who.testStore || TIKTOK_COMMENTS === "everyone") asked.push("comments");
  if (who.testStore && who.country !== null && !NO_TIKTOK_MESSAGES.has(who.country)) {
    asked.push("messaging");
  }
  return asked;
}

/** What "Give more access" could add to what a connection has. Empty = nothing to ask. */
export function moreAreas(
  platform: ServicePlatform,
  who: Omit<AskingBusiness, "more">,
  given: Areas,
): ServiceArea[] {
  return areasFor(platform, { ...who, more: true }).filter(
    (a) => given[a] === "missing" || given[a] === "not_requested",
  );
}

/** The part of the sign-in a scope of the consent is about. */
export function areaOfScope(scope: string): ServiceArea | null {
  if (!scope.startsWith("posting_service.")) return null;
  if (scope.endsWith("_comments")) return "comments";
  if (scope.endsWith("_messages")) return "messaging";
  if (scope.endsWith("_figures")) return "analytics";
  return scope.startsWith("posting_service.publish_") ? "posting" : null;
}

const within = (areas: readonly string[], scope: string): boolean => {
  const area = areaOfScope(scope);
  return area !== null && areas.includes(area);
};

/** The consent's scopes for exactly these parts. */
export function scopesForAreas(platform: ServicePlatform, areas: readonly string[]): string[] {
  return expectedExecutionScopes(SERVICE_PROVIDER[platform]).filter((s) => within(areas, s));
}

/** The lines the owner reads for exactly these parts. */
export function linesForAreas(
  platform: ServicePlatform,
  areas: readonly string[],
): { scope: string; why: string }[] {
  return EXECUTION_SCOPE_REGISTRY[SERVICE_PROVIDER[platform]].consent
    .filter((c) => within(areas, c.scope))
    .map((c) => ({ scope: c.scope, why: c.why }));
}

/**
 * What came back, part by part, after a sign-in that asked for `asked`:
 * opened for it and not named as refused. What wasn't asked keeps what was
 * known before.
 */
export function areasAfterSignIn(args: {
  asked: readonly string[];
  opened: readonly string[];
  refused: readonly string[];
  before?: Areas | null;
}): Areas {
  return Object.fromEntries(
    POSTING_SERVICE_AREAS.map((a): [ServiceArea, AreaState] => [
      a,
      !args.asked.includes(a)
        ? (args.before?.[a] ?? "not_requested")
        : args.opened.includes(a) && !args.refused.includes(a)
          ? "granted"
          : "missing",
    ]),
  ) as Areas;
}

/**
 * What the service says now, held to the consent: a part no line of it covers
 * is never read as given, even where the platform would allow it. One that was
 * asked for and refused stays refused. The service saying nothing keeps what
 * was known.
 */
export function areasWithin(
  read: Areas | null,
  before: Areas,
  grantedScopes: readonly string[],
): Areas {
  return Object.fromEntries(
    POSTING_SERVICE_AREAS.map((a): [ServiceArea, AreaState] => {
      if (!grantedScopes.some((s) => areaOfScope(s) === a)) {
        return [a, before[a] === "missing" ? "missing" : "not_requested"];
      }
      const said = read?.[a] ?? "unknown";
      return [a, said === "unknown" ? before[a] : said];
    }),
  ) as Areas;
}

/**
 * Whether the service itself said every part that stands as given. Silent on
 * one, and what stands there is still only what a sign-in asked for.
 */
export function areasSaid(read: Areas | null, kept: Areas): boolean {
  return (
    read !== null &&
    POSTING_SERVICE_AREAS.every((a) => kept[a] !== "granted" || read[a] === "granted")
  );
}

/** The stored column, read back: anything unexpected is "unknown". */
export function storedAreas(value: unknown): Areas {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(POSTING_SERVICE_AREAS.map((a) => [a, areaState(v[a])])) as Areas;
}
