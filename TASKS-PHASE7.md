# TASKS — Phase 7: ScaleX v1 (the owner's build spec)

**Opened 2026-11-10 by the owner.** The spec of record is
`specs/syb-v1-build-spec.pdf` — sections 1–13, built in its §12 phase order,
each phase's gate passing before the next starts. Decisions taken against
it, including the owner's answers D18–D21, live in `specs/architecture-v2.md`.

The spec's seven hard rules (§12.2), its six invariants (§2) and §12.1's
global definition of done are this phase's non-negotiables. CLAUDE.md's
rules 1–8 and every earlier phase's rules still hold, except rule 12 at
station 4 (D21). Nothing in the existing feature list is deleted (§1).

Sessions A and B (2026-11-10, commit 41c03a3) built the first cut of the
centre against section 2 alone. The phases below rework it to the full
spec where it differs, and build the rest.

---

## Phase 0 — Foundations (§11.1, §6.1, §9)

- [x] **P7-30** Connector contract over the existing providers: authorize,
      health, pull → normalised events, push (execution side), capabilities,
      cost_model
- [x] **P7-31** The figure provenance object: value, currency, source
      (measured, stated, derived, peer, official), source_detail, captured_at,
      grade A–D by provenance, depends_on; a derived figure takes its
      inputs' lowest grade, and C at best when it models
- [x] **P7-32** ComplianceGate as a rules engine over a per-country matrix
      table, editable without a deploy, every change audit-logged

**Gate:** a Stripe connector and a bank-statement parser both produce
normalised events with grades attached. — **Passed 2026-11-10**
(`lib/connectors/contract.test.ts`, "PHASE 0 GATE"). Built: `lib/core/grade.ts`
(provenanceGrade, sourceGrade), `lib/figures/figure.ts` and the `figures`
table whose trigger refuses a laundered grade, `lib/connectors/contract.ts`,
`lib/compliance/matrix.ts` with the audit-logged matrix, the rules engine in
`lib/compliance/gate.ts`, and the matrix editor on /ops. Decisions D22–D26.

## Phase 1 — Proof Ledger (§3)

