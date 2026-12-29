# Connection screens: Google, Meta, Instagram and TikTok (v1)

What an owner meets, screen by screen, from ScaleX's own Connect button to
"connected". It feeds the walk on /connections (TASKS-MARKETING G-4, G-5, G-6).
Researched 27 December 2026 from public pages only: nobody signed in anywhere,
so no screen behind a sign-in was seen live. The shops, tills, banks and devices
are in `connect-screens-shops-and-devices-v1.md`.

## How to read this

- **Mark.** Every screen carries one of two marks. **Seen on the official page**:
  the platform's own help or developer page describes the screen and names the
  button. **Not confirmed**: only somebody else describes it, or the official page
  describes the screen but not the button's name; the note says which.
  ScaleX's own screens are marked **ScaleX's code**.
- **Where on the page** a thing stands (a corner, a colour, a cog) and how a list
  looks when it is empty is general knowledge of these products unless a source is
  given for it. The help pages rarely say. Check it on the live page when its
  picture is taken (`docs/CONNECT-GUIDE-PICTURES.md`); the guides draw nothing.
- **[n]** points to the source list at the end, which gives the address, the
  page's date and whether it was read or only seen in a search result.
- **Point** is the walk's own name for a step (`components/connections/fix.ts`):
  start, make_key, permissions, copy_key, reader, install, number, address,
  account, sign_in.
- Platform button names are given in English. Names in other languages are in
  "Other languages" and only where the platform's own page gave them.

## All nine at a glance

| Connection | What the owner does | Ends with | Phone? |
| --- | --- | --- | --- |
| Google Analytics | Makes a reader in Google Cloud, adds it in Analytics | A key file and a property number | Computer |
| Search Console | The same reader, added in Search Console | A key file and the property's address | Computer |
| Google Ads | Signs in with Google, picks an ad account | Sign-in approved | Either |
| Google Business Profile | Signs in with Google, picks a location | Sign-in approved | Either |
| Meta Ads (reading) | Makes an app and a system user in Meta | A key and an ad account number | Computer |
| Facebook (posting, or ads) | Signs in with Facebook, picks a Page or ad account | Sign-in approved | Computer is safer |
| Instagram posting | Signs in with Instagram | Sign-in approved | Either |
| TikTok ads | Signs in with TikTok for Business, types an emailed code | Sign-in approved | Computer is safer |
| TikTok posting | Signs in with TikTok | Sign-in approved | Either |

**True of every sign-in.** ScaleX waits 10 minutes from the press of its button.
After that the owner returns to a message to start again. So: be signed in to the
right account first, and have the phone or inbox that gets codes at hand.

**True of every permission to make changes.** The first press on **Connect** opens
the consent. The owner types the confirm word (**allow**; also permitir, erlauben,
autoriser, engedélyezem, разрешаю, 允许) before the sign-in button works.
Until then the button stays grey: that is not a fault.

---

## 1. Google Analytics

**Have ready:** the Google account that is Administrator of the business's
Analytics; a phone for Google's second step; a computer. About 15 minutes.

