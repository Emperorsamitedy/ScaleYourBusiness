// The address Shopify opens ScaleX at: after an install, and from the shop's
// own list of apps later (specs/one-button-connect-v1.md, Shopify).

import { shopifyOpenHandler } from "../../../../../lib/connectors/oauth/handlers";

export const GET = shopifyOpenHandler;
