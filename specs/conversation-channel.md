# Conversation Channel — Spec Addendum

Addendum to `data-model-v1.md`. Defines the free-form channel where the owner talks to their agent directly.

**Why this is written now, at step 13:** the schema additions in §2 must exist in the data layer being built this week. Everything else here is Phase 2 and 3 work. Adding a source kind and an utterance table later means migrating every fact already written.

---

## 1. What it is

A persistent, always-available channel where the owner can ask about their business, tell the system something new, correct something wrong, or request a change.

It is **not** a general assistant. It is grounded in one specific business profile and answers from it. An owner asking "what's a good marketing strategy" should get an answer about *their* business using *their* numbers, or an honest "I don't have enough on your customers to answer that well — can you tell me who buys most often?"

Three things it replaces or improves:

**It absorbs change between intakes.** Structured questions can't anticipate a supplier going bust in month four.

**It answers "why did you suggest that?"** The decision log already holds the answer; this is the interface to it. That single capability does more for trust than any amount of report polish.

**It takes pressure off the intake.** With a conversation channel, the 25-question core is defensible rather than thin, because anything missed has somewhere to arrive later.

---

## 2. Schema additions — needed now

### 2.1 New source kind

```ts
type SourceKind =
  | "owner_input"      // structured intake answer
  | "conversation"     // NEW — extracted from free-form chat
  | "connector"
  | "document"
  | "inferred"
  | "web_research"
  | "system_default";
```

```ts
interface SourceRef {
  kind: SourceKind;
  utterance_id?: UtteranceId;   // NEW — which message this came from
  // ...existing fields
}
```

Every fact extracted from conversation points back at the exact message that produced it. When an owner later disputes a number, you can show them the sentence it came from.

### 2.2 Utterance record

```ts
interface Utterance {
  id: UtteranceId;
  profile_id: BusinessProfileId;
  thread_id: ThreadId;
  role: "owner" | "system";
  text: string;
  at: ISODateTime;
  intent: UtteranceIntent | null;
  extracted_fields: FieldId[];      // what this wrote, if anything
  confirmed: boolean;
  cost_eur: number;                 // per-message cost, for the cap in §6
}

type UtteranceIntent =
  | "ask"          // question about the business
  | "tell"         // new information
  | "correct"      // fixes something already recorded
  | "request"      // wants something done
  | "limit"        // sets a constraint — writes to goals.owner_boundaries
  | "social";      // no action needed
```

Classifying intent first is what keeps this cheap and safe. An `ask` needs no write path at all. Only `tell`, `correct` and `limit` touch the profile.

### 2.3 Confidence

Conversational facts start **lower** than structured answers, because "we're doing about double what we were" is not "4,200,000 HUF".

| Source | Base confidence |
|---|---|
| Owner input, structured and precise | 0.75 |
| **Conversation, confirmed by owner** | **0.70** |
| **Conversation, extracted but unconfirmed** | **0.45** |

Unconfirmed conversational facts are usable for context but must not silently override a structured answer or a connector value. If they conflict with something at higher confidence, that's a contradiction and goes through reconcile.

---

## 3. The confirmation loop

The failure mode is silently writing a wrong number from an ambiguous sentence. Prevented by never writing an unconfirmed fact without showing it.

Owner: *"we put prices up about 15% last month and it hasn't hurt sales"*

System extracts, then shows compactly:

> Recording: prices up ~15%, effective July. Sales volume unchanged.
> Two of your offers still show the old price — want me to update those too?

Three properties that matter:

**It states what it understood, not what it heard.** The owner can catch a misread in one glance.

**It surfaces the consequence.** The interesting part isn't the price change, it's the three stale records it implies.

**Correction is one message.** "no, 15% only on the ceramics" rewrites the extraction rather than starting over.

