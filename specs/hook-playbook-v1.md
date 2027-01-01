# Hook playbook v1

What makes a short video stop the scroll, taken from reels the owner sent on
2026-12-16 as "how these vids are supposed to be". `lib/content/hooks.ts`
carries it into every brief Lex writes, and `checkBrief` refuses a hook that
breaks it.

The owner's problem with ScaleX's own first ads (2026-12-12): no hook in the
first second, so "any normal user will just scroll past".

## The reels (8 of the 10 links could be watched; one is age-restricted, one was removed)

Each line says what happens in the first second and what pays it off. Only
the structure is kept, never anyone's wording.

| # | Kind | First second | Payoff |
|---|------|--------------|--------|
| 1, 2 | Motion designer, logo reveals (two reels, one format) | The camera is mid-swing (motion blur) onto the creator's face; a one-line confession caption ("I might be obsessed with…") sits at the top and stays all the way through | At about 2.5 s a cut to the screen, then a new reveal every 1.5 to 2 s |
| 3 | Web designer, 3D house site | A "Client: … / Me: How's this?" caption over a blueprint that is already lighting up at 1 s | Blueprint turns into frame, then house, then lifestyle shot, then a "let's build yours" page; ends with "comment a word for the prompt" |
| 4 | Web designer, site entrance | A hand already pressing the button; the camera rushes forward over a building site | At 2 s the ground bursts and a tower rises; then "Let's do yours!" |
| 5 | AI agent | Words type themselves in one at a time from frame 0 ("This … Claude … agent …"), a little animated scene underneath | By 2 s the claim is complete ("finds you customers") and the scene shows it happening |
| 6 | Automation agency | A cold-open story that seems unrelated (a soldier sticking QR codes on a tank), with a new caption every half second | Drones, then the QR codes, then a turn at about 19 s to "for operations-heavy businesses", then a free audit offer; commenters praise the hook itself |
| 7 | Motion design studio | Tension: a hand holds a pencil over a syringe, about to drop it | "You just watched a pencil for 8 seconds", then "now imagine that was your product", then the offer |
| 8 | Python traffic tool | Dim desk shot with small subtitles | Weak opening, and it sells fake traffic: not a model to copy |

## The rules

1. **Frame one is already moving.** A whip pan, a hand mid-press, text typing
   in, something about to fall. Never a still face, a logo or a title card.
2. **A question in the first second.** The viewer has to wonder "what
   happens?", "how's this?" or "what has this got to do with anything?".
3. **Payoff by second 2 or 3.** The product, the change or the result is on
   screen by then. Later beats can deliver more, but the first one is early.
4. **A new beat every 1 to 2 seconds.** A cut, a reveal or a new caption.
5. **One short line on screen**, top third, readable on mute, in the voice of
   a person rather than a brand: a confession, a client/me exchange, a claim
   that builds word by word.
6. **Transformation beats description.** Before turning into after (blueprint
   into house, dirt into tower, knot into order) is shown, not told.
7. **The ending asks for one action**: tap the link, send a message, or
   answer a real question. Never a silent brand card, and never a plea for
   comments ("comment YES"): Meta shows posts that beg for them to fewer
   people (`specs/marketing-knowledge-v1.json`).

## What this changes for ScaleX's own ads

The PackSlim airport ad of 2026-12-12 broke rules 1 to 3. It opened on a still
face with a caption, the joke took 3 s to land, and the pouch only appeared
at 5 s. The fix: open with the knot already falling out of the bag, show the
pouch by about 2.5 s, and end on an action, not a card.

## In code

- Three openings join the closed list in `lib/content/hooks.ts`:
  `transformation` (rule 6), `tension` (reel 7) and `cold_open` (reel 6).
- Every hook in a brief now carries an `opening`: what is moving in frame one,
  the question it raises, the second the payoff lands, the one line on screen
  and the closing action. `checkBrief` refuses an opening that starts still
  (a logo, a title, an intro, in any of the seven languages, within its first
  three words), whose payoff comes after 3 s, whose question is not a question,
  or whose on-screen line runs past 8 words. A black screen counts as still
  only when nothing, a cut, a fade, text or a logo follows it: one that flashes on
  is moving.
