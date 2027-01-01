# Presence: a website and pages for a business that has none (v1)

The owner's request (2026-11-23): "in case the businesses do not really have
the social medias and the website the system should be able to propose the
idea of actually building it up for them or setting the social media for later
marketing purposes and will automatically run it by itself".

ScaleX notices what a business lacks, proposes building it, prepares
everything from the fact sheet, and runs the marketing once the owner has said
yes and connected the account. It never creates an account in the owner's name
on any platform: every platform below keeps that step for the owner, and two of
them say so in their own terms. The plan is in `TASKS-PRESENCE.md`. The Meta
facts the guided set-up rests on are in `specs/page-setup-v1.md`; this file
adds Google Business Profile, TikTok, and the website.

Every fact below is `verified: true` only when the platform's own page stated
it on the day read, and `verified: false` when it did not (the claim was not on
the page, or only a third party said it). Re-check every `verified: false` line
before it is shown to an owner as a fact.

Pages read on **2026-11-23**: support.google.com/business/answer/7353941
("Business Profile third-party policies"); support.google.com/business/answer/13763036
("Business eligibility and ownership guidelines");
developers.google.com/my-business/content/googlelocations-api-guide;
developers.google.com/my-business/content/manage-verification;
ads.tiktok.com/resources/help/article/tiktok-and-tiktok-business-account-types
("Types of TikTok accounts", last updated May 2026);
developers.tiktok.com/doc/content-posting-api-get-started ("Get Started -
Direct Post", last updated 4 August 2026).

## What detection reads

Detection is arithmetic over the fact sheet and the connections: no model, no
request (`lib/presence/detect.ts`). Each place is `present`, `missing` or
`unknown`, and the three stay distinct (rule 5).

| Place     | Present when                                                                                                      | Missing when                                                                                                                  | Unknown when (and the question)                   |
| --------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Website   | a sales channel is `own_website` or of type `website`; `presence.website_url` holds a web address                 | `presence.website_url` names no web address, or names a social platform or a link page; `presence.type` is `physical_only`    | neither: `2.1` first, then `2.1.2.1`              |
| Facebook  | the `meta_publish` connection holds a Page; a sales channel on `facebook`; `facebook_shop` in `presence.platforms`; the owner named it | `marketing.social_accounts` is answered and does not name it                                                                  | `marketing.social_accounts` not answered: `8.1h`   |
| Instagram | the connection holds the Page's Instagram account; a channel on `instagram`; `instagram_shop`; named               | the same                                                                                                                      | the same                                          |
| TikTok    | the `tiktok_publish` connection holds an account; a channel on `tiktok`; `tiktok_shop`; named                     | the same                                                                                                                      | the same                                          |

A "physical only" answer is read as "no website" on purpose: it is the owner's
own answer that the business is not online, and the bank asks no website
question after it. The proposal card quotes that basis, so an owner who does
have a site sees why and answers the question.

## Google Business Profile

| Fact                                                                                                                                                          | verified |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A third party may claim a Business Profile only after it has "obtained the business owner's express consent" (third-party policies)                           | true     |
| "Never claim a Business Profile without express consent from the business owner." (ownership guidelines)                                                      | true     |
| A third party should "make the business owner the owner of the profile" and make itself the manager (third-party policies; "whenever possible" in the guidelines) | true     |
| A representative must "always work directly with the business owner to complete verification" (ownership guidelines)                                         | true     |
| The Business Profile APIs have `accounts.locations.create`, called when no existing listing matches (locations API guide)                                      | true     |
| A new location is verified by post, phone, SMS, email or automatically; a PIN is "usually" completed with `locations.verifications.complete` (verification guide) | true     |
| Written consent or a ticked box counts as express consent; spoken consent does not (a search engine's summary of the third-party policies; not read on the page) | false    |

What it means for ScaleX: creating a listing through the API would be a fourth
write endpoint under the `business.manage` consent, which the owner fenced to
reading reviews, posting an approved reply and setting approved hours
(CLAUDE.md, I-45a and its 2026-11-16 amendment). It needs the owner's own word
before it is built, and even then the owner verifies the listing and owns it.
So the default is the guided road: the owner creates and verifies the profile
on Google's own site with what ScaleX prepared, and ScaleX reads and answers
reviews through the consent that already exists.

## TikTok

| Fact                                                                                                                                       | verified |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| To post through the Content Posting API, "the target TikTok user must have authorized your app for the video.publish scope"                  | true     |
| "All content posted by unaudited clients will be restricted to private viewing mode."                                                       | true     |
| A personal account is "created on the TikTok app"                                                                                           | true     |
| There is no API endpoint that creates a TikTok account (not stated on the pages read)                                                       | false    |
| A personal account is switched to a business account inside the app's settings (not stated on the page read)                                | false    |

What it means for ScaleX: the account exists before ScaleX can post, made by
the owner in TikTok's own app. Until ScaleX's app passes TikTok's audit, a
post it makes is seen by the owner only (`specs/tiktok-posting-api-v1.md`
holds the rest). A post through the posting service uses that service's app,
not ScaleX's, and is public (`specs/posting-service-v1.md`).

## The website

No hosting provider was read, because none is chosen: where a business's site
lives is the owner's decision (TASKS-PRESENCE.md P-4). What is built does not
depend on it:

- The page is drafted from the fact sheet only (`lib/presence/site.ts`): the
  business's name, what it does, its offers and their prices, its opening
  hours and the address the owner gave for marketing emails. Each piece names
  the fact it came from; a missing fact is a gap with its question. No model
  writes a word, so no claim, review, price or photo is invented.
- It ends with an AI label that cannot be switched off ("This page was put
  together with AI assistance from the owner's own answers"), per rule 17 and
  the landing page's promise.
- It is laid out as a local business's site (P-3b): a live "open now" line
  from the parsed week in the business's timezone, filled when the page is
  served (`lib/presence/status.ts`); the week's hours with today marked; a
  price list; "Get directions" (a Google Maps search link: nothing is loaded)
  and the Instagram handle the owner gave; schema.org LocalBusiness data and
  link-preview tags, all from the answers.
- It is one self-contained HTML document: no executable script (one JSON data
  block for search engines), no form, no outside
  request, the owner's words escaped. The owner sees it in a frame with every
  permission off (`sandbox=""`).
- It goes public only after the owner approves it, at `/s/<slug>` on ScaleX's
  own address (P-4, decided 2026-11-23), through the execution engine as the
  `presence_site` provider; taking it down is the engine's undo, and the row is
  kept. The public route serves only a live page and lets nothing but its own
  inline style load.

## Who does what

| Step                                  | Website                                                  | Facebook Page and Instagram                                         | TikTok                                    |
| ------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------- |
| Notice it is missing                  | ScaleX (detection)                                       | ScaleX                                                              | ScaleX                                    |
| Propose building it                   | ScaleX: one `channel_expansion` proposal                 | ScaleX: one proposal for both                                       | ScaleX: one proposal                      |
| Say yes                               | the owner, in Decisions                                  | the owner                                                           | the owner                                 |
| Prepare it                            | ScaleX: the page from the fact sheet                     | ScaleX: name, category hint, bio, @name (G-1)                       | ScaleX: the same kit                      |
| Create the account                    | none needed: ScaleX hosts it at `/s/<slug>`              | **the owner**, on Meta's own forms (Developer Policies 11.5)        | **the owner**, in TikTok's app            |
| Connect it                            | none                                                     | the owner gives publishing access on Connections (write consent, rule 13) | the owner, on Connections                 |
| Run it                                | ScaleX keeps the page in step with the fact sheet, on approval | ScaleX plans and drafts posts; each runs on approval, or at station 4 within caps | the same                                  |