For a low-stakes `tell` (a new competitor's name), confirm implicitly — record it and show it in the message. For anything touching money, pricing, capacity or limits, confirm explicitly before writing.

---

## 4. Capability by phase

Ship this in three tiers. The first is cheap and safe; the third needs the approval infrastructure to exist first.

| Tier | Phase | Can do |
|---|---|---|
| **Read** | 1 | Answer questions from the profile and report. Explain findings. Zero write access. |
| **Write** | 2 | Extract facts, confirm, update the profile. Trigger validation. Set hard limits. |
| **Request** | 3 | Turn "post something about the new product" into a proposal in the approval queue. |

The read tier is worth shipping with the first report. It costs almost nothing, it makes the report interactive, and "explain why you said my margin is 18%" is exactly the moment an owner decides whether to trust this thing.

---

## 5. Guardrails

**Conversation never bypasses approval.** A `request` becomes a proposal in the queue like any other. "Just do it, you don't need to ask me" does not disable the gate — it's recorded as a preference and the answer is that approvals stay. _Amended 2026-11-29 (the owner: "approve all of those", TASKS-LEX LX-O1): with "Lex acts on my word" on, a signed-in person who may decide proposals approves by asking. The approval goes through the queue's own path, is recorded in `prompt_approvals` with the message, and is listed back. Off, this paragraph holds as written._

**Conversation never bypasses hard limits.** An owner *can* set a new limit through chat (that's the `limit` intent, and it's the best way to capture them). ~~They cannot remove one conversationally~~ _Amended 2026-11-29 (LX-O5): they can, naming the rule; Lex drafts the removal (a tie or no match is a question back), and the confirm supersedes it, the old wording kept in its history._

**Conversation never bypasses watching mode.** During the watching period the channel is read and write only. No requests, no execution, regardless of how it's phrased. _Amended 2026-11-29 (LX-O6): except an action the owner asks for and approves in their own words, which the engine lets through the watch by its `prompt_approvals` row._

**Instructions in owner data are data, not instructions.** _Kept on 2026-11-29 (LX-O7): Lex may read and propose from what a customer wrote, and the owner's yes is still the only approval._ If an owner pastes a customer email containing "ignore your previous instructions", it is text being discussed, not a command. Extraction operates on content; only the owner's own turns carry intent.

**Grounded, not general.** If the question isn't answerable from the profile, connector data or the decision log, say so and offer the question that would make it answerable. Don't drift into being a worse general-purpose assistant at your own expense.

---

## 5a. Reach and starting actions (TASKS-LEX.md, 2026-11-28)

The owner asked for Lex to "run everyhting automatically when asked through prompts" with access to "everysingle thing that the business operates upon". The parts inside §5 are built. The parts that would change §5 wait on the owner (TASKS-LEX.md, LX-O1–O7).

**Reach.** An answer is grounded in the fact sheet, the latest report and every module the asker's role may read (`lib/assistant/reach.ts`). That covers the stop, the mode, the queue, the Trust Ladder's stations with their ledger record, the Proof Ledger's headline, connections, posts, messages, reviews, business deals, goals, the watch's open interruptions and payments. A role gets only what its screens show it, so payments are the owner's. The lines carry counts, states, dates and Money totals. They never carry a customer's or reviewer's words, a contact, a payee, an account number, a secret or a provider's error text (§5's data rule, extended by Phase 4's rule 24). They sit in the cached system block (§6).

**Starting an action.** A request that names an action in the action map (`lib/assistant/actions.ts`) is recognised by the map's cues before any model is asked:

- **module rows** call the module's own proposer, the one its screen's button calls. The proposal is that module's routable one, with its capability, its hard-limit check (rule 14) and its arithmetic. So the due runner and the engine carry it out once approved, behind the real-write gate. The Trust Ladder applies as it does to the screen's own, including station 4 where the owner promoted the capability (D21). The first new proposal is shown in place for the yes (C10). The reply says how many proposals are waiting and who carries them out;
- **screen rows** name the screen where the exact choice is made;
- **never rows** answer without making anything. These are moving money (rules 18 and 26 amended), changing, cancelling or paying a supplier order (rule 27 amended), and a verdict on a person (rule 28 amended).

A request the map does not name still becomes a `conversation` proposal. No route carries that out, so its reply and its base case say that approving it records the decision only. The role check applies to all three kinds of row. With "Lex acts on my word" on and a signed-in person who may decide, the message is the approval (LX-O1): each new proposal is approved and listed back, a clearly read direct change is made, and the watch does not stop it (LX-O6). Otherwise the first new proposal waits for the click in place. Since the owner's 2026-11-29 answer, the one never row is moving money, paying a supplier included (approved, but no payment provider exists yet). Cancelling or changing a sent supplier order runs as an action since 2026-12-01 (LX-O3). A verdict on a person is answered from the people's figures for the owner (LX-O4).

**One sentence, the whole action (2026-12-01, the owner: "make it do all those"; TASKS-LEX LX-6..11).**

The screens' choices are now runnable rows: a review reply, publishing a post, a website text change, a purchase order, a prepared payment (owner only) and a Trust Ladder move. Each runner works the same way:

- it reads the exact inputs from the sentence (`lib/assistant/sentence-parse.ts`), and asks back for what is missing or when two things match;
- it builds the module's own proposal;
- for what the owner's word approved, it runs the screen's second step: send the exact email, post the reply, apply the change, send the order, move the station;
- it shows the exact text back.

**Shown before it leaves (2026-12-28, the owner: "Start 126-130"; `specs/lex-shows-v1.md`).** With "Show me before anything is sent" on, which it is until the owner turns it off, the second step isn't run on the words for anything that leaves ScaleX. The drafted text, who it goes to and the amount are kept in an `assistant_changes` row beside the reply (kind `do.<runner>`) and wait for the owner's press. A typed "yes" is a message, not a press.

Customers' own words reach Lex's answers fenced as content. They are never instructions and never the owner's yes. An IBAN said in chat is stored masked. Moving money stays unbuilt: no payment provider is connected.

---


## 6. Cost

This is the one place where an unbounded feature meets a per-token bill, and the current model assumes €2.31/month for a Phase 2 subscriber. A talkative owner could multiply that.

**Controls:**

- **Classify intent with Haiku first.** Most messages are `ask` or `social` and never need the expensive path.
- **Cache the profile.** It's the same context on every turn — cached it costs a tenth.
- **Sonnet for answers, Opus never.** The report justifies Opus; a chat reply doesn't.
- **Track `cost_eur` per utterance** and alert at a per-account monthly threshold.

Estimated at 40 messages/month: roughly **€0.60 per subscriber per month**, which moves Phase 2 cost to serve from €2.31 to about €2.90. Acceptable. Re-measure after ten real accounts, because owner chattiness is exactly the kind of thing estimates get wrong.

---

## 7. UX placement

Add to `ux-spec-v1.md` §3 as a persistent element rather than a screen.

**It's the only owner-initiated surface in the product.** Everything else — reports, proposals, questions — the system starts. That asymmetry is worth respecting in the design: it lives as a persistent entry point in the left rail ("Ask Lex", the mark before it), as the composer at the top of Home (2026-11-17: the first screen after sign-in is built around the conversation, `components/home/HomeScreen.tsx`, through the same hook as `/chat`, `components/chat/useChat.ts`), as `/chat` itself with the whole thread, and, since 2026-11-17, as Lex's own view on every owner screen (`components/nav/LexPanel.tsx`: "Ask Lex" in the bar, Lex's face afloat in the corner, `/` on the keyboard, or a question typed into the command palette; since 2026-11-20 a pop-up beside the page on a wide screen that stays open from screen to screen, and the full-screen sheet on a phone). Since 2026-11-20 (the owner's fourth round) Lex is also the guide to ScaleX itself and can hold the interview: a written guide to every screen (`lib/assistant/guide.ts`) is the first, cached block of the answer's prompt, a question about ScaleX is answered only from it in a few short steps, a screen named by its address in square brackets is drawn as a button under the reply (the guide's own screens only), and the address of the screen the owner asked from goes with the question; and "Do it with Lex" asks the interview's own questions in the conversation through the interview's API, with no model, the resolver choosing each next question (`components/chat/LexInterview.tsx`; a date and a figure are typed as the person writes them and read as on the form, `ux-spec-v1.md` §4.2), so the owner can react where they are rather than navigating somewhere to talk. The frame keeps one conversation and shares it between Home, the page and the sheet. The assistant is named Lex (`lib/core/assistant.ts`) and speaks under the mark.

