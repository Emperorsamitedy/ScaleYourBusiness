# Pictures still to take for the connection guides

The guides show a real screenshot or none (TASKS-TEDI 141). This is every step
that has none yet, platform by platform, in the order one would take them.
The ones that exist are in `public/connect-guide/index.json` and stay. A step
shows its picture by itself as soon as the file and its entry are there; until
then it is its instruction alone, with nothing in the picture's place (task 158).

A line names the connection and the step, like `stripe/start`, as in `components/connections/guide-data.ts`. More
than one on a line: the same screen, one file for all of them (`also` in the
script).

## Before you start

1. **Ask first.** Where a line says _yes, …_ the step makes something in a real
   account: an app, a key, a reader, a permission. Somebody who may decide for
   that account has to agree before it is pressed. Use an account made for tests,
   never a customer's.
2. **You sign in yourself.** Whoever takes the pictures by a program leaves
   passwords, codes and "are you a robot" to the person.
3. **English**, light theme, no browser extensions showing. A window about 1440
   wide and 900 high, zoom 100 %. A sharp (2x) screen is best.
4. **Take the page, not the browser's bar.** The guide says the address itself.
5. **Take the shot before the press**, with the button still to be pressed in view,
   unless the line says otherwise.
6. **Never keep a key in a picture**, not even one that is switched off later.
   Cover it in the script, and look at the finished file.

## Making the picture

Save the raw screenshot outside the project. Write a small JSON file beside it:

```json
{
  "raw": "stripe-start.png",
  "connection": "stripe",
  "step": "start",
  "crop": [0, 0, 2880, 1800],
  "density": 2,
  "taken": "2026-12-28",
  "cover": [{ "box": [40, 20, 300, 44], "text": "Your business" }],
  "marks": [[2310, 420, 260, 64]],
  "also": []
}
```

```
python scripts/connect-guide-picture.py stripe-start.json
npx vitest run components/connections/guide/shots.test.ts
```

Boxes are left, top, width, height in the raw picture's pixels. Crop to about 16
by 10. The cover's words are the ones the present pictures use: "Your business",
"Your name", "you@example.com", "ScaleX". A mark is a tight box round what is
pressed, in the order it is pressed. Then open the `.webp`, look for anything
private, tick the line here, and delete the raw picture.

If the page looks different from the line here, the words in the guide are wrong
too: write down what it says and correct `messages/*.json` with it. The lines
marked **not confirmed** are the ones nobody has seen.

## 1. Google Cloud, Analytics and Search Console

One Google account that owns a test website in both. The project "ScaleX" from
the pictures that exist can be used again. "Google Cloud" steps are the same for
both connections.

- [ ] `ga4/make_reader`, `search_console/make_reader` → `public/connect-guide/ga4/make_reader.webp`
  - Open: console.cloud.google.com/iam-admin/serviceaccounts (menu, IAM & Admin, Service accounts)
  - On screen: "Service accounts", an empty list or your own readers, the button "Create service account"
  - Before the shot: open the menu, IAM & Admin, Service accounts
  - Cover: the project's name in the bar at the top, the account's picture and email top right, every address in the list
  - Marks: 1 Create service account
  - Creates something: no
- [ ] `ga4/name_reader`, `search_console/name_reader` → `public/connect-guide/ga4/name_reader.webp`
  - Open: console.cloud.google.com/iam-admin/serviceaccounts (menu, IAM & Admin, Service accounts), then Create service account
  - On screen: the form with "Service account name", the ID under it filled in, "Create and continue"
  - Before the shot: press Create service account, type scalex-reader; don't press on yet
  - Cover: the project's name in the bar at the top, the account's picture and email top right, the project part of the address under the name
  - Marks: 1 the name box, 2 Create and continue, 3 Done if it is in view
  - Creates something: no; pressing Create and continue afterwards makes a service account, needed for the next four
- [ ] `ga4/address`, `search_console/reader_address` → `public/connect-guide/ga4/address.webp`
  - Open: console.cloud.google.com/iam-admin/serviceaccounts (menu, IAM & Admin, Service accounts)
  - On screen: the list with the new reader's address, starting scalex-reader
  - Before the shot: Create and continue, then Done, no role
  - Cover: the project's name in the bar at the top, the account's picture and email top right, the project part of the address (keep "scalex-reader@" and ".iam.gserviceaccount.com")
  - Marks: 1 the address
  - Creates something: yes, a service account, from the press before
- [ ] `ga4/keys`, `search_console/keys` → `public/connect-guide/ga4/keys.webp`
  - Open: console.cloud.google.com/iam-admin/serviceaccounts (menu, IAM & Admin, Service accounts), then the reader's address
  - On screen: the reader's own page on the tab "Keys", with "Add key" open so that "Create new key" shows
  - Before the shot: press the address, then Keys, then Add key
  - Cover: the project's name in the bar at the top, the account's picture and email top right, the reader's address and its unique ID, key ids in the list
  - Marks: 1 Keys, 2 Add key, 3 Create new key
  - Creates something: no
