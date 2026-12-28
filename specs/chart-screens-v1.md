# Charts an owner reads in five seconds (R-3, 27 December 2026)

Status, 28 December 2026: the owner liked the eight simple drawings ("just get rid of the unwanted long texts"), then asked for graphs that look like "those advanced economics books", easy to read all the same, with a guide to reading them. **Part 6 answers that and wins over Part 3 where they differ.** Nothing in Part 6 goes into the app before the owner says yes to it. Of Part 3, designs 3, 5 and 6 have components in the working tree (`AdsChart`, `WeekChange`, `SalesUsual`).

Part 1 is the rules, Part 2 every chart on 27 December, Part 3 the eight simple designs, Part 4 the order to build them, Part 5 the sources, Part 6 the detailed designs.

Drawings: `specs/chart-screens/*.svg` (simple) and `specs/chart-screens/detailed/*.svg` (Part 6), each with a computer and a phone version. Every figure in them is made up and marked "example".

What the owner asked for: "fancy graphs, those green and red things that look super nice, but it has to come with context, not just some dry graph", on screens that are easy without looking too simple to be trusted.

## 1. The rules

A chart ships only when it answers five questions without a click: what is this, is it good or bad, against what, why did it move, what now.

1. **The meaning is the title.** One sentence from the business's own data, at most about 15 words, with the figure in it: "You keep €18.64 of every €40.00 sale". The chart's name stands small above it. [S1, S2, S3]
2. **The title says only what the marks show.** People repeat the title and rarely suspect it, so it is worked out by the same code that draws the chart, and there is a test for each case: good, bad, neither, too little data. [S1]
3. **Always against something, and it is named.** In this order: the line where money is lost or made (break-even, the cash the owner wants to keep), the owner's own goal, the business's own usual, the period before, similar businesses with the source. One comparison a chart, two at most.
4. **"Usual" is a band, not a line.** A figure inside the band is ordinary and stays in ink, with no colour. Only a figure outside it is good or bad.
5. **Green and red mean money, and never stand alone.** Green (`--ok`): money kept or earned. Red (`--alarm`): money lost or about to be missing, nothing else. Each has a sign or a word beside it ("+€175 earned", "−€73 lost") and its own shape: green is solid, red is striped with an outline. A quiet week, a gap in the data or a waiting task is not red. [S4, S5, S6]
6. **Length and position carry the amount; colour only repeats it.** Bars from zero, lines, ticks. No pies, dials or rings for amounts, and no two scales in one chart. A bar never starts above zero; a line may, and then says so. [S5, S7]
7. **Say why, when the sums can.** "300 more people visited" comes from the parts adding up to the whole. When they don't, the line says what moved and stops there: never a guessed cause.
8. **One next step.** One underlined link in the reader's words, to the screen where it can be done. If there is nothing to do, say so ("Nothing to do").
9. **A forecast is a range, and says what it is built on.** [S8, S9]
10. **Where it comes from is one small line at the foot:** the source, the days, whether it was measured, worked out or told to Lex. The full sum stays behind "Why". A figure an ad platform claims is called the platform's count. [S2, S10]
11. **Name things on the chart, not in a key.** Labels at the end of a line or beside a bar. A key only where two marks can't be named in place. [S7]
12. **Plain, finished and quiet.** One sheet a chart, no box inside it, no pill on each row, no capitals, no icons, no shadow, no gradient, no 3D, no moving for show. What makes a chart look serious is even spacing, figures lined up on the right, few lines and a named source. [S2, S11]
13. **Too little data is said, not drawn.** What is missing, how much there is, and when it will be ready or what to answer. No empty axes and no sample chart in the owner's own screen.
14. **On a phone the sentence and the figure come first.** The same marks with fewer points (8 weeks, 14 days), labels above the bars instead of beside them, text never under 12 px, no sideways scroll.
15. **Anyone can read it.** Marks that carry meaning have 3:1 against what is behind them, text 4.5:1; every chart has its sentence as its spoken name and its figures in a hidden table. [S4, S12]

### The marks, once for all of them

| Meaning | Mark | Token |
|---|---|---|
| Money kept or earned | solid | `--ok` |
| Money lost or missing | striped at 45°, outlined | `--alarm` on `--paper` |
| The part that is neither (costs covered, the week before) | solid, pale | `--rule-soft` |
| The figure now, when neither good nor bad | solid | `--sheet-ink` |
| Planned, not yet happened | outline only | `--sheet-ink` |
| Usual range, or a forecast's range | tint | `--ok-band` on a chart; `--inset` behind bars |
| The line to compare with | dashed, named | `--sheet-ink` |
| Card, text, quiet text | | `--paper`, `--sheet-ink`, `--sheet-ink-2` |

The one blue (`--live`) keeps its meaning, "Lex is working right now", and is never used in a chart. The pale bar is 1.6:1 on paper, too faint to carry meaning alone, so its figure is always printed beside it and its end is always marked by a line or by the next bar.

### How big, and how seen on a phone

- A card's plot is 124 to 220 px tall on a computer and 96 to 160 px on a phone. A study of reading accuracy found little gain above 80 px and wants grid lines at least 8 px apart. [S13]
- Three or four grid lines at most, in `--rule-soft`.
- Figures are Archivo with equal-width numbers, lined up on the right.
- A pointer or the arrow keys read one point, as the charts already do. Nothing needed to understand the chart is hidden behind that.

## 2. Every chart today, and what it lacks

"Yes" means the screen says it in the open, next to the chart. The numbers in "First" say which design in Part 3 replaces it.

