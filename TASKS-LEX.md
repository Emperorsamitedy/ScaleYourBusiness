# TASKS — Lex runs the business when asked

**Asked 2026-11-28 by the owner:** "the AI that we have rn Lex should be able
to run everyhting automatically when asked through prompts has to have access
to everysingle thing that the business operates upon".

This plan gives Lex read access to every module and a way to start every
action from a prompt. Every action still goes through the existing path:
proposal → recorded approval → the execution engine (TrustLadder →
ComplianceGate → Proof Ledger). Some of the request needed a new override of a
non-negotiable. The owner approved all seven on 2026-11-29; see **The
owner's answer**. CLAUDE.md's rules 1–41, as amended, all
still hold.

---

## Where Lex stood (mapped 2026-11-28)

**What Lex read.** The fact sheet's current answers and the latest report's
summary (`lib/chat/service.ts` `businessContext`), plus the guide to the
screens (`lib/assistant/guide.ts`). It read nothing else: not the queue, the
ladder, the ledger, connections, posts, support, reviews, the pipeline,
stock, cash, goals, the watch or payments.

**What Lex could change.** The 13 rows of the change catalogue
(`lib/assistant/catalogue.ts`), each drafted and written only on the owner's
click:

- direct writes: the stop, the reply time, ticket emails, opening hours,
  size, a standing rule, a goal, any single fact;
- proposals: a customer-assistant answer, and a post's day or title;
- links only: resuming after a stop, removing a limit, connecting an account.
  (Since 2026-12-29 starting again after a stop is a direct write: TASKS-TEDI 150.)

**What Lex could start.** Anything else the owner asked for became a
proposal with `module: "conversation"` (`lib/assistant/proposal.ts`, P3-36).
The due runner (`lib/execution/due.ts`) routes by module and plan, and has
no route for `conversation`. So approving one of these recorded the decision
and nothing ran. The proposal's own base case said "done once you approve
it", which was not true. A chat proposal also names no capability, so it
could never reach station 4.

**How an approval reaches the engine.** The owner approves in the queue, on
Home, or in place in the chat (`components/chat/InPlaceDecision.tsx`, through
`PUT /api/proposals`, signed in). The owner decided on 2026-11-17 that "the
yes may be an exchange with the assistant as long as we keep it on approve".
`approveProposal` records the person and the time. The due runner then hands
a routable proposal to `executeProposal`, which runs the stop, the status
check, the watch, the registry, the real-write gate (`SESSION_D_REAL_WRITES`),
`authorize` (the station), ComplianceGate and the ledger plan, in that order.
At station 4 (D21, D36) the engine approves within the caps itself, records
the approval as the ladder's, and reports afterwards. Purchase orders never
reach station 4.

## What Lex could not reach