- [ ] `ga4/copy_key`, `search_console/copy_key` → `public/connect-guide/ga4/copy_key.webp`
  - Open: the same page
  - On screen: the small window with JSON and P12, JSON chosen, "Create"
  - Before the shot: press Create new key, choose JSON; don't press Create
  - Cover: what the keys page behind it shows, as above
  - Marks: 1 JSON, 2 Create
  - Creates something: no, unless Create is pressed: that makes a key file. Press Cancel
- [ ] `ga4/access` → `public/connect-guide/ga4/access.webp`
  - Open: analytics.google.com
  - On screen: Admin, with "Access Management" (or "Property access management") under the property
  - Before the shot: press Admin at the bottom left
  - Cover: the account's and property's names and numbers, the email top right
  - Marks: 1 Admin, 2 Access Management
  - Creates something: no
- [ ] `ga4/add_user` → `public/connect-guide/ga4/add_user.webp`
  - Open: analytics.google.com, Admin, Access Management
  - On screen: the list of people, the blue + at the top right, its menu open with "Add users"
  - Before the shot: press Access Management under the property, then +
  - Cover: every name, address and picture in the list, the property's name
  - Marks: 1 the blue +, 2 Add users
  - Creates something: no
- [ ] `ga4/reader` → `public/connect-guide/ga4/reader.webp`
  - Open: the same page, then + and Add users
  - On screen: the form: address box, "Notify new users by email" unticked, the roles with Viewer chosen, "Add"
  - Before the shot: paste the reader's address, untick the notice, choose Viewer; don't press Add
  - Cover: the project part of the reader's address, the property's name
  - Marks: 1 the address box, 2 the notice, 3 Viewer, 4 Add
  - Creates something: no; pressing Add afterwards gives the reader access to the property
- [ ] `ga4/number` → `public/connect-guide/ga4/number.webp`
  - Open: analytics.google.com, Admin, Property details
  - On screen: "Property details" with "Property ID" at the top right
  - Before the shot: open Property details
  - Cover: the property's name, and the digits: put "123456789" in their place
  - Marks: 1 the number beside Property ID
  - Creates something: no
- [ ] `search_console/settings` → `public/connect-guide/search_console/settings.webp`
  - Open: search.google.com/search-console
  - On screen: the site's name top left, the left menu down to "Settings"
  - Before the shot: choose the test site; make the window tall enough for the whole menu
  - Cover: the site's address, the figures in the middle, the account top right
  - Marks: 1 the box with the site, 2 Settings
  - Creates something: no
- [ ] `search_console/people` → `public/connect-guide/search_console/people.webp`
  - Open: search.google.com/search-console, Settings, Users and permissions
  - On screen: the people with access and "Add user" at the top right
  - Before the shot: press Settings, then Users and permissions
  - Cover: every name and address, the site's address
  - Marks: 1 Add user
  - Creates something: no
- [ ] `search_console/reader` → `public/connect-guide/search_console/reader.webp`
  - Open: the same page, then Add user
  - On screen: the small window: address box, permission "Restricted", the button that adds. **Its name is not confirmed: write it down**
  - Before the shot: paste the reader's address, choose Restricted; don't press the button
  - Cover: the project part of the reader's address, what the page behind shows
  - Marks: 1 the address box, 2 Restricted, 3 the button
  - Creates something: no; pressing it afterwards gives the reader access to the site
- [ ] `search_console/address` → `public/connect-guide/search_console/address.webp`
  - Open: search.google.com/search-console
  - On screen: the box at the top left, open, with one whole site address
  - Before the shot: press the box
  - Cover: the real address: put https://www.example.com/ in its place
  - Marks: 1 the site's address
  - Creates something: no

## 2. Google's sign-in, for Ads and the Business Profile

From ScaleX: Connections, Google Ads (or Google Business Profile), and its
button. ScaleX waits ten minutes for the answer. A test Google account with an ad
account, or with a business profile.

- [ ] `google_ads/second_step`, `google_business_reviews/second_step` → `public/connect-guide/google_ads/second_step.webp`
  - Open: accounts.google.com, after choosing the account
  - On screen: Google asking for the second step: a message on the phone, or a box for a code
  - Before the shot: choose the account; take whichever of the two Google shows first
  - Cover: the email, the phone's name, the last digits of any number
  - Marks: 1 the box for the code, or the line that says to look at the phone
  - Creates something: no
- [ ] `google_ads/permissions` → `public/connect-guide/google_ads/permissions.webp`
  - Open: accounts.google.com, after the second step
  - On screen: ScaleX's name, the address, what is asked, "Cancel" and "Continue" at the bottom
  - Before the shot: nothing; don't press Continue
  - Cover: the email and the account's picture
  - Marks: 1 the box beside the permission if there is one, 2 Continue
  - Creates something: no; Continue afterwards gives ScaleX's app access to the test account