| Where | Chart (file) | Good or bad? | Against what | Why it moved | What next | What it lacks most | First |
|---|---|---|---|---|---|---|---|
| Home | Cash ahead (`home/MoneyBand.tsx`, `charts/CashChart.tsx`) | Yes, in the title | The buffer, or zero | Bills pinned, not said | A link named only "Cash flow" | The title gives the week but not the amount short; "Tight" is a word the owner has to decode; the lowest point isn't named on the chart | 2 |
| Home | Your sales, two lines (`home/HomeScreen.tsx`, `charts/Viz.tsx` `Trend`) | No | Nothing | No | "See the whole chart", which opens Watching | The driest chart in the app: a line, a day's figure and the source, with no verdict | 6 |
| Home | On your site, live (`home/LiveVisitors.tsx`) | Colour only | The reading when the window began | No | No | Red when fewer people are on the site than 15 minutes ago. That is chance, not money. Draw it in one colour (rule 5) | |
| Home | Where money slips away (`home/HomeScreen.tsx`, `lib/charts/opportunity.ts`) | It is all loss | Nothing | Counts are behind the fold | Each bar links to its screen | Closed until pressed, no total in the title, no "more or less than before"; ads counted as losing only under a return of 1.00 | 7 |
| Cash flow | The next 13 weeks (`cash/CashScreen.tsx`, `charts/CashChart.tsx`) | Yes | The owner's line | Yes, the bills | Yes, the what-ifs | The gap under the line isn't marked in red and isn't given as an amount on the chart | 2 |
| Fact sheet, See charts | Your shop, read like a stock (`charts/MarketChart.tsx`) | Total only | What would have been kept | Yes, marked events | No | Candles, "O H L C" and "1D": a trading screen's language for a shop owner; two readings laid over each other. Keep for those who like it, never first | 6 |
| Fact sheet, See charts | Bookings, week by week (`charts/SmallCharts.tsx`) | No | Nothing | No | No | No share of missed bookings against the weeks before, no next step | |
| Fact sheet, Simulator | Ads, the last 14 days (`charts/SmallCharts.tsx` `AdsChart`, `lib/charts/small.ts`) | **Wrong for most shops** | A return of 1.00 | No | "The line I propose a pause at" | Says "Pays back" and "Every campaign brings back what it costs" from 1.00, before the cost of the goods. The pause rule now uses the business's own margin, so chart and suggestion can disagree | 3 |
| Simulator | The options side by side (`simulate/SimulateScreen.tsx`) | No | A line at zero | The sums are folded | Yes | No sentence says which option is ahead, or that their ranges overlap so far that none is | |
| Simulator, Prices | A table, no chart (`simulate/PricingScreen.tsx`) | Partly | Today's price | Yes | Yes | How many sales it can lose before it is worse off is the answer, and it is a table cell. No chart shows what one sale leaves | 1 |
| Report | Margin by product (`report/Report.tsx`) | No: every bar is green | The average margin | Price and cost in small print | No | A product sold at a loss is drawn as an empty bar in the "good" colour; the margin leaves out card fees and packing | 1 |
| Report | What you said against what was measured (`report/Report.tsx`) | No, rightly | The owner's own answer | Sources folded | No | Fine as it is; add which figure is now used | |
| Decisions | Expected effect (`proposals/QueueScreen.tsx`, `sheet/RangeBar.tsx`) | A range | Zero when it can lose | "What it rests on" | Approve or decline | Fine. A part under zero should be striped red with "could cost up to €…" | |
| Decisions | Value bar per card (`proposals/QueueCharts.tsx` `ValueBar`) | No | The biggest decision waiting | No | Open it | Fine as a size cue | |
| Decisions | Evidence ring, decision tree, way back, size of the change (`QueueCharts.tsx`) | No | Nothing | No | No | A count of evidence lines drawn as a ring reads as decoration. Replace by one line: "Rests on 4 figures, 3 of them measured" | |
| Decisions | When it rolls back by itself (`RollbackBars`) | Yes, a limit | Today's load | No | Happens by itself | Good. In milliseconds: say "about 2 seconds" | |
| Watching | Days of the watch (`watch/WatchScreen.tsx`) | No, rightly | The end day | n/a | Yes | Fine | |
| Watching | A small line per signal, and its sheet (`Spark`, `Trend`) | A word: Steady, Going down | The first week | Holidays named | No | The usual range is worked out and never drawn; the owner sees "Going down" with no picture of normal | 6 |
| Goals | Start to target bar, and the weekly line (`care/ProgressScreen.tsx`, `care/GoalLine.tsx`) | A word | The target | Only after a review | History or Decisions | Expected-by-now is a tick on the bar but missing from the line, so the eye compares today with the end of the goal | 8 |
| Goals | Weekly candles (`care/CandleChart.tsx`) | | | | | Used by no screen today. Remove | |
| Seasons | Your sales, week by week (`patterns/YearChart.tsx`) | Busy and quiet | The normal week | Last year | What is coming up | Good: the model for labels on the bars. Quiet and busy differ by colour, so keep the words on them | |
| Seasons | Too little history (`charts/SeasonChart.tsx`) | No, rightly | Own middle week | n/a | When it is ready | Good | |
| Stock | How long each item lasts (`stock/StockScreen.tsx`) | Yes, a word | Delivery time | Yes | Order now | Good. The bar's own orange (`#a65a14`) is outside the tokens | |
| Stock | Cash tied up by count (`charts/StockHistoryChart.tsx`) | No | The count before | No | No | Folded, rightly; say up or down since the last count | |
| Trading hours | Each open hour's net (`hours/HoursScreen.tsx`) | Yes, signed | What an open hour costs | Yes | A trial | The best example in the app of rule 5: a sign, a colour and an outline | |
| Similar businesses | Yours and others (`benchmarks/BenchmarksScreen.tsx`) | No, rightly | Eurostat, named | Notes on likeness | No | Add one line on where to look when far off; keep it unjudged | |
| Similar businesses, free check | The middle half of businesses (`peers/PeerPanel.tsx`, `entry/EntryResultView.tsx`) | No, rightly | ScaleX businesses, counted | n/a | No | "Middle half" needs a word on the band itself | |
| Marketing plan | Four weeks, as text (`marketing-plan/PlanView.tsx`) | No | The read day | n/a | No | No picture yet: not what is out, not today, not where the test stands | 4 |
| Posts | One post's reach, views, answers (`content/ContentScreen.tsx`) | A word, and the whole chart in its colour | Own earlier posts | The sum | Partly | Red bars for a post few people saw. No money was lost: use ink and the word (rule 5) | |
| Posts | Calendar strip (`content/ContentScreen.tsx`) | Late ones tinted | Today | n/a | Opens the item | Fine; share its marks with design 4 | |
| Abandoned carts | Started, left, came back (`carts/CartsScreen.tsx`) | No | Nothing | No | Yes | "Left" isn't worth anything on the chart: put the amount beside it, and the 30 days before | |
| Reviews | Stars (`reviews/ReviewsScreen.tsx`) | Colour | Nothing | No | Filters the list | One and two stars in the red of lost money. Use ink; the stars say it | |
| Support | By standing, hours waited, repeated questions (`support/SupportScreen.tsx`) | Waiting against the reply time | The reply time | No | Answer it | Good; late should say "6 hours late" | |
| What Lex may do | Gains and losses (`ladder/LadderScreen.tsx`, `ladder/ShadowSummaryView.tsx`) | Yes, with words | Gains against losses | No | Move up | Fine; losses need the stripes | |
| Statement | Worth, losses, fee, left (`app/statement/page.tsx`) | Yes | The fee | Per change | Decisions | Good; losses need the stripes, and the month before is missing | |
| Billing | Verified against three times the fee (`app/billing/page.tsx`) | No | The promise | No | No | A bar with no label on it: name the end "3 × the fee, €…" | |
| History | Forecasts that came true (`trust/TrackRecord.tsx`) | Counts | Own forecasts | No | No | Fine: a rare honest chart that builds trust. Show it beside a new forecast | |
| Missing from your site | Times searched (`blindspots/BlindspotsScreen.tsx`) | No, rightly | The most searched | n/a | Yes | Fine | |
| How Lex works, Fact sheet | Days done, facts known (`mode/ModeScreen.tsx`, `profile/FactSheet.tsx`) | No, rightly | The whole | n/a | Yes | Fine: progress, not performance | |
| Weekly email | No chart (`lib/summary/compose.ts`) | | | | | I found nothing, here or in the app, that says what changed since last week | 5 |