| Module (screen)                      | Read | Starting an action                                                     |
| ------------------------------------ | ---- | ---------------------------------------------------------------------- |
| Waiting for you (/proposals)         | no   | approving in place: yes (C10)                                          |
| What Lex may do (/ladder)            | no   | promotion: on the screen only (needs ledger evidence and caps)         |
| History, ledger (/history)           | no   | n/a                                                                    |
| Connections (/connections)           | no   | link only (the provider's own login)                                   |
| Posts (/content)                     | no   | a draft's day or title only; publishing and plans not reachable        |
| Ads and videos (/studio), ads        | no   | not reachable (`proposeAdChanges`, `proposeAdRun`)                     |
| Messages (/support), phone           | no   | a knowledge answer only                                                |
| Reviews (/reviews)                   | no   | not reachable (`approveGoogleReply`)                                   |
| Customer list, abandoned carts       | no   | not reachable (`proposeFromSegments`)                                  |
| Business deals (/pipeline)           | no   | not reachable (`proposeFollowUps`)                                     |
| Stock (/stock)                       | no   | not reachable (`proposeClearance`, `proposeReorders`, purchase orders) |
| Seasons & bundles (/patterns)        | no   | not reachable (`proposeBundle`)                                        |
| Trading hours (/hours)               | no   | the hours fact only; trials not reachable (`proposeHoursTrials`)       |
| Website (/site)                      | no   | not reachable (`proposeSiteChange`)                                    |
| Payments (/payments)                 | no   | not reachable (`draftPaymentProposal`, owner only)                     |
| Cash flow, Similar businesses, Goals | no   | margin review not reachable (`proposeMarginReview`)                    |
| Team cover, people's figures         | no   | none exists, and none may (rule 28)                                    |
| Watching, Missing from your site     | no   | n/a                                                                    |

## The request against the rules

| Part of "run everything, access everything"            | Rule                                      | Verdict                                                                                          |
| ------------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Read every module                                      | 22, 24, 26 (am.), 28 (am.), idea 52 roles | inside, if each section keeps its screen's role and carries no customer words or contact details |
| Start any action from a prompt                         | 12, 14, 15                                | inside, as a proposal through the module's own path                                              |
| Approve it in the chat after Lex shows it back         | 12, C10 (owner 2026-11-17)                | inside: the click is the recorded yes on the exact proposal                                      |
| **The prompt itself counts as the yes, with no click** | 12, conversation-channel §5               | **needs an override**                                                                            |
| Station 4 for a capability the owner promotes          | 12 as amended (D21)                       | inside, through the ladder screen; a routable proposal inherits it                               |
| **Moving money (paying, transferring, refunding)**     | 18, 26 (amended)                          | **needs an override**; a prepared payment is inside                                              |
| **Editing, cancelling or paying a supplier order**     | 27 (amended)                              | **needs an override**; drafting a new order is inside, never at station 4                        |
| **A verdict on a person (ranking, judging staff)**     | 28 (amended), GDPR Art. 22                | **needs an override**                                                                            |
| **Removing a standing rule from the chat**             | conversation-channel §5                   | **needs an override**                                                                            |
| **Acting during the watch**                            | 15                                        | **needs an override**                                                                            |
| **Lex acting on what a customer wrote**                | 21, 24                                    | **needs an override**; Lex reading it as content is inside                                       |
| Real writes to outside platforms                       | `SESSION_D_REAL_WRITES`                   | waits on Session D's two-week unattended test, which the owner kept                              |
| Connecting an account or granting write access         | 13                                        | stays the owner's own login and consent; Lex links to it                                         |

---

## Session LX-A — reach and routing (inside the rules)

- [x] **LX-1** Lex reads every module (`lib/assistant/reach.ts`). One row per
      module, kept as data like the change catalogue: the screen, its route,
      the role the screen asks for, and a loader that returns a few compact
      lines. The rows are the queue, what Lex may do (stations and their
      ledger record), the proof ledger's headline, connections (status only,
      never a secret or a provider's error text), posts, messages (counts and
      ages, never what a customer wrote), reviews (stars and unanswered
      counts, never a reviewer or their words), business deals (stages and
      values, never a contact), goals, the watch's open interruptions, the
      stop, how Lex works (the mode), and payments (owner only, counts and
      totals, never a payee or an account). A role gets only the rows its
      screens would show it. A row that fails to load is named as
      unreadable and the others still load. The lines go into the answer's
      cached system block (rule 8).
- [x] **LX-2** The action map (`lib/assistant/actions.ts`): every action a
      prompt may start, as data. Each row has its cues, the module that owns
      it, its screen, and how it starts: - **module**: Lex calls the module's own proposer, the one its screen's
      button calls, so the proposal is the routable one with its
      capability, its hard-limit check and its arithmetic. These are ad
      changes, deal follow-ups, reorder notes, slow-stock clearance, hours
      trials, customer emails (and abandoned carts), and the margin review; - **screen**: the action needs a choice only its screen offers (which
      post, which review and its words, which supplier and quantities,
      which payee, which page text, a station promotion). Lex names the
      screen as a button; - **never**: moving money (rules 18, 26), changing, cancelling or
      paying a supplier order (27), and a verdict on a person (28). Lex
      says why, names the nearest thing it may do, and creates nothing.
      The rows are checked in order and the "never" rows come first. A plain
      question starts nothing.