- [ ] `google_business_reviews/permissions` → `public/connect-guide/google_business_reviews/permissions.webp`
  - Open: the same, from the Business Profile's button
  - On screen: the same page with the Business Profile's permission
  - Before the shot: nothing; don't press Continue
  - Cover: the email and the account's picture
  - Marks: 1 the box if there is one, 2 Continue
  - Creates something: no; Continue afterwards gives ScaleX's app access

## 3. Stripe

A Stripe account made for tests, **in its sandbox**: the pages are the same, and no
key there can reach money. Crop the coloured strip that says sandbox out of the
picture. Afterwards delete the key (the three dots beside it).

- [ ] `stripe/start` → `public/connect-guide/stripe/start.webp`
  - Open: dashboard.stripe.com/apikeys
  - On screen: "API keys" with the list and the button "Create secret key". **Where the button stands is not confirmed**
  - Before the shot: nothing
  - Cover: the business's name top left, the account's picture and name, every key in the list, also the publishable one
  - Marks: 1 Create secret key
  - Creates something: no
- [ ] `stripe/make_key` → `public/connect-guide/stripe/make_key.webp`
  - Open: dashboard.stripe.com/apikeys, then Create secret key
  - On screen: "Choose how you'll use this key" with its answers. **The words of the third-party answer are not confirmed: write them down**
  - Before the shot: press Create secret key
  - Cover: the business's name top left, the account's picture and name
  - Marks: 1 the answer for a third party, 2 the button that goes on if there is one
  - Creates something: no
- [ ] `stripe/permissions` → `public/connect-guide/stripe/permissions.webp`
  - Open: the next page
  - On screen: "Assign permissions to your key" with the four kinds of permission
  - Before the shot: choose the third-party answer and go on
  - Cover: the business's name top left, the account's picture and name
  - Marks: 1 custom permissions
  - Creates something: no
- [ ] `stripe/balance` → `public/connect-guide/stripe/balance.webp`
  - Open: the same page
  - On screen: the long list at None, "balance" in the search box, the balance transactions line at Read
  - Before the shot: choose custom permissions, type balance, set the line to Read
  - Cover: the business's name top left, the account's picture and name
  - Marks: 1 the search box, 2 Read on that line, 3 the button that goes on
  - Creates something: no
- [ ] `stripe/create` → `public/connect-guide/stripe/create.webp`
  - Open: the next page
  - On screen: "Name and review your key", ScaleX in the name box, one permission, "Create key"
  - Before the shot: go on, type ScaleX; don't press Create key
  - Cover: the business's name top left, the account's picture and name
  - Marks: 1 the name box, 2 Create key
  - Creates something: no; Create key afterwards makes a key, needed for the next one
- [ ] `stripe/copy_key` → `public/connect-guide/stripe/copy_key.webp`
  - Open: dashboard.stripe.com/apikeys
  - On screen: the list again, with the line named ScaleX and its new key
  - Before the shot: press Create key and type the code
  - Cover: **the whole key**, every other key, the business's name top left, the account's picture and name
  - Marks: 1 the key in the line named ScaleX
  - Creates something: yes, a key, from the press before. Delete it afterwards

## 4. Shopify

Done on 2026-12-28, from the live Dev Dashboard (`public/connect-guide/shopify`
and `own_app.shopify_write`). What the pages showed that day, against what this
list expected before:

- "Create app" opens a menu: press "Create app manually". There is one form,
  "Create an app", with the name, "App URL", "Allowed redirection URL(s)" and
  "Scopes" (under "API access"), and one "Create app" at its top right.
- "App URL" is filled in already, with an example address.
- No separate "Release" was seen: the first version was made and released by
  "Create app". Later changes go through Versions, "Create version".
- The page behind "Manage" is called "Customer data use". Orders are under
  "Level 1: Customer data".
- "Install app" is under the three dots at the end of the app's row in Apps. The
  "Installs" card on the app's front page is gone.
- Not pressed for the pictures: Request access, Install.

## 5. WooCommerce

A test shop whose WordPress you run. The key can be made there and revoked at once.

- [ ] `woocommerce/copy_key` → `public/connect-guide/woocommerce/copy_key.webp`
  - Open: the shop's address, then /wp-admin; WooCommerce, Settings, Advanced, REST API, Add key
  - On screen: "Key details" after the key is made: Consumer Key, Consumer Secret, the square code
  - Before the shot: type ScaleX, choose yourself, Read, press Generate API key
  - Cover: **both lines and the square code**, the shop's name, the user's name
  - Marks: 1 the copy button of the Consumer Key
  - Creates something: yes, a key. Press Revoke Key afterwards
