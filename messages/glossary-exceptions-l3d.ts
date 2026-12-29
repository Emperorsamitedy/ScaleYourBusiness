// L-3d's glossary exceptions (messages/catalogue.test.ts, rule 2): messages
// whose English uses a glossary word in another sense — a provider's own
// product or permission name, a scope code, a verb — so a translation
// rightly uses another word. Kept in their own file so L-3c's and L-3d's
// lists merge without touching each other. Each names its terms and why;
// the catalogue test fails an exception that has gone stale.

const META_PORTFOLIO =
  "Meta's own names (Meta Business Suite, business portfolio, business settings, a Business app), as Meta names them in each language";
const GOOGLE_PROFILE =
  "Google Business Profile: Google's product name, as Google names it in each language";

const GOOGLE_ROLE = "Google Analytics' own Viewer role, as Google names it in each language";
const GOOGLE_READER = "Google Cloud's own Service accounts page, as Google names it";
const INSTAGRAM_KIND = "Instagram's own kind of account, Business, as Instagram names it";
const TIKTOK_BUSINESS = "TikTok for Business: TikTok's product name";
const META_LISTS = "Accounts and Ad accounts: menu names, as Meta's own page writes them";
const BANK_ACCOUNT = "the bank account the statement is for, not a sign-in or connected account";