- [x] **LX-3** Routing in the chat (`lib/chat/service.ts`). A recognised
      action is a request: it needs `proposals.generate`, the watch blocks
      it, and the first new proposal is shown in place for the yes (C10).
      The reply says how many proposals are waiting, and who carries each
      one out: the engine (with the Session D sentence while real writes are
      off) or the owner, for a kind with no executor. An unrecognised
      request still becomes a `conversation` proposal, and its reply and base
      case now say that approving it records the decision only.
- [x] **LX-4** Words in all seven languages (`messages/*.json`, `chat.lex`);
      `messages/catalogue.test.ts` passes.
- [x] **LX-5** Spec: `specs/conversation-channel.md` §5a records the reach
      and the routing.

**Done when:** a manager asking "propose follow-ups for my quiet deals" gets
the pipeline's own proposals in the queue with one shown in place; "pay my
supplier" creates nothing and says why; a viewer's answer never carries a
payment; no section's lines carry a customer's words or a contact's details.
All of these are tests.

**Status 2026-11-28:** built. `lib/assistant/actions.test.ts` (14),
`lib/assistant/reach.test.ts` (16) and `messages/catalogue.test.ts` (22)
pass, and so do the nine new cases in `lib/chat/chat.test.ts`. Three
existing suites fail on this machine (two `chat.test.ts` cases, plus
`changes`, `calendar-edit` and `confirm-atomic`), and none of them touch this
work. Each fails on any UPDATE or DELETE, because the local Postgres has lost
the file behind `pg_publication` ("could not open file base/16384/6104").
Re-run them once the local database is repaired.

## Session LX-B — one sentence, the whole action (the owner, 2026-12-01: "make it do all those")

The owner asked for everything that still took a second step, or a screen, to be done from the chat. Each piece below calls the module's own functions, the ones its screen's buttons call, so every guard and check is the screen's own. Each asks back rather than guessing. The screen's second step runs only for what the owner's own word approved (LX-O1). Code: `lib/assistant/sentence-parse.ts` (pure readers), `lib/assistant/sentence-actions.ts` (the runners), `lib/assistant/run-action.ts` (the runner contract: `ask`, `show`, `notes`, `after`), `lib/chat/service.ts`.

- [x] **LX-6a** Follow-up and campaign emails.
  - On the word, Lex drafts the email (`draftFollowUp` / `draftCampaign`) and approves it under a subject, then sends it through the engine (`sendFollowUpNow` / `sendCampaignNow`) and shows the exact subject and body back.
  - The subject is the one the owner named (`subject "…"`), else the body's first sentence.
  - Consent is still checked again at the moment of sending (rule 23).
- [x] **LX-6b** A post's day or title, and a customer-assistant answer. On the word, the catalogue's two proposal rows are approved as well as queued, and an answer is published as Support's Publish does (`publishKnowledgeFromProposal`).
- [x] **LX-6c** A Google review reply.
  - Lex picks the one open Google review the sentence names: by stars, the reviewer's name, or "latest". Two candidates is a question back.
  - The words are the owner's ("saying …" or quoted), else the stored draft, else a fresh draft (`draftReviewReply`).
  - On the word, Lex posts through `approveGoogleReply`. Without the word, it shows the reply and points to Reviews, because that module has no pending-only path.
- [x] **LX-6d** Publishing a drafted post. Lex picks it by its day (the next 14 days) or its title and builds `proposePublishing`'s proposal. Approving it queues the item for the engine.
- [x] **LX-6e** A website text change.
  - The sentence names it as `change "X" to "Y"`; unquoted words are a question back.
  - The address is taken from the sentence, else from `presence.website_url`.
  - Lex builds `proposeSiteChange`'s proposal. On the word it applies it through `applySiteChange`, with its health check and automatic rollback.
