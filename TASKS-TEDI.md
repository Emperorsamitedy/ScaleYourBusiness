# TASKS-TEDI: the #tedi list

Everything asked for in the Discord channel #tedi between 22 and 25 December 2026, read top to
bottom with its screenshots. The owner, 2026-12-25: "all those tasks should get completed".
Built in streams of a builder, a separate checker and fixes (more at once since 25 December), each piece
tested and looked at, then live (the owner, 25 December: "Yes, go live"). The owner approved the email samples on 26 December ("ok yes emails approved").

Status: `[ ]` to do, `[~]` being built, `[x]` live and checked.

## Where we are (26 December 2026)

The first nine streams are built. Six more took the last tasks on 26 December. Each has its own branch
and folder in `SYB-worktrees/` (`tedi-<stream>`); a piece is merged when it passes, then goes live.

| Stream      | Tasks                                                         | State       |
| ----------- | ------------------------------------------------------------- | ----------- |
| `emails`    | 66, 67                                                        | done        |
| `facts`     | 57-60                                                         | done        |
| `landing`   | 1-6, 8, 9, 10                                                 | done        |
| `bell`      | 23, 25, 26, 28, 56, 63, 64                                    | done        |
| `answers`   | 41, 43, 44, 45, 47, 48, 53                                    | done        |
| `mailwords` | warnings and weekly summary in the reader's language          | done        |
| `questions` | 36-39 (bank 1.12.0)                                           | done        |
| `settings`  | 19-22, 27, 29-35                                              | done        |
| `outside`   | 69, 51                                                        | done        |
| `guide`     | 40: the "i" on every question, in seven languages             | being built |
| `screen`    | 46, 52, 54, 55: the interview screen and its closing screen   | being built |
| `leftover`  | 42: the check on the last skipped questions                   | being built |
| `fill`      | 49, 50: file upload, and products read from the website       | being built |
| `check`     | 7: a better version of the free check                         | being built |
| `marketing` | 68: starts from the hook work of 16 December (`_tedi-tools/`) | being built |
| `polish`    | 72, 77-81, 83-85: what the friend found on the live version   | being built |
| `demo`      | 71: the landing demo's fourth tab                             | being built |

13 and 24 wait for the friend's grouping of the menu. 70 is an answer: `/simulate`.

To know when picking this up:

1. `SYB-worktrees/_tedi-tools/` holds the briefs, the workflow script, the queue (`heavy.sh`), `try.sh`,
   `ci-wait.sh` and the test database's start script (port 5471; `CREATE DATABASE x TEMPLATE mg1`).
2. Merge with care: settings, bell, facts and answers all touch `messages/*.json`. After `mailwords`, run
   `npm run email:samples` again and take the "print in English today" sentence out of `scripts/email-samples.ts`.
3. Migration 0134 is the welcome emails' table. The unmerged `claude/exciting-chatelet-4292e8` also uses 0134.
4. Not started: 7, 40, 42, 49, 50, 68, 70; 13 and 24 wait for the friend's exact grouping.

## Landing page

- [x] 1. The hero says ScaleX also finds ways to bring more money in, not only where it is lost
- [x] 2. "See how it works" stays readable on hover (it turns black)
- [x] 3. The dashboard's green on the landing page
- [x] 4. The scan animation: the box fixes its position first, then the 5 risks load as you scroll; no sticking between 40% and 90%, on any screen
- [x] 5. The demo card's tabs play about 3 s each; every further press on the same tab plays longer (3, 4, 5 s)
- [x] 6. "Nothing happens until you say yes": pressing Approve on the left must not move the text on the right

## Free check (/check)

- [x] 7. A better version of the free check: "See where your business stands", your sales per person beside Eurostat's figure, one sum of your own trade, and what your website says (specs/architecture-v2.md D62), 26 Dec 2026
- [x] 8. A way back from /check to /
- [x] 9. The EN/HU switch stays put; only the left part scrolls
- [x] 10. In Hungarian, amounts also in forints at last midnight's rate, stored once a day, not fetched on each language change

## Sidebar and navigation

- [x] 11. One left sidebar in the exact same position on every page
- [x] 12. Names always visible, never icons alone
- [x] 13. 4 to 6 items, grouped well; pages stay spacious (they will send the exact grouping)
- [x] 14. No "‹" fold handle
- [x] 15. No scrollbar arrows in the sidebar
- [x] 16. Sign out closer to the bottom of the screen
- [x] 17. The business's own name wherever "Your business" is shown
- [x] 18. The number beside Fact sheet counts open questions, not answers
- [x] 19. "Alerts and modules" becomes "Settings", with language, currency and the other settings inside
- [x] 20. "Erase" becomes "Delete", at the very bottom, not constantly in view
- [x] 21. "Firms with access" in plain words; connected platforms grouped into socials and everything else
- [x] 22. No page scrolls through empty space (Firms, How Lex works)
- [x] 23. Space between the top bar and Home's question box
- [x] 24. Things reachable from more than one place, pages still spacious

## Notifications

- [x] 25. Open questions in the bell, with when each was asked; a count on the closed bell
- [x] 26. Reminders to connect the socials and tools they said they use, on the fact sheet too
- [x] 27. A notification when the week's summary was sent
- [x] 28. A small red light where something is needed (quiet with reduced motion)

## Settings wording

- [x] 29. "Email me the week's summary"
- [x] 30. "Every Monday, next in X days"
- [x] 31. The warning email says what it warns about (money tight, stock running out)
- [x] 32. "Add a phone number to get notifications on WhatsApp as well."
- [x] 33. "When something new waits for your yes, your phone gets a notification. Nothing between 21:00 and 08:00, and at most one a day."
- [x] 34. Short, exact, direct words everywhere
- [x] 35. Language page: no doubled headings; "This business" is the business's name

## The questions

