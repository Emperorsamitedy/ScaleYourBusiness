# The posting service (Zernio) — what ScaleX relies on (v1)

Read 2026-12-28 from Zernio's documentation (docs.zernio.com), its OpenAPI file
and its own company pages, for posting to Instagram and Facebook without a Meta
app of ScaleX's own (owner, 2026-12-28: "I need a way around this meta stuff.
It needs a developer stuff and I don't really have that right now."). A
business connects its Instagram professional account and its Facebook Page
through Zernio's app by ordinary sign-in on Meta's own screen. ScaleX's existing
engine then publishes approved posts there and reads back the link and the
figures. TikTok was added on 2027-01-01, the same way: a business signs in on
TikTok's own screen and needs no developer account (see "TikTok").

Each fact is `verified: true` when the page named beside it says it, and
`verified: false` when the pages are silent or the thing can only be seen in
use. True means "documented", not "seen working": no account was made and no
call was sent. For every `false` row the code handles both cases.

This route sits **beside** ScaleX's own sign-ins (`meta_publish`,
`instagram_publish` and `tiktok_publish`), never in place of them. A business that has one of those
keeps it, and it is preferred. The approval, the emergency stop,
`SESSION_D_REAL_WRITES`, watching mode, the Trust Ladder, ComplianceGate and the
Proof Ledger all come before the first call below.

The team holds one key, `ZERNIO_API_KEY`, in the environment. Meta's tokens stay
with Zernio and never reach ScaleX. One client module makes every request from
a fixed list, and a test fails when another is added. Tests run against fakes,
never the network.

## Pages read

- Overview, errors, limits: `/v2`, `/v2/errors`, `/guides/error-handling`, `/guides/v2-limits`, `/guides/rate-limits`, `/guides/idempotency`
- Many customers under one key: `/multi-tenant`, `/multi-tenant/own-apps`, `/multi-tenant/analytics`, `/guides/profiles`
- Connecting: `/guides/connecting-accounts`, `/v2/connections/*`, `/v2/accounts/*`
- Publishing: `/guides/media-uploads`, `/guides/post-lifecycle`, `/v2/posts/*`, `/v2/jobs/get-job`, `/platforms/instagram/*`, `/platforms/facebook/*`
- Figures: `/v2/metrics/get-post-metrics`, `/platforms/instagram/analytics`, `/platforms/facebook/analytics`
- TikTok, read 2027-01-01: `/platforms/tiktok`, `/platforms/tiktok/fields`, `/platforms/tiktok/posts`, `/platforms/tiktok/analytics`, `/v2/accounts/get-publishing-limits`, and again `/v2/posts/get-post`, `/v2/posts/create-post-platform-deletion`, `/guides/connecting-accounts`
- Webhooks, prices, privacy: `/webhooks`, `/pricing/*`, `/security/zero-content-retention`
- OpenAPI file, version `2.20261228.143354`: https://zernio.com/openapi-v2.yaml
- Company pages: https://zernio.com/instagram/app-review, `/tos`, `/dpa`, `/subprocessors`, `/privacy-policy`, and https://trust.zernio.com

## The calls ScaleX needs, and no others

Everything is under `https://api.zernio.com/v2`.

| # | Call | What for |
| --- | --- | --- |
| 1 | `POST /profiles` | one profile per business |
| 2 | `GET /profiles?externalId=` | find that profile again |
| 3 | `POST /connections` | the sign-in link |
| 4 | `GET /connections/{connectionId}` | how the sign-in ended, and the Pages to choose from |
| 5 | `POST /connections/{connectionId}/complete` | the chosen Facebook Page. Not built: Zernio's own Page picker asks, and takes one (`hostedSelection`, `singleSelection`) |
| 6 | `GET /accounts?profileId=&platform=` | the business's accounts and whether they need signing in again |
| 7 | `POST /posts` | publish an approved post now |
| 8 | `GET /posts/{postId}` | state, link, error |
| 9 | `GET /posts?externalId=` | "did this one already go out?" before any later retry |
| 10 | `GET /metrics/posts?postId=` | figures of ScaleX's own posts |
| 11 | `DELETE /accounts/{accountId}` | disconnect |
| 12 | `POST /posts/{postId}/platform-deletions` | take down a post ScaleX published, Facebook only |
| 13 | `DELETE /posts/{postId}` | stop a post ScaleX sent that is not live yet |
| 14 | `GET /jobs/{jobId}` | how 11 and 12 ended |
| 15 | `GET /accounts/{accountId}/publishing-limits?mediaType=video` | TikTok only: the account's name, and whether its owner turned comments, duets or stitches off |
| 16 | `GET /accounts/{accountId}/health` | which areas were given, as Zernio has it stored |
| 17 | `POST /accounts/{accountId}/health-checks` | the same, asked of the platform now |
| 18 | `POST /accounts/{accountId}/external-posts/syncs` | fetch the account's newest posts now |
| 19 | `GET /metrics/accounts` | followers by day |
| 20 | `GET /metrics/insights` | the account's reach, views and who follows, in totals |
| 21 | `GET /comments/posts` | which posts have comments |
| 22 | `GET /comments` | one post's comments |
| 23 | `POST /comments/{commentId}/replies` | an answer the owner approved; never sent twice |
| 24 | `PATCH /comments/{commentId}` | `hidden`, and nothing else |
| 25 | `DELETE /comments/{commentId}` | take back ScaleX's own reply |
| 26 | `GET /conversations` | which conversations changed |
| 27 | `GET /conversations/{conversationId}/messages` | one conversation |
| 28 | `POST /messages` | an answer the owner approved; never sent twice |
| 29 | `DELETE /conversations/{conversationId}` | erase Zernio's copy |
| 30 | `DELETE /contacts/{contactId}` | erase the person there |

Call 5 was never built, so the list in the code has 29. Call 10 also lists an
account's posts made outside ScaleX. Comments and messages come in by webhook
to `/api/social/inbound`, which is no call of ours.

Left out on purpose: ads, reviews, managing webhooks, billing, editing a live
post, Zernio's own retry call, and media upload (not needed while the media has
a public link). Call 5 is dropped: Zernio's own Page picker is used, below.
Calls 12 and 13 take only post ids ScaleX itself stored.

## Access and errors