- [ ] `woocommerce/secret` → `public/connect-guide/woocommerce/secret.webp`
  - Open: the same page
  - On screen: the same, for the second line
  - Before the shot: nothing
  - Cover: as above
  - Marks: 1 the copy button of the Consumer Secret
  - Creates something: the same key
- [ ] `woocommerce/address` → `public/connect-guide/woocommerce/address.webp`
  - Open: the shop's own front page
  - On screen: the front page **with the browser's bar in the picture**: here the address is what is copied
  - Before the shot: open the front page
  - Cover: the real address: put https://your-shop.example in its place; the shop's name, other tabs, bookmarks, the browser's picture of you
  - Marks: 1 the address
  - Creates something: no

## 6. Meta: an app of the owner's own, for reading and for changes

A Facebook profile with full control of a test portfolio that holds a test ad
account, a Page and its Instagram. Three guides pass these pages; what they choose
differs at four of them. Not every portfolio has system users: look first.

- [ ] `meta_ads/app`, `own_app.meta_publish/app`, `own_app.meta_ads/app` → `public/connect-guide/meta_ads/app.webp`
  - Open: developers.facebook.com/apps/creation
  - On screen: "App name" with ScaleX typed, the contact email, "Next". **Where Next stands is not confirmed**
  - Before the shot: sign up as a developer if Meta asks; type ScaleX; don't press Next
  - Cover: the profile's name and picture, the portfolio's name, the email
  - Marks: 1 the name box, 2 Next
  - Creates something: no
- [ ] `meta_ads/use_case` → `public/connect-guide/meta_ads/use_case.webp`
  - Open: developers.facebook.com/apps/creation, the next page
  - On screen: the list with "Measure ad performance data with Marketing API" ticked, "Next"
  - Before the shot: press Next, tick it
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: 1 that line, 2 Next
  - Creates something: no
- [ ] `own_app.meta_ads/use_case` → `public/connect-guide/own_app.meta_ads/use_case.webp`
  - Open: developers.facebook.com/apps/creation, the same page
  - On screen: the same list with "Create & manage ads with Marketing API" ticked
  - Before the shot: untick the first, tick this one
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: 1 that line, 2 Next
  - Creates something: no
- [ ] `own_app.meta_publish/use_case` → `public/connect-guide/own_app.meta_publish/use_case.webp`
  - Open: developers.facebook.com/apps/creation, the same page
  - On screen: the same list with the ones for a Page and for Instagram ticked. **Their words are not confirmed: write them down**
  - Before the shot: untick the ads one, tick these
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: 1 the Page's line, 2 the Instagram line, 3 Next
  - Creates something: no
- [ ] `meta_ads/portfolio`, `own_app.meta_publish/portfolio`, `own_app.meta_ads/portfolio` → `public/connect-guide/meta_ads/portfolio.webp`
  - Open: developers.facebook.com/apps/creation, the next page
  - On screen: the list of portfolios, one chosen, "Next"
  - Before the shot: press Next, choose the test portfolio
  - Cover: the profile's name and picture, the portfolio's name, every portfolio's name and number
  - Marks: 1 the portfolio, 2 Next
  - Creates something: no
- [ ] `meta_ads/dashboard`, `own_app.meta_publish/dashboard`, `own_app.meta_ads/dashboard` → `public/connect-guide/meta_ads/dashboard.webp`
  - Open: developers.facebook.com/apps/creation, the last page
  - On screen: the summary with "Go to dashboard"
  - Before the shot: press Next until it shows; don't press it
  - Cover: the profile's name and picture, the portfolio's name, the email
  - Marks: 1 Go to dashboard
  - Creates something: no; pressing it afterwards makes the app, needed for the rest
- [ ] `meta_ads/new_user`, `own_app.meta_publish/new_user`, `own_app.meta_ads/new_user` → `public/connect-guide/meta_ads/new_user.webp`
  - Open: business.facebook.com/settings, Users, System users
  - On screen: the small window over the list: a name, a role, "Create system user"
  - Before the shot: press Go to dashboard on the page before, then open Settings, Users, System users and Add; type ScaleX, choose Employee; don't press the button
  - Cover: the profile's name and picture, the portfolio's name, names in the list
  - Marks: 1 the name box, 2 Employee, 3 Create system user
  - Creates something: yes, an app, from the press before. The button here afterwards makes a system user
- [ ] `meta_ads/assign_app`, `own_app.meta_publish/assign_app`, `own_app.meta_ads/assign_app` → `public/connect-guide/meta_ads/assign_app.webp`
  - Open: the same page, the new user
  - On screen: the window "Assign assets": Apps on the left, the app chosen, "Manage app" on, "Assign assets"
  - Before the shot: press Create system user, then Assign assets, Apps, the app, Manage app; don't save
  - Cover: the profile's name and picture, the portfolio's name, the user's id, other apps
  - Marks: 1 Apps, 2 the app, 3 Manage app, 4 Assign assets
  - Creates something: yes, a system user, from the press before
