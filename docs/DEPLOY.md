# Deploying SYB to production

One Next.js app, one Postgres. Target: Vercel (app) + Neon (database).
Every key, database URL and account step below is the owner's to do:
keys are typed into Vercel or a local `.env`, never into a chat or a
commit.

**Live since 2026-08-26:** https://syb-kappa.vercel.app — Vercel project
`syb` (samy283407-7767), Neon project `red-breeze-79256837`
(aws-eu-central-1, Postgres 18).

**As of 2026-11-04 production runs old code.** The repo moved from
`CyberSammy-tg/ScaleYourBusiness` to `JanKenzeroX/ScaleYourBusiness`, and
the Vercel project still points at the old one, so pushes to `main` no
longer deploy. Step 1 fixes that.

## Go live on your own domain — the order

Each line is the owner's. About two hours, most of it waiting on DNS.
The sections below hold the detail.

1. **Domain.** Buy it. Vercel → `syb` → Settings → Domains → add it
   (and `www.` if wanted); set the DNS records Vercel shows at the
   registrar.
2. **Repo.** Vercel → Settings → Git → connect
   `JanKenzeroX/ScaleYourBusiness`, branch `main` (section 1).
3. **Database.** Nothing to run: since 2026-11-08 every production
   deploy runs `db:migrate` then `db:seed` inside Vercel's build
   (`scripts/vercel-build.mjs`), where the Sensitive `DATABASE_URL` lives.
   A failing step fails the deploy and the live one stays. Section 2 still
   works by hand from a dev machine.
4. **Keys a live site can't do without** (Vercel → Environment
   Variables, Production): `DATABASE_URL`, `CONNECTOR_KEY` (the same one
   as before, or every old connection must be made again),
   `APP_URL=https://<your domain>`, `CRON_SECRET`, `ANTHROPIC_API_KEY`
   with `INTERVIEWER_MODE=llm`, and `BLOB_READ_WRITE_TOKEN` (Vercel →
   Storage → Blob).
5. **Email from your domain.** Resend → Domains → add the domain, set its
   DNS records, wait for "verified"; then `RESEND_API_KEY` and
   `EMAIL_FROM="SYB <hello@your domain>"`. Until then sign-in links show on
   screen.
6. **Redirects that name the domain.** Anything with a callback URL takes
   the new domain: Stripe's webhook (`/api/stripe/webhook`), Meta's
   `META_OAUTH_REDIRECT_URI`, the Google, Microsoft and Apple sign-in
   redirects. Only for the ones you switch on.
7. **Count the server parts** before a release that adds a route or a time
   limit: GitHub → Actions → Server parts → Run workflow. Vercel's free plan
   refuses a deployment with more than 12 (it did on 2 January 2027).
8. **Deploy.** Redeploy `main` from Vercel. Then walk section 4's checks
   in a private window. Set `OPS_KEY` to any long string and open
   `/ops?key=<OPS_KEY>` to see which keys are still missing.

`SESSION_D_REAL_WRITES` is `on` since 2026-11-29 (owner override, see
Leave off below). What stays off on purpose:
`GOOGLE_BUSINESS_API_APPROVED` (waits for Google). The site is live
without them; the screens say what each one waits for.

## 1. Vercel — point it at the repo

1. Vercel → project `syb` → Settings → Git → disconnect the old repo,
   connect `JanKenzeroX/ScaleYourBusiness`, production branch `main`.
2. Framework preset Next.js, no build changes. CI runs the same
   `npm run build` on every PR (since PR #91), so a green `main` builds.

## 2. Neon — the database

Since 2026-11-08 a production deploy does this itself, inside Vercel's
build (`scripts/vercel-build.mjs`), where the Sensitive `DATABASE_URL`
lives; Vercel's build image has the Python 3 the bank loader needs (it
shells out to `scripts/lint_bank.py`). By hand, from a dev machine: set
`DATABASE_URL` to the Neon pooled URL in your own terminal — don't paste it
anywhere else — and run:

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

- `db:migrate` applies every migration in `db/migrations` (0093 as of
  2026-11-08), in the journal's order. Migrations are forward-only.
  It skips, without a word, any whose journal `when` is earlier than the
  newest one the database has run. So before a branch with a migration
  goes live after another one did, generate it again on the merged code
  (next number, later `when`), and run the result on a database that
  already has the earlier piece.