The front page's charts (`components/marketing/StoreChart.tsx`, `Walkthrough.tsx`, `Demos.tsx`) show made-up businesses and are left out.

### What stands out

1. **The ads chart can call a losing ad "Pays back".** `lib/charts/small.ts` and `lib/charts/opportunity.ts` still use a return of 1.00 (`losing_roas_below`); `lib/ads/break-even.ts` uses the margin. With €18.64 kept of €40.00, an ad bringing €150 for €100 is praised by the chart and loses €30.
2. **There were two margins, and the ads used the flattering one.** (Settled since: `lib/ads/margin.ts` takes the costs of a sale off, and the ads chart, the leaks and the proposals all read it. Finding 1 went with it.) As it was on 27 December: The marketing plan (`lib/marketing/plan.ts` `profitOf`) takes packing, card fees and other costs per sale off first. `loadAdMargins` (`lib/ads/break-even.ts`) reads `margin_pct` from `lib/economics/unit-economics.ts`, which is price less the cost to make only, and it doesn't load the other costs at all (a lower margin the owner gave is used when there is one, for more spend only). In the example that is 65% against 46.6%: break-even at 1.54 instead of 2.15, and more spend suggested from 1.93, where the shop still loses about 10 cents on each euro. Settle this before design 3 is built.
3. **Red is used where no money is lost:** live visitors, low stars, a post few people saw.
4. **Green and red alone can't be told apart by everyone.** `--ok` and `--alarm` are almost equally dark (1.06:1), and for the commonest kind of colour blindness they come out as near neighbours (a difference of 5.6 where 8 is the usual least). Stripes, a sign and a word are therefore required, not a finishing touch.
5. **"Usual" is worked out every day and shown nowhere.** `lib/anomaly/baseline.ts` already knows each weekday's usual figure. Drawing it turns the driest chart on Home into the most useful.

## 3. The eight designs

Shared by all: one sheet (`SheetCard`), 20 px inside (14 px on a phone), in this order: the chart's name small, the meaning (20 px, 650; 17 px on a phone), one line of why, the marks, a hairline, the one link, the source line (12 px). The marks and tokens are those of Part 1. The words go into all seven language files; the lines in quotes below are the English.

The sums stay in `lib/`, pure and tested, and hand the screen a finished model with the state already chosen. Money stays whole minor units; only a bar's width is a share.

### 1. Profit per sale

Drawing: `chart-screens/01-profit-per-sale.svg`. Where: the simulator's Prices tab, first; the report, in place of "Margin by product"; Lex can show it when asked.

