# Feeding PackSlim and Kineglow into ScaleX

Written 2026-12-08 for Tedi's Claude, which will work in Chrome through the Claude in Chrome extension while Tedi records the screen. All facts are as of 2026-12-08. No record shows that either store has been entered into ScaleX yet. Neither the git log nor the tracker mentions a sign-in, an interview or an /ops mark for them.

**Source key.** Every fact below names where it comes from.
- **T** + number: a line in `TRACKER.local.md`.
- **S** + number: a numbered step file sent to the browser agent. Later steps override earlier ones.
- **R** + date + step: a browser-agent report pasted into Sammy's chat.
- **Rem** + number: a line in `local/dropshipping-2026-11-28/remaining-2026-12-04.txt`.
- **COPY**, **HOME**: `local/dropshipping-2026-11-28/kineglow/copy.json` and `home.json`.
- **DUT**: `local/dropshipping-2026-11-28/kineglow-duties-2026-12-03.md`.
- **RV**, **LR**: `research-verified.json` and `lights-research.json`, in the same folder.
- **EXP** + page: the explainer "How our dropshipping test works" (2026-11-28).
- **LP1**: the "Levi - payments, part 1" file.
- **Chat** + date: team messages pasted into Sammy's chat.
- **Code**: a repo file and line.

The tracker, the step files and `local/` are on Sammy's machine and not in the repo. The facts you need are copied here.

---

## 1. What this is and how to use it

- **What it is.** Two test stores run by three friends: Samuel ("Sammy"), Levi and Tedi.
  - **PackSlim** (packslim.com) sells vacuum travel bags and travel organizers.
  - **Kineglow** (kineglow.com) sells six battery lights.
  - Both are dropshipped by CJdropshipping to US buyers only, priced in USD. Both are still behind the Shopify password.
  - The stores are ScaleX's live test: "it can fail and we are okay with that. We just wanted it to be a real deal" (Sammy, T103).
- **This file gives every answer the ScaleX intake will ask for**, in the order it asks, with its source.
- **Order of work:**
  1. **Off camera:** Tedi opens the /ops launch-readiness card. Its address holds the `OPS_KEY`, so never record it.
  2. Start recording. Sign up and set the language and currency (USD).
  3. PackSlim: answer on the form (`/intake`).
  4. Add the second business and set USD again. Kineglow: answer with Lex (`/chat?interview=1`). Using one of each compares the two ways in (ScaleX report, test plan).
  5. **Off camera:** mark both businesses as test stores on /ops.
  6. Open the report for each business.
  7. Answer the questions that come after the report, for each business.
  8. Run the checks in section 8.
- **One business at a time.** Before typing anything, check the business name in the "Switch business" menu.
- **Never invent.**
  - If this file says unknown, choose "I don't know".
  - If a question does not offer "I don't know", use "Skip for now" (on the form and with Lex) and write down the question id.
  - If ScaleX asks something this file does not cover, answer "I don't know" and write down the question id.
- **Private details.** The repo is public. Where ScaleX asks for an email, login, code or key, the owner types it live. This file holds none of them.
- **"You" in a question means the team of three.** Tedi answers for the team.
- **Status words in the tables:**
  - **stated** means a recorded fact or team decision.
  - **estimate** means an approximate or worked-out number. Only a money question on its own has a "This is an estimate" button (press it; it then reads "Marked as an estimate"). No answer in this file uses it. For a text answer that is an estimate, start the text with "Estimate:". For a table row, add "(estimate)" to the row's "Short description" or "What is it?". A date, a choice or a Yes/No cannot be marked, so write the question id in the notes.
  - **unknown** means choose "I don't know".

---

## 2. Where the two stores are today

