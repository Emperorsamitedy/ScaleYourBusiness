# Lex shows the change, then asks

TASKS-TEDI 126. The owner, 28 December 2026 ("Start 126-130"): the owner sees Lex go to the page and make the change, and confirms before anything is sent.

The shared contract is `lib/assistant/show.ts`. Its tables are the rule; this file explains them. If they disagree, change both in one commit.

## 1. The flow

1. The owner asks Lex for something. The server drafts it, exactly as today, and stores one row per change in `assistant_changes`.
2. `mustWaitForPress` decides. Inside ScaleX with "Lex acts on my word" on: it is made now. Leaving ScaleX: it is drafted in full and nothing is sent.
3. The reply carries `showing: ShowingView[]`. The screen goes to the first one's page (`showHref`), finds the element, marks it and opens the bar.
4. Waiting: the new value is written in beside the one set now, and the bar offers the press and "Not now". Done already: the page shows the server's new value and the bar says what was changed.
5. The press sends the row's id and the stamp of what was on screen. The server checks everything again, does it once, and returns the row. The page is drawn again from the server.

Several changes from one message are shown one at a time. One press never decides more than one.

## 2. When Lex goes there, and when it only offers to

Lex goes by itself only in the tab that sent the message, and only when both hold:

- the path is still the one the message was sent from,
- nothing was typed in the page since it opened (an `input` event inside `.app-main`, outside Lex, since the last path change).

Otherwise the page stays as it is and the bar offers "Show me". A half-filled form is never lost to Lex.

It is a client navigation (`router.push`). If the place is on the path already open, the page is drawn again with the new address, so a page that reads `?focus=` once still opens the right part.

## 3. States

| State | Bar | Page |
| --- | --- | --- |
| going | the line, no buttons | loading |
| waiting, found | line, exact text if it leaves, press, "Not now" | element marked, new value written in |
| waiting, not found | the same, plus "I couldn't point to the exact place, so here it is." | no mark, nothing written in |
| sending | press disabled, "Working on it" | unchanged |
| done | `said`, Undo when `can_undo`, "Close" | drawn again from the server, element marked for 2.4 s |
| moved | "This changed since I showed it. Nothing was sent." and the new draft, with its press | marked again |
| moved, inside ScaleX | the row's own words ("Not changed: ..."), "Close" | marked, no new value |
| refused | `said`, "Close" | unchanged |
| no answer | "I couldn't reach ScaleX. Checking whether it went through." then the row's real state | unchanged |
| can't press | line, exact text, "Someone who can approve this has to press it." or the sign-in link | marked |

`said` is only ever built from the stored row, its proposal and its execution. Approved but not sent yet says so ("Approved. It goes out on Friday at 10:00."). Held because real writes are off says so. If the provider's answer was unclear, it says that it isn't known whether it went, and offers no second press.

## 4. The bar's words

Namespace `lexShow` in all seven files. The line itself comes from the server in the reader's language.