- Every shot says how many seconds it lasts. The first lasts at most 3 s and
  all of them together 12 to 35 s.
- An AI clip of 5 s is asked for the first frame and the hook, never the whole
  script.

## The idea comes first (D110)

What the owner liked in the reels was a real idea, not a template with a hook
bolted on. So a brief is written in this order, and checked for it:

- **Six rough ideas first.** The model jots down six one-line ideas in English
  before it writes anything, in six places or moments, each ending with its
  joke or tension and the feeling it leaves. Hooks that are kept share neither.
  They are never checked or stored.
- **Not the scene every shop films.** At most one hook shows somebody
  struggling without the product and then relieved. The turn of each story
  comes from what the facts say of this product, place, person or way of working.
- **Then four hooks from the best of them.** Each carries its `idea` in one
  sentence of at most 40 words: an ordinary moment, then the one thing in it
  that makes a stranger think "wait, what?". A slogan, a benefit and "me before
  / me after" are not ideas. The owner films alone with a phone, and nobody's
  face appears unless a fact says whose may.
- **No two alike.** Two hooks are the same when their idea, first frame or
  script share 60% of their words, or their hook line 70%
  (`lib/content/overlap.ts`). A hook that repeats one from the last three briefs
  fails too, unless it is close to a video that travelled well. The one hook that
  continues a named video may stay close to an earlier variant of it, so a winner
  can be continued more than once.
- **Nothing invented in a picture either.** How the product is put up, what sets
  it off, how far it works and what comes with it is shown only when a fact says
  so; the owner's own work may be shown being done. Nor are orders, stock,
  staff or happy customers shown that no fact states. No script poses as a
  customer, unless a fact quotes one. The model is told; no code checks it.
- **What is moving is used.** When the market read found something that suits the
  business and the day, one hook takes its form and cites it. The answer says
  which hook, or why nothing suits; one that names no real hook and gives no
  reason is refused. When the named hook is left out for another fault, the brief
  stands without it, and the log says so (`uses_market`).
- **Written by Claude Sonnet 5.6** since 1 January 2027, whatever `SONNET_MODEL`
  says. On these instructions Sonnet 5 gave a real shop three ideas, one of them
  packing orders it doesn't have; Sonnet 5.6 gave four in each of twelve tries,
  on the facts of three businesses. Both cost the same per token.
- **The answer is held to a JSON shape**, so none is lost to a stray quote mark.
  If the API won't take the shape, the ideas are asked for without it.
- **No invented figures.** A percentage, an amount of money or a count of what is
  left, in the hook, script, caption, on-screen line or closing action, is in a
  source that hook cites, or the hook is dropped (`lib/content/claims.ts`, in all
  seven languages, "1990,- Ft", "10 ezer Ft" and "3 left!" included). An estimate
  is not such a source. A trend's brief is held to the same for its hooks and
  scripts, where the trend as the team described it counts as a source too.
- **What is good is kept.** A fault inside one hook drops that hook; three that
  pass make a brief. A fault in the audience or the offer refuses the answer.
- **The ask is one a customer can do**, from the business's own facts: no
  website, no "tap the link".
- **A caption for the post**, at most 90 words, that starts on its own and ends
  on the same ask.
- A fact worked out rather than stated goes to the model marked (estimate),
  before the value so a long one keeps the mark, and is never said as a fact.
- **One time limit for the whole brief**: 270 s, inside the route's 300 s. Each
  attempt gets what is left, none starts with under 90 s, each has room for no more than it has time to write, and a slow answer is
  ended rather than sent (and paid for) again.

The checks prove that hooks differ, move at once, pay off early and rest on
facts. Whether an idea is good is read by a person: agree one on paper before
any video credit is spent.

## The bridge format (owner's pick, 2026-12-18)

The owner sent a screen recording of the trytaskless.ai reel (38.7 s, loops)
as the model: "something completely unrelated in the first part of the video
that will have a nice and smooth transition into the product".

