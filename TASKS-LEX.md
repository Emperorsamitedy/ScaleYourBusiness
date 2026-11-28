# TASKS — Lex runs the business when asked

**Asked 2026-11-28 by the owner:** "the AI that we have rn Lex should be able
to run everyhting automatically when asked through prompts has to have access
to everysingle thing that the business operates upon".

This plan gives Lex read access to every module and a way to start every
action from a prompt. Every action still goes through the existing path:
proposal → recorded approval → the execution engine (TrustLadder →
ComplianceGate → Proof Ledger). Some of the request needs a new override of a
non-negotiable. Those parts are listed under **Waits on the owner** and are
not built until the owner answers. CLAUDE.md's rules 1–41, as amended, all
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

| Module (screen)                       | Read  | Starting an action                                                     |
| ------------------------------------- | ----- | ---------------------------------------------------------------------- |
| Waiting for you (/proposals)          | no    | approving in place: yes (C10)                                          |
| What Lex may do (/ladder)             | no    | promotion: on the screen only (needs ledger evidence and caps)        |
| History, ledger (/history)            | no    | n/a                                                                    |
| Connections (/connections)            | no    | link only (the provider's own login)                                   |
| Posts (/content)                      | no    | a draft's day or title only; publishing and plans not reachable       |
| Ads and videos (/studio), ads         | no    | not reachable (`proposeAdChanges`, `proposeAdRun`)                     |
| Messages (/support), phone            | no    | a knowledge answer only                                                |
| Reviews (/reviews)                    | no    | not reachable (`approveGoogleReply`)                                   |
| Customer list, abandoned carts        | no    | not reachable (`proposeFromSegments`)                                  |
| Business deals (/pipeline)            | no    | not reachable (`proposeFollowUps`)                                     |
| Stock (/stock)                        | no    | not reachable (`proposeClearance`, `proposeReorders`, purchase orders) |
| Seasons & bundles (/patterns)         | no    | not reachable (`proposeBundle`)                                        |
| Trading hours (/hours)                | no    | the hours fact only; trials not reachable (`proposeHoursTrials`)       |
| Website (/site)                       | no    | not reachable (`proposeSiteChange`)                                    |
| Payments (/payments)                  | no    | not reachable (`draftPaymentProposal`, owner only)                     |
| Cash flow, Similar businesses, Goals  | no    | margin review not reachable (`proposeMarginReview`)                    |
| Team cover, people's figures          | no    | none exists, and none may (rule 28)                                    |
| Watching, Missing from your site      | no    | n/a                                                                    |

## The request against the rules

| Part of "run everything, access everything"            | Rule                                     | Verdict                                                                 |
| ------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------- |
| Read every module                                      | 22, 24, 26 (am.), 28 (am.), idea 52 roles | inside, if each section keeps its screen's role and carries no customer words or contact details |
| Start any action from a prompt                         | 12, 14, 15                               | inside, as a proposal through the module's own path                     |
| Approve it in the chat after Lex shows it back         | 12, C10 (owner 2026-11-17)               | inside: the click is the recorded yes on the exact proposal             |
| **The prompt itself counts as the yes, with no click** | 12, conversation-channel §5              | **needs an override**                                                   |
| Station 4 for a capability the owner promotes          | 12 as amended (D21)                      | inside, through the ladder screen; a routable proposal inherits it      |
| **Moving money (paying, transferring, refunding)**     | 18, 26 (amended)                         | **needs an override**; a prepared payment is inside                     |
| **Editing, cancelling or paying a supplier order**     | 27 (amended)                             | **needs an override**; drafting a new order is inside, never at station 4 |
| **A verdict on a person (ranking, judging staff)**     | 28 (amended), GDPR Art. 22               | **needs an override**                                                   |
| **Removing a standing rule from the chat**             | conversation-channel §5                  | **needs an override**                                                   |
| **Acting during the watch**                            | 15                                       | **needs an override**                                                   |
| **Lex acting on what a customer wrote**                | 21, 24                                   | **needs an override**; Lex reading it as content is inside              |
| Real writes to outside platforms                       | `SESSION_D_REAL_WRITES`                  | waits on Session D's two-week unattended test, which the owner kept     |
| Connecting an account or granting write access         | 13                                       | stays the owner's own login and consent; Lex links to it               |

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
      it, its screen, and how it starts:
      - **module**: Lex calls the module's own proposer, the one its screen's
        button calls, so the proposal is the routable one with its
        capability, its hard-limit check and its arithmetic. These are ad
        changes, deal follow-ups, reorder notes, slow-stock clearance, hours
        trials, customer emails (and abandoned carts), and the margin review;
      - **screen**: the action needs a choice only its screen offers (which
        post, which review and its words, which supplier and quantities,
        which payee, which page text, a station promotion). Lex names the
        screen as a button;
      - **never**: moving money (rules 18, 26), changing, cancelling or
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

## Session LX-B — next, still inside the rules

- [ ] **LX-6** Screen rows that a sentence can fill exactly. Lex drafts the
      exact proposal and shows it back for the click:
      - "reply to the 2-star review: …" builds `approveGoogleReply`'s
        proposal from the owner's own words;
      - "change 'Open daily' to 'Open Tue–Sun' on my site" builds
        `proposeSiteChange`'s, with its drift check;
      - "publish Friday's post" builds `proposePublishing`'s for that item.
      Each card shows the exact text before anything is queued.
- [ ] **LX-7** A purchase order from a reorder suggestion named in the chat
      (`proposePurchaseOrder`). Lex shows the supplier, lines and arithmetic
      back. It is never at station 4.
- [ ] **LX-8** "What may Lex do on its own?" answers from the ladder row, and
      "let Lex do ads on its own" links to that capability's promotion on
      /ladder with its evidence. Promotion itself stays on that screen,
      because caps are set and re-confirmed there (D21).
- [ ] **LX-9** Read rows for stock cover, cash flow (planning aid, rule 26's
      wording), seasons, similar businesses and the phone line (counts only).
      People's own figures, if added at all, are owner only, never ranked or
      compared, and never a proposal (rule 28 amended).
- [ ] **LX-10** Several actions in one prompt: each one is queued and shown
      as its own decision, never chained into one approval.

## Waits on the owner (one question sent 2026-11-28)

None of these is built until the owner answers. Each would be recorded the
way earlier overrides were, in CLAUDE.md and in the rule's own file.

- [ ] **LX-O1** _Does the prompt itself count as the yes?_ Today Lex shows the
      exact change and the owner clicks Approve; that click is the recorded
      approval. An override would record the typed instruction as the
      approval of the exact change Lex showed back, in place of the click.
      Rule 12 and conversation-channel §5 change in the same commit.
- [ ] **LX-O2** Money moved by SYB (rules 18 and 26).
- [ ] **LX-O3** Supplier orders edited, cancelled or paid (rule 27).
- [ ] **LX-O4** A verdict on a person (rule 28; GDPR Article 22 applies).
- [ ] **LX-O5** A standing rule removed from the chat (conversation-channel §5).
- [ ] **LX-O6** Requests during the watch (rule 15).
- [ ] **LX-O7** Lex acting on a customer's message (rules 21 and 24).

## Waits on Session D

Real writes to Meta, TikTok, Google, Shopify and email go out only when
`SESSION_D_REAL_WRITES=on`, after the two-week unattended test. Until then a
routed proposal is approved and held, and Lex's reply says so.