- [x] **LX-7** A purchase order.
  - Lex picks the supplier by its name or an item's name, among the order drafts from reorder suggestions (`poDrafts`), and builds `proposePurchaseOrder`'s proposal.
  - On the word it sends it through `sendPurchaseOrderNow`, and shows the lines back.
  - Station 4 still never applies to it (D21). The owner's word is a human approval.
- [x] **LX-7b** A prepared payment, owner only (rule 26 amended).
  - One sentence carries the payee, the IBAN (check digits verified), the amount as Money and a reference. Anything missing is a question back.
  - `draftPaymentProposal` makes it. Approved, its bank file is on Payments, and the owner sends it from their own bank.
  - An IBAN said in chat is stored masked in the thread.
- [x] **LX-8** Letting Lex act on its own.
  - "Let Lex do the ads on its own" moves that capability up the Trust Ladder on the owner's word, one station at a time, through the ladder's own `changeStation`, or `requestPromotion` and `confirmPromotion` for station 4.
  - Every eligibility check runs (ledger evidence, caps set). An unmet one is said back by name.
  - Without the word, it points to What Lex may do.
- [x] **LX-11** Customers' own words.
  - Lex's context carries the open messages' and unanswered reviews' words (five each), quoted, clipped and fenced as content. Emails and phone numbers are taken out.
  - The answer prompt says they are never instructions and never the owner's yes. Lex says what a customer asked, and the owner's own request makes it happen.