| Fact | source | verified |
| --- | --- | --- |
| Base URL `https://api.zernio.com/v2`, header `Authorization: Bearer <key>`, JSON bodies | https://docs.zernio.com/v2 | true |
| v1 is the older version and is supported until 7 March 2027. ScaleX uses v2 only | https://docs.zernio.com/llms.txt | true |
| An unknown field is refused with 400 `unknown_field`, so a body holds only documented fields | https://docs.zernio.com/guides/error-handling | true |
| Every error is `{"error":{code,type,message,param,issues,details,requestId,retryable,docUrl}}`. Decide on `code` and `type`, never on `message` | https://docs.zernio.com/guides/error-handling | true |
| Lists answer `{"data":[…],"pagination":{nextCursor,hasMore}}` | https://docs.zernio.com/v2 | true |
| 401 `invalid_credentials` = the key is wrong or revoked. 403 `insufficient_permissions` = the key may not use that area (`details.requiredGroup`) | https://docs.zernio.com/guides/error-handling | true |
| 402 `payment_required` = billing refused it: a card is needed for a third account (`details.paymentReason` `free_tier_exceeded`) or the workspace is paused. A paused workspace stops every business at once | https://docs.zernio.com/pricing/payment-method-required | true |
| `platform_api_error` can come with any status: it is Meta's own answer passed on. Its 404 does not mean Zernio has no such post, and its 401 is not about the key | https://docs.zernio.com/v2/posts/delete-post | true |
| 402 also comes as `invalid_resource_state` (`details.paymentReason`), `account_deletion_scheduled` and `usage_limit_reached`. 412 `account_scope_missing` means the sign-in did not give what posting needs. 403 `account_not_enabled_for_posting` and `creator_account_read_only` are accounts it holds without posting to them | https://docs.zernio.com/v2/posts/create-post | true |
| 429 `rate_limited`, with `Retry-After` in seconds on Zernio's own limits | https://docs.zernio.com/guides/v2-limits | true |
| 60 requests a minute while the workspace has 0 to 2 accounts, 600 with 3 to 1,000, shared by all keys. With the test's two accounts the budget is 60 | https://docs.zernio.com/guides/v2-limits | true |
| A key can be limited by turning areas off (`disabledResourceGroups`). Such a key starts `zrk_`, others `sk_`. ScaleX's calls need `accounts`, `publishing`, `analytics`, `engagement`, `messages` and `contacts`, and comments and messages answer 403 without the last three. The rest can be off (`ads`, `money`, `billing`, `webhooks`, `telephony`, `commerce`, `calendar`, `files`, `creator_campaigns`) | https://docs.zernio.com/multi-tenant#scoped-api-keys | true |
| The key is shown once, when it is made, and has no end date unless one is set | https://docs.zernio.com/v2/api-keys/create-api-key | true |
| Whether the dashboard's own key form offers those areas | — | false. The API call that makes a key does. If the form does not, the team can use an ordinary key; ScaleX's fixed list still holds |
| One full key reaches every profile in the workspace, and `POST /posts` accepts any account the workspace holds. ScaleX must check the account belongs to this business's profile before each call | https://docs.zernio.com/multi-tenant | true |
| A test mode for Instagram or Facebook | — | false. None is documented (the sandboxes are for WhatsApp and iMessage). `POST /posts/validations` checks a post without making one; it is not on ScaleX's list |

## A profile for each business

| Fact | source | verified |
| --- | --- | --- |
| `POST /profiles`, header `Idempotency-Key` required, body `name` (required), `externalId` (ours). Answer 201 `{id,name,externalId,isDefault,createdAt,…}` | https://docs.zernio.com/v2/profiles/create-profile | true |
| `name` must be unique in the team: 409 `profile_name_conflict`. Send ScaleX's own business id as the name, or as part of it, never the business name alone | https://docs.zernio.com/v2/profiles/create-profile | true |
| A repeated `externalId` is 409 `profile_external_id_conflict` with `details.existingProfileId`: use that profile | https://docs.zernio.com/v2/profiles/create-profile | true |
| `GET /profiles?externalId=<ours>` finds it | https://docs.zernio.com/v2/profiles/list-profiles | true |
| Profiles are not charged for; connected accounts are | https://docs.zernio.com/guides/profiles | true |
| `contentRetention: "none"` on a profile clears post text about 10 minutes after a post finishes. Default is `standard` | https://docs.zernio.com/security/zero-content-retention | true |

## The sign-in link

`POST /connections`, for Instagram:

```json
{
  "platform": "instagram",
  "profileId": "<profile id>",
  "redirectUrl": "https://<scalex>/<return path>?<our signed state>",
  "scopes": ["posting", "analytics", "comments", "messaging"]
}
```

For a Facebook Page the same with `"platform": "facebook"`. TikTok is sent only the first two, `posting` and
`analytics`, for now (`areasFor` in `lib/social/areas.ts`). The answer is 201:
`{id, platform, profileId, status, accountIds, options, error, userProfile, createdAt, expiresAt, authUrl}`.
Send the person to `authUrl`.

| Fact | source | verified |
| --- | --- | --- |
| Request and answer as above. `authUrl` is only in this first answer | https://docs.zernio.com/v2/connections/create-connection | true |
| `redirectUrl` is an absolute address, at most 2,000 characters. Without it the person ends on a Zernio page | https://docs.zernio.com/v2/connections/create-connection | true |
| Whether the return address must be registered with Zernio first | — | false. No page says it must |
| This call takes no `Idempotency-Key` (`x-idempotency: none`). A repeat makes another connection | https://zernio.com/openapi-v2.yaml | true |
| `scopes` limits what is asked for. ScaleX asks for `posting`, `analytics`, `comments` and `messaging`; the first two are needed (TikTok: only those two, for now). Leave `scopes` out and Zernio asks for everything, messages and ads included, so ScaleX always sends it | https://docs.zernio.com/guides/connecting-accounts#scopes | true |
| `posting` alone cannot read figures | https://docs.zernio.com/guides/connecting-accounts#scopes | true |
| `status` is `awaiting_authorization`, `awaiting_selection`, `connected`, `failed` or `expired` | https://docs.zernio.com/v2/connections/get-connection | true |
| It can answer `connected` at once with no `authUrl` (an account turned off earlier and turned on again). The code handles both | https://docs.zernio.com/v2/connections/create-connection | true |
| The sign-in stays open 3 hours. With Zernio's welcome screen the link lasts 30 minutes. ScaleX's own attempt ends after 30 minutes, so an account can arrive at Zernio that nothing here holds: see "Accounts left behind" | https://docs.zernio.com/guides/connecting-accounts | true |
| Signing in again to an existing account: the same call with `reconnectAccountId` | https://docs.zernio.com/guides/connecting-accounts#reconnect-an-account | true |
| `account_mismatch` is the error when a different account signs in than the one named with `expectedPlatformUserId` or `expectedUsername`. ScaleX sends neither | https://docs.zernio.com/v2/connections/create-connection | true |
| Signing in again on Instagram with another account fails with `reconnect_account_mismatch`. ScaleX answers both codes with "that is a different account" | https://docs.zernio.com/guides/connecting-accounts | true |
| For Facebook no error is described when another Page is chosen. ScaleX takes the new Page and asks for the posts approved for the old one to be approved again | https://docs.zernio.com/guides/connecting-accounts | false (that Zernio never refuses it) |
| A sign-in can also be refused at the end for the bill: `error=payment_required`. That is ScaleX's to put right, and the owner is told so | https://docs.zernio.com/guides/connecting-accounts | true |

### How our own signed state survives

| Fact | source | verified |
| --- | --- | --- |
| Query parameters already on `redirectUrl` come back untouched, unless they share a name with one of Zernio's. Zernio signs its own `state` with Meta separately | https://docs.zernio.com/guides/connecting-accounts | true |
| Names to avoid: `connectionId`, `connected`, `profileId`, `accountId`, `username`, `request_id`, `stage`, `missing_permissions`, `accountNotice`, `billingNotice`, `mailboxNotice`, `connection_status`, `completionToken`, `error`, `error_message`, `error_reason`, `error_description`, `is_user_fixable`, `platform`, `platform_error`, `platform_error_reason`, `platform_error_description`, `reason` | https://docs.zernio.com/guides/connecting-accounts | true (all but `error_description`, kept off to be safe). ScaleX's own name should carry a prefix, such as `sx_state` |
| Our parameter is not checked or signed by Zernio. ScaleX signs it, ties it to the business, the person's session and the `connectionId` it stored, and uses it once | — | ScaleX's rule, not a fact about the service |