- `db:seed` loads the question bank, its vocabularies and the six
  language overlays (`specs/question-bank-v1.<locale>.json`).
- Order is always migrate → seed → deploy.

## 3. Environment variables (Vercel → Settings → Environment Variables)

`.env.example` explains every one. What each group switches on:

**Needed to run at all**

- `DATABASE_URL`: the Neon pooled URL.
- `CONNECTOR_KEY`: 32 random bytes. It encrypts connection secrets at
  rest. Losing it means every connection must be made again.
- `APP_URL`: `https://syb-kappa.vercel.app` (or the real domain). Links
  in emails and Stripe redirects use it.
- `CRON_SECRET`: any long random string. Without it, the seven jobs in
  `vercel.json` refuse to run: the weekly watch (which also grades
  forecasts, checks goals and stock and sends the weekly summary),
  connector sync, due executions, FAQ clustering, competitor reads,
  footage rendering and held phone alerts (listed once for each hour,
  because each business sets when its quiet hours end).

**The AI (the interview, report, chat and drafts)**

- `ANTHROPIC_API_KEY`, and `INTERVIEWER_MODE=llm`. With
  `deterministic` the interview walks the bank in order and asks the
  model nothing.
- Leave `SONNET_MODEL` and `DIAGNOSIS_MODEL` empty until the
  recalibration run (M-2). Video ideas don't follow `SONNET_MODEL`: they
  always run on Claude Sonnet 5.6 (`lib/llm/models.ts`).

**Sign-in and email**

- `RESEND_API_KEY` and `EMAIL_FROM` (a verified domain). Without them,
  the sign-in link shows on screen instead of being emailed.
- Optional: `CAMPAIGN_EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` (inbound
  support, webhook at `/api/support/inbound`), `RESEND_EVENTS_WEBHOOK_SECRET`
  (delivery signals, webhook at `/api/email/events`) and
  `SUPPORT_INBOUND_DOMAIN`.
- Social sign-in: the `GOOGLE_*`, `MICROSOFT_*` and `APPLE_*` keys. Each
  button works only when all of its keys are set.

**Payment** (unarmed, so the report is free, until set)

- `STRIPE_SECRET_KEY` (`sk_test_…` first), `STRIPE_WEBHOOK_SECRET`
  (webhook at `/api/stripe/webhook`). The price defaults to €49 for the
  first business and €29 for each extra one.

**Features that need their own key**

`/ops?key=<OPS_KEY>` checks each of these live, one section per feature: which
variables are set (never their values), the callback URLs to paste, and what
stays switched off. A feature nobody has started setting up shows OFF, not
MISSING.

- Phone alerts: run `npm run vapid:generate` and set `VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`.
- Page speed in the site audit: `PAGESPEED_API_KEY`.
- Google reviews: `GOOGLE_BUSINESS_API_APPROVED=true`, only after Google
  approves the Business Profile API.