- [x] 36. No question that earlier answers already settle (not selling yet: no "Which one sells the most?"; free shipping; no proof asked for an unknown difference)
- [x] 37. An implied answer is confirmed, not asked ("Money is not coming into the business yet, correct?")
- [x] 38. VAT: "Not registered"; not asked when the business isn't registered
- [x] 39. Exact wording ("Do you ship products to customers?" had four readings; "Could you export that data if needed?")
- [x] 40. An "i" that explains each question in 2 or 3 sentences
- [x] 41. "Not sure" instead of "I don't know"
- [x] 42. When few skipped questions are left, check whether they still matter or were answered elsewhere, 26 Dec 2026 (lib/intake/leftover; Haiku once per set of answers, nothing recorded without a press)

## Answering

- [x] 43. Dates as people write them: "today", "dec 23", "december 23", "2026.12.23", "2026 december"
- [x] 44. "free", "zero", "none yet" are zero, on the fill table too
- [x] 45. Typed answers understood by AI where rules can't
- [x] 46. "Leave this out" is kept like Skip and can be changed later
- [x] 47. A way back out of "one more row", keeping the finished rows
- [x] 48. Number keys on all options or on none
- [x] 49. File upload: drag and drop, and a button (Q14.1)
- [x] 50. "Check on my website" fills the product list
- [x] 51. ScaleX researches advertising and industry restrictions itself
- [x] 52. The question stays while the right side scrolls
- [x] 53. "Blended margin" in plain words, the gauge kept
- [x] 54. The finished screen's first button is the next open question
- [x] 55. A clearer name for "Answer what you skipped"

## Fact sheet and first diagnosis

- [x] 56. When each open question was first asked
- [x] 57. The numbers centred over their labels, and a sixth for open questions
- [x] 58. Answered against still needed, also before starting
- [x] 59. Margin in money or in %
- [x] 60. Clear boxes (a Marketing cost asks "What is it?")
- [x] 61. "Read my profile now" readable on hover
- [x] 62. "Answer more first" reopens the "not sure" questions (a tester was stuck with 32)
- [x] 63. A new business keeps answering until fewer than 10 are open, before the set-up steps
- [x] 64. Finished set-up steps can still be changed
- [x] 65. A 100% discount code before paying, for tests (marked important three times)

## Emails

- [x] 66. A welcome email at sign-up. Samples confirmed on 26 December
- [x] 67. Every email in the dashboard's colours. Samples confirmed on 26 December

## Marketing

- [x] 68. The marketing part high quality and smart
- [x] 69. ScaleX looks at a business's social profiles from the outside (consistent covers, a clean bio)
- [x] 70. How to start making and testing business plans once the data is in: an answer, /simulate exists

## New on 26 December

Sent between 00:57 and 15:23 on 26 December, most after trying the live version. The friend wrote
first "let me know when the ones above are done and then only start working on these": the pages they
are about are live, so 71, 72, 77 to 81 and 83 to 85 start now; 73 to 76 start once the streams
`guide` and `screen` are merged, because they change the same files.

- [x] 71. Landing demo card: the 4th tab shows ScaleX's own solution (today it is the 3rd again, a bit changed), the 5th only needs Approve
- [x] 72. The same words never shown twice next to each other ("Grow" above the left menu, and elsewhere)
- [x] 73. The strip of known facts in the interview: each in a small box, pressing it opens its question with the answer in it, to change
- [x] 74. Q5.2 (costs that go up with sales) has no "Nothing": add it, there and on every list question where none is a real answer; clearer questions and choices
- [x] 75. Q8.2b ("If you had one sentence to tell someone why to choose you") is too situational: ask it plainly, only where it matters, or not at all
- [x] 76. The pause card's sentence ("Everything so far is kept in your account…") on one line where there is room
- [x] 77. A Connect button in the bell, between the platform's name and the X
- [x] 78. "Orders older than 60 days" out of the Shopify row
- [x] 79. "Send a test" becomes "Send a test notification"
- [x] 80. The hours without notifications (21:00 and 08:00) can be set
- [x] 81. "Email me a warning when:" with the list straight under it; "You get one when:" goes
- [x] 82. SMS instead of WhatsApp? Costs looked up (below). The owner, 26 December: "Keep WhatsApp". No SMS
- [x] 83. Partner console above Plan and billing in the left menu
- [x] 84. No "Don't remind me" on the fact sheet
- [x] 85. The "not sure" answers listed on the fact sheet, between "Connect what you use" and "Everything Lex knows"

82, read on Twilio's own pages on 26 December 2026: an SMS to Hungary is $0.091 a part, to Germany
$0.112, to the US $0.0083 plus a carrier fee of about half a cent. A part is 160 characters, but only 70
(67 in a longer text) once it holds a letter outside the basic set, as Hungarian ő and ű are. A sender
name is free, but Hungarian networks replace it with a number. WhatsApp is $0.005 to Twilio plus Meta's
fee, from $0.0034; Meta's own price for Hungary was not on the page. Phone notifications cost nothing.

## New after 26 December 15:23 (read 27 December)

- [x] 86. The left menu: the business's own menu always first on the left; a page's own groups ("Bring in customers", "Keep customers") in a second column beside it, towards the middle. This is the grouping 13 and 24 waited for
- [x] 87. No "4 more" / "6 more" in the menu: every item is always shown
- [x] 88. Decisions becomes the page for everything that needs doing: what is still to answer, the decisions, the connections still to make, and what is already known
- [x] 89. The website check's results stay after "Change some words" and coming back; the tiles never say "Not checked yet" above a result
- [x] 90. Stronger colours on "Fix first", "Worth fixing", "Small"
- [x] 91. Connecting Shopify: `read_all_orders` isn't in Shopify's list, so never ask for it; connecting made short and clear, and a refusal says what to do
- [x] 92. Connected platforms: Instagram, Facebook and TikTok can be connected from the page itself; "connected", never "plugged in" or "patch panel"
- [x] 93. "No Facebook Page or professional Instagram account yet?": one short sentence, not a block
- [x] 94. Grow: "Bring in more customers."; "Every tool here drafts the work for you. You just need to approve."
- [x] 95. Clear, common words, and nothing on a screen that doesn't need to be there
- [x] 96. To allow something the person types "allow", not "allow instagram posting", with much shorter text: on every platform
- [x] 97. The owner can give Lex their own name (Settings, "Your assistant's name"). Every sentence on the business's own screens says it, in all seven languages, and Lex answers to it. One name per business, an owner's to change; emptied, it is Lex again. The public pages, stored records and other businesses still say Lex (`lib/assistant/name.ts`)