- [x] **P7-33** `measurement_plan` with §3.2's fields, immutable once opened
      (edits refused and logged as tamper events; window_end can't move)
- [x] **P7-34** `ledger_entry` with verdicts, observed range, net, forecast
      error; append-only by trigger; corrections name the original
- [x] **P7-35** SHA-256 hash chain, a verify endpoint that finds the first
      break, the daily chain head published to an append-only store
- [x] **P7-36** `MeasurementRequiredError`: no plan, no run
- [x] **P7-37** The headline counter (§3.4): losses in, inconclusive and
      unmeasurable shown apart as "not yet proven", ScaleX's fee as its own line
- [x] **P7-38** Calibration score: median absolute forecast error over the
      trailing 20 closed plans, per business and globally

**Gate:** the database refuses a ledger update; verify catches one altered
byte; a seeded loss shows as negative in the counter. — **Passed 2026-11-10**
(`lib/ledger/proof.test.ts`, "PHASE 1 GATE"). Built: `measurement_plans`
(immutable; edits become tamper events) and `ledger_entries` (append-only,
SHA-256 chained, forks refused) in migrations 0102–0103; `lib/ledger/plans.ts`
(designs as data, MeasurementRequiredError), `close.ts` (verdicts,
corrections), `chain.ts` (verify, daily head), `counter.ts` (§3.4 counter,
§3.6 calibration); the engine opens a plan from each proposal's scenario;
`GET /api/ledger/verify` and the daily `cron/ledger-head`. Decisions D27–D33.
Still to come with later phases: the dashboard's counter and calibration on
screen (Phase 3's monthly statement and §3.6's pricing page), and measurers
that score each capability (each lands with its holdout).

## Phase 2 — Trust Ladder (§4)

- [x] **P7-40** Stations 1–4 as §4.1; new businesses at station 2 for 30 days
      (§4.2), the five live businesses at 3 (D18)
- [x] **P7-41** Promotion rules (§4.3), enforced in the API; no global switch
- [x] **P7-42** Station-4 caps (§4.4), per business per capability, enforced
      server-side; purchase orders capped at 3
- [x] **P7-43** Auto-demotion after two consecutive losses, with the owner told
- [x] **P7-44** Standing rules as {scope, condition, action, expiry}, 90-day default
- [x] **P7-45** The ladder screen (§4.6) and the day-30 shadow summary (§4.2)
- [x] **P7-46** Tier ceilings (§8.6), unenforced while payments are unarmed (D19)

**Gate:** no external call around the ladder; stop under one second;
day-30 summary renders, zero gains included. — **Passed 2026-11-10**
(`lib/ladder/v1-ladder.test.ts`, `lib/ladder/share-render.test.ts`,
`lib/execution/station4.test.ts`). Built: the 30-day shadow default for new
businesses, the §4.3 promotion rules with the two-step 3 → 4, station-4 caps
enforced in the engine from the stored row, typed standing rules with expiry,
auto-demotion with owner notices, connector-failure demotion (§11.2), segment
and tier ceilings, the /ladder screen and the shareable /shadow summary.
Decisions D34–D38, D49–D51.

## Phase 3 — Diagnosis rebuild (§6)

- [x] **P7-50** Grades on every figure in every view; no euro headline below B
      (report headline and leak figures gated on the Diagnosis Grade; a bank
      statement's money in counts, D52)
- [x] **P7-51** Priced gaps: unlock value, method, effort; top three = week one
- [x] **P7-52** Leak register with lifecycle; fixed-and-verified needs a gain entry
- [x] **P7-53** Monthly re-diagnosis as a diff; monthly ledger statement
      (/statement; re-diagnosis on the weekly beat, D53)
- [x] **P7-54** 8-minute first interview; questions a connector answers suppressed

**Gate:** no euro headline at grade C or D in any locale; re-diagnosis diffs.
**Passed 2026-11-12** (lib/diagnosis/v1-diagnosis.test.ts). Decisions D52–D55.

## Phase 4 — Peer Benchmark Network (§5)

- [x] **P7-60** Cohorts: NACE 4→3→2, country→region, revenue band, month;
      widening recorded and said in words
- [x] **P7-61** Floor in the query layer (k ≥ 7, ≤ 25%); extraction-attack test
- [x] **P7-62** Measured values only; p25/p50/p75 + the owner's percentile
- [x] **P7-63** Contribution on by default, one-tap opt-out, out within 24 hours
- [x] **P7-64** Eurostat labelled with its vintage, never blended
      (live panel above the Eurostat sheets on /benchmarks; DPA notes for counsel)

**Gate:** a cohort of 6 returns nothing through every path; the extraction
attack can't isolate a business.
**Passed 2026-11-12** (lib/peers/cohort.test.ts). Decisions D56–D61.

## Phase 5 — Entry funnel and pricing (§8)

- [x] **P7-70** One-number entry: 6 questions, no account, result in < 10 s
- [x] **P7-71** Tiers Watch / Act / Autonomous, extra business, annual −20%
- [x] **P7-72** €49 diagnosis credited against month 1 on the first invoice
- [x] **P7-73** Stripe subscription lifecycle, dunning, cancellation flow
      (built and tested against a stand-in Stripe; armed when the keys exist)
- [x] **P7-74** The quarterly guarantee job, from the ledger alone

**Gate:** free entry < 10 s with no account; the guarantee computes from the
ledger alone.
**Passed 2026-11-12** (lib/entry/one-number.test.ts, lib/billing/guarantee-run.test.ts,
lib/billing/lifecycle.test.ts). Decisions D62–D68.

## Phase 6 — Partner Console (§7)

- [x] **P7-80** Firm, firm member, mandate, rollup — access only via an
      active mandate, enforced at the data layer
- [x] **P7-81** Book view sorted by leak size; white-label; commentary blocks
- [x] **P7-82** Bulk onboarding of 40 clients (the import, the emails and the
      grant are built and tested; the 30-minute run is a timed test with a person, D74)

**Gate:** no partner access without an active mandate; 40 clients < 30 min.
**Passed 2026-11-12** for the mandate (lib/partners/partners.test.ts); the
40-client timing waits on a person's timed run. Decisions D69–D74.

## Phase 7 — Growth engine (§10)

- [x] **P7-90** Evidence-cited briefs (no evidence, no generation)
- [x] **P7-91** Asset library with rights records; identity release before a
      real person renders
- [x] **P7-92** Brand voice profile as editable words; first three pieces
      always approved
- [x] **P7-93** `labelling_record` per asset; no publish without one

**Gate:** a brief without evidence fails; nothing publishes unlabelled.
**Passed 2026-11-12** (lib/growth/growth.test.ts). Decisions D75–D81. A Drive
folder connection for the library waits for a Drive connector.

## Phase 8 — Compliance completion (§9)

- [x] **P7-95** Country matrix with legal sign-off dates; Article 50 marking
      (ContentLabeller: manifests on every labelling record, the AI mark on email, D84)
- [x] **P7-96** Phone: consent gate, the no-record path, outbound dark (D82, D83)

**Gate:** a blocked country can't execute at any station; a refused consent
yields a completed call with no audio or transcript.
**Passed 2026-11-12** (lib/compliance/gate.test.ts, lib/phone/line.test.ts,
lib/compliance/phase8.test.ts). Decisions D82–D87. Counsel's sign-off per
launch market remains the owner's.

## Accuracy before launch (owner, 2026-11-17: "ok build it")

- [x] **P7-97** Score pre/post plans: difference in differences against the
      same weeks a year earlier, honest interval, refusals said in words (D89;
      lib/ledger/revenue-measure.ts, registered for every real capability)
- [x] **P7-98** Precision beside every served peer comparison: rough guide
      below 20 businesses or after a wide widening, reasons named (D90)

**Gate:** a seasonal rise shared with last year is never a verified gain; a
plan overlapping another action, or with no year of history, is never
scored; a cohort of seven reads as a rough guide in every locale.
**Passed 2026-11-17** (lib/ledger/revenue-measure.test.ts,
lib/peers/precision.test.ts). Decisions D89–D90. Holdouts (the only route to
grade A) remain unbuilt.

---

## Multi-market foundations + NAV (the owner's spec §14–§15, 2026-11-10)

Additive and corrective; nothing removed. Placed in Phase 0's order (A and E
first, the ledger being append-only). Decisions D39–D48.

- [x] **MM-A1** Money as a type: exact `scaleMoney`, `perUnit`, `scaleMinor`,
      `ratioBp`; `multiply` exact on the factor's written decimal; display
      through `presentMoney` — no float on any money path (source-scanned)
- [x] **MM-A2** The seeded `currencies` table (HUF whole forints, Stripe's
      divisible-by-100 asserted at the billing boundary)
- [x] **MM-A3** ECB daily rates, stored once per day, conversions carrying
      rate + date + source and reproducing from them; the fx-rates cron
- [x] **MM-A4** The ledger's internal `reporting_eur` (never owner- or
      partner-facing, scanned); the clean rebuild (D40)
