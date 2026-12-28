// Which platforms this server can offer one button for, and with what
// (specs/one-button-connect-v1.md). A platform is offered only when all it
// needs is set: its app's keys, and ScaleX's own address. The address a
// platform sends the owner back to is always built from APP_URL, never from
// the request, so it is exactly the one registered there.

import type { EnvSource, ReadAppEnv } from "../../env";
import { appUrl, shopifyAppEnv, squareAppEnv, stripeAppEnv } from "../../env";
import type { OneButtonOffer, OneButtonPlatform } from "./platforms";
import { ONE_BUTTON_PLATFORMS } from "./platforms";

export interface OneButtonConfig {
  platform: OneButtonPlatform;
  /** ScaleX's own address, without a trailing slash. */
  origin: string;
  redirect_uri: string;
  /** ScaleX's app at the platform; null for WooCommerce, which has none. */
  app: ReadAppEnv | null;
  /** Where the platform's page starts, when the environment names it. */
  install_url: string | null;
}

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLocal(origin: string): boolean {
  const host = new URL(origin).hostname;
  return LOCAL_HOSTS.has(host) || host.endsWith(".localhost");
}

/** ScaleX's address, when it is one a platform may send an owner back to. */
function ownOrigin(source: EnvSource): string | null {
  const raw = appUrl(source);
  if (raw === null) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol === "https:") return url.origin;
  return url.protocol === "http:" && isLocal(url.origin) ? url.origin : null;
}

/** The platform's own hosts an install address may lead to: a typing mistake must not send owners elsewhere. */
const INSTALL_HOSTS: Readonly<Partial<Record<OneButtonPlatform, RegExp>>> = {
  shopify: /^(apps|admin)\.shopify\.com$|^[a-z0-9][a-z0-9-]*\.myshopify\.com$/,
  stripe: /^marketplace\.stripe\.com$/,
};

function installUrl(platform: OneButtonPlatform, raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const url = new URL(raw);
    const ok = url.protocol === "https:" && INSTALL_HOSTS[platform]?.test(url.hostname) === true;
    return ok ? url.toString() : null;
  } catch {
    return null;
  }
}

export const callbackPath = (platform: OneButtonPlatform): string =>
  `/api/connections/${platform}/callback`;

/** Everything a press of this platform's button needs; null when something is missing. */
export function oneButtonConfig(
  platform: OneButtonPlatform,
  source: EnvSource = process.env,
): OneButtonConfig | null {
  const origin = ownOrigin(source);
  if (origin === null) return null;
  const base = { platform, origin, redirect_uri: `${origin}${callbackPath(platform)}` };
  if (platform === "woocommerce") {
    // The shop's server sends the key to us, and only over https.
    return origin.startsWith("https:") ? { ...base, app: null, install_url: null } : null;
  }
  const app = { square: squareAppEnv, stripe: stripeAppEnv, shopify: shopifyAppEnv }[platform](
    source,
  );
  if (app === null) return null;
  const install_url = installUrl(platform, app.install_url);
  // Set but not one of the platform's own addresses: not offered, rather than guessed.
  if (app.install_url !== null && install_url === null) return null;
  if (platform === "shopify" && install_url === null) return null;
  return { ...base, app, install_url };
}

/** What the connections screen is told; null keeps today's guided way as the only one. */
export function oneButtonOffer(
  provider: string,
  source: EnvSource = process.env,
): OneButtonOffer | null {
  const platform = ONE_BUTTON_PLATFORMS.find((p) => p === provider);
  if (platform === undefined || oneButtonConfig(platform, source) === null) return null;
  return {
    start: `/api/connections/${platform}/start`,
    asks_address: platform === "woocommerce",
  };
}