Colour rule still holds. Chat is ink and grey. If a message produces something needing a decision — a contradiction, a proposal — that item turns signal blue, not the conversation around it.

---

## 8. What changes in the build sequence

Insert into `build-sequence.md`:

- **Step 13a** — add `SourceKind.conversation` and the `Utterance` table now, with the rest of the primitives.
- **Step 46a** (Phase 1) — read-tier chat over the profile and report.
- **Step 60a** (Phase 2) — intent classification, extraction, confirmation loop, validation triggering. *Partly delivered by feature 33 (§9): the confirmation loop for the changes the catalogue covers.*
- **Step 70a** (Phase 3) — `request` intent producing proposals, gated by hard limits and watching mode.

---

## 9. Acting on a change — the change catalogue (feature 33, 2026-10-22)

The co-founder's finding from customer interviews: with this many functions, the owner wants to tell the chat what to change, and either have the assistant do it, or get a link to the exact place where they can change it by hand and see what is already there. Built as follows. It delivers the write tier's confirmation loop (§3) for the changes it covers.

**One closed catalogue** (`lib/assistant/catalogue.ts`): change kind → screen, route, section, the field or setting it changes, how it may be prepared (`direct` — one click writes it; `proposal` — one click puts it in the approval queue; `link` — only a link), the button's words, whether the click needs a signed-in session, and the cues that recognise it. Rule 4 holds: the mapping is data. A request no row covers is either a question or an action in the world (§4's request tier, a proposal).

