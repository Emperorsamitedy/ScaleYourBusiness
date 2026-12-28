# Connecting Stripe, Shopify, Square and WooCommerce with one button (v1)

What `lib/connectors/oauth` relies on. Read on **2026-12-28** in each
platform's own documentation. `verified: true` means a page of the platform
stated it; `false` means the pages read did not, and the code then takes the
safe reading. **Nothing here was tried against a real platform account**: no app
is registered yet, so every path is tested against fakes only.

Why a button and not a browser that Lex drives: the owner signs in on the
platform's own page and says yes there. ScaleX never sees a password, and the
platform records who gave what. Reading only, always (rule 9); a permission to
change something stays its own consent.

## At a glance

| Platform    | What ScaleX must have first                                                           | Who can press it then                                    |
| ----------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| WooCommerce | Nothing: only ScaleX's own https address                                              | Every shop, at once                                      |
| Square      | An application in Square's Developer Console                                          | Every seller, as far as the pages say (see below)        |
| Stripe      | A published Stripe App                                                                | Testers before Stripe's review, everybody after it       |
| Shopify     | A public app, approved, with approval for protected customer data and fixed addresses | One's own test shops before approval, everybody after it |

## Square

| Fact | Page | verified |
| ---- | ---- | -------- |
| Authorize at `https://connect.squareup.com/oauth2/authorize` with `client_id`, `scope` (space separated), `state`, `redirect_uri`; the sandbox is `connect.squareupsandbox.com` | developer.squareup.com/docs/oauth-api/create-urls-for-square-authorization | true |
| `session=false` makes the seller sign in, so the right account is chosen; the sandbox does not support it | same | true |
| Back with `code` and `state`, or `error=access_denied`; the code works once, for five minutes | developer.squareup.com/docs/oauth-api/receive-and-manage-tokens | true |
| Trade and renew at `POST /oauth2/token`; `redirect_uri` is sent again when it was in the authorize address | developer.squareup.com/reference/square/oauth-api/obtain-token | true |
| Access lasts thirty days; the renewal token of the code flow does not end and stays the same | developer.squareup.com/docs/oauth-api/refresh-revoke-limit-scope | true |
| Square asks for a renewal every seven days or sooner. ScaleX renews after six | developer.squareup.com/docs/oauth-api/best-practices | true |
| Reads and their permissions: payments `PAYMENTS_READ`; locations `MERCHANT_PROFILE_READ`; bookings `APPOINTMENTS_READ` and `APPOINTMENTS_ALL_READ`; orders `ORDERS_READ` | developer.squareup.com/docs/oauth-api/square-permissions | true |
| `POST /oauth2/token/status` lists the permissions a token really has. ScaleX reads it before storing anything | what `lib/connectors/providers/square.ts` already relied on; the page itself was not read again | false |
| Redirect addresses are https (http only for localhost in the sandbox) and registered exactly | developer.squareup.com/docs/oauth-api/create-urls-for-square-authorization | true |
| Other sellers can use the application without a listing in Square's App Marketplace. Only answers in Square's forum say so | developer.squareup.com/forums | false |
| Which error a taken-back permission gives at renewal, as against a wrong secret of ScaleX's. ScaleX keeps reading with what it holds, and asks the owner to connect again only when that has ended | none | false |

## Stripe

| Fact | Page | verified |
| ---- | ---- | -------- |
| Connect's `read_only` sign-in is for registered extensions only; a platform must ask for `read_write`. So Connect is **not** used: ScaleX never asks for write | docs.stripe.com/connect/oauth-reference | true |
| For read-only access Stripe says to build a Stripe App, which replaces extensions | docs.stripe.com/connect/oauth-standard-accounts | true |
| A Stripe App carries only the permissions in its manifest, shown before install; `stripe_api_access_type: oauth`, `distribution_type: public`, `allowed_redirect_uris` | docs.stripe.com/stripe-apps/api-authentication/oauth, docs.stripe.com/stripe-apps/reference/app-manifest | true |
| Install page `https://marketplace.stripe.com/oauth/v2/authorize` with `client_id`, `redirect_uri`, `state`; the test link's address differs per app | docs.stripe.com/stripe-apps/api-authentication/oauth | true |
| Trade and renew at `POST https://api.stripe.com/v1/oauth/token`, Basic auth with the developer's key; a restricted key needs write on "Connect OAuth" | same | true |
| The code works once, for five minutes; access lasts one hour; the renewal token one year, and each renewal gives a new one and ends the old | same | true |
| The answer's `scope` is `stripe_apps`. ScaleX refuses any other, `read_write` above all | same | true |
| Which manifest permission opens `GET /v1/balance_transactions`: `balance_transaction_source_read` by its name; the page says it implies balance read | docs.stripe.com/stripe-apps/reference/permissions | false |
| How a "no" on the install page comes back. ScaleX takes `error=access_denied` as no, any other as unfinished | none | false |
| Publishing: an activated account, an English listing, a review of about four business days; the public link works only after it. Before that, up to twenty-five outside testers | docs.stripe.com/stripe-apps/publish-app, docs.stripe.com/stripe-apps/test-app | true |
| Installing needs a person who may install apps on the account | docs.stripe.com/stripe-apps/test-app | true |

