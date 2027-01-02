"use client";

// The question panel (owner design intake-v2): how many questions are left
// in this part, then the question on plain paper. The bar above the page
// names the part, so the card says it only when an answer from another part
// is opened to change. A bank id is never printed.
//
// Inside, top to bottom, each piece only when the data holds it:
//   ALREADY MEASURED · <provider>  the connector measurement on record for
//                                  this question (already_read)
//   THE MISSING PIECE              beside it, when that measurement sits
//                                  beneath this question's field and the
//                                  question is still open for the rest
//   the prompt                     the page's one heading — no
//                                  marker highlight: the bank marks no
//                                  emphasis, and guessing one would put
//                                  words in its mouth
//   i                              beside it: the bank's own words for what
//                                  is asked and what counts (./Explain)
//   the choices                    a row of tiles, with boxed number keys
//                                  when there are nine tiles or fewer
//   the ruler                      money only, when a measured reference
//                                  exists: an axis with its cobalt marker
//   NOT SURE                       the dashed tile wherever the bank allows
//                                  an unknown; an explicit unknown stays
//                                  distinct from a skip (rule 5)
//   NONE                           beside it on a list where having nothing is
//                                  a real answer (the bank's allow_none)
//   Back · Skip for now · Next
//
// The design's WORTH KNOWING box ("every €1 here moves your margin by
// €134") is not drawn: no sensitivity figure exists in the data.
//
// What plain code can't read in a box is read on Next and put back in the
// box to check: Next again records it (TASKS-TEDI 45, ./understand).
//
// Under the tiles of a choice stands a field for an answer in the person's
// own words (TASKS-TEDI 100). On Next they are matched or read. A tile that says
// the same is offered, never pressed for them; Next again, or no tile that
// fits, records what they wrote (TASKS-TEDI 152, lib/intake/own-answer).
//
// Number keys 1–9 press tiles — never while the owner is typing in a
// field. Validation is inline and specific, and clears on the next input
// (§4.2). Nothing here branches on a question's content (rule 4): the
// input type and the bank's flags decide everything.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { AnswerAction, ChangeCard, IntakeQuestion } from "@/lib/intake/types";
import type { ControlChange } from "./controls/shared";
import { CONFIRM_MS, beat } from "./motion";
import {
  areaName,
  bankId,
  currencyMark,
  factLabel,
  factValue,
  keysShown,
  minutesFor,
  moneyReference,
  numberKeyIndex,
  rulerScale,
} from "./record";
import { num } from "../sheet/num";
import { DateControl } from "./controls/DateInput";
import { EntityListControl } from "./controls/EntityList";
import type { EntityRow } from "./controls/EntityList";
import { LongTextControl } from "./controls/LongText";
import { OwnAnswer } from "./controls/OwnAnswer";
import { MoneyControl } from "./controls/Money";
import { NumberControl } from "./controls/Number";
import { OptionRow, OptionRows } from "./controls/Rows";
import type { RowSpec } from "./controls/Rows";
import { TextControl } from "./controls/Text";
import { Explain } from "./Explain";
import { clearPrefill, prefillFor } from "../../lib/intake/browser-prefill";
import { OwnPages } from "../pages/OwnPages";
import { FileUpload } from "./FileUpload";
import { NamesOffer } from "./NamesOffer";
import { anchorOf, namesIn, namesToOffer, rowNamed, wordsAre } from "./in-words";
import type { PickedProducts } from "./SiteProducts";
import { SiteProducts } from "./SiteProducts";
import type { Filled, OwnRead } from "./understand";
import {
  filledFrom,
  filledNow,
  offerOf,
  ownOutcome,
  ownReadFrom,
  suggestAnswer,
  understand,
  listedKey,
  unclearKey,
  unreadWords,
  withNearest,
} from "./understand";
import { MAX_OWN_WORDS, OTHER_CODE, tidyWords } from "../../lib/core/enum-value";
import type { OwnStep } from "../../lib/intake/own-answer";
import {
  UNSURE,
  afterReading,
  ownAnswer,
  ownStep,
  ownItemsAmong,
  ownWordsAmong,
  saidWith,
  unsureOffer,
} from "../../lib/intake/own-answer";
import { partialDate } from "../../lib/i18n/format";
import { WhereToLook } from "./WhereToLook";
import { useIntakeWords } from "./words";

