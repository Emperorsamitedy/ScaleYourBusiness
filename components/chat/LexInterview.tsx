"use client";

// The interview with Lex (the owner's fourth round, 2026-11-20): the same
// questions as the form at /intake, asked one at a time in the conversation.
// A choice is a button; a name, a figure or an amount is typed in a small
// box under the question; "Not sure" and "Skip for now" are real
// answers here as they are there (rule 5).
//
// It talks to the interview's own API and to nothing else: POST /api/intake
// for where the interview stands, PUT for each answer, PATCH for a table's
// rows, GET with a part or a question to ask from, and the reconcile route
// for two answers that disagree. Which question comes next is the
// resolver's decision over the bank (rule 4), the fact is recorded by the
// same service with the same source, and no model is called.
//
// Since 2026-11-20 nothing is sent to the form (the owner: "work on the
// three things you said it doesn't do"): a date is typed here, a table is
// built one row and one field at a time, and files are given in the same
// place as on the form (components/intake/FileUpload). The owner can ask from another part,
// change an answer given in this sitting, and settle two answers that
// disagree, all in the conversation.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { ASSISTANT } from "../../lib/core/assistant";
import { OTHER_CODE } from "../../lib/core/enum-value";
import type { NearestShown } from "../../lib/intake/nearest-view";
import { saidWith } from "../../lib/intake/own-answer";
import { intlTag } from "../../lib/i18n/locales";
import { QUESTIONS_LEFT } from "../../lib/journey/stage";
import type {
  AnswerAction,
  AnswerResponse,
  IntakeArea,
  IntakeFinding,
  IntakeQuestion,
  IntakeState,
  LeftOutField,
  ReconcileResponse,
} from "../../lib/intake/types";
import { OwnPages } from "../pages/OwnPages";
import {
  CLOSING_HREF,
  areaAskable,
  areaName,
  areaStatusWord,
  channelNo,
  closingOf,
  justNear,
  leftInArea,
} from "../intake/record";
import { Explain } from "../intake/Explain";
import { FoundAnswer, decideFoundAnswer } from "../intake/FoundAnswer";
import { NearestLine } from "../intake/Nearest";
import { WhereToLook } from "../intake/WhereToLook";
import { FileUpload } from "../intake/FileUpload";
import type { PickedProducts } from "../intake/SiteProducts";
import { SiteProducts } from "../intake/SiteProducts";
import { FindChoice } from "../intake/controls/Find";
import { filledFrom, suggestAnswer, unclearKey, understand } from "../intake/understand";
import type { Filled } from "../intake/understand";
import { choiceWords } from "../intake/reconcile-words";
import { INTAKE_ERROR_CODES } from "../intake/words";
import { partialDate } from "../../lib/i18n/format";
import type { CellGap } from "../../lib/intake/basis";
import { estimatedCell, gapCell } from "../../lib/intake/basis";
import { amountWire } from "../../lib/intake/row-currency";
import { Retry } from "../sheet/Retry";
import { useTr } from "../sheet/useTr";
import { Speaker } from "./ChatTurn";
import { OwnChoice } from "./OwnChoice";
import { WrittenList } from "./WrittenList";
import type { AnswerKind, Choice, Kept, RowSay, RowsDraft } from "./interview-model";
import {
  ROWS_MAX,
  anotherRow,
  answerKind,
  askAgain,
  begun,
  choicesOf,
  exchangeOf,
  fieldAnswered,
  fieldKind,
  openingRead,
  rowDetail,
  rowGaps,
  rowWords,
  rowsPlan,
  startRows,
  typedAnswer,
  withoutNewRow,
  withoutRow,
  withoutTakenBack,
} from "./interview-model";

/** A refusal from the interview's routes: its code, worded in the reader's language. */
interface Refusal {
  code?: string;
  values?: Record<string, string | number>;
}

/**
 * One thing answered: a question, or one field of a table's row. A choice is
 * pressed, several are picked and then sent, the rest is typed or picked and
 * sent with Next. It holds only what is half typed; the caller gives it a
 * key per question, so a new one starts empty. Words the box can't read
 * ("two and a half grand") are read and put back in it to check, as on the
 * form (../intake/understand, TASKS-TEDI 45). A date that reads more than one
 * way ("03/21") is shown with its other readings first, and sent on the next
 * press.
 */
