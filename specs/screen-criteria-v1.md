# What makes a ScaleX screen professional: the criteria

Asked for by the owner on 2026-12-27: "the buttons or the small text should do the talking", no long
paragraphs, "when I say professional, just don't take it as a generic stuff ... pinpoint them and then
compare those criteria with what we have". Every signed-in and public screen is held to this list.
A screen passes when every line below is true of it at 1440 px and at 375 px.

Sources: Shopify's app design guidelines (content, layout, visual design), Atlassian's message length
guidelines, Elastic's writing guidelines, and the owner's own feedback. "ours" marks a limit we chose.

## A. Words

1. **The page title says the state or the answer, in 9 words or fewer.** One line at 1440 px. (ours)
2. **At most one line of text between the title and the first content**, 90 characters or fewer, and only
   if the page can't be understood without it. No line at all is better. (ours)
3. **No visible block of running text over 2 lines** at 1440 px, 3 at 375 px. Longer goes behind a fold,
   or goes. (Atlassian: 2 lines for guidance, 5 at the very most for a message)
4. **Nothing is said twice.** A sentence that repeats a figure, a label or a button beside it is removed.
5. **Common actions aren't explained.** "Press Send to send it" goes. (Elastic)
6. **Buttons are a verb and a noun, 1 to 3 words, sentence case**: "Add a bill", not "OK", "Click here" or
   a sentence. One action has one name everywhere. (Shopify, Elastic)
7. **Method, sources, legal references and formulas sit behind one fold per card**, named "How this
   works" (one name for it on every screen), closed at first. They stay reachable: rules 2 and 6 of CLAUDE.md.
8. **No internal words or codes**: no rule numbers, no DERIVED / OBSERVED in capitals, no "ledger",
   "station", "provenance", "sync", "payload". Say it as an owner would.
9. **An empty part is one short line and one button.** It says what goes there and gives the next step.
   (Shopify, Atlassian). An empty column or a card with nothing in it isn't drawn.
10. **An error says what happened, then the one thing to do.** No "please", no "oops". (Elastic)

## B. Actions

11. **One filled (primary) button per screen**: the thing most people came to do. Every other button is
    outlined or a plain link. A table row never holds a filled button. (Shopify)
    Exception: Approve and Decline are drawn equal, both outlined, so the screen never pushes a yes
    (the owner's screens, 27 December 2026).
12. **The main action is in the first screenful**, at the top right of the page or of its card.
13. **All buttons of one kind have one height and one corner radius** on every screen: 40 px normal,
    36 px in a row or card head, at least 44 px on a phone. (ours)
14. **A button that can't be used isn't shown, or says why in a few words beside it.**
15. **At most three actions side by side.** More go in a menu. (ours)

## C. Layout

16. **The answer comes first**: the figure, the list or the chart starts within the first 300 px of the
    page's own area at 1440 px. (ours)
17. **At most 5 text sizes on a screen**, from the scale 12, 13, 14, 16, 20, 28, 32 px. Half sizes go. (ours)
18. **Spacing on a 4 px grid; cards in a row share their top and bottom edges.** (Shopify)
19. **No box inside a box, no coloured pill on every row**; one signal per row, in words. (Shopify, the owner)
20. **Figures line up**: right-aligned, tabular, one format. A column of only dashes isn't drawn.
21. **Text isn't laid straight on the dark background in paragraphs.** Content sits in a card. (Shopify)
22. **No half-empty screen beside a wall of text**: a single narrow column is centred or shares the row.
23. **Contrast is at least 4.5:1**; red only for something wrong or stopping. (Shopify)

## D. Function

24. **Every button and link on the screen does what it says**, and says so within a second.
25. **Every screen has its waiting, empty, failed and full state**; a failed one offers "Try again".
26. **What the person did or typed survives** leaving and coming back.

## What is never removed to save space

Consent wording (it may get shorter, never vaguer), what an action will change before it is approved,
the "talking to an AI" line, privacy and removal rights, the price and the guarantee's condition, and
where a figure comes from (one tap away). The typography and colours stay as they are.
