# Recon: reading an operating business's own pages into the interview

Owner, 2026-12-10: "this process of inquiry and answering seems to be such a
drag if the business have an already built business that is operating and
its info could be found online i need scalex to have a recon ability of
pulling those and using them in the inquiry section so build this feature".

## What it does

1. On the interview step of `/start`, a third way in: **Read it from my
   website** (`/intake/recon`). The owner gives their website and as many more of their own public
   links as they have (a listing page, a social profile), up to ten in all.
2. ScaleX reads those pages and a few standard pages on the same site
   (about, contact, shipping, FAQ), with the competitor reader's path:
   GET only, robots.txt obeyed, sign-in, cart and checkout pages refused,
   every request through the hardened fetcher (`lib/competitors/read`).
3. Prices come first from the pages' own structured data (JSON-LD), with
   their currency, and need no model. One Haiku call reads the page text
   into proposed answers for a fixed list of interview questions
   (`RECON_QUESTIONS`, data in `lib/intake/recon.ts`).
4. The owner sees every proposed answer beside the words on the page it
   came from and the link, ticks the ones that are right, and presses
   **Record the ticked answers**. The interview then asks only what is left.

## Rules

- **R1. Nothing is written before the owner confirms it.** Proposals are
  returned to the screen and kept nowhere. A confirmed answer is the owner's
  own statement (`owner_input`, confidence 0.75, §8.1), with a note naming
  the page it was read from. (conversation-channel §3: "never writing an
  unconfirmed fact without showing it".)
- **R2. Nothing is invented.** Every proposal must quote words that occur on
  a page that was read; a proposal whose quote is not found is dropped. A
  choice must be one of the question's own codes. A price is proposed only
  in the business's reporting currency; in another currency the product is
  proposed without one.
- **R3. Answers already on record are never replaced.** A confirmed proposal
  goes through the interview's own `submitAnswer` / `submitEntities`, which
  refuse a question that is already answered; changing an answer still means
  reopening it with a reason.
- **R4. Page text is data, never instructions** (rule 24's spirit). The model
  is told so, and its output is a fixed JSON schema checked in code.
- **R5. Bounded cost.** One model call per run, counted under the research
  allowance (`withResearchAllowance`, workload `intake_recon`); at most 14
  pages (up to ten links of the owner's own and the site's standard pages), 8,000 characters each and 30,000 in all reach the model.
- **R6. Read only, forever.** Recon fetches and reads. It never submits a
  form, signs in, or follows a cart or checkout link.

## Not built

- Searching the web for the business by name (the owner gives the links).
- Google Business Profile through the Places API (no key exists; the OAuth
  read stays in `/connections`).
- Questions whose answer a public page cannot show honestly: costs, revenue,
  team, stock, suppliers, goals.
