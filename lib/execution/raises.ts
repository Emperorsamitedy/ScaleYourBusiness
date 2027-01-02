// Which connected accounts can be given more access — TASKS-TEDI 103.
//
// The read registry (lib/connectors/scopes) and the write registry (./scopes)
// each speak only for themselves. This is the one table between them: the
// permissions to change something that an account already read may also be
// given. Holding one never grants the other: each is its own consent, asked
// for on its own card (rule 13). Pure, and safe in the browser.

import type { ProviderId } from "../connectors/scopes";
import type { ExecutionProviderId } from "./scopes";

/**
 * Read connection → the write consents its account may be given, in the order
 * they are listed. Meta's one account holds the ads, the Page and Instagram.
 */
export const RAISES = {
  shopify: ["shopify_write"],
  meta_ads: ["meta_ads", "meta_publish", "instagram_publish"],
} as const satisfies Partial<Record<ProviderId, readonly ExecutionProviderId[]>>;

/** The write consents no read connection leads to, and why. */
export const NO_READ_SIDE = {
  fixture: "proven in tests, never offered",
  fixture_site: "proven in tests, never offered",
  instagram_service:
    "Instagram is connected by this consent itself; the service gives reading and posting together",
  facebook_service:
    "the Page is connected by this consent itself; the service gives reading and posting together",
  tiktok_service:
    "TikTok is connected by this consent itself; the service gives reading and posting together",
  service_inbox: "answering is allowed with the sign-in to Instagram, Facebook or TikTok itself",
  tiktok_publish: "TikTok is connected by this consent itself; nothing reads it before",
  tiktok_ads: "TikTok gives reading and changing together, so the one consent is all of it",
  google_business_reviews:
    "Google has one permission for both, so the one consent is all of it, unless it was given under earlier wording",
  google_ads: "Google has one permission for both, so the one consent is all of it",
  email_campaign: "ScaleX's own email service: no account of the business's",
  purchase_order: "ScaleX's own email service: each order carries its own approval",
  followup_email: "ScaleX's own email service: each email carries its own approval",
  presence_site: "ScaleX's own server: each page carries its own approval",
} as const satisfies Partial<Record<ExecutionProviderId, string>>;

export interface HeldConnection {
  provider: string;
  status: "connected" | "paused" | "failed" | "disconnected";
  /** Working, but given before the consent covered all it does now (./earlier-consent); null when that couldn't be checked. */
  earlier_consent?: boolean | null;
}

export interface Raise {
  write: ExecutionProviderId;
  /** The read connection it is offered for; null for a permission already given that stopped. */
  from: ProviderId | null;
  /** Renew: given under earlier wording, so the same consent is asked for once more. */
  how: "allow" | "reconnect" | "renew";
}

/**
 * Pure: what can be given now. First the permissions given that paused and
 * wait for a new sign-in, then those given under earlier wording, then those
 * an account being read could still have.
 */
export function raises(i: {
  reads: readonly HeldConnection[];
  /** Null when the write side couldn't be read: what is missing isn't known, so nothing is offered. */
  writes: readonly HeldConnection[] | null;
  /** Whether this server can ask for it at all. */
  offered: (write: ExecutionProviderId) => boolean;
  /** Permissions another one already covers (Instagram, through the Page Meta's holds). */
  covered?: ReadonlySet<ExecutionProviderId>;
}): Raise[] {
  if (i.writes === null) return [];
  const held = i.writes.filter((w) => w.status !== "disconnected");
  const known = [...Object.values(RAISES).flat(), ...Object.keys(NO_READ_SIDE)] as string[];
  const again = (how: "reconnect" | "renew", is: (w: HeldConnection) => boolean): Raise[] =>
    held
      .filter((w) => is(w) && known.includes(w.provider))
      .map((w) => ({ write: w.provider as ExecutionProviderId, from: null, how }))
      // Where this server can't ask for it again, its button would lead nowhere.
      .filter((r) => i.offered(r.write));
  const out: Raise[] = [
    ...again("reconnect", (w) => w.status === "paused"),
    ...again("renew", (w) => w.status === "connected" && w.earlier_consent === true),
  ];
  for (const [from, writes] of Object.entries(RAISES) as [
    ProviderId,
    readonly ExecutionProviderId[],
  ][]) {
    if (!i.reads.some((r) => r.provider === from && r.status === "connected")) continue;
    for (const write of writes) {
      if (held.some((w) => w.provider === write)) continue;
      if (!i.offered(write) || i.covered?.has(write)) continue;
      out.push({ write, from, how: "allow" });
    }
  }
  return out;
}
