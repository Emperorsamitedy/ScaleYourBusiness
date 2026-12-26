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

## The product list: "Check on my website" (TASKS-TEDI 50)

On question 3.1, on the form and with Lex. The owner gives an address (the
one already in their answers is filled in), or takes the products from a
connected shop, which is offered first. Code: `lib/site-products`.

- **P1. Order.** The shop system's public listing (Shopify `products.json`,
  WooCommerce's store API), then product data the pages declare (JSON-LD,
  microdata, OpenGraph) on the home page, lists and up to 60 product pages
  found through the sitemap or links, then names with prices in plain sight.
  Only a site with none of these gets one Haiku call (workload
  `site_products`, the research allowance, 20,000 characters).
- **P2. Limits.** The hardened fetcher, GET only, one site, robots.txt
  obeyed, no sign-in or till, 100 requests, 50 seconds, 500 products; 10
  readings a day for one business and 600 in all. More product pages than 60
  are read 60 at a time, on a press.
- **P3. Nothing is saved until "Add these".** Then only what was ticked, once,
  with its source (data-model §11). A name already on the list is not added
  again.
- **P4. No guessed price.** A price is kept only with a currency the page
  gives and digits that mean one amount; otherwise it is empty. A bare "$" is
  the business's own dollar or none. A Shopify page showing a converted
  currency gives no prices.
- **P5. Page text is content.** What the model returns is kept only where the
  page itself has that name, with that price beside it.
- **P6. A site that can't be read says why:** no address, a private address,
  not allowed, a password, too slow, not reached, no products there.

## Not built

- Searching the web for the business by name (the owner gives the links).
- Google Business Profile through the Places API (no key exists; the OAuth
  read stays in `/connections`).
- Questions whose answer a public page cannot show honestly: costs, revenue,
  team, stock, suppliers, goals.