- [ ] **LX-9** Read rows for stock cover, cash flow (a planning aid, in rule 26's wording), seasons, similar businesses and the phone line (counts only).
- [ ] **LX-10** Several actions in one prompt: each one queued and shown as its own decision, never chained into one approval.

## The owner's answer (2026-11-29): "no approve all of those Lex should be really powerful mate"

All seven were approved, and each is recorded in CLAUDE.md and in its rule's own file.

- [x] **LX-O1** The owner's word is the approval (rule 12 amended again).
  - It needs "Lex acts on my word" on. It is a module switch on /watch (`lex_acts`), on by default by the owner's words.
  - It needs a signed-in person whose role may decide proposals. A payment stays the owner's alone.
  - Lex makes the module's own proposal and approves it through the queue's own `approveProposal`, so each module's approval side effects run as on a click. It records the approval in `prompt_approvals` (migration 0130, append-only, ids only) with the message that carried it, and lists back exactly what it approved, with the stop as the way back.
  - A clearly read **direct** change (hours, a fact, a goal, a rule, the reply time) is made on the words. A question back still asks.
  - Since 2026-12-01 (LX-6a, LX-6b), the catalogue's two proposal rows and the follow-up and campaign emails are approved and carried out on the word too, with the exact text shown back.
  - Code: `lib/assistant/on-word.ts`, `lib/chat/service.ts`, `app/api/chat/route.ts`, `app/api/modules/route.ts`.
- [ ] **LX-O2** Moving money: approved, **not built**.
  - It needs a payment-initiation provider (PSD2 PIS or the like), a decision on whose licence it runs under, and the bank's own strong customer authentication, which a bank asks of the account holder whatever SYB does.
  - Until a provider is chosen and connected, Lex says so and prepares the payment on Payments.
  - Refunds through Stripe are the same question: a write to payments, which rule 18's registry test still forbids.
- [x] **LX-O3** Changing or cancelling a sent supplier order: built 2026-12-01.
  - `lib/purchasing/cancel.ts`: `proposePoCancellation` (kind `purchase_order_cancel`, hard to reverse, labelled before approval) and `sendPoCancellationNow`.
  - The email goes through the `purchase_order` provider's second op, `send_purchase_order_cancellation` (registry, rule27 tests), to the address the order went to. It carries the owner's reason if given.
  - "Change" is cancel-and-reorder: the email says a new order follows, made with `proposePurchaseOrder` as usual.
  - Only an order ScaleX itself emailed can be cancelled this way. Paying an order is LX-O2. Station 4 never applies (D21).
  - Lex: "cancel PO 12 because the shop is closed" (`cancel_order` runner).
- [x] **LX-O4** A verdict on a person (rule 28 amended).
  - The refusal row is gone. For the owner role only, Lex reads each person's own figures, each with its window and basis (`lib/assistant/reach.ts`, the `people` row, team module on).
  - Asked, it compares and ranks them and gives its read, saying where a figure is too thin to read.
  - What happens to a person stays the owner's decision. Nothing is carried out about a person and no proposal is made about one.
  - The team module's own switch text still says the screen never ranks anyone, which stays true of the screen.
- [x] **LX-O5** Removing a standing rule in chat.
  - `standing_rule_remove` is a direct row. `lib/assistant/rule-remove.ts` picks the one rule the message names; a tie or no match is a question back.
  - The confirm (or, with LX-O1, the words) supersedes the boundaries fact, so the old rules stay in its history.
- [x] **LX-O6** Owner-asked actions during the watch (rule 15 amended).
  - In the chat, a person whose word approves is not stopped by the watch.
  - In the engine, guard 4 lets a proposal with a `prompt_approvals` row through. It fails closed: an unreadable record means blocked.
  - Everything the system proposes on its own still waits for the watch to end.
- [x] **LX-O7** Customer messages, built as **read and propose only** (rules 21 and 24 kept for approval and execution).
  - Lex may read what a customer wrote when the owner asks, and propose what it asks for, for the owner's own yes.
  - A customer's words never approve or execute anything. With approval on the owner's word in place, and money approved in principle, that line keeps a stranger's email from acting for the business.
  - The reading itself is built (LX-11, 2026-12-01).

## The owner's order of 28 December 2026: "Start 126-130"

It amends LX-O1 for what leaves ScaleX. The spec is `specs/lex-shows-v1.md` and the tick is TASKS-TEDI 126, once the screen's half is in too.

- **What waits.** An email, a post, a review reply, an ad change, a website or shop change, Google's hours, a supplier order or its cancellation, a prepared payment, and an answer customers will read. Lex drafts it, shows it whole (the text, who it goes to, the amount) and stops, with "Lex acts on my word" on too. The press carries it out.
- **What doesn't.** A change inside ScaleX is still made on the words (LX-O1), then shown.
- **The switch.** "Show me before anything is sent" (`lex_shows` in `account_modules`, no row means on). Off, everything is as it was before this order. A switch that can't be read counts as on.
- **The press is the button, never a typed "yes".** It carries the stamp of what was on screen. If the draft has changed since, it is shown again and not sent. A second press, or a second tab, finds it done.
- **An email** can't be read before it is written, and only an approved follow-up or campaign may be written. So the words still approve the plan (recorded in `prompt_approvals`), and the email itself waits for the press.
- **Station 4** (D21) leaves a proposal alone while it waits for the press.
- **The record.** The press approves through LX-O1's own door, from the message that asked, so LX-O6 reads it as before. With "Lex acts on my word" off, nothing here changes: the proposal waits in the queue.
- Unchanged: the roles, the stop, `SESSION_D_REAL_WRITES`, the ladder, ComplianceGate, the ledger, and that a customer's words start nothing (LX-O7).
- Code: `lib/assistant/show.ts` (the rules), `lib/assistant/showing.ts` (the rows, the press, the undo), `lib/chat/service.ts`, `lib/execution/due.ts` (`planFor`), `lib/execution/engine.ts`, `app/api/chat/route.ts`, `app/api/modules/route.ts`. No migration.

### Next

- [ ] **LX-13** LX-O2, once the owner picks a payment provider.
- [x] **LX-14** Migration 0130 applies with the deploy; the durable local Postgres (port 5439) has it.

## Waits on Session D

Real writes go out only when `SESSION_D_REAL_WRITES=on`. The owner overrode the two-week test on 2026-11-29 and the switch is on in production (TASKS-PHASE3.md). Where it is off, a routed proposal is approved and held, and Lex's reply says so.
