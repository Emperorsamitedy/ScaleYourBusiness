# TASKS-TEDI: the #tedi list

Everything asked for in the Discord channel #tedi between 22 and 25 December 2026, read top to
bottom with its screenshots. The owner, 2026-12-25: "all those tasks should get completed".
Built in streams of a builder, a separate checker and fixes (more at once since 25 December), each piece
tested and looked at, then live (the owner, 25 December: "Yes, go live"). The owner approved the email samples on 26 December ("ok yes emails approved").

Status: `[ ]` to do, `[~]` being built, `[x]` live and checked.

## Where we are (26 December 2026)

The first nine streams are built. Six more took the last tasks on 26 December. Each has its own branch
and folder in `SYB-worktrees/` (`tedi-<stream>`); a piece is merged when it passes, then goes live.

| Stream      | Tasks                                                         | State         |
| ----------- | ------------------------------------------------------------- | ------------- |
| `emails`    | 66, 67                                                        | done          |
| `facts`     | 57-60                                                         | done          |
| `landing`   | 1-6, 8, 9, 10                                                 | done          |
| `bell`      | 23, 25, 26, 28, 56, 63, 64                                    | done          |
| `answers`   | 41, 43, 44, 45, 47, 48, 53                                    | done          |
| `mailwords` | warnings and weekly summary in the reader's language          | done          |
| `questions` | 36-39 (bank 1.12.0)                                           | done          |
| `settings`  | 19-22, 27, 29-35                                              | being checked |
| `outside`   | 69, 51                                                        | being checked |
| `guide`     | 40: the "i" on every question, in seven languages             | being built   |
| `screen`    | 46, 52, 54, 55: the interview screen and its closing screen   | being built   |
| `leftover`  | 42: the check on the last skipped questions                   | being built   |
| `fill`      | 49, 50: file upload, and products read from the website       | being built   |
| `check`     | 7: a better version of the free check                         | being built   |
| `marketing` | 68: starts from the hook work of 16 December (`_tedi-tools/`) | being built   |

13 and 24 wait for the friend's grouping of the menu. 70 is an answer: `/simulate`.

To know when picking this up:

1. `SYB-worktrees/_tedi-tools/` holds the briefs, the workflow script, the queue (`heavy.sh`), `try.sh`,
   `ci-wait.sh` and the test database's start script (port 5471; `CREATE DATABASE x TEMPLATE mg1`).
2. Merge with care: settings, bell, facts and answers all touch `messages/*.json`. After `mailwords`, run
   `npm run email:samples` again and take the "print in English today" sentence out of `scripts/email-samples.ts`.
3. Migration 0134 is the welcome emails' table. The unmerged `claude/exciting-chatelet-4292e8` also uses 0134.
4. Not started: 7, 40, 42, 46, 49, 50, 52, 54, 55, 68, 70; 13 and 24 wait for the friend's exact grouping.

## Landing page

- [x] 1. The hero says ScaleX also finds ways to bring more money in, not only where it is lost
- [x] 2. "See how it works" stays readable on hover (it turns black)
- [x] 3. The dashboard's green on the landing page
- [x] 4. The scan animation: the box fixes its position first, then the 5 risks load as you scroll; no sticking between 40% and 90%, on any screen
- [x] 5. The demo card's tabs play about 3 s each; every further press on the same tab plays longer (3, 4, 5 s)
- [x] 6. "Nothing happens until you say yes": pressing Approve on the left must not move the text on the right

## Free check (/check)

- [~] 7. A better version of the free check, or something in its place
- [x] 8. A way back from /check to /
- [x] 9. The EN/HU switch stays put; only the left part scrolls
- [x] 10. In Hungarian, amounts also in forints at last midnight's rate, stored once a day, not fetched on each language change

## Sidebar and navigation

- [x] 11. One left sidebar in the exact same position on every page
- [x] 12. Names always visible, never icons alone
- [ ] 13. 4 to 6 items, grouped well; pages stay spacious (they will send the exact grouping)
- [x] 14. No "‹" fold handle
- [x] 15. No scrollbar arrows in the sidebar
- [x] 16. Sign out closer to the bottom of the screen
- [x] 17. The business's own name wherever "Your business" is shown
- [x] 18. The number beside Fact sheet counts open questions, not answers
- [~] 19. "Alerts and modules" becomes "Settings", with language, currency and the other settings inside
- [~] 20. "Erase" becomes "Delete", at the very bottom, not constantly in view
- [~] 21. "Firms with access" in plain words; connected platforms grouped into socials and everything else
- [~] 22. No page scrolls through empty space (Firms, How Lex works)
- [x] 23. Space between the top bar and Home's question box
- [ ] 24. Things reachable from more than one place, pages still spacious

## Notifications

- [x] 25. Open questions in the bell, with when each was asked; a count on the closed bell
- [x] 26. Reminders to connect the socials and tools they said they use, on the fact sheet too
- [~] 27. A notification when the week's summary was sent
- [x] 28. A small red light where something is needed (quiet with reduced motion)

## Settings wording

- [~] 29. "Email me the week's summary"
- [~] 30. "Every Monday, next in X days"
- [~] 31. The warning email says what it warns about (money tight, stock running out)
- [~] 32. "Add a phone number to get notifications on WhatsApp as well."
- [~] 33. "When something new waits for your yes, your phone gets a notification. Nothing between 21:00 and 08:00, and at most one a day."
- [~] 34. Short, exact, direct words everywhere
- [~] 35. Language page: no doubled headings; "This business" is the business's name

## The questions

- [x] 36. No question that earlier answers already settle (not selling yet: no "Which one sells the most?"; free shipping; no proof asked for an unknown difference)
- [x] 37. An implied answer is confirmed, not asked ("Money is not coming into the business yet, correct?")
- [x] 38. VAT: "Not registered"; not asked when the business isn't registered
- [x] 39. Exact wording ("Do you ship products to customers?" had four readings; "Could you export that data if needed?")
- [~] 40. An "i" that explains each question in 2 or 3 sentences
- [x] 41. "Not sure" instead of "I don't know"
- [~] 42. When few skipped questions are left, check whether they still matter or were answered elsewhere

## Answering

- [x] 43. Dates as people write them: "today", "dec 23", "december 23", "2026.12.23", "2026 december"
- [x] 44. "free", "zero", "none yet" are zero, on the fill table too
- [x] 45. Typed answers understood by AI where rules can't
- [~] 46. "Leave this out" is kept like Skip and can be changed later
- [x] 47. A way back out of "one more row", keeping the finished rows
- [x] 48. Number keys on all options or on none
- [~] 49. File upload: drag and drop, and a button (Q14.1)
- [~] 50. "Check on my website" fills the product list
- [~] 51. ScaleX researches advertising and industry restrictions itself
- [~] 52. The question stays while the right side scrolls
- [x] 53. "Blended margin" in plain words, the gauge kept
- [~] 54. The finished screen's first button is the next open question
- [~] 55. A clearer name for "Answer what you skipped"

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

- [~] 68. The marketing part high quality and smart
- [~] 69. ScaleX looks at a business's social profiles from the outside (consistent covers, a clean bio)
- [ ] 70. How to start making and testing business plans once the data is in: an answer, /simulate exists

## Waiting on them

- The sidebar video of 23 December and an Instagram reel came without words: ask what they show
- Later, by their choice: how payments work, and the exact sidebar grouping
