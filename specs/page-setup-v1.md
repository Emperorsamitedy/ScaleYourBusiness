# Guided page set-up: what SYB relies on (v1)

The marketing teammate's idea (recorded 2026-11-18): ScaleX could create a
client's Facebook Page or Instagram account for them. It cannot, and must not
try: no platform lets an ordinary app create a Page or an account, and Meta's
Developer Policies forbid creating or claiming a Page for a person without
their consent and charging for it. What ScaleX can do is everything around
the one step the owner has to take themselves: prepare what to type from the
business's own fact sheet, send the owner to the platform's own form, and
then read back whether the Page and its Instagram account are there.

The plan is in `TASKS-FEEDBACK.md` ("Guided page set-up", G-1 to G-6). Three
rules ride with it, and a test holds each:

1. **The owner creates; ScaleX prepares.** Nothing in the code calls a
   platform to create or claim a Page or an account.
2. **No platform password, ever.** The guide has no field for one and no
   request carries one. The owner signs in on the platform's own site.
3. **Free on every plan.** The guide is never behind a price.

Every fact the guide relies on is listed here, with `verified: true` when one
of the platform's own pages stated it on the day read and `verified: false`
when it did not. Re-check every `verified: false` line before it is shown to
an owner as a fact; until then the guide words it as advice ("keep it short")
or leaves it out.