## Shopify

| Fact | Page | verified |
| ---- | ---- | -------- |
| Authorize at `https://{shop}/admin/oauth/authorize` with `client_id`, `scope`, `redirect_uri`, `state` | shopify.dev/docs/apps/build/authentication-authorization/access-tokens/authorization-code-grant | true |
| Every address Shopify sends carries `hmac`: the other parameters, sorted, HMAC-SHA256 with the app's secret; `shop` must match `{name}.myshopify.com` | same, and Shopify's own open source library for how the text is joined | true |
| Trade at `POST https://{shop}/admin/oauth/access_token` with `expiring=1`: access for one hour, a renewal token for ninety days, a new one at each renewal | same | true |
| A renewal that is over answers 401 `invalid_grant` | same | true |
| Access that ends is required of public apps made since 2026-04-01 and of every app made since 2026-12-01 | same | true |
| A custom app installs on one shop, or the shops of one Plus organization; the kind of distribution cannot be changed later. So only a **public** app fits ScaleX | shopify.dev/docs/apps/launch/distribution/select-distribution-method | true |
| An install begins on a Shopify page; an app may not ask for the shop's address; it signs in at once, before anything else | shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements (2.3) | true |
| Orders are protected customer data, even without names. A public app asks for approval; test shops work before it | shopify.dev/docs/apps/launch/protected-customer-data | true |
| Public apps need a list of fixed addresses they call from: since 2026-11-20 without it no new installs, from 2027-01-15 no access | shopify.dev/docs/apps/build/dev-dashboard/ip-allowlist | true |
| Three webhooks about customer data (`customers/data_request`, `customers/redact`, `shop/redact`) before the review. **Not built** | shopify.dev/docs/apps/build/compliance/privacy-law-compliance | true |
| Charges for the app go through Shopify's billing; an app that charges elsewhere can't be listed | app-store-requirements (1.2) | true |
| Shopify is "not currently accepting" apps that connect to a till outside Shopify. ScaleX reads Square, so this has to be asked before applying | same | true |
| The first request after an install is a GET to the app's address with `shop`, `timestamp`, `hmac` | an older shopify.dev tutorial | false |

ScaleX asks for `read_orders` and `read_products` and nothing more. Who left a
cart (`read_customers`) and orders older than sixty days (`read_all_orders`)
stay with the owner's own key, which can be given them.

## WooCommerce

| Fact | Page | verified |
| ---- | ---- | -------- |
| `{shop}/wc-auth/v1/authorize` with `app_name`, `scope` (`read`), `user_id`, `return_url`, `callback_url` (https) | woocommerce.github.io/woocommerce-rest-api-docs (Authentication endpoint) | true |
| The shop's server posts `key_id`, `user_id`, `consumer_key`, `consumer_secret`, `key_permissions` to `callback_url`, before it sends the person back with `success` 1 or 0 | same, and WooCommerce's source, `class-wc-auth.php` | true |
| When our server answers anything but 200, the shop deletes the key it just made | `class-wc-auth.php` | true |
| The person needs the right to manage the shop | `class-wc-auth.php` | true |
| The page lists coupons, customers, orders and reports, and products for `read`; it can't be narrowed. ScaleX opens orders and products only | `class-wc-auth.php` | true |
| The key does not end; the owner deletes it under WooCommerce, Settings, Advanced, REST API | not read; it is what the guided steps already say | false |
| A shop whose security plugin or plain links switch the page off. The guided way remains | none | false |

## What holds in ScaleX

- **The state** is signed and names one press; it is spent the first time it
  comes back, whatever the answer, from whomever. It lasts twenty minutes.
- **The browser** that pressed the button holds the other half in a cookie only
  the server reads. Another browser, or another account, spends the press and
  connects nothing.
- **The way out** is a page of ScaleX's own that leaves at once, not a redirect:
  the app's `form-action` policy stops a submitted form's redirect to any
  address it doesn't name, and a shop's own website can't be named beforehand.
- **The way back** is always built from `APP_URL`, never from the request.
- **One permission too many** and nothing is stored.
- **At rest**: `encryptSecret`, one JSON object marked `via: "one_button"`. The
  paste box refuses that mark.
- **Renewal** happens before a read, one at a time per connection. "It has
  ended" stops the connection at once and asks the owner to connect again;
  silence counts as one failed read, and what is held is used while it lasts.
- **A WooCommerce key** waits encrypted for the owner's return and goes with the
  press: when it is spent, or when a later press or the daily read finds its
  time over.

What is left open: a person who talks an owner into approving on their own shop
an address the first person began. The key then reaches ScaleX for the first
person's press, but only the browser that began it can collect it, and only
within twenty minutes. It can read orders and products. WooCommerce's page has
no protection against this that an app can add.

Disconnecting wipes ScaleX's copy. The app or key is also still listed at the
platform until the owner removes it there.