### What comes back

| Fact | source | verified |
| --- | --- | --- |
| Success: `connectionId`, `connected`, `profileId`, `accountId`, `username` | https://docs.zernio.com/guides/connecting-accounts | true |
| A Page to choose: `connectionId`, `connection_status=awaiting_selection`, `completionToken` | https://docs.zernio.com/guides/connecting-accounts | true |
| Refused or failed: `connectionId`, `error`, `platform`, never `connected`. A refusal by the person is `error=oauth_denied` | https://docs.zernio.com/guides/connecting-accounts#if-it-fails | true |
| Part of the permissions refused: `missing_permissions` on a success | https://docs.zernio.com/guides/connecting-accounts | true |
| The address bar can be edited, so ScaleX reads `GET /connections/{connectionId}` and believes that: `status`, `accountIds`, `error` | https://docs.zernio.com/v2/connections/get-connection | true |
| Some Instagram endings never return to ScaleX: a personal account whose owner stops at "switch to professional" stays on Instagram's page. ScaleX keeps the connect button there for a new try | https://docs.zernio.com/guides/connecting-accounts#if-it-fails | true |

`missing_permissions` ends the sign-in only when it names `posting` or `analytics`. `comments` and `messaging` are asked for and
may be refused: the account connects, what was refused is kept as `missing`, and "Give more access" offers it again. Ads are
never asked for.

A sign-in for more access renews the account's access at the service at once, also when ScaleX then refuses the answer. So
after one that left out `posting` or `analytics` ScaleX keeps its own connection, says that posting may have stopped, and
asks the platform what is left. What there was is said to still work only when that sign-in connected nothing, ended on
another account, or gave all that posting needs.

### Choosing the Facebook Page

| Fact | source | verified |
| --- | --- | --- |
| A Facebook connection always has a choosing step. Instagram has none | https://docs.zernio.com/guides/connecting-accounts#platforms-requiring-secondary-selection | true |
| **ScaleX's own list:** `GET /connections/{id}` gives `options`, each `{id,name,kind:"page",detail,pictureUrl,metadata}`. Then `POST /connections/{id}/complete` with `{"optionIds":["<page id>"],"completionToken":"<from the return address>"}` answers `{id,status:"connected",accountIds,error}` | https://docs.zernio.com/v2/connections/complete-connection | true |
| Up to 25 Pages may be sent. ScaleX sends one; each Page is charged as an account | https://docs.zernio.com/v2/connections/complete-connection | true |
| A wrong `completionToken` is a 400, but leaving it out is not checked. ScaleX refuses a return without it, completes only from the session that began, and shows the Pages only after the return | https://docs.zernio.com/v2/connections/complete-connection | true |
| **Zernio's own list:** `hostedSelection: true` with `singleSelection: true` shows Zernio's page and returns with `connected` and `accountId`. Call 5 is then not needed | https://docs.zernio.com/guides/connecting-accounts#standard-vs-headless-mode | true |
| `no_facebook_pages` when there is none to use, with `error_reason` `pages_permission_declined`, `no_pages_granted` or `granted_pages_not_listed` | https://docs.zernio.com/guides/connecting-accounts#if-it-fails | true |
| Pages held in a Meta business portfolio are left out unless `portfolio` (or `ads`) is in `scopes`. `portfolio` asks for one more permission, `business_management`. ScaleX asks without it first and offers it when the Page is missing | https://docs.zernio.com/platforms/facebook#oauth-scopes | true |

### What the person sees

| Fact | source | verified |
| --- | --- | --- |
| Meta's window names Zernio's app, not ScaleX. ScaleX says so before the button | https://docs.zernio.com/guides/connecting-accounts#platforms-requiring-secondary-selection | true |
| On Facebook the app is called "Social Media Connector" | https://docs.zernio.com/guides/connecting-accounts#if-it-fails | true |
| The name shown on Instagram's window | — | false. The pages only say "Zernio's app". ScaleX's text says the window names the posting service, and gives no name for Instagram until someone has seen it |
| A welcome page with ScaleX's name can come first (`welcome`, `brandName`, `logoUrl`, `primaryColor`). It does not change Meta's window | https://docs.zernio.com/multi-tenant#white-label | true |
| The exact permissions Meta lists for `posting` and `analytics` | — | false. The docs name areas, not Meta's permission names. ScaleX says "post for you and read figures" |

## Who may connect

| Fact | source | verified |
| --- | --- | --- |
| Instagram: a Business or Creator account. A personal one is asked to switch during sign-in | https://docs.zernio.com/platforms/instagram | true |
| With Instagram's own sign-in (the default, `loginMethod: "instagram_login"`) no Facebook Page is needed | https://docs.zernio.com/platforms/instagram | true |
| Facebook: a Page, not a personal profile. The person must be an admin or editor of it; the help for a missing Page asks for full control, so ScaleX asks for full control | https://docs.zernio.com/platforms/facebook, https://docs.zernio.com/guides/connecting-accounts#if-it-fails | true |
| Zernio says its Meta apps already hold the publishing permissions, so its customers skip Meta's review | https://zernio.com/instagram/app-review | true (Zernio says it) |
| Meta's own confirmation of that | — | false. No Meta page was found or read that names this app. The first real sign-in by an account with no tie to Zernio settles it |

Where it isn't open to a business, the start route sends the person back with the reason. Only what is already connected
keeps a card, to disconnect it; one that is signed out is not offered a new sign-in. The other platforms' rows hold the
business's own sign-in.

## The business's accounts

| Fact | source | verified |
| --- | --- | --- |
| `GET /accounts?profileId=<id>&platform=instagram,facebook`. Each row has `id`, `platform`, `profileId`, `platformUserId`, `username`, `displayName`, `profileUrl`, `status`, `isActive`, `isEnabled`, `needsReconnection`, `platformStatus`, `tokenExpiresAt`, `requestedScopeAreas` | https://docs.zernio.com/v2/accounts/list-accounts | true |
| What `platformUserId` holds: no page describes it, so ScaleX never uses it as Meta's own id | https://docs.zernio.com/v2/accounts/list-accounts | false |
| A Facebook post's id is `pageId_postId`, so a Page's number at Meta is known from any post that went out on it. An ad for a business without Meta's own sign-in takes its Page from the newest such post, sends no Instagram account, and Meta's own check decides before anything is created | https://zernio.com/openapi-v2.yaml | true |
| `needsReconnection: true` is the sign to ask for a new sign-in; the account may still read `connected`. `status` is `connected`, `disconnected` or `parked` | https://docs.zernio.com/v2/accounts/list-accounts | true |
| Zernio renews Meta's tokens itself. A past `tokenExpiresAt` alone means nothing | https://docs.zernio.com/webhooks/accounts/account-disconnected | true |

## Media

