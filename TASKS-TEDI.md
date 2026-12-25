# TASKS-TEDI: the #tedi list

Everything asked for in the Discord channel #tedi between 22 and 25 December 2026, read top to
bottom with its screenshots. The owner, 2026-12-25: "all those tasks should get completed".
Built in streams of a builder, a separate checker and fixes (more at once since 25 December), each piece
tested and looked at, then live (the owner, 25 December: "Yes, go live"); emails wait for approved samples.

Status: `[ ]` to do, `[~]` being built, `[x]` live and checked.

## Where we stopped (25 December 2026, night)

The owner stopped the work for the night. Everything `[~]` is unfinished and unchecked. Each stream's
work is one "WIP" commit on its own branch, on this computer only (not pushed), in `SYB-worktrees/`:

| Branch and folder | Tasks                                                | State                                                              |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------------------------ |
| `tedi-landing`    | 1-6, 8, 9, 10                                        | builder was in its own tests                                       |
| `tedi-questions`  | 36-39                                                | builder was in its own tests                                       |
| `tedi-answers`    | 41, 43, 44, 45, 47, 48, 53                           | builder at work                                                    |
| `tedi-emails`     | 66, 67                                               | built and checked; the checker's 3 small findings were being fixed |
| `tedi-settings`   | 19-22, 27, 29-35                                     | builder at work                                                    |
| `tedi-bell`       | 23, 25, 26, 28, 56, 63, 64                           | builder at work                                                    |
| `tedi-facts`      | 57-60                                                | builder in its own tests                                           |
| `tedi-outside`    | 69, 51                                               | just begun                                                         |
| `tedi-mailwords`  | warnings and weekly summary in the reader's language | nothing written yet                                                |

To go on:

1. `SYB-worktrees/_tedi-tools/` holds the briefs (`briefs/<stream>.json`), the workflow script, the
   queue (`heavy.sh`), `ci-wait.sh` and the test database's start script. Copy them back to the
   scratchpad if a temp cleanup took them. Start the database first (port 5471; `CREATE DATABASE x TEMPLATE mg1`,
   and migrate, if its data is gone).
2. Start each stream again with its brief plus "continue from the WIP commit; read its diff first".
   Emails need only the fix step (`briefs/emails-findings.json`), then the samples go to the owner.
3. Then a separate checker, all tests, a look in the running app, `main`, and the #done message.
   Merge with care: settings, bell, facts and answers all touch `messages/*.json`.
4. Migration 0134 is taken twice: `tedi-emails` and the unmerged `claude/exciting-chatelet-4292e8`.
5. Not started: 7, 40, 42, 46, 49, 50, 52, 54, 55, 68, 70; 13 and 24 wait for the friend's exact grouping.

The split CI (5 minutes, was 10) is on `tedi-list` and goes live with the next piece.

## Landing page

- [~] 1. The hero says ScaleX also finds ways to bring more money in, not only where it is lost
- [~] 2. "See how it works" stays readable on hover (it turns black)
- [~] 3. The dashboard's green on the landing page
- [~] 4. The scan animation: the box fixes its position first, then the 5 risks load as you scroll; no sticking between 40% and 90%, on any screen
- [~] 5. The demo card's tabs play about 3 s each; every further press on the same tab plays longer (3, 4, 5 s)
- [~] 6. "Nothing happens until you say yes": pressing Approve on the left must not move the text on the right

## Free check (/check)

- [ ] 7. A better version of the free check, or something in its place
- [~] 8. A way back from /check to /
- [~] 9. The EN/HU switch stays put; only the left part scrolls
- [~] 10. In Hungarian, amounts also in forints at last midnight's rate, stored once a day, not fetched on each language change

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
- [~] 23. Space between the top bar and Home's question box
- [ ] 24. Things reachable from more than one place, pages still spacious

## Notifications

- [~] 25. Open questions in the bell, with when each was asked; a count on the closed bell
- [~] 26. Reminders to connect the socials and tools they said they use, on the fact sheet too
- [~] 27. A notification when the week's summary was sent
- [~] 28. A small red light where something is needed (quiet with reduced motion)

## Settings wording

- [~] 29. "Email me the week's summary"
- [~] 30. "Every Monday, next in X days"
- [~] 31. The warning email says what it warns about (money tight, stock running out)
- [~] 32. "Add a phone number to get notifications on WhatsApp as well."
- [~] 33. "When something new waits for your yes, your phone gets a notification. Nothing between 21:00 and 08:00, and at most one a day."
- [~] 34. Short, exact, direct words everywhere
- [~] 35. Language page: no doubled headings; "This business" is the business's name

## The questions

- [~] 36. No question that earlier answers already settle (not selling yet: no "Which one sells the most?"; free shipping; no proof asked for an unknown difference)
- [~] 37. An implied answer is confirmed, not asked ("Money is not coming into the business yet, correct?")
- [~] 38. VAT: "Not registered"; not asked when the business isn't registered
- [~] 39. Exact wording ("Do you ship products to customers?" had four readings; "Could you export that data if needed?")
- [ ] 40. An "i" that explains each question in 2 or 3 sentences
- [~] 41. "Not sure" instead of "I don't know"
- [ ] 42. When few skipped questions are left, check whether they still matter or were answered elsewhere

## Answering

- [~] 43. Dates as people write them: "today", "dec 23", "december 23", "2026.12.23", "2026 december"
- [~] 44. "free", "zero", "none yet" are zero, on the fill table too
- [~] 45. Typed answers understood by AI where rules can't
- [ ] 46. "Leave this out" is kept like Skip and can be changed later
- [~] 47. A way back out of "one more row", keeping the finished rows
- [~] 48. Number keys on all options or on none
- [ ] 49. File upload: drag and drop, and a button (Q14.1)
- [ ] 50. "Check on my website" fills the product list
- [~] 51. ScaleX researches advertising and industry restrictions itself
- [ ] 52. The question stays while the right side scrolls
- [~] 53. "Blended margin" in plain words, the gauge kept
- [ ] 54. The finished screen's first button is the next open question
- [ ] 55. A clearer name for "Answer what you skipped"

## Fact sheet and first diagnosis

- [~] 56. When each open question was first asked
- [~] 57. The numbers centred over their labels, and a sixth for open questions
- [~] 58. Answered against still needed, also before starting
- [~] 59. Margin in money or in %
- [~] 60. Clear boxes (a Marketing cost asks "What is it?")
- [x] 61. "Read my profile now" readable on hover
- [x] 62. "Answer more first" reopens the "not sure" questions (a tester was stuck with 32)
- [~] 63. A new business keeps answering until fewer than 10 are open, before the set-up steps
- [~] 64. Finished set-up steps can still be changed
- [x] 65. A 100% discount code before paying, for tests (marked important three times)

## Emails

- [~] 66. A welcome email at sign-up. Samples are confirmed first
- [~] 67. Every email in the dashboard's colours. Samples are confirmed first

## Marketing

- [ ] 68. The marketing part high quality and smart
- [~] 69. ScaleX looks at a business's social profiles from the outside (consistent covers, a clean bio)
- [ ] 70. How to start making and testing business plans once the data is in: an answer, /simulate exists

## Waiting on them

- The sidebar video of 23 December and an Instagram reel came without words: ask what they show
- Later, by their choice: how payments work, and the exact sidebar grouping
