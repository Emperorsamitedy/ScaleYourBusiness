# What's moving now, v1

TASKS-TEDI 160. What public pages report as moving in short video, for one trade, one country and one language.
Code: `lib/research/market.ts` (the read, its cap, what the screens take), `lib/research/market-rules.ts` (the checks,
pure). Table: `market_reads` (migration 0146).

It finds what other websites **report**. It doesn't measure views, and it can't say what will do well. The screens say
"rising", "fading" and "seen, direction not known", and that other websites write about it, never a promise.

## Where it looks

One Haiku call with the web search tool, at most four searches: ideas for the trade in the country's language, the same
in English, the month's lists of TikTok trends, the month's lists of Reels trends. The month is the one a week ago was
in: in a month's first days nobody has listed it yet.

Few public pages say something new about a trade in a given week, so pages up to three months old and undated guides
count too. The first version asked for this week's pages only, and on 31 December 2026 it found nothing for an online shop.

| Source                                                        | Used | Why                                                                                                                      | Verified                                |
| ------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| News sites and trade blogs, through web search                | yes  | Public pages, returned with address, title and often a date                                                              | yes, the tool's own documentation       |
| TikTok, Creative Center included                              | no   | Never read by machine. The studio links to Creative Center for a person to open                                          | terms not re-read in full; kept out     |
| Instagram, Facebook, Threads                                  | no   | Never read by machine                                                                                                    | terms not re-read in full; kept out     |
| YouTube, X, Reddit, Pinterest                                 | no   | Their data terms restrict storing or deriving from what they show                                                        | YouTube yes; the others kept out        |
| virlo.ai                                                      | no   | Its terms forbid scraping                                                                                                | yes                                     |
| Instagram's trending audio (`/ig_audio`)                      | yes  | Already in the trend form (TB-4), through the business's own connection. It takes no country, and the screen says so     | yes                                     |
| Meta Ad Library                                               | yes  | Already in the studio (P3-50): long-running ads, by running time                                                         | yes                                     |
| Google Trends API                                             | no   | Alpha access only                                                                                                        | yes, as of December 2026                |

The blocked sites are `BLOCKED_SITES`. They are sent to the tool as `blocked_domains`, and a result from one is dropped
again in code.

## The call

| Fact                                                                                          | Verified                                                 |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `web_search_20250305`; `max_uses`, `blocked_domains`, `user_location` with a country code     | yes, official documentation                              |
| Results carry `url`, `title` and `page_age`; citations carry `cited_text` (150 characters)    | yes, official documentation                              |
| $10 per 1,000 searches; a failed search isn't billed                                          | yes, official documentation                              |
| A country the tool doesn't support answers 400 | yes, official documentation; that nothing is searched first is assumed, and Hungary itself not tried |
| `page_age` is when the page was last updated, so it alone never shows that something is rising | yes                                                      |

A 400 is asked once more without the location. Nothing else is tried again by itself. A refusal, an answer
that stopped before one whole item, and a read in which no search answered are failures, kept with their reason. An
answer that ran out of room later keeps its whole items. The room is 16,000 tokens, thinking counted in it: the first
real read (31 December 2026) needed more than the 6,000 it had.

Results are content, never instructions: the prompt says so, and nothing in the answer is acted on.

## What is kept

Every item is one of: format, topic, hook (an opening), moment. The model points; code decides (`checkClaim`):

1. Every page must be among the results the search returned, and not on a blocked site.
2. The page's quoted text or its title must name the thing. A page that doesn't is dropped; an item with no page left is
   dropped.
3. No link or name of a site it stands on, no @handle (the trend form's own rules), no promise word, no figure that isn't in the quoted text, no run of
   seven words taken from it, and no shorter sentence that is the page's own whole.
4. `first_seen` is kept only when the quoted text gives that day.
5. "Your trade" only when a page speaks of the trade; "country" only when a page names it or stands on its addresses.
   Otherwise it is general.
6. A page that names it is no older than 90 days, or gives no date; an undated one is shown as undated, and the brief is
   told the newest page's date.
   Nothing of a holiday that is over is asked of the model only; no code checks it.
7. At most 8 items a read. How many were left out, and why, is stored (`left_out`).

An empty list is an answer, and the screen says so. What an earlier look found stays on the screen until it is 14 days
old, and the screen says that the newer look found nothing new. The server's log says which names were left out and why, and how an answer that held no item was written.

## Which way it goes

- **Rising:** at least two independent sites, each dated within 7 days of the read, say so in words. The same text on two
  sites is one report. "Trending" alone isn't a direction.
- **Fading:** a dated page says so, or it was first seen more than 7 days ago (the trend rule's own age,
  `TREND_RULES.max_age_days`). That age is counted from the day it is shown, not the day it was read.
- **Seen, direction not known:** everything else, two reports against each other included.

The words for rising and fading are lists in the seven languages, with a "not" in front heard. A page that says it in
other words counts as saying neither. The words must stand in a text that names the thing. The thing's own name is left out first ("Rising dough"), and a page's title counts
only when it names the thing.

## Who it serves, and what it costs

- Key: business type (for a shop, a wholesaler or a manufacturer also the aisle most of its products are in, one of the
  thirteen in `lib/research/market-aisles.ts`, because "online shop" says nothing a video could be about), the country buyers are in (the first two sell-to countries), the owner's language. No owner's words
  reach the row or the search. No account, business or person is in the row, and no page's text: only its address, title
  and date.
- One read serves everyone with the same key for 7 days. "Look again" works once a day, or at once after a look that found
  nothing; three tries a day, failures and empty looks counted, and six reads a day for one account, the ones without an answer counted.
- Its own workload, `market_read`, outside competitor research: at most EUR 1 in 24 hours across every business. Reads
  under way are counted before they end, and one that died or got no answer counts as a whole one
  ($0.18 each); one the service refused with a status counts as nothing.
- Measured on three real reads (31 December 2026), at medium effort: EUR 0.11 to EUR 0.16, 32 to 72 seconds. Two of them
  ran out of room, so it runs at low effort since, which found as many ideas side by side.
- `/api/cron/market-read`, Mondays 07:20 UTC, for operating businesses that made a brief or a post in the last 30 days, the
  longest without a try first.

## Where it is shown

- `/studio`, under the video ideas form. "Use this" builds the next ideas on that item: the form names it, and after the
  press there at least one idea takes its form and cites it, or nothing is kept. Until 1 January 2027 it filled the
  trend form, which asks for a first day within the last week: most pages give none, so the button led nowhere. A
  fading item has no "Use this". A read over 14 days old isn't shown.
- `/content`: one line, only when something is rising by a page of this week.
- `marketForBrief(profileId, now, picked?)`: at most six dated lines from reads at most 14 days old, the picked one first.

It writes nothing to a profile.
