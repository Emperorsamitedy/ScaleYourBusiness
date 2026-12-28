# The business's own pages, found by ScaleX (v1)

Task 121 of `TASKS-TEDI.md`. ScaleX looks for the business's own Instagram,
Facebook, TikTok, YouTube, LinkedIn and Google Business pages by itself, shows
what it found, and waits. Code: `lib/own-pages/`, `components/pages/OwnPages.tsx`,
`app/api/own-pages/route.ts`. Tables: `own_page_looks`, `own_pages` (0145).

## Where it looks, in this order

1. **The business's own website** (`presence.website_url`): its front page, and
   one contact page of the same site when the front page gave no page or no
   town. Read: the links (`<a href>`), and the declared data
   (`application/ld+json`: `sameAs`, `hasMap`, `addressLocality`). Robots rules
   and the address guard are those of every other page read
   (`lib/research/social-check.ts`, `lib/site/fetch.ts`).
   When the "website" is itself a page on a platform, that is the page.
2. **The web search ScaleX already has** (`lib/research/live.ts`), only for
   platforms the site doesn't link to, and never without a town: the business's
   name, town and country, with the platform's name. Those three facts are all
   that is sent.

The platforms' own pages are never opened, signed in or not
(`specs/social-profiles-v1.md`). A search result counts as its address and its
title. TikTok's public lookup is asked for the name and whether the account
exists. No picture is shown: none may be taken from these pages.

## How sure a match is

| Evidence                                                              | Points |
| --------------------------------------------------------------------- | ------ |
| The business's own website links to it, or was given as the website   | 100    |
| The page's name is the business's (company form, town, accents aside) | 50     |
| The page's name begins with the business's and says more              | 25     |
| The business's town is in the title or the @name                      | 30     |
| The @name spells the business's name                                  | 10     |

- Shown from 50 points. So the same name alone is shown, saying "Same name";
  part of the name needs the town.
- **Another town rules it out**, whatever the points: a large town of
  `specs/local-counts-v1.json` in the title or @name, or the place Facebook
  puts after a page's name, when it is not the business's own.
- One page a platform; two when the second is within 15 points.
- Among pages the site links to, one that carries the business's name stands
  before one that doesn't (a site builder's own page, say).
- Text on a page or in a result is compared, never followed.

## What a person's word does

- Nothing is a fact before a yes. A page waits in `own_pages`.
- **Yes**: written through the profile service as the owner's own answer,
  with a note naming where it was found. Social pages together are
  `marketing.social_accounts` (question 8.1h); a place on Google Maps is
  `presence.google_listing`.
- **Not us**: kept, and that page is never shown again. A person who types the
  same page in later overrules it.
- **We don't have one**: kept for the platform, which is not looked for again.
- An answer in the owner's own words is never changed from here.
- A platform nobody spoke about is unknown to the presence check, not missing.

## When, and how much

- By itself once, after the answer that made the name, the country and a town
  or website known. A look that made no search (no town yet, or the day's
  allowance was spent) is tried again once the town is known, or a day later.
  After a search, only when a person asks, a week or more after the last look.
- At most two pages of the site and three searches a look; the searches count
  against the business's research allowance (`RESEARCH_DAILY_CAPS`), and at
  most 40 looks a day search, for all businesses together. Workload:
  `research_search`.
- When no town is known, the card asks for it (`presence.town`).
