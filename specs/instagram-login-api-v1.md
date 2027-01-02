# Instagram API with Instagram Login — what ScaleX relies on (v1)

Read 2026-12-15 from Meta for Developers (developers.facebook.com/docs/instagram-platform),
for Instagram posting through the approval queue without a Facebook Page
(owner, 2026-12-15: "we gotta login thru password tho not thru facebook", then
"Yes, build it"). Each fact is `verified: true` when Meta's own page says it,
and `verified: false` when the page is silent or could not be read. The `false`
ones are checked against ScaleX's real Meta app before the first real post.

This route sits **beside** the Facebook Login route (`meta_publish`), never in
place of it. The 2026-09-30 decision stands for that route: Instagram there
goes through Facebook Login because deleting a post (the undo) exists only
there. Here the owner chose sign-in on Instagram's own page, and the price is
stated before every approval: ScaleX can't take a post down.

The password is typed on instagram.com, never on ScaleX. ScaleX receives a
token, encrypted under CONNECTOR_KEY like every other execute secret.

The code lives in `lib/execution/providers/instagram.ts` (sign-in calls and
the executor), `lib/execution/instagram-login.ts` (the sign-in and consent) and
`lib/content/publishing.ts` (the database side, shared with Meta). Tests run
against fakes, never the network.

## Pages read

- Business Login for Instagram: `/docs/instagram-platform/instagram-api-with-instagram-login/business-login`
- Refresh access token reference: `/docs/instagram-platform/reference/refresh_access_token`
- IG Media reference: `/docs/instagram-platform/instagram-graph-api/reference/ig-media`
- Overview: `/docs/instagram-platform/overview`
- Could not be fetched (the fetcher refused the domain for these two): the content
  publishing guide and the `access_token` reference. Facts that only they hold are
  marked `false` below.

## Sign-in

| Fact | verified |
| --- | --- |
| Authorize at `https://www.instagram.com/oauth/authorize` with `client_id` (the **Instagram** app ID, not the Meta app ID), `redirect_uri` (exactly as registered), `response_type=code`, `scope`, optional `state` | true |
| `scope` is comma-separated (or URL-encoded space-separated) | true |
| `force_reauth=true` makes the person sign in with the professional account's credentials even with a live Instagram session. ScaleX sent it until 2026-12-19, when it looped PackSlim's owner back to the sign-in page after every log-in; ScaleX no longer sends it, and the consent screen still names the account | true |
| `enable_fb_login` (default true) offers "log in with Facebook" on Instagram's screen; ScaleX sends `false`, since this route exists for people signing in with Instagram itself | true |
| The code lives 1 hour and is single-use | true |
| The redirect may end in `#_`, which is not part of the code | true (browsers don't send the fragment to the server; ScaleX strips a trailing `#_` anyway) |
| A cancel comes back as `error=access_denied`, `error_reason=user_denied` | true |
| Code exchange: `POST https://api.instagram.com/oauth/access_token`, form fields `client_id`, `client_secret`, `grant_type=authorization_code`, `redirect_uri`, `code` | true |
| Its answer is `{"data":[{"access_token","user_id","permissions"}]}`, `permissions` a comma-separated string | true (ScaleX also accepts the unwrapped object, in case Meta answers without `data`) |
| An exchange error is `{"error_type","code","error_message"}` | true |
| The short-lived token lives 1 hour | true |
| Long-lived swap: `GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=…&access_token=…`, server-side only, answer `{access_token, token_type, expires_in}`, about 60 days | true |
| Refresh: `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=…`, same answer, valid 60 days from the refresh | true |
| A token can be refreshed once it is at least 24 hours old and unexpired; one not refreshed within 60 days expires for good | true |
| There is no revoke endpoint for an app to call | true (none on the pages read). Disconnecting wipes ScaleX's copy; the owner removes the app in Instagram's settings |

## Scopes ScaleX asks for (registry: `instagram_publish`)

| Scope | Why | verified |
| --- | --- | --- |
| `instagram_business_content_publish` (write) | publish posts and Reels | true |
| `instagram_business_basic` (read) | the account's id and username, and the likes and comments of its posts; needed to refresh the token | true |
| `instagram_business_manage_comments`, `instagram_business_manage_messages` | **not asked for** | — |
| The older names `business_basic`, `business_content_publish` stopped on 27 Jan 2025 | true |

## Publishing (graph.instagram.com)

| Fact | verified |
| --- | --- |
| Every call goes to `https://graph.instagram.com` | true |
| Versioned paths like `/v27.0/…`; ScaleX uses the same version as its Facebook route (`META_EXEC_API_VERSION`) | true (v27.0 is the latest named; older versions stay served for their lifetime) |
| `GET /me?fields=user_id,username` names the professional account; `user_id` is the id publishing uses | false: the overview says `/me` is the token's account but not which field names the publishing id. Checked at the first sign-in: ScaleX stores `user_id`, falling back to `id` |
| `POST /{ig-user-id}/media` with `image_url` / `video_url` + `media_type=REELS` / `children` + `media_type=CAROUSEL` / `caption` makes a container | false (the publishing guide could not be read; the shapes are those of the Facebook route, which Meta documents as the same API) |
| `GET /{container-id}?fields=status_code` → `IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED` | false (same) |
| `POST /{ig-user-id}/media_publish` with `creation_id` publishes it | false (same) |
| `GET /{ig-user-id}/content_publishing_limit?fields=quota_usage,config` | false (same) |
| `GET /{ig-user-id}/media?fields=id,caption,timestamp,permalink` lists the account's media (the read-back) | false (same) |
| `GET /{ig-media-id}?fields=permalink` | true (the IG Media reference lists GET for Instagram Login) |
| `GET /{ig-media-id}?fields=like_count,comments_count` gives a post's likes and comments under `instagram_business_basic`; `like_count` can be left out where the account hides its likes | true (IG Media reference, read 2027-01-02: `instagram_business_basic` is the one permission it lists for Instagram Login, and neither field is marked Facebook Login only) |
| Views, reach, shares and saves of a post | not read: they need `instagram_business_manage_insights`, which ScaleX doesn't ask for |
| Container parameter `is_ai_generated=true` (rule 17) is accepted here | false. The IG Media reference lists `is_ai_generated` as a field with no login-type restriction; whether a container takes it under Instagram Login isn't stated. ScaleX sends it (rule 17 is not optional); if Instagram refuses it, the post fails with nothing published |

## No delete

| Fact | verified |
| --- | --- |
| `DELETE /{ig-media-id}` exists only for Instagram API with **Facebook** Login (`instagram_manage_contents`) | true ("This api only supports Instagram API with Facebook login only") |

So the one op, `publish_ig_media` under `instagram_publish`, is **irreversible**,
labelled `hard` on the proposal before approval (rule 16's honest form), and
says how a post comes down: delete it in the Instagram app.

## Access

| Fact | verified |
| --- | --- |
| Standard Access (the default) works for "Instagram professional accounts you own or manage and have added to your app in the App Dashboard" | true |
| Accounts you don't own or manage need Advanced Access (App Review and Business Verification) | true |
| The account is added under App roles → Roles → Instagram Testers, and accepts the invite on Instagram (Settings → Apps and websites → Tester invites) | false (the pages read don't describe the mechanism) |
| The account must be professional (Business or Creator) | true |

## Auth on graph.instagram.com

| Fact | verified |
| --- | --- |
| The publish requests accept the token as an `Authorization: Bearer` header (as the Facebook-Login path sends it) | false (the examples pass `access_token` as a query parameter; the header form isn't stated). If refused, the post fails with nothing published |
