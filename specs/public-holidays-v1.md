# Public holidays: what SYB relies on (v1)

The marketing teammate's point (recorded 2026-11-18): nothing in ScaleX reads
what happens outside the business: holidays, weather, prices. This is the
first outside signal, and the plainest: the days a country's law makes public
holidays. A supplier does not deliver on them and a bank or a payout provider
does not move money on them, so they matter to a delivery time and to the week
a payment lands in.

The plan is in `TASKS-FEEDBACK.md` ("Outside signals", S-1 to S-7). Four rules
ride with it, and a test holds each (`lib/signals/fence.test.ts`,
`lib/signals/holidays.test.ts`):

1. **Worked out, never fetched.** A public holiday is set by law: fixed dates,
   and a few that move with Easter. The calendar is the law's own list and the
   arithmetic of Easter. No request leaves, no connector is read, no model is
   called, and no data set is copied.
2. **No calendar, no answer.** A business whose country has no calendar here is
   shown no holidays and told there is no calendar yet. A business whose fact
   sheet holds no country is told nothing: no country is assumed (rule 5 of
   `CLAUDE.md`).
3. **Only from the day the text read was in force.** The list changes. A
   calendar answers from the day its text was in force and never for a day
   before it.
4. **Beside the figure, never in it.** A holiday is named next to a week of
   the cash forecast and next to a delivery time, with the law it comes from,
   and changes no figure. The code that works the figures out does not import
   the signal; the two meet only where a route hands both to a screen.

Every fact the calendar relies on is listed here, with `verified: true` when
the page named stated it on the day read and `verified: false` when it did
not. A `verified: false` line is never shown to an owner as a fact.

Pages read on **2026-11-21**, each fetched as it is served and read as its own
text, without a summariser: the National Legislation Database's text of the
Labour Code, `https://njt.jog.gov.hu/jogszabaly/2012-1-00-00`; Wikipedia's
"List of dates for Easter", "Good Friday", "Easter Monday" and "Whit Monday"
(the published dates the arithmetic is checked against); and the two
repository pages named under "Sources turned down".

## Hungary