- [x] **MM-A5** The guarantee in the billing currency; a test fails if a
      conversion is touched
- [x] **MM-A7** A two-currency cohort fails loudly
- [x] **MM-B** Price book as data (HU rows seeded off), locked subscription
      prices, VAT mismatch review, reviewed annual changes, quota gate and
      the startup check; usage per business per month and cost by tier and
      capability
- [x] **MM-C** Segments by form then staff; micro_sole capped at station 2
      through every path and at Watch; segment as a cohort dimension
- [x] **MM-D** The cold-start benchmark ladder with origin labels in seven
      languages; the seeded-launch rule; case studies by mechanism
- [x] **MM-E** NAV Online Számla, read-only: three query operations only
      (source-scanned), SHA-512/SHA3-512 signing, per-business keys, log
      redaction, connect-validate-name, both sides normalised (B), own
      runner, Hungarian degradation, one-tap revocation, the guide with its
      screenshot gate
- [x] **MM-E2** Partner bulk NAV setup — lands with the Partner Console (Phase 6)
      (/partner/nav: each client under its own manage_connectors mandate, D88)
- [x] **MM-B2** Wire the hard quota cap into video generation and the LLM path
- [x] **MM-A9** The LLM cost meter onto stored ECB rates (D48)
- [ ] **Owner** NAV registration answer from counsel; NAV guide screenshots;
      confirm quotas and HU prices; counsel's HU matrix sign-off; NAV DPIA/DPA

