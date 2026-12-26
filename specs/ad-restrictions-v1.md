# Advertising rules to check (v1)

Item 51 of `TASKS-TEDI.md`. The bank's question 11.3 asks for the
advertising restrictions a business is under, and few people know them. ScaleX
lists the likely ones, each with its source and the day it was read; the person
says which apply. **It is information to check, not legal advice**, and every
place that shows it says so.

## The table

`specs/ad-restrictions-v1.json` is the only source of a rule's meaning. Each
rule has a topic, where it holds (`HU`, `EU`, `google` or `tiktok`), the law or
policy and its article, an address, a quote and `read_on`. The quote was
matched word for word against the page on that day. A rule whose page could not
be read is not in the table.

- **Hungary**: the acts on net.jogtar.hu (Grtv., Fttv., Gyftv., Hpt.'s consumer
  credit act and the decree on showing prices).
- **EU**: read through publications.europa.eu, linked on eur-lex.europa.eu by
  CELEX number, in the reader's language where the EU publishes one.
  `not_in: ["HU"]` marks a rule Hungary's own law, also in the table, repeats.
- **Platforms**: Google Ads' and TikTok Ads' own policy pages.
- **Not read**: Meta's advertising standards
  (https://transparency.meta.com/policies/ad-standards/) give no text without
  running the page's scripts. The screen says so and links there.

`applies_from` is a day on which a recent rule started to apply.

## How the list is made (`lib/research/ad-rules-check.ts`)

1. Topics from the kind of business, by lookup (`by_business_type`).
2. One Haiku call reads the business's own words for further topics. A topic
   is kept only with words that stand in those answers.
3. The table gives the rules for those topics in the countries sold to
   (question 1.1c; the country it operates in when that is unanswered or no
   country in it could be read). Country names are read in the app's seven
   languages (`lib/research/sell-to.ts`); a part that isn't one is kept as
   written and shown. "EU" gives the rules common to all member states.
4. A country with no law of its own in the table is searched once, two
   countries a run at most. Only pages on a government's, the EU's or a listed
   regulator's host are read (`official_hosts` gives each host's country, and it
   must be the country looked up, or the EU for a member state), and the model
   may only copy sentences from them. A sentence that is not on the page is
   dropped. They are shown in the page's language, unedited.

Each paid step runs under the research allowance (`withResearchAllowance`).
When it is refused, the list is made without that step and says what is missing.

The list is made by the weekly job (`/api/cron/competitor-read`) or by the
button on `/site/outside`, never by opening a page. The weekly job starts a
business or a country only if it fits before the run's end; a country left out
is stored as not looked at. The list stands for ninety days, or until the
answers behind it or the table's version change; a list with a part missing may
be finished after a day.

## What is stored

| Key                         | Source      | What                                                                 |
| --------------------------- | ----------- | -------------------------------------------------------------------- |
| `legal.restrictions_found`  | inferred    | The list, with `derived_from`, the method and §8.1's confidence, at most 0.5 |
| `legal.advertising_restrictions` | owner_input | The person's answer. Written only when they save it                  |
| `legal.restrictions_checked` | owner_input | Which listed rules they ticked, and which they did not               |

A save names the answer it was made from; if that has changed since, nothing is
written.

## Keeping it right

Changing or adding a rule: read its page, put the exact words in `quote` and the
day in `read_on`, raise `version`, and write `outside.rule.<id>` in all seven
catalogues. `lib/research/ad-rules.test.ts` fails on a rule without words.