**Known fault, say it first.** Since late April 2026 Google Analytics has at times
refused a newly made reader with "This email doesn't match a Google Account".
Google said in June that it was fixed and that only a delay of a few hours can
remain [12]; owners reported it again on 14 December 2026 [13]. The steps are right;
the reader is too new. Way out: under "What goes wrong".

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | start | ScaleX, /connections | The card "Google Analytics" with two boxes: Property ID, Service account key file | Leave this tab open; open Google Cloud in a new one | Google's page | ScaleX's code |
| 2 | start | console.cloud.google.com | Google sign-in, if not signed in. Then the console, with "Google Cloud" at the top | Sign in with the business's account | First visit: 2a. Otherwise 3 | Not confirmed (sign-in is standard; page not shown on a help page) |
| 2a | start | same | A window with Google Cloud's terms, a country list and a box to tick | Choose the country, tick the terms, **Agree and continue** | The console | Not confirmed (only others describe it) [1] |
| 2b | start | same, or the Google Account's Security page | Google asks for 2-Step Verification before letting you go on | Turn on 2-Step Verification, then come back | The console | Seen on the official page: the requirement; the window's wording not confirmed [2] |
| 3 | start | console.cloud.google.com, Menu > IAM & Admin > Create a Project | A form with "Project Name" | Type a name, for example ScaleX. Press **Create** | A notice when it is ready, up to a few minutes. Make sure its name stands in the bar at the top | Seen on the official page [3] |
| 4 | make_key | Menu > APIs & Services > Library | A page of tiles with a search box | Search **Google Analytics Data API**, open it, press **Enable** | The API's own page | Seen on the official page [4] |
| 5 | make_key | Menu > IAM & Admin > Service Accounts | A list, empty the first time. The project's name at the top | **Create service account** | A form | Seen on the official page [5] |
| 6 | make_key | same | "Service account name"; the ID below fills itself in | Type **scalex-reader**, press **Create and continue**, then **Done**. Skip the role: none is needed | The list with one address ending `.iam.gserviceaccount.com` | Seen on the official page [5] |
| 7 | copy_key | same | The reader's address in the list | Copy the address, paste it in a note, then press the address itself | The reader's own page with tabs | Seen on the official page [6] |
| 8 | copy_key | same, tab **Keys** | "Add key" button, no keys yet | **Add key** > **Create new key** | A window asking the key type | Seen on the official page [6] |
| 9 | copy_key | same | JSON and P12 to choose from | Choose **JSON**, press **Create** | A file ending .json goes to Downloads. It can be downloaded once only | Seen on the official page [6] |
| 10 | reader | analytics.google.com, **Admin** (cog, bottom left) | "Account settings" and "Property settings". The right business at the top | Under the property press **Property access management** (Google's help now says **Access Management**) | A list of people | Seen on the official page [7] |
| 11 | reader | same | People and roles; a blue **+** top right | **+** > **Add users** | A form for an address and a role | Seen on the official page [7] |
| 12 | reader | same | Address box, "Notify new users by email", roles | Paste the reader's address, untick the email notice, choose **Viewer**, press **Add** | The reader stands in the list | Seen on the official page [7] |
| 13 | number | Admin > **Property details** | "Property ID" top right: digits only | Copy the digits | Back to ScaleX | Seen on the official page [8] (that page calls the menu Property Settings) |
| 14 | number | ScaleX | The two boxes | Paste the digits. **Choose the file** from Downloads, or paste what is in it. Press **Connect Google Analytics** | "Checking..." then connected | ScaleX's code |

**Ends:** "Google Analytics is connected. Its figures are being read now.", then how many days were read.

### How the screen can differ

| You see | What it means | Do |
| --- | --- | --- |
| "Access Management" and not "Property access management" | Two names for one page; Google's help uses the first | Press it under **Property**, not under Account |
| No + on the list, or it is grey | You are Editor or lower: only an Administrator can add people [7] | Ask the Administrator to do steps 10 to 12: send them the reader's address |
| "Start measuring" and not a report | This Google account has no Analytics yet | Set up first: account name, property name with time zone and currency, business details, objectives, terms, a web stream. Then Google's code must go on the website; figures can take 30 minutes [9]. If the business already has Analytics, you are in the wrong Google account |
| A number starting **G-** | That is the Measurement ID of a data stream, not the property [10] | Go to Property details |
| "No organization" under Location | A personal account (not confirmed) | Go on; nothing to choose |
| A Google Workspace account of the business | The company's rules may block key files | See the last row under "What goes wrong" |
| Another language | Google shows your account's language | See "Other languages" |
| A phone | Google Cloud and Analytics' Admin are built for a wide screen, and a file has to be saved and chosen again. Nothing official found on doing this by phone: not confirmed | Send yourself the link and do it on a computer |

### What goes wrong

| Message | Why | Way out |
| --- | --- | --- |
| Analytics: "This email doesn't match a Google Account" [12][13] | The reader is new and Google does not know it there yet; or the address was cut | Check the whole address was pasted. Wait two hours, then try again; tomorrow if needed. Don't make a new reader: it starts the wait again [14]. A reader that is some months old is accepted at once |
| ScaleX: the property ID must be the number | A G- number or an address was pasted | Step 13 |
| ScaleX: "That isn't a Google key file" | Another file from Downloads | Choose the .json from step 9. Lost it: make a new key, steps 8 and 9 |
| ScaleX: "{reader} can't read property {number}" | Steps 10 to 12 were done in another property, or not saved | Open the list again and look for the reader; compare the number |
| ScaleX: the report failed, with Google's own words about an API not used or disabled | Step 4 was done in another project | Look at the project's name at the top, enable it there, wait a few minutes |
| ScaleX: Google did not accept the key | The key or the reader was deleted | New key, steps 8 and 9 |
| Google Cloud: key creation is not allowed by the organization | The policy `iam.disableServiceAccountKeyCreation`, on by default for organizations made since 3 May 2024 [6]. The window's exact words: not confirmed | The company's Google administrator lifts it; or make the project with a personal Google account outside the organization, and add that reader in Analytics |

---

## 2. Search Console

**Have ready:** the Google account that is **Owner** of the site in Search Console.
If Analytics is connected already, use the same project and the same reader: do
step 3 with this API, make a new key only if the file is gone, then go on at 5.

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | start | ScaleX, /connections | The card "Google Search Console": Property, Service account key file | Open Google Cloud in a new tab | | ScaleX's code |
| 2 | start | console.cloud.google.com | As Analytics 2 to 3 | As there | A project | As there |
| 3 | make_key | APIs & Services > Library | Search box | **Google Search Console API** > **Enable** | The API's page | Seen on the official page [4] |
| 4 | copy_key | IAM & Admin > Service Accounts | As Analytics 5 to 9 | As there | The reader's address and the .json file | Seen on the official page [5][6] |
| 5 | reader | search.google.com/search-console | The site's name in the box top left | Choose the right site, then **Settings** at the bottom of the left menu | The settings page | Seen on the official page [15] |
| 6 | reader | Settings > **Users and permissions** | The people with access. **Add user** top right | **Add user** | A small window | Seen on the official page [15] |
| 7 | reader | same | Address and permission | Paste the reader's address, choose **Restricted**, save | The reader stands in the list as Restricted | Seen on the official page [15]; the last button's name is not given there |
| 8 | address | The box top left | Either `example.com` (a domain property) or `https://www.example.com/` (an address property) | Copy it exactly | Back to ScaleX | Seen on the official page [16] |
| 9 | address | ScaleX | The two boxes | A domain property: type `sc-domain:example.com`. An address property: the whole address with https and the last slash. Choose the file. **Connect Google Search Console** | "Checking..." then connected | ScaleX's code |

**Ends:** "Google Search Console is connected. Its figures are being read now.", then how many days were read.

### How the screen can differ

| You see | What it means | Do |
| --- | --- | --- |
| No "Users and permissions" in Settings | You are not Owner: only owners see it [15] | Ask the owner, often whoever made the website |
| A welcome page with two boxes, Domain and URL prefix | No site is set up yet | **URL prefix**, type the site's whole address, **Continue**, prove it is yours (easiest when Analytics is on the site with the same account), wait some days for figures [16]. Domain needs a change where the domain was bought |
| The site twice, once as a domain | Both are right | Take the domain one: it covers every form of the address |
| Instagram, TikTok or YouTube as a property | Google's new "platform property" [16] | ScaleX reads websites only. Choose the site |
| A phone | Not confirmed that it can be done there | Use a computer |

### What goes wrong

| Message | Why | Way out |
| --- | --- | --- |
| "Failed to add user: email not found" [17] | The same fault as in Analytics, reported since April 2026 and still written about in December [18]. Google has published no fix for Search Console that we found | Check the address. Wait some hours, try again the next day. A reader made some months ago works |
| "This user may only be added as 'Owner'" [15] | That person already owns a wider property of the same site | Not for a new reader. Check you pasted the reader's address and not your own |
| ScaleX: "{reader} can't read {site}" | Another property, or the address differs by www, https or the slash | Copy it again from the box top left |
| Google's words about an API not used or disabled | Step 3 in another project | Enable it in the reader's project |

---

## Google's sign-in, shared by Google Ads and Google Business Profile

| # | Address | Title / what you should see | Press | Mark |
| --- | --- | --- | --- | --- |
| G1 | accounts.google.com | "Sign in with Google" at the top and a list of your Google accounts, or a box for the email | The account that runs the business's ads or profile | Seen on the official page: that you choose or sign in [19]; the title's words not confirmed |
| G2 | same | A second step: a prompt on the phone or a code. Google asks this of everyone who connects an app to Google Ads since 21 April 2026; without 2-Step Verification it asks you to add one [20] | Approve on the phone or type the code | Seen on the official page [20] |
| G2a | same | "Google hasn't verified this app". Only if Google has not finished checking ScaleX | **Advanced**, then **Go to ... (unsafe)**. Only do so if you came here from ScaleX's own button | Seen on the official page [21] |
| G3 | same | "**... wants access to your Google Account**" with your address under it, what is asked for, "Make sure you trust ...", and **Cancel** and **Continue** at the bottom | Check the address. If there is an empty box beside the permission, tick it. **Continue** | Seen on the official page, in Google's own picture of another app [22] |

- ScaleX asks for one permission, so Google should show **no box to tick**: all or nothing [22].
  Other companies' guides show an empty box, when their app asks for more [23]. Say both.
- The permission's words: for Business Profile "See, edit, create, and delete your
  Google business listings" [23]; for Google Ads "See, edit, create, and delete your
  Google Ads accounts and data". Both seen in search results only: **not confirmed**.
  They sound wider than what ScaleX does; the walk should say so before G3.
- The name at the top is the one ScaleX registered with Google. If it is not
  "ScaleX", the walk must say which name to expect.

| Message on Google's page | Why | Way out |
| --- | --- | --- |
| "Access blocked", **Error 403: access_denied** [24] | ScaleX's app is still in testing and this account is not on its list; or Google has not cleared it | Nothing the owner can do. The page should offer "tell ScaleX" |
| **admin_policy_enforced** [19] | The company's Google Workspace blocks outside apps | The company's Google administrator allows ScaleX |
| **org_internal** [19] | The app is open to one company only | ScaleX's own fault: tell ScaleX |
| **disallowed_useragent** [19] | The page opened inside another app, such as Facebook or Instagram | Open ScaleX in Chrome or Safari and start again |
| **redirect_uri_mismatch** [19] | ScaleX's own set-up | Tell ScaleX |
| "Google couldn't verify this account belongs to you", with "Recover account" [20] | 2-Step Verification is off | Google Account > Security > turn it on, wait some minutes, start again |
| ScaleX: "You cancelled on Google's screen. Nothing was connected." | Cancel, or the back button | Press the button again |

**Taking it back later:** myaccount.google.com/linkedapps, press ScaleX, **See details**,
**Remove access**, **Confirm** [25].

---

## 3. Google Ads

**Have ready:** the Google account that opens Google Ads with Admin or Standard
access; its 10-digit number (xxx-xxx-xxxx).

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | sign_in | ScaleX, /connections, the platform's row | The card "Google Ads" | **Connect** | The consent and its word box | ScaleX's code |
| 2 | sign_in | same | What ScaleX may do and never does | Type **allow**, press **Sign in with Google and allow Google Ads** | "Opening Google...", then Google | ScaleX's code |
| 3 | sign_in | accounts.google.com | G1 to G3 above | As there | Back in ScaleX | As there |
| 4 | account | ScaleX | "Signed in with Google. Pick the ad account ScaleX should read." A list: name, number, currency | Choose the one whose number matches Google Ads | The button works | ScaleX's code |
| 5 | account | same | The chosen account is marked | **Connect this ad account** | Connected | ScaleX's code |

**Ends:** "Google Ads is connected, and your consent is on record."

**Find the number and your role first.** In ads.google.com the number stands under
the account's name when you press your picture top right [26]. The role: **Admin >
Access and security** [27]. Only Standard and Admin can change campaigns [28].

| You see | What it means | Do |
| --- | --- | --- |
| "Not available yet" and a grey Connect | ScaleX's own set-up with Google is not finished | Nothing to do; not the owner's fault |
| An account marked "(a manager account...)" and grey | It holds other accounts and has no campaigns | Pick the account under it |
| Only manager accounts | You reach the ad account only through an agency's manager account | An Admin adds your address: Admin > Access and security > + > address > Admin or Standard > **Send invitation**; accept it from the email [27] |
| No accounts | Another Google account runs the ads, or there are none yet | Start again with the other account. New to Google Ads: make an account at ads.google.com first |
| Read-only or Billing role | ScaleX can read, but Google refuses changes [28] | Ask an Admin for Standard |
| A phone | The sign-in works in a normal browser. In the Google Ads app nothing needs doing | Not from a link opened inside another app (disallowed_useragent) |

| ScaleX says | Way out |
| --- | --- |
| Google hasn't approved ScaleX for real ad accounts | Wait; ScaleX's own application |
| Google refused this account | Check you can open that account in Google Ads, and that it is not closed or suspended |
| Google gave no lasting access | Remove ScaleX at linkedapps, then sign in again |
| Already connected | Disconnect the old one first |
| Start again | More than 10 minutes passed, or the page was reloaded. Press the button again |

---

## 4. Google Business Profile

**Have ready:** the Google account that is Owner or Manager of a **verified** profile.

Steps 1, 2 and 3 as Google Ads, with the card "Google Business Profile" and the
button **Sign in with Google and allow replies and hours**. Then:

| # | Point | Address | Title / what you should see | Press | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 4 | account | ScaleX | "Pick the location ScaleX reads": name and address of each | The right shop | The button works | ScaleX's code |
| 5 | account | same | The chosen location is marked | **Read this location's reviews** | Connected | ScaleX's code |

**Ends:** "Google Business Profile is connected, and your consent is on record."

**Check your role first.** Signed in to Google, search the business's name; the
editing buttons show above the results. **More > Business Profile settings >
People and access** lists you as Owner or Manager [29].

| You see | What it means | Do |
| --- | --- | --- |
| No locations | This account has no profile, or another account holds it | Start again with the other account; or its owner adds you: People and access > Add > address > Manager > Invite [29] |
| No editing buttons on Google | You have no role, or the profile is not claimed | On Google Maps open the business, **Claim this business**, **Manage now**. Taken already: Google lets you ask the present owner [30] |
| "Get verified" | The profile is not proved yours yet | Phone, text, email, video or postcard, whichever Google offers. A postcard takes up to 14 days and its code lasts 30. Google's check takes up to 5 working days [31] |
| No profile at all | | business.google.com/add, then verify [30] |
| You became a manager this week | For 7 days a new manager cannot remove or hand over a profile [29] | Connecting is not on that list; go on |
| A phone | In the Google Maps app the profile is managed under your picture. The sign-in itself works in a normal browser | |

| Message | Way out |
| --- | --- |
| Google's "Access blocked" or an unverified warning, for people outside ScaleX's test list. Developers report this for this very permission since July 2026, with Google showing nothing to fix [24] | ScaleX's own set-up. Test with an outside account before telling owners it works |
| ScaleX: Google hasn't allowed ScaleX to read Business Profiles yet | Wait: ScaleX's application to Google |
| ScaleX: allow what is asked | An empty box was left unticked at G3. Again, tick it |
| Start again | Over 10 minutes. Press the button again |

---

## 5. Meta Ads, reading (the key)

**Have ready:** full control of the business portfolio in Meta; the ad account in
that portfolio; a phone and email for Meta's codes; a computer. About 20 minutes,
the longest of the nine.

**Two things the present steps don't say:** a first-timer must register as a Meta
developer before an app can be made, and **not every business has system users**
[34]. Where the owner has none, this road ends; the Facebook sign-in
(section 6) or an exported file is the other way.

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | start | ScaleX, /connections | The card "Meta Ads": Ad account ID, System user access token | Open Meta in a new tab | | ScaleX's code |
| 2 | start | developers.facebook.com | Meta's developer page. First time: **Get Started** | **Get Started** > **Next** (accepts the terms) > code from the phone and the email > what describes you | You are registered. Been here before: skip | Seen on the official page [32] |
| 3 | make_key | developers.facebook.com/apps/creation | App name and contact email | Type a name, for example ScaleX, press **Next** | Use cases | Seen on the official page [33] |
| 4 | make_key | same | A list of use cases, some greyed once one is chosen | Tick **Measure ad performance data with Marketing API**, press **Next** | Business | Seen on the official page [35] |
| 5 | make_key | same | Your business portfolios | Choose the one that holds the ad account. **Next** | Requirements, then Overview | Seen on the official page [33] |
| 6 | make_key | same | A summary | **Next**, then **Go to dashboard** | The app's own page. Nothing more to do here | Seen on the official page [33] |
| 7 | reader | business.facebook.com/settings | The portfolio's name at the top left. Users, Accounts and more in the menu | **Users > System users** | A list, empty the first time | Seen on the official page [34] |
| 8 | reader | same | | **Add** (Meta's help: **Add new system user**) | A window "Create system user" | Seen on the official page [34][36] |
| 9 | reader | same | A name and a role | Type **ScaleX**, choose **Employee**, press **Create system user** | The new user, with its buttons | Seen on the official page [34][36] |
| 10 | permissions | same | **Assign assets** | **Assign assets** > Apps > your app > **Manage app** > **Assign assets** | The app stands under the user. It can take minutes: reload | Seen on the official page [36] |
| 11 | permissions | same | The same window | **Assign assets** > Ad accounts > your ad account > **View performance** > **Assign assets** | Both stand under the user | The window: seen on the official page [36]. The name "View performance": not confirmed |
| 12 | permissions | same | **Generate token** (Meta's help: **Generate new token**) | Press it, choose the app, choose how long it lasts | A list of permissions | Seen on the official page [34][36] |
| 13 | permissions | same | Many names with boxes | Tick only **ads_read**. Untick any other | The button works | Seen on the official page [36] |
| 14 | copy_key | same | **Generate token**, then a long line of letters | Press it, then copy the line. It is shown once | Paste it into ScaleX at once | Seen on the official page [34] |
| 15 | number | adsmanager.facebook.com | The account's name with its number in the list at the top; also after `act=` in the address | Copy the number, with or without act_ | Back to ScaleX | Seen on the official page [37] |
| 16 | number | ScaleX | The two boxes | Paste both, **Connect Meta Ads** | "Checking..." then connected | ScaleX's code |

**Ends:** "Meta Ads is connected. Its figures are being read now.", then how many days were read.
In all three the card's own name for the platform stands first.

### How the screen can differ

| You see | What it means | Do |
| --- | --- | --- |
| No use case with "Marketing API" | Your account sees another list | Choose **Other** > **Next** > **Business** (not Consumer) > **Next** > name and portfolio > **Create app** [38] |
| No portfolio at step 5, or "I don't want to connect a business portfolio yet" | There is none on this Facebook account | **Create a business portfolio**. An app without a portfolio cannot be used by a system user [34] |
| No "System users" in the menu | You don't have full control of the portfolio; or Meta hasn't given this business the feature [34] | Ask whoever has full control. If they don't see it either, use another way in |
| "Settings" in Meta Business Suite and not "Business settings" | The same page, newer name [34] | Go on |
| No ad account to assign at step 11 | It belongs to a person, or to an agency's portfolio | Settings > Accounts > Ad accounts > Add (names not confirmed). If an agency owns it, ask them to share it |
| Only 60 days, or 60 days and "Never" | How long the key lasts. 60 days: seen on Meta's page [36]. "Never": not confirmed | Never if it is there. With 60 days ScaleX stops reading then: make a new key |
| Meta asks for the password or a code again | Two-step protection | Do it; you come back to the same page |
| A phone | Not confirmed that Settings shows system users there | Use a computer |

### What goes wrong

| Message | Why | Way out |
| --- | --- | --- |
| Meta: the permissions list is empty, or "No permissions available" (not confirmed) | The user has no role on the app, or the app has no use case | Step 10 again, reload, wait some minutes |
| Meta: no app to choose at step 12 | The app is in another portfolio | Link the app to this portfolio, or make it again under it |
| Meta: another person must approve | Portfolios can ask a second person with full control | They approve it under Settings |
| ScaleX: the key was not accepted | Cut while copying, expired or withdrawn | Step 12 again; the old line cannot be shown again |
| ScaleX: the key can't read this ad account | Step 11 missed, or another number | Do step 11, compare the number |
| ScaleX: the key can do more than read, and names what | A box beside ads_read was ticked at step 13 | Make a new key with ads_read alone |

---

## 6. Facebook: posting to a Page, or running Meta ads (the sign-in)

Two cards, one road. **While ScaleX's Meta app is in testing, this works only for
people ScaleX has invited, and only testers see what is posted.** The card says so.

**Have ready:** the Facebook profile with full control of the Page (or that runs
the ad account); an Instagram professional account already linked to that Page, if
posts should go there too.

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | sign_in | facebook.com/settings/?tab=applications | Testing only: "Requests" with ScaleX's invitation | **Accept** | | Seen on the official page [39], for a close kind of tester; not confirmed for a plain one |
| 1 | sign_in | ScaleX, /connections, the platform's row | The card, with "Invited testers: sign in with Facebook" | **Connect**, type **allow** | The button works | ScaleX's code |
| 2 | sign_in | same | | **Sign in with Facebook and pick the Page** (or **...pick the ad account**) | Facebook | ScaleX's code |
| 3 | sign_in | www.facebook.com | Facebook's login, only if you are not signed in | Email and password, then the code if asked | 4 | Seen on the official page [40] |
| 4 | sign_in | same | ScaleX's name, your own name, what is asked | **Continue** or **Continue as (your name)** | The list of Pages, one or more windows | Seen on the official page: that this window comes [40]. Button names not confirmed [42] |
| 5 | sign_in | same | Your Pages; then your Instagram accounts; for ads, your ad accounts | Tick the business's Page and its Instagram. "Current Pages only" is enough | The permissions | Seen on the official page: that Pages are chosen one by one [41]. Words not confirmed [42] |
| 6 | sign_in | same | What ScaleX will be able to do, with switches | Leave everything on. **Save** or **Continue**, then **Got it** or **OK** if asked | Back in ScaleX | Seen on the official page: that parts can be refused [41]. Button names not confirmed |
| 7 | account | ScaleX | "Pick the Page ScaleX may act on", each with "Instagram (name) too" or "no Instagram account linked: Facebook only". For ads: "Pick the ad account ScaleX may act on", active or not | The right one | The button works | ScaleX's code |
| 8 | account | same | | **Allow and connect this Page** or **Allow and connect this ad account** | Connected | ScaleX's code |

**Ends:** "(name) is connected through Facebook, and your consent is on record."

### How the screen can differ

| You see | What it means | Do |
| --- | --- | --- |
| "Continue as (name)" at once and no list of Pages | You signed in to ScaleX before; Facebook remembers what you chose then | Press **Edit settings** (older: **Edit previous settings**), tick the missing Page **and** those you had [42][43] |
| Another person's name | A shared computer | The link under the button to use another account, or sign out of facebook.com first |
| Your Page's name, not yours, at the top of Facebook | You switched to the Page's profile | Switch back to your own profile: a Page cannot sign in. Not confirmed on an official page |
| The Page is not in the list | You have no full control of it | On Facebook: the Page > Settings > Page setup > Page access. Who has full control adds you |
| "no Instagram account linked: Facebook only" | Instagram is not professional or not linked to the Page | Link it in the Page's settings, then sign in again; or connect Facebook only |
| Signed in for ads and now for posting | One Facebook account can be used for one of the two in ScaleX | Use a second person's account for the other |
| A phone | A link may open the Facebook app and lose the way back. Reported by others: the page stays on "Redirecting" [42] | Use a computer, or a normal browser window; turn off an ad blocker |

### What goes wrong

| Message | Why | Way out |
| --- | --- | --- |
| Facebook: "Feature unavailable", login not available for this app (not confirmed) | ScaleX's app is in testing and you are not invited, or Meta paused it | Accept the invitation (step 0), else tell ScaleX |
| Facebook asks nothing and returns "not completed" | Cancel or Not now was pressed | Start again |
| ScaleX: no Page it may act on | No Page was ticked at step 5 | Again, **Edit settings**, tick it |
| ScaleX: no ad account | This profile has no role on one | The owner of the ad account gives you Advertiser or Admin [44] |
| ScaleX: Meta refused a permission | A switch was turned off at step 6 | Again, all on |
| ScaleX: start again | More than 10 minutes, also while choosing at step 7 | Press the button again |

**Taking it back later:** on Facebook, your picture > Settings & privacy > Settings >
**Business integrations** > ScaleX > **Remove** [45]. Facebook ends a sign-in by
itself after 90 days without use [41][45].

### The other road: the owner's own Meta app

Behind "Or: set up your own Meta app" on the same card. It is section 5 with these differences:

- Step 4: for posting choose the use case for managing a Page (and Instagram); for ads
  **Create & manage ads with Marketing API** [35]. The posting use case's name: not confirmed.
- Step 11: assign the **Page** and the Instagram account with full control, or the
  ad account with the right to manage campaigns. Names not confirmed.
- Step 13: tick every permission the card lists, not only ads_read.
- The numbers: **Page ID** is on Facebook under your picture > See all profiles > the
  Page > the Page's name > **Transparency and privacy policy** [46]. The Instagram
  account's number is optional in ScaleX. The ad account's number as step 15.
- Ends with "access token", "Page id" or "ad account id", the word **allow**, and
  **Allow and connect**.

---

## 7. Instagram posting (the sign-in)

**Have ready:** the Instagram name and password, and the phone that gets its codes.
The account must be **professional** (business or creator).

ScaleX asks this first (TASKS-TEDI 147): "Yes" skips A1 to A5, "No" starts at A1, and who
isn't sure is sent to A1: a professional account has **Business tools and controls** or **Creator
tools and controls** there instead (Instagram's help, from search results on 2026-12-29).

### First, if the account is personal

| # | Point | Where | What you should see | Press | Mark |
| --- | --- | --- | --- | --- | --- |
| A1 | account | Instagram app, your profile | The three lines top right | The lines > **Account type and tools** (under "For professionals") | Seen on the official page [47] |
| A2 | account | same | **Switch to professional account**. If it isn't there and you see professional tools, the account is professional: go to the sign-in | Press it, choose what the business does, press it again | Seen on the official page [47] |
| A3 | account | same | Creator or Business | **Business** for a shop or company, **Creator** for a person people follow, then **Next** | Seen on the official page [47]; which suits whom: Instagram's help, from search results |
| A4 | account | same | Contact details | **Next**, or **Don't use my contact info** | Seen on the official page [47] |
| A5 | account | same | A question about Facebook | **Skip** is fine: ScaleX's sign-in needs no Page | Seen on the official page [47] |

On a computer the order differs: instagram.com > **More** > Settings > Account type and
tools > Switch to professional account > Business > Next > the kind of business >
Done > Continue > Save > Done [47].

**Say before A2:** a private account becomes public and everyone waiting to follow is let in [47].

### The sign-in

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | account | instagram.com > Settings > Apps and websites > **Tester invites** | While ScaleX's app is in testing: its invitation | **Accept** | | Not confirmed (others describe it) |
| 1 | sign_in | ScaleX, /connections, the platform's row | The card "Instagram" | **Connect**, type **allow** | The button works | ScaleX's code |
| 2 | sign_in | same | | **Sign in with Instagram and allow posting** | Instagram | ScaleX's code |
| 3 | sign_in | www.instagram.com | Instagram's login, only if you are not signed in | Name and password, then the code | 4 | Seen on the official page [48] |
| 4 | sign_in | same | ScaleX's name, **the account's name**, what is asked: basics and posting | Check the account. Leave everything on. **Allow** | Back in ScaleX | Seen on the official page: the window [48]. The name "Allow": not confirmed |

**Ends:** "Instagram is signed in, and your consent is on record."

| You see | What it means | Do |
| --- | --- | --- |
| Another account's name at 4 | The browser is signed in to your private account | Go back, open instagram.com, switch to the business's, start again; or a private window |
| A window that also asks for a business portfolio or offers Facebook | Meta's newer "Unified Login" [49]. ScaleX's sign-in is the older one today | Tell ScaleX; see "To correct in ScaleX" |
| "Save your login info?" | Instagram's own question | Either answer |
| A phone | Works in the browser; the Instagram app may offer to open. Not confirmed | Stay in the browser |

| Message | Way out |
| --- | --- |
| Instagram: "Insufficient Developer Role" (not confirmed) | The invitation is not accepted: step 0 |
| Instagram: "Invalid platform app" (not confirmed) | ScaleX's own set-up: tell ScaleX |
| ScaleX: "... is a personal account" | A1 to A5, then sign in again |
| ScaleX: "allow everything listed" | A switch was off at 4: again, all on |
| ScaleX: "You cancelled on Instagram's page. Nothing was connected." | Press the button again |
| ScaleX: "expired or was already used" | More than 10 minutes, or the page was reloaded: start again |

---

## 8. TikTok ads (the sign-in)

**Have ready:** the TikTok for Business login that runs the ads, and **its inbox
open in another tab**: TikTok emails a code in the middle, and ScaleX waits 10 minutes.

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | sign_in | ScaleX, /connections, the platform's row | The card "TikTok ad management" | **Connect**, type **allow** | The button works | ScaleX's code |
| 2 | sign_in | same | | **Sign in with TikTok and allow these** | TikTok for Business | ScaleX's code |
| 3 | sign_in | business-api.tiktok.com/portal/auth | A login, only if you are not signed in | Email and password of TikTok for Business, not of the TikTok app | 4 | Not confirmed |
| 4 | sign_in | same | ScaleX's name and the list of what it asks | Check every permission is ticked. Tick that you agree to TikTok's terms. **Confirm** | A window for a code | Seen on the official page [50]. That there are ticks: not confirmed [51] |
| 5 | sign_in | same | The email address, partly hidden | **Send Code**; solve the picture puzzle if one comes (not confirmed [51]) | An email from TikTok | Seen on the official page [50] |
| 6 | sign_in | your inbox, then the same page | The code in the email | Type it, **Confirm** (others see **Verify** [51]) | Back in ScaleX | Seen on the official page [50] |

**Ends:** "TikTok is connected, and your consent is on record." The card lists the
ad accounts. There is nothing to pick.

| You see | What it means | Do |
| --- | --- | --- |
| No code step | You passed it within the last 48 hours for ScaleX [50] | Go on |
| Another login's name | Several TikTok for Business logins | **Switch Account** (not confirmed [51]) |
| The code goes to somebody else | The login belongs to an agency or a former colleague | Use your own login; an Admin of the Business Center gives it the ad account [52][53] |
| You are Analyst | You can look but not change (not confirmed) | An Admin makes you Operator or Admin of the ad account |
| No ad account yet | | Make one at ads.tiktok.com first |
| ScaleX's card lists developer steps and missing settings | ScaleX's own set-up is not finished. An owner should never see this | Nothing to do |
| A phone | The code and the puzzle work better on a computer. Not confirmed on a phone | Use a computer |

| Message | Way out |
| --- | --- |
| TikTok: **Redirect Url Not Match** [53] | ScaleX's own set-up: tell ScaleX |
| TikTok: something abnormal, try later [50] | Wait some minutes, start again |
| The code does not come | Look in spam; **Send Code** again after a minute; check whose address it is |
| ScaleX: TikTok didn't grant exactly the permissions | A tick was missing at step 4: again, all ticked |
| ScaleX: "TikTok showed ScaleX no ad account for that sign-in" | Another login runs the ads, or yours has no access in the Business Center [53] |
| ScaleX: TikTok didn't accept the sign-in | TikTok is still checking ScaleX's app, or the time ran out |
| ScaleX: "expired or was already used" | The code took more than 10 minutes: start again with the inbox open |

**Taking it back later:** ads.tiktok.com/ac/page/authorizations, **Remove** beside ScaleX [53].

---

## 9. TikTok posting (the sign-in)

**Have ready:** the TikTok account the videos go to. **Until TikTok has checked
ScaleX's app, every post is private and the account itself must be private.** Use a
spare account until then. To make it private: TikTok app > Profile > Menu > Settings
and privacy > **Private account** > on [54].

| # | Point | Address | Title / what you should see | Press, type or copy | What comes next | Mark |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | sign_in | ScaleX, /connections, the platform's row | The card "TikTok" | **Connect**, type **allow** | The button works | ScaleX's code |
| 2 | sign_in | same | | **Sign in with TikTok and allow posting** | TikTok | ScaleX's code |
| 3 | sign_in | www.tiktok.com | TikTok's login, only if you are not signed in: a code to scan, phone or email, or Google | The way you always sign in | 4 | Seen on the official page [55]; the ways offered not confirmed |
| 4 | sign_in | same | ScaleX's name, your account's picture and name, what is asked | Check the account. Leave everything on; if there is **Edit access**, open it and see that all is on (not confirmed [57]). Then **Continue** or **Authorize** | Back in ScaleX | Seen on the official page: the window, its switches and **Cancel** [55][56]. The button's name differs between sources: not confirmed [57] |

**Ends:** "TikTok posting is connected, and your consent is on record." There is
nothing to pick.

| You see | What it means | Do |
| --- | --- | --- |
| Another account's name | The browser is signed in to it | **Switch account** under the picture (not confirmed [57]), or sign out on tiktok.com |
| You don't know the password | You always signed in on the phone | Scan the code with the TikTok app, if it is offered |
| A phone | The TikTok app may open and ask there. Not confirmed | Approve in the app, then return to the browser with ScaleX |

| Message | Way out |
| --- | --- |
| ScaleX: "allow everything listed" | A switch was off: again, all on |
| ScaleX: "You cancelled on TikTok's screen. Nothing was connected." | Press the button again |
| ScaleX: "expired or was already used" | More than 10 minutes: start again |
| ScaleX: "already connected" | Take back the old one first |
| Connected, but nobody else sees the post | TikTok has not checked ScaleX's app yet, so posts are private. Not the owner's fault: wait |

**Taking it back later:** TikTok app > Profile > Menu > Settings and privacy >
Security & permissions > Apps and services permissions > ScaleX > **Remove access** [56].

---

## Other languages

Each platform shows the language of the signed-in account, not ScaleX's. So the
walk should show the English name and the owner's own beside it. The names below
stand on Google's own translated help pages [6][7][11][15]. A dash means Google's page
gave none. Google's Cloud help has no Hungarian or Russian version of the key page:
it answers in English.

| English | magyar | Deutsch | español | français | русский | 简体中文 |
| --- | --- | --- | --- | --- | --- | --- |
| Analytics: Admin | Adminisztrálás | Verwaltung | Administrador | Administration | Администратор | 管理 |
| Access Management | Hozzáférés-kezelés | Zugriffsverwaltung | Gestión de accesos | Gestion des accès | Управление доступом | 访问权限管理 |
| Add users | Felhasználók hozzáadása | Nutzer hinzufügen | Añadir usuarios | Ajouter des utilisateurs | Добавить пользователей | 添加用户 |
| Notify new users by email | Új felhasználók értesítése e-mailben | Neue Nutzer per E-Mail benachrichtigen | Notificar a los usuarios nuevos por correo electrónico | Informer les nouveaux utilisateurs par e-mail | Уведомить новых пользователей по электронной почте | 通过电子邮件通知新用户 |
| Viewer | Megtekintő | Betrachter | Lector | Lecteur | Читатель | 查看者 |
| Add | Hozzáadás | Hinzufügen | Añadir | Ajouter | Добавить | 添加 |
| Search Console: Settings | Beállítások | Einstellungen | Ajustes | Paramètres | Настройки | 设置 |
| Users and permissions | Felhasználók és engedélyek | Nutzer und Berechtigungen | Usuarios y permisos | Utilisateurs et autorisations | Пользователи и разрешения | 用户和权限 |
| Add user | Felhasználó hozzáadása | Nutzer hinzufügen | Añadir usuario | Ajouter un utilisateur | Добавить пользователя | 添加用户 |
| Restricted (as the user type is named) | Korlátozott jogú felhasználó | - | Usuario con acceso restringido | Utilisateur avec accès limité | Пользователь с правом ограниченного доступа | 权限受限制的用户 |
| Cloud: Keys | - | Schlüssel | Claves | Clés | - | 密钥 |
| Add key | - | Schlüssel hinzufügen | Añadir clave | Ajouter une clé | - | 添加密钥 |
| Create new key | - | Neuen Schlüssel erstellen | Crear clave | Créer une clé | - | 创建新密钥 |
| Create | - | Erstellen | Crear | Créer | - | 创建 |

Meta's, Instagram's and TikTok's names in other languages were not looked up.
Google's sign-in page has its own language list at the bottom left [22].

---

## Seen live, 28 December 2026

Looked at signed in (Google, Facebook) or as a public page; nothing was pressed that changes anything. `verified: true` for all of these.

| Where | What it says there |
| --- | --- |
| console.cloud.google.com/projectcreate | The page is titled **New Project**; the box is **Project name**, filled in already with a made-up name; then **Organization**, **Parent resource**, **Create** |
| Google Cloud, the page of each API | **Product details**, the API's name, **Enable**. With no project yet the bar at the top says **Select a project** |
| Google Cloud, Service Accounts, with no project | "To view this page, select a project." and **Create project** |
| Search Console with no site | One button, **Add a website**, then platform accounts to add. Not two boxes |
| developers.facebook.com | Top right: **Login** when not signed in to Facebook, **Get Started** when signed in and not registered |
| business.facebook.com, Settings, Users, System users | **Add** stays pale until the portfolio has an app: "In order to add a system user, an app must be part of this business portfolio. Please add an app." |
| adsmanager.facebook.com, first visit | Meta's non-discrimination policy has to be accepted before the page can be used |
| tiktok.com/login | **Use QR code**, **Use phone / email / username**, then Facebook, Google, Apple |

## To correct in ScaleX

Reported here, not changed. Ordered by what stops an owner first.

1. **Analytics and Search Console: a new reader may be refused by Google, again in
   December 2026** [12][13][17][18]. The steps (`connections.steps.ga4`,
   `.search_console`) say nothing of it, so the owner believes the mistake is theirs.
   Say it beside the "add user" step. The lasting repair is **Sign in with Google**
   for both (read-only permissions), which also removes the whole Google Cloud part.
2. **Google Business Profile: test the sign-in with an account outside the test
   list.** Developers report `business.manage` blocked or warned about for outsiders
   while Google shows nothing to fix [24].
3. **Meta Ads: two steps are missing at the front**: registering as a developer
   (first time only) [32], and choosing **Business** as the app's type on the "Other"
   road [38]. And say before the start that not every business has system users [34].
4. **TikTok ads: TikTok emails a code in the middle** [50], inside ScaleX's 10 minutes.
   Say "open that inbox first"; consider a longer wait for this one sign-in.
5. **Owners see set-up text meant for the server** on the TikTok ads card (developer
   steps, missing settings) and the Google Ads card ("Missing: ..."). Show "Not
   available yet" alone.
6. **Google Cloud asks for 2-Step Verification**: personal accounts since 12 May 2025,
   organizations since 20 October 2026 [2]. No step says so.
7. **Instagram:** Meta now recommends Unified Login for new connections and brings new
   features only there; the sign-in ScaleX uses is described as for existing ones [49].
   It still works by Meta's page. Others say apps made since about late October 2026
   cannot use the older one (not confirmed): check when ScaleX's Meta app was made.
8. **Facebook, second time:** the walk needs the **Edit settings** picture. Without it
   the owner presses Continue and gets the old Pages back [42][43].
9. **Smaller words.** Analytics "Property access management" is "Access Management" in
   Google's help [7]. Meta: "Add" is also "Add new system user", "Generate token" also
   "Generate new token" [34]. Meta ad account number: the list at the top of Ads
   Manager, or `act=` in the address [37]. Google's take-back page is now
   myaccount.google.com/linkedapps [25], not Security > Third-party connections.

## Not confirmed, and how to settle it

Each needs one person signed in to a test account, looking and taking no picture:

- The exact button names on Facebook's, Instagram's and TikTok's permission pages.
- Whether Google shows a box to tick for ScaleX's single permission, and the
  permission's exact words for Ads and Business Profile.
- The name of the ad account right at Meta step 11, and the key's "Never" choice.
- The window Google Cloud shows when an organization forbids key files.
- What a phone does at each sign-in when that platform's app is installed.
- TikTok for Business's own login page.

---

## Sources

"Read" means the page itself was opened and read on 27 December 2026. "Search" means
only a search result's text was seen. "No date" means the page shows none.

| n | Address | Page's date | How |
| --- | --- | --- | --- |
| 1 | courses.spatialthoughts.com/google-cloud-sign-up.html; Google's skills.google labs describe the same window | no date | Search |
| 2 | https://docs.cloud.google.com/docs/authentication/mfa-requirement | no date | Read |
| 3 | https://developers.google.com/workspace/guides/create-project | no date | Read |
| 4 | https://support.google.com/googleapi/answer/6158841 | no date | Read |
| 5 | https://docs.cloud.google.com/iam/docs/service-accounts-create | 16 December 2026 | Read |
| 6 | https://docs.cloud.google.com/iam/docs/keys-create-delete | 16 December 2026 | Read |
| 7 | https://support.google.com/analytics/answer/9305788 | no date | Read |
| 8 | https://developers.google.com/analytics/devguides/reporting/data/v1/property-id | no date | Read |
| 9 | https://support.google.com/analytics/answer/9304153 | no date | Read |
| 10 | https://support.google.com/analytics/answer/12270356 | no date | Read |
| 11 | https://support.google.com/analytics/answer/9305587 (the roles' names) | no date | Read, for the names only |
| 12 | https://support.google.com/analytics/thread/427838065 (Google's community) | 16 June 2026 | Read |
| 13 | https://support.google.com/analytics/thread/481369458 (Google's community, users and a volunteer expert) | 14 December 2026 | Read |
| 14 | https://koppelvlak.com/blog/google-analytics-service-account-email-doesnt-match/ (not Google) | 4 November 2026 | Read |
| 15 | https://support.google.com/webmasters/answer/7687615 | no date | Read |
| 16 | https://support.google.com/webmasters/answer/34592 | no date | Read |
| 17 | https://support.google.com/webmasters/thread/429020059, also /429294699 and /440146857 (community); https://piunikaweb.com/2026/05/01/google-service-account-email-not-found-bug/ | April to May 2026 | Read |
| 18 | github.com, mainwp/docs pull 387 and contentflurry pull 278 (other companies' guides) | 9 and 18 December 2026 | Read |
| 19 | https://developers.google.com/identity/protocols/oauth2/web-server | no date | Read |
| 20 | https://developers.google.com/ads/blog/posts/2026/04/multi-factor-authentication-requirement | 17 April 2026 | Read |
| 21 | https://developers.google.com/nest/device-access/reference/errors/authorization; https://support.google.com/cloud/answer/7454865 | no date | Read |
| 22 | https://developers.google.com/identity/protocols/oauth2/resources/granular-permissions (with Google's pictures of the page) | 19 November 2026 | Read |
| 23 | support.vistasocial.com and a Brandwatch help page (not Google) | no date | Search |
| 24 | Google's developer forum, thread 384175 | 23 July to 22 December 2026 | Read |
| 25 | https://support.google.com/accounts/answer/13533235 | no date | Read |
| 26 | https://support.google.com/google-ads/answer/1704344 | no date | Read |
| 27 | https://support.google.com/google-ads/answer/6372672 | no date | Read |
| 28 | https://support.google.com/google-ads/answer/9978556 | no date | Read |
| 29 | https://support.google.com/business/answer/3403100 | no date | Read |
| 30 | https://support.google.com/business/answer/2911778 | no date | Read |
| 31 | https://support.google.com/business/answer/7107242 | no date | Read |
| 32 | https://developers.facebook.com/documentation/development/register | 19 September 2024 | Read |
| 33 | https://developers.facebook.com/documentation/development/create-an-app | not noted | Read |
| 34 | https://www.facebook.com/business/help/503306463479099 | no date | Read |
| 35 | https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases | not noted | Read |
| 36 | https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens (the same window, described for another Meta product) | not noted | Read |
| 37 | https://www.facebook.com/business/help/1492627900875762 | no date | Read |
| 38 | https://developers.facebook.com/documentation/development/create-an-app/other-app-types | not noted | Read |
| 39 | https://developers.facebook.com/documentation/development/build-and-test/app-roles | not noted | Read |
| 40 | Meta's page on building the Facebook login by hand (developers.facebook.com/documentation/facebook-login/guides) | not noted | Read |
| 41 | https://developers.facebook.com/documentation/facebook-login/guides/permissions | 3 March 2026 | Read |
| 42 | https://www.mentbot.com/help/facebook-returned-no-pages; https://github.com/gitroomhq/postiz-app/pull/2476 (not Meta) | no date; 23 November 2026 | Read |
| 43 | https://help.agencyanalytics.com/en/articles/2018704-connect-and-filter-facebook-ads-meta-ads (not Meta) | "over 2 weeks ago" | Read |
| 44 | https://www.facebook.com/business/help/155909647811305 | no date | Read |
| 45 | https://www.facebook.com/help/405094243235242 | no date | Read |
| 46 | https://www.facebook.com/help/1503421039731588 | no date | Read |
| 47 | https://help.instagram.com/502981923235522 | no date | Read |
| 48 | https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login | not noted | Read |
| 49 | https://developers.facebook.com/documentation/instagram-platform/overview and .../instagram-api-with-unified-login | not noted | Read |
| 50 | https://business-api.tiktok.com/portal/docs/marketing-api-authorization/v1.3 | 2026 at the foot | Read |
| 51 | https://help.agencyanalytics.com/en/articles/5614296-connect-tiktok-ads (not TikTok) | no date | Read |
| 52 | https://ads.tiktok.com/help/article/roles-permissions-faq | August 2025 | Read |
| 53 | https://business-api.tiktok.com/portal/docs/marketing-api-authorization-faqs/v1.3 | 2026 at the foot | Read |
| 54 | https://www.tiktok.com/support/faq_detail?id=7543538137926998533 | no date | Read |
| 55 | https://developers.tiktok.com/doc/login-kit-web | 26 November 2026 | Read |
| 56 | https://www.tiktok.com/support/faq_detail?id=7543604785694562872 | no date | Read |
| 57 | "Continue": https://help.agencyanalytics.com/en/articles/9039439-connect-tiktok (read). "Edit access" and "Authorize": creatorsupport.freshdesk.com (impact.com). "Switch account": support.repurpose.io, 4 November 2026 (not TikTok) | mostly no date | Search, but for the first |

What ScaleX itself shows was read in the code on the same day: `lib/execution/*-login.ts`,
`lib/execution/tiktok-posting.ts`, `components/connections/*Section.tsx`,
`components/connections/setup-steps.ts` and `connections.*` in `messages/en.json`.
Another run was building the walk at the same time, so ScaleX's own words may have moved.
