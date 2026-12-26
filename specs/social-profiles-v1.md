# A business's own social profiles, from outside (v1)

Item 69 of `TASKS-TEDI.md`. ScaleX looks at the profiles a business gave, its
own website links to, or it connected, and says what is worth fixing. It never
signs in as a visitor, never names itself as a person's browser, never gets
round a block and writes nothing. All pages below were read on 2026-12-25 or
2026-12-26.

## What each platform allows

| Platform  | Fact                                                                                    | Verified | Source |
| --------- | --------------------------------------------------------------------------------------- | -------- | ------ |
| Instagram | robots.txt disallows everything for `*` and forbids automated collection without permission | true     | https://www.instagram.com/robots.txt |
| Facebook  | the same                                                                                | true     | https://www.facebook.com/robots.txt |
| LinkedIn  | robots.txt disallows everything for `*`; the user agreement bans scraping and bots      | true     | https://www.linkedin.com/robots.txt, https://www.linkedin.com/legal/user-agreement |
| X         | robots.txt disallows everything for `*`; crawling needs prior written consent           | true     | https://x.com/robots.txt, https://x.com/en/tos |
| X         | its oEmbed gives the embed's markup only, no profile details                            | true     | https://docs.x.com/x-for-websites/timelines/guides/oembed-api |
| Pinterest | robots.txt disallows everything for `*`; no automated means without permission          | true     | https://www.pinterest.com/robots.txt, https://policy.pinterest.com/en/terms-of-service |
| Pinterest | its oEmbed describes a profile                                                          | false    | nothing on it was found |
| YouTube   | robots.txt leaves channel pages open, but the terms bar automated access except search engines or with permission | true | https://www.youtube.com/robots.txt, https://www.youtube.com/t/terms |
| YouTube   | the Data API's `channels.list` reads a channel by `forHandle` with an API key           | true     | https://developers.google.com/youtube/data/reference/rest/v3/channels/list |
| TikTok    | robots.txt leaves `/oembed` open to `*`                                                 | true     | https://www.tiktok.com/robots.txt |
| TikTok    | the terms bar automated extraction TikTok did not provide or approve                    | true     | https://www.tiktok.com/legal/page/eea/terms-of-service/en |
| TikTok    | oEmbed for a creator profile is offered by TikTok; private accounts can't be embedded   | true     | https://developers.tiktok.com/docs/en/embed-creator-profiles |
| TikTok    | that lookup answers 200 with `author_name` for a public profile, 400 for one it doesn't know | true | tried on 2026-12-26 |

So no profile page is opened on any platform, also when a bio, a website
answer or a redirect leads to one (`notOpened`, asked before every hop; the
platforms' short addresses and messengers count too). The only public lookup
used is TikTok's oEmbed, which gives the name.

## Through a connection the business made

| Fact                                                                                     | Verified | Source |
| ---------------------------------------------------------------------------------------- | -------- | ------ |
| Instagram's user node gives `username`, `name`, `biography`, `website`, `profile_picture_url`, `media_count` | true | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user |
| A Facebook Page gives `name`, `about`, `website`, `cover`                                | true     | https://developers.facebook.com/docs/graph-api/reference/page/ |
| `picture{is_silhouette}` tells a Page without a picture                                  | false    | not on the Page reference; when it is absent nothing is said |
| TikTok's `user.info.basic` gives `display_name` and `avatar_url`                         | true     | https://developers.tiktok.com/docs/en/tiktok-api-v2-get-user-info |
| TikTok's bio needs `user.info.profile`, which ScaleX does not hold                       | true     | the same |
| TikTok's video list comes newest first, under `video.list`                               | true     | https://developers.tiktok.com/docs/en/tiktok-api-v2-video-list |
| a listed video's `share_url` carries the @name                                           | false    | not on that page; when it is absent the account is matched to the one address given |

No permission is added for this. YouTube, LinkedIn, X and Pinterest have no
connection, so ScaleX says it did not look.

## The check (`lib/research/social-check.ts`)

Runs when a person asks. It opens the front page of the business's own site
(robots.txt first), TikTok's lookup, and the links in the bios, all through the
guarded fetcher. The findings are plain rules (`social-profiles.ts`), each with
what was seen, where and when; something not seen gives no finding:

- A link to a platform that doesn't say whose profile it opens
  (`facebook.com/share/…`, `fb.me/…`, `youtube.com/<name>`) counts as a link
  that is there. A page cut off at the reader's size, or one with a shortened
  link, is never said to lack a link.
- A bio's link is called wrong only when its page was opened and both it and
  the site were followed to where they end. A subdomain either way is the same
  site; a link page (Linktree and the like) is no mistake.
- A site that wasn't read says why: robots.txt said no, a sign-in or a refusal,
  a social platform, an address that can't be opened, or no proper answer. A
  sign-in box beside a front page's content doesn't stop it being read.
- A connected TikTok account whose @name isn't known stands under the name it
  shows, with no address, unless the business gave exactly one address.

Only a bio's wording goes to a model: one Haiku call, under the research
allowance, once per changed text, and a misspelt word is kept only if it stands
in the bio.

A profile counts as quiet after thirty days without a post. Two pictures are
compared by a 64-bit print made in memory; no picture is kept.

Stored as `presence.social_check` (web_research, confidence 0.5), superseded by
the next look.
