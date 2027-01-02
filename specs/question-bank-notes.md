# Question Bank v1 — Notes

Companion to `question-bank-v1.json`. Explains how the bank is structured, what the 25 core questions are, and every branching error found and corrected in MAIN.txt.

---

## 1. What was produced

| | Count |
|---|---|
| Questions | 172 |
| Controlled vocabularies | 61 |
| Entity schemas | 8 |
| Core questions, always asked | 21 |
| Core questions including conditional branches | 46 |
| Important | 116 |
| Deep | 10 |

Counts as of bank 1.17.0, as `lint_bank.py` prints them (1.17.0 lets own words open the questions of what they are nearest to, see section 4f; 1.16.0, TASKS-TEDI 153, lets the supplier list be answered in the person's own words, see section 4e; 1.15.0, TASKS-TEDI 139, added the platforms the business markets on, 8.1e1 and 8.1e2, with the vocabulary `marketing_platform`, see section 4d; 1.14.0, TASKS-TEDI 74, gave five lists a "None" answer and changed the words and choices of running costs and marketing, see section 4c; 1.13.0, TASKS-TEDI 40, gave every question the words behind its "i" and changed no question, condition or option, see section 4b; 1.12.0, TASKS-TEDI 36-39, added the four confirmations 4.1y, 9.1y, 9.1z and 1.4.1.5y with three vocabularies, `not_registered` to `vat_status`, `not_digital` to `digital_product_type`, conditions and wording, and made 1.4.4 important instead of core, see section 4a; 1.11.0, the data audit of 2026-12-20, added `share_of_sale`, a percentage fee, to the cost_item entity schema; an in-your-words question after each core "Other" (1.2a, 1.4a, 1.5.1a, 13.2a); and 1.5c, the day a recently launched business opened to customers, the bank's first date asked to the day (`"precision": "day"`): 166 questions; 1.10.0, the store team's note of 2026-12-13, added question 1.1c, the countries the business sells to; 1.7.0 added two fields to the competitor entity schema, `listing_url` and `price_pages`, and no question; 1.8.0, Phase 5 Session B, added 5.3e and 5.3f, the cash today and the buffer, for the 13-week cash forecast; 1.9.0, Phase 5 Session D, added the `deal_stage` vocabulary and question 6.1f, the owner's stated win rate). The first cut was 153 questions and 55 vocabularies; later additions are recorded in `data-model-v1.md` §5 next to the fields they write.

MAIN.txt contains roughly 300 bullet points. The first cut of the bank was 153 questions because repeated per-item fields collapse into entity schemas: instead of nine questions per product, there is one `entity_list` question with an offer schema attached. An owner with five products answers one question that expands into five rows, rather than 45 separate prompts.

A lint script (`lint_bank.py`) checks for dangling condition references, `unlocks` pointing at questions that don't exist, selects without a vocabulary, and entity lists without a schema. It currently reports clean.

---

## 2. How the bank is structured

**Questions** carry an `id` traceable to MAIN.txt (`1.4.1.2` is still `1.4.1.2`), the `writes_to` field path, a `condition`, a `priority` tier and a `cost` of 1–3.

**Vocabularies** are flat code lists. Many end in `other`; every one of them takes the person's own words all the same (TASKS-TEDI 100), stored as `other` with `label_raw`, what they actually typed, so recurring values can be promoted into the list later.

**Entity schemas** cover offer, supplier, channel, competitor, staff_role, cost_item, customer_segment and goal. Each field carries its own priority so an entity row can be added with three fields and enriched later.

**Two dynamic vocabularies** — `__offers__` and `__channels__` — resolve at runtime from what the owner has already entered. This is how "which one sells the most?" offers their actual product names instead of free text, which is what makes the answer usable as a foreign key rather than a string to match. "All of them" and the person's own words are answers there too, and hold no key (data model §3.4, TASKS-TEDI 154).