interface QuestionCardProps {
  question: IntakeQuestion;
  /** The number of the question's part, on an answer opened to change: the bar above names another. */
  channel?: string | null;
  /** Questions left in this area, this one included. */
  left: number;
  /** The question "← Q …" reopens, when there is one. */
  previous: string | null;
  leaving: boolean;
  serverError: string | null;
  onAnswer: (action: AnswerAction) => void;
  /** words: the list in the person's own words, where it takes them (TASKS-TEDI 153). */
  onEntityRows: (rows: EntityRow[], products?: PickedProducts, words?: string) => void;
  onBack: (questionId: string) => void;
  onClearError: () => void;
  /** An answer on file, opened to change (TASKS-TEDI 73): what it says now, in the card. */
  now?: ChangeCard["now"] | undefined;
  /** Leave it as it is, and go back. In place of Back and Skip. */
  onKeep?: () => void;
  /** Answered on the card of pages found (OwnPages): go on to the next question. */
  onAnswered?: () => void;
  /** Behind an answer opened to change: it keeps what was typed and takes no keys. */
  idle?: boolean;
  /** The person changed something in the card; an answer putting itself in the box is not that. */
  onEdited?: () => void;
  /** P0-87: first interaction with the control — the hesitation mark. */
  onFirstInput?: () => void;
}

const CHOICE_TYPES = new Set<IntakeQuestion["input_type"]>([
  "single_select",
  "boolean",
  "multi_select",
]);

/** Minor ticks per labelled step on the money ruler. */
const RULER_MINOR = 5;

function MoneyRuler({ question }: { question: IntakeQuestion }) {
  const { tr, locale } = useIntakeWords();
  const ref = moneyReference(question, locale);
  const scale = ref ? rulerScale(ref.major) : null;
  if (!ref || !scale || !question.already_read) return null;
  const { mark, before } = currencyMark(ref.currency, locale);
  const label = (n: number): string => {
    const decimals = Number.isInteger(n) ? 0 : 1;
    return before ? `${mark}${num(n, decimals, locale)}` : `${num(n, decimals, locale)} ${mark}`;
  };
  const ticks = Array.from({ length: 5 * RULER_MINOR + 1 }, (_, i) => i);
  const at = `${Math.min(1, scale.at) * 100}%`;
  return (
    <figure className="ix-ruler" aria-label={tr("question.ruler", { value: ref.text })}>
      <figcaption className="ix-ruler-ref" style={{ left: at }}>
        {question.already_read.provider} · <span className="fig">{ref.text}</span>
      </figcaption>
      <div className="ix-ruler-axis" aria-hidden="true">
        {ticks.map((i) => (
          <span
            key={i}
            className={i % RULER_MINOR === 0 ? "ix-tick major" : "ix-tick"}
            style={{ left: `${(i / (5 * RULER_MINOR)) * 100}%` }}
          />
        ))}
        <span className="ix-ruler-mark" style={{ left: at }} />
      </div>
      <div className="ix-ruler-labels" aria-hidden="true">
        {scale.labels.map((n) => (
          <span key={n} className="fig" style={{ left: `${(n / scale.max) * 100}%` }}>
            {label(n)}
          </span>
        ))}
      </div>
    </figure>
  );
}