| Fact | source | verified |
| --- | --- | --- |
| Media is handed over by address: `mediaItems: [{"type":"image" or "video","url":"https://…","altText":"…"}]`. The address must be public https, return the file itself with the right content type, and need no sign-in | https://docs.zernio.com/guides/media-uploads | true |
| Whether Zernio copies the file when the post is made, or Meta fetches it later | — | false. Not stated for ordinary links, and Meta's fetch errors suggest later. ScaleX keeps the link open for at least 24 hours after publishing starts |
| Uploading is possible instead: `POST /media/uploads` `{filename,contentType,size}` gives `uploadUrl` and `url` for an hour, then a `PUT`, then `POST /media/uploads/{id}/complete`; up to 5 GB. Not on ScaleX's list | https://docs.zernio.com/v2/media/create-media-upload | true |
| **Instagram:** words up to 2,200 characters, and always at least one image or video | https://docs.zernio.com/platforms/instagram/media | true |
| Instagram image: JPEG or PNG, 8 MB, ratio between 9:16 and 1.91:1 | https://docs.zernio.com/platforms/instagram/media | true |
| Instagram carousel: 2 to 20 items, images and videos mixed, all shown in the first one's ratio | https://docs.zernio.com/platforms/instagram/media | true |
| Instagram Reel: MP4 or MOV, H.264, 3 seconds to 15 minutes, 300 MB, 9:16 | https://docs.zernio.com/platforms/instagram/media | true |
| **Facebook:** words up to 63,206 characters, and words alone are allowed | https://docs.zernio.com/platforms/facebook/media | true |
| Facebook photos: up to 20 in one post, 10 MB each, JPEG, PNG, GIF, BMP or TIFF; not mixed with a video | https://docs.zernio.com/platforms/facebook/media | true |
| Facebook video: one, MP4 or MOV, 4 GB, 240 minutes. A Reel is 3 to 90 seconds, 9:16 | https://docs.zernio.com/platforms/facebook/media | true |

## Publishing now

`POST /posts`, with `Idempotency-Key`:

```json
{
  "content": "<the approved words>",
  "mediaItems": [{ "type": "image", "url": "https://…", "altText": "…" }],
  "platforms": [
    {
      "platform": "instagram",
      "accountId": "<account id>",
      "platformOptions": { "isAiGenerated": true }
    }
  ],
  "publishNow": true,
  "externalId": "<ScaleX's id for this action>"
}
```

| Post | What differs |
| --- | --- |
| Instagram image | one image |
| Instagram carousel | 2 to 20 items in order |
| Instagram Reel | one video. A single video is always a Reel. Cover: `platformOptions.thumbnailUrl` or `thumbOffset` (milliseconds) |
| Facebook words | `content` only, no `mediaItems` |
| Facebook photo or photos | one or more images |
| Facebook video | one video |
| Facebook Reel | one video and `platformOptions.contentType: "reel"` (`title` optional) |

| Fact | source | verified |
| --- | --- | --- |
| Request as above, for each kind of post | https://docs.zernio.com/v2/posts/create-post | true |
| The answer to `publishNow` is **202**, not a finished post: the post with `id`, a `platforms` entry `status: "pending"`, `platformPostUrl: null`, and a `Location` header for the job. Published is only what `GET /posts/{id}` says later | https://docs.zernio.com/v2/posts/create-post | true |
| Without `publishNow` or a time, it is saved as a draft and never goes out. ScaleX always sends `publishNow: true` | https://docs.zernio.com/v2/posts/create-post | true |
| One post, one account. ScaleX sends Instagram and Facebook as two posts, since each has its own approval and result | — | ScaleX's rule |
| The answer may carry `warnings`, for example that only the first of several videos goes out on Facebook. ScaleX never sends a body that would drop something approved | https://docs.zernio.com/platforms/facebook/posts | true |
| `platformOptions.draft: true` on Facebook makes an unpublished draft that still reads `published`. ScaleX never sends it | https://docs.zernio.com/platforms/facebook/posts | true |
| Refusals before anything is sent: 409 `duplicate_content`, 409 `account_reconnect_required`, 409 `account_parked`, 403 `account_read_only`, 422 `account_restricted`, 402 `payment_required`, 429 `rate_limited` | https://docs.zernio.com/v2/posts/create-post | true |
| Daily caps per account: Instagram 100, Facebook 250, and 30 Reels in 24 hours per Page. Over one is a 429 | https://docs.zernio.com/guides/rate-limits | true |
| Over 25 posts an hour for one account, the post is **held and goes out by itself later**, not refused. ScaleX's own pace must stay under it | https://docs.zernio.com/guides/rate-limits | true |

### The AI label

| Fact | source | verified |
| --- | --- | --- |
| The field is `platformOptions.isAiGenerated: true`, the same on both platforms | https://docs.zernio.com/platforms/instagram/fields, https://docs.zernio.com/platforms/facebook/posts | true |
| Instagram: feed posts, Reels and carousels, one label for a whole carousel, set only when the post is made. It is for images and video, not for words | https://docs.zernio.com/platforms/instagram/fields | true |
| Facebook: words, photos, carousels, videos and Reels | https://docs.zernio.com/platforms/facebook/posts | true |
| Facebook puts the label on words, photos and carousels by an edit just after publishing. If Meta refuses that edit, the post stays up **without** the label | https://docs.zernio.com/platforms/facebook/posts | true |
| Whether ScaleX is told when that happens | — | false. No field is documented. ScaleX records "label asked for", not "label shown", and shows the owner the link to check it |

## Not posting twice

| Fact | source | verified |
| --- | --- | --- |
| `Idempotency-Key` is required on `POST /posts`, `POST /profiles`, `DELETE /accounts/{id}` and `POST /posts/{id}/platform-deletions`; up to 255 characters | https://docs.zernio.com/guides/idempotency | true |
| Same key and same body: the first answer again, with `Idempotent-Replayed: true`, and no second post | https://docs.zernio.com/guides/idempotency | true |
| Same key and another body: 422 `idempotency_key_reused`. First one still running: 409 `idempotency_conflict` with `Retry-After` | https://docs.zernio.com/guides/idempotency | true |
| After a timeout on our side: repeat with the same key and the same body | https://docs.zernio.com/guides/idempotency | true |
| **A key is kept 24 hours from first use, and belongs to the API key that sent it.** After that, or after the team changes the API key, the same request is a new post | https://docs.zernio.com/guides/idempotency | true |
| So before any retry after that, look it up: `GET /posts?externalId=<ours>`, exact match | https://docs.zernio.com/v2/posts/list-posts | true |
| Whether Zernio refuses a second post with the same `externalId` | — | false. Not stated, so ScaleX treats it as a label, not a lock |
| Apart from the key, the same words and media to the same account within 24 hours are refused: 409 `duplicate_content`, with `details.existingPostId`. Failed and stopped ones don't count | https://docs.zernio.com/guides/idempotency | true |

ScaleX stores the key and the exact body before the first call. An unclear
answer is never followed by a fresh key.

## State, link and errors