- **Meaning.** "You keep €18.64 of every €40.00 sale". At a loss: "You lose €3.10 on every €40.00 sale".
- **Why.** The biggest cost and its share: "Making it is the biggest cost: €14.00, or 35% of the price."
- **Marks.** The price as an outline, each cost as a pale step starting where the last one ended, what is kept as a green bar from zero. A loss is a striped red bar to the left of the zero line, with "−€3.10". Costs are not red: they are normal.
- **Compared with.** The sales that pay the monthly bills, as a dashed line on a second bar: "47 pay the bills", "you sell 60". Under the line, the missing part is striped red: "12 short".
- **Next.** "See what another price would do".
- **Too little.** No cost: "Lex knows the price, €40.00, but not what the mug set costs to make", with one Answer button and no bars. No monthly bills: the second bar is left out. Costs with no amount: they are named, and "so this may be too high" is added.
- **Phone.** The name of each step stands above its bar; the figures stay on the right.
- **Data.** Price and cost of the offer; costs per item, per order (over the items in an order) and per share of the price; monthly bills; units sold. All in `computeEconomics`. New: one function that returns the steps in order and adds up exactly to the price; the last step takes any rounding.
- **Files.** New `lib/economics/per-sale.ts` and `components/charts/PerSaleChart.tsx`; `components/simulate/PricingScreen.tsx`, `components/report/Report.tsx`.

### 2. Cash ahead

Drawing: `chart-screens/02-cash-ahead.svg`. Where: Home, first (8 weeks), and Cash flow (13).