export function QuestionCard({
  question,
  channel = null,
  left,
  previous,
  leaving,
  serverError,
  onAnswer,
  onEntityRows,
  onBack,
  onClearError,
  now,
  onKeep,
  onAnswered,
  idle = false,
  onEdited,
  onFirstInput,
}: QuestionCardProps) {
  const { tr, locale } = useIntakeWords();
  const start = now?.kind === "rows" ? now : null;
  const said = now?.kind === "value" ? now : null;
  const chosen: string[] =
    question.input_type === "multi_select" && Array.isArray(said?.wire)
      ? (said.wire as unknown[]).filter((c): c is string => typeof c === "string")
      : question.input_type === "single_select" && said
        ? [said.wire].filter((c): c is string => typeof c === "string")
        : question.input_type === "boolean" && said
          ? [said.wire === true ? "yes" : "no"]
          : now?.kind === "unknown"
            ? ["__unknown__"]
            : start?.rows.length === 0 && start.words === null
              ? ["__none__"]
              : [];
  const [draft, setDraft] = useState<ControlChange>({
    wire: question.input_type === "multi_select" && said && chosen.length > 0 ? chosen : null,
  });
  const [entityRows, setEntityRows] = useState<EntityRow[] | null>(
    start && start.rows.length > 0 ? start.rows.map((r) => ({ id: r.id })) : null,
  );
  const [entityValid, setEntityValid] = useState((start?.rows.length ?? 0) > 0);
  /** A row holds a figure that isn't settled: sending the list would drop it. */
  const [entityUnread, setEntityUnread] = useState(false);
  /** The list told in their own words, which comes first; one row opened to change has no such box. */
  const example = start?.field ? undefined : question.in_words?.example;
  const [inWords, setInWords] = useState(start?.words ?? question.in_words?.said ?? "");
  const [listOpen, setListOpen] = useState(
    example === undefined || (start !== null && start.rows.length > 0),
  );
  /** The names read from those words, and the ones ticked onto the list. */
  const [names, setNames] = useState<{ of: string; found: string[]; ticked: string[] } | null>(
    null,
  );
  /** Products found on the site, ticked and not added yet: Next would drop them. */
  const [siteTicked, setSiteTicked] = useState(0);
  /** A page found for them was said yes to: that is the answer, and the box stands aside. */
  const [pagesKept, setPagesKept] = useState(false);
  /** Question 14.1: the files saved so far, and whether one is still on its way. */
  const [files, setFiles] = useState({ saved: 0, busy: false, read: false });
  /** Saved files are an answer: nothing to skip, nothing to be unsure of. */
  const fromFiles = question.input_type === "file" && (!files.read || files.saved > 0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly string[]>(chosen);
  // What was read from the person's words, in the box again; `n` re-creates the box with it.
  const [filled, setFilled] = useState<{ n: number; reading: Filled } | null>(() => {
    const reading =
      said &&
      filledNow(question.input_type, said.wire, said.estimate, {
        currency: question.currency,
        locale,
      });
    return reading ? { n: 0, reading } : null;
  });
  const [reading, setReading] = useState(false);
  /**
   * "Suggest one": the last sentence put in the box (`n` re-creates the box with it), and
   * whether the last press brought none. Then the box keeps what stands in it.
   */
  const [suggestion, setSuggestion] = useState<{ n: number; text: string | null; none: boolean }>({
    n: 0,
    text: null,
    none: false,
  });
  const [suggesting, setSuggesting] = useState(false);
  /** The answer in the person's own words: as it was opened, and as the field holds it now. */
  const wasOwn = ownWordsAmong(said?.wire) ?? "";
  const wasItems = ownItemsAmong(said?.wire);
  const [own, setOwn] = useState(wasOwn);
  const [ownRead, setOwnRead] = useState<OwnRead | null>(null);
  /** What a reading was asked for; null once the card has moved on, so a late one does nothing. */
  const ownNow = useRef<string | null>(null);
  const typedNow = useRef<string | null>(null);
  const committing = useRef(false);
  const firstRow = useRef<HTMLButtonElement>(null);
  const ownBox = useRef<HTMLInputElement>(null);
  const t = useTranslations("intake.question");
  const fig = (chunks: ReactNode) => <span className="fig">{chunks}</span>;

  const type = question.input_type;
  const isChoice = CHOICE_TYPES.has(type);
  // Read after mount: storage is browser-only, and the server render must match.
  const [prefill, setPrefill] = useState<string | null>(null);
  useEffect(() => {
    setPrefill(prefillFor(question.writes_to));
  }, [question.writes_to]);
  const labelId = `q-${question.id}`;

  // A choice question starts on the first tile so the number keys work at once. An answer
  // in own words doesn't: the ring around that tile would look like the answer.
  const opensOwn = wasOwn !== "";
  useEffect(() => {
    if (isChoice && !idle && !opensOwn) firstRow.current?.focus({ preventScroll: true });
  }, [isChoice, idle, opensOwn]);

  useEffect(
    () => () => {
      ownNow.current = null;
    },
    [],
  );

  const touched = (): void => {
    onFirstInput?.();
    setLocalError(null);
    onClearError();
  };

  // A control that opens with an answer reports it once as it mounts, before this runs.
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);

  const handleChange = (change: ControlChange): void => {
    if (settled.current) onEdited?.();
    touched();
    typedNow.current = change.raw ?? null;
    setDraft(change);
  };

  /** Once per card: the depart animation follows, and a second press must not record twice. */
  const commit = useCallback(
    (action: AnswerAction): void => {
      if (leaving || committing.current) return;
      committing.current = true;
      ownNow.current = null;
      clearPrefill(question.writes_to);
      onAnswer(action);
      // The card stays mounted if the server refuses; let it try again.
      window.setTimeout(() => {
        committing.current = false;
      }, 600);
    },
    [leaving, onAnswer],
  );

  // An answer opened to change has "Save" and "Leave it as it is": the messages name those.
  const emptyMessage = question.allow_unknown
    ? t("emptyUnknown")
    : onKeep
      ? t("emptyKeep")
      : t("emptySkip");

  /** Typed words the box couldn't read: "not sure" is that answer; the rest is read and put back. */
  const readWords = async (change: ControlChange, raw: string): Promise<void> => {
    if (reading) return;
    typedNow.current = raw;
    setReading(true);
    setLocalError(null);
    const said = raw.trim();
    const out = await understand(bankId(question), question.row_field?.field ?? null, said);
    setReading(false);
    // Typed on meanwhile: what was read is no longer what the box says.
    if (typedNow.current !== raw) return;
    if (out.kind === "unknown") {
      if (question.allow_unknown) commit({ kind: "unknown" });
      else setLocalError(emptyMessage);
      return;
    }
    const next = filledFrom(out, said, { currency: question.currency, locale });
    if (next === null) {
      setLocalError(
        type === "date"
          ? tr("typed.notDate", { example: partialDate("2019-03", locale) })
          : tr(unclearKey(out)),
      );
      return;
    }
    const estimate = next.estimate || change.estimate === true;
    setFilled((f) => ({ n: (f?.n ?? 0) + 1, reading: { ...next, estimate } }));
  };

  const several = type === "multi_select";
  /** Set the ticked tiles, and the answer they make. */
  const tick = (codes: readonly string[]): void => {
    setPicked(codes);
    if (several) setDraft({ wire: codes.length > 0 ? [...codes] : null });
  };

  const typeOwn = (text: string): void => {
    touched();
    ownNow.current = null;
    setReading(false);
    setOwn(text);
    // One answer is a tile or the words.
    if (!several) setPicked(text.trim() === "" ? chosen : []);
    setOwnRead(null);
  };

  /** Record options by pressing the one tile, or the ticks with the person's own words among them. */
  const sendOwn = (codes: readonly string[], words: string | null): void => {
    if (!several && words === null) {
      choiceRows.find((r) => r.id === codes[0])?.onPress();
      return;
    }
    // Several of their own, as they were, stay several (added in chat one by one).
    const same = several && words !== null && words === wasOwn;
    const kept = same ? wasItems : words === null ? [] : [ownAnswer(words)];
    // "Other" said in words is the words alone.
    const beside = words === null ? codes : codes.filter((c) => c !== OTHER_CODE);
    if (several) tick(beside);
    const wire = several ? [...beside, ...kept] : kept[0];
    commit({
      kind: "value",
      wire: withNearest(bankId(question), question.row_field?.field ?? null, wire),
    });
  };

  const ticks = (): string[] =>
    several ? picked.filter((c) => offered.some((o) => o.code === c)) : [];

  /** The offer taken: its tile is pressed, as if they had pressed it. */
  const takeOffer = (read: OwnRead, closest?: string): void => {
    if (leaving || committing.current) return;
    if (read.codes[0] === UNSURE) {
      unknownRow?.onPress();
      return;
    }
    onEdited?.();
    touched();
    setOwnRead(read.whole ? null : { ...read, codes: [] });
    // Words that say more than the tiles stay beside them.
    if (read.whole) setOwn("");
    const codes = closest === undefined ? read.codes : [closest];
    if (several) tick([...new Set([...ticks(), ...codes])]);
    else sendOwn(codes, null);
  };

  /** The words typed under the tiles: a tile's, "not sure", or an answer of their own. */
  const recordOwn = async (): Promise<void> => {
    if (leaving || reading || committing.current) return;
    const state = {
      ...{ type, text: own, offered, picked, takesUnknown: question.allow_unknown },
      ownWords: question.own_words === true,
      canLookUp: lookUpRow !== null,
      decidesNext: question.decides_next === true,
    };
    const act = (step: OwnStep): void => {
      if (step.do === "send") sendOwn(step.codes, step.words);
      else if (step.do === "unknown") unknownRow?.onPress();
      else if (step.do === "look_up") lookUpRow?.onPress();
      else if (step.do === "unread") {
        if (step.keeps) setOwnRead(unreadWords(tidyWords(own)));
        const next = t(onKeep ? "save" : "next");
        setLocalError(tr(step.keeps ? "own.unread" : "own.unreadAgain", { next }));
      } else if (step.do === "empty") setLocalError(emptyMessage);
      else if (step.do === "too_long") {
        setLocalError(tr("own.tooLong", { limit: MAX_OWN_WORDS }));
      } else if (step.do === "take_or_choose") {
        setLocalError(tr("own.takeOrChoose", { take: tr("own.take") }));
      } else if (step.do === "take_or_keep") {
        setLocalError(tr("own.takeOrKeep", { take: tr("own.take"), keep: tr("own.keep") }));
      } else if (step.do === "not_yes_or_no") setLocalError(tr("own.yesOrNo"));
      else if (step.do === "not_listed") {
        const key = listedKey("notListed", state.decidesNext);
        setLocalError(tr(key, { leave: t(onKeep ? "keep" : "skip") }));
      }
    };
    const step = ownStep(state, ownRead, wasOwn);
    if (step.do !== "read") return act(step);

    ownNow.current = own;
    setReading(true);
    setLocalError(null);
    const { words } = step;
    const out = await understand(bankId(question), question.row_field?.field ?? null, words, true);
    // Typed on, answered otherwise or gone meanwhile: this reading is of nothing now.
    if (ownNow.current !== own) return;
    setReading(false);
    const unsure = unsureOffer(state, t("unknown"));
    const read = ownReadFrom(
      ...([out, words, offered, ticks(), locale, unsure] as const),
      question.own_words !== true && type !== "boolean",
    );
    if (read) setOwnRead(read);
    act(afterReading(state, ownOutcome(out, read)));
  };

  const suggest = async (): Promise<void> => {
    touched();
    setSuggesting(true);
    const text = await suggestAnswer(question.id);
    setSuggesting(false);
    setSuggestion((s) =>
      text === null ? { ...s, none: true } : { n: s.n + 1, text, none: false },
    );
  };
  const kept = suggestion.text !== null && draft.wire === suggestion.text;

  const typeInWords = (change: ControlChange): void => {
    if (settled.current) onEdited?.();
    touched();
    ownNow.current = null;
    setReading(false);
    setInWords(typeof change.wire === "string" ? change.wire : "");
    setNames(null);
  };

  /** The list as it goes: rows, words or both. New words are read for names once, to offer them. */
  const recordList = async (): Promise<void> => {
    const rows = entityRows ?? [];
    const fields = question.entity_fields ?? [];
    const key = anchorOf(fields)?.key ?? "";
    const named = rows.map((r) =>
      String(r[key] ?? start?.rows.find((s) => s.id === r.id)?.cells[key] ?? ""),
    );
    if (example === undefined || inWords === "") {
      onEntityRows(rows, undefined, example === undefined ? undefined : "");
      return;
    }
    const are = rows.length === 0 ? wordsAre(inWords, question) : "words";
    if (are === "none") return commit({ kind: "none" });
    if (are !== "words") {
      if (are === "unknown" && question.allow_unknown) commit({ kind: "unknown" });
      else setLocalError(emptyMessage);
      return;
    }
    if (names?.of !== inWords && inWords !== start?.words) {
      ownNow.current = inWords;
      setReading(true);
      const read = await namesIn(question.id, inWords);
      // Typed on, answered otherwise or gone meanwhile.
      if (ownNow.current !== inWords) return;
      setReading(false);
      const found = namesToOffer(read, fields, named);
      if (found.length > 0) {
        setNames({ of: inWords, found, ticked: [] });
        return;
      }
    }
    // A name typed into the list after it was ticked goes on it once.
    const added = namesToOffer(names?.ticked ?? [], fields, named)
      .map((n) => rowNamed(fields, n))
      .filter((r) => r !== null);
    onEntityRows([...rows, ...added], undefined, inWords);
  };

  const record = (change: ControlChange): void => {
    if (leaving) return;
    if (isChoice && own.trim() !== "") {
      void recordOwn();
      return;
    }
    if (type === "entity_list") {
      if (reading) return;
      if ((!entityValid || !entityRows) && (inWords === "" || entityUnread)) {
        setLocalError(listOpen ? t("entityEmpty") : emptyMessage);
        return;
      }
      if (entityUnread) {
        setLocalError(tr(onKeep ? "typed.unreadSave" : "typed.unread"));
        return;
      }
      if (siteTicked > 0) {
        setLocalError(tr("site.waiting", { count: siteTicked }));
        return;
      }
      void recordList();
      return;
    }
    if (type === "file") {
      // The saved files are the answer; the server lists them itself.
      commit({ kind: "value", wire: null });
      return;
    }
    if (change.wire === null || change.wire === undefined) {
      if (change.raw !== undefined && change.raw.trim() !== "") {
        void readWords(change, change.raw);
        return;
      }
      setLocalError(emptyMessage);
      return;
    }
    commit({
      kind: "value",
      wire: change.wire,
      ...(change.estimate === true ? { estimate: true } : {}),
      ...(suggestion.text !== null && change.wire === suggestion.text ? { suggested: true } : {}),
    });
  };

  /** A single choice: ink fills the tile, a confirm beat, then it records (§4.2). */
  const choose = (id: string, wire: unknown): void => {
    if (leaving || committing.current) return;
    touched();
    ownNow.current = null;
    setReading(false);
    setPicked([id]);
    // "Yes, but only in summer": what the option can't hold goes with it.
    const said = saidWith(type, own, offered, question.own_words === true);
    const action = { kind: "value" as const, wire, ...(said === null ? {} : { said }) };
    window.setTimeout(() => commit(action), beat(CONFIRM_MS));
  };

  /** "Other" means "in my own words": its tile leads to their box, and records nothing by itself. */
  const isOther = (code: string): boolean => code === OTHER_CODE && question.own_words === true;
  const toOwnBox = (): void => {
    if (leaving || committing.current) return;
    touched();
    ownBox.current?.focus();
  };

  const choiceRows: RowSpec[] = (() => {
    switch (type) {
      case "single_select":
        return question.options.map((o) => ({
          id: o.code,
          label: o.label,
          pressed: picked.includes(o.code) || (isOther(o.code) && own.trim() !== ""),
          onPress: () => (isOther(o.code) ? toOwnBox() : choose(o.code, o.code)),
        }));
      case "boolean":
        return [
          {
            id: "yes",
            label: t("yes"),
            pressed: picked.includes("yes"),
            onPress: () => choose("yes", true),
          },
          {
            id: "no",
            label: t("no"),
            pressed: picked.includes("no"),
            onPress: () => choose("no", false),
          },
        ];
      case "multi_select":
        return question.options.map((o) => ({
          id: o.code,
          label: o.label,
          pressed: picked.includes(o.code) || (isOther(o.code) && own.trim() !== ""),
          onPress: () => {
            if (isOther(o.code) && !picked.includes(o.code)) return toOwnBox();
            onEdited?.();
            touched();
            // Ticked while the words are being read: they are read again on Next.
            ownNow.current = null;
            setReading(false);
            tick(
              picked.includes(o.code)
                ? picked.filter((c) => c !== o.code)
                : [...picked.filter((c) => c !== "__unknown__"), o.code],
            );
          },
        }));
      default:
        return [];
    }
  })();

  const offered = choiceRows.map((r) => ({ code: r.id, label: r.label }));

  const unknownRow: RowSpec | null =
    question.allow_unknown && !fromFiles
      ? {
          id: "__unknown__",
          label: t("unknown"),
          pressed: picked.includes("__unknown__"),
          unknown: true,
          onPress: () => {
            if (leaving || committing.current) return;
            touched();
            setPicked(["__unknown__"]);
            window.setTimeout(() => commit({ kind: "unknown" }), beat(CONFIRM_MS));
          },
        }
      : null;
  const listBegun = entityValid || inWords !== "";
  // "None" is an answer, not a gap; a table with a row begun, or told in words, is not empty.
  const noneRow: RowSpec | null = question.allow_none
    ? {
        id: "__none__",
        label: t("none"),
        pressed: picked.includes("__none__"),
        onPress: () => {
          if (leaving || committing.current || listBegun) return;
          touched();
          setPicked(["__none__"]);
          window.setTimeout(() => commit({ kind: "none" }), beat(CONFIRM_MS));
        },
      }
    : null;
  // Handed over at once: the next question is asked while Lex looks (TASKS-TEDI 101).
  const lookUpRow: RowSpec | null =
    question.can_look_up && !onKeep
      ? {
          id: "__look_up__",
          label: t("lookUp"),
          pressed: false,
          unknown: true,
          onPress: () => {
            if (leaving || committing.current) return;
            touched();
            commit({ kind: "look_up" });
          },
        }
      : null;
  const lastRows = [noneRow, unknownRow, lookUpRow].filter((r): r is RowSpec => r !== null);
  const rows: RowSpec[] = [...choiceRows, ...lastRows];
  // Keys on every tile, "Not sure" among them, or on none (TASKS-TEDI 48).
  const keyed = keysShown(rows.length);

  // Number keys press tiles — read from the tiles actually drawn.
  const rowsRef = useRef<readonly RowSpec[]>([]);
  useEffect(() => {
    rowsRef.current = keyed && !idle && !pagesKept ? rows : [];
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const i = numberKeyIndex(e.key, e.target as HTMLElement | null, {
        ctrl: e.ctrlKey,
        meta: e.metaKey,
        alt: e.altKey,
      });
      if (i === null) return;
      const row = rowsRef.current[i];
      if (!row) return;
      e.preventDefault();
      row.onPress();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const field = ((): ReactNode => {
    const props = {
      question,
      onChange: handleChange,
      onCommit: record,
      initial: typeof said?.wire === "string" ? said.wire : prefill,
      filled: filled?.reading ?? null,
    };
    switch (type) {
      case "text":
        // Keyed on the draft: storage is read after mount, so a waiting draft re-creates the field with it.
        return <TextControl key={prefill ?? ""} {...props} />;
      case "long_text":
        return (
          <>
            <LongTextControl
              key={suggestion.n}
              {...props}
              initial={suggestion.text ?? props.initial}
              readOnly={suggesting}
            />
            {question.can_suggest && (
              <p className="ix-suggest">
                <button
                  type="button"
                  className="ix-link"
                  disabled={leaving || suggesting}
                  onClick={() => void suggest()}
                >
                  {t("suggest")}
                </button>
                <span role="status">
                  {suggesting
                    ? t("suggesting")
                    : suggestion.none
                      ? t("noSuggestion")
                      : kept && t(onKeep ? "suggestedSave" : "suggested")}
                </span>
              </p>
            )}
          </>
        );
      case "number":
        return <NumberControl key={filled?.n ?? 0} {...props} />;
      case "money":
        return <MoneyControl key={filled?.n ?? 0} {...props} />;
      case "date":
        return <DateControl key={filled?.n ?? 0} {...props} />;
      case "entity_list":
        return (
          <>
            {question.entity_schema === "offer" && !start && (
              <SiteProducts
                currency={question.currency}
                typed={(entityRows ?? []).map((r) => String(r.name ?? ""))}
                busy={leaving}
                onTicked={(count) => {
                  setSiteTicked(count);
                  if (count > 0) onEdited?.();
                  setLocalError(null);
                }}
                onAdd={(products) => {
                  if (entityUnread) setLocalError(tr("typed.unread"));
                  else onEntityRows(entityRows ?? [], products);
                }}
              />
            )}
            {example !== undefined && (
              <div className="ix-in-words">
                <p className="ix-in-words-name">{tr("inWords.title")}</p>
                <LongTextControl
                  question={question}
                  placeholder={example}
                  initial={inWords}
                  onChange={typeInWords}
                  onCommit={record}
                />
                {names !== null && (
                  <NamesOffer
                    names={names.found}
                    ticked={names.ticked}
                    disabled={leaving}
                    onTick={(ticked) => setNames({ ...names, ticked })}
                  />
                )}
                {!listOpen && (
                  <button type="button" className="ix-link" onClick={() => setListOpen(true)}>
                    {tr("inWords.list")}
                  </button>
                )}
              </div>
            )}
            {listOpen && (
              <EntityListControl
                question={question}
                start={
                  start
                    ? { rows: start.rows, field: start.field, canRemove: start.can_remove }
                    : undefined
                }
                onRowsChange={(next, unread) => {
                  onEdited?.();
                  // Changed while the words are being read: they are read again on Next.
                  ownNow.current = null;
                  setReading(false);
                  setEntityRows(next);
                  setEntityUnread(unread);
                  setEntityValid(next.length > 0);
                  setLocalError(null);
                  onClearError();
                }}
                onRequestSubmit={() => record(draft)}
              />
            )}
          </>
        );
      case "file":
        return <FileUpload labelledBy={labelId} onFiles={setFiles} />;
      default:
        return null;
    }
  })();

  const error = serverError ?? localError;
  const typedOwn = isChoice && own.trim() !== "";
  // One tile is an answer by itself; words need a press of their own.
  const needsNext =
    type === "file"
      ? files.saved > 0
      : typedOwn || !(type === "single_select" || type === "boolean");
  const nextDisabled =
    leaving ||
    reading ||
    (type === "entity_list"
      ? !listBegun
      : type === "file"
        ? files.busy
        : !typedOwn &&
          (draft.wire === null || draft.wire === undefined) &&
          (draft.raw ?? "").trim() === "");
  const read = question.already_read;
  const readValue = read ? factValue(read, tr, locale) : null;
  const missingMark = type === "money" ? currencyMark(question.currency, locale) : null;
  // Money and the plain fields share the last row with the unknown tile.
  const inLastRow = type === "money" || type === "number" || type === "date" || type === "text";

  return (
    <article
      className={leaving ? "ix-q sheet leaving" : "ix-q sheet"}
      aria-labelledby={labelId}
      hidden={idle}
    >
      {(onKeep || left > 0) && (
        <header className="ix-q-band">
          {onKeep && (
            <span className="ix-cap">
              {channel && <>{t.rich("channel", { channel, fig })} · </>}
              {areaName(question.section, tr)}
            </span>
          )}
          {left > 0 && (
            <span className="ix-cap ix-q-left">
              {t.rich("left", { left, minutes: minutesFor(left), fig })}
            </span>
          )}
        </header>
      )}

      <div className="ix-q-body">
        {read && readValue && (
          <div className="ix-insets">
            <div className="ix-measured">
              <p className="ix-cap">{t("measured", { provider: read.provider ?? "" })}</p>
              <p className="ix-measured-row">
                <strong className="ix-measured-val fig">{readValue.text}</strong>
                <span className="ix-measured-what">{factLabel(read)}</span>
              </p>
            </div>
            {question.missing_piece && (
              <div className="ix-missing">
                <p className="ix-cap">{t("missing")}</p>
                <p className="ix-measured-row">
                  <strong className="ix-measured-val fig" aria-hidden="true">
                    {missingMark?.before ? `${missingMark.mark} ?` : "?"}
                  </strong>
                  <span className="ix-measured-what">
                    {t("missingRest", { provider: read.provider ?? "" })}
                  </span>
                </p>
              </div>
            )}
          </div>
        )}

        <Explain
          text={question.help}
          label={t("explain")}
          more={<WhereToLook question={question} />}
          className="ix-ask"
        >
          <h1 className="ix-prompt" id={labelId}>
            {question.prompt}
          </h1>
        </Explain>

        {question.finds_pages && !onKeep && (
          <OwnPages place="question" onKept={(said) => setPagesKept(said !== null)} />
        )}

        {!inLastRow && field && <div className="ix-field">{field}</div>}
        {choiceRows.length > 0 && (
          <OptionRows
            rows={choiceRows}
            keyed={keyed}
            labelledBy={labelId}
            disabled={leaving}
            firstRef={firstRow}
          />
        )}
        {choiceRows.length > 0 && (
          <OwnAnswer
            value={own}
            onChange={typeOwn}
            onEnter={() => record(draft)}
            labelledBy={labelId}
            disabled={leaving}
            decidesNext={question.decides_next === true}
            read={offerOf(ownRead, ticks())}
            boxRef={ownBox}
            onTake={(code) => ownRead && takeOffer(ownRead, code)}
            onKeepWords={
              question.own_words && ownRead
                ? () => {
                    touched();
                    sendOwn(ticks(), ownRead.words);
                  }
                : null
            }
          />
        )}
        {type === "money" && <MoneyRuler question={question} />}
        {(lastRows.length > 0 || inLastRow) && !pagesKept && (
          <div className={inLastRow || lastRows.length > 1 ? "ix-q-last" : "ix-q-last solo"}>
            {inLastRow && field}
            {lastRows.map((row, i) => (
              <OptionRow
                key={row.id}
                ref={i === 0 && choiceRows.length === 0 && !inLastRow ? firstRow : undefined}
                row={row}
                index={choiceRows.length + i}
                keyed={keyed}
                disabled={leaving || (row === noneRow && listBegun)}
              />
            ))}
          </div>
        )}

        {reading && (
          <p className="ix-note" role="status">
            {tr("typed.reading")}
          </p>
        )}
        {error && (
          <p className="ix-err" role="alert">
            {error}
          </p>
        )}

        <footer className="ix-q-foot">
          <div className="ix-q-nav">
            {previous && (
              <button
                type="button"
                className="ix-navlink"
                disabled={leaving}
                onClick={() => {
                  ownNow.current = null;
                  onBack(previous);
                }}
                title={t("backTitle")}
              >
                {t("back")}
              </button>
            )}
            {onKeep ? (
              <button type="button" className="ix-navlink" disabled={leaving} onClick={onKeep}>
                {t("keep")}
              </button>
            ) : fromFiles || pagesKept ? null : (
              <button
                type="button"
                className="ix-navlink"
                disabled={leaving}
                onClick={() => commit({ kind: "skip" })}
              >
                {t("skip")}
              </button>
            )}
            {needsNext && (
              <button
                type="button"
                className="ix-navlink strong"
                disabled={pagesKept ? leaving : nextDisabled}
                onClick={() => (pagesKept ? onAnswered?.() : record(draft))}
              >
                {onKeep ? t("save") : t("next")}
              </button>
            )}
          </div>
        </footer>
      </div>
    </article>
  );
}