- [ ] `meta_ads/reader` → `public/connect-guide/meta_ads/reader.webp`
  - Open: the same window
  - On screen: Ad accounts on the left, the ad account chosen, only the right to see results on. **Its words are not confirmed: write them down**
  - Before the shot: save the app, open Assign assets again, Ad accounts, the account; don't save
  - Cover: the profile's name and picture, the portfolio's name, the ad account's name and number
  - Marks: 1 Ad accounts, 2 the account, 3 the right, 4 Assign assets
  - Creates something: the app's right, from the press before
- [ ] `own_app.meta_ads/reader` → `public/connect-guide/own_app.meta_ads/reader.webp`
  - Open: the same window
  - On screen: the same, with the right to manage campaigns on. **Not confirmed: write it down**
  - Before the shot: turn that right on; don't save
  - Cover: the profile's name and picture, the portfolio's name, the ad account's name and number
  - Marks: 1 Ad accounts, 2 the account, 3 the right, 4 Assign assets
  - Creates something: no
- [ ] `own_app.meta_publish/reader` → `public/connect-guide/own_app.meta_publish/reader.webp`
  - Open: the same window
  - On screen: Pages on the left, the Page chosen, the right to post on. **Not confirmed: write it down**
  - Before the shot: press Pages, the Page, turn the right on; don't save
  - Cover: the profile's name and picture, the portfolio's name, the Page's name
  - Marks: 1 Pages, 2 the Page, 3 the right, 4 Assign assets
  - Creates something: no
- [ ] `meta_ads/make_key`, `own_app.meta_publish/make_key`, `own_app.meta_ads/make_key` → `public/connect-guide/meta_ads/make_key.webp`
  - Open: the same page, the user
  - On screen: the window "Generate token": the app chosen, how long it lasts
  - Before the shot: save the rights, press Generate token, choose the app and how long
  - Cover: the profile's name and picture, the portfolio's name, the user's id
  - Marks: 1 the app, 2 how long, 3 the button that goes on
  - Creates something: the rights of the test user, from the press before
- [ ] `meta_ads/permissions` → `public/connect-guide/meta_ads/permissions.webp`
  - Open: the same window, next
  - On screen: the list with only ads_read ticked, "Generate token"
  - Before the shot: go on, tick ads_read, untick the rest; don't press the button
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: 1 ads_read, 2 Generate token
  - Creates something: no
- [ ] `own_app.meta_ads/permissions` → `public/connect-guide/own_app.meta_ads/permissions.webp`
  - Open: the same window
  - On screen: the same list with every name ScaleX's Meta ads card shows ticked
  - Before the shot: tick them; don't press the button
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: one for each name in view, then Generate token
  - Creates something: no
- [ ] `own_app.meta_publish/permissions` → `public/connect-guide/own_app.meta_publish/permissions.webp`
  - Open: the same window
  - On screen: the same list with every name ScaleX's posting card shows ticked
  - Before the shot: tick them; don't press the button
  - Cover: the profile's name and picture, the portfolio's name
  - Marks: one for each name in view, then Generate token
  - Creates something: no
- [ ] `meta_ads/copy_key`, `own_app.meta_publish/copy_key`, `own_app.meta_ads/copy_key` → `public/connect-guide/meta_ads/copy_key.webp`
  - Open: the same window, after Generate token
  - On screen: the long line and its copy button
  - Before the shot: press Generate token
  - Cover: **the whole line**, the profile's name and picture, the portfolio's name
  - Marks: 1 the copy button
  - Creates something: yes, a key. Revoke it afterwards ("Revoke tokens" on the same user)
- [ ] `meta_ads/number`, `own_app.meta_ads/number` → `public/connect-guide/meta_ads/number.webp`
  - Open: adsmanager.facebook.com
  - On screen: the list at the top, open, with the ad account's name and number
  - Before the shot: press the list at the top
  - Cover: the ad account's name; put "1234567890" in the number's place; other accounts, the campaigns, the profile
  - Marks: 1 the number
  - Creates something: no
- [ ] `own_app.meta_publish/number` → `public/connect-guide/own_app.meta_publish/number.webp`
  - Open: www.facebook.com, the Page
  - On screen: "Page ID" with its number, under Transparency and privacy policy
  - Before the shot: open the Page, press its name, then Transparency and privacy policy
  - Cover: the Page's name, the profile; put "1234567890" in the number's place
  - Marks: 1 the number under Page ID
  - Creates something: no

## 7. Facebook's sign-in

From ScaleX: Connections, Facebook and Instagram (or Meta ads), "Sign in with
Facebook". While ScaleX's app is in testing only invited people get this far.
**No button name on these pages is confirmed: write each one down.**