| Item | PackSlim | Kineglow | Source |
|---|---|---|---|
| Store created | 2026-12-01, as "Stowaire" | 2026-12-02, as "Oriel" | T97; T94, T95 |
| Renamed | 2026-12-02 | 2026-12-03 | T93; T86 |
| Products on sale | 4: Duo, Tech Pouch, Toiletry Case, Luggage Scale | 6: Cat-Eye, Ribbon, Cube, Mini, Pair, Gallery | R 12-03 step 17; T64 |
| Hidden products | Packing Cubes (Draft, removed by CJ twice); Essentials set (Draft, keep or drop not decided) | "Round" wall light (hidden Draft) | T66, Rem 18; T71 |
| Theme published (behind the password) | Done 2026-12-04 | Done 2026-12-04 | T51 |
| Domain connected and primary | Done 2026-12-04 | Done 2026-12-04 | T27 |
| support@ mailbox | **Open.** The address is printed on the pages, but the mailbox does not exist. | **Open**, same | Rem 4; T25 |
| Payments | **Open.** Shopify Payments says "Complete setup". PayPal says "Inactive / Setup incomplete". Unchanged on 12-07. | **Open**, same | R 12-04 step 20 D2; R 12-07 step 23 |
| Business details | Hungary and Netherlands entities, both "Missing information". Entity form open, type Individual, not saved, waiting for Levi. Address differs between Porkbun and the old store record; Levi to confirm. | Hungary and Netherlands entities, both "Missing information". Step 23 had not reached Kineglow's form. | T37; R 12-07 step 23 |
| Step 23 (business details and payments, up to Levi's parts) | Partly done (report 12-07 22:15 UTC): A done (Cat-Eye charging facts on its page and FAQ), D done, B waiting on Levi's details; payments unchanged. | Same | S23; R 12-07 step 23 |
| Free US shipping at checkout | Proven 2026-12-05 for New York, Alaska, Hawaii and a PO box | Same | T25 |
| US sales tax | Not collected. Prices unchanged. | Same | T37, T42 |
| Orders into CJ | Sync on. Each order is paid by hand. Balance $0.00. | Same | T45 |
| Who pays CJ, and the $150 to $300 start money | Not confirmed (B4) | Same | T35; status list 12-04 |
| Who answers customers within the promised 6 hours | Open (B6) | Same | T60 |
| Rules for lost parcels, cancelling and faulty items | Open (B7) | Same | T60 |
| Test order | Open (B10), after payments | Same | T60 |
| Levi's look over the store | He has seen PackSlim | He has not seen the finished Kineglow | Rem 57 |
| Password off | Open, the last step (B12) | Same | T60 |
| Orders so far | 0 (CJ sync shows 0) | 0 | R 12-04 step 21 |
| Social accounts | Unknown | Unknown | Rem 34, Rem 99 |
| Ad accounts, pixels, GA4 | None | None | T60 |

**What a buyer can do today:**
- **Nothing.** Every page sends a visitor to the password page (T42, T51).
- **With the password:** the cart works, and checkout shows "Standard: FREE" shipping (T25). No payment method is active, so nobody can pay.

---

## 3. Before you start: blockers and what ScaleX can read

### Blockers

| # | Blocker | What it does | What to do |
|---|---|---|---|
| 1 | Production settings unknown: `INTERVIEWER_MODE`, `STRIPE_SECRET_KEY`, `SESSION_D_REAL_WRITES`, `CONNECTOR_KEY`, `OPS_KEY` | They change the question order, whether the report needs payment, whether real writes run, and whether connectors and /ops work (lib/ops/readiness.ts) | Tedi checks the /ops readiness card off camera before recording. |
| 2 | Every new business starts in HUF, marked "not chosen" | If the currency is still unchosen, the answer to 1.1b sets it. "Hungary" gives HUF (lib/intake/service.ts l.1042-1047). | On `/start`, choose USD in "Language and currency" **before** any question. Repeat this for the second business. |
| 3 | The first interview stops at 8 minutes of question time (lib/interviewer/budget.ts) | With two or more offers, the core questions need 490 seconds against a 480-second cap, so 13.5 is left open. The diagnosis card then shows "After the questions" with no button. | After the done card, open `/intake?ask=13.5` and answer it (Kineglow with Lex: `/chat?interview=1&ask=13.5`). You can also open `/report` directly. |
| 4 | A team of 3 means 8 weeks of watching | 1.6 = 3 counts as 2 employees, and any employee forces watching for 8 weeks (lib/mode/decide.ts l.17-18, l.85, l.118). A signed acknowledgement can shorten it, but not below 4 weeks. The engine refuses every write during the watch, except actions approved through Lex "on my word" (lib/execution/engine.ts l.430-443). Until "Decide now" is pressed, nothing executes at all, not even on-my-word approvals (engine.ts l.430-437). The /ops mark does not lift the watch. The test runs 3 to 4 weeks (TASKS-PHASE7.md). | Answer 1.6 truthfully (3). **Do not press "Decide now" on `/mode`** until Samuel decides how team size should count for test stores. That is a code question. |
| 5 | No company means station 2 | `not_registered` makes the business a "micro sole" business (lib/segments/segment.ts l.24: not_registered is a sole form). A micro_sole is capped at station 2 (SHADOW, lib/ladder/ladder.ts l.11; segment.ts l.77-79: micro_sole is capped at station 2). "Watch only" is the subscription tier's name, not the station (segment.ts l.82-84). Unmarked new stores also start in the 30-day shadow (ladder.ts; TASKS-PHASE7.md TS-1, TS-2, l.221-240). | The /ops test-store mark skips both the shadow and the cap. A marked store sits at station 3, where every action still asks first. |
| 6 | The /ops mark covers **every** operating business under the sign-in email (lib/ladder/test-store.ts l.85-89) | It would also mark any other ScaleX business on that email | Sign in with an email that owns no other ScaleX business. The stores' shared owner email works, because all three can read it. The owner types it live. Mark only after both businesses exist. |
| 7 | The report may need payment | If `STRIPE_SECRET_KEY` is set, `/report` opens Stripe checkout. The screen says "Opening checkout: the report is paid for before it is written" (messages/en.json l.786). The API answers 402, payment_required, "the report needs to be paid for first" (app/api/report/route.ts l.91-99). | If checkout opens, stop. Do not pay. Write it down. |
| 8 | "Lex acts on my word" is on by default, and the real-write switch may be on | One chat sentence to Lex can approve a real write. The switch is recorded as on since 2026-11-29 (docs/DEPLOY.md:50, commit `47f70877`). T103 and Rem 32 and Rem 101 still say Tedi turns it on at launch. While `/mode` is undecided, this risk is blocked: nothing executes before a mode decision (engine.ts l.430-437). | During the feed, never type approval-like sentences to Lex ("yes, do it", "publish", "send"). Give no write consent. Ask Tedi which is true. |
| 9 | Some facts do not fit the form | An offer row has one price, so quantity offers do not fit. Percentage card fees do not fit a cost row. Money fields take USD only, so the EUR plan price does not fit. | Put quantity offers in the offer description. Tell Lex the percentage fees. Leave the plan's amount empty and write the EUR price in "What is it?" (5.1). |
| 10 | The country is Hungary but the buyers are in the US | "Hungary" gives Hungarian benchmarks and Hungarian holidays for a US market. The holiday lines cover Hungary only (S-5). | This is known and accepted. Write down anything that reads wrong. |
| 11 | The site audit reads the password page | The link walker refuses any link containing "password" (lib/site/audit/links.ts l.50) | Do not run `/site` until after launch. |
| 12 | Payout assumptions are too hopeful | lib/cash/payout.ts assumes Shopify pays in 2 to 5 days and PayPal in 0 to 1. In fact payouts are paused until verification, and PayPal can hold money for up to 21 days (T49, T35). | Tell Lex the real payout facts (section 7). |
| 13 | The Shopify ID and admin address must stay private | — | Wherever ScaleX asks for the store's `.myshopify.com` address, a login or a key, the owner types it live. |

### What ScaleX can and cannot read yet

| Source | Can ScaleX read it now? | What to do |
|---|---|---|
| Shopify read (`/connections`) | Not yet. It needs a Dev Dashboard app with `read_orders` and `read_products`, installed in the **same Shopify organization** as the store (lib/connectors/providers/shopify.ts). Whether both stores share one organization is unknown. Each store has Hungary and Netherlands entities (T37). With zero orders it measures nothing. Real orders the team places later count as revenue. | Optional during the feed. The owner types the store address, Client ID and Client secret live. Without the optional `read_all_orders` scope, history is 60 days. |
| Shopify write (page text, bundles, markdowns) | Do not set up during the feed. It is a real write even behind the password. | Section 9. |
| Meta (ads read, publishing) | No. The stores have no ad account (T60). Social accounts are unknown (Rem 34, Rem 99). Meta business verification is blocked without a company. | After launch, once Levi has made the accounts. |
| TikTok posting and ads | No accounts on record. Posts stay private until TikTok audits ScaleX's app. | After launch. |
| Google Ads, GA4, Search Console | Nothing exists for these stores (T60) | After launch. |
| CJdropshipping, PayPal | No connector exists | Tell Lex the facts. |
| Site audit (`/site`) | Reads only the password page | After launch. |

---

## 4. The procedure in ScaleX, step by step

**A. Sign up (first business: PackSlim)**
1. Open `/signup`. The page says "Welcome to ScaleX".
2. Under "Work email", the owner types the email live (see blocker 6). Press "Create account".
3. The next screen says "Check your email". Open the link. It goes to `/login/confirm` and asks "Sign in as …?". Press "Sign in". You can also type the code under "Or type the code from the email"; the owner types it live. If the page says "Your link is below" instead, production email is not set up. Write it down and use the link shown.
4. You land on `/home`, which sends you to `/start` ("Let's set up your business").

**B. Language and currency (before any question)**
1. On `/start`, find the card "Language and currency".
2. Under "Your language", choose English.
3. Under "Currency", open "Choose a currency" and pick "USD: …". Press "Continue".
4. If you missed this step, fix it at `/settings/language` and press "Save for the business".

**C. The PackSlim interview on the form**
1. On the `/start` card "Tell us about your business", press "Fill in the form". This opens `/intake`.
2. Answer from section 5, top to bottom.
   - Choose answer tiles, then press "Next".
   - "I don't know" is a tile, shown only where the question allows it.
   - For money, type the number in the box marked "Exact" ($).
   - For lists, use "Add another row" and "Add detail". A row is kept only if its first field is filled.
   - In 1.4.1.3, 9.2 and 12.1 a row shows no boxes until you press "Add detail" on it. Press it on every row. In 3.1 and 5.1, press "Add detail" on each row to reach the description, "How is it charged?", the purchase type, "Status" and "What is it?".
3. If a panel says "Two answers disagree" or "One answer is outside the usual range", read it. If both answers are true, press "Confirm both". If one is wrong, press "Change one". Write down what it said.
4. The order may differ from this file if production runs in llm mode. Always check the question id.
5. When the done card says "The interview is complete.", open `/intake?ask=13.5` and answer 13.5 (blocker 3).

**D. Add the second business (Kineglow)**
1. Go to `/settings/team`, find the card "Another business" and press "Add another business". You can also use "Add another business" on `/login/choose`.
2. You land on `/start`. **Choose USD again** (step B).
3. Press "Talk it through with Lex". This opens `/chat?interview=1`. The questions are the same and Lex makes no model call here.
   - To skip a question, use "Skip for now". Inside a table row, "Leave this out" leaves that one field empty.
   - Tables: Lex asks each row's main fields. For 3.1 these are Name, What type is it?, Price, What does it cost you to deliver one?, and Roughly how many do you sell per month? (choose "Leave this out"). As soon as a row is finished, press "Add detail" and answer the rest. Then press "Add another row". Earlier rows cannot get detail later. For 1.4.1.3, 9.2 and 12.1, press "Add detail" after every row, or only the name or role is kept. End each table with "That's all".
   - To stop, use "Stop here".
4. Answer 1.1 ("Kineglow") first. Until then the business reads "A business not named yet".
5. Answer from section 6. Then open `/chat?interview=1&ask=13.5` to answer 13.5 with Lex. `/intake?ask=13.5` also works.
6. From now on, switch between the stores with the "Switch business" menu.

**E. Mark both as test stores (off camera)**
1. Open `/ops?key=…`. The owner types the key live. A wrong key shows "There is nothing here."
2. Find the card "our own test stores".
3. Fill in "The store’s sign-in email" (owner types it live), "Your name" (Tedi) and "Why" ("Our own dropshipping test stores, 3 to 4 week ScaleX test").
4. Press "Mark every business under this email as a test store". The result should say "marked 2 businesses".
5. After the test, someone must remove the mark (TASKS-PHASE7.md:240).

**F. Report, then the questions after it (each business)**
1. Open `/report` from "Your first diagnosis", button "Open my diagnosis".
2. The page shows "No report yet". Press "Read my profile now". If Stripe checkout opens, stop (blocker 7). There is a daily cap on new reports.
3. Back in `/intake`, answer the questions that follow the report, from the "after the report" tables. You can jump with the area tiles ("Business basics", "What you sell", "Running costs", and so on). "Back to the usual order" returns.
4. Use "Answer what you skipped" on the done card to see every skip.

**G. Leave these alone during the feed**
- `/mode`, button "Decide now" (blocker 4).
- Shopify write consent.
- `/site`.
- Any approval in Lex.
- `/connections` only if Tedi wants to try Shopify read (section 3).

---

## 5. PackSlim: intake answers in the order ScaleX asks

### 5.1 First interview (core questions)

**Business basics**

| id | question | answer to give | status | source |
|---|---|---|---|---|
| 1.1 | What is the name of the business? | PackSlim | stated | T93 |
| 1.1b | Which country does the business operate in? | Hungary | stated | The Shopify business country is Hungary (T97). Payments are in Levi's name in Hungary (T32). The question's help says it affects tax and data rules. The buyers are in the US (T95). |
| 1.2 | What type of business is this? | Online shop (`ecommerce_store`) | stated | S7 to S23 |
| 1.3 | In a few sentences, what does the business do? | "PackSlim is an online shop for US buyers. It sells a vacuum travel bag kit with a cordless pump, a tech pouch, a toiletry case and a luggage scale. Our supplier CJdropshipping ships every order from its US warehouse, so we hold no stock. The store is built but not open yet." | stated | T84; R 12-04 step 20 C1 |
| 1.4 | What does the business sell? | Physical products (`physical_products`) | stated | — |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.2 | Do you hold stock of your physical products? | No (`no`) | stated | CJ holds the stock (T45). "No" also keeps CJ's stock from being treated as ours. |

**Business basics**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.5 | What stage is the business in right now? | Preparing to launch (`preparing_to_launch`) | stated | Behind the password (T42) |
| 1.5.1 | What is your main focus right now? | Launch (`launch`) and First customers (`first_customers`) | stated | Status list 12-04 |
| 1.5b | When did the business start operating? | Pick 2026-12 (December 2026). There is no estimate mark here. The store was created 2026-12-01; no sales yet. | stated | T97 |
| 1.6 | How many people work in the business, including you? | 3 | stated | T40. Read blocker 4. |

**Premises & website**

| id | question | answer | status | source |
|---|---|---|---|---|
| 2.1 | Is the business online, physical, or both? | Online only (`online_only`) | stated | — |
| 2.1.2.1 | What is your website address? | packslim.com | stated | T27 |
| 2.2.1 | Do you sell locally, nationally or internationally? | International (`international`) | stated | Sold from Hungary to US buyers only (T95) |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 3.1 | List what the business sells. | The 4 rows below | see rows | see rows |
| 3.2 | Which one sells the most? | I don't know | unknown | No sales yet |

The 3.1 rows are the same in every field below. Leave margin, volume ("Roughly how many do you sell per month?"), segment and problems empty; ScaleX works margins out. On the form, press "Add detail" on each row to reach "Short description", "How is it charged?", the purchase type and "Status".
- What type is it?: Physical (`physical`)
- How is it charged?: One time (`one_time`)
- One-time, recurring or repeat purchase?: One time (`one_time`)
- Status: Active (`active`)

| Name | Price | What does it cost you to deliver one? | Short description | Source |
|---|---|---|---|---|
| Duo: Two Vacuum Bags with Cordless Pump | 99.00 USD | 48.59 USD (CJ price with free US shipping) | Two 17 L vacuum bags and a cordless USB-C pump. Color Charcoal. Ships from CJ's US warehouse by USPS, 3 to 7 days. | R 12-01; R 12-04 step 21; S7 |
| Tech Pouch: Padded Cable Organizer | 64.99 USD | 36.99 USD | Padded organizer with 8 compartments, water-resistant fabric, black. US stock. | R 12-01; S7 |
| Toiletry Case: Organizer with Removable Dividers | 29.99 USD | 12.00 USD | Toiletry case with removable dividers, black. Not deliverable to Alaska, Hawaii, US territories or APO/FPO addresses. | R 12-01; S7 |
| Luggage Scale: Backlit Digital Scale | 34.99 USD | 18.94 USD (ships free by DHL) | Weighs up to 110 lb (50 kg). Coin cell included. US stock, DHL 3 to 5 days. | S12B; R 12-03 |

These costs are CJ's quoted prices. They leave out card fees and ads.

**Sales & revenue**

| id | question | answer | status | source |
|---|---|---|---|---|
| 4.1 | Is money coming into the business at the moment? | Not launched (`not_launched`) | stated | T42 |
| 4.1n1 | What is missing before you can start selling? | "Payments are not active. Shopify Payments needs its setup and PayPal is inactive; both go in Levi's name. Step 23 partly ran on 7 December (A and D done, B waiting on Levi). Also open: the support@packslim.com mailbox, who answers customers, rules for lost parcels and cancellations, a test order and Levi's final look. The password comes off last." | stated | R 12-04 step 20 D2; S23; R 12-07 step 23; status list 12-04 |
| 4.1n2 | How do you plan to get your first customers? | "Short product videos on TikTok and Instagram first, made with ScaleX, then small paid tests. The videos wait until after launch. No social accounts are on record yet." | stated | T104, T99, T57, Rem 34 |

**Running costs**

| id | question | answer | status | source |
|---|---|---|---|---|
| 5.1 | What does the business pay every month regardless of sales? | Row 1: Category "Platform fees" (`platform_fees`). Amount: leave empty ("Leave this out" with Lex). How often: "Monthly" (`monthly`). Then "Add detail", and in "What is it?" type: "Shopify Basic plan, EUR 1 a month until 4 March 2027, then about EUR 27. Not entered as an amount because the form takes USD only." Row 2: Category Other (`other`); Amount 11.81 USD; How often: Annual (`annual`); then "Add detail", and in "What is it?" type: "Domain packslim.com". | stated | R 12-04 step 20 D4; T46; T27; EXP p3 |

**Customers**

| id | question | answer | status | source |
|---|---|---|---|---|
| 6.1a | Do you sell to consumers, to businesses, or both? | Consumers (B2C) (`b2c`) | stated | — |
| 6.3a | How do customers usually find you? | "No customers yet; the store is not open. Plan: short videos on TikTok and Instagram, then small paid tests." | stated | T104; S10 item 6 |

**Marketing**

| id | question | answer | status | source |
|---|---|---|---|---|
| 8.1 | Do you run paid advertising? | No (`no`) | stated | No ad accounts or pixels (T60) |
| 8.1e | Do you post content anywhere? | No | stated | No posts recorded. Videos wait until after launch (T57). If Levi has posted, the owner changes this live. |

**Operations & delivery**

| id | question | answer | status | source |
|---|---|---|---|---|
| 9.1 | Is the business operating normally right now? | Being set up (`being_set_up`) | stated | T42 |
| 9.3b | Is there a set way of handling customer questions, or is it ad hoc? | No | stated | Nobody is assigned (B6) and the mailbox is missing (B2) |

**Tools & software**

| id | question | answer | status | source |
|---|---|---|---|---|
| 10.1c | Do you have any automations set up already? | Yes | stated | CJ pulls in each new order by itself (T45) |

**Legal & tax**

| id | question | answer | status | source |
|---|---|---|---|---|
| 11.3 | What advertising or industry restrictions apply in your field, if any? | "We never claim 'certified', 'waterproof', IP67 or '60%'. TikTok ads ban before-and-after videos, so the Duo video must be trimmed before TikTok ads point at it. Meta restricts ad accounts after complaints about late or missing orders. TikTok may ask for business registration." | stated | T31; copy notes; T75; EXP p5-6 |

**Competitors**

| id | question | answer | status | source |
|---|---|---|---|---|
| 12.1 | Who are your main competitors? | The 3 rows below. On the form, press "Add detail" on each row first. | estimate (research) | RV, 2026-11-28 |

| Name | What do they sell? | Their typical prices | Their strengths |
|---|---|---|---|
| GONGSHI (Amazon) | Travel vacuum bag set with electric pump | 20.88 USD | 10K+ bought in past month (earlier sweep, not rechecked on 11-28) |
| Walmart 15-pack | 15 vacuum bags with rechargeable pump | 26.38 USD | 4.4 stars from 229 reviews |
| 2PackBag | One-product Shopify store, travel kit with pump | 64.99 USD | Product updated 2026-11-28 |

**Your targets**

| id | question | answer | status | source |
|---|---|---|---|---|
| 13.1 | What do you want to achieve in the next 3, 6 and 12 months? | One row. Time horizon: 3 months (`3_months`). Area: Launch (`launch`). What do you want to achieve?: "Open the store and run it as ScaleX's live test for 3 to 4 weeks. It may fail, and that is fine." Target number, if there is one: leave empty (unknown). | stated | T103; specs/architecture-v2.md D100 |
| 13.2 | What is the single biggest thing stopping growth right now? | Other (`other`). Tell Lex: payments are not active yet, so the store cannot open. | stated | R 12-04 step 20 D2 |
| 13.5 | What would you never want the business to do, regardless of results? | "Never claim 'certified', 'waterproof', IP67 or '60%'. No fake reviews and no fake discounts, such as 'Save $X' against a price never charged. No hidden refund conditions. Never chase suppliers or press them on timing." | stated | T31; copy notes; store-look input.md; T94; T87 |

If the time cap ends the interview first, answer 13.5 at `/intake?ask=13.5`.

### 5.2 After the report (important questions)

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.2.2 | How do products reach the customer if you don't hold stock? | Dropshipping (`dropshipping`) | stated | T45 |
| 1.4.1.3 | Who supplies your products? | One row. Supplier name: CJdropshipping. Then "Add detail". Country: United States (all four ship from CJ's US warehouse). Which products do they supply?: all four. Typical purchase price: leave empty (it is on each offer). Delivery time in days: 11 (leaves in 1 to 3 business days, arrives 3 to 8 business days later). Payment terms: "Paid by hand per order before it ships, by card or PayPal; no balance". Any reliability problems?: "CJ removed the Packing Cubes twice and the old Luggage Scale without warning. An alternative CJ seller exists for the Duo only (55.30 USD, 108 in stock on 12-01)." Do you have an alternative supplier for this?: No. Do import duties or customs apply?: No. | Delivery days estimate (note the id); the rest stated | R 12-04 step 20 C1; S8; R 12-02 step 10; R 12-03 step 12, step 17; R 12-01 |
| 1.4.1.4 | Do you make or customise the products yourself? | No | stated | — |
| 1.4.1.5 | Do you ship products to customers? | Yes | stated | — |
| 1.4.1.5b | Who pays for shipping? | Business pays (`business_pays`): free US shipping on every order, no minimum | stated | S8; T25 |
| 1.4.1.5c | What goes wrong with returns, or lost and damaged parcels? | "No orders yet. Sales are final. Faulty, damaged or wrong items: the buyer emails a photo or short video within 14 days of delivery, we replace or refund, and the item does not need to come back. Rules for lost parcels and cancelling are not decided." | stated | S11 item 5; T60 (B7) |
| 1.4.1.6 | Do you deliver locally yourself? | No | stated | — |

**Business basics**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.6a | How would you describe the size of the business? | A small team (`small`) | stated | T40 |

**Premises & website**

| id | question | answer | status | source |
|---|---|---|---|---|
| 2.1.2.2 | Can customers buy directly on the website? | Yes | stated | Cart works (R 12-04 step 20) |
| 2.1.2.4 | Which platforms do you sell or publish on? | Shopify (`shopify`) | stated | — |
| 2.2.3 | What is the website mainly for? | Sales (`sales`) | stated | — |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 3.3 | Which one has the best profit margin? | Toiletry Case: Organizer with Removable Dividers | estimate (note the id) | Price minus CJ cost, from section 5.1 |
| 3.4 | Which one do you most want to grow? | Duo: Two Vacuum Bags with Cordless Pump | stated | The store was built around it as product 1 (T101) |

**Sales & revenue**

| id | question | answer | status | source |
|---|---|---|---|---|
| 4.3b | Do you feel your prices are too low, too high, or about right? | Unsure (`unsure`) | unknown | No sales yet |

**Running costs**

| id | question | answer | status | source |
|---|---|---|---|---|
| 5.2 | Which costs go up when you sell more? | "Skip for now". The fees are percentages and do not fit; tell Lex (section 7). | — | T53 |
| 5.3c | How much debt or financing is the business carrying? | I don't know. No loan appears in any record. The owner may type 0 USD live if sure. | unknown | — |
| 5.3d | Where do you think money is being wasted? | I don't know | unknown | — |

**Customers**

| id | question | answer | status | source |
|---|---|---|---|---|
| 6.1b | What problem are customers trying to solve? | "More room in the same case, and everything in its place when they travel." | stated | About page (S11 item 4); home hero (theme `templates/index.json`) |
| 6.1c | What makes people hesitate before buying? | "Estimate: No customers yet. Our guesses: sales are final, and similar bag sets cost 21 to 26 USD on Amazon and Walmart." | estimate | EXP p5; RV |
| 6.1d | Describe your typical customer. | "Estimate: US adults who travel or store clothes. Holiday travellers are the strongest group in December." | estimate | RV audience note |
| 6.2 | Are there clearly different types of customer? | I don't know | unknown | — |
| 6.4 | Do you keep a list of customer contacts anywhere? | No | stated | Store not open |

**Sales channels**

| id | question | answer | status | source |
|---|---|---|---|---|
| 7.4 | What happens between someone first hearing about you and paying? | "Estimate: Not open yet. Planned: a short video on TikTok or Instagram, then the product page, then Shopify checkout by card or PayPal once payments are active." | estimate | T104; S10 item 6 |
| 7.5 | Do you use any sales materials? | Product pages (`product_pages`) | stated | — |

**Marketing**

| id | question | answer | status | source |
|---|---|---|---|---|
| 8.1h | Which social accounts does the business have? | I don't know | unknown | Rem 34, Rem 99 |
| 8.2a | Do you have a logo and brand colours? | Yes | stated | T46; theme settings |
| 8.2b | One sentence: why choose you? | "PackSlim does one job: it helps you pack well, with more room in the same case." | stated | S11 item 4 |
| 8.2d | Who is the face of the business, if anyone? | I don't know | unknown | — |
| 8.3a | Do you collect email addresses or leads from people who don't buy immediately? | Yes | stated | Theme `templates/index.json` (details in 5.4) |
| 8.3b | Where can people read reviews or testimonials about you? | "None yet. We will not post made-up reviews." | stated | store-look input.md |

**Operations & delivery**

| id | question | answer | status | source |
|---|---|---|---|---|
| 9.1b | What takes up the most time each week? | "Estimate: Building the stores: admin steps through the browser agent, supplier questions, photos and videos." | estimate | T25 to T99 |
| 9.1c | What goes wrong most often? | "CJ removes listings without warning. Suppliers leave product questions unanswered. Signing in depends on one teammate being available." | stated | T66, T85, T25; chat 12-07 |
| 9.2 | Who works in the business and what do they do? | Row 1: Role "Co-owner: payments and brand", Type "Owner" (`owner`), Main tasks "Payments (in his name), brand review, social accounts". Row 2: Role "Co-owner: builds and runs the stores", Type "Owner", Main tasks "Builds and runs both stores through the browser agent". Row 3: Role "Co-owner: ScaleX and marketing automation", Type "Owner", Main tasks "Builds ScaleX, marketing automation, feeds the stores into ScaleX". Leave hours, cost and replaceability empty. All three are owners because they share the stores and split the money equally (T40). | stated | T40, T97, T99 |
| 9.2b | What do you personally spend most of your time on? | "Samuel builds the stores, Levi handles payments and brand, Tedi builds ScaleX." | stated | T40, T99 |
| 9.3a | How do customers contact you when they have a problem? | Email (`email`), Contact form (`contact_form`) | stated | S8 |
| 9.3c | What do customers ask about most often? | I don't know | unknown | No customers |
| 9.4a | Are any of your processes written down? | Yes | stated | S7 to S23 (details in 5.4) |
| 9.4b | Which part of running the business causes you the most stress? | "Estimate: Getting payments set up in time; we started late." | estimate | Levi, chat 12-04: "we are late by 5 almost 6 days" |

**Tools & software**

| id | question | answer | status | source |
|---|---|---|---|---|
| 10.1 | Which tools and software do you use? | "Shopify Basic, the CJdropshipping app, Porkbun for domains, Proton Mail (free), Higgsfield for photos and videos, Claude Code and Claude in Chrome to build the store, Shopify CLI for the theme, Discord for team chat, PayPal for the plan bill." | stated | T27, T95, T89 |
| 10.1b | Which of these areas do you already have a tool for? | Website platform (`website_platform`), AI tools (`ai_tools`), Automation (`automation`) | stated | — |
| 10.2 | Which of these do you still do by hand? | Order processing (`order_processing`), Checking stock (`checking_stock`), Customer support (`customer_support`) | stated | T45; R 12-04 step 20 |
| 10.3 | If one task could disappear tomorrow, which would it be? | I don't know | unknown | — |
| 10.4a | What numbers do you already track, and where? | "No sales numbers yet. Stock is checked in CJ and Shopify. Costs and prices are in our notes." | stated | T44 |

**Legal & tax**

| id | question | answer | status | source |
|---|---|---|---|---|
| 11.1a | What legal form is the business? | Not registered (`not_registered`) | stated | T32; S23. Shopify's business type is set to "Individual" in Levi's name, not saved yet (R 12-07 step 23). |
| 11.1b | What is your VAT status? | Unsure (`unsure`) | unknown | — |
| 11.1c | Which licences, permits or insurance does the business need? | "None held. US sales tax is not collected below each state's threshold, usually 100,000 USD." | stated | T42 |
| 11.1d | Do you have terms and conditions and a privacy policy published? | Yes | stated | T44 (details in 5.4) |
| 11.2a | Which platform could the business not survive losing? | "Estimate: Shopify and CJdropshipping (every product comes from CJ)." | estimate | — |
| 11.2b | What could stop the business tomorrow? | "Shopify Payments verification failing or payouts paused; CJ removing the Duo (32 in US stock); signing in depending on one teammate; Shopify's Hungarian processor lists dropshipping as restricted." | stated | T49, T44; chat 12-07 |

**Competitors**

| id | question | answer | status | source |
|---|---|---|---|---|
| 12.2a | What makes you different from them? | "US stock with free shipping, arriving in 3 to 8 business days. A calm, premium travel brand in plain words." | stated | S8; S9 |
| 12.2b | What proof do you have? | "None yet: no sales or reviews." | stated | — |
| 12.2c | Where are competitors clearly better? | "Price and reviews: similar sets cost 21 to 26 USD on Amazon and Walmart, with many reviews." | stated | RV |
| 12.3a | Is demand in your market growing, stable or shrinking? | Unsure (`unsure`) | unknown | — |
| 12.3b | Do customers in your market shop mainly on price? | Yes | estimate (note the id) | Every product checked sells for 10 to 25 USD on Amazon or Walmart (EXP p5; T104) |

**Your targets**

| id | question | answer | status | source |
|---|---|---|---|---|
| 13.3a | What have you already tried to grow the business? | "Nothing yet; the store is not open. We researched 16 products and picked this one." | stated | T104, T101 |
| 13.3b | What failed, and why? | "CJ removed the Packing Cubes twice and the first Luggage Scale. The name Stowaire was dropped because it did not say 'packing' (Levi's review). Europe was dropped for the US because CJ had no pump kit in Europe and duty made it dear." | stated | T66, T85, T94, T95 |
| 13.3c | What should definitely not be tried again? | I don't know | unknown | — |
| 13.4 | Are you planning any of these? | New products (`new_products`): a Packing Cubes replacement after Kineglow. More paid ads (`more_paid_ads`): small paid tests. | stated | Rem 16; T104 |

**Files & documents**

| id | question | answer | status | source |
|---|---|---|---|---|
| 14.1 | Upload anything useful | Skip. "File uploads aren’t open yet." | — | — |
| 14.1b | Which of these do you have available? | Product photos (`product_photos`), Videos (`videos`), Logo (`logo`), Written procedures (SOPs) (`sops`) | stated | T75, T80, T46 |

### 5.3 Deep questions

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.5a | Which carriers do you use? | "USPS for most items, DHL for the Luggage Scale, both inside the US." | stated | R 12-04 step 20 C1 |
| 8.2c | What should customers feel about the brand? | "Calm, warm, quiet premium, like a good luggage brand." | stated | S9 |
| 10.4b | Could you export that data if needed? | I don't know | unknown | — |

### 5.4 Extra facts for Lex (the form does not ask)

- **US stock**, newest on 2026-12-04: Duo 32, Tech Pouch 40, Toiletry Case 50, Luggage Scale 450 (R 12-04 step 22). The Toiletry Case showed 51 on 3 and 4 December.
- **Margins before fees and ads:** Duo 51%, Tech Pouch 43%, Toiletry Case 60%, Luggage Scale 46%. These are worked out from section 5.1.
  - Best margin (3.3): the Toiletry Case, 60 percent before fees. The Duo earns the most dollars: 50.41 USD.
- **Words the Yes/No answers could not hold:**
  - 2.1.2.2: buying works once the store is launched (R 12-04 step 20).
  - 8.3a: there is a sign-up form ("Packing notes. Now and then."), but nobody sends anything yet (theme `templates/index.json`).
  - 9.4a: the written processes are numbered step files for every store task (S7 to S23).
  - 11.1d: the policies are Shopify's automatic ones. They still show the old Proton address (T44).
- **Policies:**
  - All sales are final, with no change-of-mind returns.
  - Faulty, damaged or wrong items are replaced or refunded on a photo within 14 days.
  - Refunds take 5 to 10 business days (S11 item 5).
  - "We reply within 6 hours" is promised on the pages, but nobody is assigned (S10; B6).
- **Shipping:** free in the US, leaves in 1 to 3 business days, arrives 3 to 8 business days later, with tracking (S8).
- **Checkout:**
  - Order numbers start with PS (R 12-04 step 20 E).
  - Payment is captured automatically and nothing is fulfilled automatically (R 12-04 step 21).
  - The buyer sees "Standard: FREE" (R 12-04 step 22).
- **Dropped products:**
  - Packing Cubes: CJ removed them twice; the second listing was 64.99 USD against a cost of 32.00 USD (R 12-03 step 17).
  - Essentials set: 39.99 USD against a cost of 16.95 USD. It is a Draft because the supplier has no real photos (R 12-02 step 11).
  - The old Luggage Scale was removed by CJ (R 12-03 step 12).
- **Media:**
  - Each product has 2 photos.
  - There are 20-second videos for the Duo and the Toiletry Case. The Duo supplier said "Hello, yes" to use in the store and in TikTok and Instagram ads (T74).
  - The Scale and the Tech Pouch have no video (Rem 24).
- **Brand:**
  - Cream and deep green colours, Lora and Inter fonts.
  - Hero line: "Pack with care. Travel with ease."
  - Levi wants it premium, with no sign of dropshipping (T99; theme files).
- **Christmas:** about 14 December is the last safe order date for US stock (T60).
- **Research figures, not team targets:** a cost per sale of 18 USD to plan with and 25 USD to stress-test (RV).

---

## 6. Kineglow: intake answers in the order ScaleX asks

### 6.1 First interview (core questions)

**Business basics**

| id | question | answer to give | status | source |
|---|---|---|---|---|
| 1.1 | What is the name of the business? | Kineglow | stated | T86 |
| 1.1b | Which country does the business operate in? | Hungary | stated | The store's business country is Hungary (R 12-04 step 20 D1). Buyers are US only. |
| 1.2 | What type of business is this? | Online shop (`ecommerce_store`) | stated | — |
| 1.3 | In a few sentences, what does the business do? | "Kineglow is an online shop for US buyers. It sells six battery lights for the home; five have a motion sensor. Our supplier CJdropshipping ships five lights from China, 7 to 13 days after they leave, and one from its US warehouse. We hold no stock. The store is built but not open yet." | stated | COPY; R 12-03 step 15 |
| 1.4 | What does the business sell? | Physical products (`physical_products`) | stated | — |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.2 | Do you hold stock? | No (`no`) | stated | T45 |

**Business basics**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.5 | What stage is the business in? | Preparing to launch (`preparing_to_launch`) | stated | T42, T51 |
| 1.5.1 | What is your main focus right now? | Launch (`launch`) and First customers (`first_customers`) | stated | Status list 12-04 |
| 1.5b | When did the business start operating? | Pick 2026-12 (December 2026). There is no estimate mark here. The store was created 2026-12-02; no sales yet. | stated | T94, T95 |
| 1.6 | How many people work in the business, including you? | 3 | stated | T40. Read blocker 4. |

**Premises & website**

| id | question | answer | status | source |
|---|---|---|---|---|
| 2.1 | Online, physical, or both? | Online only (`online_only`) | stated | — |
| 2.1.2.1 | What is your website address? | kineglow.com | stated | T27 |
| 2.2.1 | Locally, nationally or internationally? | International (`international`) | stated | US buyers only, run from Hungary (T73) |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 3.1 | List what the business sells. | The 6 rows below | see rows | see rows |
| 3.2 | Which one sells the most? | I don't know | unknown | No sales yet |

The 3.1 rows are the same in every field below. Leave margin, volume ("Roughly how many do you sell per month?", "Leave this out" with Lex), segment and problems empty. With Lex, press "Add detail" right after each row to reach "Short description", "How is it charged?", the purchase type and "Status".
- What type is it?: Physical (`physical`)
- How is it charged?: One time (`one_time`)
- One-time, recurring or repeat purchase?: One time (`one_time`)
- Status: Active (`active`)

"What does it cost you to deliver one?" is CJ's product cost plus CJ's US shipping quote. It is an **estimate**: these are CJ quotes of 12-03 (R 12-03 step 14). CJ raised US shipping 0.01% to 9.04% from 5 to 7 Dec, so recheck before pricing changes (R 12-07 step 23). A row has no estimate mark, so each description below ends with "(estimate)". Whether US import duty is already inside CJ's price is not proven (section 7). The cost with duty is given in the description.

| Name | Price | What does it cost you to deliver one? | Short description (type it as shown) | Source |
|---|---|---|---|---|
| Cat-Eye: Motion Sensor Light Bar | 24.99 USD | 8.65 USD | "50 cm motion sensor bar, White or Black. Built-in rechargeable battery, 400 mAh, USB-C, about 2.5 to 3 hours of light (supplier). Ships from China. Offer: 2 for 39.98 USD. Cost 12.16 USD if duty applies. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 steps 14 and 15; R 12-04 step 22 E; R 12-07 step 23 |
| Ribbon: Motion Sensor Light Strip | 22.99 USD (Battery Box) | 8.23 USD (Battery Box) | "Motion sensor strip, 100 cm. Battery Box version 22.99 USD; Rechargeable version 25.99 USD (single cost unknown). Offers: 2 for 34.98 USD (Battery Box), 2 for 39.98 USD (Rechargeable). Ships from China. Cost 12.15 USD if duty applies. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 steps 14 to 17 |
| Cube: Motion Sensor Wall Light | 39.99 USD | 19.38 USD | "Black motion sensor wall light, lithium 2200 mAh, USB charging. Ships from China. Offer: 2 for 69.98 USD. Cost 26.13 USD if duty applies. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 steps 14 and 15; COPY cube |
| Mini: Motion Sensor Light | 21.99 USD (single) | 10.72 USD | "Small rechargeable motion light, Black or Silver on the store; the seller says the Silver one is white, rename pending. 4-Pack 54.99 USD. Offer: 3 single lights for 44.97 USD. Ships from China. Cost 15.90 USD if duty applies. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 steps 14 and 15; R 12-07 step 23 |
| Pair: Motion Sensor Cabinet Lights | 44.99 USD (white 2-pack) | 19.83 USD | "Two white cabinet lights, 350 mAh each, USB-C, indoor only. Ships from CJ's US warehouse by USPS, 3 to 7 days. No import duty. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 steps 14 and 15; DUT 14 |
| Gallery: Gold Picture Light | 49.99 USD | 18.98 USD | "Gold picture light, 40 cm, 4400 mAh battery, with a remote. No motion sensor. Ships from China. Cost 25.11 USD if duty applies. Cost is a CJ quote of 12-03 (estimate)." | R 12-03 step 15; R 12-04 step 22 E |

**Sales & revenue**

| id | question | answer | status | source |
|---|---|---|---|---|
| 4.1 | Is money coming into the business? | Not launched (`not_launched`) | stated | T42 |
| 4.1n1 | What is missing before you can start selling? | "Payments are not active. Shopify Payments needs its setup and PayPal is inactive; both go in Levi's name. Step 23 partly ran on 7 December (A and D done, B waiting on Levi). Also open: the support@kineglow.com mailbox, who answers customers, store rules, a test order, Levi's look at the finished store, and the battery papers asked from CJ. The password comes off last." | stated | R 12-04 step 20 D2; S23; R 12-07 step 23; status list 12-04; T25 |
| 4.1n2 | How do you plan to get your first customers? | "Short videos first, made with ScaleX, then small paid tests. The videos wait until after launch. No social accounts are on record yet." | stated | T104, T100, T57, Rem 34 |

**Running costs**

| id | question | answer | status | source |
|---|---|---|---|---|
| 5.1 | What does the business pay every month regardless of sales? | Row 1: Category "Platform fees" (`platform_fees`). Amount: leave empty ("Leave this out" with Lex). How often: "Monthly" (`monthly`). Then "Add detail", and in "What is it?" type: "Shopify Basic plan, EUR 1 a month until 5 March 2027, then about EUR 27. Not entered as an amount because the form takes USD only." Row 2: Category Other (`other`); Amount 11.81 USD; How often: Annual (`annual`); then "Add detail", and in "What is it?" type: "Domain kineglow.com". | stated | R 12-04 step 20 D4; T27; EXP p3 |

**Customers**

| id | question | answer | status | source |
|---|---|---|---|---|
| 6.1a | Consumers, businesses, or both? | Consumers (B2C) (`b2c`) | stated | — |
| 6.3a | How do customers usually find you? | "No customers yet; the store is not open. Plan: short videos, then small paid tests." | stated | T104 |

**Marketing**

| id | question | answer | status | source |
|---|---|---|---|---|
| 8.1 | Do you run paid advertising? | No (`no`) | stated | T60 |
| 8.1e | Do you post content anywhere? | No | stated | No posts recorded. Videos wait until after launch (T57, T62). The owner changes this live if wrong. |

**Operations & delivery**

| id | question | answer | status | source |
|---|---|---|---|---|
| 9.1 | Is the business operating normally? | Being set up (`being_set_up`) | stated | T42 |
| 9.3b | Set way of handling customer questions? | No | stated | B6, B2 |

**Tools & software**

| id | question | answer | status | source |
|---|---|---|---|---|
| 10.1c | Any automations set up already? | Yes | stated | CJ order sync is on (R 12-04 step 20 C1) |

**Legal & tax**

| id | question | answer | status | source |
|---|---|---|---|---|
| 11.3 | What advertising or industry restrictions apply? | "Five lights hold lithium batteries, and no supplier has given UN38.3 or FCC papers. FCC papers need a US responsible party, which none of us is. If the Gallery remote uses a coin cell, the federal coin-battery rule applies; its battery type is not yet known. California's charger rule may reach retailers; that risk is accepted. We never write 'certified'. The Gallery has no motion sensor, so it stays out of motion-sensor ads. The Cube's '20 days' is never used without its basis. TikTok may ask for business registration, and Meta restricts ad accounts after delivery complaints." | stated | T31, T34, T25; COPY notes, picture note 5; EXP p5-6 |

**Competitors**

| id | question | answer | status | source |
|---|---|---|---|---|
| 12.1 | Who are your main competitors? | The 2 rows below. With Lex, press "Add detail" after each row. | estimate (research) | LR, 2026-11-30 |

| Name | What do they sell? | Their typical prices | Their strengths |
|---|---|---|---|
| MCGOR (Amazon) | Motion sensor light bars, 2-pack | Leave empty ("Leave this out" with Lex) | 9K+ bought in past month |
| VST | 68 mm mini motion lights | 29.99 USD for a 3-pack at Wayfair; 36.98 USD delivered at its own shop | 600 ratings on Amazon (LR; T77) |

**Your targets**

| id | question | answer | status | source |
|---|---|---|---|---|
| 13.1 | What do you want to achieve in the next 3, 6 and 12 months? | One row: 3 months (`3_months`); Launch (`launch`); "Open the store and run it as ScaleX's live test for 3 to 4 weeks. It may fail, and that is fine." Target number, if there is one: leave empty. | stated | T103; D100 |
| 13.2 | Single biggest thing stopping growth? | Other (`other`). Tell Lex: payments are not active, so the store cannot open. | stated | R 12-04 step 20 D2 |
| 13.5 | What would you never want the business to do? | "Never claim 'certified'. If anyone reports heat or smoke, stop selling that light the same day. Never put the Gallery in motion-sensor ads. No fake reviews or fake discounts. Never chase suppliers or press them on timing." | stated | T31; COPY notes; T87 |

### 6.2 After the report (important questions)

Where a row says "Same as PackSlim", give the PackSlim answer from 5.2 with the same source.

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.2.2 | How do products reach the customer? | Dropshipping (`dropshipping`) | stated | — |
| 1.4.1.3 | Who supplies your products? | Row 1: Supplier name CJdropshipping, then "Add detail". Country: China. Which products do they supply?: Cat-Eye, Ribbon, Cube, Mini, Gallery. Delivery time in days: 16 (leaves in 1 to 3 business days, then 7 to 13 days). Payment terms: "Paid by hand per order before it ships". Any reliability problems?: "Suppliers are slow to answer product questions. The Mini, Cube and Gallery sellers answered on 6 Dec; the Ribbon battery question and the battery papers ticket are still open. No workable supplier outside CJ was found." Do you have an alternative supplier for this?: No. Do import duties or customs apply?: Yes. Row 2: Supplier name CJdropshipping, then "Add detail". Country: United States. Which products do they supply?: Pair. Delivery time in days: 10 (1 to 3 days, then 3 to 7). Do import duties or customs apply?: No. | Days estimate (note the id); the rest stated | R 12-03 step 15; T60, T77; DUT; R 12-07 step 23 |
| 1.4.1.4 | Make or customise the products? | No | stated | — |
| 1.4.1.5 | Ship products to customers? | Yes | stated | — |
| 1.4.1.5b | Who pays for shipping? | Business pays (`business_pays`): free US shipping, every order tracked | stated | COPY shipping_html |
| 1.4.1.5c | What goes wrong with returns or lost parcels? | "No orders yet. Sales are final. Faulty, damaged or wrong items are replaced or refunded on a photo or video within 14 days. Not decided: lost parcels, cancelling, whether a faulty item must come back, split parcels, and the Lunar New Year pause." | stated | COPY refund_html, note 23; Rem 83 |
| 1.4.1.6 | Deliver locally yourself? | No | stated | — |

**Business basics and website**

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.6a | Size of the business? | A small team (`small`) | stated | T40 |
| 2.1.2.2 | Can customers buy directly on the website? | Yes | stated | Cart checked (T64) |
| 2.1.2.4 | Which platforms? | Shopify (`shopify`) | stated | — |
| 2.2.3 | What is the website mainly for? | Sales (`sales`) | stated | — |

**What you sell**

| id | question | answer | status | source |
|---|---|---|---|---|
| 3.3 | Which one has the best profit margin? | Cat-Eye: Motion Sensor Light Bar | estimate (note the id) | Worked out from section 6.1 (figures in 6.4) |
| 3.4 | Which one do you most want to grow? | I don't know | unknown | No stated choice |

**Sales & revenue**

| id | question | answer | status | source |
|---|---|---|---|---|
| 4.3b | Prices too low, too high, or about right? | Unsure (`unsure`) | unknown | — |

**Running costs**

| id | question | answer | status | source |
|---|---|---|---|---|
| 5.2 | Costs that go up with sales | "Skip for now". Tell Lex the fees, and the possible duty refunds. | — | T53; COPY |
| 5.3c | Debt or financing | I don't know (no loan recorded) | unknown | — |
| 5.3d | Where is money wasted? | I don't know | unknown | — |

**Customers**

| id | question | answer | status | source |
|---|---|---|---|---|
| 6.1b | What problem are customers trying to solve? | "Light when they walk in, without searching for a switch in the dark: halls, stairs, wardrobes, cabinets and beds." | stated | Search description (S20); HOME |
| 6.1c | What makes people hesitate? | "Estimate: No customers yet. Our guesses: sales are final, most lights take 8 to 16 business days, and similar lights cost 9 to 30 USD elsewhere." | estimate | T60; LR |
| 6.1d | Typical customer? | I don't know | unknown | No audience research recorded |
| 6.2 | Different types of customer? | I don't know | unknown | — |
| 6.4 | Keep a list of customer contacts? | No | stated | — |

**Sales channels and marketing**

| id | question | answer | status | source |
|---|---|---|---|---|
| 7.4 | From hearing about you to paying | Same as PackSlim | estimate | T104 |
| 7.5 | Sales materials | Product pages (`product_pages`) | stated | — |
| 8.1h | Social accounts and handles | I don't know. The footer has no social links. | unknown | Rem 34, Rem 99 |
| 8.2a | Logo and brand colours? | Yes | stated | T46, T72 |
| 8.2b | One sentence: why choose you? | "You move, and the light turns on." | stated | COPY about_html; HOME |
| 8.2d | Face of the business | I don't know | unknown | — |
| 8.3a | Collect emails from people who don't buy? | Yes | stated | HOME; COPY note 28 (details in 6.4) |
| 8.3b | Where can people read reviews? | "None yet. We will not post made-up reviews." | stated | — |

**Operations, tools, legal**

| id | question | answer | status | source |
|---|---|---|---|---|
| 9.1b | Most time each week | Same as PackSlim | estimate | — |
| 9.1c | What goes wrong most often | "Suppliers are slow to answer product questions. The Mini, Cube and Gallery sellers answered on 6 Dec, but the Ribbon battery and the battery papers are still open. Signing in depends on one teammate being available." | stated | Rem 69 to 77; R 12-07 step 23; chat 12-07 |
| 9.2 | Who works in the business | Same three rows as PackSlim | stated | T40 |
| 9.2b | Your own time | Same as PackSlim | stated | — |
| 9.3a | How customers contact you | Email (`email`), Contact form (`contact_form`) | stated | S18 |
| 9.3c | What customers ask most | I don't know | unknown | — |
| 9.4a | Processes written down? | Yes | stated | S13 to S23 (details in 6.4) |
| 9.4b | Most stress | Same as PackSlim | estimate | — |
| 10.1, 10.1b, 10.2, 10.3, 10.4a | Tools, tool areas, manual work, one task to drop, numbers tracked | Same as PackSlim | same | — |
| 11.1a | Legal form | Not registered (`not_registered`) | stated | T32 |
| 11.1b | VAT status | Unsure (`unsure`) | unknown | — |
| 11.1c | Licences, permits, insurance | "None held. Battery test papers (UN38.3) and safety data sheets were asked from CJ on 4 December, with no reply by 7 December. US sales tax is not collected below each state's threshold." | stated | R 12-04 step 22 D; R 12-07 step 23; T42 |
| 11.1d | Terms and privacy published? | Yes | stated | R 12-03 step 18 (details in 6.4) |
| 11.2a | Platform you could not lose | "Estimate: Shopify and CJdropshipping" | estimate | — |
| 11.2b | What could stop the business tomorrow | "A heat or smoke report on a light; Shopify Payments verification failing; an import charge we promised to refund; signing in depending on one teammate." | stated | T31, T49; COPY |

**Competitors and targets**

| id | question | answer | status | source |
|---|---|---|---|---|
| 12.2a | What makes you different? | "A premium look in plain words, offers when you buy two or more, and free US shipping." | stated | T100; S17, S18 |
| 12.2b | Proof | "None yet." | stated | — |
| 12.2c | Where competitors are better | "Price, reviews and speed: similar lights cost 9 to 30 USD on Amazon, Walmart and Wayfair, and most of ours take 8 to 16 business days." | stated | LR; T60 |
| 12.3a | Demand growing, stable or shrinking? | Unsure (`unsure`) | unknown | — |
| 12.3b | Customers shop mainly on price? | Yes | estimate (note the id) | Every light category was judged commoditised (T101; LR) |
| 13.3a | What have you tried to grow it? | "Nothing yet; the store is not open." | stated | — |
| 13.3b | What failed and why? | "The name Oriel was dropped for a name that says what the lights do (Levi's review). Most of the exact lights exist only in China stock, and suppliers outside CJ were not workable." | stated | T89, T79, T77 |
| 13.3c | Not to try again | I don't know | unknown | — |
| 13.4 | Planning any of these? | More paid ads (`more_paid_ads`) | stated | T104 |
| 14.1 | Upload | Skip. "File uploads aren’t open yet." | — | — |
| 14.1b | Available assets | Product photos (`product_photos`), Videos (`videos`): the 16-second hallway film, Logo (`logo`), Written procedures (SOPs) (`sops`) | stated | T62, T71, T46 |

### 6.3 Deep questions

| id | question | answer | status | source |
|---|---|---|---|---|
| 1.4.1.5a | Carriers | "CJPacket SP Sensitive for the China lights; USPS for the Pair." | stated | R 12-03 step 15 |
| 8.2c | Brand feeling | "The room wakes up. Premium, high quality motion lighting." | stated | T72, T100 |
| 10.4b | Could you export the data? | I don't know | unknown | — |

### 6.4 Extra facts for Lex (the form does not ask)

- **Margins before duty, fees and ads** (worked out from 6.1): Cat-Eye 65%, Ribbon (Battery Box) 64%, Gallery 62%, Pair 56%, Cube 52%, Mini 51%. The Cat-Eye is best (3.3). If duty applies, the Pair is best (56%).
- **Words the Yes/No answers could not hold:**
  - 2.1.2.2: buying works once the store is launched (T64).
  - 8.3a: there is a form ("New lights. Now and then."), but nobody sends anything yet, and a postal address is needed first (HOME; COPY note 28).
  - 9.4a: the written processes are the step files (S13 to S23).
  - 11.1d: the policies are Shopify's automatic ones. They still show the old Proton address (R 12-03 step 18).
- **Stock (factory or CJ):**
  - Cat-Eye: White 9,694, Black 6,816.
  - Ribbon: Battery Box 11,103, Rechargeable 11,843.
  - Cube: 7,600.
  - Mini: 5,014 to 6,788 per variant.
  - Gallery: 8,026.
  - Pair: **48** in CJ's US warehouse.
  - Sources: R 12-04 steps 20 and 22.
- **Christmas:** only the Pair can still be promised for Christmas. The China lights cannot (Rem 36, Rem 87).
- **Duty:**
  - The store promises: "If you are ever asked to pay an import charge on your order, email us and we will refund it" (COPY).
  - CJ's assistant said duty is "typically included (DDP)". That is not proven, and the importer of record is unanswered (R 12-04 step 21 D6).
  - China to the US: 41.4% for plastic or 45.1% for metal, plus a 2.77 USD entry fee (DUT 39 to 47).
  - Every light stays profitable either way (T74).
  - CJ's costs are quotes of 12-03. CJ raised US shipping by 0.01% to 9.04% from 5 to 7 Dec, so recheck before changing prices (R 12-07 step 23).
- **Certificates:**
  - The Pair, Cat-Eye and Gallery suppliers say "no certificate".
  - The Mini and Ribbon suppliers say "no information".
  - The Cube: no FCC or UN38.3 papers (T38, 4 Dec).
  - The Gallery's spec sheet claims CE, RoHS and FCC, but its supplier says no. Decision: claim nothing (T25).
  - The battery papers ticket to CJ still says "Awaiting CJ Reply" (R 12-07 step 23).
- **Product questions answered on 6 Dec** (R 12-07 step 23):
  - Mini: the seller says "Hello, it is white". The store still says Silver; a rename is pending.
  - Cube: mounts with no-nail adhesive or with screws.
  - Gallery: a box photo shows the lamp, a bracket, a cable, a remote, screws and wall plugs, a manual and a card. No magnet or adhesive pad was seen.
- **Product questions still open:**
  - The Ribbon's battery type (Rem 69).
  - The battery papers ticket, which still waits on CJ (R 12-07 step 23).
  - The Mini's "V4 Light" label, its port and the 4-Pack contents (Rem 75).
  - Whether the Cat-Eye's tape, magnet or clip come in the box (Rem 73).
  - The Gallery's light colours, dimming, run time and exact length (Rem 77).
  - The Gallery remote's battery type (COPY picture note 5).
- **Store details:**
  - Order numbers start with KG (R 12-04 step 20 E).
  - Collections: "All lights" and "Three light colors".
  - Search title: "Kineglow | Motion Sensor Lights for Your Home".
- **Brand:**
  - Dark night colours with amber (#F4B860) and the Outfit font.
  - Lines: "Walk in. Lights on." and "You move. It glows." (HOME).
  - Levi: "it needs to say motion sensored lights" (Rem 79).
- **Card rate:** the Payments page shows "starting at 1.5% + Ft 85.00" (R 12-04 step 20 D2). For US cards, see section 7.
- **Media:**
  - 12 product photos (24 Higgsfield credits).
  - The hallway film (37.5 credits).
  - No product videos yet (T62, T71, T73).

---

## 7. Shared facts (both stores)

**Team**

| Person | Role | Where | Source |
|---|---|---|---|
| Samuel ("Sammy") | Builds and runs both stores through the browser agent. Gives the go words (publish, password off). | Not needed for the feed. | T97, T35 |
| Levi | Payments (in his name), brand and look, social accounts. Paid both Shopify plans. Wants very short messages. | Hungary, the business country (T32). | T32, T40, T89, T99 |
| Tedi | Builds ScaleX. Only he can see Vercel and the live keys. Feeds the stores into ScaleX on screen. | Unknown | T99, T142; chat 12-07 |

- The three share both stores and split the money equally. There is no company, contract or accountant (T40).
- **Legal form:**
  - No company until sales are real (T32).
  - Shopify's business type is set to "Individual" in Levi's name. The form is not saved yet and waits for his details (T32; S23; R 12-07 step 23).
- Both stores and CJ are run from one team login. Basic has no staff accounts (T40, T42).

**How money flows**
1. **The buyer pays at Shopify checkout.** Shopify Payments or PayPal, once active. Capture is automatic (T37).
2. **The order syncs to CJ by itself.** The team then pays CJ by hand, per order, by card or PayPal.
   - CJ balance is 0.00 USD and no card is saved.
   - CJ holds stock for 24 hours.
   - A top-up is only possible through Payoneer or a wire from 2,000 USD.
   - Sources: T42, T45.
3. **CJ ships with tracking.** T37 says CJ has no setting for sending tracking numbers back to Shopify. A step 21 report says they sync by themselves. Treat it as not confirmed.
4. **Payouts go to Levi's bank account**, a normal EUR or HUF account. USD orders are converted (T32, T53).
   - Shopify pays out after at least 3 business days in Hungary, longer at first (T35).
   - New Hungarian accounts have payouts paused until verified, charges paused 30 days after the first order, and refunds at 90 days (T49).
   - PayPal can hold money up to 21 days (T35).
5. **Fees per order:**
   - Shopify Payments: 2.6% + 85 Ft, plus 2% currency conversion (T53). LP1 says "about 4.6% + 85 Ft", which is the same total.
   - PayPal: 5.39% + 0.30 USD, plus about 3% conversion (T53; LP1).
   - The Basic plan adds 2% to payments taken outside Shopify Payments (T88).
6. **CJ is paid before the customer's money arrives.** That is about 49 USD per Duo. 150 to 300 USD set aside would cover the first orders. Who pays is not confirmed (T35; B4).
7. **Order prefixes** are PS and KG, so one PayPal account can serve both stores (T46; chat 12-07).

**Spent so far**

| What | Amount | Paid by | Source |
|---|---|---|---|
| Shopify Basic, PackSlim | EUR 1 a month until 4 Mar 2027 (normally EUR 27). Total charged so far unknown; the bill page showed "Next bill: €0.00". | Levi's PayPal | R 12-04 step 20 D4; T46, T89 |
| Shopify Basic, Kineglow | EUR 1 a month until 5 Mar 2027 | Levi's PayPal | same |
| Domains packslim.com and kineglow.com (1 year) | 23.62 USD (11.81 USD each) | The first payment failed and was refunded. Who paid the second is not recorded. | T27 |
| Higgsfield credits for photos and videos | About 308.5 credits. The balance went from 426.75 (12-02) to about 118 (12-04). Money value unknown. | Samuel's credits | T62, T70, T71, T80, T82, T95 |
| Proton, CJ, ads, samples | 0 USD recorded. Nobody holds the products. | — | T45, T99 |

Tedi asked Sammy to answer "Levi's question on our expense" (chat 12-07). The question itself is unknown.

**Planned costs**
- **Proton Mail Plus, one per store:**
  - About $5 (or €5) a month per store. The price was not checked against Proton's page (T84; chat transcript 12-04).
  - Not bought yet. It needs Sammy's yes (chat 12-07).
- **Shopify after the EUR 1 months:** about EUR 27 a month per store, about 25% less paid yearly (about EUR 20) (EXP p3).
- **Domain renewal:** 11.81 USD a year each (T32).
- **Ads:** 500 to 1,000 USD cash was suggested for the whole test, not decided (T104).
  - TikTok's minimum is 50 USD a day per campaign and 20 USD per ad group, so at least 250 USD over 5 days.
  - Meta has no real minimum. A product is usually dropped after 60 to 100 USD with no profitable days.
  - Source: EXP p4-5.
- **CJ order float:** 150 to 300 USD (T35).
- **Product videos:** about 50 Higgsfield credits each (T80).

**Timeline**
- 11-28: research and the explainer.
- 11-29: the stores were made ScaleX's test run.
- 11-30: products decided.
- 12-01: build starts.
- 12-02: US only, PackSlim named, final sale.
- 12-03: plans paid, Kineglow named.
- 12-04: themes published, domains bought.
- 12-05: free shipping proven.
- 12-07: the feed into ScaleX asked for; step 23 sent and partly done the same night (A and D done, B waiting on Levi).
- Sources: T25 to T104; R 12-07 step 23.

**Deadlines**
- The original plan was paid ads from about 8 December and a verdict about 18 December (EXP p7-8). It has been overtaken.
- Christmas: about 14 December is the last safe order date for US stock, and 17 December is USPS's last date (T60; EXP p6).
- Chinese New Year is 6 Feb 2027, and suppliers slow down from mid-January (EXP p6).

**Risks**
- **No battery safety papers** for the lights, and FCC papers need a US responsible party. Agreed: never claim "certified", and stop selling a light the same day on any heat or smoke report. Reporting to CPSC within 24 hours was recommended, not confirmed (T31, T34).
- **Import duty on China lights** is probably inside CJ's price, but not proven, and the store promises refunds (T42, T74).
- **Low US stock at PackSlim**, and CJ has removed listings without warning (T44, T66).
- **Price competition:** similar products sell for 10 to 25 USD on Amazon and Walmart (EXP p5).
- **Money held back:** paused payouts, PayPal holds, and the processor's restriction on dropshipping (T49).
- **Logins:** both stores are run from one team login (T42, T49).
- **Seller identity:** the terms want the seller's public name and contact on the site. This is not done (T42, T49).
- **Support:** the 6-hour reply promise has nobody assigned, and the mailboxes do not exist yet (B6, B2).
- **Names:** no trademark check on either store name (T92, T93).

---

## 8. After feeding: what to check, and how to note breaks

**Check in ScaleX, for each business:**
1. The "Switch business" menu shows PackSlim and Kineglow, each with its own answers.
2. Money shows in USD everywhere, not HUF. Check `/settings/language`.
3. The Fact sheet shows each answer with its source and status. Text estimates keep their "Estimate:" start, and "I don't know" answers show as unknown rather than empty.
4. 3.1 shows 4 offers for PackSlim and 6 for Kineglow, with prices and costs. Margins match 5.4 (PackSlim) and 6.4 (Kineglow).
5. Change one answer with "Change this answer" and "What changed?". The old value should be kept as superseded.
6. Write down any "Two answers disagree" or "outside the usual range" panel, with its exact words.
7. `/start` moves past the interview after 13.5 is answered.
8. The report: write down whether it opened, asked for payment, or failed, and whether it reads sensibly for a store with no sales.
9. /ops shows two rows with the same sign-in email, marked today by Tedi. The store sits at station 3, not 2.
10. Mode: write down what `/mode` shows. Do not press "Decide now".
11. Ask Lex: "What do you know about my products?" Check that he answers from the profile and does not act.
12. Home opens after the report.

**How to note anything that breaks.** One line per problem:
- Date and time, plus the time stamp in the recording.
- Business: PackSlim or Kineglow.
- Page (route) and question id.
- What you did.
- What you expected.
- What happened, with the exact words on screen.
- A screenshot.

Send the list to Sammy. Fixes are made as the test finds them. Keep emails, codes and keys out of the notes, because notes may end up in the public repo.

---

## 9. Where ScaleX stood and what to test next

**State (read 2026-12-08, `origin/main` at `f2f9c058`)**
- The live site is syb-kappa.vercel.app.
- Live and relevant to this test:
  - Sign-in and the `/start` page.
  - The form and the Lex interview.
  - Sourced, superseded facts.
  - Validation.
  - The Opus report.
  - The mode decision.
  - The watching loop.
  - Proposals and approvals.
  - The execution engine.
  - The /ops test-store mark (TS-1).
  - "Lex acts on my word".
  - Presence detection.
  - Content plans and creative briefs.
- No connector has run against a real account (T144). Shopify writes have never touched a real store.
- Tedi's commits after 2026-11-28 have not been checked on the live site.
- Found in code, not yet recorded anywhere:
  - The 8-week watch for a team of 3 (blocker 4).
  - The first interview cannot fit all core questions.
  - Approved actions run at the daily 05:00 UTC job.

**Test next**
- **Now, behind the password:**
  - The feed in this file.
  - Both /ops marks and station 3.
  - Shopify read (products should map to offers; orders will be 0).
  - Presence finding packslim.com and kineglow.com.
  - Content plans, creative briefs with hooks, and trend-bridge briefs on `/studio`.
  - Competitors and `/history`.
  - Undo and the emergency stop on a real action. These need Samuel's decision on `/mode` first, because nothing executes before it (engine.ts l.430-437).
  - One Higgsfield clip from a store photo, after `scripts/higgsfield-live.ts estimate`. It costs credits.
- **Only on Tedi's word:**
  - One Shopify page-text write on the FAQ, then undo it. This checks eight unverified facts, and it is a real write. It also needs Samuel's decision on `/mode` first.
- **After social accounts exist:**
  - Meta tester route, publishing, readback and trending sounds.
  - TikTok posts stay private until TikTok's audit.
- **After launch and real sales:**
  - Measured orders and stated-vs-measured comparisons.
  - Abandoned carts. They need `read_orders`; `read_customers` is needed only for the shopper's email and consent (lib/connectors/providers/shopify.ts l.53-75).
  - The Proof Ledger, the cash forecast, and warnings with the weekly email (needs `RESEND_API_KEY`).
- **Skip:**
  - Purchase orders, prepared payments and stock reorder, because CJ is paid by hand per order.
  - Phone answering, bookings and Google Business Profile.
  - The `/s/<slug>` page.

**Decide first (Samuel)**
1. How team size counts for marked test stores, and when to press "Decide now" on `/mode`. Nothing executes before it (blocker 4).
2. Which production keys are set. Tedi checks /ops.
3. Whether the real-write switch is on now (blocker 8).

---

## Rejected checks

- **Facts, "3.2, 3.4 and 10.3 have no 'I don't know'" (with check 7 and blocker 3): rejected.** The bank leaves `allow_unknown` out for these three questions. `lib/intake/service.ts` l.399 shows "I don't know" unless the bank sets it to false (`spec.allow_unknown !== false`). Only 22 questions set it to false (1.1, 1.1b, 1.2, 1.3, 1.4, 1.5, 1.5.1, 1.6, 1.6a, 2.1, 2.2.1, 3.1, 4.1, 6.1a, 7.1, 8.1, 9.1, 9.2, 9.3a, 10.1, 13.1, 13.2), and 3.2, 3.4 and 10.3 are not among them. An "I don't know" answer is saved as unknown, which counts as responded (l.199-201). So the "I don't know" answers, check 7 and blocker 3 stay as they were.
- **Facts, §6.4, "keep open only the Ribbon battery and the battery papers": partly rejected.** The 6 Dec answers cover only the Mini's colour, the Cube's mounting and the Gallery's box. No record answers the Mini's "V4 Light" label, port and 4-Pack contents, the Cat-Eye's box contents, the Gallery's light functions, or the Gallery remote's battery (Rem 73 to 77; T25; COPY picture note 5). Those stay listed as open.
- **Privacy, 5.2 row 6.1d, the replacement sentence: not added.** The facts check on the same row drops the claim, because Levi's 12-03 words were about the Kineglow name. That also removes the privacy concern.
- **Coverage, §8 check 4, "6.2, 3.3": adjusted.** Another check moves the margin figures out of 3.3 and into 6.4, so check 4 now points to 6.4.