export const L3D_GLOSSARY_EXCEPTIONS: Record<string, { terms: string[]; reason: string }> = {
  "connections.guide.shopify.s2.grant": {
    terms: ["customer"],
    reason: "the Shopify scope code read_customers, not a word to translate",
  },
  "connections.settings.cartsCustomers": {
    terms: ["customer"],
    reason: "only the Shopify scope code read_customers names customers here",
  },
  "connections.guide.ga4.s0.why": {
    terms: ["viewer"],
    reason: "Google Analytics' own Viewer role, not SYB's viewer role",
  },
  "connections.verify.reported": {
    terms: ["report"],
    reason: "“reports which permissions”: the verb, not SYB's report",
  },
  "connections.write.tier.unseen": {
    terms: ["report"],
    reason: "“Meta reports it”: the verb, not SYB's report",
  },
  "connections.write.tier.note": {
    terms: ["report", "review"],
    reason:
      "“Meta reports” (the verb) and Meta's own app review, not SYB's report or customer reviews",
  },
  "connections.steps.meta_ads.s3": {
    terms: ["business"],
    reason: "Business: the kind of app, as Meta's own page writes it",
  },
  "connections.steps.meta_ads.s5": {
    terms: ["business"],
    reason: "only the address business.facebook.com, not a word to translate",
  },
  "connections.instagram.steps.s2": {
    terms: ["business"],
    reason: "Instagram's own account type, as Instagram names it in each language",
  },
  "connections.steps.meta_ads.s11": {
    terms: ["manager"],
    reason: "Ads Manager: Meta's product name, not SYB's manager role",
  },
  "connections.write.ownAppSteps.meta_ads.s6": {
    terms: ["manager"],
    reason: "Ads Manager: Meta's product name, not SYB's manager role",
  },
  "connections.write.ownAppSteps.meta_publish.s0": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.ownAppSteps.meta_publish.s1": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.ownAppSteps.meta_publish.s3": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.ownAppSteps.meta_ads.s0": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.ownAppSteps.meta_ads.s1": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.ownAppSteps.meta_ads.s3": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.route.ownAppStandard": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.disconnectNote": { terms: ["business"], reason: META_PORTFOLIO },
  "connections.write.access.standard.body": {
    terms: ["approval"],
    reason:
      "Meta's own approvals of SYB (Advanced Access and the verifications), not the owner approving a proposal",
  },
  "connections.write.facebook.testerNote": {
    terms: ["approval"],
    reason: "granting permissions in Meta's own dialog, not the owner approving a proposal",
  },
  "connections.write.route.signInOn": {
    terms: ["approval"],
    reason: "granting permissions in Meta's own dialog, not the owner approving a proposal",
  },
  "connections.write.route.testersOn": {
    terms: ["team"],
    reason: "SYB's own staff (“the SYB team”), not the business's team",
  },
  "connections.write.route.testersOff": {
    terms: ["team"],
    reason: "SYB's own staff (“the SYB team”), not the business's team",
  },
  "connections.write.label.google_business_reviews": {
    terms: ["business"],
    reason: GOOGLE_PROFILE,
  },
  "connections.google.label": { terms: ["business"], reason: GOOGLE_PROFILE },
  "connections.google.connected": { terms: ["business"], reason: GOOGLE_PROFILE },
  "connections.google.reason.already_connected": { terms: ["business"], reason: GOOGLE_PROFILE },
  "connections.google.reason.scope": { terms: ["business"], reason: GOOGLE_PROFILE },
  "connections.google.reason.no_locations": { terms: ["business"], reason: GOOGLE_PROFILE },
  "connections.google.reason.google_permission": { terms: ["business"], reason: GOOGLE_PROFILE },
  "landing.chart.title": {
    terms: ["stock"],
    reason: "“read like a stock”: a share on a market, not goods on hand",
  },
  "connections.bank.currency": {
    terms: ["account"],
    reason: "the bank account the statement is for, not a sign-in or connected account",
  },
  "connections.bank.overlap": {
    terms: ["account"],
    reason: "what was in the bank account, not a sign-in or connected account",
  },
  "connections.guides.ga.reader.do": { terms: ["viewer"], reason: GOOGLE_ROLE },
  "connections.guides.top.service_accounts": { terms: ["account"], reason: GOOGLE_READER },
  "connections.guides.cloud.make_reader.where": { terms: ["account"], reason: GOOGLE_READER },
  "connections.guides.ig.ask.means": { terms: ["business"], reason: INSTAGRAM_KIND },
  "connections.guides.ig.ask.tells": { terms: ["business"], reason: INSTAGRAM_KIND },
  "connections.guides.ig.account.already.when": { terms: ["business"], reason: INSTAGRAM_KIND },
  "connections.guides.ig.switch.do": { terms: ["business"], reason: INSTAGRAM_KIND },
  "connections.guides.tkads.inbox.other.do": { terms: ["business"], reason: TIKTOK_BUSINESS },
  "connections.guides.tkads.sign_in.do": { terms: ["business"], reason: TIKTOK_BUSINESS },
  "connections.guides.tkads.done.none.do": { terms: ["business"], reason: TIKTOK_BUSINESS },
  "connections.guides.shopify.permissions.carts.do": {
    terms: ["customer"],
    reason: "the Shopify scope code read_customers, not a word to translate",
  },
  "connections.guides.shopify.customer_data.where": {
    terms: ["customer"],
    reason: "Protected customer data access: the line as Shopify's own page writes it",
  },
  "connections.guides.shopify.customer_data.then": {
    terms: ["customer"],
    reason: "Customer data use: the words as Shopify's own page writes them",
  },
  "connections.guides.shopify.request.expect": {
    terms: ["customer"],
    reason: "Customer data use, Customer data: the words as Shopify's own page writes them",
  },
  "connections.guides.shopify.request.do": {
    terms: ["customer"],
    reason: "Customer data: the words as Shopify's own page writes them",
  },
  "connections.guides.shopify.request.where": {
    terms: ["customer"],
    reason: "Customer data: the words as Shopify's own page writes them",
  },
  "connections.guides.stripe.balance.then": {
    terms: ["review"],
    reason: "Name and review your key: the title of Stripe's own page, not a customer's review",
  },
  "connections.guides.meta.use_case.other.do": {
    terms: ["business"],
    reason: "Business: the kind of app, as Meta's own page writes it",
  },
  "connections.guides.meta.make_key.back.do": {
    terms: ["business"],
    reason: "the address business.facebook.com, not a word to translate",
  },
  "connections.guides.meta.reader.do": { terms: ["account"], reason: META_LISTS },
  "connections.guides.meta.reader.where": { terms: ["account"], reason: META_LISTS },
  "connections.guides.meta.reader.missing.do": { terms: ["account"], reason: META_LISTS },
  "connections.guides.meta.reader.ads.do": { terms: ["account"], reason: META_LISTS },
  "connections.guides.meta.reader.page.missing.do": { terms: ["account"], reason: META_LISTS },
  "connections.guides.bank.start.expect": { terms: ["account"], reason: BANK_ACCOUNT },
  "connections.guides.bank.start.where": { terms: ["account"], reason: BANK_ACCOUNT },
  "connections.guides.bank.start.do": { terms: ["account"], reason: BANK_ACCOUNT },
  "connections.guides.bank.currency.expect": { terms: ["account"], reason: BANK_ACCOUNT },
};
