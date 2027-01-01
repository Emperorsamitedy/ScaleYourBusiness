// Provider resolution — P3-20a (Session D, layer D0).
//
// executions.provider is a string, and until now nothing mapped it back
// to the object that can undo it: the site route hard-coded the fixture
// site executor, which was honest for one provider and a trap for the
// second. This map is the one place a provider id becomes a provider.
//
// The map is typed Record<ExecutionProviderId, ExecutionProvider>, so a
// registry entry without a provider — or a provider without a registry
// entry — fails the build, not a request. Adding a real provider (Meta,
// D1) is one registry edit (the pinned-literal friction) and one line
// here.

import type { ExecutionProviderId } from "../scopes";
import { EXECUTION_SCOPE_REGISTRY, isExecutionProviderId } from "../scopes";
import type { ExecutionProvider } from "./fixture";
import { fixtureExecutor } from "./fixture";
import { fixtureSiteExecutor } from "./fixture-site";
import { emailCampaignExecutor } from "./email-campaign";
import { googleAdsExecutor } from "./google-ads";
import { googleBusinessExecutor } from "./google-business";
import { instagramPublishExecutor, metaAdsExecutor, metaPublishExecutor } from "./meta";
import { purchaseOrderExecutor } from "./purchase-order";
import { followUpExecutor } from "./followup-email";
import { tiktokAdsExecutor } from "./tiktok-ads";
import { shopifyWriteExecutor } from "./shopify";
import { tiktokPublishExecutor } from "./tiktok";
import {
  facebookServiceExecutor,
  instagramServiceExecutor,
  tiktokServiceExecutor,
} from "./posting-service";
import { presenceSiteExecutor } from "./presence-site";
import { serviceInboxExecutor } from "./service-inbox";

const PROVIDERS: Readonly<Record<ExecutionProviderId, ExecutionProvider>> = {
  fixture: fixtureExecutor,
  fixture_site: fixtureSiteExecutor,
  meta_publish: metaPublishExecutor,
  // 2026-11-08, the owner's override: an approved video posted to TikTok (irreversible).
  tiktok_publish: tiktokPublishExecutor,
  // 2026-12-15, the owner: Instagram posting through Instagram's own sign-in (irreversible).
  instagram_publish: instagramPublishExecutor,
  // TASKS-TEDI 144 (2026-12-28): Instagram and a Facebook Page through a posting service that says it holds Meta's permissions.
  instagram_service: instagramServiceExecutor,
  facebook_service: facebookServiceExecutor,
  // 2027-01-01: TikTok through the same service, with its own TikTok app (irreversible).
  tiktok_service: tiktokServiceExecutor,
  // TASKS-TEDI 190: an approved answer to a comment or message on one of those three.
  service_inbox: serviceInboxExecutor,
  meta_ads: metaAdsExecutor,
  email_campaign: emailCampaignExecutor,
  // I-45a: read-only use of a write-capable consent — refuses every op.
  google_business_reviews: googleBusinessExecutor,
  // P6-04: an approved purchase order, emailed to its supplier (rule 27 amended).
  purchase_order: purchaseOrderExecutor,
  // P5-16b: an approved deal follow-up, emailed to its contact (rule 29 amended 2026-11-16).
  followup_email: followUpExecutor,
  // P2-20 / P3-22: Google Ads — pause, resume, daily budget, each reversible.
  google_ads: googleAdsExecutor,
  // TikTok Ads (2026-11-08): pause, resume and re-budget, the Meta ad ops' TikTok twins.
  tiktok_ads: tiktokAdsExecutor,
  // D6 (2026-11-16): page words, bundles and markdowns on a Shopify store, each reversible.
  shopify_write: shopifyWriteExecutor,
  // P-4a (owner, 2026-11-23): the one page a business approved, on ScaleX's own address.
  presence_site: presenceSiteExecutor,
};

export class UnknownExecutionProviderError extends Error {
  readonly status = 422;
  constructor(id: string) {
    super(`"${id}" is not a registered execution provider`);
    this.name = "UnknownExecutionProviderError";
  }
}

/** The provider object for a registry id. Unknown ids throw — never a silent fallback. */
export function executionProvider(id: string): ExecutionProvider {
  if (!isExecutionProviderId(id)) throw new UnknownExecutionProviderError(id);
  return PROVIDERS[id];
}

/** Every registered provider id, for iteration and the build gate. */
export const EXECUTION_PROVIDER_IDS: readonly ExecutionProviderId[] = Object.keys(
  EXECUTION_SCOPE_REGISTRY,
) as ExecutionProviderId[];