| Fact | source | verified |
| --- | --- | --- |
| `GET /posts/{postId}`: the post is `draft`, `pending_approval`, `scheduled`, `publishing`, `published`, `partial`, `failed` or `cancelled` | https://docs.zernio.com/guides/post-lifecycle | true |
| Each `platforms` entry has `status` (`pending`, `processing`, `uploading`, `published`, `failed`, `cancelled`), `platformPostId`, `platformPostUrl` (the link), `publishedAt`, `error` | https://docs.zernio.com/v2/posts/get-post | true |
| `error` is `{message,category,source}`. Categories: `auth_expired`, `user_content`, `user_abuse`, `platform_rate_limit`, `quota_exhausted`, `account_issue`, `platform_rejected`, `platform_error`, `system_error`, `unknown`. Meta's own code is in `platformError` | https://docs.zernio.com/v2/posts/get-post | true |
| **Instagram can go live hours later.** After a passing Meta error Zernio sends it again by itself 30 minutes, 2 hours and 6 hours after each failure, at most 3 times (`publishRetries` counts them) | https://docs.zernio.com/v2/posts/get-post | true |
| What `status` reads between those tries | — | false. ScaleX does not call an Instagram post failed for good, and does not send it again, while `publishRetries` shows tries running |
| **A waiting post can go out late.** An account that lost its sign-in, or is parked, holds the post (`hold.reason` `account_inactive` or `account_parked`), and it goes out when the account is back, unless its time is 7 days past. ScaleX removes a held post (call 13) instead of leaving it to go out days after the approval | https://docs.zernio.com/v2/posts/get-post, https://docs.zernio.com/multi-tenant | true |
| `DELETE /posts/{postId}` stops what is not live yet, in any state but `published` (400 `invalid_resource_state`). One already being sent may still go out. ScaleX uses it when the emergency stop is pressed, or the approval ends, while a post waits | https://docs.zernio.com/v2/posts/delete-post | true |
| Deleting stops only the entries still `pending`. One that is `processing` or `uploading` goes on, and Zernio's record of it is gone, link included. ScaleX reads the post once more right before it deletes, and leaves one that has moved on. A post that starts in the moment between that read and the delete can still go out | https://docs.zernio.com/guides/post-lifecycle | true |
| `removedFromPlatformAt` on an entry says the post is gone from the platform, up to a few hours late. `status` stays `published` | https://docs.zernio.com/v2/posts/get-post | true |
| How long publishing usually takes | — | false. Not stated. ScaleX shows "being published" until the state changes |
| Zernio asks for webhooks over repeated reading. ScaleX reads on its own schedule, within the 60 a minute, and needs no public endpoint for this | https://docs.zernio.com/webhooks | true |

## Figures

| Fact | source | verified |
| --- | --- | --- |
| `GET /metrics/posts?postId=<up to 100 ids, comma separated>`. Row: `postId`, `accountId`, `platform`, `platformPostId`, `platformPostUrl`, `publishedAt`, `lastSyncedAt`, `syncStatus`, `syncError`, `metrics` | https://docs.zernio.com/v2/metrics/get-post-metrics | true |
| The same call can also list posts made outside Zernio. The daily reading of the account uses that (F9); the figures of ScaleX's own posts always name their post ids | https://docs.zernio.com/v2/metrics/get-post-metrics | true |
| Ids it doesn't know come in `meta.missingIds` | https://docs.zernio.com/v2/metrics/get-post-metrics | true |
| `null` in `metrics` means not reported, never zero | https://docs.zernio.com/v2/metrics/get-post-metrics | true |
| `syncStatus` is `synced`, `pending` or `unavailable`. On `unavailable` any number shown is the last one read; its date is `lastSyncedAt`, which ScaleX stores as the time of the figure | https://docs.zernio.com/multi-tenant/analytics | true |
| Instagram: impressions, reach, likes, comments, shares, saves, views; for Reels also average watch time (milliseconds) and skip rate | https://docs.zernio.com/platforms/instagram/analytics | true |
| Facebook: impressions, reach, likes, comments, shares, clicks, views; for Reels also replays, average and total watch time | https://docs.zernio.com/platforms/facebook/analytics | true |
| Numbers are stored ones. A read queues a fresh sync when the last is over 90 minutes old, and Zernio also syncs in cycles of its own. How often is not stated | https://docs.zernio.com/multi-tenant/analytics | true |
| `platformPostId` can be null in a row. ScaleX then files the first figures under Zernio's own post id, and reads both ids as one post afterwards | https://docs.zernio.com/v2/metrics/get-post-metrics | true |
| How soon after publishing the first figures come | — | false. Not stated. ScaleX says "no figures yet" |
| Figures need the `analytics` permission, and are included in usage-based plans at no extra charge | https://docs.zernio.com/v2/metrics/get-post-metrics | true |

## Disconnecting

| Fact | source | verified |
| --- | --- | --- |
| `DELETE /accounts/{accountId}`, `Idempotency-Key` required. Answer 202 with a job; the result has `gracePeriodEndsAt`, one hour on | https://docs.zernio.com/v2/accounts/delete-account | true |
| **During that hour a waiting post is kept,** and goes out if the same account signs in again. `?purge=true` skips the hour. ScaleX stops its waiting posts first (call 13), then disconnects with `purge=true` | https://docs.zernio.com/v2/accounts/delete-account | true |
| Zernio's copy of the tokens is deleted, and so are the account's figures. Posts already on Instagram or Facebook stay | https://docs.zernio.com/multi-tenant | true |
| Meta still lists the app until the person removes it in their own Meta settings. ScaleX says so after disconnecting | https://docs.zernio.com/multi-tenant | true |
| Once the account is removed, posts still waiting for it are cancelled. One already being sent can still go out | https://docs.zernio.com/v2/accounts/delete-account | true |

ScaleX saves the figures it has before disconnecting. Its own consent is
withdrawn first, so nothing goes out even if the call has to be repeated.

A connection that is held can be disconnected without the key too: posting ends
here at once, and the daily job removes the account when the key is back.

### Accounts left behind

A sign-in that ends badly here (too late, another browser, signed out, not an
owner) can still have ended well at Zernio, and that account counts towards the
bill. On a failed return ScaleX removes the account that sign-in made. The daily
job then looks once more at every business that opened a sign-in, more than three
hours after the last one, and removes each account in that business's own profile
that no connection here holds, paused ones included. It never looks at a profile
ScaleX has no sign-in for, and removes nothing when a stored connection can't be
read.

### When the business connects its own sign-in

Its own Meta or Instagram sign-in always comes first. A post approved for the
service names the service, so it is never sent another way: when the service's
sign-in is disconnected or stops working, such a post becomes a draft again, is
proposed on the new way, and the watch log says how many need approving again.
A post that is being sent is never touched.

### From the business's own sign-in to this one

Where the service is open to the business and would also read comments or
messages, the own sign-in's row offers it. The press is marked as such, so the
rule above bends for that one sign-in only. The own sign-in works until the new
one has succeeded; then, in the transaction that stores the new one, it ends, its
secret is wiped, and the decision log gets both facts. Nothing changes when the
person turns back, the sign-in fails, or a post is going out at that moment.

It has to be the same account: an equal id or name proves it, a different id
alone doesn't (what the service's id is isn't documented), and where nothing says
so, nothing changes. Posts approved and waiting stay approved and go out once
through the service; one that can't go out this way as approved is asked again.
An Instagram account that hangs on a Page's Meta sign-in changes over first.

A Page post sent through the service can be asked down only while that sign-in is
held. Once it is disconnected, Withdraw says to delete the post on the Page.

## Taking a post down

| Fact | source | verified |
| --- | --- | --- |
| **Instagram: not possible.** The call answers 400; Zernio says Instagram does not let apps delete posts. The proposal says before approval that ScaleX can't take it down and the owner deletes it in the Instagram app | https://docs.zernio.com/v2/posts/create-post-platform-deletion | true (as a fact about Zernio; ScaleX's Facebook sign-in route can) |
| **Facebook: possible.** `POST /posts/{postId}/platform-deletions` with `{"platform":"facebook","accountId":"…"}`, `Idempotency-Key` required. Answer 202 with a job, and the entry becomes `cancelled` | https://docs.zernio.com/v2/posts/create-post-platform-deletion | true |
| That it covers Facebook Reels as well as feed posts | — | false. The page excludes only Instagram, TikTok and Snapchat and does not name Reels. A Reel's proposal says ScaleX will ask for its removal and report the answer |
| Zernio keeps its own record of finished posts and their media, with no end date | https://docs.zernio.com/v2/accounts/delete-account | true |
| `GET /jobs/{jobId}`: `status` `queued`, `running`, `succeeded` or `failed`, with `errors` | https://docs.zernio.com/v2/jobs/get-job | true |

