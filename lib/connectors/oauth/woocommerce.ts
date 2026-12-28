// WooCommerce's own page for giving an app a key (specs/one-button-connect-v1.md,
// WooCommerce). There is no app to register: the owner's website shows the
// page, makes the key when they press Approve, and its server posts the key to
// ours. Only read access is asked for, and only a key marked read is kept; the
// shop deletes the key itself when ours refuses it.

import { isForbiddenHost } from "../providers/woocommerce";
import type { OneButtonConfig } from "./config";

/** The shop's address as it was typed, made whole; null when it can't be a public website. */
export function shopAddress(typed: unknown): string | null {
  if (typeof typed !== "string" || typed.length > 300) return null;
  const text = typed.trim();
  if (text === "" || /\s/.test(text)) return null;
  // A shop's address is typed without its beginning; http is asked for over https.
  const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text.replace(/^http:\/\//i, "https://")
    : `https://${text}`;
  let url: URL;
  try {
    url = new URL(whole);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (isForbiddenHost(url.hostname)) return null;
  // The WordPress address, not a page of its admin or shop that was copied.
  const path = url.pathname.replace(/\/(wp-admin|wp-login\.php|shop)(\/.*)?$/i, "");
  return `${url.origin}${path.replace(/\/+$/, "")}`;
}

export function wooAuthorizeUrl(config: OneButtonConfig, state: string, site: string): string {
  const url = new URL(`${site}/wc-auth/v1/authorize`);
  url.searchParams.set("app_name", "ScaleX");
  url.searchParams.set("scope", "read");
  url.searchParams.set("user_id", state);
  url.searchParams.set("return_url", config.redirect_uri);
  url.searchParams.set("callback_url", `${config.origin}/api/connections/woocommerce/keys`);
  return url.toString();
}

export interface WooKeys {
  state: string;
  consumer_key: string;
  consumer_secret: string;
}

/** What the shop's server posted, when it is a key that can only read. */
export function readWooKeys(body: unknown): WooKeys | "too_much" | null {
  if (body === null || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const state = b["user_id"];
  const key = b["consumer_key"];
  const secret = b["consumer_secret"];
  if (typeof state !== "string" || typeof key !== "string" || typeof secret !== "string") {
    return null;
  }
  if (!/^ck_[A-Za-z0-9]{8,120}$/.test(key) || !/^cs_[A-Za-z0-9]{8,120}$/.test(secret)) return null;
  if (b["key_permissions"] !== "read") return "too_much";
  return { state, consumer_key: key, consumer_secret: secret };
}
