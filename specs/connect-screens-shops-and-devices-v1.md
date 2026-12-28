# Connection screens: shops, till, bank file, NAV, and devices (v1)

What an owner meets, in order, from ScaleX's own Connect button to "connected", for Shopify (reading, and the
separate one for changes), Stripe, Square, WooCommerce, the bank statement file and the Hungarian NAV connection.
Section 8 is about devices and browsers, for **every** connection, the Google, Meta and TikTok ones included.
The other platforms' screens are in `connect-screens-google-meta-tiktok-v1.md`.

Checked on 27 December 2026 by reading the web and ScaleX's code. **Nobody signed in anywhere for this.** So a screen
here is what the platform's own page says, not what somebody saw while doing it.

## 0. How to read this

**Marks on each screen**

| Mark | Meaning |
| --- | --- |
| **seen** | Seen on the official page: the names come from the platform's own help page or manual, read in full. |
| **not confirmed** | No official page read says so. It comes from a search result, another firm's guide, or is a gap. Don't give its names in a guide as if they were certain. |
| **ScaleX** | Our own screen, read in the code. |

Letters in square brackets, like [S1], point to the source in section 9.

**The columns.** "Fix id" is the walk step's id: a refused key sends the owner back to it (`components/connections/fix.ts`:
`start`, `make_key`, `permissions`, `copy_key`, `reader`, `install`, `number`, `address`, `account`, `sign_in`).
An id in *italics* is not in that list and is only a suggestion. "One thing" is the only thing to press, type or copy
on that screen.

**No page says what a title looks like in the owner's language unless it is written here.** The platforms' screens
follow the language of the person's account, so an owner may read other words than these. Section 8.8 says what to do.

### 0.1 What must change in ScaleX, most important first

These came out of comparing the screens with what ScaleX says today. Nothing in the code was changed for this file.

1. **Shopify: a whole step is missing.** An app made on or after **10 December 2026** can't read orders until its owner
   has asked for "protected customer data" access [S4, S5]. ScaleX checks only the scopes when it connects, so it would
   say "connected" and the first reading of orders would fail. `setup-steps.ts` and the `steps.shopify` words need the
   step (1.1, screen 9), and `connect()` or the first sync needs a sentence for Shopify's answer
   "not approved to access the Order object" (1.3).
2. **NAV: the guide's step 5 is wrong and its screens have moved.** The owner **chooses** the technical user's password
   before saving; NAV doesn't show it afterwards. Users are now managed in NAV Felhasználókezelő (uam.nav.gov.hu), and
   there are screens the six steps skip (section 7). `lib/connectors/nav/guide.ts` and the six screenshots should follow
   section 7 before anybody takes them.
3. **Square: today's way probably ends in a refusal.** Square's own token opens the whole account; ScaleX accepts only
   permissions to read. Don't take pictures of it. The proper way is a "Sign in with Square" (section 4.4).
4. **Bank file: lines above the header row stop the import.** Some banks put the account's name and the period above
   the column names; ScaleX then says "no date column found". Either skip such lines in `lib/balance/import.ts`, or
   tell the owner how to delete them (6.3).
5. **Shopify: Release is pressed twice.** After **Release** a second window asks for an optional name and has its own
   **Release** [S2]. The step says it once.
6. **WooCommerce: a shop with no key yet shows "Create an API key", not "Add key"** [W1]. The step names only the second.
7. **Stripe: the box's grey example shows a test key** (`rk_test_…`) while the owner needs a live one. It lives in
   `lib/connectors/credentials.ts`, which was not touched: a person has to decide that change.
8. **Square's Environment box is free text**: anything other than "sandbox" counts as production. A choice of two would
   leave nothing to mistype. Same file, same remark.

### 0.2 Which connections are the easy ones

| Connection | Screens outside ScaleX | How it ends | On a phone |
| --- | --- | --- | --- |
| Stripe | 7 | one key, copied | not sensible |
| WooCommerce | 4 | two keys, copied | possible, awkward |
| Bank statement | 2 to 4, by bank | a file, chosen | possible |
| Shopify, reading | 12 | an ID and a secret, copied | not sensible |
| Shopify, changes | 8 | an ID and a secret, copied, and a typed word | not sensible |
| NAV | 8 to 11 | a user name and a key copied, a password the owner chose | no: a computer, with the phone beside it |
| Square | 3 | a token ScaleX will probably refuse | don't offer |

### 0.3 The same start and end for all of them (ScaleX)

1. **/connections**, panel **Platforms**: the platform's name with a **Connect** button. An owner with some connected
   already may first press **Connect another platform**.
2. The card opens: the numbered steps, the boxes, and the button **Connect** with the platform's name. It says that
   everything entered is encrypted before it is stored and never shown again.
3. The platform's page opens **in a new tab**, so ScaleX stays open in the first one. That is worth saying in the guide:
   an owner who thinks ScaleX has gone only has to look at the tabs at the top (on a phone, the tabs button).
4. After pressing, the button reads "Checking…". Then the platform's name "is connected", and the first figures are read.
   If not, a sentence in the card says why, and "Step N puts this right" takes the owner back.

---

## 1. Shopify, reading

Needs: the store owner's Shopify login, or one with a role that may create apps (1.2). A computer.
What it gives ScaleX: `read_orders` and `read_products`, and `read_customers` only if the owner wants it.

### 1.1 The screens in order