| Fact                                                                                                                                                                                                         | verified |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| The page is "2012. évi I. törvény a munka törvénykönyvéről", and prints `2026.11.14.` under the title, in the element the page marks as the text's "hatály" (the day the text shown is in force from)        | true     |
| 102. § (1): "Munkaszüneti nap: január 1., március 15., nagypéntek, húsvéthétfő, május 1., pünkösdhétfő, augusztus 20., október 23., november 1. és december 24–26."                                          | true     |
| The page's footnote to 102. § (1): "A 102. § (1) bekezdése a 2026. évi LXXII. törvény 3. §-ával megállapított szöveg." (this wording was set by section 3 of Act LXXII of 2026)                              | true     |
| What Act LXXII of 2026 changed in the list, and which days were on it before                                                                                                                                 | false    |
| 102. § (4): the rostering rules for a public holiday apply when one falls on a Sunday, and to Easter Sunday and Whit Sunday. Neither Sunday is on the list in (1)                                            | true     |
| 102. § (5): the minister responsible for employment policy may, by decree each year and by 31 October of the year before, change the rostering of working days because of public holidays; a Sunday is never made a working day and the change stays inside one calendar month | true     |
| Easter Sunday fell or falls on 23 March 2008, 31 March 2024, 20 April 2025, 5 April 2026, 28 March 2027, 16 April 2028, 21 April 2030 and 25 April 2038 (the list's table and text); the arithmetic in `easterSunday` gives each of them (`lib/signals/holidays.test.ts`) | true     |
| Good Friday is 3 April 2026 and 26 March 2027, Easter Monday 6 April 2026 and 29 March 2027, Whit Monday 25 May 2026 and 17 May 2027: two days before Easter Sunday, one day after it, and fifty days after it | true     |

The calendar in `lib/signals/holidays.ts` is the list in 102. § (1) and
nothing else: twelve days a year. It is in force from 2026-11-14 as far as
ScaleX knows, so it answers from that day on.

## Ireland (S-5)

Read on **2026-11-28**: the Law Reform Commission's revised text of the
Organisation of Working Time Act 1997,
`https://revisedacts.lawreform.ie/eli/1997/act/20/revised/en/html`, and S.I.
No. 50 of 2022 on the Irish Statute Book,
`https://www.irishstatutebook.ie/eli/2022/si/50/made/en/html`, each fetched as
served and read as its own text.

| Fact | verified |
| ---- | -------- |
| The revised text says: "as of 11 November 2026, this Act is up to date with all changes known to be in force" | true |
| Second Schedule, paragraph 1: "(a) Christmas Day, (b) St. Stephen's Day, (c) St. Patrick's Day, (d) Easter Monday, the first Monday in May, the first Monday in June and the first Monday in August, (e) the last Monday in October, (f) the 1st day of January, (g) any other day or days prescribed" | true |
| S.I. No. 50 of 2022, regulation 4: "the first Monday in February 2023 and the first Monday in February each year thereafter is prescribed for the purposes of paragraph 1 of the Second Schedule" | true |
| Regulation 5: regulation 4 does not apply in a year where 1 February falls on a Friday, and "instead, in each such year, the 1st day of February is prescribed" | true |
| The S.I.'s explanatory note names the February day "Imbolc/St. Brigid's day" (the note says it is not part of the Instrument) | true |
| Regulation 3's day, 18 March 2022, was for that year only and is past | true |
| Paragraph 3 lets an employer give a Church holiday instead of a public holiday; that is the employer's choice and is not shown | true |
| Good Friday is not on the list in paragraph 1 | true |

The calendar is the ten days a year of paragraph 1 and regulations 4–5, from
2026-11-11.

## Austria (S-5)

Read on **2026-11-28** on RIS's open-data copy of the text, found through
RIS's open-data search API (`ris.bka.gv.at`'s own page answered with a bot
check, which was not passed):
`https://ogd.ris.bka.gv.at/Dokumente/Bundesnormen/NOR40213419/NOR40213419.html`.