## The test-store exemption (owner, 2026-11-30: "Yes, build it")

The team's own dropshipping test (TASKS-PHASE3.md, "The gate, amended again") runs
three to four weeks on new, unregistered stores. Two ladder rules would have held
every real action back for the whole test: the 30-day shadow (the v1 spec §4.2) and
the sole-trader ceiling at station 2 (the multi-market spec §C). Asked "Should I
build the test-store exemption now?", the owner answered "Yes, build it". This is
the same recorded kind of override as P0-86 and the phase openings; nobody should
later mistake it for the shadow period having run.

- [x] **TS-1** A business an operator marks on /ops (sign-in email, the operator's
      name, a reason) skips the 30-day shadow and the segment ceiling
      (`lib/ladder/test-store.ts`, migration 0133, D100). It sits at station 3:
      every action still waits for its recorded yes (rule 12).
- [x] **TS-2** Nothing else is loosened, each held by a test: a raise still needs
      the ledger's evidence, an unmarked sole trader stays in shadow, removing the
      mark returns the store to shadow, and a wrong OPS_KEY answers like a missing
      route. The tier's ceiling, the stop, the watching block, ComplianceGate,
      `SESSION_D_REAL_WRITES` and each write consent are untouched.
- [x] **TS-3** (owner, 2026-12-10: "this is me my test acc so it gotta be free
      mate") A marked test store opens its diagnosis report without the payment
      step (`app/api/report/route.ts`, logged as `report_gate_test_store`, D106).
      Only the payment step is skipped: the report is the same Opus report, under
      the same cost guard, and an unmarked business still pays.
- [x] **TS-4** (owner, 2026-12-12: "Yes, build it", then "yeah skip the watch")
      A marked test store skips the 4 to 8 week watch. Its paid run (28 December to
      24 January) fell wholly inside the watch, so ScaleX could have proposed and
      posted nothing during the test. `modeInForce` (`lib/mode/service.ts`) and
      `careState` are the two places that say whether the watch applies, and every
      block and screen asks one of them. The stored decision isn't changed, so
      removing the mark brings the rest of the watch back. This replaces "the
      watching block" in TS-2's list; every action still needs its yes (D107).
- [ ] **Owner** After the test, remove the mark on /ops for each store.

The same day the owner set the social cadence ("vids gotta get posted and tracked
every 2 days"): a social channel's calendar slots are every second day from the
plan's first Monday, where they were Monday, Wednesday and Friday
(`lib/content/plan.ts` CADENCE `every_days`; the simulator counts 3.5 a week).

## Hook patterns and the winner rule (owner, 2026-11-30: "now build the hook patterns and winner rule into the briefs")

From the research of 2026-11-30 on short-video reach, cut to what ScaleX can measure.

- [x] **HW-1** Every hook a creative brief writes names one opening pattern from a
      closed list (`lib/content/hooks.ts`: problem, result first, contrarian, POV,
      silent demo), and a brief's hooks use different ones. The prompt also asks
      that the first shot show the product or the problem within 2 seconds.
      Checked in code (`checkBrief`), like every other brief rule. D101.
- [x] **HW-2** The winner rule (`lib/content/winners.ts`): each published video
      against the business's own earlier videos at the same age (day 2, then
      day 7), on reach (views on Facebook) and interactions per person reached.
      Winner: both in the top quarter. Rework the body or the hook: one of them.
      Drop: both below the median at day 7. Six earlier videos measured at that
      age before any call. Arithmetic only.
- [x] **HW-3** The calls reach the next brief: each pattern's record is a P
      source, a pattern that won must be used by at least one hook, and one
      dropped twice with no win is left out (unless that would leave fewer
      patterns than a brief needs).
- [x] **HW-4** Instagram's `shares` in the per-post readback
      (`content.shares.daily`; Meta's media-insights page lists it for FEED and
      REELS, read 2026-12-01). A post whose call Meta refuses is asked once more
      without it, so shares never cost a post its other figures. The winner rule
      ranks on shares per person reached once this video and 6 earlier ones have
      them, else on interactions, and says which. The three-second view rate is
      still not read: Meta's media insights don't offer it for organic Reels.
- [x] **HW-5** Each published video's call on /content, in the item's detail,
      with the arithmetic under it, in all seven languages.

## Trend-bridge videos (owner, 2026-12-01: "yep build it")

From the research of 2026-12-01 on trend-to-product videos and on what is legal.

- [x] **TB-1** The trend-bridge brief (`lib/content/trend.ts`, D102). The team
      names a trend and describes its format in words, with the day it was first
      seen and a sound a brand may use. Refused: a trend first seen more than 7
      days ago, a link, an @handle, or any other sound. Two or three variants,
      each with a different transition from six (object match, palm cover, whip
      pan, beat-drop change, throw and catch, freeze-frame turn). Checked in
      code: 15 to 25 seconds; the product in frame in the first 2 seconds;
      trend beats, one turn at 35 to 50% of the runtime, then product beats;
      at least one product beat filmed for real; the product on screen at the
      end; the bridge cites the trend and a fact about the product.
- [x] **TB-2** Stored as a brief whose variants are hooks with pattern
      `trend_bridge`, so "make this", the cutting room and AI video take it
      unchanged. On /studio under the ordinary brief, in all seven languages.
- [x] **TB-3** The 50/50 split: the calendar alternates a channel's video slots,
      a problem-and-demo video first, then a trend bridge. The winner rule
      scores `trend_bridge` like any opening and adds a line comparing the
      trend-bridge videos with all the others.
- [x] **TB-4** "See what's trending on Instagram" in the trend form: Meta's
      Audio API (`GET /ig_audio`, trending music when no search is given), read
      on demand through the business's Instagram publishing connection (Meta
      asks for `instagram_basic` and `instagram_content_publish`), never
      stored. Tracks Meta clears for ads come first, and only those offer
      "Use", which sets the sound and names the track in the trend's
      description. Nothing attaches a track to a post: that stays the owner's
      choice in the editor. Not yet tried against a real account.

