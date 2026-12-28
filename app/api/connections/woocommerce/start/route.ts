// One-button connecting, step 1 (lib/connectors/oauth, specs/one-button-connect-v1.md).

import { startHandler, startLinkHandler } from "../../../../../lib/connectors/oauth/handlers";

export const POST = startHandler("woocommerce");
export const GET = startLinkHandler("woocommerce");