**Priority tiers** drive sequencing. `core` gates the first diagnosis and the mode decision. `important` deepens it. `deep` is asked only when a module needs it or the owner volunteers time. Combined with `cost`, the interviewer front-loads cheap core questions so an owner reaches a usable profile before hitting anything that requires digging through records.

---

## 3. The 25 core questions

These are asked of every business regardless of type (since bank 1.12.0, 6.3a, 7.4 and 9.3b wait until the business is open, and 4.1 and 9.1 have a confirmation that stands in for them), and together they produce enough for a first diagnosis plus every input the mode decision needs.

| # | ID | Question |
|---|---|---|
| 1 | 1.1 | Business name |
| 2 | 1.1b | Country of operation |
| 3 | 1.2 | Business type |
| 4 | 1.3 | What the business does |
| 5 | 1.4 | What it sells |
| 6 | 1.5 | Current stage |
| 7 | 1.5.1 | Main focus right now |
| 8 | 1.6 | How many people work there |
| 9 | 2.1 | Online, physical or both |
| 10 | 2.2.1 | Local, national or international |
| 11 | 3.1 | List of products and services |
| 12 | 4.1 | Does it generate revenue |
| 13 | 5.1 | Fixed monthly costs |
| 14 | 6.1a | Sells to consumers or businesses |
| 15 | 6.3a | How customers find them |
| 16 | 7.4 | What happens from first contact to purchase |
| 17 | 8.1 | Runs paid advertising |
| 18 | 8.1e | Posts content |
| 19 | 8.1h | Social accounts |
| 20 | 9.1 | Currently operating |
| 21 | 9.3b | Has a support process |
| 22 | 10.1c | Has automations already |
| 23 | 11.3 | Advertising or industry restrictions |
| 24 | 13.2 | Biggest growth blocker |
| 25 | 13.5 | Hard limits — what the business must never do |

The others are core but conditional: revenue figures if revenue exists, pre-launch questions if it doesn't, inventory if physical products are sold, key-person dependency if services are sold, and so on.

Three of these deserve comment because they are not in MAIN.txt:

**1.1b, country of operation.** Promoted to the second question asked. It determines VAT treatment, GDPR applicability, advertising restrictions and which platforms are even available. Discovering it in section 11 after building a marketing plan is too late.

**10.1c, existing automations.** A direct input to the mode decision — a business with automations already running has systems that can be disrupted.

**13.5, hard limits.** Not in MAIN.txt at all and arguably the most important question in the bank. An owner who says "never discount" or "never use my face in videos" has set a constraint that must bind every later proposal. Capturing it at intake is far better than discovering it through a rejected proposal, and it is the cheapest possible protection against the system suggesting something that damages a brand.

---

## 4. Branching errors found and corrected

You said the `if`s in MAIN.txt weren't fully correct. Fifteen issues found. These are listed with the fix applied in the bank.

**4.1 — Software and digital products had one branch between them.** MAIN.txt 1.4 offers `Software` and `Digital products` as separate selections, but only 1.4.3 exists to handle them, and its title says digital while its options list SaaS and mobile apps. *Fix:* question `1.4.3.1` now triggers on software OR digital_products OR subscriptions.

**4.2 — Subscriptions and marketplace access had no branch at all.** Both are selectable in 1.4 and nothing follows. *Fix:* subscriptions route into the digital branch; marketplace access is captured through the channel entity, since it is a distribution model rather than a product type.

**4.3 — Local delivery was asked twice.** 1.4.1.6 asks it under physical products, 2.1.1.4 asks it again under physical presence. *Fix:* asked once as `1.4.1.6`, conditioned on selling physical products rather than on having a location, since an online-only seller can also deliver locally.

**4.4 — The online branch excluded businesses that are both.** MAIN.txt 2.1.2 reads "if online", which by strict reading skips a business that selected "both" — yet those businesses have websites too. *Fix:* condition is `presence.type != physical_only`.

