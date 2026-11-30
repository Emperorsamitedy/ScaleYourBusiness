# TASKS — Presence: a website and pages for a business that has none

**Asked for by the owner on 2026-11-23:** "in case the businesses do not really
have the social medias and the website the system should be able to propose
the idea of actually building it up for them or setting the social media for
later marketing purposes and will automatically run it by itself". It builds
on what is already on `main`: the guided page set-up (G-1 to G-4,
`TASKS-FEEDBACK.md`), the Website page, the proposals and the approval queue
(`TASKS-PHASE3.md`), the content plan and the Meta and TikTok publishing
connections, and the Trust Ladder (`TASKS-PHASE7.md`, D21).

The facts it rests on, each marked verified or not, are in
`specs/presence-v1.md` (Google Business Profile, TikTok, the website) and
`specs/page-setup-v1.md` (Meta).

## What it is

1. **Notice.** ScaleX reads, from the fact sheet and the connections, whether
   the business has a website, a Facebook Page, an Instagram account and a
   TikTok account. Each is present, missing or not known, with what it was
   read from. A gap the owner hasn't answered is a question, never a proposal.
2. **Propose.** Each thing that is missing becomes one proposal in Decisions:
   a website; a Facebook Page with Instagram; a TikTok account.
3. **Prepare.** From the fact sheet: a one-page site, and the name, bio and
   @name for each page (the guided set-up's kit). The owner's own words only.
4. **Create.** The platforms let only the owner create an account (Meta's
   Developer Policies 11.5; Google's ownership guidelines; TikTok's app). The
   owner does that one step with what ScaleX prepared, and connects it.
5. **Run.** From the connection on, ScaleX plans and drafts the posts and keeps
   the page in step with the fact sheet. Each action runs on the owner's yes,
   or by itself within the caps the owner set, once the owner has promoted
   publishing to station 4 on the Trust Ladder.

## How "runs it by itself" fits the rules

Nothing here amends a non-negotiable. "Runs it by itself" is the approve-then-run
the owner set on 2026-11-16 ("make all these automatic all the owner should
do is just approve") and the Trust Ladder's station 4:

- **Rule 12 / D21.** Every proposal waits for a recorded yes. At station 4 a
  capability (`meta_publish`, `tiktok_publish`) acts within the owner's caps
  without a per-action yes; the owner's promotion is the recorded decision,
  and every such action is measured and reported after. Presence adds no
  capability and changes no station.
- **Rule 13.** Posting needs the publishing connection, a separate audited
  write consent the owner gives on Connections. Presence reads only whether
  that connection holds a Page or an account.
- **No write-scope call outside the fences.** Presence calls no platform at all.
  Creating a Google listing through the API would be a fourth `business.manage`
  write and needs the owner's word first (P-6).
- **`SESSION_D_REAL_WRITES`, opened by the owner on 2026-11-23.** "i dont want
  it blocked, i want it to be open and actually working", then, asked whether to
  open only posting and the site or everything, "turn on everything" (recorded in
  TASKS-PHASE3.md, "The gate, amended"). Real posts go out once a business has
  connected its account and the post is approved (or within station-4 caps).
- **Rule 14.** A presence proposal is a `channel_expansion`: the owner's rule
  "never expand onto platforms I've ruled out" blocks it, and the block shows.
- **Rule 17.** The site and every post say they were made with AI assistance;
  neither has a switch to leave it out.

Four rules ride with this plan, and `lib/presence/fence.test.ts` holds them by
reading the source, each with a planted failing case:

1. **The owner creates every account; ScaleX prepares.** Nothing in presence
   asks Meta, TikTok or Google for anything.
2. **No platform password, ever.** No field takes one and no request carries one.
3. **Nothing goes public except through the execution engine.** One file,
   `lib/presence/live.ts`, runs the engine (the approved page, and its undo);
   no other presence file imports the engine or a provider. Proposals are
   recorded only through `createProposal`, which logs each one (rule 7).
4. **Free on every plan.** Nothing in it reads what the owner pays.

## Tasks

- [x] **P-1 Notice what is missing** (`lib/presence/detect.ts`, pure;
      `lib/presence/load.ts`). Four places: website, Facebook, Instagram,
      TikTok. **Present:** the publishing connection holds it, a sales channel
      runs on it, a social shop is named in `presence.platforms`, a web address
      is given, or the owner named the platform (in seven languages' usual
      spellings, or as an address on it). **Missing:** the website answer names
      no address, or names a social page or a link page instead; the business
      is "physical only"; the social-accounts answer names other platforms or
      none. **Unknown:** "don't know", skipped, or never asked, each with the
      question that settles it (`2.1`, `2.1.2.1`, `8.1h`). Every state carries
      its basis: the fact key, how it was read, the owner's words quoted (rules
      5 and 6). No model call, no request.
- [x] **P-2 Propose it** (`lib/presence/propose.ts`). One proposal per missing
      target: `presence:website`, `presence:meta` (the Page and Instagram
      together, since Instagram publishing runs through the Page),
      `presence:tiktok`. Kind `channel_expansion`, module `presence`, from a
      template: no model call. Its evidence is the basis of each missing place
      ("No Facebook Page: your answer about social accounts doesn't name one:
      "none yet""); its scenario has no invented figure. `draft_only`, and its
      `sending` says what approving does and does not do: it records the yes;
      ScaleX creates no account and asks for no password. Checked against the
      owner's rules (rule 14) and the three-declines silence (P3-28). Not
      proposed again once declined; again only if it expired unanswered.
      Nothing before the business is in care. Proposed when the owner asks for
      proposals (`POST /api/proposals`, beside the diagnosis's, its own failure
      never costing the others) and from the Website page.
- [x] **P-3 Prepare the site** (`lib/presence/site.ts`). One page from the fact
      sheet: the name, a short line worked out from the description (and how),
      the kind of business, the description, up to twelve offers with their
      prices from minor units in the page's language, the opening hours, and the
      address given for marketing emails. A missing fact is a gap with its
      question. The AI label is the page's last line and `renderSiteHtml` takes
      no option to leave it out. One self-contained document: no script, form or
      outside request; the owner's words escaped.
- [x] **P-3b The page made a real site** (owner, 2026-11-28: "i need it to be
      super advanced not some AI slop"). Still only the owner's answers, now
      laid out the way a local business's site works: a hero with the name and
      what the business does, a "Visit" column with a live "Open now · Closes
      at 15:00" (or "Closed now · Opens Tuesday at 07:00") worked out when the
      page is served from the parsed week (`presence.opening_schedule`) in the
      business's own timezone (`lib/presence/status.ts`; a day the owner did
      not mention is never offered, a night past midnight counts), the week's
      hours with today marked, a menu-style price list in tabular figures,
      "Get directions" (a Google Maps search link) and the Instagram handle the
      owner gave (`instagramHandle`, derived and labelled), pinned to the foot
      of a phone's screen. schema.org data (LocalBusiness by kind, address,
      hours, priced offers, Instagram), a title, a description and link-preview
      tags, all from the answers. The accent colour follows the kind of
      business; the type is the reader's own system fonts. A short
      description is said once. No spaced capitals, no glow, no invented phone
      number or photo. The one script tag is a JSON data block whose "<" is
      escaped; the only outside addresses are the two links. Tests:
      `site.test.ts`, `status.test.ts`. Seen in a browser at 1280 and at a
      phone's width, in English and Hungarian, and published through the real
      flow on the local test database.
- [x] **P-3a On the Website page** (`components/site/PresenceSection.tsx`,
      `GET/POST /api/presence`): "Where customers can find you", shown only
      when something is missing or not known. Each place with its state and
      basis, and a link into the interview for an unknown. For each missing
      target: what ScaleX would build, who does which step, and "Propose it"
      (or the proposal's status, with a link to Decisions). The Page and
      Instagram link to the guided set-up. The site draft opens in a fold, in a
      frame with every permission off, with its gaps. Seven languages.
- [x] **Tests:** `lib/presence/detect.test.ts` (each state at each branch,
      Russian spellings, an address on a platform, a social page given as the
      website, unknown never proposed), `lib/presence/site.test.ts` (sources,
      gaps, the label last and unremovable, escaping, nothing outside, a price
      in forints from minor units), `lib/presence/propose.test.ts` against the
      database (three proposals, each logged; idempotent; one target; nothing
      for an unknown or for a business that has them; nothing before care; a
      decline not repeated; the owner's rule blocks and the block shows),
      `lib/presence/load.test.ts` against the database, `lib/presence/fence.test.ts`
      (the four rules), and the catalogue rules. The route has no test of its
      own: it hands the two loaders and `proposePresence` what the access check
      gives it.
- [x] **P-4 Where the site lives. Decided 2026-11-23** by the owner's "i want
      it to be open and actually working": on a ScaleX address, `/s/<slug>`,
      which costs the business nothing and needs no domain. A business's own
      domain is a later step (P-4b); a domain is the owner's to buy, never
      ScaleX's (rule 26).
- [x] **P-4a The page goes live** (migration 0132 `presence_sites`, renumbered from 0130 at the merges with main;
      `lib/execution/providers/presence-site.ts`; `lib/presence/publish.ts`,
      `live.ts`; `app/s/[slug]/route.ts`). The website proposal now carries the
      exact page in the owner's language, with its sha256, and
      `execute_on_approval`; it is proposed only once the page can be drafted
      (a name and what the business does). Approving it schedules it for the
      due runner's next pass, and the Website page offers "Put it up now". Either
      way it runs through the engine as a new provider, `presence_site`
      (`publish_site`, reversible): the stop, the recorded yes, the Trust Ladder,
      the ComplianceGate (each approval is the consent: ScaleX's own server, no
      account of the business's), and a Proof Ledger plan (`site_copy`, pre/post
      on revenue). The provider copies the page from the approved row only,
      refuses one whose fingerprint changed or that lost its AI label, keeps one
      live page per business, and its undo takes the page down and keeps the row
      (rule 16); "Take it down" on the Website page is that undo. `/s/<slug>`
      serves only a live page, with a policy that lets nothing but its own inline
      style load. A live page counts as the business's website in detection.
      Tests: `lib/presence/publish.test.ts` (the address, the fingerprint, the
      label, the route) and `lib/presence/live.test.ts` through the real engine
      (refused before the yes; published after it; served; counted as the
      website; idempotent; taken down with the row kept).
- [ ] **P-4b The business's own domain.** Point a domain the owner bought at the
      page (the domain stays theirs; ScaleX never buys one).
- [ ] **P-5 The page in step with the fact sheet.** When a fact on the page is
      superseded (a price, the hours), propose the changed page with "now
      says / would say", like a Website change; approving it replaces the live
      page through the same provider.
- [ ] **P-6 Google Business Profile.** The default, buildable now: a guided
      set-up like G-3 (what to type, from the fact sheet; Google's own form;
      the owner verifies by post or phone and owns the profile), then the
      existing review reading. Creating the listing through
      `accounts.locations.create` is a new write under `business.manage` and
      waits for the owner's word, as I-45a did.
- [ ] **P-7 The hand-over: a connected account becomes a channel.** When the
      owner connects a Page, an Instagram account or a TikTok account that is
      not yet a sales channel, record it as one (`social_organic` on that
      platform, sourced to the connection), so the content plan, which plans
      only onto channels the business runs, plans onto it. Then raise the first
      content plan as a proposal. This is what turns "connected" into "runs by
      itself".
- [ ] **P-8 The first posts with the set-up.** G-5's open item: the first three
      posts drafted once the account is connected (through the content plan,
      P-7), with the owner's own photos first and a generated picture only as
      the labelled fallback (P3-53).
- [ ] **P-9 Lex.** Lex's guide says where "Where customers can find you" is and
      what ScaleX can and cannot create.
- [ ] **P-10 A unique index** on `(profile_id, originating_finding)` for
      `presence:%`, like `stock:%` and `season:%`, so two runs at once cannot
      both propose. Today the check is read-then-write.

## What still stands between a business and real posts

The real-write gate is open (2026-11-23, the owner). What is left is outside
ScaleX's code: Meta lets an app post to other people's Pages only after its App
Review grants advanced access (until then, only people with a role on the app);
TikTok posting needs the app's keys in production and its audit, before which
TikTok keeps every post private (`specs/presence-v1.md`). And P-7, so a newly
connected account is planned onto.