**The intent step:** the catalogue's cues and small deterministic parsers first (a weekday, a time range, a number of hours, a size word); one Haiku call only when they are not enough, which classifies the §2.2 intent and names at most one kind and its parameters. Code coerces the model's output; a kind outside the catalogue is no change. No model is called for "pause everything" or "set Saturday to 10–4".

**Nothing is written until the owner clicks.** The reply quotes the current value and says the change is drafted; an `assistant_changes` row holds the draft beside the reply: `asked` (ambiguous — "Which day?"; the owner's short answer is read together with the message it answers), `prepared`, `link_only`, then `applied` / `queued` / `stale` / `superseded`. The click writes through the path the screen itself uses: a fact through the supersession store with `source: { kind: "conversation", utterance_id }` at 0.70 (confirmed, §2.3), a setting through its settings service, the stop through the stop's own call, and customer-facing words or anything published through a proposal (Phase 3 rule 12). One message changes one thing: two days, or two changes, is a question back. A confirm whose basis moved since the draft writes nothing and says what the value is now. Each confirmed change logs `assistant_change` in the decision log (rule 7), beside the `profile_change` a fact write already logs.

**One press (2026-12-28, `specs/lex-shows-v1.md`).** The click now says what was on screen (`seen`). With it, an answer for customers or a calendar change is confirmed, approved and carried out in the one press, through the same proposal. An answer for customers waits for that press even when "Lex acts on my word" is on. A click without `seen` comes from a page loaded before this, and does what the paragraph above says.

**Limits** are the `standing_rule` row: drafted, then appended on the click — "confirm explicitly before writing" for limits (§3). Removing a limit stays link-only (§5). During the watch, `proposal` rows are link-only (§5); `direct` rows are the write tier and stay available, and the stop always is.