function Answerer({
  kind,
  type,
  choices,
  ownWords,
  decidesNext = false,
  leave,
  long,
  asks,
  label,
  busy,
  emptyHint,
  onEmpty,
  onUnknown,
  onLookUp,
  suggest,
  onAnswer,
}: {
  kind: AnswerKind;
  type: IntakeQuestion["input_type"];
  choices: readonly Choice[];
  /** Words no option says can be the answer themselves (TASKS-TEDI 100). */
  ownWords: boolean;
  /** An option of this list decides what is asked next. */
  decidesNext?: boolean;
  /** What leaving it unanswered is called here. */
  leave: string;
  /** A few lines rather than one (the bank's long_text). */
  long: boolean;
  /** The question the box is for, or the field of its row; an amount's currency; a date's grain. */
  asks: {
    questionId: string;
    field: string | null;
    currency: string;
    precision?: "month" | "day" | undefined;
  };
  /** What the box is for, for a screen reader. */
  label: string;
  busy: boolean;
  /** Said when Next is pressed on nothing. Null: nothing typed is `onEmpty`. */
  emptyHint: string | null;
  onEmpty?: () => void;
  /** "Not sure", typed. Left out where the question doesn't take it. */
  onUnknown?: (() => void) | undefined;
  /** "Look it up yourself", typed under a choice. Left out where Lex can't be asked to. */
  onLookUp?: (() => void) | undefined;
  /** "Suggest one": a sentence for the box, or null. Left out where none can be. */
  suggest?: (() => Promise<string | null>) | undefined;
  /** The answer as the endpoint takes it, and in the words kept beside the question. */
  onAnswer: (
    wire: unknown,
    said: string,
    estimate: boolean,
    suggested?: boolean,
    /** What was typed beside an option that can't hold it: kept with the answer. */
    beside?: string,
  ) => void;
}) {
  const { tr, locale } = useTr("chat");
  const { tr: it } = useTr("intake");
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [filled, setFilled] = useState<Filled | null>(null);
  const [reading, setReading] = useState(false);
  const [suggested, setSuggested] = useState<string | null>(null);
  /** A date that reads more than one way, as shown: what was typed, its likeliest reading, the rest. */
  const ownBox = useRef<HTMLInputElement>(null);
  /** What their own box holds, for an option pressed above it. */
  const typedOwn = useRef("");
  const [ways, setWays] = useState<{ said: string; date: string; others: string[] } | null>(null);
  /** The reading in the box, until the person changes it. */
  const mine = filled !== null && filled.text === typed ? filled : null;
  const currency = mine?.currency ?? asks.currency;
  const example = partialDate(asks.precision === "day" ? "2019-03-14" : "2019-03", locale);

  const nothing = () => {
    if (emptyHint === null) onEmpty?.();
    else setHint(emptyHint);
  };

  const notSure = () => {
    if (onUnknown) onUnknown();
    else nothing();
  };

  /** Words the box couldn't read, read and put back in it; Next then sends them. */
  const readWords = async () => {
    const said = typed.trim();
    setReading(true);
    setHint(null);
    const out = await understand(asks.questionId, asks.field, said);
    setReading(false);
    if (out.kind === "unknown") return notSure();
    const next = filledFrom(out, said, { currency: asks.currency, locale });
    if (next === null) {
      setHint(kind === "date" ? it("typed.notDate", { example }) : it(unclearKey(out)));
      return;
    }
    setFilled(next);
    setTyped(next.text);
  };

  const submit = () => {
    if (reading) return;
    const read = typedAnswer(kind, typed, {
      currency,
      locale,
      precision: asks.precision,
      takesUnknown: onUnknown !== undefined,
    });
    if (read.ok && read.action.kind === "value") {
      const { wire } = read.action;
      const estimate = mine?.estimate === true;
      if (kind === "date") {
        // "03/04/2026" is shown as the day it became before it is sent.
        if (read.others !== undefined && ways?.said !== typed) {
          return setWays({ said: typed, date: String(wire), others: read.others });
        }
        return onAnswer(wire, partialDate(String(wire), locale), estimate);
      }
      if (mine) {
        const picked =
          kind === "amount"
            ? amountWire(
                (wire as { amount_major: number }).amount_major,
                mine.currency,
                asks.currency,
              )
            : wire;
        return onAnswer(picked, mine.value, estimate);
      }
      return onAnswer(wire, typed.trim(), false, typed === suggested);
    }
    if (!read.ok && read.reason === "empty") return nothing();
    if (!read.ok && read.reason === "unknown") return notSure();
    if (!read.ok && read.reason === "needs_day") {
      return setHint(it("typed.needsDay", { example }));
    }
    if (!read.ok && read.reason === "unclear") {
      // An amount written the reader's way with no mark for thousands (rule 3
      // of the catalogue: the figure is formatted here, never typed into a message).
      const example = new Intl.NumberFormat(intlTag(locale), {
        useGrouping: false,
        minimumFractionDigits: 2,
      }).format(1200.5);
      return setHint(tr("interview.unclear", { example }));
    }
    void readWords();
  };

  const hintLine =
    hint !== null ? (
      <p className="lxi-hint" role="alert">
        {hint}
      </p>
    ) : reading || mine ? (
      <p className="lxi-meta" role="status">
        {mine ? it("typed.readBack", { said: mine.said, value: mine.value }) : it("typed.reading")}
      </p>
    ) : ways !== null && ways.said === typed ? (
      <div className="lxi-row" role="status">
        <p className="lxi-meta">
          {it("typed.readBack", { said: typed.trim(), value: partialDate(ways.date, locale) })}
        </p>
        {ways.others.map((date) => (
          <button
            key={date}
            type="button"
            className="lxi-link"
            disabled={busy}
            onClick={() => onAnswer(date, partialDate(date, locale), false)}
          >
            {it("typed.meant", { value: partialDate(date, locale) })}
          </button>
        ))}
      </div>
    ) : null;

  /** "Other" means "in my own words": it leads to their box, and records nothing by itself. */
  const isOther = (id: string): boolean => id === OTHER_CODE && ownWords;
  /** An option pressed: what they typed below it goes with it where the option can't say it. */
  const press = (c: Choice): void => {
    const offered = choices.map((o) => ({ code: o.id, label: o.label }));
    const beside = saidWith(type, typedOwn.current, offered, ownWords);
    onAnswer(c.wire, c.label, false, false, beside ?? undefined);
  };
  const own = (type === "single_select" || type === "multi_select" || type === "boolean") && (
    <OwnChoice
      boxRef={ownBox}
      type={type}
      choices={choices}
      picked={picked}
      ownWords={ownWords}
      decidesNext={decidesNext}
      asks={asks}
      label={label}
      leave={leave}
      busy={busy}
      onPicked={(ids) => setPicked([...ids])}
      onUnknown={onUnknown ?? null}
      onLookUp={onLookUp ?? null}
      onNothing={() => {
        if (emptyHint === null) onEmpty?.();
        return emptyHint;
      }}
      onText={(text) => {
        typedOwn.current = text;
      }}
      onAnswer={(wire, said, beside) => onAnswer(wire, said, false, false, beside)}
    />
  );

  if (kind === "choice") {
    return (
      <>
        <FindChoice choices={choices}>
          {(shown) => (
            <div className="lxi-opts">
              {shown.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={picked.includes(c.id) ? "ak-chip on" : "ak-chip"}
                  aria-pressed={picked.includes(c.id) || undefined}
                  disabled={busy}
                  onClick={() => (isOther(c.id) ? ownBox.current?.focus() : press(c))}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </FindChoice>
        {own}
      </>
    );
  }

  if (kind === "many") {
    return (
      <>
        <FindChoice choices={choices}>
          {(shown) => (
            <div className="lxi-opts">
              {shown.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={on ? "ak-chip on" : "ak-chip"}
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() =>
                      isOther(c.id) && !on
                        ? ownBox.current?.focus()
                        : setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))
                    }
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}
        </FindChoice>
        {own}
      </>
    );
  }

  if (kind !== "words" && kind !== "figure" && kind !== "amount" && kind !== "date") return null;
  const change = (v: string) => {
    setHint(null);
    setTyped(v);
  };
  const suggestOne = async () => {
    if (!suggest) return;
    setReading(true);
    setHint(null);
    const text = await suggest();
    setReading(false);
    setSuggested(text);
    if (text === null) setHint(it("question.noSuggestion"));
    else setTyped(text);
  };
  return (
    <>
      <form
        className="lxi-typed"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {long ? (
          <textarea
            className="lxi-field"
            aria-label={label}
            rows={3}
            autoFocus
            value={typed}
            disabled={busy || reading}
            onChange={(e) => change(e.target.value)}
          />
        ) : (
          <input
            className="lxi-field"
            aria-label={label}
            type="text"
            placeholder={kind === "date" ? example : undefined}
            inputMode={kind === "figure" || kind === "amount" ? "decimal" : undefined}
            autoComplete="off"
            autoFocus
            value={typed}
            disabled={busy || reading}
            onChange={(e) => change(e.target.value)}
          />
        )}
        {kind === "amount" && <span className="lxi-unit">{currency}</span>}
        <button type="submit" className="act solid" disabled={busy || reading}>
          {it("question.next")}
        </button>
      </form>
      {suggest ? (
        <>
          <p className="lxi-row">
            <button
              type="button"
              className="lxi-link"
              disabled={busy || reading}
              onClick={() => void suggestOne()}
            >
              {it("question.suggest")}
            </button>
            {(reading || (suggested !== null && typed === suggested)) && (
              <span className="lxi-meta" role="status">
                {it(reading ? "question.suggesting" : "question.suggested")}
              </span>
            )}
          </p>
          {hint !== null && hintLine}
        </>
      ) : (
        hintLine
      )}
    </>
  );
}

/** Files, the form's own way of giving them; Next once at least one is saved. */
function FilesAnswer({ busy, onDone }: { busy: boolean; onDone: (said: string) => void }) {
  const { tr: it } = useTr("intake");
  const [files, setFiles] = useState({ saved: 0, busy: false });
  return (
    <>
      <FileUpload onFiles={setFiles} />
      {files.saved > 0 && (
        <p className="lxi-row">
          <button
            type="button"
            className="act solid"
            disabled={busy || files.busy}
            onClick={() => onDone(it("files.count", { count: files.saved }))}
          >
            {it("question.next")}
          </button>
        </p>
      )}
    </>
  );
}

/**
 * A table (what the business sells, its suppliers), built in the
 * conversation: Lex asks one row's fields one at a time, then whether there
 * is another. What every row is asked and what is only detail is the bank's
 * own marking (interview-model rowsPlan); the rows go back whole, through
 * the endpoint the form's table uses.
 */
export function RowsAnswer({
  question,
  busy,
  kept,
  onDraft,
  onRows,
  onUnknown,
  onNone,
}: {
  question: IntakeQuestion;
  busy: boolean;
  /** The table as it was left, when the owner went to another question before sending it. */
  kept?: RowsDraft | undefined;
  onDraft: (draft: RowsDraft) => void;
  /** The finished rows as the endpoint takes them, and their names for the conversation. */
  onRows: (
    rows: Record<string, unknown>[],
    said: string,
    products?: PickedProducts,
    /** The list in the person's own words (TASKS-TEDI 153). */
    words?: string,
  ) => void;
  /** "Not sure", typed in place of the list. Left out where the question doesn't take it. */
  onUnknown?: (() => void) | undefined;
  /** "Nobody", typed in place of the list. Left out where the question has no "None". */
  onNone?: (() => void) | undefined;
}) {
  const { tr, locale } = useTr("chat");
  const { tr: it } = useTr("intake");
  const fields = useMemo(() => question.entity_fields ?? [], [question.entity_fields]);
  const plan = useMemo(() => rowsPlan(fields), [fields]);
  const [draft, setDraft] = useState<RowsDraft | null>(
    () => kept ?? (plan ? startRows(plan) : null),
  );
  const keepDraft = useRef(onDraft);
  keepDraft.current = onDraft;
  const [written, setWritten] = useState(kept?.written ?? question.in_words?.said ?? "");
  useEffect(() => {
    if (draft) keepDraft.current(question.in_words ? { ...draft, written } : draft);
  }, [draft, written, question.in_words]);
  /** Products found on the site, ticked and not added yet, and whether that was said. */
  const [siteTicked, setSiteTicked] = useState(0);
  const [waiting, setWaiting] = useState(false);
  /** One by one, rather than in their own words, which comes first where the list takes them. */
  const [listing, setListing] = useState(
    () => !question.in_words || (kept !== undefined && begun(kept)),
  );

  const say: RowSay = useMemo(
    () => ({
      yes: it("question.yes"),
      no: it("question.no"),
      figure: (n) => new Intl.NumberFormat(intlTag(locale)).format(n),
      money: (major, currency) => {
        try {
          return new Intl.NumberFormat(intlTag(locale), { style: "currency", currency }).format(
            major,
          );
        } catch {
          return `${new Intl.NumberFormat(intlTag(locale)).format(major)} ${currency}`;
        }
      },
    }),
    [it, locale],
  );

  if (question.in_words && !listing) {
    return (
      <WrittenList
        question={question}
        text={written}
        onText={setWritten}
        busy={busy}
        onSend={(words, rows) => onRows(rows, words, undefined, words)}
        onUnknown={onUnknown}
        onNone={onNone}
        onList={() => setListing(true)}
      />
    );
  }

  if (!plan || !draft) {
    // A table none of whose fields can be asked here: the form has it.
    return (
      <p className="lxi-row">
        <span className="lxi-meta">{tr("interview.onForm")}</span>
        <Link className="act" href={`/intake?ask=${encodeURIComponent(question.id)}`}>
          {tr("interview.openForm")}
        </Link>
      </p>
    );
  }

  const asked = draft.asking === null ? null : fields.find((f) => f.key === draft.asking);
  const askedKind = asked ? fieldKind(asked) : null;
  /** The row being spoken of, counted from one. */
  const rowNo = (draft.editing ?? draft.rows.length) + 1;
  const between = draft.current === null;
  const isAnchor = asked?.key === plan.anchor.key && draft.editing === null;
  /** Left out is recorded as a skip, "not sure" as itself; both can be answered later. */
  const leave = (gap: CellGap) => setDraft((d) => (d ? fieldAnswered(d, plan, gapCell(gap)) : d));
  const rowNames = draft.rows
    .map((row) => rowWords([plan.anchor], row, say)[0] ?? "")
    .filter((name) => name !== "");

  return (
    <div className="lxi-table">
      {question.entity_schema === "offer" && (
        // Out of the way while a row is half told: adding then would drop it.
        <div hidden={Object.keys(draft.current ?? {}).length > 0}>
          <SiteProducts
            currency={question.currency}
            typed={rowNames}
            busy={busy}
            onTicked={(count) => {
              setSiteTicked(count);
              setWaiting(false);
            }}
            onAdd={(products, count) =>
              onRows(draft.rows, [...rowNames, it("site.added", { count })].join(", "), products)
            }
          />
        </div>
      )}
      {draft.rows.length > 0 && (
        <ol className="lxi-rows">
          {draft.rows.map((row, i) => (
            <li key={i}>
              <span className="lxi-rows-words">{rowWords(fields, row, say).join(" · ")}</span>
              {between && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  aria-label={it("entity.removeRow", { row: i + 1 })}
                  onClick={() => setDraft((d) => (d ? withoutRow(d, plan, i) : d))}
                >
                  {it("entity.remove")}
                </button>
              )}
              {rowGaps(fields, row).map(({ field, gap }) => (
                <p className="lxi-rows-gap" key={field.key}>
                  <span>{field.prompt}</span>
                  <b>{gap === "skipped" ? tr("interview.skipped") : it("question.unknown")}</b>
                  {between && (
                    <button
                      type="button"
                      className="lxi-link"
                      disabled={busy}
                      onClick={() => setDraft((d) => (d ? askAgain(d, i, field.key) : d))}
                    >
                      {it("record.answerNow")}
                    </button>
                  )}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}

      {asked && askedKind && (
        <div className="lxi-sub">
          <Explain
            key={asked.key}
            text={asked.help}
            label={it("entity.explain", { prompt: asked.prompt })}
          >
            <p className="lxi-sub-q">
              <span className="fig">{rowNo}</span> · {asked.prompt}
            </p>
          </Explain>
          <Answerer
            key={`${rowNo}-${asked.key}-${draft.editing === null ? "new" : "detail"}`}
            kind={askedKind}
            type={asked.input_type}
            ownWords={asked.own_words === true}
            leave={isAnchor ? it("question.skip") : tr("interview.fieldSkip")}
            choices={choicesOf(asked, { yes: it("question.yes"), no: it("question.no") })}
            long={false}
            asks={{ questionId: question.id, field: asked.key, currency: asked.currency }}
            label={asked.prompt}
            busy={busy}
            // A row cannot do without its first field; any other, sent empty, is left out.
            emptyHint={isAnchor ? it("question.entityEmpty") : null}
            onEmpty={() => leave("skipped")}
            onUnknown={isAnchor ? undefined : () => leave("unknown")}
            onAnswer={(wire, _said, estimate) =>
              setDraft((d) => (d ? fieldAnswered(d, plan, estimatedCell(wire, estimate)) : d))
            }
          />
          {/* A row started and not wanted after all goes; the finished ones stay (TASKS-TEDI 47). */}
          {(!isAnchor || draft.rows.length > 0) && (
            <p className="lxi-row lxi-quiet">
              {!isAnchor && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  onClick={() => leave("skipped")}
                >
                  {tr("interview.fieldSkip")}
                </button>
              )}
              {draft.editing === null && draft.rows.length > 0 && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  onClick={() => setDraft((d) => (d ? withoutNewRow(d) : d))}
                >
                  {tr("interview.rowBack")}
                </button>
              )}
            </p>
          )}
        </div>
      )}

      {question.in_words && !begun(draft) && (
        <p className="lxi-row lxi-quiet">
          <button
            type="button"
            className="lxi-link"
            disabled={busy}
            onClick={() => setListing(false)}
          >
            {it("inWords.title")}
          </button>
        </p>
      )}

      {between && (
        <p className="lxi-row">
          {draft.rows.length < ROWS_MAX && (
            <button
              type="button"
              className="act"
              disabled={busy}
              onClick={() => setDraft((d) => (d ? anotherRow(d, plan) : d))}
            >
              {it("entity.addRow")}
            </button>
          )}
          {plan.rest.length > 0 && draft.rows.length > 0 && !draft.detailed && (
            <button
              type="button"
              className="act"
              disabled={busy}
              onClick={() => setDraft((d) => (d ? rowDetail(d, plan) : d))}
            >
              {it("entity.addDetail")}
            </button>
          )}
          <button
            type="button"
            className="act solid"
            disabled={busy || draft.rows.length === 0}
            onClick={() => {
              // Sent now, the ticked products above would be dropped without a word.
              if (siteTicked > 0) setWaiting(true);
              else {
                const words = question.in_words ? written.trim() : "";
                const said = rowNames.join(", ");
                onRows(draft.rows, words === "" ? said : `${said} · ${words}`, undefined, words);
              }
            }}
          >
            {tr("interview.rowsDone")}
          </button>
        </p>
      )}
      {waiting && (
        <p className="lxi-hint" role="alert">
          {it("site.waiting", { count: siteTicked })}
        </p>
      )}
    </div>
  );
}

/** The parts of the interview, to ask from another one. A part with nothing to ask cannot be picked. */
function Parts({
  areas,
  active,
  busy,
  onChoose,
}: {
  areas: readonly IntakeArea[];
  active: string | null;
  busy: boolean;
  onChoose: (section: string) => void;
}) {
  const { tr } = useTr("chat");
  const { tr: it } = useTr("intake");
  const channelOf = (section: string): string | null => {
    const i = areas.findIndex((a) => a.section === section);
    return i === -1 ? null : channelNo(i);
  };
  return (
    <ul className="lxi-parts">
      {areas.map((a, i) => {
        const here = a.section === active;
        const askable = areaAskable(a);
        return (
          <li key={a.section}>
            <button
              type="button"
              className="lxi-part"
              disabled={busy || here || !askable}
              aria-current={here ? "true" : undefined}
              onClick={() => onChoose(a.section)}
            >
              <span className="lxi-part-name">
                {it("record.channelTitle", {
                  channel: channelNo(i),
                  area: areaName(a.section, it),
                })}
              </span>
              <span className="lxi-part-state">
                {askable
                  ? tr("interview.left", { count: leftInArea(a) })
                  : areaStatusWord(a, { channelOf, tr: it }).word}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Two answers that disagree, or one outside the usual range: said, with the form's own two ways out. */
function Reconcile({
  finding,
  busy,
  onChoose,
}: {
  finding: IntakeFinding;
  busy: boolean;
  onChoose: (choice: "confirm" | "fix") => void;
}) {
  const { tr: it } = useTr("intake");
  return (
    // The rule that found it is for whoever debugs a report of it, not words for an owner.
    <div className="lxi-card lxi-reconcile" data-rule={finding.rule_id}>
      <p className="ak-who">
        <Speaker />
        <span className="flag drift">{it("reconcile.flag")}</span>
      </p>
      <p className="lxi-prompt">{it(`reconcile.${finding.kind}`)}</p>
      <p className="lxi-meta">{finding.message}</p>
      <p className="lxi-row">
        <button type="button" className="act" disabled={busy} onClick={() => onChoose("confirm")}>
          {it(`reconcile.${choiceWords(finding.rule_id).confirm}`)}
        </button>
        <button type="button" className="act" disabled={busy} onClick={() => onChoose("fix")}>
          {it(`reconcile.${choiceWords(finding.rule_id).fix}`)}
        </button>
      </p>
    </div>
  );
}

export function LexInterview({
  onStop,
  ask = null,
  openAgain = null,
  aside,
}: {
  onStop: () => void;
  /** A question to begin from (a gap on the fact sheet names one); the usual order otherwise. */
  ask?: string | null;
  /** To go through every question still open: "start", or when that began. */
  openAgain?: string | null;
  /** What was asked of Lex while the interview runs: drawn above the question it is about. */
  aside?: ReactNode;
}) {
  const { tr } = useTr("chat");
  const { tr: it } = useTr("intake");
  const { tr: nav } = useTr("nav");
  const { tr: journey } = useTr("journey");
  const [state, setState] = useState<IntakeState | null>(null);
  /** What own words in the answer just given are closest to, said once. */
  const [near, setNear] = useState<NearestShown[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  /** Raised by "Try again" when the interview could not be opened: it is read once more. */
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [past, setPast] = useState<Kept[]>([]);
  /** Tables begun and not sent, by question: going to another question and back loses no row. */
  const drafts = useRef(new Map<string, RowsDraft>());
  /** The part the owner chose to be asked from; null in the usual order. */
  const [focus, setFocus] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const seq = useRef(0);
  const end = useRef<HTMLDivElement | null>(null);

  // The words as of the latest render, for what runs later (a request's
  // answer). useTr() hands back a new translator on every render, so nothing
  // that must run once may depend on it: the read below did, and asked the
  // server where the interview stands after every render, without end, each
  // answer putting back the usual question over a part the owner had chosen.
  const words = useRef(it);
  words.current = it;

  /** A refusal in the reader's language: its code when the catalogue has it. */
  const refusal = useCallback((payload: Refusal | null, fallback: string): string => {
    const say = words.current;
    const code = payload?.code;
    if (!code || !INTAKE_ERROR_CODES.has(code)) return say(fallback);
    const values = payload?.values ?? {};
    const problem = say(`error.${code}`, values);
    return typeof values.field === "string"
      ? say("error.field", { field: values.field, problem })
      : problem;
  }, []);

  /** Take a new state; a chosen part ends once it has nothing left to ask. */
  const adopt = useCallback((next: IntakeState, part: string | null) => {
    setState(next);
    setFocus(part !== null && next.question?.section === part ? part : null);
  }, []);

  // Where the interview stands: the question the resolver has next, or the one
  // asked for. Read once when the interview opens.
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch("/api/intake", { method: "POST" });
      if (!res.ok) throw new Error("no");
      let next = (await res.json()) as IntakeState;
      const opening = openingRead({ ask, again: openAgain });
      if (opening) {
        const preferred = await fetch(opening);
        if (preferred.ok) next = (await preferred.json()) as IntakeState;
      }
      if (alive) adopt(next, null);
    })().catch(() => {
      if (alive) setFailed(words.current("error.open"));
    });
    return () => {
      alive = false;
    };
  }, [ask, openAgain, adopt, attempt]);

  const [pagesSaid, setPagesSaid] = useState<{ of: string; said: string } | null>(null);

  /** What Lex found waits for a yes or a no before anything else is asked. */
  const check = state?.check ?? null;
  const question = check ? null : (state?.question ?? null);
  const id = question?.id ?? null;
  const finding =
    state?.findings.find((f) => f.kind === "contradiction" || f.kind === "implausible") ?? null;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [id, past.length, finding?.id, choosing, check?.id]);

  /** One call to the interview's routes; a refusal is said in the reader's words. */
  const call = useCallback(
    async <T,>(
      url: string,
      init: RequestInit | undefined,
      fallback: string,
      then: (body: T) => void,
    ): Promise<void> => {
      if (busy) return;
      setBusy(true);
      setFailed(null);
      try {
        const res = await fetch(url, init);
        if (!res.ok) {
          setFailed(refusal((await res.json().catch(() => null)) as Refusal | null, fallback));
          return;
        }
        then((await res.json()) as T);
      } catch {
        setFailed(words.current("error.unreachable"));
      } finally {
        setBusy(false);
      }
    },
    [busy, refusal],
  );
  /** When going back through what is open began; every request carries it. */
  const again = state?.again?.since ?? null;
  const opened = state !== null;
  // Kept in the address too, as the form keeps it: a reload carries on from here.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!opened || url.searchParams.get("interview") !== "1") return;
    if (again) url.searchParams.set("again", again);
    else url.searchParams.delete("again");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [again, opened]);
  const json = (method: string, body: Record<string, unknown>, part = focus): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...body,
      ...(part ? { section: part } : {}),
      ...(again ? { again } : {}),
    }),
  });

  const keep = (
    q: Pick<IntakeQuestion, "id" | "prompt" | "row_field">,
    answer: string,
    answered: boolean,
    leftOut: readonly LeftOutField[] = [],
    stays = false,
  ) => {
    const next = [
      { ...exchangeOf(q, answer, answered), stays },
      // Each field left out of the rows is kept as a skipped question is (TASKS-TEDI 46).
      ...leftOut.map((f) => ({
        id: f.id,
        prompt: f.prompt,
        answer: f.status === "skipped" ? tr("interview.skipped") : it("question.unknown"),
        answered: f.status === "unknown",
        of: q.id,
      })),
    ].map((x) => ({ ...x, n: (seq.current += 1) }));
    // One asked again after a skip stands once, with its newest answer.
    setPast((p) => [...p.filter((x) => !next.some((y) => y.id === x.id)), ...next]);
  };

  const answer = (action: AnswerAction, said: string) => {
    if (!question) return;
    const q = question;
    void call<AnswerResponse>(
      "/api/intake",
      json("PUT", { question_id: q.id, action }),
      "error.record",
      (next) => {
        keep(q, said, action.kind !== "skip");
        setNear(justNear(state?.record.facts ?? [], next.state.record.facts));
        adopt(next.state, focus);
      },
    );
  };

  /** Pages found for the business were said yes to on their card: that is the answer. */
  const pagesAre = pagesSaid !== null && pagesSaid.of === question?.id ? pagesSaid.said : null;
  const goOn = () => {
    if (!question || pagesAre === null) return;
    const q = question;
    void call<IntakeState>(
      `/api/intake?${new URLSearchParams({ ...(focus ? { section: focus } : {}), ...(again ? { again } : {}) })}`,
      undefined,
      "error.open",
      (next) => {
        keep(q, pagesAre, true);
        adopt(next, focus);
      },
    );
  };

  const answerRows = (
    rows: Record<string, unknown>[],
    said: string,
    products?: PickedProducts,
    words?: string,
  ) => {
    if (!question) return;
    const q = question;
    void call<AnswerResponse>(
      "/api/intake",
      json("PATCH", { question_id: q.id, rows, products, words }),
      "error.record",
      (next) => {
        drafts.current.delete(q.id);
        keep(q, said, true, next.left_out, next.kept_list);
        setNear(justNear(state?.record.facts ?? [], next.state.record.facts));
        adopt(next.state, focus);
      },
    );
  };

  /** Ask from another part while it has questions open, as the form's row of parts does. */
  const choosePart = (section: string) => {
    setChoosing(false);
    void call<IntakeState>(
      `/api/intake?${new URLSearchParams({ section, ...(again ? { again } : {}) })}`,
      undefined,
      "error.open",
      (next) => adopt(next, section),
    );
  };

  /** From the closing card: every question skipped, not known or never asked, once each. */
  const revisit = () => {
    void call<IntakeState>("/api/intake?again=start", undefined, "error.open", (next) =>
      adopt(next, null),
    );
  };

  /** Something skipped in this sitting, or a field left out of a row, asked again now. */
  const askNow = (x: Kept) => {
    void call<IntakeState>(
      `/api/intake?${new URLSearchParams({ ask: x.id, ...(again ? { again } : {}) })}`,
      undefined,
      "error.open",
      (next) => adopt(next, null),
    );
  };

  /** An answer given in this sitting goes back to be asked again; the old one stays in history. */
  const change = (x: Kept) => {
    void call<AnswerResponse>(
      "/api/intake",
      json(
        "PUT",
        {
          question_id: x.id,
          action: { kind: "reopen", reason: `changed in the conversation with ${ASSISTANT}` },
        },
        null,
      ),
      "error.reopen",
      (next) => {
        setPast((p) => withoutTakenBack(p, x));
        adopt(next.state, null);
      },
    );
  };

  const reconcile = (found: IntakeFinding, choice: "confirm" | "fix") => {
    void call<ReconcileResponse>(
      "/api/intake/reconcile",
      json("POST", { finding_id: found.id, choice }, null),
      "error.record",
      (next) => adopt(next.state, null),
    );
  };

  const kind = question ? answerKind(question) : null;
  const choices = question
    ? choicesOf(question, { yes: it("question.yes"), no: it("question.no") })
    : [];
  const areas = state?.areas ?? [];
  const area = question ? (areas.find((a) => a.section === question.section) ?? null) : null;
  const areaIndex = area ? areas.indexOf(area) : -1;
  const left = state?.again?.left ?? (area ? leftInArea(area) : 0);
  /** More than one part with something to ask: only then is there another to choose. */
  const canChoose = areas.filter(areaAskable).length > 1;
  const closing = !check && state?.done && state.readout ? closingOf(state.readout) : null;

  return (
    <div className="lxi" aria-live="polite">
      <p className="lxi-intro">{tr("interview.intro")}</p>

      {past.map((x) => (
        <div className="lxi-past" key={x.n}>
          <p className="lxi-past-q">{x.prompt}</p>
          <p className="lxi-past-a">
            <span>{x.answer}</span>
            {x.id !== id && !x.stays && (
              <button
                type="button"
                className="lxi-link"
                disabled={busy}
                onClick={() => (x.answered ? change(x) : askNow(x))}
              >
                {x.answered ? it("record.change") : it("record.answerNow")}
              </button>
            )}
          </p>
        </div>
      ))}

      {aside}

      {state === null && failed === null && <p className="lx-note">{tr("loading")}</p>}

      {check && (
        <div className="lxi-card">
          <p className="ak-who">
            <Speaker />
            <span className="lxi-ways">
              <button type="button" className="lxi-link" disabled={busy} onClick={onStop}>
                {tr("interview.stop")}
              </button>
            </span>
          </p>
          <FoundAnswer
            key={check.id}
            check={check}
            look="chat"
            onDecide={async (choice) => {
              const out = await decideFoundAnswer(check.id, choice, { section: focus, again });
              if ("problem" in out) {
                // What it rested on changed: the interview as it stands now.
                if (out.problem === "moved") {
                  await call<IntakeState>("/api/intake", undefined, "error.open", (next) =>
                    adopt(next, focus),
                  );
                }
                return out.problem;
              }
              if (choice === "yes") {
                keep({ id: check.question_id, prompt: check.prompt }, check.answer, true);
              }
              adopt(out.state, focus);
              return null;
            }}
          />
        </div>
      )}

      {closing && (
        <div className="lxi-card">
          <p className="ak-who">
            <Speaker />
          </p>
          <p className="lxi-prompt">{it(closing.enough ? "done.title" : "done.titleOpen")}</p>
          <p className="lxi-meta">
            {closing.coreOpen !== null
              ? it("done.coreOpen", { count: closing.coreOpen })
              : closing.toDiagnosis === null
                ? it("done.lede")
                : journey("step.interview.left", {
                    count: closing.toDiagnosis,
                    limit: QUESTIONS_LEFT,
                  })}
          </p>
          <p className="lxi-row">
            {closing.acts.map((act, i) => {
              const look = i === 0 ? "act solid" : "act";
              if (act === "questions") {
                return (
                  <button
                    key={act}
                    type="button"
                    className={look}
                    disabled={busy}
                    onClick={revisit}
                    title={it("done.answer", { count: closing.count, kind: closing.kind })}
                  >
                    {it("done.nextOne")}
                  </button>
                );
              }
              return (
                <Link key={act} className={look} href={CLOSING_HREF[act]}>
                  {act === "home"
                    ? it("done.home")
                    : act === "diagnosis"
                      ? journey("step.diagnosis.open")
                      : nav("item.factsheet")}
                </Link>
              );
            })}
          </p>
        </div>
      )}

      {finding && !state?.done && (
        <Reconcile
          finding={finding}
          busy={busy}
          onChoose={(choice) => reconcile(finding, choice)}
        />
      )}

      {near.map((n) => (
        <NearestLine key={`${n.key}:${n.words}`} look="chat" nearest={n} showWords />
      ))}
      {question && kind && (
        <div className="lxi-card" aria-busy={busy}>
          <p className="ak-who">
            <Speaker live={busy} />
            {area && areaIndex >= 0 && (
              <span className="ak-at">
                {it("record.channelTitle", {
                  channel: channelNo(areaIndex),
                  area: areaName(area.section, it),
                })}
                {left > 0 && ` · ${tr("interview.left", { count: left })}`}
              </span>
            )}
            {/* What the interview is on, and the ways to another part or out; the ways to answer
                stand under the question. */}
            <span className="lxi-ways">
              {canChoose && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  aria-expanded={choosing}
                  onClick={() => setChoosing((o) => !o)}
                >
                  {choosing ? it("bank.hide") : it("bank.all")}
                </button>
              )}
              <button type="button" className="lxi-link" disabled={busy} onClick={onStop}>
                {tr("interview.stop")}
              </button>
            </span>
          </p>
          {choosing && (
            <Parts areas={areas} active={question.section} busy={busy} onChoose={choosePart} />
          )}
          <Explain
            key={`i-${question.id}`}
            text={question.help}
            label={it("question.explain")}
            more={<WhereToLook question={question} />}
          >
            <p className="lxi-prompt">{question.prompt}</p>
          </Explain>

          {question.finds_pages && (
            <OwnPages
              key={`p-${question.id}`}
              place="question"
              onKept={(said) => setPagesSaid(said === null ? null : { of: question.id, said })}
            />
          )}
          {pagesAre !== null ? (
            <p className="lxi-row">
              <button type="button" className="act solid" disabled={busy} onClick={goOn}>
                {it("question.next")}
              </button>
            </p>
          ) : kind === "rows" ? (
            <RowsAnswer
              key={question.id}
              question={question}
              busy={busy}
              kept={drafts.current.get(question.id)}
              onDraft={(draft) => drafts.current.set(question.id, draft)}
              onRows={answerRows}
              onUnknown={
                question.allow_unknown
                  ? () => answer({ kind: "unknown" }, it("question.unknown"))
                  : undefined
              }
              onNone={
                question.allow_none
                  ? () => answer({ kind: "none" }, it("question.none"))
                  : undefined
              }
            />
          ) : kind === "file" ? (
            <FilesAnswer
              key={question.id}
              busy={busy}
              onDone={(said) => answer({ kind: "value", wire: null }, said)}
            />
          ) : kind === "form" ? (
            <p className="lxi-row">
              <span className="lxi-meta">{tr("interview.onForm")}</span>
              <Link className="act" href={`/intake?ask=${encodeURIComponent(question.id)}`}>
                {tr("interview.openForm")}
              </Link>
            </p>
          ) : (
            <Answerer
              key={question.id}
              kind={kind}
              type={question.input_type}
              ownWords={question.own_words === true}
              decidesNext={question.decides_next === true}
              leave={it("question.skip")}
              choices={choices}
              long={question.input_type === "long_text"}
              asks={{
                questionId: question.row_field?.question_id ?? question.id,
                field: question.row_field?.field ?? null,
                currency: question.currency,
                precision: question.date_precision,
              }}
              label={question.prompt}
              busy={busy}
              emptyHint={
                question.allow_unknown ? it("question.emptyUnknown") : it("question.emptySkip")
              }
              onUnknown={
                question.allow_unknown
                  ? () => answer({ kind: "unknown" }, it("question.unknown"))
                  : undefined
              }
              onLookUp={
                question.can_look_up
                  ? () => answer({ kind: "look_up" }, it("question.lookUp"))
                  : undefined
              }
              suggest={question.can_suggest ? () => suggestAnswer(question.id) : undefined}
              onAnswer={(wire, said, estimate, suggested, beside) =>
                answer(
                  {
                    kind: "value",
                    wire,
                    ...(estimate ? { estimate } : {}),
                    ...(suggested ? { suggested } : {}),
                    ...(beside === undefined ? {} : { said: beside }),
                  },
                  beside === undefined ? said : `${said} (${beside})`,
                )
              }
            />
          )}

          {failed !== null && (
            <p className="lxi-hint" role="alert">
              {failed}
            </p>
          )}

          {pagesAre === null && (
            <p className="lxi-row lxi-quiet">
              {question.allow_none && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  onClick={() => answer({ kind: "none" }, it("question.none"))}
                >
                  {it("question.none")}
                </button>
              )}
              {question.allow_unknown && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  onClick={() => answer({ kind: "unknown" }, it("question.unknown"))}
                >
                  {it("question.unknown")}
                </button>
              )}
              {question.can_look_up && (
                <button
                  type="button"
                  className="lxi-link"
                  disabled={busy}
                  onClick={() => answer({ kind: "look_up" }, it("question.lookUp"))}
                >
                  {it("question.lookUp")}
                </button>
              )}
              <button
                type="button"
                className="lxi-link"
                disabled={busy}
                onClick={() => answer({ kind: "skip" }, tr("interview.skipped"))}
              >
                {it("question.skip")}
              </button>
            </p>
          )}
        </div>
      )}

      {/* With a question on screen the refusal is said in its card; otherwise here. */}
      {!question && failed !== null && (
        <p className="lxi-hint" role="alert">
          {failed}
        </p>
      )}
      {state === null && failed !== null && (
        <Retry
          onRetry={() => {
            setFailed(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      <div ref={end} />
    </div>
  );
}