## The professional clean-up (27 December 2026, the owner)

- [x] 98. Every screen compared with 26 written criteria (`specs/screen-criteria-v1.md`: words, actions,
      layout, function) and fixed: paragraphs moved behind one press, titles that say the answer, one size
      for each kind of button, five text sizes, figures in the same type as the rest, no words in capitals,
      "Try again" where a screen can't load, and the emergency stop in the top bar on every page. Nothing
      was removed that says a cost, a limit, a consent or what can't be undone

From the message of 27 December, 15:18:

- [x] 99. Room above the card on Report before there is a report. Any page that opens with a card
      and no heading now gets the same 22 px as the others (`app/sheet.css`); 34 screens measured as a
      new business, and Report was the only one without it.

From the messages of 27 December, 15:23 to 15:35 (and the thread under "most of em should be live"):

- [x] 100. A field on every choice question where the owner types their own answer ("it's free" on
      "Who pays for shipping?"). Words that mean an option pick it; words no option fits are kept as
      they are. A question that decides what is asked next takes only its own options
      (`lib/intake/closed-lists.ts`), and a question answered with files has no field, on purpose
- [x] 101. "Lex, check it yourself" beside "Not sure": Lex looks in the connected accounts, the facts
      on record and the website, shows what it found and where, and records it only after a yes. A yes
      can be opened again and changed (`lib/intake/look-up/`)
- [x] 102. "Not sure" five times on one question takes it off the open questions: Lex looks for the
      answer, and asks again in other words only if it finds none. Details of one row (a product's
      cost) only leave the list
- [x] 103. "Give more access" beside the connected platforms: only the connected accounts whose access
      can be raised, each with one button to its own permission (`components/connections/RaiseCard.tsx`)
- [x] 104. Every box of the interview's strip opens when pressed. Before, a measured, looked-up or
      worked-out fact and a file question looked the same and did nothing, and while one box was open
      the others were off. An answer opens to change, files open their question, the rest opens to read
      (`components/intake/FactCard.tsx`)
- [x] 105. The strip's scroll bar is lower, halfway between the boxes and the foot of the strip

## New after 27 December 15:35 (read 27 December, 18:28)

- [ ] 106. Instagram's own window still says "SYB-IG": that is the app's name in Meta's developer
      dashboard, so the owner changes it there. No code
- [x] 107. Step-by-step pictures of what to press when connecting (their users: gym owners). The
      walkthroughs of TASKS-MARKETING G-1 to G-6 in the worktree SYB-tedi-plan
- [ ] 108. Connecting Instagram for posting stops on Instagram's page "Insufficient De…" (cut off in
      the picture; read as "Insufficient Developer Role", not confirmed). If so, the Instagram account
      has to be added as a tester of the app and accept, or the app has to pass Meta's review
- [x] 109. Lex answers in one or two short sentences, with "Longer version" beside "Do it with Lex"
      that sends those words as the owner's message (`lib/chat/longer.ts`)
- [x] 110. Setting up the account asks for Lex's name and how he should work and talk. The name exists
      in Settings (97); the step in the set-up and the way of talking are not built
- [ ] 111. Their idea ("maybe"): show ScaleX as many agents with one head agent, Lex, who reports
- [x] 112. Lex's box ran over the line under the top bar.
- [x] 113. The box opened last lies on top: notifications over Lex.
- [x] 114. Lex's box slides away when closed.

## New from #tedi, #tasks, #dev-team and the forums (read 28 December 2026)

Listed to the owner on 28 December; none starts before they say which.

- [ ] 115. The connection guides show real screenshots, not drawings; "Done" moves to the next, back and forth
      (the step-by-step view is built, with thirteen real pictures in `public/connect-guide`). Left: the key and
      permission pages of Stripe, Shopify, Meta and Google, which need somebody signed in there; until then those steps are told
      in words (141), and `docs/CONNECT-GUIDE-PICTURES.md` lists every picture still to take
- [x] 116. "Set up the store-changes app in Shopify" is always open until the permission is given; closed, it stays
      so for that visit