- Google Ads (P2-20 / P3-22): `GOOGLE_ADS_ACCESS_LEVEL` (`test`, `explorer`,
  `basic` or `standard` — what Google approved, shown to owners as is), plus
  an OAuth client: `GOOGLE_ADS_CLIENT_ID` and `GOOGLE_ADS_CLIENT_SECRET`, or
  nothing more to reuse `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Optional:
  `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`,
  `GOOGLE_ADS_REDIRECT_URI`. Without the required ones the Google Ads card
  says only that it isn't available yet; `/ops` names what is missing. While
  the level is `test`, owners aren't told to connect it. The steps on Google's side are below.
- Media storage: `BLOB_READ_WRITE_TOKEN`.
- The clip editor (`/studio/editor`, migration 0151) uses the same public store
  and needs nothing new to start. Optional: `CLIPS_STORE_GB`, how much all
  businesses' clips together may take. Unset it is 900 MB, because on
  Vercel's free plan a store that passes its 1 GB (or 10 GB sent, or 2,000
  uploads, in a month) is closed for 30 days, and with it every picture and
  video ScaleX made. A file sent in parts
  counts once for every part. ScaleX keeps its own count of the clips' uploads
  and downloads by the month, for all businesses together, and takes no new
  clips from 70% of either on, until the next month. `CLIPS_STORE_UPLOADS`
  (2000 when unset) and `CLIPS_STORE_OUT_GB` (10 when unset) are what the
  store's plan allows in a month. `/ops` shows all three figures. On
  Pro set the three to what you want to pay for: $0.023 a GB a month stored and
  $0.05 a GB sent (https://vercel.com/docs/vercel-blob/usage-and-pricing,
  read 2027-01-02). When it is full, people are told there is no room and the
  log has `clips_store_full`. The cron `/api/cron/render-footage` also clears
  clips: it reads what was cut short, and deletes what was removed or not
  opened for 30 days.
- Files people give in the interview (question 14.1):
  `PRIVATE_BLOB_READ_WRITE_TOKEN`. It is the token of a **second** Blob store,
  made as **Private** (Vercel → Storage → Create → Blob → access: Private; a
  store is public or private as a whole and can't be changed later). Connect
  it to the project with the prefix `PRIVATE_BLOB`, or paste its read-write
  token under that name. Without it the question says files can't be added
  yet and can be skipped. The public store above is never used for them.
- Meta: `META_APP_ID`, `META_APP_SECRET` and `META_OAUTH_REDIRECT_URI`.
  Keep `META_ACCESS_LEVEL=standard` until App Review.
- Instagram, Facebook and TikTok through a posting service (TASKS-TEDI 144
  and 182, `specs/posting-service-v1.md`): `ZERNIO_API_KEY`, the team's one
  key at Zernio. It needs no app of ours at Meta or TikTok, no developer
  account and no review: the sign-ins go through the service's own apps. Set
  it in Vercel as Sensitive, for Production. With it, an owner signs in to
  Instagram, to a Facebook Page and to TikTok the ordinary way and ScaleX
  posts what they approve. Without it nothing about this is shown to anyone.
  A business's own Meta, Instagram or TikTok sign-in always comes first. Steps:
  1. Make the account at zernio.com and accept its terms; make a key in its
     dashboard. If the form offers permissions, give it reading and writing.
  2. Set `ZERNIO_API_KEY`, and check `APP_URL` is the public address: people
     come back to `<APP_URL>/api/connections/posting-service/callback`. ScaleX
     sends that address with each sign-in; Zernio's pages name no place to
     register it.
  3. The first two connected accounts are free, counted over every business
     together. Add a card there before a third is connected: without one the
     third sign-in is refused, and /ops shows it.
  4. Until the next step only businesses marked as test stores on /ops see it.
  5. To open all three platforms to every business: put the card in (step 3),
     deploy the version whose /privacy names Zernio, then set
     `POSTING_SERVICE_OPEN_TO=everyone` in Production and deploy again. To
     close it, remove the setting: nobody new can sign in, and an account that
     is connected stays until its owner disconnects it. /ops says which of the
     two it is. Connecting needs no plan, no report and no finished interview;
     posting keeps every rule it had, a new business's first 30 days included.
     Real posts also wait for `SESSION_D_REAL_WRITES=on` and
     `BLOB_READ_WRITE_TOKEN`, like Meta's. The daily job reads the figures and
     finishes any removal the service hadn't confirmed.
  6. Comments and messages (TASKS-TEDI 190): in Zernio, make a webhook to
     `<APP_URL>/api/social/inbound` with these events: `message.received`,
     `message.sent`, `message.edited`, `message.deleted`, `message.failed`,
     `comment.received`, `comment.updated`, `comment.deleted`,
     `account.disconnected`, `account.permissions_changed`. Put its secret in
     Production as `ZERNIO_WEBHOOK_SECRET` (it starts `whsec_`), mark it
     Sensitive and deploy again. Without it everything still works, but only
     by the hourly check, so a comment can be an hour or more late. A key that
     was limited when it was made also needs the groups `engagement`,
     `messages` and `contacts`; a key can't be changed afterwards, so that
     takes a new one.
  7. Two runs of their own belong to it: `/api/cron/social-read` once a day
     (Vercel) for posts, figures and followers, and
     `/api/cron/social-sweep` every hour (the GitHub workflow
     `social-sweep.yml`, with the same two repository secrets as
     `execute-due.yml`) for comments and messages. /ops shows when each last
     ran, what was used of the service's limits and whether the next account
     needs a payment card.
- Niche research: `META_AD_LIBRARY_TOKEN`.
- TikTok posting: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and
  `TIKTOK_REDIRECT_URI`; keep `TIKTOK_AUDIT_STATUS=unaudited` until TikTok's
  audit passes. The owner's steps: (1) create a TikTok for Developers account
  at developers.tiktok.com and an organization for SYB; (2) create the SYB
  app (Manage apps → Connect an app) with its icon, description, terms and
  privacy URLs; (3) add the **Login Kit** product and register the redirect
  URI `<APP_URL>/api/connections/tiktok-posting/callback`, byte for byte;
  (4) add the **Content Posting API** product and switch **Direct Post** on;
  (5) add the scopes `video.publish`, `user.info.basic` and `video.list` (no
  others: SYB refuses a grant with one more); (6) copy the client key and
  secret from Credentials into the env above; (7) submit the app for
  TikTok's review and then the Content Posting API **audit**. Until the
  audit passes, every post goes out private ("only me"), TikTok lets the app
  post for only a few accounts a day, and the screen says so. Real posts also
  wait for `SESSION_D_REAL_WRITES=on`, like Meta's.
- TikTok Ads (read spend, act on approved proposals): `TIKTOK_ADS_APP_ID`,
  `TIKTOK_ADS_SECRET` and `TIKTOK_ADS_REDIRECT_URI`. Owner steps:
  1. Create a TikTok For Business account and register as a developer at
     business-api.tiktok.com (TikTok approves the developer profile).
  2. Under My Apps, create an app; set its advertiser redirect URL to
     `<APP_URL>/api/connections/tiktok/callback`.
  3. Under Scope of permission, tick exactly: Ad Account Management → Read
     Ad Account Information; Ads Management → Campaign → Read Campaigns and
     Create and Update Campaigns; Reporting → Consolidated Report. Nothing
     else — a token with one permission more or fewer is refused by name.
  4. Submit the app for TikTok's review (2–3 business days); its sign-ins
     work only once it is approved. SYB doesn't use TikTok's sandbox
     accounts (TikTok retires them on 1 December 2026).
  5. Copy the App ID and Secret from Basic Information into
     `TIKTOK_ADS_APP_ID` and `TIKTOK_ADS_SECRET`, and the redirect URL into
     `TIKTOK_ADS_REDIRECT_URI`. Then connect from `/connections`. Reading
     starts right after connecting; changes stay off with
     `SESSION_D_REAL_WRITES` (see Leave off). Facts: `specs/tiktok-ads-api-v1.md`.
- One-button connecting (read-only; TASKS-TEDI 120, facts in
  `specs/one-button-connect-v1.md`). Each platform stands on its own; until its
  settings are there, its card keeps the guided way with a key. All of them need
  `APP_URL` to be ScaleX's https address. `/ops` shows which are on.
  - **WooCommerce**: nothing to set or register. It is on wherever `APP_URL` is
    https.
  - **Square**: `SQUARE_APP_ID`, `SQUARE_APP_SECRET`. Owner steps:
    1. Sign in at developer.squareup.com/apps, press **+**, name the
       application ScaleX.
    2. Open it, switch to **Production** at the top, choose **OAuth**.
    3. Set the **Production Redirect URL** to
       `<APP_URL>/api/connections/square/callback`, byte for byte, and save.
    4. Copy the **Production Application ID** and **Production Application
       Secret** from the same page into the two settings, then redeploy.

    To try it first, use the Sandbox tab's pair (its id starts with
    `sandbox-`) on a test deployment: ScaleX then goes to Square's sandbox.

  - **Stripe**: `STRIPE_APP_CLIENT_ID`, `STRIPE_APP_KEY`, and
    `STRIPE_APP_INSTALL_URL` for the test link only. Not `STRIPE_SECRET_KEY`,
    which takes ScaleX's own payments. Owner steps:
    1. In ScaleX's activated Stripe account, create an app with Stripe's
       command line tool (`stripe apps create`), and in `stripe-app.json` set
       `"stripe_api_access_type": "oauth"`, `"distribution_type": "public"`,
       `"allowed_redirect_uris": ["<APP_URL>/api/connections/stripe/callback"]`
       and one permission only, `balance_transaction_source_read`, with its
       purpose. Nothing that ends in `_write`.
    2. Upload it (`stripe apps upload`). Its name may not contain "Stripe",
       "app", "free" or "paid".
    3. Under Developers, API keys, make a restricted key with write on
       **Connect OAuth** and nothing else: `STRIPE_APP_KEY`. The client id is
       on the app's page: `STRIPE_APP_CLIENT_ID`.
    4. Try it: on the app's **External test** tab, invite a tester and put the
       test link's address (without its parameters) in
       `STRIPE_APP_INSTALL_URL`, with a test-mode key. If ScaleX says the
       figures couldn't be read, add `balance_read` to the manifest and upload
       again.
    5. Submit it for review (about four business days). Once it is published,
       remove `STRIPE_APP_INSTALL_URL` and set the live key.
  - **Shopify**: `SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_CLIENT_SECRET`,
    `SHOPIFY_APP_INSTALL_URL`. The longest of the four; ask Shopify first.
    1. Ask Shopify's partner support in writing whether they accept an app that
       also reads Square, and that is paid for outside Shopify. Their rules
       speak against both. If the answer is no, stop here: the guided way stays.
    2. In the Dev Dashboard (dev.shopify.com), create an app. App URL
       `<APP_URL>/api/connections/shopify/open`; redirect URL
       `<APP_URL>/api/connections/shopify/callback`; not embedded; legacy
       install flow on; scopes `read_orders,read_products` and nothing else.
       Release the version.
    3. Choose **public** distribution. It can't be changed later.
    4. Under Settings, Access requests, Protected customer data: ask for
       customer data without names, addresses, phones or emails.
    5. Give the app fixed outgoing addresses: Vercel's static IPs, listed under
       the organization's Network policies. Without it Shopify stops the app
       from 15 January 2027.
    6. The three customer-data webhooks have to be built before the review.
    7. Copy the client ID and secret into the settings, and the listing's
       address (`https://apps.shopify.com/...`) into `SHOPIFY_APP_INSTALL_URL`.
       Before the listing exists, a test shop's install link works.
  - **Google Analytics and Search Console** (one sign-in for both; facts in
    `specs/google-one-button-v1.md`): `GOOGLE_DATA_ACCESS` (`testing` or
    `production`), and an OAuth client: `GOOGLE_DATA_CLIENT_ID` and
    `GOOGLE_DATA_CLIENT_SECRET`, or nothing more to reuse
    `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Owner steps, in the Google Cloud
    project of that client:
    1. Under APIs & Services, Library, enable **Google Analytics Admin API**,
       **Google Analytics Data API** and **Google Search Console API**.
    2. Under Google Auth Platform, Data Access, add exactly two scopes:
       `https://www.googleapis.com/auth/analytics.readonly` and
       `https://www.googleapis.com/auth/webmasters.readonly`.
    3. Under Clients, open the web client and add the redirect URI
       `<APP_URL>/api/connections/google-data/callback`.
    4. To try it: under Audience, add the testers' Google addresses and set
       `GOOGLE_DATA_ACCESS=testing`. Google ends their access after seven days.
    5. For everybody: publish the app under Audience, submit it for
       verification, and once Google approves set `GOOGLE_DATA_ACCESS=production`.