| Fact | verified |
| ---- | -------- |
| The document is the Arbeitsruhegesetz (BGBl. Nr. 144/1983, last amended by BGBl. I Nr. 22/2019), § 7, "Inkrafttretensdatum 22.03.2019", with no end date in the API's listing | true |
| § 7 (2): "1. Jänner (Neujahr), 6. Jänner (Heilige Drei Könige), Ostermontag, 1. Mai (Staatsfeiertag), Christi Himmelfahrt, Pfingstmontag, Fronleichnam, 15. August (Mariä Himmelfahrt), 26. Oktober (Nationalfeiertag), 1. November (Allerheiligen), 8. Dezember (Mariä Empfängnis), 25. Dezember (Weihnachten), 26. Dezember (Stephanstag)" | true |
| § 7 (3) was repealed by BGBl. I Nr. 22/2019 | true |
| What (3) said before it was repealed | false |
| Ascension falls 39 days after Easter Sunday (France's page below dates it 14 May 2026, Easter Sunday 5 April + 39) | true |
| Corpus Christi falls 60 days after Easter Sunday (the Thursday after Trinity Sunday; no page read states a date for it) | false |

The calendar is the thirteen days of § 7 (2), from 2019-03-22. Corpus
Christi's offset is its one `verified: false` reliance, to check against a
published date.

## France (S-5)

Légifrance's text of the Code du travail, L3133-1, answered with a bot check,
which was not passed, so the article's own text was **not** read. Read
instead on **2026-11-28**: Service Public's page "Jours fériés et ponts dans
le secteur privé", `https://www.service-public.fr/particuliers/vosdroits/F2405`
(the government's information service), which cites L3133-1.

| Fact | verified |
| ---- | -------- |
| The page says "Vérifié le 01 janvier 2026 - Service Public / Direction de l'information légale et administrative (Premier ministre)" and cites "Code du travail : articles L3133-1 à L3133-3" | true |
| Its 2026 table, "Cas général": Jour de l'An 1 Jan, Lundi de Pâques 6 Apr, Journée internationale des travailleurs 1 May, Victoire 1945 8 May, Ascension 14 May, Lundi de Pentecôte 25 May, Fête nationale 14 Jul, Assomption 15 Aug, Toussaint 1 Nov, Armistice 1918 11 Nov, Noël 25 Dec | true |
| Its Alsace-Moselle table adds Vendredi Saint (in communes with a Protestant temple or a mixed church) and the second day of Christmas | true |
| Its overseas table adds the commemoration of the abolition of slavery, on a date per department | true |
| The text of L3133-1 itself | false |

The calendar is the eleven days of "Cas général", from 2026-01-01, checked in
tests against the page's own 2026 dates. A fact sheet holds the country, not
the region, so the Alsace-Moselle and overseas days are left out and the
source line says so in every language.

## Countries left out, and why (S-5)

- **Germany and Spain:** their public holidays are set mostly by the Länder
  and the autonomous communities; a national list would leave out days a
  business there closes on. Not built until the fact sheet can hold a region.
- **Every other country:** not read yet. Web search was unavailable on
  2026-11-28, and a country is added only once its own law, or its
  government's own page of it, has been read.

## Hungary's moved working days (S-6, not built)

The decrees under 102. § (5) for 2026 and 2027 were **not read**: the National
Legislation Database's search is a page script that can't be read without a
browser, and web search was unavailable on 2026-11-28. No working Saturday or
moved rest day is shown until the decree itself is read.

## What a line may say

| Where                         | What is said                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Cash flow, under a week       | The public holidays in that week, each with its day and its name                                                     |
| Cash flow, under the weeks    | How many fall in the weeks forecast and which, or that none does; that money due on one may arrive a day later and that this is not counted; the law, and the day its text was in force |
| Cash flow, another country    | That ScaleX has no public holiday calendar for that country yet                                                      |
| Stock, beside a delivery time | How many public holidays on a working day fall inside it, counted from today; opened, the days and their names       |
| Stock, in a reorder note      | The same line in full, and that they are not counted in the delivery time                                            |
| Stock, under the table        | The law, and the day its text was in force (only when some delivery time holds a holiday)                            |

A holiday on a Saturday or Sunday is named under its week of the forecast and
left out beside a delivery time: a supplier closed that day anyway loses
nothing to it.

## Sources turned down

Two projects publish holiday calendars. Neither is used: a calendar worked out
from the law needs no request, can name its source, and depends on nobody's
server. Their repository pages (`github.com/nager/Nager.Date`,
`github.com/openpotato/openholidaysapi.data`) were read on 2026-11-21 and are
recorded as found.

| Fact                                                                                                                                                                                  | verified |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Nager.Date's repository is labelled "MIT license"; its README's table lists the public REST API as needing no licence key, and the self-hosted container and the library as needing one | true     |
| Nager.Date asks a business to sponsor it before commercial use (a third party's account; the repository page says nothing of commercial use)                                          | false    |
| The OpenHolidays API data repository is labelled "ODbL-1.0 license"                                                                                                                   | true     |
| A sentence on the OpenHolidays site itself stating the licence of its data                                                                                                            | false    |

## What is not in scope

Every country beyond Hungary, Ireland, Austria and France: each needs its own
law read and listed the same way before a business there is shown a single
day (S-5). The working Saturdays and moved rest days a minister sets by decree
each year under 102. § (5): they are not public holidays, and a calendar that
ignored one would mislead more than it helps, so they wait for the decree to
be read (S-6). Regional and local holidays, school holidays, bank-specific
closing days and a supplier's own closing days. Weather, market prices,
inflation, search trends and news: other signals, not built, because each
needs a source whose terms allow commercial use (S-6).

Two more places now show the days, beside and never in a figure (S-6): one
line in the weekly summary naming the public holidays of the seven days from
the send (it never makes a quiet week busy and is counted in no line), and on
Watching, beside a day in a signal's daily table that was both quiet (below
the middle of the days shown) and a public holiday, "A public holiday: …".