- [x] 117. When Shopify's store-changes connection is refused, say what to do, not a list of permission codes
      (`components/connections/refusal-cases.ts`: the reading app's details, a permission missing, one too many); the same
      for every other connection; the names stand behind "Details"
- [x] 118. The green "connected" slowly grows and shrinks (still for people who turned motion off)
- [ ] 119. TikTok can be connected. Cause: `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` are not on the server; the
      code is complete and the row says what to do until then. Left: TikTok's app, its review and its audit, by the owner
      (steps in `docs/DEPLOY.md`)
- [ ] 120. Lex connects accounts for the owner by using a browser while they watch
      (instead: one button, and the owner says yes on the platform's own page, so no password passes through ScaleX;
      `specs/one-button-connect-v1.md`, `specs/google-one-button-v1.md`). WooCommerce works now. Left: registering
      the apps at Google, Square, Stripe and Shopify, by the owner; until then the key and its steps stay
- [x] 121. ScaleX finds the business's Instagram, Facebook and TikTok itself and asks "is this you?"
      (`specs/own-pages-v1.md`, `lib/own-pages`). Not tried on a real business's pages yet
- [x] 122. Content funnels for a business, videos and account activity at the top
      (the funnel on the marketing plan, `lib/marketing/funnel.ts`)
- [x] 123. The best account settings for reach on each platform, checked on the business's accounts
      (`specs/account-settings-v1.md`, `lib/social-settings`; the card is on /content). Not tried on a live account yet
- [x] 124. A field for how the owner wants their social media and videos to look
      ("Your style" on /content, `lib/style`: used only once the owner confirms it, below the rules, above our defaults)
- [x] 125. A "CRM agent": "People to write to today" on /customers, worked out every morning
      (`lib/crm/today*.ts`, `lib/crm/rhythm.ts`, `lib/crm/rest.ts`). Not tried on a real send yet
- [x] 126. The owner sees Lex go to the page and make the change, and confirms before anything is sent (lib/assistant/show.ts, showing.ts, components/chat/LexShow.tsx, app/lex-show.css; tested in memory, not yet tried in a browser or on a database)
- [x] 127. "A row with no name" says what is missing and what to fill in
      (`lib/intake/unnamed-row.ts`, `components/profile/FactSheet.tsx`: what it is, which one, its name asked first; walked in English, Hungarian and German, and the money file names rows the same way). Not tried in a browser or on a database yet
- [x] 128. The middle mouse button opens anything that leads to a page in a new tab
      (`lib/nav/new-tab.ts`, `components/ui/InPlaceLink.tsx`; `lib/nav/new-tab.test.ts` reads every screen; Lex's face, the interview, "Show me" and the fact sheet's charts are links too). Not tried in a browser yet
- [x] 129. Downloads as Excel or PDF with the ScaleX brand, not .csv (`lib/download`, `components/download/DownloadButtons.tsx`, one `*-download.ts` each for money facts, history, stock, cash flow, statement and purchase orders). The fact sheet's two are shown to a signed-in owner only, as the route is; every money figure has a short name in seven languages, and costs nobody listed read "None counted", never 0. The Excel files opened in the real Excel with no repair notice before the last wording changes, every cell the same after them, and the PDFs were looked at page by page. Not tried in a browser, against the database, or in LibreOffice, Numbers or Google Sheets; Chinese letters in a PDF come from the reader's own computer
- [x] 130. "Started trading" in plainer words
      (`specs/field-names-en.json`: "when the business started", and 23 more names; the Hungarian, Spanish and Russian questions need `npm run db:seed` to show)
- [ ] 131. A watching period of 2 weeks too (the project's rule says 4 to 8: the owner's yes is needed)
- [x] 132. Landing page: "See how it works" glides instead of jumping
- [x] 133. Landing page: "Leaking" fades to "Paused"
- [x] 134. An animation when the language changes (`components/locale/words-fade.ts`; the landing page and every page with
      the switch)
- [x] 135. Landing page: what happens if a business is too big
- [ ] 136. A phone app in the app stores: not started. ScaleX can be put on the home screen today, and Settings now
      says how ("ScaleX as an app", `components/watch/InstallCard.tsx`)
- [x] 137. A button to ask for a custom feature and its price ("Missing something?" at the foot of Grow;
      the team answers on /ops with a price, an owner says yes or no there, and a yes charges nothing;
      `lib/requests/service.ts`)
- [ ] 138. A short list of the features on hold

## New from #tedi, 28 December 2026, 17:06 to 17:13

- [x] 139. A question: which platforms the owner wants to market on (getting ready to launch), or uses now for ads and
      videos (already running). One question, and none that an earlier answer already settles
      (`specs/question-bank-v1.json` 1.15.0: 8.1e1 before the opening, 8.1e2 once running, one field, never both.
      The marketing plan uses it where nothing else picks a channel). Not tried in a browser or against a database yet
- [x] 140. "Connect your data" lists those platforms and every other one named in the answers (Shopify, for example), and
      says "Done" only when all of them are connected. One that can't be connected yet doesn't count, and the owner can
      say "I don't need this one", or it could never be done
      (`lib/connectors/wanted.ts`, listed on `/start` by `components/start/WantedList.tsx`). Not tried in a browser,
      against a database or with a real account yet
- [x] 141. The guides show real screenshots, never a drawing, and say how to tell that this is the right page
      (`components/connections/guide/Walk.tsx`, `guide-data.ts`: the drawings and their code are gone; a step with no
      picture yet says "Am I on the right page?" and "Where is it?", in seven languages). Left: the pictures themselves,
      69 lines in `docs/CONNECT-GUIDE-PICTURES.md` (Shopify is done), made with `scripts/connect-guide-picture.py` (115). Not tried: in
      a browser or on a phone. Where a button's place on the page isn't known, the step says only what it reads
- [x] 142. The page "What I may change" goes: everything about a platform stands with that platform. The separate
      permission to change things stays
      (`components/connections/rows.ts`, `ConnectionsScreen.tsx`: one list, each platform once, "Let ScaleX make
      changes" in its row, its own consent and typed word unchanged; old links open the right row; "From your
      answers" first, for 140). Looked at at 1440 and 375; not tried with a real account yet
- [x] 143. The four figures at the top of the fact sheet are bold again (`app/factsheet.css`), as they were before 98
- [ ] 144. Instagram and Facebook without a developer account (the owner, 28 December: "I need a way around this meta
      stuff. It needs a developer stuff and I don't really have that right now. The test will be pointless if I didn't
      see ScaleX run the Instagram and Facebook: create the videos, post them there, manage it."). A posting service
      that says it already holds Meta's permissions, by an ordinary sign-in (`specs/posting-service-v1.md`)
  - [x] The server side: one fenced client (`lib/posting-service/client.ts`), a sign-in and a permission per platform
        (`lib/execution/posting-service-login.ts`), posting through the existing engine
        (`lib/execution/providers/posting-service.ts`), the link, the daily figures, taking a Page's post down, and
        disconnect. The business's own Meta or Instagram sign-in comes first
  - [x] The screens: "Connect Instagram" and "Connect Facebook Page" in their own rows on "Connected platforms", the
        consent asked before, "connected as @name" after, what to do when a sign-in stops, the guide's steps, and the
        business's own sign-in under "Connect without Zernio" (`components/connections/PostingServiceSection.tsx`). A
        post that waits for an account leads to its row. Looked at with made-up answers, 375 and 1440
  - [x] The key `ZERNIO_API_KEY` in Vercel, and only marked test stores see any of it (`postingServiceOpenFor`) until
        the privacy page names Zernio and `POSTING_SERVICE_OPEN_TO=everyone` is set
  - [ ] A first real sign-in and post. Tested so far with a stand-in for the service, never the service itself

Asked in the channels on 28 and 29 December. Ticked when done:

- [x] 145. Show clearly when a platform already has all the access it can have
      (`accessOf` in `components/connections/rows.ts`: "Highest access given" where the link "Give more access" would
      stand; the link is there while anything can still be given. Since 159 there is one such line and one such link)
- [x] 146. The "Connected" movement: smoother, and growing from the middle
      (`app/connections.css`. The old one was rounded to the pixel grid: it stood still for a few frames, and at a phone's
      or a 125% screen's sharpness one frame jumped. Measured frame by frame in Chrome, the jump is gone and the stops nearly so.
      Not seen on a real laptop or phone yet)
- [x] 147. The Instagram guide asks first whether they have a professional account; pictures say what to click; a video
      can be stopped. "Yes" starts at the sign-in, "No" at the switch (free, can be undone, Business or Creator), "I'm not
      sure" says where to look; the count and "Show me step" follow the answer, which is kept for the visit
  - The guides hold no video or moving picture, so there was nothing to stop; tests now keep it so. Instagram's one real
    picture has its ring on "Log in"; its other steps are said in words until pictures are taken
- [x] 148. A campaign email says "Nothing is sent without your approval." Only campaign email says it, in all seven
      languages; every platform that also posts or changes things keeps the longer sentence
- [x] 149. No blue line at the top of the search window
      (`app/ui.css`. While the field has the keyboard, its line and its glass are in ink. Tab
      stays inside the window, `components/ui/overlay.ts`. Looked at at 1440 and 375)
- [x] 150. "Stop everything" asks once before stopping, and continuing takes one press
      (`components/execution/EmergencyStop.tsx`, `stop-model.ts`: the same button asks and answers, and says so when
      nothing was stopped. "Stop everything" typed to Lex stops at once; "start everything again" works there too)
- [x] 151. Settings: "Modules" under "Weekly summary". Two stacks side by side fill the page; on a narrow screen the
      modules come last, after the weekly summary
- [x] 152. The interview keeps a typed answer: the delivery cost question turned one into "business pays". On every
      choice question, in the form, in a table's row and with Lex, a choice that seems to say the same is now only
      offered ("Do you mean “Business pays”?"). Next saves what they typed, and that is what comes back.
      Where the choice decides the next questions, Next first asks which of the two it is
- [x] 153. The supplier question also takes one free answer: one box first ("Write it your own way"), the list one press
      away, on the form and with Lex. The words are kept exactly as written; names in them are offered to tick, never
      added by themselves. It is a setting of the question in the bank (`in_words`), on for suppliers only
- [x] 154. "Which of your products do you most want to grow?" takes "all of them"
      (a choice of its own, or typed in any of the seven languages, on every question about their own products or
      channels. A typo or part of a name leads to that product; other words are kept as said. `lib/intake/own-things.ts`)
- [ ] 155. Uploads in the interview: built (49), waits for the private file store in Vercel
- [ ] 156. Suggest and make short animated story videos, like the reel they sent
- [ ] 157. What ScaleX reached for other businesses on the landing page: waits for real results
- [ ] 158. The connection guides show the platform's real screens, or nothing in their place (the owner, 29 December: a
      box of text there "looks like AI slop"). The box is gone from every guide: a step with no picture is one short
      instruction and its buttons. Still to take, from a signed-in account: Instagram's own screens

Asked in the channels from 29 to 31 December. The connections come first (#dev-team, 31 December):

- [x] 159. Connections, finished: the same words and the same icon everywhere, and every problem found in a full check
      of all platforms put right
  - One line of access: "Highest access given" with one check mark, or the link "Give more access"
  - One answer on where a platform stands (`lib/connectors/standing.ts`), used by Connected platforms, the menu, the
    bell, Home, Getting started and Lex. "Needs fixing" is decided in one place (`lib/connectors/needs-fixing.ts`)
  - Shops: Shopify counts as connected only after one real read of orders; a source that stopped has "Try again";
    a permission given at the platform is seen by the next "Read now"
  - Google Ads, TikTok Ads, Google Business Profile and Instagram sign in again in the row; the first read starts
    by itself; "Not available yet" where ScaleX itself still waits for a platform's approval
  - Instagram and the Facebook Page through the posting service: an unused sign-in there is removed; posts that wait
    are put back when the way they go out changes; an ad runs as the Page once one post has gone out on it
  - Tested with stand-ins for every platform. Not yet with a real account
- [x] 160. The marketing side knows what is going on in the market, and much more about marketing
  - "What's moving now" on Studio (`lib/research/market.ts`, `specs/market-read-v1.md`): what rises and what fades in
    the business's trade and country, each with its sources and date. Read every Monday or on a press, at most €1 a
    day in all. It never reads TikTok, Instagram or Facebook by machine
  - Marketing knowledge (`specs/marketing-knowledge-v1.json`, `lib/marketing/knowledge.ts`): over 100 rules from
    studies, the platforms and practitioners, each with its source. The ones that fit go into a video brief, a post,
    a campaign email and Lex's marketing answers
  - A brief also gets today's date, the busy days ahead, what competitors changed and what is moving; what fades is
    kept out
  - Tried on a real shop on 31 December 2026: "online shop" found nothing, so a shop is looked up by what it sells, and
    it found four, two of them about its products. Its video ideas ran out of room three times, as the model's thinking
    counts in the limit: every part that writes now says how hard to think and has room for it
  - The first ideas that came through used nothing of what was moving, and one showed a glue strip no fact mentions. The
    instructions were rewritten and tried in three rounds on the same facts, judged without saying which was which: one
    idea now takes its form from the market, and ScaleX is told that no two may share a joke and that nothing of the
    product may be made up
  - 1 January 2027: "Use this" builds the next video ideas on that item. Before, it filled the trend form, which needs
    a first day that most pages don't give
- [x] #tedi, 1 January 2027, two small ones on /ops
  - Done: the team's own test shops are marked as test stores (seen on both shops' own pages)
  - `INTERVIEWER_MODE=llm` was set in production on 1 January 2027 on the owner's yes, and takes effect with the first
    deploy after it. Seen working in production the same day: the first pick cost EUR 0.034, the next EUR 0.004, each under 2 seconds. The code is ready for it: a failed or slow model call can't stop an interview, a question opened
    by its link doesn't pay for a new pick on each reload, and picks are capped for each business and for everyone
    (`interviewersPick`, `lib/intake/service.ts`)
- [x] 161. What ScaleX works from, in a few plain sentences: written for them to post

## The testers' list of 30 December (read 31 December 2026)

What was wrong, the words and the layout first. Ticked when done:

- [x] 162. A report being written goes on when its page is left: a line from 0 to 100 on the page, in the bell and in
      History, and a second one can't start beside it (`report_runs`, migration 0148, `lib/report/runs.ts`). The percent
      comes from the step it is on and the time in it. Simulations are worked out at once and stored nowhere, so there is
      nothing of theirs to follow
- [x] 163. "Connected platforms": the ones that need something first, then the connected ones, the ones with more access
      on top, then the ones to connect; no button looks pressed when nobody is on it
- [x] 164. "Test an idea" picks nothing before the owner does
- [x] 165. A post goal can be changed and taken off the list; what it said stays in the record (`removeGoal`)
- [x] 166. A sign-in page that refuses a program is not a broken link
- [x] 167. A thing they sell that costs 0 is asked about once, in the interview and on Home, instead of showing every
      sale as pure profit (`product_costs_nothing`, `lib/validation/rules.ts`). A service may cost nothing
- [x] 168. The same shot list isn't suggested twice while one waits; "fewer than one sale" is said as a share
- [x] 169. Words: no megabytes or milliseconds, "customers who stopped buying", "Price simulations", "Post goals",
      "Next one", a kind of product instead of product names pasted together on Home
- [x] 170. The bell names each waiting decision by its own sentence
- [x] 171. Findings: the facts under one stay closed until pressed; findings that say the same are one; the website's
      weight, speed and freezing are one finding and the broken link stands first
- [x] 172. Layout: less room above Home's title, "Describe it" beside its sentence, a lower strip in the interview,
      "Decide several together" is gone, and the "not sure" button goes once they have been through those questions
- [x] 173. Under each finding: ready-made ways to solve it, a field for their own words, and one or two more questions
      that lead to one press; a closed field for facts they remember; "Change" on each fact; the recommendations decided
      at their finding (2027-01-01: `lib/solutions/`, `components/report/Solve.tsx`, migration 0149; starting a plan
      posts nothing and spends nothing, each step asks for its own yes)
- [x] 174. A button anywhere to drop an idea or a fact quickly, most of all on a phone (2027-01-01: "Tell ScaleX
      something" above Lex's face, `components/notes/`, `lib/notes/`; each can be changed or taken back)
- [x] 175. The owner teaches ScaleX how they work ("first ten to twenty free videos, then ads on the best few"), and the
      interview's next question follows from the answers so far (2027-01-01: "How I do things" reaches every plan, post
      and report; the next question is picked from the answers where `INTERVIEWER_MODE=llm` is set)
- [x] 176. The website check shows a picture of the buttons it means (2027-01-01: cut out of Google's own answer,
      `lib/site/audit/pictures.ts`; not seen on a live answer yet)
- [ ] 177. The website check opens the cart and the checkout: NOT YET (Samuel, 2027-01-01: "dont build the cart part
      yet"). Rule 30 says the check never acts like a buyer, so it waits for a yes
- [x] 178. The bell as a small History, and in History what needs them one by one (2027-01-01: `lib/trust/latest.ts`,
      `components/trust/NeedsNow.tsx`)
- [x] 179. Simulations say what to do first, the numbers behind a press, and look for the most profit (2027-01-01:
      `lib/simulate/first.ts`; no advice where the gain is under 2 % or a cost is missing)
- [x] 180. On a phone the stop no longer sits against the edge of the screen, and the business's name stays beside it
      (seen while drawing the screens, 2027-01-01; `components/nav/useBarFit.ts`)
- [x] 181. The discount code on a plan too, not only on the report (2027-01-01; `lib/billing/subscribe.ts`, D111).
      Three things in its way went with it: the plan's payment page named its ways to pay, which Stripe refuses since
      September 2026; the paid diagnosis never came off the first month ("eur" against "EUR"); and a plan only
      companies can have said "try again" instead of why. Opened on Stripe's real test page the same day: the code field
      is there. Left without paying, "Plan and billing" showed the plan as chosen; now it says there is none
      (`liveSubscriptionOf`). Still to try there: paying a plan with a code

## Connecting Instagram, Facebook and TikTok as any new user (1 January 2027)

A teammate tried ScaleX by hand like a new user and could not connect any of the three. Ticked when done:

- [ ] 182. Instagram, Facebook and TikTok connect through the same posting service (144), for every business
  - [ ] TikTok through the service, beside Instagram and Facebook: the same sign-in, permission, posting, figures and
        disconnect. A business's own TikTok sign-in comes first
  - [ ] Before the yes to a TikTok post, on every card and from Lex: its settings with "Change this", the video and words
        one press away, and TikTok's music terms. The yes counts only for what was shown, and Lex
        never gives it on the words alone, also with "Show me before anything is sent" off. Seen in photos of the test build, Home and Decisions
  - [ ] Closed to a business: the button says why, and the rows that aren't connected hold the business's own sign-in
  - [x] The privacy page names Zernio, what it gets and how to end it, in seven languages (`app/privacy/page.tsx`)
  - [ ] A business that signed up a moment ago can open each sign-in: no interview, report or plan needed
        (`app/api/connections/posting-service/new-business.test.ts`)
  - [ ] /ops says whether it is open to test stores or to everyone, and that a third account needs a card at Zernio
  - [ ] The card is in at Zernio (the owner)
  - [x] `POSTING_SERVICE_OPEN_TO=everyone` in production: set on 1 January 2027 on the owner's yes, in force from this
        release
  - [ ] Seen live: a new account that isn't a test store connects each of the three
  - [ ] Seen live: one approved post goes out on each, and its figures come back. Only a stand-in for the service so far
  - [ ] An approved post that won't go out says why, before and after the yes: the first month and its last day, a sole
        trader, the plan, no decision on how Lex works, the watch, or posting switched off (`lib/execution/outlook.ts`
        asks the engine's own questions; no rule changed). After its time it says it was a practice run, not that it was
        late. The connection's row says the same
        instead of "posts you approve go out by themselves", and so does Lex after a yes given there. In seven languages; seen in English photos of the test build
- [x] 193. Pages open with only the words they use (owner, 2027-01-01: "Yes, fix them"). Live since 1 January 2027. The
      front page is 26 KB in place of 246 KB, and the first visit's code went from about 613 KB to 396 KB. Each folder's
      words stand in `lib/i18n/page-words.json`, made by `npm run words:pages` and checked in every build. On the
      owner's own slow line Home finished loading in about 5 seconds on a first visit, and about 20 seconds before. Not
      measured on a phone. The currency follows the country, and long words don't break in tiles

## Their own words count everywhere (1 January 2027)

An answer typed in one's own words was kept, and then most of the app read it as "other" and did nothing with it. One
record holds the words; what they come closest to is kept beside them as a guess the owner can confirm, change or
remove (data-model §3.4). Built in this order; ticked when seen working:

- [ ] 183. The core: one reader (`lib/core/own-words.ts`), bank 1.17.0, one function after every write of a choice
      (`lib/intake/nearest.ts`), the nearest from the reading that is made anyway, "Closest on the list" under the words
      on the record, on the fact sheet and right after answering, how often read by plain code (`lib/core/interval.ts`).
      Built and tested; the new reading has not been tried on a live model (48 cases in
      `lib/parser/read-option-cases.ts` are waiting for one)
- [ ] 184. Readers of the kind of business, its legal form, stage and what it sells use `wordsFor` and `kindFor`. First:
      the ad rules check, which read the words from the old `*_other` records and so saw none for a new answer: it reads both now
      (`WORD_KEYS`, `lib/research/ad-rules-check.ts`). A nearest may add caution there and never clears anything
- [ ] 185. Money: a cost's category and how often, restocking and how often customers buy, read with `readInterval`; what
      it refuses is asked about by its reason. Nothing decided on a nearest that isn't confirmed
- [ ] 186. The report and Lex: the words in quotes in every prompt; a figure drawn from a nearest says so; Lex sends the
      nearest with a change it drafts (`payload.nearest`, `lib/assistant/changes.ts`); the report's own list of facts
      leaves the records beside an answer out (`factMap`, `lib/report/service.ts`)
- [ ] 187. Marketing: audience, channels, platforms and goals in own words reach the plan, the posts and the videos
- [ ] 188. Words typed before today have no nearest: read once, capped, or left until the owner opens the answer. To
      decide with the owner, since each costs a model call

- [x] Live on 2 January 2027 (183 to 187). Still open: a reading by the live model, and 188. Found on the live fact sheet
      the same day: "Hard limits: other, other, other" for limits in the owner's own words; the row shows the words now
      (`limitWords`, `lib/profile/factsheet.ts`)

## Once connected, ScaleX reads everything and looks after the account (1 January 2027)

The owner: once a user gives the permission, ScaleX "should be able to read everything, like maintain everything".
Ticked when built and tested against a stand-in for the posting service; what only a real account can show stands apart:

- [ ] 189. Reading: the account, every past post and its figures
  - [x] On Instagram and Facebook the sign-in asks for posts, figures, comments and messages, never ads. TikTok stays at posts
        and figures until an EU account on a test store has given more. What was really given is read from the
        posting service every day and kept (`social_accounts`, migration 0150)
  - [x] Right after connecting, and every day in a run of its own: followers, reach or views, and posts up to a year back
        (`lib/social/account-read.ts`)
  - [x] Posts made by hand stand apart (`own_posts`) and never count as ScaleX's work
  - [x] "What worked", the plan, the brief, the lessons and Lex use them, and say they are the owner's own
  - [x] The service's list of calls is fixed in one file and held by its test: nothing for ads, billing or webhooks,
        and each call held to one business's account
  - [ ] Seen live: a real account's old posts and followers are there within minutes of connecting
- [ ] 190. Comments and messages in the Messages screen
  - [x] They come in by webhook, signed, and by an hourly check of its own behind it (`.github/workflows/social-sweep.yml`).
        One thread each, with the platform and post named, and the writer's name at each message
  - [x] ScaleX drafts when asked, and sends only on the yes, through the engine (`service_inbox`), once and never twice, and
        not when the owner has already answered in the app. A comment can be hidden and shown again the same way
  - [x] What someone writes never approves, changes or sends anything (tests with such words)
  - [x] When the time to answer is over, or the platform refuses, it says so and links to the app
  - [x] Erasing a person removes what they wrote here, also in threads others wrote in, and their messages at the posting service
  - [ ] The webhook, its secret (`ZERNIO_WEBHOOK_SECRET`) and the key's permissions are in at Zernio (the owner)
  - [ ] Do answers the owner approves go out in a new business's first 30 days? They wait like posts until this is answered
        (`ANSWER_HOLDS`; the owner)
  - [ ] How long comments and messages are kept, and whether ScaleX also keeps a Facebook Page's own details right (the owner)
  - [ ] Seen live: a real comment and a real message on each platform are answered from ScaleX
- [ ] 191. What the owner sees about it
  - [x] Each row says what ScaleX reads and does. "Highest access given" only when all of it was given; otherwise "Give
        more access", which works while connected
  - [x] The limits stand where they matter: deleting, 24 and 48 hours, TikTok comments and messages
  - [x] The privacy page says what Zernio then gets
  - [x] /ops shows the webhook, the last event, the last check and what the service will cost
  - [x] A business that posts through its own Instagram, Facebook or TikTok sign-in is offered more access too, where
        Zernio is open to it and would give more. One sign-in changes over: the old one works until the new one has
        succeeded on the same account, then ends, with both on the decision log. Approved posts that wait go out once
        through the new one (`lib/execution/own-sign-in-switch.ts`). Not yet tried with a real account
  - [ ] Seen live on the connections page and in Messages

- [ ] 192. The clip editor: a real editing workspace for a business's own clips, which Lex works too (owner, 2027-01-01)
  - [x] A finished video carries nothing private from the phone's file: no place, phone, owner, filming time, clock
        track or chapter names. Uploads open only as MP4 or MOV, from our own disk (`lib/content/edit.ts`,
        `lib/content/footage.ts`). Tested on made clips tagged as Android and iPhone tag theirs, not on a real phone's clip
  - [ ] The workspace, Lex's editing and videos ScaleX makes by itself: 194 to 197
- [ ] 194. The ground under the editor: projects, uploads straight to the file store, small copies, saving, versions
  - [x] Projects, files and saved versions in tables of their own (`0151_clip_editor.sql`, `lib/clips`); every route finds
        a project by its business first, and a viewer can look only
  - [x] Clips go up in parts of 32 MB, two at a time, go on after a dropped line, and are checked on the server before use
  - [x] New clips stop at 70% of the month's free room for uploads and downloads, said in a plain sentence, and /ops shows it
  - [x] Seen live with the real file store (2 January 2027)
  - [x] A video's label says only what ScaleX knows. It said "No AI-generated imagery" of every edited video, also of one made
        from AI clips. Now: "Edited with AI assistance.", and "Some of it was made by AI." when a clip carries the makers' mark
        or the person says so (a clip's menu in the editor, a tick beside "Cut it" on the posts page)
- [ ] 195. The editor itself (`/studio/editor/<id>`), as the owner approved it on 2 January 2027
  - [x] Clips, sounds, words, captions, shapes, effects, transitions and looks; a timeline with tracks and graphs; colour
        with scopes; a mixer; 29 ready export settings; "Use in ScaleX" makes a draft post
  - [x] English and Hungarian
  - [x] Work is kept when a page is reloaded during an upload, in a second tab, when another device saved meanwhile, and
        without a connection
  - [x] Every tool has a test that it does what its name says (`lib/clip-editor/tools.test.ts`)
  - [x] Seen live: clips and music uploaded, edited and exported for Instagram (2 January 2027)
  - [ ] Seen live: the finished video used in a post
  - [ ] Tried on a real iPhone and a real Android phone: keyboard, memory, sound and picture in Safari
  - [ ] Later: preview and file differ slightly in four blend modes (pin light, vivid light, colour dodge, subtract)
- [ ] 196. Lex edits with the same commands as a person, each request shown and undone alone. Built and checked, off until
      `CLIP_LEX=on`; goes live with its sentence on the privacy page
- [ ] 197. ScaleX makes a video by itself from the clips, and its owner can open it in the editor

- [ ] 198. A content plan covers every account where the business posts, and its card lists the posts. Built and tested;
      not yet seen on the live site
  - **Where a post goes when the business posts there but doesn't sell there.** A planned piece names its place by an id.
    A sales channel keeps its own id. An account that is no sales channel gets the id `account:<platform>`
    (`account:instagram`), which names the platform by itself. It has no row in `channels` and needs no migration
  - **Why.** A row in `channels` would have said the business sells there, and the report, the simulator, the
    concentration of sales and the questions about channels all count those rows. A second field beside the channel would
    have been a second truth that every reader has to know of. The id is read in one place (`readChannels`,
    `lib/content/channel-kind.ts`), plans made before this keep working, and a piece still knows its platform after the
    account is disconnected
  - **Which accounts** (`lib/content/places.ts`): connected for posting, by either sign-in, first; then those named as
    marketing platforms. One platform is planned once. Left out: one the owner ruled out, also in everyday words in a
    note ("please don't post on TikTok"), one under a hard limit, and one marked as not needed that isn't connected.
    Messages on a platform are no page there, so its page still counts
  - **How many.** A connected account has its full pace. The platforms only named share one account's pace between them,
    however many they are, so the filming stays what one person can do
  - **Under an approved marketing plan** the calendar holds as many pieces as that plan says and never more: its pace
    comes from the hours they have. A connected account the plan couldn't choose gets a piece a week out of those, never
    more than half in all; a platform only named gets none. The card says both
  - **One channel named for two platforms** ("Insta and Facebook") is told apart once one of the two is connected. The
    simulator and the marketing plan know it as one channel, so its pace goes to the connected account
  - The simulator reads sales channels only, and a calendar proposed from it holds the posts it counted
  - The page promises two weeks, as the plan does. The card lists each post with its day, place, kind and subject, all
    in one look. The notice and a second press lead to the waiting plan. The evidence names the accounts, and the plan's
    own sentences are said in the reader's language, in older plans too
  - Posts made through Instagram's own sign-in: their likes and comments are read every day, which that consent
    allows, and such a post is judged on those alone
  - [ ] Their views and reach: that needs a wider permission from Instagram, and every owner signing in again
  - [ ] Still English on a Hungarian plan's card: the line about last year's busy weeks, and the one about what worked before

## Waiting on them

- The sidebar video of 23 December and an Instagram reel came without words: ask what they show
- Later, by their choice: how payments work, and the exact sidebar grouping