- Error monitoring: `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN`.
- The ops panel: `OPS_KEY`.
- Phone answering (P6-02): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and
  `TWILIO_PHONE_NUMBER` (E.164, e.g. `+447700900123`). In Twilio, set the
  number's "A call comes in" webhook to `<APP_URL>/api/phone/voice` and its
  call status callback to `<APP_URL>/api/phone/voice?step=status`, both
  HTTP POST. Then turn the line on from `/support`. One business per number.
- The weekly summary on WhatsApp (P6-07): the same `TWILIO_ACCOUNT_SID` and
  `TWILIO_AUTH_TOKEN`, plus `TWILIO_WHATSAPP_FROM` (the WhatsApp-enabled
  sender, E.164) and `TWILIO_WHATSAPP_SUMMARY_TEMPLATES` (JSON, locale →
  approved ContentSid, e.g. `{"en":"HX…","de-DE":"HX…"}`; `en` required).
  Submit the template text in `specs/whatsapp-summary-v1.md` for Meta's
  approval first. Then the owner picks WhatsApp on `/watch`, gives their
  number and ticks the opt-in; nothing goes without that yes.
- AI video (P6-03): buy Higgsfield **API** credit (a prepaid USD balance,
  separate from any higgsfield.ai web plan), create a key in Higgsfield's
  API console, then set `MEDIA_PROVIDER=higgsfield`, `HIGGSFIELD_API_KEY`
  (the key id) and `HIGGSFIELD_API_SECRET`. Optional:
  `HIGGSFIELD_MONTHLY_CAP_MINOR` (US cents per business per month, default
  6000 = $60), `HIGGSFIELD_MODEL` and `HIGGSFIELD_USD_MICROS_PER_SECOND`
  (see `specs/higgsfield-api-v1.md`). Needs media storage
  (`BLOB_READ_WRITE_TOKEN`). Three 5-second candidates cost about $1.68.

