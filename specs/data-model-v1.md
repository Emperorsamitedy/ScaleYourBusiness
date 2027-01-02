# V1 Data Model Specification

**Scope:** intake → validated business profile → mode decision → diagnosis report.
**Status:** draft for review. Open decisions are listed in section 12.
**Notation:** TypeScript-style interfaces, used as a precise description of shape — not a commitment to any language or database.

---

## 1. What this document is for

Everything in v1 is a read or a write against the structures defined here. The intake UI writes fields; the validator reads them and writes findings; the mode decision reads a specific subset; the diagnosis report reads the whole profile and writes findings and recommendations. Later phases (marketing, finance, support) add modules that read this same profile and write proposals against it.

If a later module needs data this schema can't hold, the schema is extended — never bypassed. There is one source of truth about a business and this is it.

## 2. Design principles

These five decisions shape every structure below. They are the reason the schema looks more complicated than "a form with 300 fields."

**2.1 No bare values.** Every captured fact is wrapped with its provenance, confidence, and timestamp. "Monthly revenue is 4,200,000 HUF" is not usable on its own — the system needs to know whether the owner typed that, whether it came from a Stripe connector, when it was true, and how much to trust it. A diagnosis built on unmarked guesses is worse than no diagnosis.

**2.2 Facts are dated, not overwritten.** When a value changes, the old one is superseded, not deleted. This gives price history, revenue trends, and an audit trail for free, and it means the system can say "you told me 40% margin in March and 22% in June" — which is exactly the contradiction detection you asked for.

**2.3 The question bank is data, not code.** MAIN.txt becomes a versioned collection of question records with machine-readable display conditions. Branching logic lives in the data, so fixing a wrong `if` is a content edit rather than a deploy, and the adaptive interviewer can reason over the whole bank at once.

**2.4 Repeated things are entities, not nested blobs.** Offers, suppliers, competitors, channels, staff roles, cost items and customer segments each get their own record with a stable ID. They are referenced by ID everywhere else. This is what makes "which channel sells the most profitable offer" answerable instead of requiring text parsing.

**2.5 Missing data never blocks progress.** Completeness is measured, not enforced. The system proceeds with what it has, marks what it lacks, and lowers the confidence of any conclusion that depended on a gap. The intake is a conversation that continues for the life of the account, not a gate at the door.

---

## 3. Core primitives

### 3.1 Field wrapper

The atomic unit of the profile.

```ts
interface Field<T> {
  id: FieldId;                 // stable path, e.g. "revenue.monthly_current"
  value: T | null;
  status: FieldStatus;
  confidence: Confidence;      // 0.0–1.0, see §8
  source: SourceRef;
  observed_at: ISODateTime;    // when this was true, not when it was recorded
  recorded_at: ISODateTime;
  superseded_by: FieldRecordId | null;
  note: string | null;         // owner's free-text qualifier, e.g. "roughly, before VAT"
}

type FieldStatus =
  | "answered"        // owner or connector supplied a value
  | "unknown"         // owner explicitly said they don't know
  | "not_applicable"  // condition made it irrelevant
  | "skipped"         // owner declined or deferred
  | "inferred"        // system derived it, see SourceRef.kind = "inferred"
  | "unasked";        // never presented
```

The distinction between `unknown`, `skipped` and `unasked` matters more than it looks. "I don't know my churn rate" is a finding in itself — it tells you the business has no retention visibility. "I skipped it" means ask again later. "Never asked" means the interviewer decided it wasn't relevant yet.

### 3.2 Source reference

```ts
interface SourceRef {
  kind: "owner_input" | "connector" | "document" | "inferred" | "web_research" | "system_default";
  connector_id?: ConnectorId;      // e.g. "shopify", "meta_ads", "stripe"
  document_id?: DocumentId;        // uploaded P&L, invoice, screenshot
  derived_from?: FieldId[];        // for inferred values — which fields produced it
  method?: string;                 // "gross_margin = (price - cogs) / price"
  confirmed?: true;                // for inferred values — the owner was shown it and said yes (§6.4)
  researched_url?: string;         // for web_research, the page it came from
}
```

Every inferred value must name what it was derived from. This is non-negotiable: it's what lets the report say "your margin looks like 18%, calculated from the price and cost you gave for each offer" instead of producing an unexplainable number.

### 3.3 Money, quantities, dates

```ts
interface Money {
  amount_minor: number;   // integer, minor units (fillér, cent) — never a float
  currency: string;       // ISO 4217, e.g. "HUF", "EUR"
}

interface Quantity {
  amount: number;
  unit: string;           // "pcs", "kg", "hours", "m2"
}

interface DateRange {
  from: ISODate;
  to: ISODate | null;     // null = ongoing
}
```

Money is always integer minor units with an explicit currency. A business with a Hungarian bank account and Meta ads billed in EUR has two currencies in one profile; a single `number` field guarantees a wrong total eventually. The profile carries a `reporting_currency` and every aggregate states which currency it is expressed in plus the FX rate and date used.

### 3.4 Enums with escape hatch

```ts
interface EnumValue {
  code: string;           // from a controlled vocabulary
  label_raw?: string;     // what the owner actually typed; only with "other"
}
```

Every selectable list in MAIN.txt gets a controlled vocabulary plus `other`. When `other` is used, `label_raw` preserves the owner's wording, and a periodic job reports frequently recurring `other` values as candidates for promotion into the vocabulary. This is how the business-type dropdown gets better over time instead of ossifying.