- [ ] `facebook.meta_publish/go_on`, `facebook.meta_ads/go_on` → `public/connect-guide/facebook.meta_publish/go_on.webp`
  - Open: www.facebook.com, after signing in
  - On screen: ScaleX's name, your name, the button that goes on
  - Before the shot: sign in
  - Cover: your name and picture
  - Marks: 1 the button that goes on
  - Creates something: no
- [ ] `facebook.meta_publish/pick` → `public/connect-guide/facebook.meta_publish/pick.webp`
  - Open: the next window
  - On screen: the Pages, the test Page ticked, the button that goes on
  - Before the shot: go on, tick the test Page
  - Cover: every Page's name and picture
  - Marks: 1 the Page, 2 the button that goes on
  - Creates something: no
- [ ] `facebook.meta_ads/pick` → `public/connect-guide/facebook.meta_ads/pick.webp`
  - Open: the same window, from Meta ads
  - On screen: the ad accounts, the test one ticked
  - Before the shot: go on, tick the test ad account
  - Cover: every ad account's name and number
  - Marks: 1 the ad account, 2 the button that goes on
  - Creates something: no
- [ ] `facebook.meta_publish/permissions` → `public/connect-guide/facebook.meta_publish/permissions.webp`
  - Open: the last window
  - On screen: what ScaleX will be able to do, each with a switch on, the button that saves
  - Before the shot: go on; don't press the last button
  - Cover: your name, the Page's name
  - Marks: 1 the button that saves
  - Creates something: no; the button afterwards gives ScaleX's app access to the test Page
- [ ] `facebook.meta_ads/permissions` → `public/connect-guide/facebook.meta_ads/permissions.webp`
  - Open: the last window, from Meta ads
  - On screen: the same for the ad account
  - Before the shot: go on; don't press the last button
  - Cover: your name, the ad account's name
  - Marks: 1 the button that saves
  - Creates something: no; the button afterwards gives ScaleX's app access to the test ad account

## 8. Instagram

A test account. `account` and `switch` need one that is still personal: once
switched, those two pages are gone. On a phone they are in Instagram's own app and
have their own pictures.

- [ ] `instagram/account`, `instagram_service/account` → `public/connect-guide/instagram/account.webp`
  - Open: instagram.com
  - On screen: the menu "More" open with "Settings" in it
  - Before the shot: press More
  - Cover: the account's name and picture, the photos
  - Marks: 1 More, 2 Settings
  - Creates something: no
- [ ] `instagram/switch`, `instagram_service/switch` → `public/connect-guide/instagram/switch.webp`
  - Open: instagram.com, Settings, Account type and tools
  - On screen: the line "Switch to professional account"
  - Before the shot: open Settings, then Account type and tools; don't press the line
  - Cover: the account's name and picture
  - Marks: 1 Switch to professional account
  - Creates something: no. Pressing it changes the account and makes a private one public
- [ ] `instagram/account.phone` → `public/connect-guide/instagram/account.phone.webp`
  - Open: Instagram's app on a phone, your profile
  - On screen: the profile with the three lines at the top right
  - Before the shot: nothing
  - Cover: the account's name, picture, counts and photos; the phone's own bar
  - Marks: 1 the three lines
  - Creates something: no
- [ ] `instagram/switch.phone` → `public/connect-guide/instagram/switch.phone.webp`
  - Open: Instagram's app, the three lines, Account type and tools
  - On screen: the line "Switch to professional account"
  - Before the shot: press the three lines, then Account type and tools; don't press the line
  - Cover: the account's name, the phone's own bar
  - Marks: 1 Switch to professional account
  - Creates something: no, as above
- [ ] `instagram/permissions` → `public/connect-guide/instagram/permissions.webp`
  - Open: www.instagram.com, from ScaleX's button for Instagram
  - On screen: ScaleX's name, the account's name, what is asked, the button that agrees. **Its name is not confirmed: write it down**
  - Before the shot: sign in; don't press the button
  - Cover: the account's name and picture
  - Marks: 1 the button that agrees
  - Creates something: no; the button afterwards gives ScaleX's app access

### Through the posting service

ScaleX's button "Connect Instagram", "Connect Facebook Page" or "Connect TikTok", where the server has the
service's key (TASKS-TEDI 144). These windows name the service, not ScaleX.

- [ ] `instagram_service/permissions` → `public/connect-guide/instagram_service/permissions.webp`
  - Open: www.instagram.com, from ScaleX's button for Instagram
  - On screen: the service's name, the account's name, what is asked, the button that agrees. **None of the three is confirmed: write them down**
  - Before the shot: sign in; don't press the button
  - Cover: the account's name and picture
  - Marks: 1 the button that agrees
  - Creates something: no; the button afterwards gives the posting service access