| # | Fix id | Address | Title at the top | What the owner sees | One thing | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | ScaleX /connections | Shopify, read-only | The numbered steps and three boxes: Store address, Client ID, Client secret | press the link **dev.shopify.com/dashboard** | A new tab: Shopify's sign-in, or screen 2 if already signed in | ScaleX |
| 2 | `start` | dev.shopify.com/dashboard | Dev Dashboard (exact title not confirmed) | A menu on the left with **Apps** in it. The organization has to be the one the store is in | press **Apps**, then **Create app**, top right | A page asking how to start | seen [S1] |
| 3 | *`name`* | same site | Create app (exact title not confirmed) | A choice between starting with Shopify's command line and **Start from Dev Dashboard**, with a box for the name | type **ScaleX**, press **Create** | The new app's version form | seen [S1] |
| 4 | *`app_url`* | the app, **Versions** | the form for a new version | Sections **URLs**, **Webhooks API Version**, **Access** | type `https://shopify.dev/apps/default-app-home` in **App URL**. Leave **Allowed redirection URL(s)** empty and the webhooks version as it is | Same page, further down | seen [S1, S2] |
| 5 | `permissions` | same page, **Access** | same | The box **Scopes** | type `read_orders,read_products` in **Scopes** | Same page | seen [S1, S2] |
| 6 | *`release`* | same page | same | The button **Release** | press **Release** | A small window with a version name and a message, both optional | seen [S2] |
| 7 | *`release`* | same page, the window | not confirmed | Two optional boxes and a second **Release** | press **Release** again | The list of versions by date, the newest marked active | seen [S2] |
| 8 | *`customer_data`* | the app, **Settings** | Settings | A part called **Access requests**, with **Protected customer data access** in it | press **Manage** | The page of protected data | seen [S4, S5] |
| 9 | *`customer_data`* | the app, protected customer data | Protected customer data access | Kinds of data to choose. It may already say **Included by default**: then there is nothing to do | choose the first level, **customer data** (it covers orders), press **Request access** | Granted at once for an app of your own; no review and no wait | seen [S4, S5] |
| 10 | `install` | the app's front page | the app's name | A card **Installs** with **Install app** at its top (also in the three-dot menu on the app's row in the list) | press **Install app** | A new tab: a list of stores | seen [S1] |
| 11 | `install` | Shopify admin, new tab | **Install app** | The store to pick, then what the app may see and which areas it reaches | pick the store, press **Install** | The app opens in the admin. A nearly empty page is right: the app has no screen of its own | seen [S1, S2]; the empty page not confirmed |
| 12 | `copy_key` | back to the app, **Settings** | Settings | A card **Credentials**: **Client ID** in plain sight, **Client secret** hidden | copy **Client ID** into ScaleX, then show and copy **Client secret** | The two boxes in ScaleX are filled | seen [S1] |
| 13 | `address` | the store's admin, **Settings**, **Domains** | Domains | The store's addresses, one ending in **.myshopify.com** | copy that one into **Store address** | ScaleX's third box is filled | seen [S9] |
| 14 | *`connect`* | ScaleX | Shopify, read-only | Three filled boxes | press **Connect Shopify** | "Checking…", then "Shopify is connected." | ScaleX |

**Screens 8 and 9 are new, and only one level is needed.** The first level is customer data as a whole, which orders
and abandoned checkouts fall under. The second is a customer's name, address, email and phone. ScaleX needs the second
(email) only when the owner added `read_customers`. Asking for less is right: Shopify asks for the least that does the job.

**Two things Shopify's address box accepts in ScaleX**: the `.myshopify.com` address, or the whole address of the admin
page (`admin.shopify.com/store/` and the name). So an owner who can't find Domains may copy the admin's address from
the address bar. The store's own domain (www.their-shop.com) is refused.

### 1.2 How the screens can differ

| What is different | How the owner recognises it | What to do | Mark |
| --- | --- | --- | --- |
| Coming from the shop's admin | They are at admin.shopify.com, not dev.shopify.com | **Settings**, **Apps**, **Develop apps**. If the Dev Dashboard doesn't open by itself: **Build apps in Dev Dashboard**. Or: press the store's name, then **View Dev Dashboard** | seen [S2, S3] |
| The shop has an older app of its own | **Develop apps** shows a list of "legacy custom apps" instead of the Dev Dashboard | Leave the old app. Press **Build apps in Dev Dashboard**. New apps can't be made in the admin since 1 January 2026 | seen [S2] |
| No right to create apps | The page says **No developer access yet.** | The store's owner opens the person's profile in the admin's users and gives the role **App developer**. The owner and an **Organization administrator** have it already. On Shopify Plus, a role of its own with **Build and manage apps** works too | seen [S6, S7] |
| A helper from outside the shop (collaborator) | No access, or **403: Forbidden** | A collaborator can't open the Dev Dashboard at all. The owner has to do it, or add the person as staff | seen [S7] |
| The older permission "Develop" | They were allowed before and now aren't | The old **App development**, **Develop** permission doesn't open the Dev Dashboard. Same remedy: **App developer** | seen [S7] |
| Several organizations (another shop, or a partner account) | The name at the top isn't the shop's. The app's stores list doesn't show their store | Use the organization switcher before pressing **Create app**. An app made in the wrong one can't be moved: make it again in the right one | seen [S7, S8]; "can't be moved" not confirmed |
| Email never confirmed | **Verify your email** | Open Shopify's email, press its link, then load the page again | seen [S7] |
| It opens on **Stores**, not on the front page | The left menu starts at Stores | The role covers stores but not apps: ask for **App developer** | seen [S3] |
| Another language | Other words for Apps, Settings, Install | The scopes, the App URL and the words "Client ID" stay as they are. Whether the Dev Dashboard itself is translated: not confirmed | not confirmed |
| A phone browser, or Shopify's app | A narrow page, or no Dev Dashboard at all | Use a computer. Shopify describes the way in only for a computer | seen [S3] for "computer only"; the rest not confirmed |

### 1.3 The usual ways it goes wrong

| What ScaleX shows (its own sentence, shortened) | What happened | Way out | Fix id |
| --- | --- | --- | --- |
| the app isn't installed on this store | Screens 10 and 11 were skipped, or another store was picked | **Install app**, pick this store | `install` |
| the app and the store are in different Shopify organizations | The app was made in another organization | Switch organization and make the app again there | `start` |
| no app has this client ID | The app's number was copied instead (a Client ID isn't only digits), or part of it is missing | Copy **Client ID** again from **Credentials** | `copy_key` |
| the client ID or client secret wasn't accepted | A character was lost, or the secret was changed in Shopify | Copy both again | `copy_key` |
| there's no store at this address / enter the store address that ends in .myshopify.com | The shop's own domain was entered, or the name is mistyped | Take it from **Settings**, **Domains** | `address` |
| the app needs … In its Versions, add it under Scopes | A scope is missing, or it was added but not released, or released but not accepted by the store | Add it, **Release** twice, then open the app in the Shopify admin and accept the change. Then connect again | `permissions` |
| the app may do more than ScaleX allows | A scope beyond reading was added | Take it out of **Scopes**, **Release**, open the app once in the admin | `permissions` |
| **No sentence today.** Shopify's answer: the app "is not approved to access the Order object" (Shopify's wording, the object varies) | Screens 8 and 9 were skipped | **Settings**, **Access requests**, **Manage**, **Request access**. Then **Sync now** in ScaleX | *`customer_data`* |

Also met, on Shopify's side:

- **An install link that no longer works.** Links expire after 7 days: press **Install app** again [S2].
- **A new scope that changes nothing.** Releasing isn't enough: the store has to accept. For an app made in the Dev
  Dashboard, opening it in the admin brings the question. For one moved over from the admin, its page there shows a
  banner "New access requested", then **Review access**, **Update** (Shopify staff in their forum, 26 November 2026 [S10]).
- **The secret was shown to somebody.** It can be replaced in the app's settings; exact names not confirmed.

---

## 2. Shopify, changes

A **second app**, never the reading one with more ticked: ScaleX refuses an app that may do more than it should.
Needs: the same login as section 1. It may change products and the shop's pages, and nothing else: never the checkout,
payments, orders, customers, shipping or taxes.

### 2.1 The screens in order

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | ScaleX /connections, in Shopify's row | Shopify store changes | What may change and what never can; the button **Grant** | press **Grant** | The steps, three boxes and a box to type a word in | ScaleX |
| 2 | `start` | dev.shopify.com/dashboard | as 1.1, screen 2 | **ScaleX** from section 1 may already be in the list: leave it alone | press **Create app** | as 1.1 | seen [S1] |
| 3 | *`name`* | same | as 1.1, screen 3 | Box for the name | type **ScaleX changes**, press **Create** | The version form | seen [S1] |
| 4 | *`app_url`* | the app, **Versions** | as 1.1, screen 4 | as 1.1 | the same **App URL** | Same page | seen [S1] |
| 5 | `permissions` | same, **Access** | same | **Scopes** | type `write_products,write_online_store_pages` | Same page | seen [S1] |
| 6 | *`release`* | same | same | **Release**, then the small window | press **Release**, twice | The list of versions | seen [S2] |
| 7 | `install` | the app, then the admin | **Install app** | The store, and that the app may **edit** products and pages. That word is right here | pick the store, press **Install** | The app opens | seen [S1, S2]; "edit" not confirmed |
| 8 | `copy_key` | the app, **Settings** | Settings | **Credentials**. Check the app's name at the top: it must be the changes one | copy **Client ID**, then **Client secret** | Boxes filled | seen [S1] |
| 9 | `address` | the admin, **Settings**, **Domains** | Domains | as 1.1 | copy the `.myshopify.com` address | Box filled | seen [S9] |
| 10 | *`consent`* | ScaleX | Shopify store changes | "To confirm, type" and a word (in English, **allow**; each language has its own) | type the word, press **Allow and connect** | "… is connected, and your consent is on record." | ScaleX |