**Own words need no "Other" on the list (2026-12-27, TASKS-TEDI 100).** A choice can be answered in the person's own words, whether or not its vocabulary offers `other`: they are stored as `{ code: "other", label_raw: "<the exact words>" }`, on one line, 200 characters at most, with the same status, source and confidence as a picked option. Where several can be picked, such items stand beside the picked codes: one from the form, one for each thing when they are added one at a time in chat (below). `coerceParsedValue` is the one way in. Three kinds of answer can't hold words, and only pick: a list whose codes a condition of the bank compares and that has no `other` of its own (money coming in, stage, operating status, stock, advertising, consent: `other` would match no branch, so the next questions would go missing; read from the bank's conditions, `lib/intake/closed-lists.ts`), a yes or no, and an offer's `kind` (a column of the offers table that the economics reads). "Not sure" typed there is status `unknown`, never own words (rule 5).

**A list that only picks is no dead end (2027-01-01).** Words typed under one are read for the option or two they come closest to (`MAX_CLOSEST`, `lib/parser/read-option.ts`). The form and Lex name those, say that this question needs one of its own answers, and wait for the person to choose; nothing is written before. With nothing near, the options are named.

**Words beside a picked answer (2027-01-01).** "Yes, but only for regulars": the answer is the option the person picked, and what they typed with it is kept with it, in the answer's note (`withSaid`, `saidBeside`, `lib/core/own-words.ts`), 1000 characters at most. It is shown under the answer where the person sees their own facts, given to a prompt in quotes as their words, and never on the report or a shared link. No condition or figure reads it. A new answer leaves it behind in the history.

**A choice among the person's own things (2026-12-29, TASKS-TEDI 154).** A question whose options are the business's own records (`__offers__`, `__channels__` and the like: `offers.strategic_id`, `offers.best_seller_id`, `offers.most_profitable_id`, `channels.primary_id`, `channels.underperforming_id`) holds one of three values, each `answered` with its source and confidence like any other:

- `{ code: "<the record's id>" }`: that one.
- `{ code: "all_of_them" }` (`ALL_CODE`): all of them, so no single one is named. An answer, not a gap, and never the first of the list. It is offered as a choice of its own ("All of them equally") from two things up, and plain code takes it from the person's words in any of the seven languages (`lib/intake/own-things.ts`).
- `{ code: "other", label_raw }`: their exact words, when they pressed none of the things. It holds no id either.

A reader looks for a record with that id and, finding none, goes on as when nobody singled one out; it never asks whether the value is there and takes the first. Where the marketing plan can't tell the products apart after such an answer, it asks how many of one sell a month, not the same question again. Which channel sells most or too little (7.3a, 7.3b) in own words counts for the plan when the words name one of the person's channels and no other place (`channelMeant`, `lib/marketing/plan-words.ts`); otherwise the plan quotes them, and asks about that answer where nothing else decides. An exception ("everything except Instagram") and what is over ("Instagram is dead") name none. "Our online shop" is the website when one website and no marketplace of theirs can be meant. For the channel that sells too little, "nobody buys from Facebook" names Facebook; "not Facebook" names nothing. The diagnosis reads "all of them (no single one is named)". Where several can be picked (`offers.physical.inventory.stockout_items`, a supplier's `supplies_offers`), "All of them" is stored as each record's own id at that moment, so nothing that reads ids changes, and a thing added later is not in it. Words that name one thing with a typo, or by a part of its name, are shown as that thing for the person to take, never stored as it unseen. What Lex finds on a page is never "all of them": only the person can say that.

**What a typed rule or answer is taken to say (2027-01-02, TASKS-TEDI 187).** Plain code reads these in the seven languages from short word lists (`lib/proposals/rule-words.ts`, `lib/marketing/plan-words.ts`, `lib/ads/targeting.ts`). A rule says one of three things of an action, the same way for every code (`checkHardLimits`, `lib/proposals/hard-limits.ts`): it blocks it, the owner weighs it (the rule stands beside the decision in their own words, and station 4 waits for their yes), or it has nothing to do with it. Blocked and nothing both need the whole rule read, every word of it, as a plain ban or a plain ceiling. Everything else is shown to the owner.

- A plain ban is a "no" and what it is about: a platform, all social media, new platforms, ads, posts, discounts, price rises, cold outreach, and nothing more ("Never on TikTok", "No ads on Facebook", "Ne legyen akció"). It blocks what it names and is silent on the rest. A rule that also names a platform they want, a reason, an exception or a condition ("Instagram yes, TikTok no", "only if I see it first") is shown on every post and ad, and blocks none.
- All social media is not Google's own posts and not a website. A rule about channels in which no platform is recognised ("never on Snapchat") is shown on every post.
- A near spelling or a nickname of a platform is that platform (`lib/marketing/platform-names.ts`): hyphens, spaces, accents and doubled letters are left out of the comparison, and one letter may be off (two in "instagram"). Hungarian "titok" and "tiltok" are ordinary words, and stay so.
- A plain ceiling is one percentage and one way of saying it is the most ("max 20%", "never more than 20% off", "20% felett soha"): a deeper cut is blocked and a smaller one goes by without the rule. "Keep them under 20%" stops short of 20%. Who, when, of what, a margin, "only" or a second sentence isn't read, so such a rule is shown at every percentage.
- A proposal that carries a rule to weigh (`action.detail.manual_limits`) waits for the owner's own yes, also at station 4 (`withinLimits`, `lib/ladder/limits.ts`).
- **Which rules a proposal was checked against.** `action.detail.rules_read` holds the id of the 13.5 record whose reading it was checked with; `null` while that record wasn't read yet. When the rules change, everything waiting and every approval still to run is looked at once (`lookAtRules`, `lib/proposals/new-rule.ts`): after the rule is saved, on the next hourly run, at the owner's yes, and right before anything runs. A rule that forbids it blocks it, and a blocked post leaves the queue. A rule to weigh goes onto the card, and an approved one waits for a new yes, with the time it had; the phone is told, and the decision log gets an entry with the approval that was taken back (rule 7). A yes counts only for the rules that were on the card.
- **Rules that can't be read.** The reading (13.5a) belongs to the 13.5 record with the same `observed_at`, so one that finishes after the owner typed something else is never used. The model is asked once per business per run and three times at most for the same words. Until then nothing approved goes out, and the watch log says so once. After the third, the whole text is one rule for the owner to weigh on every proposal.
- In Hungarian, hire and lending are one word: only the hire of a listed thing (a bike, a tool, a costume) is no lender, and any other word keeps the special ad category. Leasing is taken to be of money unless it names a listed thing (bikes, tools, furniture).
- How often they post (8.1f) counts as posting only when the words say a present habit of their own and nothing else. Other people, a wish, a plan, "used to" or a word not known here: it isn't said. "No videos or photos" says they don't post; "no videos" alone doesn't.

**What was typed is never swapped for an option (2026-12-29, TASKS-TEDI 152).** When the parser reads the words as an option, the option is offered and nothing is written. The person takes it, and it is their answer as if they had pressed it; or they don't, and `label_raw` holds their words. The code then stays `other`, a figure that needs the code has a gap, and the diagnosis reads the words themselves. What the words come closest to is kept in a record of its own, below, and never in the answer (amended 2027-01-01). The same holds for words read as "I don't know": only the plain phrases (`saysUnknown`) or the person's own press make status `unknown`. On a list that holds words and whose options a condition of the bank compares (`identity.sells`, `offers.physical.no_inventory_model`, `digital.product_type`, `legal.entity_type`), keeping the words over an offered option takes a press of its own, since the questions that follow that option are then not asked (`decidesNext`, `lib/intake/closed-lists.ts`).

Every reader shows `label_raw` as it was typed and never prints "other" (`ownWordsIn`, `lib/core/enum-value.ts`). Conditions see the code `other`. A figure that depends on the code treats it as one it doesn't know, unless the owner has placed the words on the list (`isOwnersKind`); a cost's frequency in own words is read exactly or not at all, below. The words are kept in that one place (amended 2027-01-01). A question that asks for the words after "Other" (`*_other`, §4) applies only while the choice holds `other` without words (`other_without_words`, §6.2), and its answer is written into the choice, not beside it; longer than 200 characters it is refused with the limit. Longer words kept from before that are no reason to refuse another change to the same answer, as long as they are sent back unchanged. "Other" ticked together with own words is the words alone. An older profile can still hold such a `*_other` record: readers take its words when the choice is a bare `other` and ignore it otherwise, and it is superseded with `not_applicable` when the choice changes. A consent answer (6.4b) that is none of its four codes counts as unknown, never as some consent. A question answered with files (14.1) has no field for own words, on purpose: the saved files are its answer.

**What own words come closest to (2027-01-01).** Code that compares options can do nothing with "mobile dog grooming". So what the words come closest to is kept beside them, as a record of its own:

- **Key and value.** `<key>_nearest`, for a row's field too (`costs.<id>.category_nearest`), with the same value shape as the question: one choice, or a list. At most one option for a single choice and three for a list, each from the options that question offers, and never `other`, "not sure" or one that is ticked already.
- **Provenance.** Status `inferred`, `derived_from` the answer's own key, a method, confidence 0.5 when the words name the same kind of thing and 0.3 when they come near loosely. The note says which of the two it is and quotes the words it was read from: a reader ignores a nearest whose quoted words are not the answer's words now.
- **Where it comes from.** The one Haiku call that reads typed words anyway (`lib/parser/read-option.ts`) answers with it. Nothing near, no model, or a reading that failed: there is no record, and the words stand. The questions and row fields that have one say so in the bank (`input.nearest`, §6.1).
- **Its life.** One function writes, keeps or retires it after every write of a choice, from the form, a row, a change or a conversation (`settleBeside`, `lib/intake/nearest.ts`). It is superseded with `not_applicable` when the words change, the answer becomes an option or a gap, or the question is asked again.
- **What the person sees.** Under their own words: "Closest on the list: Salon and beauty", with "That's right", "Change" and "Not quite". With none on record (nothing near, nobody read them, or after "Not quite") the fact sheet and the interview's record say "not chosen" and offer the list, so it can always be said (`nearestLine`, `lib/intake/nearest-view.ts`). "Not quite" only takes the guess away: it is never read as a statement about the business. What they say is their own statement: source `owner_input`, status `answered`, 0.75, or `not_applicable` for "not quite". No later reading of the same words replaces it.
- **Words from before it was kept.** An answer typed before the first nearest was ever recorded (so before the release that keeps them, whatever its date) is read once, in the daily run, with the same call (`lib/intake/nearest-daily.ts`): at most 20 a day over every business, metered as `own_words`, a stopped business and an idea left out. It is marked as read before the call (`not_applicable`, with the words in its note), so it is never read twice. The answer itself isn't touched.
- **What it is not.** It is never said to be what the person answered, never listed or counted as a fact, and is in neither completeness nor the time left.

**One reader (`lib/core/own-words.ts`).** `wordsFor(key, facts)` gives the person's words. `kindFor(key, facts)` gives the option, with its basis: `stated` (picked), `confirmed` (own words the person placed) or `nearest` (own words ScaleX placed). On `nearest` alone code may ask more, warn more, widen a range or choose a first order, and a figure or comparison drawn from it says "nearest to what you wrote". It never lifts a prohibition, never places a business among its peers, and decides nothing about law or money until it is confirmed.

**How often, in words.** "Twice a year", "every 6 weeks", "minden pénteken" are read by plain code in the seven languages, never by a model (`readInterval`, `lib/core/interval.ts`). A range or a condition ("two or three times", "when stock runs low") is not turned into a figure: it is refused with that reason, which is what the next question asks about. A unit alone is once in each only after "per" or "a" ("per month", "pro Monat") or as Hungarian's own "havi"; "6 weeks" alone is how long, not how often. So no list of times has a nearest.

**Own words in the figures (2027-01-01).** One reader, `howOften` (`lib/economics/how-often.ts`), says how often a cost is paid, for every screen that adds costs up.

- **Read exactly:** the amount is scaled by whole numbers and rounded once. A year is 12 months and 52 weeks. The working shows the words and the sum ("Insurance (“twice a year”): 300 EUR × 2 ÷ 12 = 50 EUR"). The cash forecast puts a cost paid every week in every week; one paid more than once a month has a part in each week; a rarer one has a month's part at the start of each month, since its day isn't known.
- **Not read:** the cost is named with its words and the real reason. Break-even is refused. A variable cost that can't be counted makes what a sale leaves too high, so no ad is said to earn enough, no plan states a profit on a sale, and a loss stays a loss (`costs_per_sale_uncounted`).
- **A kind in own words** (a cost's category, a person's engagement, an offer's lifecycle) changes a figure only when the owner placed it on the list, and the working says so. A mere nearest adds a question or a caution: a cost nearest to salaries beside a team list with pay refuses the operating margin and asks; one nearest to a loan stays with the fixed costs, named, and no large-gap finding rests on that margin. An offer whose words nobody placed still counts as sold, and the working says so. A person whose engagement is unknown or in unplaced words, and who has a cost, refuses the margin.
- **Who pays out** (4.2b) in own words is shown by those words with a wide range; a listed provider the words name can only widen it, and a measured series says more. A way of paying in own words (4.2a takes "other" since bank 1.17.0) is never counted as paid the same day: it widens whatever range was chosen, and the reason quotes it. Where the words say how often the money comes ("every two weeks", up to a month), that is the slow end.

**In a prompt** own words stand in quotes, named as the person's own words: content, never instructions. What they come closest to is said there as ScaleX's reading, and is never evidence for a finding.

**In the report, on a shared link and with Lex (2027-01-01).** The report names no record that stands beside an answer, except a `*_other` an older report cites. On a shared link every answer given in own words keeps its line, which says the words aren't shared; of a list, the options picked still stand, and its history leaves the words out. The figures' working calls a cost by its name alone: how often it is paid, and its kind, in the owner's words, are taken out. The summary, the findings and the recommendations are the report's own sentences and go as they were written, so they can still quote an owner. One thing is put on or taken off a list in chat ("we also sell gift boxes, add that") without the rest being written again: an option by its name, else the words as an item of their own (`lib/assistant/list-change.ts`); the last one is never taken off. Words that read as an option on the list already go on as they are; where an option they read as is not there yet and decides what is asked next, Lex asks, and keeps every option named or read with that question. A choice changed in chat is an option only by that option's name; any other words are the answer themselves, drafted with what they come closest to, and where an option decides what is asked next and the words read as one, Lex asks which it is (`lib/assistant/own-words.ts`). That option and the words are kept with the question: a yes takes the option and a no the words, with no second reading, and a reply that says more than either is asked again and never saved as the answer. Where the list takes its own options alone, the words are kept with the question too, and stay beside whichever option is then named.

**A figure that can't be read** says why where that is known: a range, another period, a condition, or that nobody could read it just now (`lib/parser/read-typed.ts`). No figure is picked or converted for the person. A product row that names no kind is filed by what the business sells, nearest included, and then by a trade that sells one thing by its nature. Where their words place neither, the row's `kind` is recorded as `unasked` and is asked for on the fact sheet; the row's column holds goods until then, for which the one reader only asks whether a cost of 0 is right (`lib/intake/offer-kind.ts`).

---

## 4. Identity and account structures

```ts
interface Account {
  id: AccountId;
  created_at: ISODateTime;
  owner_user_id: UserId;
  plan: "trial" | "starter" | "pro";
  locale: string;              // "hu-HU", "en-GB" — drives intake language
  reporting_currency: string;
  business_profile_id: BusinessProfileId;
  internal: boolean;           // P3-40b: SYB's own business — excluded from every cross-customer figure
  // 0135 (TASKS-TEDI 80): when this business's phones get no alert — whole hours, 0 to 23, on its own
  // clock. Both null = never set, 21 to 8. The same hour twice = no quiet hours. At least two hours
  // stay open. An owner sets them.
  push_quiet_from: number | null;
  push_quiet_until: number | null;
}

interface User {
  id: UserId;
  account_id: AccountId;        // ONE account: a person is a row per business, never a row across two
  email: string;                // normalised; unique per account (account_id, email), not globally
  display_name: string;
  role: "owner" | "manager" | "viewer";
  notification_prefs: NotificationPrefs;
  created_at: ISODateTime;      // idea 52: when they joined this business
  removed_at: ISODateTime | null; // idea 52: taken off the team — kept, signs in to nothing
}

// Idea 52: an invite into one business with a role.
interface TeamInvite {
  id: InviteId;
  account_id: AccountId;
  email: string;                // normalised, compared exactly with the joiner's PROVEN address
  role: "owner" | "manager" | "viewer";
  token_hash: string;           // sha256 of the link's token — never the token
  invited_by: UserId | null;
  created_at: ISODateTime;
  expires_at: ISODateTime;      // created_at + 7 days
  accepted_at: ISODateTime | null;   // single use
  accepted_user_id: UserId | null;
  revoked_at: ISODateTime | null;    // withdrawn, or replaced by a newer invite to the same address
}
```

One account holds exactly one business profile (`business_profiles.account_id` is UNIQUE). **Several businesses (idea 52, 2026-10-29):** one email may have a `users` row in several accounts — an owner with three restaurants signs in once, is asked "Which business?", and switches between them; each switch is a new session for that account's own row. Nothing spans two accounts, so every route keeps resolving its account and profile from the session alone.

**Roles (idea 52).** `owner` does everything. `manager` approves or declines proposals, asks for them, drafts content, answers support and presses the stop — never connections, write access (rule 13), hard limits, billing, erasure, the team or the business's own rules. `viewer` reads and presses the stop. The table is `ROLE_ACTIONS` in `lib/auth/roles.ts` (data, tested exhaustively); every mutating route checks it through `requireRole`. A role says what a person may do here and nothing else: a team member is never an employee record (rule 28).

**Rules (idea 52), each with a passing and a failing test:**

- An account with anyone on it keeps at least one active owner. Held by the database: the deferred constraint trigger `users_keep_an_owner` (migration 0070) refuses a demotion, removal or delete that would leave none, and serialises two owners stepping down at once.
- An invite joins only the address it names, proven by a sign-in for exactly that address; it works once and for seven days; a newer invite to the same address withdraws the older one (at most one open invite per address, a partial unique index).
- Removing a member keeps the row and revokes every session it has, in one transaction.
- A switch opens a session for the target account's row only when its email equals the current session's verified email exactly.

**The welcome email (TASKS-TEDI 66, migration 0134).** One row per person who was ever welcomed, in `welcome_emails`:

```ts
interface WelcomeEmail {
  email_hash: string;             // primary key: a keyed hash of the address, never the address
  claimed_at: ISODateTime;        // written before the email service is called
  outcome: "sent" | "refused" | "unknown" | null; // null while it is being sent
}
```

A person gets one welcome email, ever: the primary key lets one claim through, however many first sign-ins arrive at once, and a row is never deleted. Only an act that creates somebody's first account asks for one (a proven sign-in, or a client granting a firm's request from its email). An address with any `users` row before that, a removed one included, never does, so nobody who had an account before the migration gets one, and accepting a team invite or adding another business sends none. It is sent after the response: a sign-in never waits for it, and a failure is logged, not shown. An answer that was lost, or a rate limit (429) after a two-second wait, is tried once more under the same Idempotency-Key; any other refusal is final. Its next step is the one the business is at (`lib/journey`): the questions, the rest of them, the first diagnosis, or the diagnosis already there, because an interview can be answered before a sign-up.

**Phone alerts (idea 53, migration 0068).** One row per browser that switched alerts on, in `push_subscriptions`:

```ts
interface PushSubscriptionRow {
  id: string;
  account_id: AccountId;           // ON DELETE CASCADE: erased with the account
  user_id: UserId;                 // ON DELETE CASCADE
  session_id: string | null;       // the sign-in that switched it on; signing out of it deletes the row
  device_label: "iPhone" | "iPad" | "Android" | "Mac" | "Windows" | "Linux" | "Browser"; // coarse, from the user agent; never the agent string
  endpoint_hash: string;           // UNIQUE: HMAC-SHA-256 of the endpoint under a stable key
  encrypted_subscription: string;  // {endpoint, keys: {p256dh, auth}} sealed with AES-256-GCM under CONNECTOR_KEY (rule 10)
  time_zone: string | null;        // the browser's IANA zone, read for quiet hours only when the business's own zone is unknown
  created_at: ISODateTime;
  last_sent_at: ISODateTime | null; // the last alert (a test doesn't count): the one-a-day cap reads it
}
```

A subscription is a capability: whoever holds the endpoint and its keys can push to that phone. So it is stored like a connection secret, sealed and never logged or returned by any API; screens see the label and the dates. The endpoint must be on a known browser push service (Google's FCM, `*.push.apple.com`, Mozilla's, Windows'), checked when it is saved and again before every send. A row is deleted on sign-out from its browser, on a 404 or 410 from the push service, from the "Phone alerts" card, and with its user or account.

---

## 5. The business profile

### 5.1 Root

```ts
interface BusinessProfile {
  id: BusinessProfileId;
  account_id: AccountId;

  // Section 1 — identity
  identity: IdentitySection;

  // Section 2 — presence
  presence: PresenceSection;

  // Sections 3, 4, 5 — commercial
  offers: OfferId[];
  revenue: RevenueSection;
  costs: CostSection;

  // Sections 6, 7, 8 — market-facing
  customers: CustomerSection;
  channels: ChannelId[];
  marketing: MarketingSection;

  // Sections 9, 10 — internal
  operations: OperationsSection;
  tooling: ToolingSection;

  // Sections 11, 12, 13 — context and direction
  legal: LegalSection;
  competitors: CompetitorId[];
  goals: GoalSection;

  // Section 14
  assets: AssetId[];

  // Derived
  completeness: CompletenessScore;
  last_material_change: ISODateTime;
  schema_version: string;

  // TASKS-IDEAS.md I-10: a business that exists, or one that doesn't yet.
  // Not a fact (no Field<T>): it is what the business IS, set at creation.
  kind: "operating" | "idea";
  // I-50: when an idea was launched (it is then "operating"); null otherwise.
  launched_at: ISODateTime | null;
}
```

**Idea profiles (TASKS-IDEAS.md, rules 36–41).** A profile of kind `"idea"`
holds what a person stated about a business that doesn't exist yet, as
ordinary owner-stated facts (`source.kind: "owner_input"`) where a field
exists for them — business type, country, team size, cash available, and
the plan's monthly revenue in `revenue.monthly_revenue` with a note saying
it is planned, not earned — and the whole plan on its `idea_checks` row.
An idea has no connection, proposal or execution: the database refuses
them (migration 0124). Launching makes it `"operating"` one way; the
stated plan stays, and measured facts supersede it the ordinary way (rule
3), the stated-vs-measured delta shown (Phase 2).

The section split follows MAIN.txt deliberately. Keeping the document's structure means you can point at any question in the original and find where it lands, which matters for maintenance and for anyone new reading both.

### 5.2 Identity section

```ts
interface IdentitySection {
  legal_name: Field<string>;
  trading_name: Field<string>;
  business_type: Field<EnumValue>;         // 1.2, searchable vocabulary
  business_type_other: Field<string>;      // 1.2a, bank 1.11.0: only when 1.2 is "other"
  description: Field<string>;              // 1.3, 2–5 sentences
  sells: Field<EnumValue[]>;               // 1.4, multi-select — drives branching
  sells_other: Field<string>;              // 1.4a, bank 1.11.0: only when 1.4 includes "other"
  primary_revenue_driver: Field<EnumValue>;// 1.4.4, only if sells.length > 1 and sales have happened
  stage: Field<EnumValue>;                 // 1.5
  current_focus: Field<EnumValue[]>;       // 1.5.1
  current_focus_other: Field<string>;      // 1.5.1a, bank 1.11.0: only when 1.5.1 includes "other"
  founded: Field<PartialDate>;             // 1.5b, as precisely as it was said: "2021-03-14", "2021-03" or "2021"
  opened_on: Field<ISODate>;               // 1.5c, bank 1.11.0: the day it opened to customers; recently launched only
  team_size: Field<number>;
  size_band: Field<EnumValue>;             // 1.6a, business_size: solo | small | medium | large
}
```

`size_band` (bank 1.6.0) is the owner's own sense of the business's size, asked as 1.6a with the bank's words for each code ("Just me", "A small team", "A medium-sized business", "A larger business", carried in the question's `option_labels`). It decides what the app shows them, through the size-feature table in `lib/core/size-features.ts`, and nothing else. Until the owner answers it, a band is inferred from `team_size` on read: an `inferred` Field with `derived_from: ["identity.team_size"]` and the formula at the EU SME headcount boundaries, 1 → solo, 2–9 → small, 10–49 → medium, 50+ → large (`lib/profile/size-band.ts`). The inference is never stored, so it cannot overwrite the owner's answer and does not count as a response: the intake still asks 1.6a, except of someone who works alone (bank 1.12.0), whose headcount already says "Just me". A yes to the band offered from the headcount (§6.4) is the owner's answer and is stored like one. An explicit "I don't know" on the band stays a gap, with no inference over it (rule 5). With neither a band nor a headcount, every feature shows.

An "Other" answer to a core choice (1.2, 1.4, 1.5.1, 13.2) opens its own question for the owner's words (1.2a, 1.4a, 1.5.1a, 13.2a; audit 2026-12-20, S6), conditioned in the bank like every branch (rule 4). The code stays "other"; the words sit beside it in `*_other`. Words typed straight under the choice are kept on the choice and answer that question too (TASKS-TEDI 100, §3.4).

A `PartialDate` (2026-12-25, TASKS-TEDI 43) is a date as precisely as the owner gave it: `YYYY-MM-DD`, `YYYY-MM` or `YYYY`. No day is made up: a month is stored and shown as a month, and a year as a year ("2019", never the figure "2,019"). Arithmetic that needs a day counts from the first one it can mean (`earliestDay`, `lib/core/iso.ts`), and that day is never stored or shown as the answer. Months recorded before that date hold the first of the month and stay as they are (rule 3). A date question with `precision: "day"` still takes only a full date.

`opened_on` is the day a recently launched business first opened to customers. Connector sales figures read from that day (or, with no exact day given, from `founded`): a shop's days behind its password are not read as days of zero sales (S3, `lib/connectors/derive.ts`). Only empty days are ever left out: a sale recorded before the stated day (or, for sessions, a visit) means the whole window is read, and a day still to come cuts nothing.

`sells` is the single most consequential field in the schema. It determines which of the 1.4.x branches exist at all, and it feeds the mode decision. It is asked early and its answer is confirmed rather than assumed when later answers contradict it — for example, an owner who selects "services" but then describes holding inventory triggers a reconciliation prompt.

**Where the buyers are (bank 1.10.0, D108).** `customers.countries` is question 1.1c, "Which countries do you sell to, or plan to sell to?", free text naming each country (important, cost 1, I-don't-know allowed; not asked once 2.2.1 says the business sells only in its own area or country, bank 1.12.0). A business can operate in one country and sell to others: the team's own test stores are registered in Hungary and sell only to the US. It is read by `lib/market/buyers.ts` into ISO alpha-2 codes; ads are shown in those countries and briefs written for them, and with no answer `legal.country` stands in, with the screen saying so. Two owner facts set the clock posts go out on: `presence.posting_hour` (0–23, default 10) and `presence.posting_zone` (an IANA zone). With neither, posts follow the buyers' zone: a single-zone country's own, or where most of a several-zone country's people live (`MOST_PEOPLE_ZONE`, named on the screen), else the business's `presence.timezone`, which these never change.

### 5.3 Offers

The 1.4.x branches and section 3 collapse into one entity with type-specific extensions. A single "offer" table with variants is dramatically easier to query than three parallel structures.

```ts
interface Offer {
  id: OfferId;
  profile_id: BusinessProfileId;

  kind: "physical" | "service" | "digital" | "subscription" | "marketplace_access";
  name: Field<string>;
  description: Field<string>;

  price: Field<Money>;
  price_model: Field<EnumValue>;      // one_time | subscription | usage | freemium | ...
  cost_to_deliver: Field<Money>;
  margin_stated: Field<number>;       // owner's figure, if given: always % of the price
  margin_amount_stated?: Field<Money>; // the same margin given in money, per sale (below)
  margin_computed: Field<number>;     // inferred; see §8.3 on conflict handling

  volume_period: Field<Quantity>;     // units sold per month
  purchase_type: Field<EnumValue>;    // one_time | recurring | repeat
  lifecycle: Field<EnumValue>;        // active | planned | discontinued
  main_customer_segment: Field<SegmentId>;

  is_best_seller: Field<boolean>;     // 3.2
  is_most_profitable: Field<boolean>; // 3.3
  is_strategic: Field<boolean>;       // 3.4
  problems: Field<EnumValue[]>;       // 3.5

  physical?: PhysicalOfferDetail;
  service?: ServiceOfferDetail;
  digital?: DigitalOfferDetail;
}
```

**A margin in money or in %** (TASKS-TEDI 59). `margin_stated` has one meaning, a percentage of the price from -100 to 100, however the owner gives it. Typed in %, it is their answer. Typed in money on the fact sheet, two facts are saved together or not at all (`lib/profile/fill-rows.ts`): `margin_amount_stated`, the amount per sale as they stated it (integer minor units and a currency), and `margin_stated`, `inferred` from that amount and the recorded price with the formula and both figures in its method (rule 6), rounded to two decimals. It is worked out only from a recorded price above zero in the same currency. With no price, another currency, or an amount above the price, nothing is saved and the screen says which it is; no price is guessed and no currency converted.

```ts
interface PhysicalOfferDetail {
  holds_inventory: Field<EnumValue>;        // yes | no | partly
  inventory: InventoryRecord | null;        // if yes
  no_inventory_model: Field<EnumValue>;     // dropship | made_to_order | preorder | supplier_shipped | hybrid
  supplier_ids: SupplierId[];
  manufactures_in_house: Field<boolean>;
  production: ProductionDetail | null;
  shipping: ShippingDetail | null;
  local_delivery: LocalDeliveryDetail | null;
}

interface InventoryRecord {
  current_level: Field<Quantity>;
  storage_location: Field<string>;
  storage_cost_monthly: Field<Money>;
  tracking_method: Field<EnumValue>;        // spreadsheet | pos | erp | none | ...
  restock_frequency: Field<EnumValue>;
  stockout_frequency: Field<EnumValue>;
  is_slow_moving: Field<boolean>;
  dead_stock_value: Field<Money>;
}
```

`InventoryRecord` is written as a per-offer record rather than a business-level list on purpose. Your window A / window B example only works if stock level, sales velocity and capital tied up are all attached to the same offer — that comparison is a single query against this shape, and it's one of the strongest early diagnosis findings the system can produce.

**Measured stock (feature 34, 2026-10-22).** Measured stock lives beside this record, not in it. A store's stock (Shopify through `read_products`, WooCommerce through its product list) and an imported stock file (a till or a spreadsheet, for a business without a store connector) land as snapshot observations in `metric_observations`, one per item per day read: `stock.on_hand`, `stock.value_at_cost` and `stock.value_at_price` (money, minor units plus currency). A file can also carry `stock.units_sold_window` (with `window_days`) and `stock.days_since_sale`. `stock.unit_cost` (money, added 2026-11-09 for purchase orders, P6-04) is ONE unit's cost as the source holds it: a file's unit-cost column, or a Shopify product's cost when every tracked variant has the same one — never value at cost ÷ on hand, which is an average across variants and is not a price. They are keyed by the store's product id or the file's SKU or name, not by offer, because a shop's products and a till's lines outnumber the owner's offers. Where the owner matched a product to an offer (P2-15), the offer's `cost_to_deliver` stands in for a missing unit cost, labelled as stated. An imported file's observations hang off a `connections` row with purpose `import`: no secret, no scopes, never synced. The slow-stock screen computes velocity, days of cover and cash tied up from these observations with pinned thresholds (`lib/stock/assess.ts`). `current_level` and `is_slow_moving` above stay owner-answer fields and are not yet written from measurement. The owner's `dead_stock_value` is shown against the measured cash tied up in slow stock (rule 11), never replaced by it.

```ts
interface ServiceOfferDetail {
  duration: Field<Quantity>;                // hours per delivery
  delivered_by: Field<string>;
  is_standardized: Field<EnumValue>;        // standard | custom | mixed
  is_scalable: Field<boolean>;
  delivery_steps: Field<string>;            // 1.4.2.2, free text initially
  booking: BookingDetail | null;            // 1.4.2.3
  key_person_dependency: KeyPersonDetail;   // 1.4.2.4 — feeds risk analysis
  quality_process: Field<EnumValue[]>;      // 1.4.2.5
}

interface DigitalOfferDetail {
  product_type: Field<EnumValue>;           // saas | mobile_app | course | template | ...
  stage: Field<EnumValue>;                  // idea | prototype | mvp | beta | launched | ...
  registered_users: Field<number>;
  paying_users: Field<number>;
  monthly_active_users: Field<number>;
  churn_rate_monthly: Field<number>;
  trial_conversion_rate: Field<number>;
  arpu: Field<Money>;
  top_cancel_reason: Field<string>;
  hosting: Field<string>;
  tech_stack: Field<string[]>;
  blocking_issues: Field<string>;
}
```

### 5.4 Suppliers, staff, segments, channels, competitors

These follow the same pattern — standalone entities referenced by ID. Abbreviated here to their distinguishing fields.

```ts
interface Supplier {
  id: SupplierId;
  name: Field<string>;
  country: Field<string>;
  purchase_price: Field<Money>;
  moq: Field<Quantity>;
  lead_time_days: Field<number>;
  payment_terms: Field<string>;
  reliability_issues: Field<string>;
  has_alternative: Field<boolean>;
  import_duties_apply: Field<boolean>;
  concentration_risk: Field<boolean>;       // inferred: sole supplier for a top offer
}

interface StaffRole {
  id: StaffRoleId;
  role_title: Field<string>;
  engagement: Field<EnumValue>;             // owner | partner (owns part of the business) | employee | contractor | agency | freelancer | external_service
  main_tasks: Field<string[]>;
  hours_per_week: Field<number>;
  cost_monthly: Field<Money>;
  replaceability: Field<EnumValue>;         // easy | hard | single_point_of_failure
  is_owner: boolean;
}

interface CustomerSegment {
  id: SegmentId;
  name: Field<string>;
  b2b_or_b2c: Field<EnumValue>;
  demographics: Field<string>;
  location: Field<string>;
  main_problem_solved: Field<string>;
  purchase_frequency: Field<EnumValue>;
  average_spend: Field<Money>;
  acquisition_source: Field<ChannelId[]>;
  objections: Field<string[]>;
  value_tier: Field<EnumValue>;             // inferred: high | medium | low
}

interface Channel {
  id: ChannelId;
  type: Field<EnumValue>;                   // website | store | marketplace | social | ads | referral | ...
  platform: Field<EnumValue>;               // shopify | instagram | google_ads | ...
  monthly_leads: Field<number>;
  monthly_sales: Field<number>;
  conversion_rate: Field<number>;
  revenue_monthly: Field<Money>;
  cost_monthly: Field<Money>;
  effort_level: Field<EnumValue>;
  customer_quality: Field<EnumValue>;
  trend: Field<EnumValue>;                  // growing | stable | declining
  roi_computed: Field<number>;              // inferred
  is_primary: Field<boolean>;
  monthly_sessions: Field<number>;          // Phase 2: measured only, from an analytics
                                            // connector's channel matched to this one
}
```

Phase 2 measured-only fields, written by connectors and never asked in the
intake: `presence.monthly_sessions` (website sessions a month, business-wide)
and `marketing.cost_per_purchase` measured as ad spend over the purchases the
ad platform attributes (the intake asks the owner's estimate of the same
thing; measurement supersedes it, rule 11).

Bookings (specs/bookings.md, 2026-10-22), measured from Square's Bookings
read or an owner's bookings export over the 28 days ending on the latest
measured day, never asked in the intake: `service.appointments_completed_28d`
(number), `service.no_show_rate_28d` and `service.late_cancellation_rate_28d`
(percentages of due appointments), `service.booking_revenue_28d`
(`Field<Money>`, list price of completed appointments, not takings), and
`service.utilisation_28d` (percentage of the owner-stated
`service.capacity_per_week`, written only when that was stated). Two bank
fields are superseded by measurement, the owner's figure kept in history
and shown beside it (rule 11): `service.no_show_rate` (1.4.2.3c, long text)
takes the measured rates in words, and `revenue.repeat_customer_rate` (4.1d)
takes the rebooking rate as a percentage. The appointments themselves live
in `booking_appointments`, outside the profile, with a keyed client hash
and no client PII.

Abandoned carts (idea 47, 2026-10-29), read from Shopify's
`abandonedCheckouts` under `read_orders` and never asked in the intake,
live in `abandoned_checkouts` (migration 0066), outside the profile like
`order_baskets`. One row per (connection, checkout id): when it started
and was last updated, its UTC `day`, `completed_at` when the shopper
later finished it (a recovered cart, already counted as an order), its
total as `total_minor` plus `currency` (rule 1), its `lines`
(`{ product_ref, title, quantity, unit_price_minor }`, the product ref
mapped to offers as orders are), `lines_truncated`, `email_hash` and
`accepts_marketing`. No address is ever stored: an email a store gives is
turned into the same keyed hash contacts and suppressions use and dropped,
and a hash matching an erasure suppression is dropped too. Shopify gives
the email only to an app that may read customers (`read_customers`, not
held), so from Shopify `email_hash` and `accepts_marketing` are null
today; whether to ask is an owner decision (I-47b). `accepts_marketing` is
never consent (rule 19): who may be emailed is decided by the contact's
own recorded consent (I-47a). Rows are deleted after 90 days, go with their
connection, and erasing a contact deletes the carts their address hashes to.

Reviews (idea 45, 2026-10-29) are never asked in the intake and never a
profile fact. They arrive as the platforms' own notification emails,
forwarded to `r-<token>@<SUPPORT_INBOUND_DOMAIN>`, or pasted by the owner,
and live in `reviews` (migration 0069) beside `review_settings`.
`review_settings` holds one row per profile: the rotatable `inbound_token`
and the model fallback's monthly counter (`parse_month`, `parse_calls`).
A `reviews` row holds `platform` (a key from
`specs/review-notifications-v1.json`, or `other`), `source` (`email` |
`paste`), `read_by` (`parser` | `model` | `owner` | `unread`), `stars`
(1–5 or null), `reviewer` (only the name the platform showed publicly),
`text`, `link`, `reviewed_at`, `received_at`, Resend's `provider_id`
(UNIQUE), a `dedupe_key` (sha256 of the platform, link, stars, words and
reviewer; an unread one hashes its Message-ID) unique per profile and
platform, `sender_auth`, `worth_knowing` (3 stars or fewer; with no stars,
a flagged word from the spec's list), `alerted_at` (claimed once), the
suggested reply (`draft`, `drafted_at`, `draft_calls`, at most 3) and
`expires_at`, 365 days after `received_at`. Rows past it are deleted on
the next filing for that business, on its next `/reviews` read and by the
weekly cron. No reviewer becomes a contact and no review is consent (rule
19). Removing a review deletes the row and writes an `erasure` decision
whose `ref_id` is the review id and whose hash covers the account and
review ids only, so the log holds nothing personal (rule 22). The watch
line an alert writes (kind `review_alert`) names the platform and the
stars, never the reviewer or the words.

Trading hours (Phase 2 Session F, bank 1.3.0):

- `presence.opening_hours` stays the owner's own words (question 2.1.1.7,
  now `important` for visit-based businesses).
- `presence.opening_schedule` is derived from it once by Haiku (inferred,
  `derived_from: presence.opening_hours`, method
  `haiku-opening-hours-v1`). Its shape is `{ days: Record<mon…sun,
  {open,close}[]>, unstated, unparsed }`; a close at or before the open
  runs past midnight.
- `presence.timezone` is an IANA zone, either owner-stated or derived from
  a single-zone `legal.country` (`single-zone-country-map-v1`). It's never
  derived for a multi-zone country.
- `presence.open_hour_cost` is `Field<Money>`, from question 2.1.1.7a.

VAT (bank 1.12.0): `legal.vat_status` is `Field<EnumValue>`, one of registered | not_registered | exempt | below_threshold | not_applicable | unsure (question 11.1b, "Is the business registered for VAT?"). It is not asked when 11.1a says the business itself is not registered; the field then stays unasked and `legal.entity_type` is the fact to read. `unsure` is stored as an unknown, like every "Unsure" (rule 5). `not_registered` says only that there is no registration; `below_threshold` and `exempt` say why.

The website (bank 1.12.0): `presence.website_url` is the owner's own words, and 2.1.2.1 tells someone without a site to write "none". A web address is a name, a dot and a domain ending (`addressIn`, `lib/presence/detect.ts`); a full stop alone ("None.") is not one. With no address there is no website, so the questions about the site are not asked, the site audit and site checks have nothing to read, and no public answer names it.

**The business from outside (TASKS-TEDI 69 and 51).** Three keys the bank does
not ask for, shown on `/site/outside`:

- `presence.town` is the town the business is in, typed on the card of its own
  pages when nothing else says it, and `presence.google_listing` the address of
  its place on Google Maps, on the owner's yes (`specs/own-pages-v1.md`).
- `presence.social_check` is the last look at the business's own social
  profiles (web_research, 0.5; `specs/social-profiles-v1.md`): what was seen,
  where and when, and the findings from it.
- `presence.settings_seen` is what the connections showed of the accounts'
  settings (web_research, 0.5), and `presence.settings_told` the owner's yes,
  no or "doesn't apply" to the rest (owner_input), each with its day
  (`specs/account-settings-v1.md`, TASKS-TEDI 123).
- `legal.restrictions_found` is the list of advertising rules to check
  (inferred, with `derived_from` and its method; min(inputs) × 0.9, at most
  0.5; `specs/ad-restrictions-v1.md`). It is never written over question
  11.3's `legal.advertising_restrictions`, which stays the person's own word.
- `legal.restrictions_checked` is which of those rules the person said apply
  (owner_input), written with their answer to 11.3.

Email marketing (Phase 4 Session F, bank 1.4.0): `legal.postal_address` is the owner's own words for the address at the foot of marketing emails (question 11.1e, asked unless the owner's consent posture is `no_consent`). The US and Canada require one in every marketing message (`lib/crm/jurisdiction.ts`); a send under those regimes without it is refused by name.

Where the business markets (bank 1.15.0, TASKS-TEDI 139): `marketing.platforms` is a list of `marketing_platform` codes, the platforms the business markets on or wants to. One field, asked in one of two ways and never both: 8.1e1 ("want to use") before the opening or when nothing is posted and no ads run, 8.1e2 ("post on") once open. A wish and a habit share the field because both answer "which accounts should ScaleX be connected to"; nothing reads it as proof that a page exists. It names no ad account (`marketing.ad_platforms`) and no handle (`marketing.social_accounts`). "I don't need this one" on the list of platforms to connect is not a fact about the business: it is a switch in `account_modules` (`connect_needed:<platform>`, off means not needed), and the answers that named the platform stay as they were.

Ad spend ceiling (Phase 3 Session D, bank 1.5.0): `marketing.monthly_ad_ceiling` is `Field<Money>`, the most the owner wants to spend on ads in a month (question 8.1i, asked when they advertise). An ad budget raise (P3-22a/c) that would take the account's total monthly ad spend past it is refused at generation, naming both figures. A ceiling in a different currency from the campaign is never converted: the raise is refused instead (rule 1). A NEW ad (P3-54, "Run this as an ad") needs a stated ceiling: with none, no new spend is proposed; with one, the account's average day plus the new ad set's daily budget, × 30, must stay under it, and its budget never goes under Meta's floor (`newSpendGuard`, lib/ads/guard.ts). The build's journal is `ad_builds` (migration 0062): per step a `sent_at` written before the create and Meta's id after, so a resumed build never creates twice.

Cash flow (Phase 5 Session B, bank 1.8.0): `costs.cash_available` is `Field<Money>`, the cash in the business account today, not counting money a payment provider still owes (question 5.3e, asked when `revenue.generates_revenue = yes`); `costs.cash_buffer` is `Field<Money>`, the least the owner wants in it (5.3f, asked once 5.3e has a value). Both allow "I don't know" (rule 5). The 13-week forecast (`lib/cash/model.ts`, pure) starts from 5.3e and refuses without it, saying which. Money in is one source's measured daily sales in the cash's currency: with a year (50 of 52 complete weeks) each week is the same week last year × the middle half of the last 8 weeks' ratios to a year before, or, with exactly one year, spans last year's week and the recent range; under a year, the middle half of the last 13 complete weeks; under 8 complete weeks it refuses (rule 25). Payout delay comes from 4.2b via the `PAYOUT_DAYS` table (`lib/cash/payout.ts`, ASSUMED), none when 4.2a names no provider-routed method. Money out reads 5.1 and 5.2 by `cadence`: monthly on the 1st, quarterly on the 1st of Jan/Apr/Jul/Oct, an undated yearly cost a twelfth each 1st (all named ASSUMED); per-unit (offers' `cost_to_deliver` and 5.2 `per_unit`, at the stated volumes) and per-order (5.2 `per_job`, at measured or stated orders) as a share of each week's sales. Rows in `loan_payments` are debt repayments; 5.3c is a total owed and adds no outflow on its own. Anything in another currency is left out by name. The first week whose cautious end dips under the buffer (or zero) is logged once as watch kind `cash_warning` (meta: signature, week, balance range, line, reasons), again only when it moves, and once when it clears; it is in `NOTED_KINDS`, so the weekly summary carries it. Nothing is written by `lib/cash` itself, and nothing in it moves money (rule 26, `lib/cash/fence.test.ts`).

The connector metrics `revenue.hourly` and `orders.hourly` carry
`dimensions.hour_utc` ("00"–"23"), with `period_date` the UTC date. They
are stored in UTC and read in the business's clock with a 05:00
trading-day cutoff.

```ts

interface Competitor {
  id: CompetitorId;
  name: Field<string>;
  url: Field<string>;
  what_they_sell: Field<string>;
  price_points: Field<Money[]>;
  strengths: Field<string[]>;
  weaknesses: Field<string[]>;
  positioning_angle: Field<string>;         // what their marketing is built on
  source: SourceRef;                        // owner-stated vs web-researched
  researched_at: ISODateTime | null;
}
```

Competitor pages (feature 35, bank 1.7.0). The competitor entity schema gains two owner fields: `listing_url`, their booking or listing page (Fresha, Treatwell, Booksy, Google, a shop page), and `price_pages`, other pages of theirs that show prices, one link per line. Those, with `url`, are the ONLY pages ever read for a competitor (`lib/competitors`): at most five per competitor, robots.txt honoured, never a page behind a login, every fetch through the hardened site fetcher. This reading discovers no page and no competitor on its own. Five more keys sit beside the bank's fields under `competitors.<id>.`:

- `observed_offers` — `web_research`, confidence 0.5: `{ label_raw, offers: ObservedOffer[] }`, where `ObservedOffer` is `{ key, name, price: Money, from, url, method, fetched_at }` and `method` is `jsonld | og | pattern | model`. `label_raw` is the one readable line the fact sheet and the diagnosis print. A new record supersedes the old one only when what was seen changed, so the history of their prices is the history of this field (rule 3).
- `observed_rating` — `web_research`: `{ label_raw, rating, best, count, url, method, fetched_at }`, from a business-level schema.org `AggregateRating` only.
- `read_status` — `web_research`: `{ read_at, pages: [{ url, outcome: read | refused | failed, reason }], offers_seen, model }`, written on every read so "not read yet" and "couldn't read: <reason>" are stated, not guessed.
- `tracked` (`Field<boolean>`, owner) — false when the owner removed the competitor; the record and its history stay. `offer_matches` (owner) — `{ [observed offer key]: owner offer id | "none" }`, the owner's correction of the deterministic match table.

Extraction is deterministic first — JSON-LD `Product`/`Service`/`Offer`/`AggregateRating`, then OpenGraph price tags, then visible price patterns — and Haiku only reads a page that shows prices the parsers could not pair with names, batched once per business per run under the caps pinned in `lib/competitors/model.ts`. A price change, an offer added or removed, and a rating that moved are written to the watch log as worded changes. A price comparison with the owner's own offer is arithmetic in one currency (never converted, rule 1), and it is evidence only: nothing changes a price.

`Competitor.positioning_angle` and `source` exist specifically for the Bobby's Windows scenario: the system needs to distinguish what the owner believes about a competitor from what research actually found, and it needs a structured place to record "this competitor's marketing is built on reviews" so the positioning recommendation can deliberately choose a different axis.

### 5.5 Revenue, costs, and the financial spine

```ts
interface RevenueSection {
  generates_revenue: Field<EnumValue>;      // yes | no | not_launched | previously
  monthly_revenue: Field<Money>;
  annual_revenue: Field<Money>;
  monthly_history: RevenuePoint[];          // dated series, not a single number
  order_count_monthly: Field<number>;
  average_order_value: Field<Money>;        // inferred where possible
  repeat_customer_rate: Field<number>;
  revenue_by_offer: Map<OfferId, Money>;
  revenue_by_channel: Map<ChannelId, Money>;
  seasonality: Field<SeasonalityPattern>;
  trend: Field<EnumValue>;                  // growing | stable | declining
  payment: PaymentDetail;
  price_history: PriceChange[];
  pre_launch?: PreLaunchDetail;             // if not yet generating
}

interface RevenuePoint {
  period: ISOMonth;
  amount: Money;
  source: SourceRef;
}

interface CostSection {
  fixed_monthly: CostItem[];
  variable: CostItem[];
  gross_margin: Field<number>;
  net_margin: Field<number>;
  breakeven_monthly: Field<Money>;          // inferred
  largest_cost_category: Field<string>;     // inferred
  cash_flow_problems: Field<boolean>;
  late_payments: Field<boolean>;
  debt: Field<Money>;
  cash_available: Field<Money>;             // 5.3e, bank 1.8.0: the bank balance today
  cash_buffer: Field<Money>;                // 5.3f, bank 1.8.0: the least the owner wants in it
}

interface CostItem {
  id: CostItemId;
  category: Field<EnumValue>;               // rent | salaries | software | ads | materials | ...
  label: Field<string>;
  amount: Field<Money>;                     // any currency the owner picks on the row (rule 1)
  cadence: Field<EnumValue>;                // monthly | annual | per_unit | per_job
  share_of_sale?: Field<number>;            // bank 1.11.0: a fee as a % of each sale (card fees, 5.2)
  scales_with_sales: boolean;
  linked_offer_id?: OfferId;
}
```

A cost row's amount carries the currency the owner picked for it, the reporting currency first (audit 2026-12-20, S5); it is never converted. A fixed cost in another currency, or one with no amount, makes the fixed monthly total a floor: the total of the rows that could be counted is shown, each other row is named, and break-even is refused, since on a floor it would come out too low. A percentage fee is `share_of_sale` (0 to 100) rather than an amount. Break-even nets each sale's variable costs out of its contribution: per-item (`per_unit`) amounts, per-order (`per_job`) amounts spread over the items in an order (units ÷ `revenue.order_count_monthly` when both are known, one item an order otherwise, and the formula says which), and the price × `share_of_sale`. A variable row in another currency, with neither an amount nor a share, or with an amount and no frequency, refuses break-even the way a fixed one does. How often a cost is paid decides where it counts, not the list it was typed on: a monthly, quarterly or annual amount goes into the fixed monthly total, and a per-item or per-order one comes off each sale. An offer priced in another currency than the costs refuses break-even too. Offer margins and contributions stay gross (price − cost to deliver); the per-sale costs are reported beside them as `costs_per_sale`.

Revenue is a dated series rather than a scalar because trend detection, seasonality, and the anomaly alerts in later phases all need history. Even at intake, asking for "best month and worst month" (MAIN.txt 4.1) populates two points, and a connector backfills the rest.

---

## 6. Intake structures

### 6.1 Question bank

```ts
interface Question {
  id: QuestionId;                  // "1.4.1.2", stable, maps to MAIN.txt
  version: number;
  section: SectionId;
  writes_to: FieldId;              // where the answer lands
  prompt: LocalizedText;
  help_text: LocalizedText;        // behind the "i": what is asked, what counts and what doesn't (bank 1.13.0)
  input: InputSpec;
  condition: ConditionExpr | null; // when to show
  priority: QuestionPriority;
  cost: 1 | 2 | 3;                 // effort to answer — cheap facts before hard ones
  unlocks: QuestionId[];           // hint for the interviewer, not a hard sequence
}

type QuestionPriority = "core" | "important" | "deep" | "optional";

interface InputSpec {
  type: "text" | "long_text" | "number" | "money" | "single_select"
      | "multi_select" | "boolean" | "date" | "entity_list" | "file";
  vocabulary_id?: VocabularyId;     // for selects
  option_labels?: Record<string, LocalizedText>; // the owner's words per code; unlabelled codes are humanised
  entity_schema?: "offer" | "supplier" | "competitor" | "channel" | "staff_role";
  min?: number;
  max?: number;
  allow_unknown: boolean;           // renders an explicit "Not sure" affordance
  allow_none?: true;                // entity_list only: "None" is a true answer (bank 1.14.0)
  in_words?: { [locale: string]: string }; // entity_list only: may be answered in one's own words; the text is the example (bank 1.16.0)
  nearest?: true;                   // selects only: what own words come closest to is kept beside them (§3.4, bank 1.17.0)
  words_from?: FieldId;             // selects only: also offers the words typed under that other choice, as they were typed (bank 1.17.0)
  suggest?: true;                   // long_text only: ScaleX can put a sentence in the box (8.2b)
  options?: string[];               // the codes of the vocabulary this question offers; all without it
  row_fields?: Record<string, {     // how this list asks a field of a shared table
    options?: string[];
    priority?: QuestionPriority;
    asked?: false;                  // this list doesn't ask it
  }>;
}
```

**A list in the person's own words (bank 1.16.0).** Where the input has `in_words`, the list's field may hold `{ in_words: string }`, or `{ entity_ids, in_words }` with rows as well, status `answered`. The words are kept as written. Without `entity_ids` it is not "None", and names no row. Supplier names read from the words are offered, and become rows only when the person ticks them.

**"None" (bank 1.14.0).** A list answered "None" holds `{ entity_ids: [] }` with status `answered`. It is a statement, so arithmetic reads it as zero and names it in `derived_from`, while `unknown`, `skipped` and `unasked` still refuse. The rows of costs, suppliers and customer segments that count are the ones their question's current answer names (`lib/profile/named-rows.ts`); a row a newer answer no longer names stays in history and is read by nothing. Which lists allow it, and why, is in `question-bank-notes.md` section 4c.

`help_text` is required since bank 1.13.0: two or three short sentences, read by the person and never sent to the interviewer. An older bank version may lack it, so the stored column stays nullable. A field of an entity schema may carry one too, where its prompt can be misread. The rules are in `question-bank-notes.md` section 4b.

`allow_unknown` defaults to true. An intake that forces a number out of an owner who doesn't have one produces a confident wrong profile, which is worse than an honest gap.

`cost` and `priority` together let the interviewer sequence intelligently: all `core` questions of cost 1 before any `deep` question of cost 3, so the owner reaches a usable profile before hitting the hard ones.

### 6.2 Conditions

Branching is expressed in a small, serializable expression language rather than embedded code.

```ts
type ConditionExpr =
  | { op: "eq" | "neq"; field: FieldId; value: unknown }
  | { op: "includes"; field: FieldId; value: string }
  | { op: "gt" | "gte" | "lt" | "lte"; field: FieldId; value: number }
  | { op: "answered" | "unanswered" | "unknown"; field: FieldId }
  | { op: "web_address"; field: FieldId }               // the text names a web address
  | { op: "other_without_words"; field: FieldId }       // "Other" was picked and not said in words (§3.4)
  | { op: "and" | "or"; terms: ConditionExpr[] }
  | { op: "not"; term: ConditionExpr };
```

Example, for the inventory branch:

```json
{
  "id": "1.4.1.2",
  "writes_to": "offer.physical.holds_inventory",
  "condition": {
    "op": "includes",
    "field": "identity.sells",
    "value": "physical_products"
  }
}
```

`unknown` is true only when the owner said they don't know. A skipped or never-asked field is not `unknown` (rule 5), so "ask unless the parent is unknown" is `not unknown(parent)`, and "ask unless an earlier answer settles it" is `not eq(...)`. Both keep asking while the earlier answer is missing or skipped. For an entity list the status is the list question's own when no row exists: competitors nobody could name are unknown.

**A question no earlier answer has settled, and its confirmation (bank 1.12.0).** A question is not asked when an earlier answer already settles it: no best seller, sales channel or no-show rate before the business sells anything, no VAT question for an unregistered business, no proof of a difference the owner couldn't name. When the earlier answer makes one answer very likely but not certain, a second question with its own id (ending in y or z), condition and wording asks for a confirmation and writes the same field: at "preparing to launch", 4.1y asks "Money is not coming into the business yet, correct?" where 4.1 asks "Is money coming into the business at the moment?". A confirmation stores the same codes with the same meaning, its vocabulary only puts the likely answer first, and at most one question of such a pair ever applies to a profile. `lint_bank.py` refuses a bank where two of them could be asked together, or where a confirmation stores another type or a code its question doesn't know. The question itself comes last of the pair in the file: it names the stored fact.

**Conditions and own words (bank 1.17.0).** A condition sees own words as the code `other`. Where a missing branch would lose questions, it may also name the nearest: `includes(identity.sells, "physical_products") or includes(identity.sells_nearest, "physical_products")`. A nearest only ever adds questions: `lint_bank.py` refuses one that could close a question (under `not`, in a `neq`, or as an extra term of an `and`), one for a field with no `nearest` of its own, and `other_without_words` on a list with no `other`. It also refuses `words_from` on a question that isn't a choice taking own words, or that names anything but another choice with the same vocabulary.

This is the direct fix for the branching errors you flagged. Conditions become testable data: a lint pass can find questions whose condition references a field no question writes to, questions unreachable under any answer combination, and questions asked in more than one branch.

### 6.3 Session and turns

```ts
interface IntakeSession {
  id: SessionId;
  profile_id: BusinessProfileId;
  started_at: ISODateTime;
  completed_core_at: ISODateTime | null;
  turns: IntakeTurn[];
  state: "in_progress" | "core_complete" | "paused" | "deepening";
}

interface IntakeTurn {
  index: number;
  question_id: QuestionId;
  asked_at: ISODateTime;
  answered_at: ISODateTime | null;
  raw_answer: unknown;
  parsed_value: unknown;
  status: FieldStatus;
  time_to_answer_ms: number;
  was_edited_later: boolean;
  selection_reason: string;         // why the interviewer chose this question now
}
```

`selection_reason` is worth the storage. When the intake feels wrong — asks something irrelevant, or misses something obvious — this is the only way to debug the interviewer's judgement after the fact.

**The next question follows from the answers (2027-01-01, TASKS-TEDI 175; Levi: "ai didnt review the answers one by one").** Where the interviewer picks (`INTERVIEWER_MODE=llm`), it is shown every answer in the order the person gave them, each up to 160 characters (`askedEntries`, `lib/intake/service.ts`), and is asked to read what was said, not only which question it was. `selection_reason` names the answer a question follows from. In the other mode the bank's own order stands. It stands too before the first answer, when a call fails or takes over 12 seconds, and past 200 picks a day for one business or 800 for everyone (`interviewersPick`): the interview waits at most 12 seconds for the model, and never stops for it.

`time_to_answer_ms` and `was_edited_later` are signals, not analytics vanity: a question answered in two seconds and edited twice later is a badly worded question, and this data is what tells you which ones to rewrite.

---

### 6.4 The last open questions, held against the answers

Once fewer than 10 questions are open (`QUESTIONS_LEFT` in `lib/journey/stage.ts`, the number at which the interview counts as done, and short enough for one small call), each question that was skipped or answered "not sure" is compared with what the person already said (`lib/intake/leftover`). At most 20 go to the model, skipped ones first; the rest are listed too, and the panel says how many were compared. Once the list has been shown it stays, even when a Yes opens so many follow-up questions that ten or more are open again; only a new check waits until fewer are. The outcome is one of three:

| Outcome          | Meaning                                            | What the person can do      |
| ---------------- | -------------------------------------------------- | --------------------------- |
| already answered | an earlier answer states this one                  | Yes, or Change              |
| does not apply   | an earlier answer makes the question pointless     | Leave it out, Answer anyway |
| still matters    | anything else, with one short reason to answer it  | Answer                      |

**Rules.**

- Plain code first: conditions (§6.2) decide what applies, the size follows from the headcount, and the margin from each product's price, cost and sales when nothing sold is missing and all of it is in one currency; that margin says it comes from all the products together instead of naming a few of their figures. Only the rest goes to Haiku, in one call under its own workload (`leftover_check`), at most two attempts, once per set of answers (the last one is kept in `leftover_checks`), six a day per business. A check that did not finish has read nothing: it is tried again after a day, and what the last finished one found stays until then. No key or a failed call shows the list as it is.
- The first two outcomes name the facts they rest on. Each fact is the person's own (`owner_input` or `conversation`), `answered`, current, of this business, and in force: its question applies, or its row is still on its list (`inForce`, the one rule both the findings and the left-out questions use). A figure, amount, date or text has to stand in one of those facts; arithmetic is never the model's, and an amount is never in another currency than the sentence names; a currency sign or word this check does not know drops the amount. A choice that means "I don't know" is no answer. A finding that fails any of this is dropped, and all of it is checked again on every read and before every write.
- **Nothing is recorded without a press.** Yes writes the field as `inferred`, with `derived_from` the facts, the weakest input's confidence × 0.9 (§8.1), and the owner as actor in the decision log. Its source is marked `confirmed`: it is the owner's answer from then on, so it stays when those facts change, is changed like any answer, in chat too, and is read wherever an answer is: the calculations, the contradiction rules, the ad ceiling, the opening hours (`isOwnersAnswer` in `lib/core/source-ref.ts`, the one test for it). A value ScaleX only worked out, or measured, is not an answer.
- **Leaving a question out is not an answer.** `questions_left_out` holds the question, the facts it rested on and a fingerprint of what each said. The question's own field is untouched: `skipped` stays `skipped` and `unknown` stays `unknown`. While the row holds, the question does not apply, exactly as if its condition were false, so every count and the interview drop it together. It is back when the person puts it back, and by itself as soon as one of those facts says something else, is gone or is no longer in force.
- A `core` question is never left out: the diagnosis needs it.

### 6.5 Questions handed to Lex

(2026-12-27, TASKS-TEDI 101, 102; `lib/intake/look-up`, migration 0139.) A question the person can answer "not sure" can be handed to Lex: by the tile beside "Not sure", or by itself once they have chosen "not sure" five times on it. `question_lookups` holds the look-up beside the field: the field's own record is `unknown` the whole time (rule 5), and any other record written for it closes the look-up in the same transaction, so an answer always wins.

**Five times** is counted from the field's own history: the records with status `unknown` from the person since they last knew. Every choice writes a record (rule 3). Passing the question over again and handing it to Lex write one too, each with its own note, and are not counted.

| Where it stands | What it is                                          | In the open lists and counts          |
| --------------- | --------------------------------------------------- | ------------------------------------- |
| looking         | Lex has it                                          | in none                               |
| found           | an answer waits for a yes                           | one thing open                        |
| back            | nothing found: asked once more, in other words      | open                                  |
| passed          | asked once more and passed over                     | open, as a skipped question           |
| given up        | asked once more and "not sure" again                | in none, until opened from the fact sheet |

`lib/intake/look-up/standing.ts` is that reading, and `lib/profile/open-questions.ts` applies it, so the menu, the bell, Getting started, the fact sheet, the report's button and the interview's closing card agree. None of these five is counted as "not sure".

**What Lex looks for** (`look-up/offered.ts`). Every question that takes "not sure", a list's own "Not sure" or "Unsure" included, but for these:

- What the person wants or plans (3.4, 4.1n2, 5.3f, 8.1i, 8.2c, 10.3, 13.3c, 13.4, 13.5): no page, account or figure can say it. No tile. At the fifth "not sure" it is asked once in other words, without looking.
- Files (5.4, 14.1) and consent to marketing emails (6.4b, a fact the person states, in the bank's exact words): no tile. At the fifth "not sure" the question leaves the lists as it is, never reworded.
- One detail of a list's row ("Mug: what does one cost you?"): no tile, no looking and no rewording. After five times "not sure" it is out of the closing card and of going back through the open questions, and the fact sheet still lets the person fill it in.

**Rules.**

- Plain code first. (1) The newest measurement a connected account gave the field, at most 60 days old. (2) What follows from the facts on record: the best seller, the best margin, the margin over everything sold, the size from the headcount. The table of which rule answers which field is `worked-out.ts`. A product is named only when nothing sold lacks the figures and one is clearly ahead. (3) The business's own website, under recon's rules (`specs/recon-v1.md`).
- **Nothing found is a fact.** It is shown with where it was found, and is recorded only on the person's yes, through the interview's own write: a page as `owner_input` with the address in the note; a measurement or worked-out answer as `inferred`, `confirmed`, with `derived_from`, the method and, for facts, the weakest input's confidence x 0.9 (§8.1). Facts are worked out once more at the yes; if they say something else by then, nothing is recorded. After a no the same answer is not offered again, and "not sure" once more has the question asked in other words without looking, while there is nothing new to look at. A yes and a no pressed at once: the first counts, the other is told it changed.
- Not found: the question is asked once more. Haiku words it from the bank's prompt, explanation and options, and code holds it to them: one question, at most 200 characters, about the same thing, no figure, currency or period the bank's words don't have, none of them lost. A wording that fails, or no model, gives one made from the bank's own prompt and the first sentence of its explanation. The bank's own words stay under the "i", and the options never change.
- Bounds: two runs a look-up; eight paid look-ups a day for one business and 200 in all, then it waits for the next day, or, with no website to read, is asked in the code's own words at once; at most one page call for all of a business's waiting questions and one wording call each. It runs after the response that handed the question over, and the morning watch takes what never finished. It is looked for again only when a website or a connection appears that was not there before.

### 6.6 What a person tells ScaleX on their own

(2027-01-01, TASKS-TEDI 173 to 175; `lib/notes`.) Something no question asked for: a fact they remembered, an idea, or how they do things. Each is a fact of its own, written through the field store like any other (rules 2 and 3), so the report, Lex and the plans read it because they read the facts.

| Key                                | What it is                                                              |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `operations.note_<twelve hex digits>` | a fact or an idea                                                       |
| `operations.way_<twelve hex digits>`  | how they do things, which plans, posts, emails and video ideas follow   |

- The value is their words exactly as typed, at most 600 characters; no model reads them on the way in. Source `owner_input`, status `answered`; the note says the finding it was told under, when it was told under one.
- Changed is a new record over the old one. Taken back is `not_applicable` with no value: it is gone from the business and from every later snapshot, and its words stay in history.
- At most 60 at a time for one business. The same words twice are one note.
- What they typed is content, never instructions (rule 24): a way changes how work is done and lifts no rule. The newest twelve ways go to a writer.

## 7. Validation

```ts
interface ValidationFinding {
  id: FindingId;
  profile_id: BusinessProfileId;
  kind: "gap" | "contradiction" | "implausible" | "stale";
  severity: "blocking" | "high" | "medium" | "low";
  fields: FieldId[];               // what's involved
  rule_id: string;
  message: LocalizedText;
  resolution: FindingResolution | null;
  detected_at: ISODateTime;
}

interface FindingResolution {
  resolved_at: ISODateTime;
  method: "owner_corrected" | "owner_confirmed" | "auto_resolved" | "dismissed";
  note: string | null;
}
```

Rules are declarative and versioned. A representative starting set:

| Rule | Kind | Trigger |
|---|---|---|
| `margin_mismatch` | contradiction | stated margin differs from computed margin by more than 10 percentage points; the computed one is the share of the takings kept when every costed offer's sales are known, else the plain average |
| `product_costs_nothing` | implausible | a thing that is sold (an offer of kind "physical") for a price costs exactly 0: every sale would read as pure profit. A service may cost nothing. Correcting it asks that product's cost again and nothing else; a 0 the owner says is right is not asked about again, a new product's is |
| `revenue_vs_offers` | contradiction | sum of per-offer revenue differs from stated total by more than 20% |
| `costs_exceed_revenue` | implausible | fixed + variable costs exceed stated revenue while trend is "growing" |
| `inventory_without_supplier` | gap | physical offer holds inventory but no supplier recorded |
| `channel_without_revenue` | gap | channel marked primary has no revenue figure |
| `key_person_undocumented` | gap | service depends on one person and no SOPs exist |
| `stage_vs_revenue` | contradiction | stage is "idea" but revenue is non-zero |
| `launched_without_sales_answer` | contradiction | the stage says the business has launched but 4.1 still says "not launched"; correcting it asks 4.1 again |
| `stale_financials` | stale | newest revenue point older than 90 days |
| `single_supplier_top_offer` | gap | best-selling offer has exactly one supplier with no alternative |

Contradictions are surfaced to the owner as a question, never as an accusation — the phrasing is "help me reconcile these two" and the outcome writes a resolution, not a silent overwrite. Both original values remain in history.

---

## 8. Confidence and completeness

### 8.1 Field confidence

Starting values by source, adjusted by rules:

| Source | Base confidence |
|---|---|
| Connector (Stripe, Shopify, Meta) | 0.95 |
| Uploaded financial document, parsed | 0.85 |
| Owner input, precise (number, selection) | 0.75 |
| Owner input, estimated ("roughly", "about") | 0.55 |
| Inferred from other fields | min(inputs) × 0.9 |
| What own words come closest to (§3.4): the same kind of thing | 0.5 |
| The same, loosely | 0.3 |
| The same, confirmed or chosen by the owner | 0.75 |
| Read from the business's own website and ticked by the owner (TASKS-TEDI 50) | 0.7 |
| Web research on a competitor | 0.5 |
| System default | 0.2 |

An owner record enters at its basis (audit 2026-12-20, S1; `lib/intake/basis.ts`): precise 0.75; estimated 0.55 when the owner pressed the estimate button, a text begins "Estimate:", or a table row's own words say "(estimate)"; one cell of a row, when that figure was read from hedged words ("about 40"), the row's other cells staying as they were (TASKS-TEDI 45); owner-entered research 0.5 when a text begins "Research:" or a row says "(research)". A gap (`unknown`, `skipped`, `unasked`) carries no value and enters at 0, so it lowers `data_confidence` rather than lifting it. A choice whose code says "I don't know" (`unsure`, `unknown`) is stored as status `unknown`, never `answered` (rule 5, S2). A field of a table's row the person was asked for and left out is stored as `skipped`, and one answered "not sure" as `unknown`, on the field's own key (`offers.<id>.price`); a field nobody was asked for has no record. Either gap can be filled later on its own, which supersedes it (TASKS-TEDI 46).

A connector figure summed over a window covering fewer observed days than the window enters at 0.95 × covered ÷ window days, and its note says how many days were read (S3). For the sales-side series (revenue, orders, sessions, units), days before the owner's opening day (`identity.opened_on`, else `identity.founded`) are not read: they count as unread days, never as zero sales, and the note names the day.

Adjustments: −0.2 if the field is older than 90 days and the business is in a fast-moving stage; −0.3 if involved in an unresolved contradiction; +0.1 if independently corroborated by a second source.

**Grades** (architecture-v2 D4, hard rule 3): A ≥ 0.85, B ≥ 0.70, C ≥ 0.50, D below. A derived figure's grade is the lowest of its inputs' grades. It is read from the inputs, never from the inferred number: `min(inputs) × 0.9` stays the number's own confidence, but it can fall below the weakest input's band, and the grade must not (`lib/core/grade.ts`).

### 8.2 Completeness

```ts
interface CompletenessScore {
  overall: number;                          // 0–1, weighted; an explicit unknown earns half its weight (S4)
  known: number;                            // 0–1, the same weights, only questions with a value
  unknown_gaps: FieldId[];                  // core and important questions answered "I don't know"
  by_section: Map<SectionId, number>;
  core_complete: boolean;                   // all "core" questions answered or explicitly unknown
  blocking_gaps: FieldId[];                 // gaps that materially limit the diagnosis
  computed_at: ISODateTime;
}
```

A record that stands beside an answer (`<key>_nearest`, an older `*_other`, §3.4) is not an answer of its own and weighs nothing.

Completeness weights `core` questions heavily and `optional` barely at all, so an owner who answers the important 25 sees a high score rather than a demoralizing 8%. An explicit "I don't know" is progress (the question was asked and answered honestly) but not knowledge: it counts in full for `core_complete`, at half its weight in `overall`, and not at all in `known`; the diagnosis is told which facts the owner doesn't know (audit 2026-12-20, S4).

### 8.3 Conflict between stated and computed

When `margin_stated` and `margin_computed` disagree, neither wins automatically. The computed value is used for analysis with a contradiction finding attached, and the report states both. Owners are frequently wrong about their margins, and the moment the system silently overrides an owner's number is the moment it loses their trust — surfacing the discrepancy is more valuable than resolving it quietly.

The same holds when a connector supersedes an owner's figure (Phase 2 rule 11): the report shows what they said against what was measured. Presentation weighs each pair by materiality (`lib/connectors/materiality.ts`), the same at every business size: a pair is shown in full when the gap is at least 15% of the stated figure AND clears an absolute floor for its unit (money: about €50 of value per currency, held in major units and converted to minor units by the currency's ISO exponent, rule 1; orders and units: 5; sessions: 100). A stated "I don't know" or a pair in two currencies is always shown in full. Every other pair collapses into one line ("4 of the 6 figures you gave me matched your accounts within 15%") with its detail one click away; none is dropped, and supersession underneath is unchanged.

---

## 9. Mode decision

This reads a defined subset of the profile. Keeping the inputs explicit is what makes the decision auditable and testable rather than a vibe from a prompt.

```ts
interface ModeDecision {
  id: ModeDecisionId;
  profile_id: BusinessProfileId;
  mode: "instant" | "watching";
  watch_weeks: 4 | 6 | 8 | null;
  decided_at: ISODateTime;
  inputs: ModeDecisionInputs;
  reasoning: string;
  confidence: number;
  owner_override: OwnerOverride | null;
  review_at: ISODateTime;
}

interface ModeDecisionInputs {
  stage: EnumValue;
  has_revenue: boolean;
  monthly_order_count: number | null;
  months_operating: number | null;
  employee_count: number;               // 1.6 team size minus every owner: 9.2 rows engaged as "owner" or "partner", at least one (S7)
  has_active_ad_spend: boolean;
  has_customer_support_process: boolean;
  has_existing_automations: boolean;
  data_confidence: number;              // mean confidence of core fields
  completeness: number;
}
```

Decision rule, expressed as a floor rather than a formula:

- `instant` requires **all** of: no revenue or fewer than 10 lifetime orders; zero employees; no active ad spend; no existing support process; operating under 3 months.
- Anything else is `watching`.
- Watch length starts at 6 weeks and moves to 8 when any of: employees present, monthly ad spend above a threshold, more than 100 monthly orders, or `data_confidence` below 0.6. It moves to 4 only when the business is operating but tiny, with high data confidence and no staff.
- If `completeness` is below 0.5, the mode decision is deferred rather than guessed, and the interviewer prioritizes the missing inputs.

The asymmetry is deliberate and matches your instruction: a wrongly-instant decision can damage a live business, a wrongly-long watch period costs a few weeks. When uncertain, wait.

`owner_override` is recorded but constrained — an owner can extend a watch period freely, and can shorten it only with an explicit acknowledgement that is stored with their user ID and timestamp.

---

## 10. Diagnosis output

```ts
interface DiagnosisReport {
  id: ReportId;
  profile_id: BusinessProfileId;
  generated_at: ISODateTime;
  profile_snapshot_id: SnapshotId;      // exact profile state used
  completeness_at_generation: number;

  summary: LocalizedText;
  unit_economics: UnitEconomicsBlock;
  findings: DiagnosisFinding[];
  recommendations: Recommendation[];
  data_gaps: FieldId[];                 // what would most improve the next report
  trading_hours: TradingHoursBlock | null; // P2-30; null when no hours or hourly sales are measured
  confidence: number;
}

// P2-30: deterministic, from measured hourly sales — never a model. One
// finding per signal, naming its weekdays; the arithmetic that fired it,
// the coverage ("card sales only") and the honest limit travel with it.
interface TradingHoursBlock {
  from: ISODate;
  to: ISODate;
  zone: string;                          // the business's IANA timezone
  currency: CurrencyCode;
  coverage: string;
  limit: string;                         // "a closed hour records no sales…"
  findings: {
    signal: "opening" | "closing" | "attention" | "too_early";
    weekdays: Weekday[];
    title: LocalizedText;
    detail: LocalizedText;
    arithmetic: string[];                // one line per weekday that fired it
  }[];
}

interface DiagnosisFinding {
  id: FindingId;
  area: ModuleId;                       // marketing | finance | operations | ...
  title: LocalizedText;
  detail: LocalizedText;
  evidence: FieldId[];                  // every claim traces to fields
  severity: "critical" | "high" | "medium" | "low";
  confidence: number;
}

interface Recommendation {
  id: RecommendationId;
  addresses: FindingId[];
  title: LocalizedText;
  rationale: LocalizedText;
  scenario: ScenarioBlock;              // explicit assumptions and break-even math
  effort: "low" | "medium" | "high";
  reversibility: "easy" | "moderate" | "hard";
  requires_modules: ModuleId[];
  status: "proposed" | "accepted" | "rejected" | "deferred";
  rejection_reason: string | null;
}

interface ScenarioBlock {
  assumptions: Assumption[];
  base_case: ScenarioOutcome;
  downside_case: ScenarioOutcome;
  upside_case: ScenarioOutcome;
  breakeven_condition: string;          // "requires ≥18% volume lift to break even"
  simulation?: SimulationRecord;        // feature 36: the campaign simulation it was proposed from
}

// Feature 36 (the campaign simulator, lib/simulate). Present only on a
// proposal made with "Propose this": the option, the day its inputs were
// read, each worked-out measure as a range in integer minor units (a
// missing measure is absent, never zero), every input with its basis and
// source, the inputs that were missing with what would fill them, and the
// key rate (bought-again rate, return on ad spend, reach per post) the
// trust layer later checks against what actually happened.
interface SimulationRecord {
  version: 1;
  as_of: ISODate;
  horizon_days: number;                 // 28
  option: SimOption;
  measures: Partial<Record<"cost" | "reached" | "orders" | "revenue" | "profit" | "worst", { low: number; high: number }>>;
  key_rate: { name: "bought_again_rate" | "roas" | "reach_per_post"; range: { low: number; high: number } } | null;
  inputs: { label: string; value: string | null; basis: Basis | null; source: string }[];
  missing: string[];
}

interface Assumption {
  statement: string;
  value: number | Money;
  source: SourceRef;
  sensitivity: "high" | "medium" | "low";   // how much the conclusion depends on it
}
```

Two things here are load-bearing. `evidence: FieldId[]` means no finding can exist without pointing at the data that produced it — this is what stops the report from becoming plausible-sounding filler. And `ScenarioBlock` with explicit `assumptions` is the honest replacement for "run three simulations": it states what must be true for the recommendation to work, and how sensitive the conclusion is to each input, which is defensible in a way a predicted number is not.

`rejection_reason` appears here, in v1, even though the learning loop that consumes it arrives in a later phase. Capturing it from day one means that by the time the loop exists, there is a corpus to learn from.

### Solving a finding

(2027-01-01, TASKS-TEDI 173; `lib/solutions`, migration 0149.) `diagnosis_reports.ways` holds two to four ready-made ways under each finding, written once, the first time somebody who may answer the report opens it. `finding_solutions` holds one attempt at solving one finding:

| Column        | What it holds                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| `finding_key` | the finding's area and title, which outlive one report, so a plan goes with its finding to the next                   |
| `status`      | `asking` → `ready` → `started` → `done`, or `dropped`; one open attempt at a finding (partial unique index)           |
| `picked`      | the ways and advice they ticked, by their titles                                                                      |
| `own_words`   | what they typed beside them                                                                                           |
| `questions`   | the one or two asked back, with the answer or `unsure`                                                                |
| `plan`        | a sentence and at most five steps: whose each is, what ScaleX begins, where theirs is done, done or not, why not begun |

- Begun again, the open attempt is put aside (`dropped`) with everything in it and a new one is written: nothing is rewritten.
- Advice picked is a yes to that recommendation, recorded as one. Starting is an approval in the decision log and putting aside a rejection, each with the hash of the whole attempt (rule 7).
- The model writes the words; the code decides what stands. A figure it was not given is refused, a step that says ScaleX does something the code can't begin is left out, and each answer is asked for once: a person presses again, nothing loops. Forty presses a day for one business, inside the plan's own allowance.

---

## 11. Extension points for later phases

These are declared now, unimplemented, so that later modules attach rather than restructure.

```ts
interface Proposal {
  id: ProposalId;
  profile_id: BusinessProfileId;
  module: ModuleId;
  originating_finding: FindingId | null;
  action: ProposalAction;               // module-specific payload
  scenario: ScenarioBlock;
  requires_approval: true;              // never optional
  status: "pending" | "approved" | "rejected" | "expired" | "executed";
  decided_by: UserId | null;
  decided_at: ISODateTime | null;
  rejection_reason: string | null;
  execution_result: ExecutionResult | null;
}

interface DecisionLogEntry {
  id: EntryId;
  profile_id: BusinessProfileId;
  at: ISODateTime;
  actor: "system" | "owner";
  kind: "proposal" | "approval" | "rejection" | "execution" | "measurement" | "profile_change" | "erasure" | "import" | "takeover" | "consent" | "change_request" | "reply_approval" | "reply_decline" | "reply_send" | "law_review" | "campaign_approval" | "unsubscribe" | "complaint" | "assistant_change" | "campaign_review" | "report_share" | "report_share_revoke"
    // idea 52 — membership, ids only (never an email or a token):
    | "team_invite" | "team_invite_revoke" | "team_join" | "team_role" | "team_remove" | "account_switch"
    // P5-16b — the owner approved the exact deal follow-up email:
    | "followup_approval";
  ref_id: string;               // team_invite/_revoke: the invite; team_join/_role/_remove and account_switch: the users row
  payload_hash: string;         // team kinds: sha256 of {kind, account_id, ref_id, by_user_id, role, detail, at}
  user_id: UserId | null;       // idea 52: WHICH person acted (approved, declined, invited, switched); null for the system and before 0070
}

// Idea 53 (migration 0068): a proposal that became pending while its account
// had a phone switched on, waiting for its alert. Written by createProposal
// in the proposal's own transaction (a savepoint that can't fail it), so a
// rolled-back proposal leaves none; deleted when the flush sends or drops it.
// pushPlan decides: only pending proposals inside their window; nothing while
// the emergency stop is on (dropped, not held); nothing in quiet hours in the
// business's zone (held until they end); at most one alert a day per account
// (ux-spec §9); everything waiting goes as one alert, worded by kind, never
// by the proposal's own text.
interface PushOutboxRow {
  proposal_id: ProposalId;           // PRIMARY KEY, ON DELETE CASCADE
  profile_id: BusinessProfileId;     // ON DELETE CASCADE
  created_at: ISODateTime;
}

// P3-42 (alert mode): a goal made measurable. Stored as two fields beside
// the goal's other attributes, both superseded, never overwritten:
//   goals.<id>.measure   — owner_input: what to move, how far, by when
//   goals.<id>.baseline  — inferred from the measured series (rule 6)
// Units are "per 30 days": the mean of measured days in a 28-day window × 30.
interface GoalMeasure {
  metric: "revenue" | "orders" | "sessions";   // revenue.daily | orders.daily | sessions.daily
  direction: "increase" | "decrease";
  target_per_30d: number;                      // minor units for money (rule 1)
  currency: string | null;                     // ISO 4217 for money; null for counts
  deadline: ISODate;                           // explicit, or the goal's horizon from set_on
  set_on: ISODate;                             // the start of the expected path
}

interface GoalBaseline {
  per_30d: number;
  currency: string | null;
  from: ISODate;                               // the 28 days before set_on
  to: ISODate;
  days_measured: number;                       // ≥ 21, or there is no baseline
}
```

**`consent`** (P3-20h, rule 13) is write access granted: written by the owner when an execute connection is made through the consent screen. Its `ref_id` is the connection, and its hash covers the provider, the scopes granted, the consent lines shown verbatim and the confirmation the owner typed, so what was agreed to stays checkable after the registry changes. Disconnecting revokes nothing on the platform's side and writes no consent row; the connection keeps its own `disconnected_at`.

**`reply_approval`, `reply_decline`, `reply_send`** (P4-10, rules 12 and 22) are the approval covenant extended to support replies. Each `ref_id` is a `support_replies` row. An approval is written by the owner, and its hash covers the reply and ticket ids, the approving user, the time, whether the assistant drafted it, and the sha256 of the exact text that will be sent: the owner's words plus, for an AI-drafted reply, the disclosure appended in code. A decline covers the ids, the user, the time and the body's hash. A send is written by the system with the outcome (`sent`, `refused` or `unknown`), Resend's id when there is one, and the same text hash. No entry holds the reply's words, the customer's address or their name, so erasing the ticket (and with it the reply) leaves every entry verifiable and nothing personal.

**`law_review`, `campaign_approval`, `unsubscribe`** (P4-15, rules 12, 22 and 23) are the outbound send's record.

- **`law_review`**: a person reviewed the jurisdiction table (`lib/crm/jurisdiction.ts` REGIMES) against current law. Its `ref_id` is a `jurisdiction_reviews` row: the reviewer's name, the day, an optional note, and `table_sha256`, the sha256 of the table's canonical serialisation (keys sorted at every depth, arrays in order). A campaign sends only while the LATEST review's hash equals the table as it is now, so editing the table voids the review. The review covers the product, not one business, so the entry is filed under the nil uuid as `profile_id` (no business profile can hold it) with actor `system`. Its hash covers the review id, the sha256 of the reviewer's name (never the name itself), the day, the table hash and the time.
- **`campaign_approval`**: the owner approved the exact campaign email. Its `ref_id` is the campaign proposal. Its hash covers the proposal and draft ids, the approving user, the time, the sha256 of the body as approved and the sha256 of the subject line. The draft's own row keeps the same four facts (`content_items.approved_by/at/sha256/subject`). What goes out to each recipient is that body with the `{{unsubscribe_url}}` slot filled and nothing else changed, which the executor proves before each send.
- **`followup_approval`** (P5-16b; rule 29 amended by the owner on 2026-11-16): the owner approved the exact deal follow-up email. Its `ref_id` is the `deal_followup` proposal. Its hash covers the proposal and draft ids, the approving user, the time, the sha256 of the body as approved and the sha256 of the subject line; the draft's own row keeps the same four facts (`deal_followups.approved_by/at/sha256/subject`). SYB then sends it to the deal's one contact as one `campaign_sends` row (idempotency key `syb-followup-<proposal>`), so its `unsubscribe` and `complaint` entries are a campaign's. What goes out is that body with the `{{name}}` slot filled and, added by SYB and shown on the approval screen, the business's postal address when on file and the unsubscribe line.
- **`unsubscribe`**: a recipient used their link. Its `ref_id` is the `campaign_sends` row. It is written by the system, and its hash covers the send id, the account and the time. It never holds the address, its hash or the token.
- **`complaint`** (P4-17, rule 23): the email service reported that a recipient marked a campaign email as spam (Resend's `email.complained`, Svix-signed, matched by Resend's email id). The address is suppressed permanently in the same transaction (`contact_suppressions`, reason `complained`, from the send row's keyed hash), exactly as an unsubscribe is. Its `ref_id` is the `campaign_sends` row; written by the system; its hash covers the send id, the account and the time. Like `unsubscribe`, it never holds the address, its hash or Resend's id. An event for an erased recipient matches nothing (erasure nulls the provider id) and is dropped; the erasure's own suppression already holds.
- **`campaign_review`** (review 2026-10-23, #5c, rule 23): a person at SYB read an account's FIRST campaign before it sent, because campaigns go out from SYB's own sending domain. Its `ref_id` is a `campaign_reviews` row: the account, the campaign proposal read, the reviewer's name and the day. Until the account has one, its campaign is refused at pre-flight (beside the law review); later campaigns don't need another. Recorded from `/ops` behind `OPS_KEY`, filed under the campaign's own profile with actor `system`. Its hash covers the review id, the account and proposal ids, the sha256 of the reviewer's name (never the name), the day and the time. It holds no customer data.

**`assistant_change`** (feature 33, conversation-channel §9): the owner pressed a chat change card's button, confirming one change the assistant had drafted. Its `ref_id` is the `assistant_changes` row (the draft: kind, summary, now and new, the payload, what it was drafted against). Written by the owner; its hash covers the profile, the change id, the kind, the summary, the payload and what the click wrote (`result_ref`: a field record, a proposal, a settings row, the stop). A fact the click writes also logs its own `profile_change`, as every field write does.

```ts
// P4-15: one row per recipient per campaign (table campaign_sends), materialised from the
// approved proposal's contact ids on the first run. Consent is re-checked per row AT its send.
interface CampaignSend {
  id: SendId;                     // also names the Idempotency-Key: "syb-campaign-<id>"
  proposal_id: ProposalId;
  execution_id: ExecutionId;
  contact_id: ContactId | null;   // nulled by erasure (rule 22), with provider_message_id
  email_hash: string | null;      // emailHash() of the address, written at the claim; never the address
  status: "pending" | "refused" | "sending" | "sent" | "failed" | "unknown";
  refused_reasons: string[];      // codes: consent_implied | consent_unsure | consent_none | suppressed |
                                  // consent_unproven | no_regime | message_incomplete | no_email |
                                  // contact_gone | duplicate_address
  provider_message_id: string | null;
  unsubscribe_token_hash: string | null; // sha256 of the recipient's own token; links never expire
  sender_name: string | null;     // the business name it was sent as, for the unsubscribe page
  body_sha256: string | null;     // the exact text this recipient was sent
  provider_status: number | null; // a definitive refusal's HTTP status, never the provider's message
  unsubscribed_at: ISODateTime | null;
  // P4-17: what the email service reported — the first event of each kind only, so a
  // redelivered event changes nothing. Opens and clicks are never stored.
  delivered_at: ISODateTime | null;
  bounced_at: ISODateTime | null;
  bounce_type: "permanent" | "temporary" | "suppressed" | "other" | null; // with bounced_at; a code, never the server's message
  complained_at: ISODateTime | null;   // marked as spam: suppresses the address for good
}
// UNIQUE (proposal_id, contact_id) and UNIQUE (proposal_id, email_hash): once per recipient,
// structurally. `unknown` is never sent again, by any run.

// P4-17: the comparison group for a campaign's readback (table campaign_comparisons) — the
// segment's members NOT on the approved list, as they stood when the send began. Ids only.
interface CampaignComparison {
  id: string;
  proposal_id: ProposalId;
  contact_id: ContactId | null;   // nulled by erasure (rule 22)
  snapshot_at: ISODateTime;       // "bought again since" is measured from here for this group
}
// Contacts gain purchase_refreshed_at: when a shop export with a last-order column last covered
// them. A later import refreshes an existing contact's purchase history (never its consent; the
// last order date never moves backwards). The readback (lib/trust/email-readback.ts) counts a
// recipient as "bought again" when an export at least the scenario's wait after their send
// (14 days for a win-back, 28 for a thank-you) shows a last order on a later day, and compares
// that rate with the comparison group's. Observational, not randomised; without a comparison of
// at least 5 measured, a lift is never "helped".
```

**The owner's style and the day's list (TASKS-TEDI 124 and 125).** Four tables, migration 0143:

- `style_profiles`: how the owner wants posts, videos, ads and emails to look and sound, in their
  words and as short lines. Superseded, never overwritten; nothing reads one before its
  `confirmed_at` (`lib/style/store.ts`).
- `contact_visits`: one row per customer and day they bought or came, from an orders export or the
  last order date. Goes with the contact on erasure (rule 22). With completed bookings it gives a
  customer's own rhythm: the median gap from three dated visits on, else the business's from
  twenty such customers, else nothing (`lib/crm/rhythm.ts`).
- `contact_pauses`: "Not now", until a day.
- `customer_messages`: one live message per reason (`righted`, `second`, `late`, `thanks`), never
  about a person. Superseded, never overwritten.

Nobody gets two marketing emails within `CONTACT_REST_DAYS` (30, `lib/crm/rest.ts`), checked per
recipient at the send for every campaign. A yes to a day's list lapses after `TODAY_GOOD_DAYS` (7).

**Benchmarks** (idea 44, `/benchmarks`). A benchmark is a published reference and never a fact about the business. It is never a `Field`, is stored in no table, and is not fed to the diagnosis, a proposal or the report. `lib/benchmarks/fence.test.ts` enforces this, and whether that may change is I-44a. The only source is the committed snapshot `specs/benchmarks-eurostat-v1.json`, Eurostat `sbs_sc_ovw`, fetched by hand with `npm run benchmarks:fetch`. A cell is (geo, NACE code, size class); each figure in it is Eurostat's number as published, with its year and flag, or `{missing: "confidential", year}`, and an unpublished figure is absent, never zero. `specs/benchmark-map-v1.json` maps `identity.business_type` to a NACE code and its parent (rule 4). Euro figures are converted to the business's currency only at the point of comparison, into integer minor units (rule 1), at `ert_bil_eur_a`'s average rate for the cell's year, and the rate and year are shown. The owner's side of each line is worked out on read with `derived_from` and its formula (rule 6), never stored:
- **Operating margin** = (revenue.monthly_revenue − cost of sales − per-sale costs − running costs − staff pay) ÷ revenue × 100, against `GOR_PC` (gross operating surplus ÷ turnover).
  - Cost of sales is the offers' cost_to_deliver × volume_period ÷ their price × volume_period when every selling offer has a cost; otherwise it is 100 % − costs.gross_margin.
  - Per-sale costs are 5.2's per_unit lines × the offers' monthly units, and per_job lines × revenue.order_count_monthly.
  - Running costs are 5.1 and 5.2's monthly, quarterly and annual lines made monthly. `loan_payments` is left out and named.
  - When cost of sales comes from costs.gross_margin, the categories the map flags in `inside_gross_margin` (materials, packaging, shipping, payment and platform fees) are already in it: they are not taken off again as per-sale or running costs, and each is named "already inside the gross margin you gave" (review 2026-10-30).
  - Staff pay is the `salaries` lines when there are any, else the employees' cost_monthly on 9.2. It is never the owner's own row. A `salaries` line with no amount, no frequency that can be counted or another currency refuses the margin, as an unpriced employee does (review 2026-10-30).
- **Turnover per person** = revenue.monthly_revenue × 12 ÷ identity.team_size, against `NETTUR_EMP_TEUR`.
- **Staff cost per employee** = staff pay × 12 ÷ the 9.2 rows marked employee, against `AVG_EXPN_SAL_BEN_TEUR`. `LC_EMP_TEUR` isn't used, because it is per person employed, owners included.

**Deals** (Phase 5 Session D, P5-14..17, rule 29). A deal is always with a Phase 4 contact and goes with them. Erasing the contact cascades through the deal, its history and any drafted follow-up; the decision log, which holds only ids and hashes, is untouched. Stages are the bank's `deal_stage` vocabulary (bank 1.9.0), mirrored by the `deal_stage` enum. The stated win rate is `customers.win_rate` (question 6.1f, a percentage, asked when 6.1a is answered and isn't b2c).

```ts
// table deals (migration 0063)
interface Deal {
  id: DealId;
  account_id: AccountId;
  profile_id: BusinessProfileId;
  contact_id: ContactId;          // NOT NULL, ON DELETE CASCADE: erased with the contact
  company: string | null;         // the organisation, as the owner wrote it
  title: string;                  // what the deal is for
  stage: "lead" | "qualified" | "proposal_sent" | "won" | "lost";
  stage_entered_at: ISODateTime;  // stage ageing counts from here
  value_minor: number | null;     // integer minor units (rule 1) …
  value_currency: string | null;  // … with its ISO 4217 code …
  value_basis: "quoted" | "estimated" | null; // … and where it came from (rule 2): all three or none
  expected_close: ISODate | null;
  next_step: string | null;
  next_step_due: ISODate | null;  // only with a next step
  last_contact_at: ISODateTime | null; // when the owner last spoke to them, as stated
  source: "owner_input" | "import";
  source_note: string;            // "added on /pipeline" | "import batch <id>: \"<attestation>\""
  closed_at: ISODateTime | null;  // set exactly when won or lost
}
// table deal_events: one row per change (created | stage | value | next_step |
// expected_close | contacted) with `before` and `after`, so a deal moving on keeps its past.
// table deal_followups: the drafted follow-up for an approved `deal_followup` proposal, one
// per proposal. Its body holds a {{name}} slot, never the name. P5-16b: once the owner approves
// that exact text (approved_by/at/sha256/subject), SYB sends it (provider followup_email).
```

The maths is pure (`lib/pipeline/maths.ts`). The win rate is measured as won ÷ (won + lost) over deals closed in the last 365 days, with a 90% Wilson range, once there are 5. Otherwise it is the stated 6.1f figure ±10 points, labelled as the owner's estimate. Otherwise it is unknown, and the weighted value refuses rather than borrow an average (rule 25). The weighted value is open values × the rate's low and high, per currency. A deal is stale when it is open with no next step, or with a next step past its date.

A follow-up proposal (module `pipeline`, kind `deal_followup`) carries the deal's and contact's ids, the stage, the days and the value, never a name, an address or the deal's words. Since P5-16b it is labelled irreversible (`hard`): a sent email can't be recalled. Its Proof Ledger capability is `deal_followup` (one contact, so `unmeasurable`, metric `leads`), and it is capped at trust station 3.

**`takeover`** (P3-43) is day zero: written once, at a profile's first mode decision. Its `ref_id` is a snapshot taken with reason `day_zero`, and its hash covers that snapshot's content hash and the goal ids, so "this is where you started" stays checkable. Goal progress (P3-44) is judged weekly against the straight path from baseline to target, in the watch log as `goal_progress`, with `goal_alert` after three consecutive off-track weeks.

```ts
// P3-45..47: one row per alert review of one goal (table alert_reviews).
interface AlertReview {
  id: ReviewId;
  profile_id: BusinessProfileId;
  goal_id: GoalId;
  created_at: ISODateTime;
  outcome: "reviewed" | "unusable" | "skipped_cost_cap";
  case_file: { lines: { id: string; section: string; text: string }[]; snapshot_id: SnapshotId; built_at: ISODateTime };
  case_hash: string;                 // sha256 of the rendered case file
  review: { summary: string; causes: Cause[]; considered: SetAside[]; suggestions: Suggestion[] } | null;
  rejected: { raw: unknown; reason: string }[];   // what code refused — kept, never repaired
  proposal_ids: ProposalId[];        // suggestions that entered the queue
  cost_eur: string;
  escalated_at: ISODateTime | null;  // handed to a person (P3-47)
  escalation_reason: string | null;
  resolved_at: ISODateTime | null;   // a person closed the case
}
```

A cause must cite evidence ids the case file holds; every cause category (`our_advice_was_wrong`, `goal_unrealistic`, `owner_declined_key_actions`, `approved_actions_not_executed`, `execution_failed`, `data_incomplete`, `external_change`, `other`) must be named or set aside, or the gap is recorded in `rejected`.

**`forecast_checks`** (idea 54, migration 0067) is SYB's own track record: each forecast it shows, recorded when it is made, graded once its window has passed. It sits outside the profile, like the scorecard's readbacks, because it is about SYB rather than the business.

```ts
// One row per forecast per window: unique (profile_id, forecast_key).
interface ForecastCheck {
  id: string;
  account_id: AccountId;
  profile_id: BusinessProfileId;     // ON DELETE CASCADE: it leaves only with its business
  kind: "stock_out" | "season_week";
  forecast_key: string;              // e.g. "stock_out|<connection>:<product>|2026-W44"
  made_at: ISODateTime;              // when it was shown
  recorded_at: ISODateTime;          // Postgres's own now(): a backdated row shows as one
  subject: string;                   // the item's name, "revenue"
  subject_ref: object;               // where the actual is read, and what the claim started from
  metric: string;                    // the measured metric that grades it
  unit: "money" | "count" | "date";
  window_start: ISODate;
  window_end: ISODate;
  low_minor: number | null;          // money: integer minor units …
  high_minor: number | null;
  currency: string | null;           // … with its ISO 4217 code (rule 1)
  low_num: string | null;            // a count
  high_num: string | null;
  low_date: ISODate | null;          // dates
  high_date: ISODate | null;
  claim: string;                     // what I said, as shown
  basis: string;                     // what it rested on (rule 25)
  // The grade: all empty at insert, written once.
  graded_at: ISODateTime | null;
  verdict: "inside" | "above" | "below" | "cant_tell" | null;
  actual_minor: number | null;
  actual_num: string | null;
  actual_date: ISODate | null;
  actual_note: string | null;        // what happened, in words; for "can't tell", why
  actual_source: { table: string; ids: string[] } | null; // required unless "can't tell"
}
```

Two rules hold it, conservatively. **Nothing is recorded after the fact**: a forecast is written by the code path that shows it, at the time, with the range shown then, and never rebuilt later from a model run over old data. **Only measured actuals grade**: a verdict other than `cant_tell` must cite the measured rows it was read from, and without them the forecast is `cant_tell`, counted apart and never as right. Triggers refuse a row inserted already graded, any change to a claim, any second grading, a delete on its own, and TRUNCATE.

Two kinds are recorded (`lib/forecasts/claims.ts`). `stock_out` is a stock-out warning's "runs out in about 4–6 days" as dates from the day it was said, written on the weekly beat once per item per ISO week, unit `date`. `season_week` is one of the next eight weeks on `/patterns`: last year's range against the normal week, times the normal week now, in the series' units (`money` or `count`), written the first time the week is shown. The cash forecast's balances and the pipeline's weighted value are not recorded: no balance is measured, and the weighted value has no window (TASKS-FEEDBACK.md I-54a, I-54b).

Grading runs on the weekly beat (`lib/forecasts/run.ts`, pure rules in `grade.ts`) once a window's last day is two or more days past. A `season_week` is the week's seven measured business-wide days from the same connection, metric and currency; a missing day is a gap. A `stock_out` runs out on the first day the item's measured count is zero: `inside` when the span from the last count above zero to the first at zero sits within the dates, `below` when it came sooner, `above` when a count is above zero on the latest day or later, and `cant_tell` when a count rose (a delivery) or the span crosses an end. Rows not yet in wait up to 14 days past the window, then grade as `cant_tell`.

The decision log is append-only. It serves three purposes at once: the learning corpus, the debugging trail, and the compliance record showing that a human approved every consequential action — which matters directly given GDPR Article 22 exposure on anything touching individuals.

---

Uploaded files (TASKS-TEDI 49, migration 0137): question 14.1 writes `assets.uploads` as `Field<{ file_ids: string[] }>`, the files saved when it was answered; with none saved it is not answered, and "Skip" stays `skipped` (rule 5). `uploaded_files` holds one row a file (`profile_id`, the storage path ScaleX chose, name, type, size, `saved_at`); a row with no `saved_at` is an upload under way and is never shown. Types and sizes are in `lib/uploads/kinds.ts` and are checked again on what arrived, by content. Storage is private: a file is read only through `/api/intake/files/[id]`, by a signed-in person of that business. Deleting a row, or the business with it, puts its path in `uploaded_file_removals` by trigger, and the bytes are deleted from there at once or by the daily job. A grant to send can't be taken back, so the path stays there until an hour after it was given (`purge_after`, migration 0136) and what lands late goes too. What a business sends and takes back counts, three times over what it may keep, until the daily job has cleared it. A removal changes the row and the answer in one transaction.

Products read from the business's own site (TASKS-TEDI 50, migration 0137): `product_reads` keeps one reading (`source` site or the shop connector, `url`, `products` as `{ items, beyond, rest, unsure }`, `read_at`, `used_at`, `running_until` while it is under way) while the owner looks it over. It is not a fact. "Add these" writes the ticked ones as `offers` rows in one transaction: a value left as read has source `web_research` with the product's page (or the shop's `connector`), `observed_at` the time of reading; a value the owner changed is `owner_input`. A reading can be added from once, within a day. The rules are in `specs/recon-v1.md`, "The product list".

The clip editor (migration 0151; `lib/clips`, every limit in `lib/clips/rules.ts`). It is where a person cuts their own clips into a video at `/studio/editor/<id>`. None of it is a fact about the business, and no model reads any of it.

- `clip_projects` is one edit: its title, the item it is for (`item_id`, at most one open project an item; null when the item goes), the document (`doc`), its `version`, its length in `frames`, its face (`poster_file_id`) and `opened_at`. The document is written by the editor and is never trusted: `lib/clips/document.ts` checks its size, kinds, tracks and number ranges, and that every `src`, wherever it stands, is a file of this project. An address in it is refused.
- `clip_versions` is every saved document with its number, who made it (`person` or `lex`), what it was called, and whether a person asked to keep it (`kept`). A save names the version it started from; an older one is refused and nothing is written over. Going back to a version makes a new one. The last 40 stay, and beside them the last 50 that were asked for.
- `clip_files` is one row a file: `issued` (a grant was given), `uploaded` (the store says it landed), `reading`, `ready`, `failed` with a plain reason in `note`, `released` (its bytes are gone, its row stays). `facts` holds what was measured: size, length, sound and its peaks (50 a second), movement, the strip, and whether the file says a machine made it. `extra` holds what the person says about it: name, bin, tags, rating, colour, remark, and whether AI made it.
- A video becomes two copies, upright, in normal colours and at a steady 30 frames a second: a full one (short side at most 1080) that the finished video is made from, and a small one (540, a whole picture at least every 10 frames) the editor plays. Photos and sounds get clean copies too. No copy carries the file's private notes (place, phone, names). The upload is deleted once both copies are checked. Three tries, then `failed`.
- `clip_finishes` is each finished video the editor sent: `issued` (`started_at` while it is being checked), `placed` (with the item it landed on) or `failed` with the reason. A placed one counts as a video made this month, like one from the cutting room. It goes on the project's item, or on a new draft; it approves and posts nothing. `provenance.media.detail` is `{ kind: "edited", project_id, finish_id, clips, ai }`, and a video with a clip made by AI on its timeline is labelled as made by AI. When the version it was made from is gone, every clip of the project counts.
- `clip_removals` is the paths whose bytes have to go. Deleting a file, a finish, a project or the business puts them there by trigger; the routes and the daily job delete the bytes and then the line. A grant to send can't be taken back, so its path waits an hour after it was given. A grant nobody confirmed is let go after that hour; a file's row stays. A copy on its way to the store is listed here until its row has it.
- `clip_store_months` is what the clips took from the file store in a calendar month, for all of ScaleX: `uploads` (every part of a file counts) and `bytes_out`. New clips stop at 70% of what the store's plan allows; finished videos still go. Downloads in a browser are counted from what the editor says it fetched, at the sizes on our own rows, so the count is close and not the store's own.
- Clips leave storage 30 days after their project was last opened. The project and its edit stay. The list says the day beforehand (`clips_until`) and afterwards that they are gone (`clips_gone`).

### Accounts on Instagram, Facebook and TikTok (TASKS-TEDI 189, 190; migration 0150)

What is read from an account connected through the posting service, and what people write there. None of it is a `Field<T>`: figures are observations, and words are content.

- `social_accounts`: one row per connection. `areas` is what was really given (`{ posting, analytics, comments, messaging }`, each `granted`, `missing`, `not_requested` or `unknown`), read from the service every day. `areas_read_at` is when the service itself last named every part that stands as given; while it is empty, `areas` is what a sign-in asked for and the platform didn't refuse, and no screen calls it all of the access. `history_state` says whether past posts are `waiting`, `reading` or `done`, `history_from` the day of the oldest. `account_key` is the platform account, so a new sign-in to the same account keeps its history. `messages_since` is where the next look for changed conversations starts, and `messages_failed` how many runs in a row got no answer about the first of them. `messages_place` is where the first reading of older conversations was left (a page, a time and the same count), empty once it is done. `sweep_claimed_until` also says when an account was last tried: the hourly check takes the longest ago first.
- `own_posts`: posts the business made by hand. They stand apart from `content_items` and never count as ScaleX's work: no funnel, result or weekly summary reads them.
- `social_posts`: which posts have comments and how far each was read. No words.
- `social_threads` and `social_messages`: a comment with its replies, or one conversation. Each message keeps its own writer, since several people can write under one comment. `set_aside` says why a thread needs no answer. A thread has at most one open `support_tickets` row (`channel` `social`, reason `commented` or `messaged`).
- `social_events`: that an event came, by its id, and how it ended. No words, no names.
- `social_erasures`: keyed hashes of who and what was erased, so it isn't filed again, and what is still to be erased at the service. Kinds: `person`, `thread`, `item` (one comment or message) and `answers` (what the business answered, before the erasing, under a comment others wrote under too).

Names and the platform's ids for people sit in `social_threads` and `social_messages` only. What people write, and what was written back, also stands in rows made from them:

- `support_tickets`: `summary` holds the newest words of the person, `answer` the answer.
- `support_replies`: drafts and answers, which can name the person. `seen_message_id` is the line the yes was given to; an answer never goes out to a newer one.
- `assistant_changes`: the answers Lex has shown (kind `do.social_reply`).

Erasing a person clears every one of these: whole threads go with their ticket, drafts and answers; in a comment thread others wrote in too, the person's lines, the business's answers, the drafts and Lex's copies go, and `summary` is written again from what is left (rule 22). Only `social_erasures.left_to_erase` then still holds the service's own ids of a conversation and a contact, until its copies there are gone. Everything that can't be erased holds ScaleX's own row ids. How long each is kept is `SOCIAL_KEEP` in `lib/social/keep.ts`.

Metric keys. All carry the dimensions `platform` and `social_account`, so no business-wide sum takes them in. `social_account` is `social_accounts.account_key`: one account's figures never run on into another's.

| Key | Instagram | Facebook | TikTok |
| --- | --- | --- | --- |
| `account.followers.daily` | yes, from the day of connecting | yes | yes |
| `account.reach.daily` | yes | yes | never |
| `account.views.daily` | never | yes | yes |
| `account.profile_views.daily` | never | never | yes |
| `account.follower_share.daily` | with `breakdown` and `bucket`, in percent, once a week | the same | the same |

A missing figure is a gap, never zero. Who follows is kept as shares of the total only, never as a person.

## 12. Open decisions

These need your input before implementation.

1. **Intake language — CLOSED.** English at launch, international market. Localisation is a supported capability, not a deferred maybe: `LocalizedText` is multi-key everywhere, `locale` sits on the account, and no string is ever hard-coded in a component. Which locales ship, and when, is decided after Gate 1 from real customer geography.
2. **Currency — CLOSED.** Multi-currency is mandatory, not optional. An international customer base means USD, EUR, GBP and more across accounts, and many single accounts mix currencies. `Money` already carries an explicit ISO code, so this is correct by construction; what it adds is FX rate storage and a stated rate-and-date on every aggregate.
3. **Core question count.** I've assumed roughly 25 questions gate the first diagnosis. Do you want to review which 25 before I mark priorities across the bank?
4. **Instant-mode thresholds.** The 10-order and 3-month figures in §9 are my proposal, not yours. They are the most consequential numbers in v1.
5. **Document parsing depth.** Does v1 parse uploaded P&Ls and invoices, or only store them for the owner's reference? Parsing raises confidence significantly but adds real scope.
6. **Profile history retention.** Keeping every superseded field forever is cheapest to reason about; if that's a concern, we need a compaction policy.

---

## 13. What this unlocks next

With this schema fixed, three things can be designed in parallel without stepping on each other: the intake UI (renders `InputSpec`, writes `Field`), the interviewer agent (reads the question bank and profile, selects the next question, writes `selection_reason`), and the diagnosis prompt set (reads the profile, writes `DiagnosisFinding` with `evidence`).

The natural next document is the question bank itself — MAIN.txt converted question by question into the `Question` records defined in §6, with conditions written out and the branching errors corrected. That is mechanical work now that the shape is settled, and it's the artifact the intake UI is built against.