**4.5 — Offers were listed three times.** 1.4.1.1 lists physical products, 1.4.2.1 lists services, 1.4.3.1 lists digital products, then 3.1 says "list everything the business sells". A mixed business would enter its catalogue twice. *Fix:* one `entity_list` at `3.1` where each row carries its own `kind`; the 1.4.x questions became type-specific detail that attaches to those rows.

**4.6 — Suppliers were nested under products but are shared between them.** 1.4.1.3 asks supplier details per product, but one supplier typically supplies many products. *Fix:* supplier is a business-level entity with a `supplies_offers` link back to offers.

**4.7 — The revenue branch keyed off the wrong field.** 4.1's sub-branches depend on whether revenue exists, but stage (1.5) also encodes this. An owner can select stage "growing" and then answer "no revenue". *Fix:* branches key strictly off `revenue.generates_revenue`; the stage-versus-revenue conflict became validation rule `stage_vs_revenue` rather than a branching assumption.

**4.8 — "Previously generated revenue" had no branch.** It is an option in 4.1 and nothing follows it, despite being the most diagnostically loaded answer available. *Fix:* new question `4.1p` asks why it stopped.

**4.9 — Variable costs double-counted the per-offer delivery cost.** 5.2 asks what costs rise with sales, but offer-level `cost_to_deliver` already captures most of that. Summing both overstates costs. *Fix:* 5.2 is explicitly scoped to costs not attributable to a single offer, and its wording says so.

**4.10 — CRM was asked in two places.** 6.4 asks about CRM tooling and 10.1 lists CRM as a tool category. *Fix:* 6.4 now asks only whether a contact list exists and how large; the tool itself is captured once in section 10.

**4.11 — Ad metrics were split across sections.** 7.2 asks per-channel cost and conversion, 8.1 asks cost per lead and ROAS. For a paid channel these are the same numbers. *Fix:* ad channels are channel entities carrying their own cost and conversion fields; section 8 asks only about spend and platform at the business level.

**4.12 — Content questions were trapped inside the "no ads" branch.** MAIN.txt puts content, posting frequency and brand assets under "if no ads", but a business running ads also posts content. *Fix:* content questions `8.1e`–`8.1g` are unconditional.

**4.13 — Operating status was asked twice.** 1.5 stage includes "paused" and 9.1 asks operating status including "paused". *Fix:* both retained because they genuinely differ — stage is strategic, 9.1 is current — but after "paused" 9.1 is presented as a confirmation (9.1z, bank 1.12.0), and a mismatch raises a contradiction finding.

**4.14 — Booking questions triggered on the wrong condition.** 1.4.2.3 sits under services, but physical businesses take reservations too, and 2.1.1.5 asks about appointments separately. *Fix:* `1.4.2.3` triggers on selling services; `2.1.1.x` no longer duplicates it.

**4.15 — Inventory sub-questions assumed a yes/no answer to a three-way question.** 1.4.1.2 offers yes/no/partly, but 1.4.1.2.1 fires "if yes" and 1.4.1.2.2 fires "if no", leaving "partly" with no follow-up at all. *Fix:* the stock-detail questions fire on `!= no`, and the no-inventory question fires on `== no`. "Partly" now gets both paths where relevant.

---

## 4a. What an earlier answer already settles (bank 1.12.0, TASKS-TEDI 36-39)

Every question was read against the answers that can come before it. One rule for all of them: a question is left out only when an earlier answer settles it. While that answer is missing or skipped the question is still asked, so the conditions say `not eq(...)`, not `neq`.

**Nothing sold yet.** Two conditions, both reading 4.1 (is money coming in) and 1.5 (stage):