## The store team's notes (2026-12-13, setting up PackSlim and Kineglow)

From the team running the two test stores: what ScaleX got wrong or left unsaid
for a business registered in Hungary that sells only to the US. D108.

- [x] **SN-1** Question 1.1c, "Which countries do you sell to?" (bank 1.10.0,
      `customers.countries`, in all seven languages). Ads are shown in every
      country listed, and "Run as an ad" on /content lets the owner pick another
      country for that ad, any country. Briefs are written for the sell-to
      countries. A brief no longer passes its own country to an ad, since one
      written before 1.1c holds the business's country, not its buyers'. With no
      answer the operating country stands in and /content says so, with a link.
- [x] **SN-2** Posts are planned on the buyers' clock: the hour (default 10:00)
      in the sell-to country's zone, or where most of a several-zone country's
      people live (the US: New York), shown on /content, where the owner can
      change the hour and the zone. New publish proposals use it; ones already
      waiting keep their time. The proposal names the zone.
- [x] **SN-3** TikTok's connect screen says that an unaudited app's posts are
      blocked unless the TikTok account itself is private, and to test with a
      spare account so the store's own stays public.
- [x] **SN-4** Facebook sign-in for testers says that while ScaleX's Meta app is
      in development mode Meta shows its posts only to people with a role on the
      app, so a post can look published and still be hidden from customers.
- [x] **SN-5** A business that started in the last 90 days (1.5b) gets the slow
      end a new account's first payouts can take: Shopify Payments and Stripe up
      to 14 days, PayPal up to 21, said in the forecast's own words.
- [x] **SN-6** (2026-12-19, D109) Competitors fill themselves. The owner
      names one; ScaleX looks up its website, prices, delivery, hours,
      strengths and weaknesses from the web after the answer is saved, when the
      fact sheet shows one still to look up, and in the weekly run. The fact
      sheet stops asking for those fields and says ScaleX is looking them up.
      `lib/research/pending.ts`, tested in `pending.test.ts`.
- [ ] **Store team** Check in the accounts: whether the Meta app is still in
      development mode and when it was last used; the TikTok audit; whether both
      stores are marked on /ops; the hourly job's GitHub secrets; Higgsfield
      credit. Production needs `db:seed` for bank 1.10.0, which the build runs.