- [ ] `facebook_service/go_on` → `public/connect-guide/facebook_service/go_on.webp`
  - Open: www.facebook.com, after signing in
  - On screen: "Social Media Connector" and your own name, the button that goes on
  - Before the shot: sign in; don't press the button
  - Cover: your name and picture
  - Marks: 1 the button that goes on
  - Creates something: no
- [ ] `facebook_service/permissions` → `public/connect-guide/facebook_service/permissions.webp`
  - Open: the next window
  - On screen: the list with the test Page ticked, the button that goes on. **The order of the lists is not confirmed: write it down**
  - Before the shot: tick the test Page; don't press the button
  - Cover: your name, the Page's name
  - Marks: 1 the Page, 2 the button that goes on
  - Creates something: no; the button at the end gives the posting service access to the test Page
- [ ] `facebook_service/account` → `public/connect-guide/facebook_service/account.webp`
  - Open: the service's own page, after Facebook's last window. **Its address is not confirmed: write it down**
  - On screen: the list of Pages, one chosen, the button that confirms
  - Before the shot: agree on Facebook's page; don't press the button
  - Cover: the Pages' names
  - Marks: 1 the Page, 2 the button that confirms
  - Creates something: yes, the permission given on Facebook's page
- [ ] `tiktok_service/sign_in` → `public/connect-guide/tiktok_service/sign_in.webp`
  - Open: TikTok's page, from ScaleX's button for TikTok. **Its address is not confirmed: write it down**
  - On screen: the ways to sign in
  - Before the shot: sign out of TikTok first; type nothing
  - Cover: nothing
  - Marks: 1 the ways to sign in
  - Creates something: no
- [ ] `tiktok_service/permissions` → `public/connect-guide/tiktok_service/permissions.webp`
  - Open: the next window. **Its address is not confirmed: write it down**
  - On screen: the service's name, the account's name and picture, what is asked, the button that agrees. **None of them is confirmed: write them down**
  - Before the shot: sign in; don't press the button
  - Cover: the account's name and picture
  - Marks: 1 the button that agrees
  - Creates something: no; the button afterwards gives the posting service access

## 9. TikTok

Posting needs a test TikTok account, ads a TikTok for Business login with its inbox
open. Neither page opens until TikTok's keys are on the server (task 119).

- [ ] `tiktok_publish/permissions` → `public/connect-guide/tiktok_publish/permissions.webp`
  - Open: www.tiktok.com, from ScaleX's button for TikTok
  - On screen: ScaleX's name, the account, what is asked, the button that agrees. **Its name is not confirmed: write it down**
  - Before the shot: sign in; don't press the button
  - Cover: the account's name and picture
  - Marks: 1 the button that agrees
  - Creates something: no; the button afterwards gives ScaleX's app access
- [ ] `tiktok_ads/sign_in` → `public/connect-guide/tiktok_ads/sign_in.webp`
  - Open: business-api.tiktok.com, from ScaleX's button for TikTok ads
  - On screen: TikTok for Business asking who you are. **Not confirmed that this page comes**
  - Before the shot: be signed out of TikTok for Business
  - Cover: any email filled in by the browser
  - Marks: 1 the email box, 2 the password box, 3 the button that signs in
  - Creates something: no
- [ ] `tiktok_ads/permissions` → `public/connect-guide/tiktok_ads/permissions.webp`
  - Open: business-api.tiktok.com, after signing in
  - On screen: ScaleX's name, the list ticked, TikTok's terms, "Confirm"
  - Before the shot: sign in, tick what is asked; don't press Confirm
  - Cover: the login's name and email
  - Marks: 1 the terms, 2 Confirm
  - Creates something: no
- [ ] `tiktok_ads/code` → `public/connect-guide/tiktok_ads/code.webp`
  - Open: the window that Confirm opens
  - On screen: the email partly hidden, "Send Code", the box, "Confirm"
  - Before the shot: press Confirm; don't send the code yet
  - Cover: the email
  - Marks: 1 Send Code, 2 the box, 3 Confirm
  - Creates something: no; the code and Confirm afterwards give ScaleX's app access
- [ ] `tiktok_ads/start` → `public/connect-guide/tiktok_ads/start.webp`
  - Open: your own inbox
  - On screen: TikTok's email with the code
  - Before the shot: press Send Code
  - Cover: **the code**, the address, every other email. Better: leave this one without a picture, every inbox looks different
  - Marks: 1 the code
  - Creates something: no

## 10. The steps that happen in ScaleX, in a folder or at the bank

In ScaleX the step stands beside the real form already, so a picture adds little.
Take them last, from a test business.

- [ ] `google_ads/account` → `public/connect-guide/google_ads/account.webp`
  - Open: ScaleX, Connections, Google Ads, after the sign-in
  - On screen: the list of ad accounts, one chosen, "Connect this ad account"
  - Before the shot: agree on Google's page
  - Cover: the accounts' names and numbers
  - Marks: 1 the account, 2 Connect this ad account
  - Creates something: yes, the permission given on Google's page