- **Meaning.** "If sales are slow, cash falls under your €3,000 line in the week of 18 January". Clear: "Even if sales are slow, cash stays over your €3,000 line until 29 March". No line given: "goes below zero".
- **Why.** The bills of that week by name, from the forecast's own list: "€2,150 of bills fall due that week: rent €1,250 and the loan €900."
- **Marks.** The band from slow to good sales; the slow end as the thick line, because it is the one to plan for; the part under the owner's line striped red; one ring at the lowest point with "€2,400, €600 short".
- **Compared with.** The money the owner wants to keep, dashed and named "your line"; zero when none is given.
- **Next.** "Try moving a payment, or a slow month" (Cash flow's what-ifs). Clear: no link but "See the weeks".
- **Too little.** The forecast already refuses under 8 complete weeks and says what it has. Home says that in one line with the answer that is missing, not "Not enough to plan your cash yet".
- **Phone.** 8 weeks. The words at the lines' ends move under the chart in one sentence.
- **Data.** All there: `lib/cash/model.ts` (`weeks[].balance`, `due`, `line`, `start`). New: the lowest week and how far under, and the names of that week's bills on Home.
- **Files.** `components/charts/CashChart.tsx` (the red part and the ring's figure), `components/home/MoneyBand.tsx`, `components/home/money-model.ts`, `components/cash/cash-view.ts`.

### 3. Ads against break-even

Drawing: `chart-screens/03-ads-break-even.svg`. Where: the simulator and the fact sheet in place of `AdsChart`, and above any ad decision.

- **Meaning.** "Your ads earned €114 more than they cost, and one of the three is losing money". All losing: "Your ads cost €80 more than they earned".
- **Why.** "You keep 46.6% of a sale, so an ad must bring in €215 for every €100 spent before it earns anything."
- **Marks.** Every ad on one scale: money brought in for each €100 spent. Pale up to break-even, green beyond it, striped red for what is missing. On the right, what it earned or lost in money, signed, and one plain word for what to do.
- **Compared with.** Break-even from the business's own margin, one dashed line through every row, named above. An ad for one product with its own margin has its own line on its own row.
- **The word.** The same rule as the proposals, never a second one: `losesMoney` says "Pause it", `earnsMoreSpend` (1.25 times break-even) "Could take more", between them "Leave it as it is", under 14 measured days "Too early to say".
- **Next.** The waiting decision if there is one, else "Nothing to do".
- **Too little.** No margin: the bars in ink with no line and no green, "Lex can't say if these pay: it doesn't know what you keep of a sale", and the question. Under a return of 1.00 it loses at any margin, and that is still said. Two margins on record: the careful one, as the proposals do.
- **Phone.** Name and result on one line, the bar under them, spent and back under that.
- **Data.** `campaignWindows` (spend and value, 14 days) and `loadAdMargins`. Earned is value × margin less spend, in whole cents, with the parts adding up to the total. **First settle finding 2:** `loadAdMargins` must take the costs per sale off, as the plan does.
- **Files.** `lib/charts/small.ts` (`buildAdsChart` takes the margins), `lib/charts/opportunity.ts` (`losing`), `lib/charts/load.ts`, `lib/ads/break-even.ts`, `components/charts/SmallCharts.tsx`.

### 4. The marketing plan's four weeks

Drawing: `chart-screens/04-marketing-plan-weeks.svg`. Where: the plan's page (`/plan`), in place of the four lines of text; Home while a plan runs.

- **Meaning.** "Day 10 of 28: 4 of 12 pieces are out, and the ad has 3 of the 5 orders it needs". Before it starts: "12 pieces in four weeks, and one test, read on 18 January". After the test: "Keep the ad: it brought 6 orders, and 5 paid for it".
- **Why.** What is late, or that nothing is; and that the test isn't judged before its day.
- **Marks.** Four weeks, one square a piece: solid when out, outline when planned. A late one is an outline with "late" written under it, not red. "Today" and "results read" as two thin marks. Below, one bar for the test: orders so far in ink, never green or red before the day, with the two lines set beforehand.
- **Compared with.** The plan's own lines: "under 3: stop", "3 or 4: change", "5 or more: keep".
- **Next.** The next piece waiting for a yes: "Read today's piece before it goes out". Nothing goes out by itself; each piece keeps its own yes.
- **Too little.** Draft plan: the squares are all outlines and the link is Approve. No connection counts orders: the bar is left out and the plan says "On 18 January Lex will ask you how many orders came". No test: only the weeks.
- **Phone.** Same row of four, short dates; the lines read "stop under 3", "change", "keep from 5".
- **Data.** `from`, `to`, `jobs` and `test` of the plan; `content_items` with `scheduled_for`, `status` and `published_at` inside the four weeks (needs M-2, so a piece knows its plan); `ad_purchases.daily` and `ad_spend.daily` from the first day to yesterday. New: a count so far beside `measuredResult`, which today answers only when every day is in. If ads ran before the test, the count isn't this ad's alone: leave the bar out.
- **Files.** `components/marketing-plan/PlanView.tsx` (`Weeks`), `components/marketing-plan/view.ts`, `lib/marketing/result.ts`, `lib/marketing/plan-service.ts`, `app/marketing-plan.css`.

### 5. What changed since last week

Drawing: `chart-screens/05-what-changed-this-week.svg`. Where: Home, from every Monday (it has no such chart today); the weekly email as text and a table, since many mail programs drop drawings.

- **Meaning.** "Sales are up €260, because 300 more people visited your shop". Both weeks usual: "An ordinary week: €2,180", and nothing is coloured.
- **Why.** The part that worked against it: "A smaller share of them bought, which took €320 off the gain."
- **Marks.** From the week before to last week in steps: pale bar, green steps for what added, striped red for what took away, last week in ink. A tint behind them is a usual week.
- **Compared with.** The week before, and a usual week: the middle half of the last 13 full weeks, the same rule as the cash forecast.
- **The sum.** Sales = visits × share who bought × average order. Each part is changed in that order with the others as they stand; the last takes the rounding, so the parts add up to the cent. The order is written behind "Why", since another order would split it a little differently. "Because" is used only when the biggest part goes the same way as the change and is at least half of it; otherwise "mostly", or the parts alone. It says which part moved, never why people came.
- **Next.** By the biggest part that took away: fewer bought, "See where visitors leave before buying"; fewer visits, the marketing plan; smaller orders, what sells together.
- **Too little.** No visits measured: two parts, orders and their average. A booking business: bookings held and their average price. Either week with a day missing: "Last week has 5 of 7 days so far", no parts. Under 8 full weeks: no tint, and the source line says so.
- **Phone.** Each part's name above its bar.
- **Data.** `revenue.daily` and `orders.daily` from one source, `sessions.daily` from Google Analytics; full weeks from Monday to Sunday. Visits and orders come from two counters, so the share that bought is close, not exact: said behind "Why".
- **Files.** New `lib/charts/week-change.ts` and `components/charts/WeekChange.tsx`; `lib/charts/load.ts`, `components/home/HomeScreen.tsx`, `components/home/home-layout.ts`, `lib/summary/compose.ts`.

### 6. Sales against a usual day

Drawing: `chart-screens/06-sales-against-usual.svg`. Where: Home's "Your sales" in place of the bare line; the sheet behind each signal on Watching.

- **Meaning.** "Sales are back to normal after two quiet days". Ordinary: "Sales are as usual: €2,180 in the last 7 days". Under way: "Sales have been under usual for 3 days".
- **Why.** The days and the sum missed: "Tuesday 12 and Wednesday 13 January brought in €242 less than usual." A public holiday is named when it was one.
- **Marks.** The line in ink over a tint of what is usual for each weekday. Only where two or more days in a row fall outside is it marked: striped red under the band with a ring a day. Above the band: a solid green ring and "+€180 over usual".
- **Compared with.** The app's own rule in `lib/anomaly/baseline.ts`: the 28 days before, each weekday against its own, two days in a row before it counts. The band's edges are that rule's edges, so the picture and the alert can't disagree.
- **Next.** "See what Lex noticed on those two days", or "Nothing to do".
- **Too little.** Under 14 days there is no "usual": the line alone with "Lex will know what is usual for you from 4 January". No red, no green.
- **Phone.** 14 days, the same marks.
- **Data.** The daily series and `computeBaseline` for each day drawn. New: expected, low and high for each point, sent with the points.
- **Files.** `components/charts/Viz.tsx` (`Trend` takes a band and marked days), `lib/charts/load.ts`, `lib/charts/model.ts`, `components/home/HomeScreen.tsx`, `components/watch/WatchScreen.tsx`.

### 7. Where money slips away

Drawing: `chart-screens/07-where-money-slips.svg`. Where: Home, open instead of folded, and the first card of "See charts".

- **Meaning.** "About €490 to €730 a month is slipping away, mostly no-shows".
- **Why.** What changed: "No-shows cost less than in the 90 days before. They are still the biggest."
- **Marks.** One row a leak, biggest first, five at most. Striped red to the least it can be, a dashed outline to the most. The figure as a range in words.
- **Compared with.** The 90 days before, a dashed tick on each row at that time's upper end, named on the first: "was €520". Upper end against upper end.
- **Next.** The biggest leak that something can be done about.
- **Too little.** A leak with no figure isn't a row; one line under the chart says what would fill it. Nothing slipping: "Nothing measured is slipping away", with what was looked at. Stock is money tied up, not lost: a line of text, no red bar.
- **Phone.** The name and the figure above the bar, the count under it.
- **Data.** `lib/charts/opportunity.ts` for this window; new: the same function run for the 90 days before, only when both windows are measured. Ads that lose money by the rule of design 3.
- **Files.** `lib/charts/opportunity.ts`, `lib/charts/load.ts`, `components/home/HomeScreen.tsx`, `components/charts/Viz.tsx` (`HBars`: a range's outline and a tick).

### 8. The goal against its path

Drawing: `chart-screens/08-goal-against-path.svg`. Where: Goals, in place of `GoalLine`.

- **Meaning.** "On track: €9,908 a month now, €9,890 expected by today". The first words come from the weekly check's own verdict. Within 5% of the path is "on track", never "ahead" or "behind".
- **Why.** What is left: "There is €892 a month still to go in 13 weeks."
- **Marks.** Each week's average a day as a line; the straight path from the start to the goal, dashed; green tint where the line is above the path, stripes where it is under. For a goal that should fall, such as costs, the two swap.
- **Compared with.** The path at today, not only the end.
- **Next.** The waiting suggestion for this goal, else "See what is moving your sales" (design 5).
- **Too little.** Under two measured weeks: the start, the goal and "Lex starts judging this goal on 26 December". Not measurable: the three figures and what to connect.
- **Phone.** The same; the scale's lowest figure is given in the source line, because a line may start above zero and must say so.
- **Data.** All in `lib/care/charts.ts`: `weekly`, `baseline_per_30d`, `target_per_30d`, `path_now_per_30d`, `set_on`, `deadline`. The month's figure is the last 28 days scaled to 30.
- **Files.** `components/care/GoalLine.tsx`, `components/care/ProgressScreen.tsx`; remove `components/care/CandleChart.tsx`.

## 4. The order to build them

1. Settle the margin (finding 2), then design 3. A chart that praises a losing ad costs an owner money today.
2. Design 6: the sums exist, and it is on Home.
3. Designs 2 and 1: most of the parts exist.
4. Design 5, then its email.
5. Design 7, then 8, then 4 once pieces know their plan (M-2).
6. The small ones from Part 2: red off live visitors, stars and posts; stripes on every loss; the evidence ring into a sentence.

Checks for each: a test for every state named above; the title and the marks from one model; read it in grey; at 375 px and 1,440 px with the longest language (German or Hungarian); every pair of labels at least 4 px apart; a stranger says what it means after five seconds. That last one needs a person and has not been done: these designs follow research, not a test with owners.

## 5. Sources

How read: **text** is the paper's own words, read in full or in the parts used; **page** is the page opened through a reading tool that answers questions about it; **result** is only seen in a search result.

| | What it says, in short | Address | Date | How read |
|---|---|---|---|---|
| S1 | People took a chart's main message from its title, even when two titles pointed opposite ways on one chart, and most still thought the chart neutral (Kong, Liu, Karahalios, CHI 2018) | https://mail.zcliu.cs.umd.edu/vistitles/CHI18-VisTitles.pdf | April 2018 | text |
| S2 | 37 people on what makes them trust a chart: being clear came first (31 of 37), then openness about data and source; looks mattered to about 3 in 10, seldom most (McKinley, Pandey, Ottley, CHI 2025) | https://arxiv.org/html/2503.10892 | 13 March 2025 | page |
| S3 | Titles that lead with the main trend, active, 15 words or fewer; the source right after the chart (UK statistics office) | https://service-manual.ons.gov.uk/data-visualisation/guidance/chart-text | no date | page |
| S4 | Colour must not be the only way a thing is told; add text, shape or pattern | https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html | 16 November 2026 | page |
| S5 | Length and position are read best, area and angle poorly; linear bars instead of dials; colour as a second cue; about 8% of men have some colour blindness (Nielsen Norman Group) | https://www.nngroup.com/articles/dashboards-preattentive/ | 18 June 2017 | page |
| S6 | The app's green and red measured on its paper: 8.2:1 and 8.6:1 against the paper, 1.06:1 against each other, 5.6 apart for red-green colour blindness | worked out here from `app/sheet.css` | 27 December 2026 | own sum |
| S7 | Never break a bar's axis; a line's may be, if said; label directly, avoid legends; few light grid lines (UK Government Analysis Function) | https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-charts | 19 May 2022 | page |
| S8 | Showing how uncertain a forecast is improved decisions and raised trust, in tests with weather forecasts, not business ones (Joslyn, LeClerc) | https://www.apa.org/pubs/journals/features/xap-18-1-126.pdf | 2012 | text (summary) |
| S9 | QuickBooks draws what happened solid and what is forecast striped or dashed, lets the owner set an amount not to go under, and says why each forecast item was proposed | https://quickbooks.intuit.com/learn-support/en-us/help-article/budget-forecast-reports/use-cash-flow-planner-quickbooks-online/L2l59mIqe_US_en_US | no date | page |
| S9b | Xero shows money in, money out and the projected balance at the end, built from bills and invoices due | https://www.xero.com/us/accounting-software/analytics/cash-flow/ | no date | page |
| S10 | Stripe says on its own help page that the home charts are estimates and names the exact report; a comparison period can be chosen | https://support.stripe.com/questions/dashboard-home-charts-overview | no date | page |
| S11 | Plain bars with colour and an ordinary typeface were judged most believable; hand-drawn lettering and cartoon bars least (Song, Cho, Xiong Bearfield, Stasko) | https://faculty.cc.gatech.edu/~john.stasko/papers/vis25-credibility.pdf | 2025, from the file's name | text |
| S12 | Lines and shapes needed to read a chart need 3:1 against what is beside them, unless the figure is given as text | https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html | 16 November 2026 | page |
| S13 | Little gain in accuracy above 80 px of height; grid lines at least 8 px apart (Heer, Bostock, CHI 2010) | https://homes.cs.washington.edu/~jheer/files/2010-MTurk-CHI.pdf | 2010 | text |

Also looked at: Shopify shows each figure's change against a period the owner picks (https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports/overview-dashboard/using-the-overview-dashboard, no date, page) and compares with similar shops only inside charts (https://changelog.shopify.com/posts/use-benchmarks-to-compare-performance-against-shops-like-yours, 27 April 2023, page). That it uses the median and the middle half of similar shops was only seen in a search result. Robinhood has a setting for colours that red-green colour-blind people can tell apart (https://robinhood.com/support/articles/accessibility-options, no date, page). TradingView's baseline chart colours above and below a line, halfway up unless changed (https://www.tradingview.com/support/solutions/43000690232, no date, page). Stripe built its colours so that any two steps far enough apart are readable (https://stripe.com/blog/accessible-color-systems, 15 October 2019, page). Monzo shows spending against a target for the month (https://monzo.com/blog/targets-in-trends, 15 December 2022, page).

Not found: a page by a business product on how it explains why sales moved; Shopify's own chart guidelines, whose address now leads elsewhere. Designs 5 and 7 therefore rest on the sums and the rules, not on somebody's example.

## 6. The detailed designs (28 December 2026)

Drawings: `chart-screens/detailed/01` to `08`, the same eight subjects and the same example shop. `chart-screens/detailed/draw.mjs` draws them: every mark is worked out from the example data by the sum the app would use, so it is also the builder's reference.

### What the look is made of

An economics book looks the way it does because it draws a whole situation at once: every price, not only today's; every week that could come, not one guess. ScaleX has the figures for that. So the look comes from real layers, never from decoration.

1. **The sentence stays.** One short title with the figure in it, no paragraph under it. An owner who reads only that has the answer in five seconds. Everything below is for looking closer.
2. **Every line is a sum.** A curve, ray or band is drawn only when the app can work it out from this business's figures. In tests, charts added for show did not make a claim more believed [S14], and people trusted the data in a simple chart a little more than in a complex one, because it was clearer to them (5.72 against 5.33) [S15]. So the detail has to be true and the title has to be plain; the look alone earns nothing.
3. **One loud thing.** One thick ink line or one dot carries the title. The rest is hairline or tint, in `--ok`, `--rule` and `--sheet-ink-2`.
4. **Two or three panels that share an axis,** marked a, b, c: the picture, then what lies behind it. Never two scales in one panel.
5. **Fields have words on them:** "earns more", "loses money", "a usual week". The owner reads the ground, not the axis.
6. **Colour as in rule 5:** green is money kept, red is striped, signed and said. A field may carry pale stripes; only the loss itself carries full ones.
7. **"How to read this" sits under every chart,** closed at first. It opens in place: four lines at most, each beside a small copy of the mark it explains. In a study of 596 people such a guide helped with the unfamiliar kind of chart and made no clear difference with familiar ones [S16], so each line explains a mark the owner has not met.
8. **Little data, simple chart.** Under the figures named below, the Part 3 design is shown. A detailed chart is never drawn from too little.
9. **On a phone** the first panel stays whole, the side panels go, and the lower one stays only where it explains the first.

Rule 12's "few lines" now means few loud lines. The other rules of Part 1 hold.

### The eight

| | Drawing | The form, and where it is known from | What is new to work out | Falls back to Part 3 when |
|---|---|---|---|---|
| 1 | Profit per sale | Curves of equal profit over price and sales, from microeconomics [S17]; beside them, where one sale goes | `price = (cost per sale + (profit + bills) / sales) / (1 - card fee)` for each curve. Today and the tried price sit on one curve | No monthly bills or no sales count: panel a alone |
| 2 | Cash ahead | A fan of possible paths, as central banks draw inflation [S18]; where they end; the bills | 500 runs, each week's sales taken at random from the business's own last 13. The random start is fixed per business and day, so the picture holds still. The slow line and the title stay those of `lib/cash/model.ts` | Under 13 full weeks. With a year of history the runs must follow the season as the forecast does; until that is built, the plain range |
| 3 | Ads against break-even | The 45-degree diagram: what the sales left against what the ad cost, each ad as a path of 14 days; beside it, earned so far | Running sums of `ad_spend.campaign.daily` and `ad_purchase_value.campaign.daily` times the margin. The upright from the dashed line is the money earned or lost, to the cent. Words from `adCall` | No margin known; more than five ads (then the three that matter and "and 4 more") |
| 4 | Marketing plan | Stairs against lines set beforehand, as trials are followed; the posts above, the money below, on one row of days | Orders and spend added up by day; `orders × kept per sale` | No connection counts orders: the posts alone. Ads ran before the test: the same |
| 5 | What changed | Curves of equal sales over visits and sales per visit; the change as a route with three legs | Nothing: `weekChange` has the parts. Sales are exactly visits × sales per visit, so each leg ends on its own running total | No visits measured |
| 6 | Sales against usual | A control chart: the band in three depths, how unusual each day was, this week by weekday | `evaluateDay` has it all: expected, `scale`, `deviation`. The three depths are 1, 2 and 3 times `scale`; the outer edge is the alert's own line | Under 14 days |
| 7 | Where money slips | A forest plot, as medical reviews use [S19]: a range per leak, the 90 days before under it, the total as a diamond | The function run on the 90 days before; counts by week. The total's ends are the sums of the leaks' ends | The 90 days before not measured: no grey line |
| 8 | The goal | The path in a fan of growth rates, over the ground where the app says "on track"; over or under it by week | The edge from `lib/care/progress.ts`: behind only when progress is under 70% of what is due **and** the gap is at least 5% of the start. (Part 3 said "within 5%"; this is the exact rule. The app has no "ahead", so none is drawn) | Under two measured weeks |

Titles, links, source lines and the guide's words are in the drawings and in `draw.mjs` (`title`, `next`, `source`, `guide`), ready for the seven language files. The grown words must fit German and Hungarian: a field's word moves to the guide when it doesn't.

What the example cannot settle: the 500 runs take each week on its own, so a bad spell that lasts is rarer in them than in life. That is why the thick slow line, where every week is slow, stays the one to plan for.

### The nine boards on the design canvas

A second set, `chart-screens/advanced/` ("Cash ahead", "Profit map", "Best price" and six more), was drawn on the same day for the owner to judge the look. Where a board and a drawing here show the same subject, build the one the owner picks, with the sums above. Checked against what ScaleX can work out:

| Board | Can ScaleX work it out? |
|---|---|
| Cash ahead | Yes, once its runs come from the shop's own weeks; the board makes them from an assumed bell curve. "A 30% chance" must be counted in those runs, and the title must agree with the forecast on Cash flow |
| Profit map | Yes. The twelve-month path needs past prices and monthly units of the item |
| Best price | **Only for a shop that has sold at several prices.** Today `lib/simulate/pricing-bands.ts` holds an assumed reaction, never a measured one. Without at least four prices with a full month each, show drawing 1, which needs no guess about buyers. Even with them it is "about €…, worth a test", because season and ads move sales too |
| Ad spend | **Only when daily spend has really varied.** With a steady budget the curve is a guess. Needs a rule for the least spread and days, and a range for "best", before it is built |
| Sales, taken apart | Yes, from about 26 weeks; under that, drawing 6 |
| When customers buy | Yes: hourly sales and orders are read (`lib/connectors/hourly.ts`) |
| Two ads, one winner | Yes, from orders and spend. Say "93% sure" only with the number of orders beside it |
| Where your money goes | Yes, when the bank statement or the costs cover the month; what is missing is named |
| Bought together | Yes: `lib/bundles/pairs.ts` |

### Where they go

- **Dashboards:** Home keeps two (cash ahead and sales against usual). The rest stand on the screen where the decision is made: prices, ads, plan, goals, leaks.
- **Lex:** when an answer rests on one of these, Lex shows that chart under the sentence, the same component with the same title. Asked "how do I read this?", Lex opens the guide; it does not write its own.
- **The guide as a page:** one help page lists each chart once with its guide open, on the example shop, marked "example".

### Files

New: `lib/charts/detail/` with one pure, tested file a chart (`price-map.ts`, `cash-runs.ts`, `ad-paths.ts`, `test-steps.ts`, `week-route.ts`, `day-band.ts`, `leak-ranges.ts`, `goal-ground.ts`); `components/charts/detail/` with one component each and a shared `Plot.tsx` (axes, field, hatch, words with a halo); `components/charts/HowToRead.tsx`. `Told.tsx` takes the guide as a prop. Order: 6 and 5 (the sums exist), 3, 1, 8, 2, 7, 4.

Checks, besides those of Part 4: each curve's test takes two points on it and gets the same profit or sales; the runs give the same picture twice for the same day; in grey the loss is still found; a screen reader gets the title, then the hidden table, never the hairlines; a stranger answers "good or bad, and what now?" in five seconds with the guide closed. That last one needs people and has not been done.

### Sources for this part

| | What it says, in short | Address | Date | How read |
|---|---|---|---|---|
| S14 | A 2014 finding that a needless chart makes a claim more believed was tried again and did not hold; one failed repeat is on record (Dragicevic, Jansen) | https://forrt.org/flora-replication-atlas/doi/10.1177/0963662514549688/ | repeat of 2018 | page for the outcome; that text with a chart was no more persuasive in four tries is from a search result |
| S15 | Trust in the data fell from 5.72 for simple charts to 5.43 and 5.33 for middling and complex ones; people trusted what they found clear. With bar charts, trust in the chart itself did not change (Elhamdadi and others) | https://arxiv.org/pdf/2309.16915 | 29 September 2023 | text |
| S16 | A step-by-step guide made no clear difference for most chart kinds and helped with the least familiar one; 596 people (Stoiber and others) | https://repositum.tuwien.at/handle/20.500.12708/192830 | December 2022 | page |
| S17 | The equal-profit curve, taught by naming a few points on one curve and then the line where profit is zero (CORE Econ, unit 7) | https://books.core-econ.org/the-economy/microeconomics/07-firm-and-customers-02-breakfast-cereal.html | no date | page |
| S18 | How the fan chart is read: the deeper the colour, the likelier; wider bands further ahead; one in ten outcomes lies outside (Bank of England) | https://www.bankofengland.co.uk/-/media/boe/files/quarterly-bulletin/1998/the-inflation-report-projections-understanding-the-fan-chart | 1998 | text |
| S19 | A block and a line for each study, a diamond for all of them together (Cochrane Handbook, chapter 10) | https://www.cochrane.org/handbook/current/chapter-10 | November 2026 | page |
| S20 | Colour only what is out of the ordinary and leave usual ups and downs grey, so nobody has to know the rules (NHS England, Making Data Count) | https://www.england.nhs.uk/wp-content/uploads/2019/12/making-data-count-strengthening-your-decisions.pdf | 2019, from the address | text |

Also seen, in a search result only: a 2026 study of 759 people found no clear link between how complex a chart is and trust in its data. Bloomberg's own page on how its designers handle complexity refused to open, and nothing by TradingView on this was found.