**The customer data step isn't needed here.** Products and pages aren't customer data [S5].

### 2.2 What differs, and what goes wrong

Everything in 1.2 and 1.3 holds, and:

| What the owner notices | What happened | Way out | Fix id |
| --- | --- | --- | --- |
| "the app may do more than ScaleX allows" | The reading app's ID was used with writing added, or orders and customers were added here | Make the second app with only the two scopes | `permissions` |
| "the app needs …" | The ID and secret are the reading app's | Copy them from **ScaleX changes** | `copy_key` |
| **Allow and connect** stays pale | The word isn't typed as shown | Type it exactly, in the language ScaleX is in | *`consent`* |
| Two apps with the same name | Both were called ScaleX | Open each: the one with the two `write_` scopes is the one for changes | `copy_key` |

---

## 3. Stripe

Needs: a Stripe login with the role Administrator, Super Administrator, Developer or the account's owner, and the phone
that gets its codes. A computer. What ScaleX reads: one list, the balance transactions (sales, refunds and fees).

### 3.1 The screens in order

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | ScaleX /connections | Stripe, read-only | Steps and the one box, **Restricted key** (Stripe's older name for this key) | press the link **dashboard.stripe.com/apikeys** | Stripe's sign-in, or screen 2 | ScaleX |
| 2 | `start` | dashboard.stripe.com/apikeys | API keys | A list of keys. If keys starting `pk_test_` and `sk_test_` show, this is a sandbox: change to live mode first | press **Create secret key** | **Choose how you'll use this key** | seen [T1] |
| 3 | `make_key` | same | **Choose how you'll use this key** | Several answers: your own integration, somebody else's product, an AI agent | choose the one for a **third-party** plugin or service (its exact words not confirmed). Not the one that gives an AI agent access: that is something else | **Assign permissions to your key** | seen [T1] |
| 4 | `permissions` | same | **Assign permissions to your key** | Four kinds: a ready template, custom permissions, two kinds of full access | choose **custom permissions** | A long list, every line at **None** | seen [T1, T2] |
| 5 | `permissions` | same | same | The box **Search by resource or endpoint** | type **balance** in the box, and set the balance transactions line to **Read** (the permission Stripe calls `balance_read`). Leave every other line at **None** | **Name and review your key** | seen [T2, T3]; how the line is written on the screen not confirmed |
| 6 | *`create`* | same | **Name and review your key** | A name, an optional note, and what the key may do. It must say read, once | type **ScaleX**, press **Create key** | A window asking for the two-factor code | seen [T1, T2] |
| 7 | *`create`* | same | two-factor check, exact title not confirmed | A box for the code from the phone, or a question for a passkey | type the code | The new key | seen [T2] |
| 8 | `copy_key` | same | API keys | The new key, starting `rk_live_`. Shown **once** | press the key to copy it | Back to ScaleX's tab | seen [T1] |
| 9 | `copy_key` | ScaleX | Stripe, read-only | The box | paste, press **Connect Stripe** | "Stripe is connected." | ScaleX |

### 3.2 How the screens can differ

| What is different | How the owner recognises it | What to do | Mark |
| --- | --- | --- | --- |
| Older layout | A button **Create restricted key** in place of **Create secret key**, and the name asked for before the permissions | The same key under its older name. Press it, name it, set the same one line to Read | seen [T1, T2] for the old name; the button's words not confirmed |
| Another order | The box **Key name** comes before the permissions | Fill the name first; nothing else changes. Two of Stripe's own pages show two orders | seen [T1, T2] |
| A sandbox (practice) | A coloured strip at the top (not confirmed), keys with `test` in them | Switch to live mode on the same page. A test key gives ScaleX only practice sales | seen [T1] |
| An account that isn't activated | Stripe asks for business details before live mode can be used | Finish Stripe's own form at dashboard.stripe.com/account/onboarding. There are no real sales to read before that anyway | seen [T5] |
| No role for it | No **Create secret key** button | Ask an administrator. Analyst, View only, Support, Accountant and IAM Administrator can't make keys; sandbox roles can't make live ones | seen [T4] |
| A company with several Stripe accounts | An extra screen **Set the key scope** with **Organization level** and **Account level** | Choose **Account level** and the shop's account. A key starting `sk_org_` is refused by ScaleX | seen [T1] |
| Another language | Stripe follows the account's language | The key still starts with `rk_live_`: that is the check | not confirmed |
| A phone, or Stripe's app | A long list in a narrow page; no keys page in the app | Use a computer. Whether the app can make keys: not confirmed | not confirmed |

### 3.3 The usual ways it goes wrong

| What ScaleX shows | What happened | Way out | Fix id |
| --- | --- | --- | --- |
| "that is a full-access secret key, which can move money …" | The key starts with `sk_`: full access was chosen, or the standard key was copied | Make another with **custom permissions**. The full key was pasted into a box: if in doubt, replace it in Stripe (⋯, **Rotate key**) | `make_key` |
| "that is a publishable key …" | The `pk_` key at the top of the list was copied | Copy the one named ScaleX | `copy_key` |
| "that doesn't look like a Stripe key with custom permissions" | Part of the key, or the note was copied | Copy it again. If it is hidden by now: make a new one | `copy_key` |
| "that key was not accepted. It may be mistyped, revoked, or expired" | As said | Make a new one | `make_key` |
| "the key is missing a read permission. Stripe says: …" | The one line is still at None, or another line was set | In the list of keys: ⋯, **Edit key**, set it to Read. The key stays the same | `permissions` |
| "This key is from Stripe's sandbox, so it shows only test sales." | `rk_test_` | Live mode, new key | `start` |
| Nothing wrong in Stripe, still refused | The account only lets known internet addresses use its keys (**access policies**) | The person who set the policy has to allow ScaleX's address, or make this key an exception | *none* |

Stripe never shows a live key twice. The guide should say so **before** the owner leaves the page, not after.

---

## 4. Square

**Read this first: no pictures of this one yet.** Square's own token opens the whole account and can't be limited [Q1].
ScaleX accepts only permissions to read, so an owner who does everything right will probably still be refused. The steps
are here so that the fault is known, and because the page around them is the same one a proper sign-in would be set up on.

### 4.1 The screens in order

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | ScaleX /connections | Square, read-only | Steps, and boxes **Access token** and **Environment** | press the link **developer.squareup.com/apps** | Square's sign-in | ScaleX |
| 2 | `start` | developer.squareup.com/apps | Applications | The applications made so far, and a tile with a plus | open the application. None yet: press the plus and type **ScaleX** | The application's page | seen [Q2, Q3]; the plus tile from a search result |
| 3 | `copy_key` | the application, **Credentials** | Credentials | At the top, **Sandbox** and **Production** | press **Production** | The production boxes | seen [Q1, Q3] |
| 4 | `copy_key` | same | same | **Production Access token**, hidden | press **Show**, copy | Back to ScaleX | seen [Q1] |
| 5 | `copy_key` | ScaleX | Square, read-only | Two boxes | paste, type **production**, press **Connect Square** | Most likely the refusal below | ScaleX |

### 4.2 How the screens can differ

| What is different | How the owner recognises it | What to do | Mark |
| --- | --- | --- | --- |
| Never been there before | A form: name, email, password, country, terms, business name, application name | With a Square login already: sign in, don't sign up again. The new application opens by itself at the end | seen [Q2] |
| The account can't take live payments yet | Production has nothing to read | Square's own activation at squareup.com/activation | seen [Q2] |
| Signed in as staff | No applications, or an error | The owner's login. Which roles may open it: Square's page doesn't say | not confirmed |
| Some accounts have the developer pages switched off | An error on opening the console | Square's support switches it on (one forum case, July 2026) | not confirmed |
| A phone | A page made for a computer | Don't | not confirmed |

### 4.3 The usual ways it goes wrong

| What ScaleX shows | What happened | Way out |
| --- | --- | --- |
| The permissions go beyond reading (ScaleX's refusal) | The token is Square's own, which can do everything | None today. The guide should say so before the owner starts, not after |
| "Square didn't accept the access token. It may have been revoked, or be for the other environment" | The sandbox token was copied, or production wasn't typed | **Production** at the top, copy again |
| "that doesn't look like a Square access token" | The **Application ID** or **Application secret** was copied: they are on the same page | Copy the one named **Production Access token** |
| "the account has no locations to read" | The Square account has no shop set up | Set up a location in Square first |

### 4.4 The proper way, when it is built

"Sign in with Square" (OAuth): the owner presses one button in ScaleX, signs in on Square's page, reads the list of
what ScaleX may see, and agrees. No token is copied. It needs a Square application of ScaleX's own [Q4]. Square's page
doesn't give its buttons' names, so nobody should describe that screen from this file. The owner ends it in the Square
Dashboard: **Settings**, **App integrations**, the three dots, **Disconnect App** [Q5].

---

## 5. WooCommerce

Needs: an administrator login to the shop's WordPress. What ScaleX gets: a key that can only read.
**Every address here is on the owner's own site**: `https://their-shop.com/wp-admin`. A link can't be given in general,
only built from the address the owner typed.

### 5.1 The screens in order

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | ScaleX /connections | WooCommerce, read-only | Steps and boxes **Store address**, **Consumer key**, **Consumer secret** | open the shop's WordPress in another tab | WordPress's sign-in or its Dashboard | ScaleX |
| 2 | *`permalinks`* | wp-admin, **Settings**, **Permalinks** | Permalink Settings (title not confirmed) | A list of ways to write addresses | if **Plain** is chosen, choose **Day and name** or another, and save. Anything else: change nothing | Same page | seen [W1] |
| 3 | `make_key` | wp-admin, **WooCommerce**, **Settings**, tab **Advanced**, **REST API** | REST API | A list of keys, or nothing yet | press **Create an API key** (first key) or **Add Key** | **Key Details** | seen [W1] |
| 4 | `permissions` | same | **Key Details** | **Description**, **User**, **Permissions** | type **ScaleX**, pick yourself, set **Permissions** to **Read**, press **Generate API Key** | The two keys | seen [W1] |
| 5 | `copy_key` | same | **Key Details** | **Consumer Key** (`ck_`), **Consumer Secret** (`cs_`), a QR code, and **Revoke Key** | copy the first into ScaleX, then the second. The secret shows only now | Both boxes filled | seen [W1] |
| 6 | `address` | ScaleX | WooCommerce, read-only | The third box | type the shop's address with `https://`, press **Connect WooCommerce** | "WooCommerce is connected." | ScaleX |

The QR code is for WooCommerce's own phone app: not needed. **Revoke Key** switches the key off: don't press it.

### 5.2 How the screens can differ

| What is different | How the owner recognises it | What to do | Mark |
| --- | --- | --- | --- |
| No **WooCommerce** in the left menu | A WordPress login that isn't administrator or shop manager | Ask the person who looks after the site for an administrator login, or to make the key | not confirmed (other firms' guides) |
| The **User** box offers others | More people work on the site | Pick an administrator. The key can never do more than that person | not confirmed |
| A tab **Legacy API** beside it | Older WooCommerce, or a plugin for it | Leave it. The right one is **REST API** | seen [W1] |
| Permalinks look unfamiliar or the page is missing | The host manages the site | If the shop's product addresses are readable words, it is right already | not confirmed |
| Another language | WordPress's menus are in the site's (or the person's) language | The order in the menu is the same; the keys still start with `ck_` and `cs_` | not confirmed |
| WordPress.com rather than an own host | The menu looks a little different | Same place under WooCommerce, Settings, Advanced | not confirmed |
| A phone browser | The menu is folded behind a button at the top left | It works, but two long keys have to be copied between two tabs: a computer is easier | not confirmed |

### 5.3 The usual ways it goes wrong

| What ScaleX shows | What happened | Way out | Fix id |
| --- | --- | --- | --- |
| "the WooCommerce REST API wasn't found at this address" | Permalinks are at **Plain**, or the address is of a page and not of the shop | Screen 2; then only the front address, like `https://their-shop.com` | *`permalinks`*, then `address` |
| "that key was not accepted. It may be mistyped or revoked" | A lost character, or the address needs (or doesn't need) `www.` | Copy again; open the shop, and copy the address the browser ends up at | `copy_key` |
| "the key is missing a read permission. The store says: …" | **Write** was chosen, or the user has no rights to orders. Or a security plugin answered in the shop's place | **Read**, an administrator as the user. If the store's words talk of a firewall or a block: see below | `permissions` |
| "the consumer key starts with ck_ and the consumer secret with cs_" | The two are swapped | Swap them | `copy_key` |
| "must start with https://" / "must be a full address" | As said | As said | `address` |
| Blocked by a security plugin or by the host (Wordfence, Cloudflare and the like) | Everything is right and it is still refused | The person who looks after the site allows the address path `/wp-json/wc/` for ScaleX. The owner can't fix it alone; the guide should say who to ask | *none* (not confirmed) |

The secret shows once. Lost: press **Add Key** again and make another; then **Revoke Key** on the old one.

---

**Seen live, 28 December 2026** (`verified: true`), in a throwaway WordPress with
WooCommerce at playground.wordpress.net; no key was made. Under **Advanced** the line
is called **REST API keys**. With no key yet the page has both **Add key** and
**Create an API key**. The form is titled **Key details**: **Description**, **User**
(filled in with the one signed in), **Permissions** (stands at **Read**), **Generate API key**.

## 6. The bank statement file

Needs: the bank's website or app, and a **CSV** file with a **balance after every row**. It is not a connection: ScaleX
reads the date and the balance, and adds up the money coming in. Nothing stays signed in.

### 6.1 The screens in order

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | the bank's own site or app | differs | The account and its history | open **Statements**, **Transactions** or **Account history** (names differ) | A choice of dates | not confirmed, differs by bank |
| 2 | *`period`* | same | differs | From and to | choose the last months, up to today. ScaleX takes at most 400 days and 20,000 rows | A choice of file | not confirmed |
| 3 | *`format`* | same | differs | PDF, CSV, sometimes Excel, MT940, CAMT | choose **CSV**. Not PDF, not Excel: ScaleX can't read those | The file lands in **Downloads** (8.1) | not confirmed |
| 4 | *`file`* | ScaleX /connections, **Your own files** | The cash in your bank, from a statement | **The statement (CSV)** with **Choose a file**, and a box to paste into | press **Choose a file**, open Downloads, pick the newest file, press **Open** | The file's name shows | ScaleX; the file window in 8.4 |
| 5 | *`currency`* | same | same | **Currency of the account** | type three letters, like **HUF** | Two questions about dates and amounts: leave both at "Work it out from the file" | ScaleX |
| 6 | *`import`* | same | same | **Import this statement** | press it | "Reading…", then how many rows and days were read, and the last balance | ScaleX |

**Never open the file first.** Excel changes dates, long numbers and leading zeros when it opens a .csv, and saving
puts those changes into the file (8.2).

### 6.2 Some banks

No bank's page read says whether its CSV has a balance on every row. That is the thing to check on a real file.

| Bank | Way to the file | Mark |
| --- | --- | --- |
| Wise | The initials, or a currency's three dots, **Statements and reports**, **Statements**, **Create a statement**; pick the currency, the dates (365 days at most) and **CSV**. Asks for the password. A large one arrives as a zip or by email | seen [B1] |
| Revolut Business | **Home**, the three dots, **Statements**; pick dates and **CSV**. Needs a role that manages the account | not confirmed (search result; page not open to us) |
| OTP (web) | **Számlák, bankkártyák**, **Számlák**, the account, **Dokumentumok**, **Tovább** gives statements; the file type isn't said. The history is under **Tranzakciók** in the app | seen for the way [B2]; CSV not confirmed |
| MBH, for companies | **Számlatörténet** gives CSV and XLSX | not confirmed (app store text and other firms' guides) |
| Erste | The account history as CSV, XLS or XLSX | not confirmed (another firm's list) |
| K&H | The list of transactions as CSV, XLS or XLSX | not confirmed (another firm's list) |
| Raiffeisen | The account history as CSV, XLS or XLSX | not confirmed (another firm's list) |
| Any other | Look for **Export** or **Download** (in Hungarian, **Letöltés** or **Export**) beside the list of transactions, then CSV | not confirmed |

### 6.3 How it can differ, and what goes wrong

| What ScaleX shows, or what the owner sees | What happened | Way out |
| --- | --- | --- |
| "no balance column found …" | The file is a list of transactions without the balance after each | At the bank, take the **statement** rather than the list of transactions, or another file kind. If neither has it, this bank's file can't be used |
| "no date column found …" though there are dates | The bank put lines above the column names (the account's name, the period), or the names are ones ScaleX doesn't know | Open the file in a plain text editor (8.2), copy from the line with the column names to the end, and paste that into **Or paste it here**. The file itself stays as it was |
| "the file needs a header row and one row" | An empty period, or only part was pasted | Longer dates |
| "that file is too large for one import: split it" | Over 2 MB or 20,000 rows | Shorter dates, two imports |
| "dates like 03/04/2026 could be 3 April or 4 March" | It can't be told from the file | Choose **Day first** (Hungary and most of Europe) or **Month first** |
| "the rows aren't in date order …" | Sorted by amount or by kind | Export again, sorted by date |
| "say which currency the account is in" | The box is empty | Three letters |
| The file is .pdf or .xlsx and looks pale in the window, or gives nonsense | The wrong kind | Take CSV at the bank. If the bank only gives Excel: open it, and save a copy as CSV (**File**, **Save as**, CSV UTF-8) |
| The file is a .zip | A long period came packed | Open the zip first, then choose the .csv in it |
| Accents show as odd signs | The bank writes the file in an older way | No harm: ScaleX needs only the date and the amount, unless the column names themselves have accents (**könyvelés dátuma**). Then paste the text instead |

A phone works where the bank's app gives a CSV (Wise's does [B1]): the file goes to **Files**, and **Choose a file**
finds it there. On a computer it is easier to see which file is which.

---

## 7. NAV (Hungary)

In ScaleX the page /connections/nav says it isn't available yet, until six screenshots exist and the software's own
identity is set. No screen links to it. This section is what those screenshots and words should follow.

Needs: a **computer**, and beside it the phone with the **DÁP** app, or an **Ügyfélkapu+** login. The person has to be
the business's **elsődleges felhasználó** (primary user): the self-employed person, the company's legal representative,
or somebody with a permanent authorisation. A bookkeeper often is; an employee with a user name and password isn't [N1].

### 7.1 The screens in order

Hungarian names are the ones on the screen. The site also has English and German [N1]; its English names weren't read.

| # | Fix id | Address | Title | What the owner sees | One thing | Next | Mark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `start` | onlineszamla.nav.gov.hu, or uam.nav.gov.hu directly | NAV Online Számla / NAV Felhasználókezelő | **Bejelentkezés** (sign in). Online Számla sends the owner on to the Felhasználókezelő, so the address changing is right | press **Bejelentkezés** | A choice between primary and secondary user | seen [N1, N2] |
| 2 | `sign_in` | uam.nav.gov.hu | **Bejelentkezés** | The part for the primary user | press **Bejelentkezés KAÜ-vel** | The state's sign-in page | seen [N1] |
| 3 | `sign_in` | kau.gov.hu | the state's sign-in (KAÜ) | **DÁP** with a QR code, or **Ügyfélkapu+** with a code | sign in with the phone, or with the user name, password and code | Back at NAV | not confirmed (search results; [N3] agrees) |
| 4 | *`first_time`* | uam.nav.gov.hu | **Beállítások** | Only the first time: "Sikeres KAÜ azonosítás!", an email, a language, a privacy notice | fill it in, press **Beállítások mentése** | The list of businesses, or the front page | seen [N1] |
| 5 | `account` | same | **Adózó-felhasználó kapcsolatok** | Only with more than one business: their names and tax numbers | press **Megnyitás** beside the right one | That business. Its name stays on the page | seen [N1] |
| 6 | *`first_time`* | same | **Kapcsolattartási adatok** | Only the first time for this business | fill it in, press **Adózó adatainak mentése** | The front page | seen [N1] |
| 7 | `make_key` | same, **Felhasználók** | Felhasználók (the newer menu may say **Felhasználókezelés** under it) | The people and technical users so far | press **Új felhasználó** | **Új felhasználó létrehozása** | seen [N1, N3] |
| 8 | `make_key` | same | **Új felhasználó létrehozása** | Cards, one of them **Technikai felhasználó** | press **Létrehozás** on that card | The form | seen [N1, N3] |
| 9 | *`password`* | same | **Technikai felhasználó hozzáadása** | **Jelszó**, a language, a note (**Megjegyzés**), and the permissions | think of a password, type it, and **put it into ScaleX's box too, now**: NAV doesn't show it again. Write **ScaleX** in the note | Same page | seen [N1] |
| 10 | `permissions` | same | same, **Jogosultságok** | Boxes to tick | tick **only Számlák lekérdezése**, press **Mentés** | **Részletek** | seen [N1] |
| 11 | `copy_key` | same | **Részletek** | **Felhasználónév**, **XML aláírókulcs**, **XML cserekulcs**, each with **Másolás** | press **Másolás** beside **Felhasználónév**, paste; then beside **XML aláírókulcs**, paste. Leave the **cserekulcs**: ScaleX never asks for it | ScaleX's boxes are filled | seen [N1] |
| 12 | *`connect`* | ScaleX | NAV | **Adószám**, **Technikai felhasználónév**, **Jelszó**, **Aláírókulcs** | type the tax number, press **Kapcsolódás** | "Ellenőrzés a NAV-nál…", then "Kapcsolódva" and the business's name as NAV knows it | ScaleX |

**The password's rule** [N1]: at least 8 characters, letters without accents and digits, one small and one capital
letter at least. A password with á or ő is refused.

**Screen 10 needs care.** Two boxes look alike. **Számlák lekérdezése** is the right one. **Saját számlák lekérdezése**
only shows the invoices that same user sent, so ScaleX would see nothing. **Számlák kezelése** may send invoices to NAV:
guides from invoicing programs tell people to tick it [N3], and it is wrong here.

### 7.2 How the screens can differ

| What is different | How the owner recognises it | What to do | Mark |
| --- | --- | --- | --- |
| The older layout | After **Új felhasználó** comes a button **Technikai felhasználó** and no cards; after saving there are no keys yet | Press **Kulcsgenerálás** once, then the keys show. NAV's manual of November 2022 has it this way; the one of November 2024 makes the keys by itself | seen [N1, N4] |
| A secondary user | They signed in with a user name and password | They can't make a technical user. The primary user has to do it | seen [N1] |
| A technical user exists already | The list has one, from the invoicing program | Leave it: it belongs to that program, and new keys there would stop it. Make another | seen [N1] for "new keys stop the old ones" |
| The self-employed person doesn't see the business | **Adózó-felhasználó kapcsolatok** is empty | The link has to be made by registering the business in the same place; how: not checked here | not confirmed |
| No DÁP and no Ügyfélkapu+ | The state's page offers nothing they have | The plain old Ügyfélkapu is gone. DÁP or Ügyfélkapu+ has to be set up first, outside ScaleX | not confirmed |
| Another language | Hungarian, English or German at the top | Keep Hungarian while following ScaleX's pictures: the names match | seen [N1] |
| A phone | A page made for screens from 1024 wide | A computer. The phone is needed beside it for the sign-in | seen [N1] |

### 7.3 The usual ways it goes wrong

| What is shown | What happened | Way out | Fix id |
| --- | --- | --- | --- |
| NAV: "A megadott új jelszó nem felel meg a jelszóházirendnek!" | The password breaks the rule above | One without accents, with a capital, a small letter and a digit | *`password`* |
| ScaleX: "NAV didn't accept the technical user …" | A wrong password, user name or key; the **cserekulcs** copied in place of the **aláírókulcs**; or the tax number isn't this user's business | Copy both again with **Másolás**. Password forgotten: **Módosítás**, **Jelszó módosítása** | `copy_key` |
| ScaleX: "NAV doesn't know this tax number as a valid taxpayer." | Mistyped tax number | Look at the business's name and number in NAV | `number` |
| ScaleX: "NAV couldn't be reached …" | NAV is down or being looked after | Later. Nothing to change | *none* |
| ScaleX: "NAV is already connected for this business …" | As said | Disconnect it first | *none* |
| It worked and has stopped | Somebody pressed **Kulcsgenerálás** or changed the password | Copy the new ones into ScaleX | `copy_key` |

Ending it: **Törlés** on the technical user in NAV, then confirm [N1]. ScaleX's access ends with it.

---

## 8. Devices and browsers, for every connection

### 8.0 What is the same everywhere: say this plainly

**The platforms' own pages are web pages. On Windows, Mac and Linux, in Chrome, Edge, Safari and Firefox, they are the
same page with the same buttons.** Shopify, Stripe, Square, WooCommerce, NAV, Google Analytics, Search Console, Google
Cloud, Meta and TikTok have no "Windows version" or "Mac version". The guide should not draw three pictures of one page
or show a choice of computer beside such a step.

Only these differ, and only a few steps touch them:

| What differs | Which steps touch it |
| --- | --- |
| The keys for copy and paste | every step that ends in a key: Stripe, Shopify, WooCommerce, Square, NAV, Meta's own-app token |
| Where a downloaded file lands, and how to see it | **only two**: Google's key file (.json) and the bank statement (.csv) |
| The window for choosing a file | the same two, and uploading a video or picture elsewhere in ScaleX |
| A blocked pop-up, a private window, blocked cookies | the connections that sign in: Google Ads, Google Business Profile, Instagram, TikTok, Meta |
| A phone | see 8.7 |

ScaleX's sign-ins open in the same tab and come back to it, and its links to platforms open a new tab when the owner
presses them. Browsers let both through. So a blocked pop-up comes, if at all, from a **platform's** page opening a window of its own.

### 8.1 Where a downloaded file lands, and how to show it

| Browser | Where to press | Name of the button that shows the file | Usual folder | Mark |
| --- | --- | --- | --- | --- |
| Chrome, computer | The download sign to the right of the address bar. Gone already: **More** (three dots), **Downloads** | point at the file's name, then **Show in Folder** | Windows `\Users\name\Downloads`, Mac `/Users/name/Downloads`, Linux `/home/name/Downloads` | seen [D1] |
| Edge, Windows and Mac | **Settings and more** (three dots), **Downloads**, or Ctrl+J | the folder sign, **Show in folder** | `C:\Users\name\Downloads` | not confirmed (Microsoft's forum, search result) |
| Safari, Mac | **Show Downloads**, top right. It isn't there while the list is empty; the list empties after a day | the magnifying glass beside the name: shows it in Finder | Downloads. Changed in **Safari**, **Settings**, **General**, **File download location** | seen [D4] |
| Firefox, Windows and Linux | the arrow in the toolbar | **Show in Folder** | Downloads | seen in Firefox's own word list [D9]; the folder from a search result |
| Firefox, Mac | the arrow in the toolbar | **Show in Finder** | Downloads | seen in Firefox's own word list [D9] |
| Safari, iPhone | the Downloads button beside the search field, then **Downloads** | tap the file | **Files**, **Browse**, **iCloud Drive**, **Downloads** | seen [D5] |
| Chrome, iPhone | Chrome asks at once: tap **SAVE…** and **Files** | in **Files** | where the person chose | seen [D1] |
| Chrome, Android | **More** (three dots), **Downloads** | tap the file | Downloads, also in the **Files** app | seen [D1] |

Two traps on any of them:

- **The browser asks where to save.** Chrome has the setting "Ask where to save each file before downloading" [D1];
  others have one like it. The window's own folder is where the file goes: choose Downloads.
- **Downloading twice** gives a second file with (1) after its name. For Google's key file that is a **second key**, not
  a copy, if **Create** was pressed twice. The newest file is the one to use.

### 8.2 Reading a .json or .csv without changing it

**The best way is not to open it.** ScaleX's **Choose a file** takes the file as it is. Opening is only for looking, or
for the header lines in 6.3.

| Computer | Way that can't change the file | Mark |
| --- | --- | --- |
| Windows | In the folder, press the file with the **right** mouse button, **Open with**, **Notepad**. Look, copy, close. If it asks to save: **Don't save** | not confirmed: no Microsoft page read names it |
| Mac | Press the file once, then the **space bar** (Quick Look). It shows nearly any file without opening it. Space again closes it | seen [D6]. That it shows a .json as text: not confirmed |
| Mac, to copy from it | Hold **Control** and press the file, **Open With**, **TextEdit** | not confirmed for TextEdit |
| Linux with the GNOME desktop (Ubuntu, Fedora) | Right mouse button, **Open With…**, then the text editor | seen [D8] |
| Linux with KDE (Kubuntu) | Right mouse button, **Open With**, the text editor (Kate or KWrite) | not confirmed |
| iPhone | In **Files**, tap the file: a preview | not confirmed |
| Android | In **Files**, tap the file. A .json may have no app to open it: that is no fault | not confirmed |

**Don't open it with a double press.** On most computers a .csv then opens in Excel, Numbers or LibreOffice, and a .json
in the browser or in nothing. Microsoft says Excel opens a .csv straight away and puts its own format on dates and numbers [D7].
If that happened: close it **without saving**. LibreOffice first shows a window **Text Import**: **Cancel** is safe [D8].

### 8.3 Copy and paste

| | Select all in a box | Copy | Paste | Without keys | Mark |
| --- | --- | --- | --- | --- | --- |
| Windows | Ctrl+A | Ctrl+C | Ctrl+V | right mouse button, **Copy**, **Paste** | seen [D7] |
| Mac | Command-A | Command-C | Command-V | hold Control and press, **Copy**, **Paste** | seen [D6] for the keys |
| Linux | Ctrl+A | Ctrl+C | Ctrl+V | right mouse button | not confirmed, but the same in every browser there |
| iPhone | tap twice for a word, then drag the ends | tap **Copy** | tap in the box, **Paste** | | search result of Apple's guide |
| Android | touch and hold, then **Select all** | **Copy** | touch and hold in the box, **Paste** | | not confirmed (phone makers' pages) |

Better than all of these, where the page has it: **the copy button beside the key**. Stripe copies on a press of the key,
NAV has **Másolás**. It takes the whole key and no space with it. **Copy one, paste one**: the second copy replaces the first.

### 8.4 The window for choosing a file

ScaleX's button is **Choose a file**. The file can also be dragged onto it. A file that looks **pale** is the wrong kind.

| Computer | What the window looks like | Buttons | Mark |
| --- | --- | --- | --- |
| Windows | Title **Open** (Firefox: **File Upload**). Folders on the left, with **Downloads**; the files in the middle; a list of file kinds at the bottom right | **Open**, **Cancel** | Firefox's title seen [D9]; the rest not confirmed |
| Mac | It has no title of its own and hangs from the browser's window. **Downloads** under **Favourites** on the left | **Open** (Firefox and Safari may say **Upload** or **Choose**), **Cancel** | not confirmed |
| Linux, GNOME | Title at the top (Chrome's own: **Open File** [D10]). **Downloads** on the left | **Open** and **Cancel**, both at the **top** | not confirmed for the places |
| Linux, KDE | Folders on the left, the name at the bottom | **Open**, **Cancel**, bottom right | not confirmed |
| iPhone | A small menu. For a .csv or .json only **Choose File**, or the Files list at once | tap the file | seen in the browser's own tests [D11], not on a help page |
| Android | The phone's own file list, **Recent** first; the menu at the top left has **Downloads** | tap the file | not confirmed |

The newest file: in all of them, sort by date, or type the first letters of its name.

### 8.5 A blocked pop-up

| Browser | What the owner sees | What to press | Mark |
| --- | --- | --- | --- |
| Chrome, computer | **Pop-up blocked** in the address bar | press it, then the link; or **Always allow pop-ups and redirects from** the site, **Done** | seen [D2] |
| Chrome, Android | A note at the bottom | **More**, **Settings**, **Site settings**, **Pop-ups and redirects** | seen [D2] |
| Chrome, iPhone | **Pop-ups blocked** at the bottom | **Always show** | seen [D2] |
| Edge | A sign in the address bar | **Settings and more**, **Settings**, **Privacy, search, and services**, **Site permissions**, **Pop-ups and redirects**, **Add site** | seen [D7] |
| Safari, Mac | A note in the address field, if set so; else nothing | **Safari**, **Settings**, **Websites**, **Pop-up Windows**, **Allow** for the site | seen [D4] |
| Safari, iPhone | Nothing | **Settings**, **Apps**, **Safari**, switch **Block Pop-ups** off; on again afterwards | seen [D5] |
| Firefox, computer | A bar: Firefox prevented this site from opening a pop-up window | the bar's button, then **Allow pop-ups and third-party redirects for** the site | seen in Firefox's own word list [D9] |

Allow it for the **platform's** site (the one in the address bar), and only that one. Then press the platform's button again.

### 8.6 Private windows and blocked cookies

- **Use an ordinary window**, the one where ScaleX is already open. A private window (Chrome **Incognito**, Edge **InPrivate**,
  Safari and Firefox **Private**) doesn't know the person: they are signed out of ScaleX and of the platform [D3].
- **A sign-in has to finish in the window it began in.** ScaleX remembers the start of a sign-in in that window, for ten minutes. If it ends later, or
  in another window, another browser or an app, ScaleX can't match it and asks to start again.
- Chrome blocks other sites' cookies in Incognito by default [D3]; Edge does in InPrivate (Microsoft's page for
  administrators, search result). Some sign-ins then go round in a circle.
- **Cookies switched off altogether**: Safari says itself that some sites can't sign a person in then (search result of
  Apple's page 102564). Chrome: **Settings**, **Privacy and security**, **Third-party cookies** [D3]. Edge: tracking prevention at **Strict** can do it;
  **Balanced** is the usual one (search result).
- **Signed in as somebody else**: a browser with a private and a business Google or Facebook login uses the wrong one
  without a word. Look at the picture or initial at the top right of the platform's page before starting.
- A file downloaded in a private window stays on the computer [D3].

How the owner recognises it: they press the sign-in, approve, and are asked to sign in again; or ScaleX says the
sign-in ran out. The guide's sentence: "Do this in the same window you use ScaleX in, not a private one."

### 8.7 On a phone

| Connection | On a phone | Why |
| --- | --- | --- |
| Instagram, TikTok (posting and ads), Google Business Profile, Google Ads: the sign-in | **yes** | One press and an approval. If the platform's **app** opens in place of the page, and ScaleX doesn't come back: do it in the browser again, or on a computer |
| Bank statement | **yes, if the bank's app gives CSV** | One file, from Files |
| WooCommerce | possible, awkward | Two keys to carry between tabs; a folded menu |
| Stripe | **no** | A long list of permissions, a key shown once |
| Shopify, both | **no** | Up to fourteen screens in four places; Shopify describes the way in only for a computer [S3] |
| Google Analytics and Search Console | **no** | A key file, made in Google Cloud and used in a second place |
| Meta with an own app | **no** | A long set-up in Meta's business settings |
| NAV | **no** | The page is made for a computer, and the phone is needed for the sign-in [N1] |
| Square | don't offer | Section 4 |

What a guide on a phone should do for the "no" ones: say it first, before step one ("Use a computer: a phone won't do
here"), and offer to send the page's address to the computer. Never let the owner find out at step five.

A phone's tabs: the platform opens in a new tab, and ScaleX is behind it. iPhone Safari and Chrome both have a button with
squares or a number for the tabs.

### 8.8 Another language

- The browser's names above are the English ones. Each follows the computer's language. **The signs don't change**: the
  three dots, the arrow for downloads, the folder, the magnifying glass. In a translated guide, name the sign first.
- Shortcuts are the same in every language ScaleX speaks for copy and paste. Mac keys say ⌘.
- A platform's page has its own language, set in the person's account there. If the words don't match the guide, compare
  the **place** and the **shape of the result** (`rk_live_`, `ck_`, `.myshopify.com`), not the words.
- The browser's own translation of a page can change a button's name or a key's text. Switch it off on a page with keys
  (advice from us, not from a page).

### 8.9 For the builders: which device words a walk step needs

`WalkStep.devices` (windows, mac, linux, phone) should be filled **only** here:

| Step | windows | mac | linux | phone |
| --- | --- | --- | --- | --- |
| Copy a key, no copy button | Ctrl+C, Ctrl+V | Command-C, Command-V | Ctrl+C, Ctrl+V | touch and hold, **Copy**; then **Paste** |
| Find the downloaded file | your browser's download sign, **Show in folder** | the download sign, **Show in Finder** or the magnifying glass | the download sign, **Show in Folder** | Files, Downloads |
| Choose the file | **Downloads** on the left, the newest file, **Open** | the same | the same; in GNOME, **Open** is at the top | tap the file |
| Look inside the file | right button, **Open with**, Notepad | press once, then the space bar | right button, **Open With…**, text editor (GNOME) | leave it |

Every other step: leave `devices` empty. The page is the same.

---

## 9. Sources

All opened on 27 December 2026. "Read" means the page itself was read; "search result" means only what a search showed of it.

| Id | What it says, in our words | Address | Page's date | How |
| --- | --- | --- | --- | --- |
| S1 | Making an app in the Dev Dashboard: Create app, Start from Dev Dashboard, Versions, Scopes, Release, Install app, Credentials | https://shopify.dev/docs/apps/build/dev-dashboard/create-apps-using-dev-dashboard | no date | read |
| S2 | The same from the shop's side: Settings, Apps, Develop apps; Release asked twice; install links last 7 days; no new apps in the admin since 1 January 2026 | https://help.shopify.com/en/manual/apps/install-setup-apps | no date | read |
| S3 | Ways into the Dev Dashboard on a computer; what a role without apps sees | https://shopify.dev/docs/apps/build/dev-dashboard | no date | read |
| S4 | Custom apps made on or after 10 December 2026 must be given protected customer data access | https://shopify.dev/changelog/posts/new-custom-apps-must-enable-access-to-protected-customer-data | 9 December 2026 | read |
| S5 | The levels of protected data and where to ask for them | https://shopify.dev/docs/apps/launch/protected-customer-data | no date | read |
| S6 | Who may make custom apps | https://help.shopify.com/en/manual/apps/app-types/custom-apps | no date | read |
| S7 | Roles for the Dev Dashboard and what its error pages mean | https://shopify.dev/docs/apps/build/dev-dashboard/user-permissions | no date | read |
| S8 | What Shopify answers when the app isn't installed, isn't found, or is in another organization | https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant | no date | read |
| S9 | Every store has a .myshopify.com address, changeable once; it is on the admin's Domains page | https://help.shopify.com/en/manual/domains | no date | read |
| S10 | A released scope needs the store's acceptance; how that looks | https://community.shopify.dev/t/new-access-configuration-from-dev-dashboard-for-app-not-taking-effect/40082 and https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes | 26 November 2026; no date | read (the first is a forum, answered by Shopify staff) |
| T1 | Making a key: the four screens, sandbox and live, organization keys, shown once | https://docs.stripe.com/keys | no date | read |
| T2 | Restricted keys are now called secret keys with custom permissions; None, Read, Write; two-factor window; editing | https://docs.stripe.com/keys/restricted-api-keys | no date | read |
| T3 | Reading balance transactions needs `balance_read` | https://docs.stripe.com/keys/permissions-reference | no date | read |
| T4 | Which roles may make keys | https://docs.stripe.com/get-started/account/teams/roles | no date | read |
| T5 | Live mode needs a verified business; the form's address | https://docs.stripe.com/get-started/account/activate | no date | read |
| Q1 | Where the production token is; it opens the whole account and shouldn't be shared | https://developer.squareup.com/docs/build-basics/access-tokens | no date | read |
| Q2 | Signing up and the first application | https://developer.squareup.com/docs/get-started/create-account-and-application | no date | read |
| Q3 | The Developer Console's pages and the switch between Sandbox and Production | https://developer.squareup.com/docs/devtools/developer-dashboard | no date | read |
| Q4 | Signing in with Square for apps used by many sellers | https://developer.squareup.com/docs/oauth-api/overview | no date | read |
| Q5 | How a seller disconnects an app | https://squareup.com/help/us/en/article/5437 | no date | read |
| W1 | Permalinks, making a REST API key, Key Details, the secret shown once | https://woocommerce.com/document/woocommerce-rest-api/ | no date | read |
| B1 | Wise's statements and their file kinds | https://wise.com/help/articles/2736049 | no date | read |
| B2 | OTP: where statements are | https://www.otpbank.hu/portal/hu/tudasbazis/ibmb/szamlakivonat-szamlatortenet-elerese | no date | read |
| N1 | NAV Felhasználókezelő user manual, version 1.4 | linked from https://uam.nav.gov.hu/tartalmak/dokumentaciok | November 2024 | read |
| N2 | Online Számla's sign-in moved to the Felhasználókezelő | https://nav.gov.hu/Elethelyzetek-adozasa/vallalkozas/Regisztracio-az-Online-Szamla-rendszerben | 3 August 2024 | read |
| N3 | Another firm's guide with the same screens; ticks a permission ScaleX must not have | https://support.billingo.hu/content/217808897 | 8 October 2026 | read |
| N4 | Online Számla user manual, version 3.21: the older layout | https://onlineszamla.nav.gov.hu/api/files/container/download/Online%20Sz%C3%A1mla%20Felhaszn%C3%A1l%C3%B3i%20k%C3%A9zik%C3%B6nyv.pdf | November 2022 | read |
| D1 | Chrome downloads on every device | https://support.google.com/chrome/answer/95759 | no date | read |
| D2 | Chrome pop-ups | https://support.google.com/chrome/answer/95472 | no date | read |
| D3 | Incognito and cookies in Chrome | https://support.google.com/chrome/answer/95464 and https://support.google.com/chrome/answer/95647 | no date | read |
| D4 | Safari on Mac: downloads (guide page sfri40598, macOS 27) and pop-ups | https://support.apple.com/guide/safari/download-items-from-the-web-sfri40598/mac and https://support.apple.com/guide/safari/block-pop-ups-sfri40696/mac | no date | read |
| D5 | iPhone: Files and Downloads; blocking pop-ups | https://support.apple.com/102440 (17 December 2025), https://support.apple.com/en-us/102570 (21 December 2026), https://support.apple.com/en-us/102524 | as shown | read |
| D6 | Mac: Quick Look; the keyboard shortcuts | https://support.apple.com/guide/mac-help/mh14119/mac and https://support.apple.com/en-us/102650 | no date (macOS 27) | read |
| D7 | Windows shortcuts; Edge pop-ups; what Excel does to a .csv | https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows, https://support.microsoft.com/en-us/edge/block-pop-ups-in-microsoft-edge, https://support.microsoft.com/en-us/office/import-or-export-text-txt-or-csv-files-5250ac4c-663c-47ce-937b-339e391393ba | no date | read |
| D8 | GNOME: opening a file with another program; LibreOffice's text import window | https://help.gnome.org/gnome-help/files-open.html, https://help.libreoffice.org/latest/en-US/text/scalc/guide/csv_files.html | no date | read |
| D9 | Firefox's own words for its buttons and bars, in its published program text | https://raw.githubusercontent.com/mozilla-firefox/firefox/main/browser/locales/en-US/browser/downloads.ftl, `browser.ftl` beside it, and `HtmlForm.properties` | as published that day | read. It is the text for the coming version, so an owner's Firefox may differ a little |
| D10 | Chromium's own title for its file window | https://raw.githubusercontent.com/chromium/chromium/main/ui/strings/ui_strings.grd | as published that day | read, same remark |
| D11 | Safari on iPhone offers only "Choose File" for a kind that isn't a picture or video | WebKit's test `file-upload-panel.html`, https://webkit.googlesource.com/WebKit | no date | search result |

ScaleX's own side was read in `components/connections/`, `lib/balance/import.ts`, `lib/connectors/nav/guide.ts` and `messages/en.json`
in this worktree. Other people were changing the guide's files at the same time, so its words may have moved on.

## 10. What nobody has confirmed yet

A person doing each connection once, with a screen recording, would close most of these. In order of worth:

1. **Shopify, screens 8 and 9**: the page is new this month. The exact words of the choice, and whether an app made in the
   Dev Dashboard already says **Included by default**.
2. **Shopify's answer to ScaleX without that access**, word for word, for `/connections` to recognise it.
3. **NAV, screens 7 to 11**, as they are today: the manual is two years old. Billingo's October 2026 guide agrees with it.
4. **Stripe**: the exact words of the "third-party" answer and of the balance line.
5. **One real CSV from each Hungarian bank**: is there a balance on every row, and what stands above the column names?
6. **Square**: whether ScaleX really refuses the owner's own token. The code says so; nobody has tried.
7. **The file window's button names** on Windows, Mac and Linux.
8. **WooCommerce**: which roles see the REST API page, and which security plugins stop ScaleX.
9. **Edge's download list** from Microsoft's own help page.
10. **Firefox's help site** showed a check for robots, which was left alone; so what is said of Firefox comes from its program text.