- **0 to 11.5 s, the unrelated story.** A flat 2D cartoon: soldiers cover a
  tank in QR codes, enemy drones blast it, "but now" a drone scans the tank.
  The captions are one to three bold capital words at the bottom, changing
  about every second ("COUNTLESS QR CODES", "ON THEIR TANKS", "FROM
  LITERALLY", "EVERY CORNER").
- **11.5 to 14.8 s, the bridge.** The drone's camera fills the screen on one
  QR code, scans it and opens "https://trytaskless.ai". The object from the
  story is what carries the viewer to the product, so the cut feels earned
  rather than bolted on.
- **14.8 to 35.6 s, the product.** A dark brand look, the logo, the work it
  removes, "Stop doing it by hand.", then one action: DM "AUDIT".

What this changes: rule 3 does not hold for this format. The first second
still moves and still asks a question, but the payoff is the bridge, later in.
So a `cold_open` hook (D110) may turn into the product up to 60% of the way
through, must name its `bridge` (the shape, object or motion carried from the
scene into the product), and is the one pattern whose first shot need not show
the product or the problem. The recording's own turn, at about a third of the
way in, sits well inside that.

### Second recording: princegupta.ai, "Sellbird" (63 s, loops)

- **0 to 7 s, a dark pixel-art night city.** A small mascot at a laptop, map
  pins lighting up, a "FREE" price tag swinging down on a string. The line
  types in word by word: "This Claude agent finds you customers for your
  business, and it's completely free."
- **7.1 s, the bridge: a circle wipe.** A white circle grows from the middle
  and turns the dark scene into a light one, and "It's called Sellbird"
  appears with the logo sliding in.
- **7 to 52 s, the product, one claim at a time.** Each beat is a short line
  typing in at the top, with one word set in italic serif inside a blue
  selection box, over a small card that acts the claim out: a star count
  running 0 to 5,000, a map filling with pins, an email being written, a
  pointer clicking "Approve".
- **52 to 63 s, the action and the loop.** "Comment SELL and I'll send it in
  your DMs", then a wipe back to the opening frame, so the video loops
  without a seam.

What it adds to the bridge format: a hard switch of look (dark story, light
product) sells the bridge; one emphasised word per line; numbers that count
up rather than sit still; a comment-a-word action; and a last frame that is
the first frame.

## Into the finished video (D110)

The hook is one thing from the brief to the clip:

- **The cutting room** starts with the brief's on-screen line and caption (`lib/content/film.ts`). Nothing typed means the brief's own words are used. The line is burned into the top third. A long line gets smaller letters so it ends there too, and Chinese, which has no spaces, is broken between words (`lib/content/caption.ts`).
- **The clips** are cut in the owner's order. The server takes only an exact reordering of the item's uploaded clips; anything else is refused (409).
- **AI clips** all open on the brief's first frame, from three cameras: very close and already moving, a step back, and low. Hands at most, no faces.
- **AI is never asked to stage the product's own proof.** For `silent_demo`, `result_first` and `transformation` the clips stay plain product shots (`aiFirstFrame`, `lib/content/hooks.ts`). From the owner's photo, the photo is the first frame.

## What the business's own videos teach (D110)

The calls are `lib/content/winners.ts`'s, against the business's own earlier videos. They say no more than they know:

- **Build on a pattern** only from two winners, and only while it has more winners than drops. One winner is told to the model as "one result so far, worth another try" and is never enforced; with a drop beside it, that sentence is left out.
- **Leave a pattern out** only when, of its last three videos judged in the past 60 days, at least two were dropped and none won. After that it may return.
- **Which video:** up to three videos judged in the last 60 days go into the brief by their hook line, their pattern and what was called, without a figure. One hook continues the latest one worth keeping whose pattern a new hook may use (not a trend bridge, not one left out). On `/content` such a video's call also links to `/studio?about=<hook line>` (the video's own title when it has none), with the subject filled in.
- TikTok's figures are not read, so nothing is said about how a TikTok video did.

## Posts and emails (D110)

- A calendar's posts and emails take turns on what the owner's own answers support: the problem solved, a worry answered, a common question, what makes the business different, and the offer itself. The slot carries the answer's own words and its key as evidence. A theme without an answer is skipped.
- A post's first line is a concrete thing, never a greeting or an announcement; one ask at most; at most 120 words on social media. An email keeps its greeting, and a follow-up's prompt is not changed.
- Each draft sees how the plan's earlier posts, or emails, open, and is told not to open the same way.