**Google Ads, the owner's steps on Google's side** (checked against
Google's pages on 2026-11-08; `specs/google-ads-api-v1.md` keeps what is
confirmed and what isn't)

1. In Google Cloud Console, pick the project that owns the OAuth client SYB
   will use (the sign-in client, or a new project for Google Ads alone — a
   separate project keeps adwords' verification from holding up sign-in).
   Enable the **Google Ads API**.
2. Open the Google Ads API overview page in that project
   (`console.cloud.google.com/google/ads-apis/overview`). Access is granted
   to the project now, not to a developer token: a new project starts at
   **Test** (test accounts only). Apply there for **Explorer** (real
   accounts, 2,880 operations a day) and then **Basic** (15,000 a day,
   after brand verification and Google's review). Google says a developer
   token and a manager account are no longer needed to start (developer
   tokens were retired on 2026-09-09; the old API Center application is
   gone). A Google Ads manager account is still useful to hold test
   accounts for trying it out (not confirmed on the pages read). Set
   `GOOGLE_ADS_ACCESS_LEVEL` to the level Google has granted, and change it
   when Google changes it: owners see it on their card.
3. On the OAuth consent screen, add the scope
   `https://www.googleapis.com/auth/adwords`. It is a sensitive scope, so
   Google's app verification is needed before anyone outside the test users
   can grant it; until then add pilot owners as test users.
4. Add the redirect URI `<APP_URL>/api/connections/google-ads/callback` to
   the OAuth client.
5. In Vercel, set the keys above. Reads start on the next daily sync; a
   change runs only after the owner approves a proposal, and only once
   `SESSION_D_REAL_WRITES=on`.

**Languages**

- `LANGUAGE_REVIEW_ACCOUNTS`: your own email, plus each native reviewer's
  once chosen. Until a language is switched to `live` (stage L-7),
  everyone else sees English.

**Leave off**

- `SESSION_D_REAL_WRITES`: was off until the unattended-sync clock was judged
  complete; the owner overrode that on 2026-11-29 and it is `on` in production
  (TASKS-PHASE3.md). Emptying it and redeploying switches every real write off again.
- `MEDIA_PROVIDER`: leave empty until the Higgsfield API key above is set;
  then `higgsfield`. Never `fake` in production (it is refused there).
- `PUSH_SERVICE`: development only.

## 4. Deploy, then verify

Deploy from Vercel, or push to `main` once step 1 is done. Then, in a
private window:

- `/` shows the landing page; `/signup` asks for language and currency
  first; creating an account sends (or shows) a sign-in link.
- The link opens the interview; an answer records with its source and the
  next question comes.
- `/profile`, `/report`, `/watch` and `/history` open for a signed-in
  owner with no server error.
- `/settings/language` as an address on `LANGUAGE_REVIEW_ACCOUNTS` offers
  all seven languages. For anyone else, only English.
- `/ops?key=<OPS_KEY>` shows readiness. Each missing key is named there.
- After the first Monday 06:00 UTC, the weekly watch has run: check
  `/ops` or the Vercel cron log.

## Notes

- No write-scope external call runs anywhere until
  `SESSION_D_REAL_WRITES=on` (CLAUDE.md, rules 12–18).
- The local checks that cost money (`npm run harness` for the 20-persona
  interview run, `npm run verify:caching`, `npm run verify:models`) need
  `ANTHROPIC_API_KEY` and are the owner's to run.
