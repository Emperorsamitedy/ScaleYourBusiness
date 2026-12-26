// What /site/outside shows (items 69 and 51 of TASKS-TEDI): the last look at
// the business's profiles, the last list of advertising rules and the
// person's own answer about them. A database read only: opening the page
// asks nobody anything and costs nothing.

import type { Access } from "../auth/access";
import { roleAllows, roleOf } from "../auth/roles";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import { SELL_TO_KEY } from "../market/buyers";
import { PRESENCE_FIELDS } from "../presence/detect";
import { readCurrentField } from "../profile/field-store";
import { AD_RULES, UNREAD_PLATFORMS, ruleUrl } from "./ad-rules";
import type {
  FoundCountry,
  FoundQuote,
  FoundRule,
  FoundTopic,
  RestrictionsChecked,
  RestrictionsFound,
} from "./ad-rules-check";
import {
  RESTRICTIONS_ANSWER_KEY,
  RESTRICTIONS_CHECKED_KEY,
  latestRestrictions,
  quoteId,
  rulesDue,
} from "./ad-rules-check";
import type { SocialCheck } from "./social-check";
import { latestSocialCheck } from "./social-check";
import { isOwnersAnswer } from "../core/source-ref";

export interface RulesView {
  found_at: string;
  countries: (FoundCountry & { name: string })[];
  countries_from: RestrictionsFound["countries_from"];
  unread: string[];
  topics: FoundTopic[];
  words_read: boolean;
  rules: FoundRule[];
  quotes: (FoundQuote & { id: string; country_name: string })[];
}

/** A question of the interview, and whether it holds an answer: an answered one is reopened to change it. */
export interface AskedQuestion {
  id: string;
  answered: boolean;
}

export interface OutsideView {
  social: SocialCheck | null;
  rules: RulesView | null;
  /** Whether asking for the rules would do anything: none yet, or the answers have changed. */
  rules_due: boolean;
  answer: { text: string | null; recorded_at: string | null };
  applies: string[];
  unread: readonly { where: string; url: string }[];
  /** Where the profiles' addresses and the countries sold to are asked. */
  questions: { social: AskedQuestion; countries: AskedQuestion };
  can: { look: boolean; save: boolean };
}

const KNOWN = new Set(AD_RULES.map((r) => r.id));

export async function outsideView(access: Access, locale: AppLocale): Promise<OutsideView> {
  const profileId = access.profile_id;
  const [social, found, due, answer, checked, addresses, sellTo] = await Promise.all([
    latestSocialCheck(profileId),
    latestRestrictions(profileId),
    rulesDue(profileId),
    readCurrentField<unknown>(profileId, RESTRICTIONS_ANSWER_KEY),
    readCurrentField<RestrictionsChecked>(profileId, RESTRICTIONS_CHECKED_KEY),
    readCurrentField<unknown>(profileId, PRESENCE_FIELDS.social.field),
    readCurrentField<unknown>(profileId, SELL_TO_KEY),
  ]);
  const regions = new Intl.DisplayNames([intlTag(locale)], { type: "region" });
  const name = (code: string) => regions.of(code) ?? code;
  const role = roleOf(access);
  // Both buttons need a signed-in person: they spend the business's allowance or carry its word.
  const may = (action: "site.audit" | "profile.edit") =>
    access.session !== null && role !== null && roleAllows(role, action);
  return {
    social,
    rules: found && {
      found_at: found.found_at,
      countries: found.countries.map((c) => ({ ...c, name: name(c.code) })),
      countries_from: found.countries_from,
      unread: found.unread,
      topics: found.topics,
      words_read: found.words_read,
      // A rule taken out of the table since has no words to show it with.
      rules: found.rules
        .filter((r) => KNOWN.has(r.id))
        .map((r) => ({
          ...r,
          url: r.celex === null ? r.url : ruleUrl({ celex: r.celex }, locale),
        })),
      quotes: found.quotes.map((q) => ({ ...q, id: quoteId(q), country_name: name(q.country) })),
    },
    rules_due: due,
    answer: {
      text: isOwnersAnswer(answer) && typeof answer.value === "string" ? answer.value : null,
      recorded_at: answer?.recorded_at ?? null,
    },
    applies: checked?.status === "answered" ? (checked.value?.applies ?? []) : [],
    unread: UNREAD_PLATFORMS.map((u) => ({ where: u.where, url: u.url })),
    questions: {
      social: {
        id: PRESENCE_FIELDS.social.question,
        answered: isOwnersAnswer(addresses),
      },
      countries: { id: "1.1c", answered: isOwnersAnswer(sellTo) },
    },
    can: { look: may("site.audit"), save: may("profile.edit") },
  };
}