- [ ] `google_business_reviews/account` → `public/connect-guide/google_business_reviews/account.webp`
  - Open: ScaleX, Connections, Google Business Profile, after the sign-in
  - On screen: the list of locations, one chosen, "Read this location's reviews"
  - Before the shot: agree on Google's page
  - Cover: the names and addresses
  - Marks: 1 the location, 2 Read this location's reviews
  - Creates something: yes, the permission given on Google's page
- [ ] `facebook.meta_publish/account` → `public/connect-guide/facebook.meta_publish/account.webp`
  - Open: ScaleX, after Facebook's last window
  - On screen: the list of Pages, one chosen, "Allow and connect this Page"
  - Before the shot: agree on Facebook's page
  - Cover: the Pages' names
  - Marks: 1 the Page, 2 Allow and connect this Page
  - Creates something: yes, the permission given on Facebook's page
- [ ] `facebook.meta_ads/account` → `public/connect-guide/facebook.meta_ads/account.webp`
  - Open: ScaleX, after Facebook's last window
  - On screen: the list of ad accounts, one chosen, "Allow and connect this ad account"
  - Before the shot: agree on Facebook's page
  - Cover: the names and numbers
  - Marks: 1 the ad account, 2 Allow and connect this ad account
  - Creates something: yes, the permission given on Facebook's page
- [ ] `ga4/file`, `search_console/file` → `public/connect-guide/ga4/file.webp`
  - Open: ScaleX, Connections, Google Analytics, "Choose the file"
  - On screen: the computer's own window with the .json file chosen
  - Before the shot: press Choose the file
  - Cover: other files, the folder path with your name, **the key's id in the file's name**: call the file scalex-reader.json
  - Marks: 1 the file, 2 Open
  - Creates something: no
- [ ] `bank_statement/file` → `public/connect-guide/bank_statement/file.webp`
  - Open: ScaleX, the bank statement, "Choose the file"
  - On screen: the same window with the .csv file chosen
  - Before the shot: press Choose the file
  - Cover: other files, the folder path, the account number in the file's name
  - Marks: 1 the file, 2 Open
  - Creates something: no
- [ ] `bank_statement/currency` → `public/connect-guide/bank_statement/currency.webp`
  - Open: ScaleX, the bank statement
  - On screen: the file's name and "Currency of the account" under it, filled in
  - Before the shot: choose a made-up file
  - Cover: the file's name if it holds a number
  - Marks: 1 the currency box
  - Creates something: no
- [ ] `ga4/file.mac`, `search_console/file.mac`, `bank_statement/file.mac`: the same window on a Mac, if one is at hand
      → `public/connect-guide/ga4/file.mac.webp`, `public/connect-guide/bank_statement/file.mac.webp`; the same cover
      and marks; creates nothing

**No picture is needed** for typing the word of consent: ScaleX's own form is shown
itself. These are `google_ads/word`, `google_business_reviews/word`,
`facebook.meta_publish/word`, `facebook.meta_ads/word`, `instagram/word`,
`instagram_service/word`, `facebook_service/word`, `tiktok_service/word`, `tiktok_publish/word`
and `tiktok_ads/word`.

**No picture can be right for everyone** at the bank: every bank's site is
different, and a real one shows a real account. `bank_statement/start`,
`bank_statement/period` and `bank_statement/format` stay in words, unless the owner
picks one bank, says so in the picture's own words (`alt_key`), and agrees to it.

## 11. Square, last or not at all

Square's own token opens the whole account and can't be limited, and ScaleX, which
takes only reading, will most likely refuse it. A picture would lead people into a
refusal, so the spec says not to
(`specs/connect-screens-shops-and-devices-v1.md`, section 4). Wait for the sign-in
with Square; only if the owner wants these anyway:

- [ ] `square/start` → `public/connect-guide/square/start.webp`
  - Open: developer.squareup.com/apps
  - On screen: "Applications" with one named ScaleX
  - Before the shot: make an application named ScaleX if there is none
  - Cover: other applications, the account's name
  - Marks: 1 the application
  - Creates something: yes, an application, if there was none
- [ ] `square/credentials` → `public/connect-guide/square/credentials.webp`
  - Open: developer.squareup.com, the application, Credentials
  - On screen: "Sandbox" and "Production" at the top
  - Before the shot: open the application; **don't show any token**
  - Cover: the application's ID, every token
  - Marks: 1 Production
  - Creates something: no
- [ ] `square/copy_key` → `public/connect-guide/square/copy_key.webp`
  - Open: the same page, on Production
  - On screen: "Production Access token", hidden, with "Show"
  - Before the shot: press Production; **don't press Show**
  - Cover: the application's ID
  - Marks: 1 Show
  - Creates something: no