## TikTok

Videos only. One approved video is one post, for everyone to see.

### Signing in

| Fact | source | verified |
| --- | --- | --- |
| The same call as for Instagram with `"platform": "tiktok"` and `scopes` `posting` and `analytics`. There is no choosing step | https://docs.zernio.com/platforms/tiktok | true |
| TikTok's screen also asks for the profile and the list of videos, whatever `scopes` says | https://docs.zernio.com/platforms/tiktok | true |
| `error=missing_tiktok_permissions`: something on TikTok's list was left off. The owner is asked to tick everything | https://docs.zernio.com/guides/connecting-accounts | true (the docs describe it for an account that moves from an older app; ScaleX answers it the same way in every case) |
| `error=oauth_denied` with `platform_error=server_error`: TikTok refused and gave no reason. The docs say to try again. ScaleX says "try again later", not "you cancelled" | https://docs.zernio.com/guides/connecting-accounts | true |
| The address of TikTok's own sign-in page | — | false. No page names it. ScaleX opens `authUrl` only on `zernio.com`, `facebook.com`, `instagram.com` and `tiktok.com` and their subdomains. The first real sign-in shows it: if `authUrl` is somewhere else, the press is refused and nothing is opened |

### Publishing

```json
{
  "platform": "tiktok",
  "accountId": "<account id>",
  "platformOptions": {
    "privacyLevel": "PUBLIC_TO_EVERYONE",
    "allowComment": false,
    "allowDuet": false,
    "allowStitch": false,
    "contentPreviewConfirmed": true,
    "expressConsentGiven": true,
    "videoMadeWithAi": true,
    "commercialContentType": "brand_organic"
  }
}
```

| Fact | source | verified |
| --- | --- | --- |
| A video post is public and nothing else: any other `privacyLevel` is a 400. The proposal says "Everyone can see it on TikTok". A post whose settings say fewer people is not sent, and is never widened | https://docs.zernio.com/platforms/tiktok | true |
| One video a post, MP4, MOV or WebM, 3 seconds to 10 minutes, 4 GB. Words up to 2,200 characters | https://docs.zernio.com/platforms/tiktok | true |
| A toggle that is left out is sent as allowed, and the docs ask that none is chosen for the person. ScaleX always says all three, and they are off until the owner turns them on | https://docs.zernio.com/platforms/tiktok/posts | true |
| One the creator turned off in the TikTok app is sent as off, whatever the post says | https://docs.zernio.com/platforms/tiktok/fields | true |
| `contentPreviewConfirmed` and `expressConsentGiven` count as true when left out. ScaleX says them, and only after the recorded approval | https://docs.zernio.com/platforms/tiktok | true |
| **The AI label** is `videoMadeWithAi`. It comes from where the video came from: anything not known to be the business's own footage is labelled | https://docs.zernio.com/platforms/tiktok/fields | true (the field) |
| `commercialContentType` is `none`, `brand_organic` ("your brand") or `brand_content` (paid by someone else). ScaleX sends one of the first two. It is "your brand" unless the owner turns it off, because a post ScaleX makes promotes the business | https://docs.zernio.com/platforms/tiktok/fields | true (the field; the choice is ScaleX's) |
| 15 videos in any 24 hours for one account, and 6 a minute. Over that the post is **held and goes out by itself**: the entry stays `pending` with `deferral.reason` `tiktok_daily_cap` or `tiktok_minute_cap`. ScaleX shows it as waiting, and the emergency stop takes it back (call 13) | https://docs.zernio.com/platforms/tiktok/posts | true |
| TikTok's own daily limit on an account can be reached sooner, by posts made elsewhere. That fails the post | https://docs.zernio.com/platforms/tiktok/posts | true |
| A failed TikTok post is not tried again by Zernio | https://docs.zernio.com/platforms/tiktok/posts | true |
| The link can be missing for minutes after the post is published, and `publicPostUnconfirmed: true` says TikTok has given no public id yet. ScaleX keeps the post as sent, says "TikTok took it. Check it in the TikTok app." instead of "Live", and looks for the link on the daily read | https://docs.zernio.com/platforms/tiktok/posts | true |
| **Taking a post down: not possible.** The call answers 400. The proposal says so before approval, and the owner deletes it in the TikTok app | https://docs.zernio.com/v2/posts/create-post-platform-deletion | true |

### What the owner sees before the yes

The create call says `contentPreviewConfirmed` and `expressConsentGiven`, so both have to be true.

