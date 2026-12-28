# Account settings that decide who can find a business (v1)

Task 123 of `TASKS-TEDI.md`. Which settings of a business's own accounts give
it the widest honest reach, and how ScaleX can tell whether each is right.
The data the app uses is `specs/account-settings-v1.json`; this file says
where it comes from. All pages were read on **2026-12-28**.

Rules, each held by a test in `lib/social-settings`:

1. **ScaleX never changes a setting.** It says what to change and where to
   tap; the owner changes it. The module has no request but a read.
2. **Nothing new is asked for.** It reads only what the posting and review
   connections may already read. It opens no public profile page: what those
   may be read for is in `specs/social-profiles-v1.md`, and no setting here
   needs one. The rest is a yes or no the owner taps once.
3. **What a platform leaves out is a question, never a gap.**
4. **No score, and no promise of more people.** The card counts what is
   right, what to change and what to answer.
5. **A claim with nothing behind it is a myth** and is not on the card.

## How sure

- `platform`: the platform's own current page says it.
- `tested`: the platform confirmed it or someone credible measured it, and
  the source says who.
- Only repeated online: not a setting here. See "Myths".

Neither says how much a setting brings. No platform gives a figure.


## Instagram

| Setting | What the platform says, in short | How sure | How ScaleX sees it | Read at |
| --- | --- | --- | --- | --- |
| **Public account** (`ig_public`) | Nobody finds a private account's posts in search, Explore, hashtag or location pages, and only public accounts are recommended. | platform | `the connection itself: only a professional account connects, and that is always public` (instagram_basic or instagram_business_basic) | [ig_visibility](https://help.instagram.com/517073653436611), [ig_eligible](https://creators.instagram.com/blog/instagram-recommendations-eligibility-tips-creators), [ig_private_steps](https://help.instagram.com/448523408565555) |
| **Professional account** (`ig_professional`) | Professional accounts are always public, and their posts and reels may appear in search engines. | platform | `the connection itself: only a professional account connects` (instagram_basic or instagram_business_basic) | [ig_pro](https://help.instagram.com/1714412405508502), [ig_engines](https://help.instagram.com/147542625391305) |
| **No problems in Account Status** (`ig_status`) | Account Status is where to see whether the account and its content can be recommended. | platform | The owner: Meta's API has no field for it | [ig_status](https://help.instagram.com/338481628002750), [ig_ranking](https://about.instagram.com/blog/announcements/instagram-ranking-explained/), [ig_eligible](https://creators.instagram.com/blog/instagram-recommendations-eligibility-tips-creators) |
| **What you do, in the profile name** (`ig_name`) | Search compares the words typed with the username and the profile name; pick a name tied to what is posted. | platform | `name` (instagram_basic or instagram_business_basic); the owner says whether the words fit | [ig_search_how](https://about.instagram.com/blog/announcements/break-down-how-instagram-search-works), [ig_search_signals](https://transparency.meta.com/features/explaining-ranking/ig-search/) |
| **What you do, in the bio** (`ig_bio`) | Put relevant keywords in the bio to be found in search. | platform | `biography` (instagram_basic or instagram_business_basic); the owner says whether the words fit | [ig_search_how](https://about.instagram.com/blog/announcements/break-down-how-instagram-search-works) |
| **Your town, in the bio** (`ig_place`) | For a business tied to a place, the location in the bio makes it easier for people in the area to find it. | platform | `biography` (instagram_basic or instagram_business_basic) | [ig_search_how](https://about.instagram.com/blog/announcements/break-down-how-instagram-search-works) |
| **Posts allowed in search engines** (`ig_engines`) | Public, professional accounts of adults may be indexed; a switch in account privacy turns it off. | platform | The owner: Meta's API has no field for it | [ig_engines](https://help.instagram.com/147542625391305) |
| **Suggested beside similar accounts** (`ig_suggest`) | With suggestions off, the account is not suggested on other people's profiles either. The switch is on the web only. | platform | The owner: Meta's API has no field for it | [ig_suggest](https://help.instagram.com/530450580417848) |
| **No minimum age, unless you sell to adults only** (`ig_age`) | A minimum age sets who can see the content: people younger than it do not. | platform | The owner: Meta's API has no field for it | [ig_age](https://help.instagram.com/853772598370828) |
| **Uploads at the highest quality** (`ig_quality`) | Reels that are low in resolution or carry a watermark are made less visible; the switch keeps uploads at the highest quality. | platform | The owner: the setting is kept on the phone | [ig_quality](https://help.instagram.com/1038071743007909), [ig_ranking](https://about.instagram.com/blog/announcements/instagram-ranking-explained/) |
| **Comments open to everyone** (`ig_comments`) | Explore predicts, among other things, how likely someone is to comment. Everyone may comment by default. | platform | The owner: Meta's API has no field for it | [ig_comments](https://help.instagram.com/700284123459336), [ig_explore](https://transparency.meta.com/features/explaining-ranking/ig-explore/) |
| **Reels recommended on Facebook too** (`ig_facebook`) | A public account's reel recommended on Facebook can be shown to anyone there. | platform | The owner: Meta's API has no field for it | [ig_on_facebook](https://help.instagram.com/1392551434468488), [ig_on_facebook_steps](https://www.facebook.com/help/instagram/5557385897683570) (not verified) |

## Facebook Page

| Setting | What the platform says, in short | How sure | How ScaleX sees it | Read at |
| --- | --- | --- | --- | --- |
| **Page published** (`fb_published`) | An unpublished Page is seen only by those who run it. | platform | `is_published` (pages_read_engagement) | [fb_publish](https://www.facebook.com/help/1828705267910362) |
| **No problems in Page Status** (`fb_status`) | Page Status lists violations and what they limit; repeated violations take a Page out of recommendations and cut its distribution. | platform | The owner: the field needs a permission ScaleX does not hold | [fb_status](https://www.facebook.com/help/1985220725104252), [fb_restrict](https://transparency.meta.com/enforcement/taking-action/restricting-accounts/) |
| **No country or age limits you don’t need** (`fb_limits`) | Only people who meet the country and age limits can see the Page. | platform | The owner: Meta's API does not return it | [fb_limits](https://www.facebook.com/help/778445532225441) |
| **The closest category** (`fb_category`) | Up to three categories, as exact as possible, help people find the Page in search. | platform | `category, category_list` (pages_read_engagement); the owner says whether the words fit | [fb_category](https://www.facebook.com/help/222732947737668), [fb_category_tips](https://www.facebook.com/business/help/376650512904346) |
| **Address on the Page** (`fb_place`) | With an address, the Page can show in searches for nearby businesses. | platform | `location, single_line_address` (pages_read_engagement) | [fb_category_tips](https://www.facebook.com/business/help/376650512904346) |
| **A description of what you do** (`fb_about`) | The description is among the signals for suggesting Pages. | platform | `about` (pages_read_engagement) | [fb_suggest](https://transparency.meta.com/features/explaining-ranking/fb-pages-you-may-like/) |
| **A username** (`fb_username`) | A username can help people find the Page. | platform | `username` (pages_read_engagement) | [fb_username](https://www.facebook.com/help/121237621291199) |

## TikTok

| Setting | What the platform says, in short | How sure | How ScaleX sees it | Read at |
| --- | --- | --- | --- | --- |
| **Public account** (`tt_public`) | Only approved followers see a private account's videos. | platform | `creator_info: privacy_level_options` (video.publish) | [tt_private](https://www.tiktok.com/support/faq_detail?id=7543538137926998533) |
| **Recommended by TikTok** (`tt_status`) | An account that cannot be recommended stays out of the For You feed and is harder to find in search; a notice says so and can be appealed. | platform | The owner: TikTok's API has no field for it | [tt_status](https://www.tiktok.com/support/faq_detail?id=7543604783110969862) |
| **Open to all ages, unless you sell to adults only** (`tt_audience`) | The adults-only control hides videos from minors, from Restricted Mode and from people who are not signed in. | platform | The owner: TikTok's API has no field for it | [tt_audience](https://www.tiktok.com/support/faq_detail?id=7543604770813172280) |
| **Comments on** (`tt_comments`) | The For You feed weighs likes, shares, comments and watch time. | platform | `creator_info: comment_disabled` (video.publish) | [tt_foryou](https://www.tiktok.com/support/faq_detail?id=7655285288050104852) |
| **Duet and Stitch on** (`tt_remix`) | Collaborating through Duet and Stitch is among TikTok's own advice for growing an audience. | platform | `creator_info: duet_disabled, stitch_disabled` (video.publish) | [tt_grow](https://www.tiktok.com/support/faq_detail?id=7581821548806560267) |
| **Suggested to others** (`tt_suggest`) | With it on, TikTok may suggest the account to other people, such as those links were shared with. | platform | The owner: TikTok's API has no field for it | [tt_suggest](https://www.tiktok.com/support/faq_detail?id=7636670084747991572) |

## YouTube

| Setting | What the platform says, in short | How sure | How ScaleX sees it | Read at |
| --- | --- | --- | --- | --- |
| **Not marked as made for kids, unless it is** (`yt_kids`) | Videos made for kids lose comments, the notification bell and other features. A channel that is made for kids must say so: that is law, not choice. | platform | The owner: ScaleX has no YouTube connection | [yt_kids](https://support.google.com/youtube/answer/9527654) |
| **No age limit your videos don’t need** (`yt_age`) | Age-restricted videos cannot be watched signed out or by anyone under the age limit. The owner's own restriction is set per video. | platform | The owner: ScaleX has no YouTube connection | [yt_age](https://support.google.com/youtube/answer/2802167), [yt_age_own](https://support.google.com/youtube/answer/2950063) |
| **Remixing allowed** (`yt_remix`) | Letting others remix a video may bring it to new audiences. | platform | The owner: ScaleX has no YouTube connection | [yt_remix](https://support.google.com/youtube/answer/10623810) |
| **Phone number verified** (`yt_phone`) | A verified phone number unlocks custom thumbnails, videos longer than the first limit and live streams; the thumbnail is one of the first things viewers see. | platform | The owner: ScaleX has no YouTube connection | [yt_phone](https://support.google.com/youtube/answer/171664), [yt_thumb](https://support.google.com/youtube/answer/16559650) |

## Google Business Profile

| Setting | What the platform says, in short | How sure | How ScaleX sees it | Read at |
| --- | --- | --- | --- | --- |
| **Verified** (`gb_verified`) | Only a verified profile can be managed fully and shown across Search and Maps; Google's first advice for local ranking is complete, verified information. | platform | `metadata.hasVoiceOfMerchant` (business.manage) | [gb_verify](https://support.google.com/business/answer/2911778), [gb_verify_steps](https://support.google.com/business/answer/7107242), [gb_rank](https://support.google.com/business/answer/7091) |
| **Marked as open** (`gb_open`) | A place marked closed is shown as closed on Search and Maps, and a temporarily closed one can rank below open businesses in broad searches. | platform | `openInfo.status` (business.manage) | [gb_closed](https://support.google.com/business/answer/15300196), [gb_edit](https://support.google.com/business/answer/3039617) |
| **The closest main category** (`gb_category`) | The category affects local ranking. Choose the fewest and most exact. | platform | `categories.primaryCategory.displayName` (business.manage); the owner says whether the words fit | [gb_category](https://support.google.com/business/answer/7249669) |
| **Opening hours, as they really are** (`gb_hours`) | Google asks for accurate hours. Google's search liaison confirmed on 15 December 2023 that being open counts more, and a study of 14 November 2025 measured it. | tested | `regularHours.periods` (business.manage) | [gb_rank](https://support.google.com/business/answer/7091), [gb_open](https://searchengineland.com/google-local-search-ranking-algorithm-strengthens-openness-signal-435834), [gb_open_test](https://www.brightlocal.com/research/study-business-opening-hours-and-local-rankings/) |
| **Hours for the next public holiday** (`gb_special`) | Hours for holidays and special days are in Google's list of ways to improve local ranking. | platform | `specialHours.specialHourPeriods` (business.manage) | [gb_rank](https://support.google.com/business/answer/7091) |
| **Phone and website** (`gb_contact`) | Complete, accurate details make a profile more likely to show in local results. | platform | `phoneNumbers.primaryPhone, websiteUri` (business.manage) | [gb_rank](https://support.google.com/business/answer/7091), [gb_edit](https://support.google.com/business/answer/3039617) |
| **Address or service area** (`gb_place`) | Local results rest on relevance, distance and prominence; without a place there is no distance. | platform | `storefrontAddress, serviceArea` (business.manage) | [gb_rank](https://support.google.com/business/answer/7091), [gb_edit](https://support.google.com/business/answer/3039617) |
| **A description** (`gb_about`) | Complete, accurate details make a profile more likely to show in local results. | platform | `profile.description` (business.manage) | [gb_rank](https://support.google.com/business/answer/7091), [gb_edit](https://support.google.com/business/answer/3039617) |
| **Photos of the place and the work** (`gb_photos`) | Photos and videos are in Google's list of ways to improve local ranking. | platform | The owner: the photo list is not on ScaleX's list of Google requests | [gb_rank](https://support.google.com/business/answer/7091), [gb_photos](https://support.google.com/business/answer/6103862) |

## Myths

Repeated online with nothing behind them, or denied by the platform. None is on the card.

| Claim | Where | What was found |
| --- | --- | --- |
| A business account gets less reach than a personal one | Instagram | No page of Instagram's says so. Its own pages offer professional accounts more places to be found. [ig_pro](https://help.instagram.com/1714412405508502) |
| Switching to private and back resets the reach | Instagram | On no Instagram or TikTok page. While private, posts are seen by followers only. [ig_visibility](https://help.instagram.com/517073653436611) |
| Hiding like counts changes the reach | Instagram | On no Instagram page about ranking. [ig_ranking](https://about.instagram.com/blog/announcements/instagram-ranking-explained/) |
| Allowing remixes brings more reach | Instagram | Instagram explains the setting and claims nothing about reach. [ig_on_facebook](https://help.instagram.com/1392551434468488) |
| The category label and contact buttons bring more reach | Instagram | They help people contact the business; no page ties them to reach. |
| A TikTok business account is held back | TikTok | Only averages of unlike accounts. The known difference is the music a business may use. |
| The HD upload switch brings more views | TikTok | Repeated on many sites, on no TikTok page. |
| Allowing downloads brings more reach | TikTok | On no TikTok page about recommendations. [tt_foryou](https://www.tiktok.com/support/faq_detail?id=7655285288050104852) |
| Tags bring views | YouTube | YouTube calls them not important, except for misspelt names. [yt_myths](https://support.google.com/youtube/answer/141805) |
| Channel keywords bring views | YouTube | The field exists; YouTube claims nothing for it. |
| The channel's country limits who sees it | YouTube | YouTube says location settings are not used in recommendations. [yt_myths](https://support.google.com/youtube/answer/141805) |
| Turning monetisation on or off changes the reach | YouTube | YouTube says it does not. [yt_myths](https://support.google.com/youtube/answer/141805) |
| Social links on the profile raise the ranking | Google Business Profile | Google explains how to add them and claims nothing for ranking. |
| Entering 24 hours lifts the ranking | Google Business Profile | It works only while people are told something untrue. Google asks for the real hours. [gb_rank](https://support.google.com/business/answer/7091) |

## Reading it

| Account | Request | What comes back |
| --- | --- | --- |
| Facebook Page | `GET /{page-id}?fields=name,username,about,is_published,category,category_list,location,single_line_address` with the posting connection's token | The Page's own fields. Meta's reference does not say whether an empty field is left out, so a field that is missing is asked about, and only one that is there and empty is to change. |
| Instagram | `GET /{ig-user-id}?fields=username,name,biography` | Only a professional account can be connected, and a professional account cannot be private: both follow from the connection. |
| TikTok | `creator_info`, which ScaleX already reads before every post | A private account is offered "followers" in place of "everyone". Duet and Stitch cannot be on for a private account, so they are not judged then. |
| Google | `GET /v1/{location}` with a `readMask` naming each field | Google leaves an empty field out, so one that was asked for and is missing is not filled in. Without `hasVoiceOfMerchant` or `openInfo`, ScaleX asks. |

Google's listing is read when a person presses "Check now" or "Done", never
by itself: the consent they gave speaks of reviews, replies and hours. A line
about reading the listing in that consent (`lib/execution/scopes.ts`) would
let the monthly check read it too.

The public holidays are those of `specs/public-holidays-v1.md`. A country
without a calendar there is asked.

## Again every month

The daily beat reads a connected Page, Instagram or TikTok account again when
the last read is thirty days old. What the owner said is asked again after
the same time, and one press says nothing changed.

## Not verified

- **Menu labels.** The platforms move them. The Instagram, YouTube and Google
  labels were read on the platforms' own help pages in the seven languages,
  except: Instagram's "search engine results" switch and "Recommend on
  Facebook" in any language but English, YouTube's "Shorts remixing" in
  Spanish and French, and the section names inside Google's "Edit profile".
  `verified: false`.
- **Facebook and TikTok in the six other languages.** Their help pages
  stopped answering before the labels could be read. Apart from the name of
  Facebook's Page Status, those are our own translations. `verified: false`.
- **The steps of "Recommend on Facebook"** were seen only in a search
  engine's copy of the help page. `verified: false`.
- **Live accounts.** The requests are tested against made-up answers in the
  documented form; no live account was read. `verified: false`.