Pages read on **2026-11-20**: developers.facebook.com/devpolicy (Developer
Policies, section 11 "Pages API"); developers.facebook.com/docs/instagram-api/
getting-started and the Instagram Graph API's Page reference; the Meta
Business Help Centre article 473994396650734 (its title only: the page's
steps are drawn by script and could not be read); the Instagram Help Centre
(its Page-connection steps, through a search engine's excerpt of the page).

## What Meta allows

| Fact                                                                                                                            | verified |
| ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Developer Policies 11.2: "Don't charge a fee for creating or claiming a Page."                                                  | true     |
| Developer Policies 11.5: "Don't create or claim a Page on behalf of people without their consent."                              | true     |
| Section 11 of the Developer Policies is "Pages API" and has seven numbered clauses                                              | true     |
| An ordinary app has no API call that creates a Facebook Page (only test users and allowlisted apps; read 2026-11-18)            | false    |
| Instagram has no API call that creates an account or switches one to a professional account (read 2026-11-18)                   | false    |
| Meta's Platform Terms forbid an app from asking for a person's Meta login (a third party's quotation; Meta's own text not read) | false    |

## Where the owner does it

| Fact                                                                                                                                  | verified |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Meta's own guide, "Create a Facebook Page for your business", is at `https://www.facebook.com/business/help/473994396650734`          | true     |
| The create form itself is at `https://www.facebook.com/pages/create` (third-party guides agree; Meta's own page not read)             | false    |
| The form asks for a Page name and a category, and offers a bio                                                                        | false    |
| On Instagram, a Page is connected from the profile: Edit profile, then Page, then "Create Facebook Page" or "Connect an existing Page" | true     |
| The switch to a professional account is in the settings under Account type and tools, "Switch to professional account", then Business or Creator (Instagram's help, from search results on 2026-12-27; the page itself did not load) | false    |
| A professional account can be switched back to a personal one at any time (Instagram's help, `https://help.instagram.com/1717693135113805`, from search results on 2026-12-29; the page itself did not load). Its statistics are then erased | false    |
| A professional account has no "Account type and tools": in its place, under "For professionals", stands "Business tools and controls" or "Creator tools and controls" (the same help page and guides by others, from search results on 2026-12-29) | false    |
| Switching to a professional account is free (guides by others agree; Instagram's help calls a business profile a free tool, from search results on 2026-12-29) | false    |
| Business suits a shop or a company, Creator a person people follow (Instagram's help, `https://help.instagram.com/138925576505882`: retailers and local businesses; public figures and artists; from search results on 2026-12-29); ScaleX can post to both | false    |
| Instagram's own guide to a business account is at `https://help.instagram.com/502981923235522` (others link it so; title not read)    | false    |
| A private Instagram account becomes public when it turns professional                                                                 | false    |

## What the fields may hold

None of these limits was read on a platform's own page. The kit therefore
never states a limit: it keeps what it prepares well inside the smallest
figure anyone reports, so the text fits whichever is true.

| Fact                                                                                                | verified | What the kit does                              |
| --------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| A Page name may be up to 75 characters                                                              | false    | Offers the business's name as it was given     |
| A Page's bio may be up to 101 characters                                                            | false    | Keeps the short line to 100 characters or less |
| An Instagram bio may be up to 150 characters                                                        | false    | The same short line                            |
| An Instagram username may hold letters, numbers, full stops and underscores, up to 30 characters    | false    | Suggests a name in those characters, 30 or less |
| A username is unique across the platform, so a suggested one may be taken                           | false    | Says so, and calls it a suggestion             |

## Reading it back

| Fact                                                                                                                              | verified |
| --------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `GET /me/accounts` lists the Pages the signed-in person manages (with `pages_show_list`)                                          | true     |
| A Page's connected Instagram professional account is its `instagram_business_account` field (`GET /{page-id}?fields=…`)           | true     |
| `GET /me/accounts` can be asked for `id,name,access_token,instagram_business_account` in one call                                  | true     |
| Developers report `/me/accounts` coming back empty for a Page held through a business portfolio unless `business_management` is granted | false    |

SYB already makes these reads when an owner gives write access for publishing
(`lib/execution/meta-login.ts`, `lib/execution/providers/meta.ts`: `my_pages`,
`page`, `ig_user`). The guide adds no request of its own: its last step is
that same consent, and what the guide shows as done is what that connection
holds (a Page id; an Instagram account id or none).

## The first three posts (G-5)

Once a Page is connected, the guide's fourth step asks for the first three
posts. That makes one calendar proposal (`proposeContentPlan` with
`firstPosts`, `POST /api/content {action: "first_posts"}`): three text posts
next Monday, Wednesday and Friday, Facebook channels first because a Page
post needs no picture, then Instagram. It drafts nothing and publishes
nothing until the owner approves it (rule 12), it waits while the watch holds
proposing back (rule 15), and only one calendar waits at a time. It plans
onto the fact sheet's own Facebook or Instagram channels; with none, it
refuses and points to the channels question (7.1). No platform fact is
relied on here.

## Other places (G-5)

The owner creates each of these on the platform's own site; ScaleX prepares
what to type. No API is called for any of them. In particular the Google
write consent (I-45a: review replies and regular hours, three endpoints,
`lib/google-business/client.test.ts`) is not used or imported: adding and
verifying a Business Profile is the owner's own step on Google's site.

Pages read on **2026-11-28**, in a browser: support.google.com/business
answers 2911778 ("Add or claim your Business Profile"), 7107242 ("Verify
your business on Google") and 9157481 ("Manage your service areas");
help.x.com "Help with username registration", "How to customize your
profile" and "Signing up with X"; TikTok Support's "Changing your username",
"Changing account bio", "Updating account name" and "How to create an
account".

### Google Business Profile

| Fact                                                                                                                     | verified |
| ------------------------------------------------------------------------------------------------------------------------ | -------- |
| A business is added at `https://business.google.com/add` ("Add your business to Google")                                  | true     |
| Adding or claiming a Business Profile costs nothing                                                                       | true     |
| An unverified profile that already exists is claimed from Google Maps ("Claim this business")                             | true     |
| Verification methods are Phone or text, Email, Live video call, Mail, and a video recording where eligible                | true     |
| Google chooses which verification methods a business gets; they can't be changed                                         | true     |
| Verification review takes up to 5 business days                                                                           | true     |
| A business that doesn't serve customers at its address should remove the address and set service areas (up to 20)        | true     |
| The add form asks for a phone number                                                                                       | false    |
| The form's field limits (name, description)                                                                                | false    |

The kit gives the name, the category hint, the address (the postal address
the owner gave for marketing emails, 11.1e, labelled as such and to be
checked), the opening hours as written (2.1.1.7) and the website. When the
owner said customers don't come to the address (2.1.1.3), the address is
left off and the guide says to set service areas instead. The fact sheet has
no phone number, so the guide says to type the one customers call. The
step's lede says it costs nothing; the verification sentence names the four
methods and the five days, all from the pages above.

### X

| Fact                                                                                                   | verified |
| ------------------------------------------------------------------------------------------------------ | -------- |
| A username may hold letters A–Z, numbers 0–9 and underscores only: no full stops, dashes or spaces      | true     |
| A username "cannot be longer than 15 characters" (one page) / "must be fewer than 15" (another)        | true     |
| A name may be up to 50 characters                                                                       | true     |
| A bio may be up to 160 characters                                                                       | true     |
| A username containing "admin" can't be claimed                                                          | true     |
| A username containing the platform's own name can't be claimed (the page draws that word as a logo)    | false    |
| How to sign up is at `https://help.x.com/en/using-x/create-x-account`                                  | true     |

The two username pages disagree, so the kit keeps to 14. It joins words with
underscores, and offers no idea when the name holds "admin".

### TikTok

| Fact                                                                                                      | verified |
| --------------------------------------------------------------------------------------------------------- | -------- |
| A username is 2 to 24 characters of letters, numbers, underscores and full stops, never ending in a stop   | true     |
| A username can be changed once every 30 days                                                               | true     |
| A name may be up to 30 characters                                                                          | true     |
| A bio may be up to 80 characters                                                                           | true     |
| An account is made by signing up with an email, a phone number or a social media account                  | true     |
| How to create an account is at `https://www.tiktok.com/support/faq_detail?id=7078299661441702406`          | true     |
| Switching to a business account (and where)                                                                | false    |

The kit cuts the bio to 80 at a clause or a whole word and the name to 30,
and joins the username with full stops.

## What is not in scope

Creating any account or listing for the owner, on any platform: none of
these allows an ordinary app to, and the guide never asks one to. A business
account on TikTok and a professional switch on X are not walked through,
since neither page was read. Creating a Google Business Profile listing
through the API, and connecting the accounts afterwards, are taken up in
`specs/presence-v1.md`.