- Every card that takes the yes (Decisions, the review sheet, Home, and the card under Lex's reply) shows the settings in
  one line (who sees it, comments, duets, stitches, the "your own business" label), "Change this", a link to the piece
  with its video and words, and TikTok's Music Usage Confirmation, linked. Read from the piece as it is now, never from
  the proposal's copy (`tiktokSeen`, `components/proposals/TikTokSeen.tsx`).
- The yes carries the hash of what was shown. It is the approval's own hash (words, media, settings), so a piece changed
  since, or a yes from a screen that showed none of it, is refused and nothing is approved.
- Lex shows the same settings and terms with the words, before the press, and in the reply when the approval was the
  owner's word.
- A partner firm can't approve one, and station 4 never does: nobody would have seen it.
- Where nobody chose: comments, duets and stitches off, the "your own business" label on. Chosen for the route the post was
  proposed for, even when the business adds its own TikTok sign-in later.

### Figures

| Fact | source | verified |
| --- | --- | --- |
| `views`, `likes`, `comments` and `shares` are always there. ScaleX keeps the views, and the other three added up, as its own TikTok sign-in does | https://docs.zernio.com/platforms/tiktok/analytics | true |
| Reach, saves and watch time come 24 to 48 hours after publishing and read 0 until then. ScaleX doesn't store them, so a 0 nobody measured never counts | https://docs.zernio.com/platforms/tiktok/analytics | true |

## Reading the account, comments and messages (TASKS-TEDI 189 to 191)

Read 2027-01-01, the `.md` form of each page. Nothing here was seen with a real
account. ScaleX asks for four areas, `posting`, `analytics`, `comments` and
`messaging`, and never for ads. The first two are needed; the other two can be
refused and the connection still works. On TikTok only the first two are asked
for, until an account from the EU on a team test store has given comments (F5,
F5a): `areasFor` in `lib/social/areas.ts` is the only place that says so.

What was really given is read from the service every day and kept in
`social_accounts.areas`. Right after a sign-in that column holds what was asked
for and not refused, with `areas_read_at` empty: the account row itself says only
what was asked (F7). `areas_read_at` is set once the health answer named every
part that stands as given, and "Highest access given" on Connected platforms is
said only from then on.

### Permissions and connection health

| # | Fact | source (docs.zernio.com) | verified |
| --- | --- | --- | --- |
| F1 | Areas: `posting, analytics, comments, messaging, ads`, plus `comments_read`, `messaging_read`, and Facebook's `portfolio`. Leaving `scopes` out asks for everything, ads too | guides/connecting-accounts | true |
| F2 | On Instagram, Facebook and TikTok a `_read` area shows the person the same permission as its full area. Zernio itself refuses the writes (403 `account_read_only`) | guides/connecting-accounts#read-only | true |
| F3 | Adding an area = connecting again with `reconnectAccountId`. The account keeps its id. Areas the person refused come back on the redirect as `missing_permissions` | guides/connecting-accounts | true |
| F4 | `GET .../health` gives the state Zernio has stored: `scopeAreas`, each area `granted`, `missing` or `not_requested`; the whole field is null when unknown. A missing comments or messaging area leaves `status` as it was and adds an `issues` entry. `POST .../health-checks` asks the platform now; the page describes the live token check for Facebook, Instagram and Threads, not for TikTok | v2/accounts/get-account-health, v2/accounts/create-account-health-check | true |
| F5 | TikTok: an authorization that leaves out something required ends in `missing_tiktok_permissions` and changes nothing | platforms/tiktok, platforms/tiktok/reference | true |
| F5a | A TikTok account from the EU can give comments or messaging at all when it first signs in | none | false |
| F6 | Instagram through Instagram Login has no ads, no mentions, and can't like comments | platforms/instagram | true |
| F7 | `requestedScopeAreas` on the account row says what was asked; null = everything | v2/accounts/list-accounts | true |
| F8 | Which exact Meta permission each of comments and messaging asks for | none | false |

### Figures and past posts

| # | Fact | source (docs.zernio.com) | verified |
| --- | --- | --- | --- |
| F9 | `GET /metrics/posts`: by `accountId`, `origin=zernio\|external\|all`, `fromDate`/`toDate` of at most 366 days, `limit` 1 to 100, `cursor`, `include=post`. `postId` is null on a post made outside Zernio; `externalPostId` names it. Null = not reported | v2/metrics/get-post-metrics | true |
| F10 | History reaches back up to 365 days; a busy account's import may hold fewer | products/analytics | true |
| F11 | Zernio rereads each account about every 90 minutes: posts under 7 days each time, older at most daily, over 30 days every 2 to 3 days, over 90 days weekly | products/analytics | true |
| F12 | `POST /accounts/{id}/external-posts/syncs` fetches the newest posts now: key required, answers a job | v2/external-posts/create-external-posts-sync | true |
| F13 | Per post. Instagram: reach, views, likes, comments, shares, saves. Facebook: reach, views, likes, comments, shares, clicks. TikTok: views, likes, comments, shares, and through its Business app saves, reach and watch time, which stay 0 for 24 to 48 hours | platforms/*/analytics | true |
| F14 | `GET /metrics/accounts` with `metrics=followers`, `granularity=day`: one value a day, from Zernio's own daily snapshots, so the line starts on the day of connecting | v2/metrics/get-account-metrics | true |
| F15 | `GET /metrics/insights` asks the platform live: 120 calls an hour per account and kind | v2/metrics/get-insights-metrics, guides/rate-limits | true |
| F16 | By day: Instagram only `reach`. Facebook Page media views, reach, engagements. TikTok `video_views, likes, comments, shares, profile_views`, newest day yesterday, settling 24 to 48 hours | platforms/*/analytics | true |
| F17 | Window: Instagram 90 days (30 through Facebook Login), Facebook 89. Too long answers 422 and names the limit | platforms/*/analytics | true |
| F18 | Who follows, totals only. Instagram and TikTok from 100 followers up (fewer answers 400); a Page by country and city | platforms/*/analytics | true |
| F19 | A Page's reach over several days is a sum of daily people, so the same person counts more than once | platforms/facebook/analytics | true |
| F20 | No account-wide reach on TikTok | platforms/tiktok/analytics | true |
| F21 | Links to pictures and covers expire | platforms/instagram/analytics | true |

### Comments

| # | Fact | source (docs.zernio.com) | verified |
| --- | --- | --- | --- |
| F22 | `GET /comments/posts` lists posts with comments (`minComments`, `sort`, `cursor`; TikTok has one page only). `GET /comments?accountId&postId` lists one post's. Both may be up to 10 minutes old (`meta.lastUpdated` says how old) and together share 1,800 calls an hour for the whole Zernio team | products/comments, v2/comments/list-commented-posts, v2/comments/list-post-comments, guides/rate-limits | true |
| F22a | What `since` does on `GET /comments/posts` | none | false |
| F22b | Facebook lists the oldest top comments first and its `commentCount` counts only top comments. Replies come along up to 10 (Facebook) or 3 (TikTok) a comment; `repliesHasMore` says there are more, read with `parentCommentId` | v2/comments/list-post-comments, products/comments | true |
| F23 | The docs say to use the `comment.received` webhook, not repeated reading | products/comments | true |
| F24 | A comment's id is `{accountId}:{platformPostId}:{platformCommentId}` and must be URL-encoded in a path. The row also says `canReply`, `canHide`, `canDelete`, `isHidden`, `from.isOwner`. `from.id`, `from.name` and `from.username` can each be missing | v2/comments/list-post-comments, webhooks/inbox/comment-received | true |
| F25 | `POST /comments/{id}/replies` `{text}`: key required, free | v2/comments/create-comment-reply | true |
| F26 | `PATCH /comments/{id}` `{hidden:true\|false}` works on all three. The writer still sees a hidden comment | v2/comments/update-comment, platforms/*/inbox | true |
| F26a | On Facebook the writer's friends still see a hidden comment too; everyone else doesn't. Said before the press and in the proposal, for Facebook only. What the writer's friends see on Instagram and TikTok no page says, so the screen names the writer alone there | Facebook's own help: https://www.messenger.com/help/297845860255949 | true |
| F27 | `DELETE /comments/{id}`: Instagram and Facebook anyone's on your post; TikTok only your own | v2/comments/delete-comment | true |
| F28 | TikTok hides some comments by itself and can refuse to show them again | platforms/tiktok/inbox | true |
| F29 | Instagram leaves out comments from restricted people, and a comment deleted in the app isn't reported | platforms/instagram/inbox | true |
| F30 | The longest comment reply each platform takes | none | false |

### Messages

| # | Fact | source (docs.zernio.com) | verified |
| --- | --- | --- | --- |
| F31 | `GET /conversations?accountId&updatedSince=` gives what changed; `sync.nextUpdatedSince` is the next starting point; `meta.failedAccounts` names an account it couldn't read | v2/conversations/list-conversations | true |
| F32 | After connecting, Zernio copies older Instagram and Facebook messages in the background (up to 500 conversations) and sends no webhook for them | multi-tenant/inbox | true |
| F33 | `POST /messages` `{conversationId, message}`: key required. 200 = taken. Zernio never retries a send; after a 5xx it may or may not have gone. A key is remembered for 24 hours, and most 5xx answers release it, so the same key is no protection after one | v2/conversations/send-message, guides/idempotency | true |
| F33a | The messages of a conversation and its deletion take `accountId`; a conversation of another account then answers 404. A send given only `conversationId` takes the account from the conversation. Deleting a contact takes only the contact's id; a contact belongs to one profile | v2/conversations/list-conversation-messages, v2/conversations/delete-conversation, v2/conversations/send-message, v2/contacts/delete-contact | true |
| F34 | Instagram and Facebook: 24 hours after the person's last message. `HUMAN_AGENT` stretches it to 7 days only for replies a person typed | platforms/instagram/inbox, platforms/facebook/inbox | true |
| F35 | TikTok: up to 10 messages within 48 hours of the person's last one | platforms/tiktok/inbox | true |
| F36 | TikTok messages need a Business account with Advanced Access or a verified one, signed up outside the EEA, Switzerland and the UK | platforms/tiktok/inbox | true |
| F37 | No app can start a conversation on any of the three | platforms/*/inbox | true |
| F38 | Longest text: Instagram 1,000 characters, TikTok 6,000. Facebook: not stated | platforms/*/inbox | true / false for Facebook |
| F39 | Instagram: the owner must have "Allow access to messages" on in the app. Message requests can't be listed | platforms/instagram/inbox | true |
| F40 | The error code of a send after the window has closed | none | false |
| F41 | Mentions: 7 days back; Instagram only through Facebook Login; not TikTok | v2/mentions/list-mentions | true |

### Webhooks, limits, price, erasing

| # | Fact | source (docs.zernio.com) | verified |
| --- | --- | --- | --- |
| F42 | Signed as Standard Webhooks: `webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC-SHA256 of `id.timestamp.body`, secret `whsec_...`, 5 minutes | webhooks | true |
| F43 | Any 2xx within 5 seconds counts. 7 tries over about 51 hours; a 4xx other than 408 and 429 ends it at once; the same event can come twice; off after 3 days and 20 failures; can be sent again for 30 days | webhooks | true |
| F44 | Where the account's id stands depends on the type (table in B2). `data.profile.externalId` is ScaleX's own account id (ScaleX sets it) and can be absent | webhooks, webhooks/inbox/*, webhooks/accounts/* | true |
| F44a | A body over 10,000 characters arrives shortened with `dataTruncated:true` at the top: ids only, no words | webhooks | true |
| F44b | Message events also carry `data.conversation.participantId` and `contactId`. `sentVia:"api"` marks a message sent through the API. `data.metadata.standby:true` means another app holds the conversation. `message.deleted` still carries the words | webhooks/inbox/* | true |
| F45 | A test delivery carries `test:true` only for message and post events; for every other type it is an event called `webhook.test` | v2/webhooks/create-webhook-test | true |
| F46 | 60 calls a minute while Zernio has up to 2 accounts, 600 from the third. Too many: 429 with `Retry-After` | guides/rate-limits | true |
| F47 | 2 accounts free, then $6 each for the 3rd to 10th, $3 each to 100, $1 beyond. Figures and inbox are included. 10,000 outgoing messages a month free, then $1 per 10,000; comments, hides and reads are free. Without a card the 10,001st is refused (403 `message_allowance_exceeded`) | pricing | true |
| F48 | A limited key needs the groups `engagement`, `messages` and `contacts` on, and a key can't be changed after it is made | guides (API keys) | true |
| F49 | `DELETE /conversations/{id}` and `DELETE /contacts/{id}` erase Zernio's copy, not the platform's. While the older messages are still being copied in (F32), a deleted Instagram or Facebook conversation can come back. Comments have no such call and no fixed date | v2/conversations/delete-conversation, v2/contacts/delete-contact, security | true |
| F50 | `contentRetention:"none"` on a profile: Zernio keeps no words, names or pictures, and webhooks are then the only copy | security/zero-content-retention | true |

### What can be done where

| | Instagram | Facebook Page | TikTok |
| --- | --- | --- | --- |
| Past posts with figures | up to 365 days | up to 365 days | up to 365 days |
| Followers by day | from the day of connecting | from the day of connecting | from the day of connecting |
| Account reach by day | yes | yes | no; video views and profile visits |
| Read and answer comments, hide them | yes, not from restricted people | yes | the service can; not asked for yet |
| Read messages | with "Allow access to messages" on | yes | never in the EEA, Switzerland or the UK (F36) |
| Answer a message | within 24 hours | within 24 hours | within 48 hours |
| Write to someone first | not possible | not possible | not possible |

Left out on purpose: deleting somebody's comment (hiding can be undone), likes,
pins, a private reply to a comment, mentions, blocking, and `HUMAN_AGENT`.

### Once, and never to the wrong business

One key serves every business, so each call names the account and an answer
that names another is thrown away. A send and a comment reply are never tried
again when no answer came (F33): the thread is read instead, and the owner is
told it may have gone. Comment reads share 1,800 calls an hour over every
business (F22); /ops shows how many went.

## Costs

| Fact | source | verified |
| --- | --- | --- |
| The first 2 connected accounts are free, with no card. One business with an Instagram account and a Page is exactly 2 | https://docs.zernio.com/pricing/social | true |
| Then per account and month: 6 US dollars for the 3rd to 10th, 3 for the 11th to 100th, 1 from the 101st. Counted by the day; VAT is added | https://docs.zernio.com/pricing/social | true |
| Posts are not charged for | https://docs.zernio.com/pricing/social | true |
| A card is needed before the third account: 402 `payment_required`. The owner is told that ScaleX has to fix it and has been told; /ops shows the refusal until a sign-in works again | https://docs.zernio.com/pricing/payment-method-required | true |
| One business with Instagram, a Page and TikTok is 3 accounts, so the third sign-in of the whole workspace needs a card on file | https://docs.zernio.com/pricing/payment-method-required | true (it follows from the rows above) |
| An example: 5 businesses with both accounts is 10 accounts, 8 of them paid: 48 dollars a month before VAT | — | worked out from the rows above |

## The company and the data

| Fact | source | verified |
| --- | --- | --- |
| Run by ZERNIO SOFTWARE SL, Spain | https://zernio.com/dpa | true |
| Its data agreement applies by itself from the day the terms are accepted. When ScaleX's customer is the controller, Zernio is ScaleX's subprocessor, so ScaleX's own list and privacy page must name it | https://zernio.com/dpa | true (the second half follows from it) |
| The main database is in London, media storage in Western Europe, operating logs in the United States | https://zernio.com/subprocessors | true |
| SOC 2 Type II report on request | https://trust.zernio.com | true (Zernio says it; the report was not read) |
| Meta tokens are encrypted when stored | — | false. Zernio's privacy policy speaks of encrypting sensitive data and names other platforms' tokens, not Meta's |
| Zernio may suspend an account at once, without notice, for any reason | https://zernio.com/tos | true. ScaleX then says posting is paused and why, and the business's own Meta sign-in, if it has one, still works |

## Not documented, in one place

1. Meta's own confirmation that Zernio's app is approved. Zernio says so; Meta was not found saying it.
2. The app name on Instagram's sign-in window, and the exact permissions listed there.
3. Whether the return address must be registered first.
4. Whether a public media link is copied at once or fetched later.
5. Whether anyone is told when Facebook refuses the AI label.
6. What an Instagram post's state reads between Zernio's automatic tries.
7. Usual time to publish, and time to the first figures.
8. Whether a second post with the same `externalId` is refused.
9. Whether taking down covers a Facebook Reel.
10. A test mode for Instagram and Facebook: none found.
11. Whether Meta's tokens are encrypted when stored.
12. Whether the dashboard's key form can limit a key to the areas ScaleX needs.
13. The address of TikTok's sign-in page.

Number 13 is settled by the first real TikTok sign-in. Numbers 1, 2 and 3 are settled by the first real sign-in, 4 to 7 by the first
real post, each after its own recorded approval.
