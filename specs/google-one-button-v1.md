# Google Analytics and Search Console with one sign-in (v1)

What `lib/connectors/oauth-google` relies on. Read on **2026-12-28** in Google's
own documentation. `verified: true` means a Google page stated it; `false` means
the pages read did not, and the code then takes the safe reading. Nothing here
was confirmed against a real account: ScaleX's Google app has not been set up
for these two permissions yet. None of the pages gave a last-updated date.

## The two permissions

| Fact | Page | verified |
| ---- | ---- | -------- |
| `https://www.googleapis.com/auth/analytics.readonly`: "See and download your Google Analytics data" | developers.google.com/identity/protocols/oauth2/scopes | true |
| `https://www.googleapis.com/auth/webmasters.readonly`: "View Search Console data for your verified sites" | same | true |
| Neither is on Google's list of restricted scopes, so the yearly security assessment does not apply | support.google.com/cloud/answer/13464325 | true |
| Whether each is "sensitive". No page read says so. The Cloud console shows it under Data Access. Plan as if both are | none | false |

ScaleX asks for these two and nothing else, and refuses a grant that holds a
third. `include_granted_scopes` is never sent, so an older permission is not
mixed in.

## The sign-in

| Fact | Page | verified |
| ---- | ---- | -------- |
| Authorize at `https://accounts.google.com/o/oauth2/v2/auth`, exchange and renew at `POST https://oauth2.googleapis.com/token` | developers.google.com/identity/protocols/oauth2/web-server | true |
| `access_type=offline` with `prompt=consent` returns a refresh token | same | true |
| A person can allow some of the permissions asked for and not others; the answer's `scope` lists the ones allowed | same | true |
| A cancel comes back as `error=access_denied` | same | true |
| A Workspace administrator can block it: `admin_policy_enforced` | same, and developers.google.com/identity/protocols/oauth2 | true |
| PKCE (`code_challenge`, S256) for a web client. The page read does not mention it. The Google Business sign-in in this code already sends it | none | false |

## How long access lasts

| Fact | Page | verified |
| ---- | ---- | -------- |
| While the app's publishing status is Testing, a refresh token ends seven days after consent | developers.google.com/identity/protocols/oauth2 | true |
| A refresh token unused for six months stops working | same | true |
| 100 refresh tokens per Google Account per client; the oldest stops without warning | same | true |
| The person can take access away in their Google Account at any time | same | true |
| A renewal then answers `invalid_grant` | developers.google.com/identity/protocols/oauth2/web-server | true |

## Taking access back

| Fact | Page | verified |
| ---- | ---- | -------- |
| `POST https://oauth2.googleapis.com/revoke` with `token`; 200 when done, 400 with an error code | developers.google.com/identity/protocols/oauth2/web-server | true |
| Revoking a combined authorization removes all of its permissions at once | same | true |
| Revoking takes back everything the person gave the Google project, and ends the tokens of every client in that project (read again 2026-12-28) | same | true |

Because of the last line, disconnecting always wipes ScaleX's own copy first,
and asks Google to revoke only when no other Google sign-in is still connected
for the same people, Google Ads and Business Profile included, whichever client
it came through
(`lib/connectors/oauth-google/revoke.ts`).

## Which websites the account can see

| Fact | Page | verified |
| ---- | ---- | -------- |
| `GET https://analyticsadmin.googleapis.com/v1beta/accountSummaries`: `pageSize` up to 200, `pageToken`; `accountSummaries[].propertySummaries[]` with `property` ("properties/{id}") and `displayName` | developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries | true |
| `GET .../v1beta/properties/{id}/dataStreams`: `dataStreams[]` with `type` (`WEB_DATA_STREAM`) and `webStreamData.defaultUri`, which may be empty | .../v1beta/properties.dataStreams | true |
| Both accept `analytics.readonly` | same pages | true |
| 1,200 requests a minute per project, 600 per person | developers.google.com/analytics/devguides/config/admin/v1/quotas | true |
| `GET https://www.googleapis.com/webmasters/v3/sites`: `siteEntry[]` with `siteUrl` and `permissionLevel` | developers.google.com/webmaster-tools/v1/sites/list | true |
| `siteUrl` is an address, `sc-domain:…` or `sc-creator-profile:…`; the last is a social profile and is left out | same | true |
| `siteUnverifiedUser` cannot read the site; left out | same | true |

## What Google asks before anyone may use it

| Fact | Page | verified |
| ---- | ---- | -------- |
| Testing: up to 100 named test users | support.google.com/cloud/answer/15549945 | true |
| In production without verification: a warning screen, and 100 new users over the project's lifetime, which cannot be reset | same | true |
| Verification of sensitive scopes: the domain verified in Search Console; a home page and privacy policy on that domain; a reason for each permission; an unlisted YouTube video showing the consent screen in English and what the permission is used for | developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification, support.google.com/cloud/answer/13464321 | true |
| It can take up to ten days | same | true |

## Settings

| Name | Meaning |
| ---- | ------- |
| `GOOGLE_DATA_ACCESS` | `testing` or `production`: what the Google app's publishing status is. Unset, the sign-in is not offered and the key file is the way in, as before |
| `GOOGLE_DATA_CLIENT_ID`, `GOOGLE_DATA_CLIENT_SECRET` | An OAuth client of its own. With neither set, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are used |
| `GOOGLE_DATA_REDIRECT_URI` | Only when it is not `APP_URL` + `/api/connections/google-data/callback` |

A connection made while the setting says `testing` stops after seven days and
has to be signed in again. Changing the client later ends every connection made
through the old one.
