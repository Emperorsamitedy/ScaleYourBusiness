// EnumValue — data-model-v1.md §3.4, the enum with an escape hatch.
//
// Every selectable list gets a controlled vocabulary plus "other". When the
// owner picks "other", label_raw preserves their exact wording — that text
// is what the recurring-others report (Session F) mines to promote popular
// answers into the vocabulary, so it is load-bearing, not cosmetic.
//
// Membership of `code` in a specific vocabulary is checked where the
// vocabulary is known (the bank loader, Session H) — this module only
// enforces the shape rules that hold for every vocabulary.

export const OTHER_CODE = "other";

/**
 * "All of them", said to a question that asks for one of the person's own
 * things (data-model §3.4, TASKS-TEDI 154): an answer, and no single one is
 * named. It is no record's id, so a reader looking for one finds none.
 */
export const ALL_CODE = "all_of_them";

/** The most of a person's own words a choice keeps (TASKS-TEDI 100). */
export const MAX_OWN_WORDS = 200;

export interface EnumValue {
  /** A code from a controlled vocabulary, or OTHER_CODE. */
  code: string;
  /** The owner's exact wording — present only when code is "other". */
  label_raw?: string;
}

export class InvalidEnumValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEnumValueError";
  }
}

/**
 * Validating constructor. label_raw travels only with "other": attached to
 * a real vocabulary code it would shadow the vocabulary's own label and
 * corrupt the recurring-others report.
 */
export function enumValue(code: string, label_raw?: string): EnumValue {
  if (code.trim() === "") {
    throw new InvalidEnumValueError("code must not be empty");
  }
  if (label_raw !== undefined && code !== OTHER_CODE) {
    throw new InvalidEnumValueError(
      `label_raw is only for "${OTHER_CODE}" values — "${code}" is a vocabulary code and carries its own label`,
    );
  }
  if (label_raw !== undefined && label_raw.trim() === "") {
    throw new InvalidEnumValueError(
      "an empty label_raw records nothing — omit it, or preserve what the owner actually typed",
    );
  }
  return label_raw === undefined ? { code } : { code, label_raw };
}

/**
 * The person's own words, when that is what a choice holds; null for a code.
 * Everything that shows a choice asks this first: "other" is never shown.
 */
export function ownWordsIn(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as { code?: unknown; label_raw?: unknown };
  return v.code === OTHER_CODE && typeof v.label_raw === "string" && v.label_raw.trim() !== ""
    ? v.label_raw
    : null;
}

/** Typed words as they are kept: one line, nothing invisible, no space around them. */
export const tidyWords = (raw: string): string =>
  raw
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ")
    .replace(/[\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();

export function isOther(value: EnumValue): boolean {
  return value.code === OTHER_CODE;
}

/**
 * The code a stored single-select answer holds. The intake writes an
 * EnumValue ({code}); older screens and some writers store the bare code
 * string. Every reader of a vocabulary field goes through this, so both
 * shapes read the same — reading only strings silently dropped every
 * intake-answered channel type, goal horizon and consent status.
 */
export function enumCode(value: unknown): string | null {
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (value !== null && typeof value === "object") {
    const code = (value as { code?: unknown }).code;
    if (typeof code === "string" && code.trim() !== "") return code;
  }
  return null;
}

/** Whether a stored choice says "all of them" (ALL_CODE). */
export const saidAll = (value: unknown): boolean => enumCode(value) === ALL_CODE;