| Key | English | Used for |
| --- | --- | --- |
| `press.change` | Make this change | inside changes, website, ads, shop, Google hours |
| `press.stop` | Stop everything | the stop |
| `press.resume` | Start things up again | starting again after a stop |
| `press.send` | Send it | emails, an order's cancellation |
| `press.post` | Post it | a post, a review reply |
| `press.order` | Order it | a supplier order |
| `press.publish` | Publish it | an answer customers will read |
| `press.prepare` | Get it ready | a payment. ScaleX never sends the money |
| `notNow` | Not now | always there |
| `showMe` | Show me | section 2 |
| `undo` / `close` | Undo / Close | after it is done |
| `now` / `new` | Now / New | beside the two values |
| `notFound`, `changed`, `working`, `checking`, `cantPress`, `signIn` | as in section 3 | |
| `waiting` | Waiting for you | a waiting one away from its page, and in the conversation |
| `incomplete` | Something is still missing, so this can't go out yet. | a part that must be on screen is empty |
| `part.to`, `part.where`, `part.when`, `part.subject`, `part.text`, `part.amount` | To, Where, When, Subject, Text, Amount | the exact parts |
| `amount.none`, `amount.unpriced` | No price on this order / {count} lines have no price | an order |
| `rest` | {count, plural, one {# more after this} other {# more after this}} | several changes |
| `open` | Open the conversation | the phone |

A post for later says its day in `part.when`, right above "Post it".

## 5. What leaves ScaleX

It leaves when someone outside can see it, or something outside changes. `leavesScaleX` is the rule and anything unknown counts as leaving.

| Kind | Leaves | Press | Must be on screen first |
| --- | --- | --- | --- |
| `stop` | no | stop | |
| `resume` | no | resume | |
| `connection` | no | none, only the page | |
| `reply_time`, `support_notify`, `opening_hours`, `size_band` | no | change | |
| `standing_rule`, `standing_rule_remove`, `goal`, `fact_value` | no | change | |
| `content_item` (a draft's title or day) | no | change | |
| `knowledge_answer` | yes, customers read it | publish | where, text |
| `review_reply` | yes | post | to, where, text |
| `publish_post` | yes | post | where, when, text |
| `site_change` | yes | change | where, text |
| `purchase_order` | yes | order | to, text, amount |
| `cancel_order` | yes | send | to, subject, text |
| `prepared_payment` | yes | prepare | to, amount |
| `ad_changes` | yes | change | where, text |
| `deal_followups`, `customer_emails`, `abandoned_carts` | yes | send | to, subject, text |
| `clearance` | when routed | change | where, text |
| `hours_trials` | when routed | change | where, text |
| `promote_station`, `reorders`, `margin_review` | no | change | |

**When routed** means the due runner's own resolver (the plan lookup in `runOne`, `lib/execution/due.ts`) finds a plan for that proposal, or says it is unroutable for now. No plan at all: nothing would ever carry it out, so it does not leave.

`promote_station` sends nothing, and keeps its own checks (D21). What it later allows is that station's rule, not this one.

A `conversation` proposal (a request the map does not name) records a decision and carries nothing out. It keeps today's card and is not shown this way. `money_move`, `fake_activity`, `content_plan` and `find_pages` make nothing (`NOTHING_TO_SHOW`).

By proposal kind, for a door with no runner: `PROPOSAL_LEAVES`. Kinds that cover both a plan and a write (`content_publishing`, `operations_change`, prices, discounts, offers, channels) are "when routed".

### What waits

| Lex acts on my word | Show me before anything is sent | Leaves | Result |
| --- | --- | --- | --- |
| on | on, or unreadable | yes | drafted, waits for the press |
| on | on | no | made on the words, then shown |
| on | off | either | as before 28 December (LX-O1) |
| off | either | either | waits for the press, as today |

"On" means `mayApproveOnWord` for this person: signed in and allowed to decide.

## 6. Where it is shown

Changes use the catalogue's own place (`route` and `section`), except a content change, which goes to its post's row (`item-<id>`).

| Action | Page | Element |
| --- | --- | --- |
| `review_reply` | `/reviews` | `review-<review id>` |
| `publish_post` | `/content` | `item-<item id>` |
| `site_change` | `/site` | `proposal-<proposal id>` |
| `purchase_order` | `/stock` | `proposal-<proposal id>` |
| `cancel_order` | `/stock` | `proposal-<the order's proposal id>` |
| `prepared_payment` | `/payments` | `proposal-<proposal id>` |
| `promote_station` | `/ladder` | `ladder-<capability>` |
| `deal_followups` | `/pipeline` | `deal-<deal id>` |
| `customer_emails`, `abandoned_carts` | `/customers` | `proposal-<proposal id>` |
| `hours_trials` | `/hours` | `proposal-<proposal id>` |
| `ad_changes`, `clearance`, `reorders`, `margin_review` | `/proposals/<id>` | `proposal-<proposal id>` |

The last row is deliberate: `/studio`, `/stock` and `/benchmarks` only link to those suggestions, so their own page is the one that shows them. The drafted cart email is on `/customers`; `/carts` only links to the proposal.

### Finding the element

In this order, waiting at most 8 seconds (`SHOW_WAIT_MS`, a MutationObserver as in `DeepLinkMark`):

1. The id, then `data-focus`, then `data-lex`, each equal to the target. The first visible one wins.
2. Found but hidden: open every `<details>` around it, and if it is inside a `role="tabpanel"`, press the tab whose `aria-controls` is that panel. Each once.
3. Not found: press the control with `data-lex-opens` equal to the target, once.
4. Still nothing: the page stays open and the bar says it. No mark, and no other element is marked instead.

Only tabs and folds are pressed. Lex never presses a button that saves, approves or sends.

### Writing it in

Only when the row waits and has a `next`. Not for the stop or starting again. Emails, posts and orders have no `next`: their draft is on the page already, and in the bar. A review reply has one: the page may hold another draft, or none, so the words that would be posted are written in under the review.

The new value is drawn through a portal into a `<span>` added at the end of the value's element, so the page's own content is never changed and a redraw of the page can't break it. The value's element is, in order: `data-lex-value` equal to the subject, any `data-lex-value` whose text says what is set now, `data-lex-value` with no value, the first `<td>` of a row, the element itself. It reads "Now 24 hours, New 12 hours". It goes away with "Not now", with the press, and on leaving the page.

### Attributes to add

| File | Element | Attribute |
| --- | --- | --- |
| `components/reviews/ReviewsScreen.tsx` | `li.rv-item` | `data-lex="review-<r.id>"` |
| `components/content/ContentScreen.tsx` | `<tr key={item.id}>` | `data-lex="item-<item.id>"`; its date cell `data-lex-value`, its title cell `data-lex-value="title"` |
| `components/site/SiteScreen.tsx` | `section.st-sheet` | `data-lex="proposal-<p.id>"` |
| `components/site/SiteScreen.tsx` | a change's tab button | `data-lex-opens="proposal-<id>"` |
| `components/stock/PurchaseOrders.tsx` | `<tr key={o.id}>` in the orders | `data-lex="proposal-<o.id>"` |
| `components/payments/PaymentsScreen.tsx` | `WaitingCard` `li`, `ReadyCard` `tr` | `data-lex="proposal-<r.proposal_id>"` |
| `components/pipeline/PipelineScreen.tsx` | `li.pl-stale-row` | `data-lex="deal-<s.deal.id>"` |
| `components/crm/CampaignCard.tsx` | `article.cu-campaign` | `data-lex="proposal-<c.proposal_id>"` |
| `components/hours/HoursScreen.tsx` | both trial lists' `li` | `data-lex="proposal-<t.id>"` |
| `components/ladder/LadderScreen.tsx` | `li.tl-row` | `data-lex="ladder-<row.capability>"` |
| `components/proposals/ProposalCard.tsx` | `article.q-mcard` | `data-lex="proposal-<id>"` |
| `components/support/SupportScreen.tsx` | around the hours input; `label.sp-check` | `data-lex-value="reply_time"`; `data-lex-value="support_notify"` |
| `components/support/SupportScreen.tsx` | an empty `<div>` first in `#sp-answers` `.cs-body` | `data-lex-value` |
| `components/care/ProgressScreen.tsx` | the target figure's `<div>` in `.gl-stats` | `data-lex-value` |

Already there and used as they are: `fact-<key>`, `goal-<id>`, `sp-time`, `sp-answers`, `ct-calendar`, `cn-src-<id>`, `emergency-stop`. `FactSheet.tsx` needs nothing: the redraw in section 2 opens the right section. A fact with no record yet, or a new goal not made yet, has no row: that is the "not found" case.

Several of these files are being changed by the other parts of this round. Read each one again before adding its attribute.

## 7. The server

**The row.** An action waits in `assistant_changes` with kind `do.<runner>` (`actionRowKind`; the column is text, no migration). `payload` holds the proposal id (or the review id), the owner's utterance id and the exact parts. `basis` is the sha256 of the canonical JSON of subject, slot, `line`, `now`, `next` and `exact`: exactly what is on screen. An inside action made on the words gets the same row, already `applied`, so it can be shown. A new row for the same proposal or review supersedes a waiting one.

**Before the press.** Emails: the word approves the follow-up or campaign as today (`approveOnWord`), it is drafted, and it stops there. `approveFollowUpEmail` and `approveCampaignEmail` are not called, so the due runner can't pick it up. Everything else: the proposal stays pending. A review reply has no proposal yet: the row holds the words, shown as `postedWords` will post them.

**Station 4.** The engine may approve a pending proposal by itself at station 4 (D21). While a `do.` row for it is `prepared`, it must not: the owner asked to be shown it first. Without this check, "waits" would not be true.

**The press.** `POST /api/chat { action: "confirm", change_id, seen }`, in this order:

1. Role `chat.ask`, then the screen's own role (`proposals.decide`, `reviews.answer`, `payments.prepare`), then a session. The row must belong to this business.
2. Not `prepared` any more: return it as it is. That is the second press and the second tab.
3. Work out the exact parts again from what is stored now. `missingExact` must be empty, and `sameAsShown(seen, stamp)` must hold. If not, for an action: save the new parts and stamp on the same row, leave it `prepared`, return it as `moved`. For a catalogue row: today's `stale`, unchanged. An inside catalogue row sent without `seen` (an old tab) behaves as today.
4. Claim: one `UPDATE ... WHERE id AND status = 'prepared' AND basis = seen`. No row back means someone else did: read and return it.
5. Do it through the module's own path. Pending proposals: `approveOnWord` with the original utterance when "Lex acts on my word" is still on for this person, so the approval is recorded as LX-O1 and LX-O6 expect; otherwise `approveProposal`. Then the runner's second step, unchanged. Emails: approve the exact email by its hash, then send. Review reply: `approveGoogleReply`. A `knowledge_answer` or `content_item`: confirm, approve and publish in the one press.
6. The stop, the watch, `SESSION_D_REAL_WRITES`, the ladder, ComplianceGate, the ledger and the stale checks all run inside that path, untouched. A refusal is `refused` with its own words.

If the server dies between 4 and 5, the row says `queued` and nothing was approved. The view is read from the proposal and the execution, never from the row alone. A claim older than 2 minutes with no approval (for an email: no approved hash) and no execution goes back to `prepared`. An execution with an unclear outcome never does.

**Undo.** `POST /api/chat { action: "undo", change_id }`. Role `proposals.carry_out` and a session. A post uses `withdrawItem`, everything else `undoExecution`, both as their screens do. `can_undo` is `undoable(execution)`: it succeeded and kept its undo. So a website change, and a shop, ad or Google change whose provider can put it back. Never an email, an order or a payment.

A changed fact, goal, setting or rule has no Undo: no code today puts an earlier value back. The bar says what it was before, and the owner can ask for it back. The stop is ended by an owner, signed in: one press on the stop itself or on Lex's card, or plain words ("start everything again"). "Stop everything", typed, stops at once whatever "Lex acts on my word" says, and with the plan's AI allowance used up. "Don't stop everything" never stops anything by itself (TASKS-TEDI 150, 2026-12-29).

**Reading.** `GET /api/chat` adds `showing`, one view for each row in the thread. `changes` keeps catalogue rows only. A `do.prepared_payment` row is left out for anyone without `payments.read`. `may_press` is worked out for this person, and checked again on the press.

**The setting.** `account_modules`, module `lex_shows`, no row means on. "Show me before anything is sent" stands right under "Lex acts on my word" in the modules card on `/settings`. Read with `lexShowsOnFrom`; a read that fails is `null`, which waits. `PUT /api/modules` needs `rules.manage`, as the switch beside it. No migration.

**Who can start it.** Only an owner's own message in `postMessage`. A customer's words never make a row (LX-O7).

## 8. The bar on the screen

**Computer (1100px and wider).** Lex's dock stays open and the conversation goes on. The bar sits at the foot of the page's column, left of the dock: paper, a 1px ink border, `--r-ctl` corners, at most 720px wide, z-index 46. Asked from `/chat`, Lex leaves that page and the dock opens beside the new one.

**Phone (under 1100px).** The sheet folds away and the bar takes its place, full width, above the bottom bar and the safe area. Buttons are at least 44px high. The line has a button beside it that opens the conversation again; opening it hides the bar, closing it brings the bar back. Lex's round button is hidden while the bar shows.

**Both.** Exact parts are a plain list inside the bar, no boxes. Long text scrolls inside it (at most 40% of the screen's height) and is never cut. The page gets room at its end so the bar covers nothing, and toasts move above it. The mark is `--marker`, as `DeepLinkMark`, and stays while the row waits. `DeepLinkMark` does nothing when `?show=` is in the address, so nothing is marked twice.

**Keyboard and screen readers.** The bar is a region named "What Lex is about to do", its line is a polite live region. On a computer the cursor stays in the composer; on a phone focus goes to the bar. Enter in the composer never presses it. Escape inside the bar is "Not now". The mark is colour only, and the bar says the same thing in words.

**Motion.** Scrolling is smooth and the new value fades in over `--d-record` from the left. With `prefers-reduced-motion`, both are instant. The value never types itself letter by letter: it is there, whole, from the first frame a screen reader can read.

## 9. Interruptions

What is waiting lives in the server's row. The browser only knows which one it is showing (`?show=<id>`).

| What happens | Result |
| --- | --- |
| "Not now" | nothing is sent to the server; mark and bar go, `?show` leaves the address. The change waits in the conversation with "Show me" |
| Reload | `?show` is still there: the row is read again and shown as it is now |
| Back button | the page before; the mark goes with the page. The bar folds to one line, "Waiting for you", with "Show me" |
| Another page by hand | the same |
| Second tab | it doesn't move. On focus it reads again and shows the change under its reply. If one tab presses, the other's press returns what was done |
| Closing the dock | the bar stays |
| Losing the connection before the press | the press fails, nothing was sent, the bar offers it again after reading the row |
| Losing it during the press | the bar reads the row until it knows. It never says "sent" or "not sent" before that, and offers no press meanwhile |
| Double press | the button is off after the first; the claim stops a second |
| A new message to Lex meanwhile | the bar shows the newest; the older one still waits in the conversation |
| Signed out, or the role changed | the press is refused with its words; the change keeps waiting |
| `?show` names nothing of this business | ignored and taken out of the address |

After a press the page is drawn again only if nothing was typed in it since; otherwise the bar says it is done and offers "Show me".

## 10. The rest of the work, in two lists

No file is in both. The contract (`show.ts`, its test and this file) is shared: change it only together.

### Server

| File | What |
| --- | --- |
| `lib/assistant/showing.ts` (new), `showing.test.ts`, `showing.db.test.ts` | build a view from a row; store a waiting action; the press for `do.` rows; the release of an old claim; Undo |
| `lib/assistant/changes.ts` | `seen` for catalogue rows; `do.` rows go to `showing.ts`; one press confirms, approves and publishes |
| `lib/assistant/on-word.ts` | `lexShowsOn(accountId)` |
| `lib/assistant/run-action.ts`, `lib/assistant/sentence-actions.ts` | split draft from send for the three email runners and the review reply; each leaving runner gives its exact parts and slot |
| `lib/assistant/view.ts` | catalogue rows only |
| `lib/chat/service.ts` | ask `mustWaitForPress` before `confirmChange` and before `approveOnWord` and `after`; return `showing`; the reply says "drafted, waiting for you" when it waits |
| `app/api/chat/route.ts`, `route.test.ts` | `showing` in GET and POST, `seen`, `undo` |
| `app/api/modules/route.ts` | `lex_shows`, on by default, right after `lex_acts` |
| `lib/execution/due.ts` | export the plan lookup of `runOne`, unchanged, as one function |
| `lib/execution/engine.ts` | the station 4 check of section 7 |
| `TASKS-LEX.md`, `specs/conversation-channel.md` | the owner's order of 28 December 2026 ("Start 126-130"), which amends LX-O1 for what leaves ScaleX |

Tests, each with a passing and a failing case: every leaving runner sends nothing before the press; a changed draft is shown again and not sent; two presses send once; a viewer can't press; a payment row is hidden from a manager; the setting off behaves as before; station 4 leaves a waiting one alone; a customer's words make no row.

### Screen

| File | What |
| --- | --- |
| `components/chat/LexShow.tsx` (new), `lex-show-model.ts` (new), `lex-show-model.test.ts` | the bar, finding, marking, writing in; the pure parts in the model |
| `app/lex-show.css` (new) | the bar, the value written in, the room at the page's end |
| `components/chat/useChat.ts`, `useChat.test.ts`, `chat-view.ts`, `ChatTurn.tsx`, `ChangeCard.tsx`, `ChatScreen.tsx` | keep `showing`; send `seen`; a waiting change under its reply (`reply_id`) with "Show me" |
| `components/nav/LexPanel.tsx`, `components/nav/AppFrame.tsx` | going there, folding on a phone, drawing the page again (a key around the page's children) |
| `components/sheet/DeepLinkMark.tsx` | stand aside for `?show=` |
| the twelve screen files of "Attributes to add" | attributes only |
| `messages/*.json` (seven) | `lexShow.*`, and `lex_shows` in `watch.modules.name`: "Show me before anything is sent" |
| `TASKS-TEDI.md` | tick 126 when both lists are done, and say what was not tried |

`components/watch/WatchScreen.tsx` needs no change: its modules card draws every module the route returns, by `watch.modules.name`.

The server list can be built and tested first: until the screen sends `seen`, a waiting action is still in the conversation and simply can't be pressed. Ship the two together.