- *Sales have happened* (4.1 is yes or previously; without an answer, any stage but idea and preparing to launch): 1.4.4, 3.2, 1.4.1.2.1c, 1.4.1.2.1d, 1.4.1.5c, 1.4.1.6a, 1.4.2.3c, 1.4.3.4b, 6.1f, 8.1c.
- *Open to customers* (4.1 is yes or previously, 9.1 is "operating", or the stage is any but idea and preparing to launch; 4.1 "not launched" settles it only while there is no stage, so an answer from before the launch doesn't outlive it): 1.5b, 2.1.1.7a, 1.4.1.2.1b, 1.4.1.2.1f, 1.4.1.4b, 1.4.2.5, 4.2a, 6.3a, 7.1, 7.4, 8.3b, 9.1c, 9.3a, 9.3b, 9.3c, 13.3a, 13.3c.

Only an idea: 4.3b, 5.3d, 9.1b, 9.4a, 9.4b, 10.2, 10.3 and 10.4a are not asked, because nothing runs yet, unless 4.1 is yes or previously or 9.1 is "operating".

**The order counts.** A condition can only read what has been said by then. Questions come core first, then by number, so 1.4.4 as a core question came up before the stage (1.5) and was asked of everyone. It is important, not core: it comes once 1.5 and 4.1 have been put to the owner. `lib/resolver/settled.test.ts` walks the interview in its real order before launch and fails on any question a later answer settles.

**After a launch.** 4.1 keeps its "not launched" answer (facts are superseded by the owner, not by a stage), and the sales questions wait for a new one. The rule `launched_without_sales_answer` (`data-model-v1.md` section 7) puts 4.1 to the owner again.

**Other answers.**

| Not asked | When |
|---|---|
| 1.6a size, 9.2b the owner's own time | 1.6 says one person (the size is "Just me", and 9.1b already asks what takes the time) |
| 1.1c countries sold to | 2.2.1 says only in the area or the country |
| 2.1.1.2 kind of place | 2.1.1.1 says 0 locations (2.1.1.3 is still asked: a "no" there is what makes a business one that goes to its customers) |
| 2.1.2.2, 2.2.3 about the website | 2.1.2.1 holds no web address ("none") |
| 11.1d terms published online | 2.1.2.1 is answered and holds no web address |
| 1.4.1.4 making products, 1.4.1.6 delivering locally | the supplier sends them (1.4.1.2 no stock, and 1.4.1.2.2 dropshipping or supplier shipped) |
| the rest of the digital branch | 1.4.3.1 says it isn't a digital product: a subscription can be to coffee beans, and 1.4 alone cannot tell |
| 1.4.3.4a, 1.4.3.4b, 1.4.3.5a, 1.4.3.5b | 1.4.3.2 says idea (or prototype, for the two about users) |
| 1.4.3.4c, 1.4.3.4d cancelling | the product is a template or a file, bought once |
| 8.2b why buy here | 8.1e says no posts and 8.1 no ads |
| 8.1g best post | 8.1f says never |
| 11.1b VAT | 11.1a says the business is not registered |
| 12.2b proof | 12.2a is "I don't know" |
| 12.2c what competitors do better | 12.1 is "I don't know", or "None" |
| 13.3c what not to try again | 13.3a is "I don't know" |

**Confirmations.** 4.1y and 9.1y ("... yet, correct?") before launch, 9.1z after "paused", 1.4.1.5y when the supplier ships. Each writes the field of the question it stands in for, with the same codes and the same meaning (1.4.1.5y asks how the products arrive, not who sends them, because that is what the field holds); see `data-model-v1.md` section 6.2. Their option labels are statements ("No sales yet"), never "Correct", because the fact sheet shows them as the fact's value.

**Wording.** Each prompt was read for a second meaning or a word an owner wouldn't use, and the unclear ones say it in one plain sentence. "Do you ship products to customers?" (me, my courier, a delivery company?) is "Do customers get your products by post or courier, whoever sends them?". "Could you export that data if needed?" names the data and where it goes. "Which one ...?" names what is being chosen. No question changed what its field stores, and no id changed. A question's `version` goes up when its words change, not when only its condition does.

---

## 4b. The words behind the "i" (bank 1.13.0, TASKS-TEDI 40)

Every question has a small "i" beside it. Pressed, it says in two or three short sentences what is being asked, what counts and what doesn't, with an example where one helps. The words are the question's `help_text`. Before 1.13.0 only some questions had one, shown under a "Why?" at the foot of the card; that fold is gone, so one control does the one job, on the form and in Lex's interview.

- **What it says.** It takes away a doubt: money taken, not profit; a warehouse isn't open to customers; what to enter when there is none. It never repeats the question. It names an option by the words on the screen, says "Not sure" only where the question allows it, and tells someone with nothing to report to say so, never to choose "Not sure" (a gap and a "none" are different answers). It says to skip only a question that isn't core and has no way to say "none": a skipped core question is not answered, so the core would never be complete. It promises nothing about who reads the answer, because the whole team can. It gives no legal or tax advice.
- **Where a wrong word costs a wrong figure.** 4.1 names "No" (open, nobody has paid yet) beside "Not launched" (not open yet). 4.2b names "Bank transfer only". 9.2 asks for a row for each person, because each row marked "Employee" is one employee in the comparison with similar businesses. On its engagement field "Owner" is the person answering and "Partner" owns part of the business with them; both are owners in `employee_count`. `lib/bank/help-texts.test.ts` holds all seven languages to this.
- **What the linter holds it to.** A question without one is refused (`missing_help_text`). Two or three sentences (`help_text_sentences`), at most 270 characters in English and 360 in the other languages (`help_text_too_long`), and it may not open with the question itself (`help_text_repeats_prompt`). A sentence that begins with a figure or a small letter counts; an abbreviation ends none. Words that aren't `{ "en": … }` are refused as missing. An overlay is held to the same, and to having every one.
- **A table's fields.** A field of an entity schema has a `help_text` only where its prompt can be misread (31 of them), and one sentence can do.
- **Not in the interviewer's prompt.** `lib/interviewer/prompt.ts` sends the model no `help_text`, so these words cost nothing per turn and the cached block did not grow. A test holds it to that.
- **Versions.** Changing one of these is changing the bank: the bank's version goes up, and the version of each question whose words changed.

---

## 4c. "None" on a list, and what one list offers (bank 1.14.0, TASKS-TEDI 74)

**"None" is an answer.** `input.allow_none` puts a "None" choice beside "Not sure" on a list question. It is stored as the list answered with nothing on it (`{ "entity_ids": [] }`, status `answered`): never a gap, never a row with 0. Each list was decided:

| List | None | Why |
|---|---|---|
| 1.4.1.3 suppliers | yes | A maker with her own clay, or someone selling what they already have |
| 5.1 costs each month | yes | A side business with nothing to pay when nothing sells |
| 5.2 costs with each sale | yes | Cash sales handed over in person |
| 6.2 kinds of customers | yes | All customers much alike |
| 12.1 competitors | yes | Rare, but true for some; 12.2c is then not asked |
| 3.1 what is sold | no | A business that answers it sells something; before that it says what it will sell |
| 7.1 where it sells | no | Asked only of a business that is selling, and that happens somewhere |
| 9.2 who does the work | no | The owner is a row |
| 13.1 goals | no | The diagnosis is written against them; "Not sure" is there |

**What it does.** Completeness counts it answered. The diagnosis and the fact sheet read "none". Unit economics reads 5.1 "None" as fixed costs of 0 and 5.2 "None" as nothing per sale, each naming the answer it came from; without an answer both still refuse. The rule `inventory_without_supplier` doesn't ask about suppliers someone said they don't have. A condition reads the list's length as 0.

**A shared list asked in one question's way.** `input.options` narrows a shared vocabulary to the codes one question offers, and `input.row_fields` does it for a field of its table, with `priority` to show a field at once and `asked: false` to leave it out. 5.1 offers rent, electricity and pay, paid each month, quarter or year, and no share of a sale; 5.2 offers card fees, packaging and postage, paid per item, order or month, with the share in sight. 8.1b offers only places that take money for ads, so unpaid ones (search results, own posts, email) are gone from it. 8.1f has no "Never", because 8.1e has just said the business posts. The vocabulary keeps every code, so an old answer still reads.

**Words.** The cost kinds and rhythms say what a shop owner pays: "Electricity, water, heating, internet", "Accountant", "For each item sold". The table asks "What is it for?" and "Your own name for it" where it had "Category" and "Label". 5.1, 5.2, 5.3a, 5.3b, 5.3c, 8.1b, 8.2c and 12.2a are asked in plainer words, and store what they stored.

**8.2b, why a customer should buy here (TASKS-TEDI 75).** It asked every owner for "one sentence to tell someone why to choose you", which few can answer cold. Only the videos ScaleX makes read it (`lib/content/video-prompt.ts`), so it is asked only of a business that posts (8.1e) or pays for ads (8.1), last (`deep`), in plain words, with a short example, and "Not sure" stands beside it. `input.suggest` marks a box ScaleX can fill from what it knows: "Suggest one" puts a sentence in it, built from the same facts a video rests on, for the person to keep or change (`lib/intake/suggest.ts`). The linter allows it only on a text box with "Not sure". 12.2a, what customers don't get elsewhere, comes before it and is the fact it leans on most.

---

## 4d. Where the business markets (bank 1.15.0, TASKS-TEDI 139)

One question to the owner, asked in one of two ways, both writing `marketing.platforms` with the same codes (`marketing_platform`): the platforms the business markets on, or wants to.

| Asked | When | Words |
|---|---|---|
| 8.1e1 | Not open yet (1.5 is an idea or preparing to launch), or open but posting nothing (8.1e is no) and paying for no ads (8.1 is not yes) | "Which platforms do you want to use for marketing?" It offers "None yet" |
| 8.1e2 | Open, and 8.1e isn't no | "Which platforms do you post on for the business?" It has no "None yet": 8.1e has just said the business posts |
| neither | Open, no posts, but paid ads | 8.1b asks where the ads run, and that is all the marketing there is |

- **Why not one wording.** Someone who hasn't opened can't say where they post, and someone who posts every day shouldn't be asked what they would like. The conditions can never both hold; the linter tries every answer.
- **What stays.** 8.1b (where money goes) and 8.1h (the accounts and their names) ask for something this one doesn't hold: a page on Facebook is not an ad account, and "Instagram" is not "@annasbakery". So neither lost a business. The id puts it before both: 8.1h then only asks for the names.
- **What reads it.** The list of platforms to connect (`lib/connectors/wanted.ts`): "Connect your data" is done when all of them that can be connected are. The plan's choice of channels (`lib/marketing/plan.ts`) takes it as a reason for a channel the business already has. The bell doesn't read it: it says "you said you use this", which a wish isn't.
- **Late.** A business that finished its interview has one more open question, like any added later. It is `important`, so the core stays 46 and nobody's diagnosis goes.

---

## 4e. A list in the person's own words (bank 1.16.0, TASKS-TEDI 153)

`input.in_words` on a list question puts one box before its rows: "Write it your own way". Its text is the example shown in the empty box, translated like a help text. The rows stay, one press away. An owner facing ten small boxes per supplier writes nothing; a sentence is an answer.

- The answer is kept as written, only trimmed at its ends, up to 2,000 characters: `{ "in_words": "..." }`, or beside the rows, `{ "entity_ids": [...], "in_words": "..." }`. Words alone carry no `entity_ids`, so they are never read as "None", and nothing counts rows that aren't there.
- Words that are only "not sure" are recorded as unknown, and only "nobody" as "None" where the list has one, as if the button was pressed. "I don't want to say" is kept as said.
- The words can hold a supplier's phone number or prices, so a shared report never shows them. Where they say more than one listed supplier does, "everything rests on a single supplier" isn't raised.
- Names written in it are read by Haiku (`lib/parser/read-names.ts`) and offered to tick. Code keeps only a name the words really hold. None is ticked beforehand, and only a ticked one becomes a row. Without the model the words are saved all the same.
- The linter refuses it off a list, without an example, and on a list whose rows are added up (a core money field): words would count as the answer while the sum stays unknown.

**On for 1.4.1.3, suppliers, only.** Offers (3.1) and costs (5.1, 5.2) need the figures. Channels and tools (7.1, 9.2), competitors (12.1), goals (13.1) and customer groups (6.2) are read row by row by what follows them, so words alone would go unused there; and nobody has complained about them.

## 4f. Own words that open questions (bank 1.17.0, 1 January 2027)

An answer in the person's own words is stored as `other` with the words (data-model §3.4), and a condition that compares options saw nothing in it: someone who sells "handmade candles at fairs" was never asked about stock or shipping.

- **The four questions after "Other"** (1.2a, 1.4a, 1.5.1a, 13.2a) apply only while the choice is "Other" without words (`other_without_words`). Their answer goes into the choice.
- **`input.nearest`** marks the choices whose own words get a nearest option beside them: 31 questions, and six fields of a row (a cost's category, a role's engagement, a channel's type and platform, an offer's lifecycle, a goal's area). Not marked: lists of how often (1.4.1.2.1b and a row's cadence), which plain code reads, lists of the business's own things, and choices that only pick.
- **What is sold** (1.4) opens eleven questions: 1.4.1.2 to 1.4.1.6, 1.4.2.2 to 1.4.2.5 and 1.4.3.1. Each now also opens on `identity.sells_nearest`. The other conditions were read for the same loss: they compare choices that only pick, or test for an answer that own words already are, or would close a question, which a nearest may not do.
- **Ways of paying** (4.2a) gained "Other", so the list can be answered in own words; 4.2b still opens on "Online payment" alone.
- **The main earner** (1.4.4) also offers what the owner typed under 1.4 (`input.words_from`), before "Other". Taken, it is stored as their own words, as if typed there.
- The linter's rules for it are in data-model §6.2.

## 5. Deliberate additions beyond MAIN.txt

Six questions were added in the first cut, 1.6a in bank 1.6.0, 5.3e and 5.3f in bank 1.8.0, 6.1f in bank 1.9.0, and 8.1e1 with 8.1e2 in bank 1.15.0. Each exists because a later module cannot function without it.

| ID | Question | Why |
|---|---|---|
| 1.1b | Country of operation | Legal, tax and advertising constraints; needed before any plan |
| 1.5b | When the business started | Direct mode-decision input (months operating) |
| 1.6 | Headcount | Direct mode-decision input |
| 1.6a | Size, in the owner's own words | Decides what the app shows them (`lib/core/size-features.ts`). `important`, not core: nothing in the diagnosis waits on it, and until it is answered a band is inferred from 1.6 |
| 5.3e | Cash available today (Money) | The 13-week cash forecast's starting point (Phase 5, P5-06/07). `important`, asked beside 5.3b when money is coming in (`revenue.generates_revenue = yes`), "I don't know" allowed; with no figure the forecast refuses and says so. It means the bank balance, not money a payment provider still owes: that is added from the measured sales of the last few days |
| 5.3f | The least the owner wants in the account (Money, the buffer) | The line the forecast's tight-week warning is drawn against (P5-08). Conditioned on 5.3e having a value (`answered`), and unlocked by it; "I don't know" allowed, and then the line is zero |
| 6.4b | Marketing consent status | Nothing can be emailed without this; GDPR exposure |
| 8.1e1, 8.1e2 | The platforms the business markets on, or wants to | "Connect your data" lists them (section 4d) |
| 10.1c | Existing automations | Direct mode-decision input |
| 13.5 | Hard limits | Binds every future proposal |

---

## 6. Wording principles applied

Prompts are written the way a person would ask, not the way a form would label. MAIN.txt says "Key person dependencies"; the bank asks "How easily could someone else do the work for your customers if you were away?" The information is identical and the second one gets answered.

Three rules held throughout:

**Ask for what the owner knows, not what the analysis needs.** Nobody knows their break-even point offhand, so it is computed from costs and margin rather than asked. Nobody reliably knows average order value, so it is derived from revenue and order count. Asking for derived figures produces confident wrong numbers.

**Make "I don't know" a first-class answer** (shown as "Not sure" since 2026-12-25). `allow_unknown` is true on every question where the answer might legitimately not exist. An owner with no idea of their churn rate should say so in one tap — that gap is itself a finding about the business, and forcing a guess corrupts everything downstream.

**Never imply judgement.** "Is there damaged, expired or dead stock?" is asked alongside a note that this is common, not as an accusation. Owners who feel judged during intake stop being honest, and an intake built on defensive answers is worse than a shorter one.

---

## 7. Open items

1. **Language — CLOSED.** English at launch. Localisation is in scope as an
   architectural requirement, not an English-only product. Additional locales are
   added after Gate 1 and chosen by where paying customers actually come from —
   not guessed in advance. `LocalizedText` stays multi-key throughout so adding a
   locale is content work, never a migration.

1a. **Vocabularies internationalised.** `channel_platform`, `payment_provider`,
   `legal_entity_type` and `vat_status` no longer carry country-specific values.
   `local_marketplace` and `local_provider` plus `other` + `label_raw` capture
   regional services without enumerating every country's ecosystem.

2. **`business_type` vocabulary.** 33 entries as a starting point. It needs review against your actual target market — the current list leans towards small local businesses and light e-commerce.
3. **Section 14 asset handling.** Currently one upload question plus a checklist of what exists. Whether v1 parses uploads or merely stores them is open decision 5 from the data model spec.
4. **Entity list minimums.** Only `offer` has `min_items: 1`. Whether costs and channels should also require at least one entry is a UX call — requiring them improves data quality and increases abandonment.

7b. **Language overlays (L-2, 2026-11-01).** The owner opened six languages
   beside English (TASKS-LANGUAGES.md). The English bank stays the single
   source of structure; each language's words live in an overlay beside it,
   `question-bank-v1.<locale>.json` — es-ES, de-DE, fr-FR, hu-HU, ru-RU,
   zh-Hans. An overlay holds only words, keyed by the bank's own ids:
   `questions.<id>.prompt`, `.help_text`, `.in_words`, `.option_labels.<code>`;
   `entity_schemas.<name>.label`, `.fields.<key>`, `.field_help.<key>` (for a
   field whose English has a `help_text`); `vocabularies.<id>.<code>`
   (a code's English is its humanised code unless a question's
   `option_labels` gives its own words). Codes, conditions, `writes_to` and
   types never appear in one, and answers are stored as codes and values
   exactly as before — a translation changes what a person reads, never a
   fact. Each overlay names the bank version it was written for and is
   loaded with that version (`bank_overlays`); changing the English bank
   means bumping the version and the overlays with it. `lint_bank.py` holds
   every overlay to the bank: every string present, nothing unknown, the
   English figures and placeholders kept, nothing left in English beyond
   names, acronyms and listed cognates, the glossary's term
   (`glossary-v1.json`) wherever English uses one, and each language's
   typography. Two lists in an overlay are the lint's, not words:
   `same_as_english` (a cognate, with its reason) and `glossary_exceptions`
   (the English word used in another sense, with its reason). Each language
   stays in review until its native reviewer has read its file.

---

## 8. Next step

The bank is now a concrete contract the intake UI can be built against: it renders `InputSpec`, evaluates `condition`, writes `Field`. The natural next artifact is the interviewer agent specification — how the next question gets selected from this bank given the profile so far, when it deepens versus moves on, how it handles an owner who answers three questions in one sentence, and what it writes into `selection_reason`.
