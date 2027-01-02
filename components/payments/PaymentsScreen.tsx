"use client";

// Insights · Payments — P6-05 (rule 26 amended: money is prepared, never
// moved), on the sheet system (app/sheet.css). The owner prepares a
// payment; it goes to the approval queue (rule 12); approved, it is ready
// for the bank: a SEPA file for euros and plain steps for any currency,
// both downloaded here and taken to the owner's own bank. The owner then
// says "paid in my bank". SYB never pays anything, and the screen says so.
//
// The owner's decisions of 2026-11-09: a NEW file holds only payments in no
// file yet, and each payment says which file it is in and when; a file made
// before can be downloaded again (the same file, the same message id, which
// a bank refuses twice) only past a plain warning. The screen is the owner's
// alone: a manager or a viewer reads the role refusal.
//
// IBANs reach this screen masked. The full numbers are only in the files,
// which are the owner's to download.
//
// L-3b: the fixed words are the "payments" catalogue; figures in the
// reader's locale.

import "../../app/payments.css";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { PaymentRow, PaymentsView } from "../../app/api/payments/route";
import { dayMonthYear, presentMoney } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { Fold } from "../sheet/Fold";
import { Needs } from "../sheet/Needs";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { Retry } from "../sheet/Retry";
import { useTr } from "../sheet/useTr";
import type { ExportListing } from "../../lib/payments/exports";
import {
  amountToMinor,
  fileTotalMinor,
  fileWord,
  groupPayments,
  inFileWord,
  moneyText,
  dueBills,
  undatedBills,
  newFileRows,
  refusalWords,
  soonest,
  stageWord,
} from "./payments-view";
import type { DueBill } from "./payments-view";
import { shortDate } from "../../lib/charts/model";
import { nameHref, numbered } from "../../lib/intake/unnamed-row";

/** Resolves true once it is done, so a form is emptied only then and never on a refusal. */
type Act = (body: Record<string, unknown>, done: string) => Promise<boolean>;
type Download = (format: "sepa" | "steps", count: number) => void;

/** Every state says it under the title: ScaleX prepares, the owner pays, no money moves here. */
function Frame({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { tr } = useTr("payments");
  return (
    <main className="screen py-screen">
      <PageHead title={title} aside={action}>
        <p className="ph-lede">{tr("never")}</p>
      </PageHead>
      {children}
    </main>
  );
}

/**
 * With context (2026-11-30, the owner: screens that open empty "look fake"):
 * before anything is prepared, the bills the owner's costs list says are
 * coming, each one a press away from the form, filled in.
 */
function DueCard({
  bills,
  undated,
  onPrepare,
  locale,
}: {
  bills: DueBill[];
  /** Costs whose own words for how often put no day on them: named, never given one. */
  undated: ReturnType<typeof undatedBills>;
  onPrepare: (b: DueBill) => void;
  locale: AppLocale;
}) {
  const p = useTr("payments.plain").tr;
  const nameless = useTr("factsheet.noName").tr;
  // The due list and the form below call an unnamed cost the same thing.
  const none = [...new Set(bills.flatMap((b) => (b.label === null ? [b.id] : [])))];
  return (
    <SheetCard title={p("due.title")}>
      {bills.length > 0 && (
        <div className="py-due-wrap">
          <table className="rt rt-stack py-due">
            <thead>
              <tr>
                <th scope="col">{p("due.when")}</th>
                <th scope="col">{p("due.what")}</th>
                <th scope="col" className="num">
                  {p("due.amount")}
                </th>
                <th scope="col">
                  <span className="sr-only">{p("due.prepare")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => (
                <tr key={b.id}>
                  <td className="py-due-day">{shortDate(b.on, locale)}</td>
                  <th scope="row">
                    {b.label ??
                      numbered(nameless("kind.cost_fixed"), none.indexOf(b.id) + 1, none.length)}
                    {b.label === null && (
                      <span className="py-fine">
                        <Link href={nameHref(`costs.${b.id}`)}>{nameless("nameIt")}</Link>
                      </span>
                    )}
                    {b.cadence === "quarterly" && (
                      <span className="py-fine">{p("due.quarterly")}</span>
                    )}
                  </th>
                  <td className="num">{moneyText(b.amount, locale)}</td>
                  <td className="num">
                    <button type="button" className="act" onClick={() => onPrepare(b)}>
                      {p("due.prepare")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {undated.length > 0 && (
        <p className="py-fine">
          {p("due.undated", {
            items: undated
              .map((c) =>
                p("due.undatedItem", {
                  label: c.label ?? nameless("kind.cost_fixed"),
                  amount: moneyText(c.amount, locale),
                  words: c.cadence_words,
                }),
              )
              .join("; "),
          })}
        </p>
      )}
      {bills.length > 0 && (
        <Fold>
          <p>{p("due.meta")}</p>
        </Fold>
      )}
    </SheetCard>
  );
}

function dateText(iso: string, locale: AppLocale): string {
  try {
    return dayMonthYear(iso, locale);
  } catch {
    return iso;
  }
}

function ReadyCard({
  view,
  rows,
  act,
  download,
  busy,
}: {
  view: PaymentsView;
  rows: PaymentRow[];
  act: Act;
  download: Download;
  busy: boolean;
}) {
  const { tr, locale } = useTr("payments");
  // Only payments in no file yet go in a new one (the owner's decision of 2026-11-09).
  const inFile = newFileRows(rows, "sepa");
  const forSteps = newFileRows(rows, "steps");
  const total = fileTotalMinor(rows);
  if (rows.length === 0) return null;
  return (
    <SheetCard title={tr("ready.label")}>
      {rows.length > 0 && (
        <div className="py-table-wrap" tabIndex={0} aria-label={tr("ready.label")}>
          <table className="rt rt-stack py-table">
            <thead>
              <tr>
                <th scope="col">{tr("col.payee")}</th>
                <th scope="col">{tr("col.iban")}</th>
                <th scope="col" className="num">
                  {tr("col.amount")}
                </th>
                <th scope="col">{tr("col.reference")}</th>
                <th scope="col">{tr("col.date")}</th>
                <th scope="col">{tr("col.file")}</th>
                <th scope="col">
                  <span className="py-sr">{tr("col.action")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-lex={`proposal-${r.proposal_id}`}>
                  <th scope="row">{r.payee_name ?? tr("erased")}</th>
                  <td className="py-mono" data-label={tr("col.iban")}>
                    {r.iban_masked || "-"}
                  </td>
                  <td className="num" data-label={tr("col.amount")}>
                    {moneyText(r.amount, locale)}
                  </td>
                  <td data-label={tr("col.reference")}>{r.reference}</td>
                  <td data-label={tr("col.date")}>{dateText(r.execution_date, locale)}</td>
                  <td data-label={tr("col.file")}>
                    {!r.in_file && r.file_bar
                      ? fileWord(r, tr)
                      : inFileWord(r, tr, (iso) => dateText(iso, locale))}
                  </td>
                  <td data-label={tr("col.action")}>
                    {view.can_prepare && (
                      <button
                        type="button"
                        className="act"
                        disabled={busy}
                        onClick={() =>
                          void act({ action: "mark_paid", payment_id: r.id }, tr("paid.done"))
                        }
                      >
                        {tr("paid.button")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && view.can_prepare && forSteps.length === 0 && (
        <p className="py-fine py-downloads">{tr("download.allInFile")}</p>
      )}
      {forSteps.length > 0 && view.can_prepare && (
        <div className="py-downloads">
          {inFile.length > 0 && view.payer !== null ? (
            <button
              type="button"
              className="act solid"
              disabled={busy}
              onClick={() => download("sepa", inFile.length)}
            >
              {tr("download.newSepa", { count: inFile.length })}
            </button>
          ) : (
            <p className="py-fine">
              {view.payer === null ? tr("download.needPayer") : tr("download.noneForFile")}
            </p>
          )}
          <button
            type="button"
            className="act"
            disabled={busy}
            onClick={() => download("steps", forSteps.length)}
          >
            {tr("download.newSteps", { count: forSteps.length })}
          </button>
          {inFile.length > 0 && view.payer !== null && (
            <p className="py-fine">
              {tr("download.total", {
                count: inFile.length,
                total: moneyText({ amount_minor: total, currency: "EUR" }, locale),
              })}
            </p>
          )}
        </div>
      )}
      {forSteps.length > 0 && view.can_prepare && (inFile.length === 0 || view.payer === null) && (
        <Fold>
          <p>{tr("download.onlyNew")}</p>
        </Fold>
      )}
      {inFile.length > 0 && view.payer !== null && (
        <Fold summary={tr("steps.fileTitle")} className="py-steps">
          <ol>
            <li>{tr("steps.file.save", { file: tr("steps.fileName") })}</li>
            <li>{tr("steps.file.find")}</li>
            <li>{tr("steps.file.upload", { count: inFile.length })}</li>
            <li>{tr("steps.file.confirm")}</li>
            <li>{tr("steps.file.mark")}</li>
          </ol>
          <p>{tr("download.onlyNew")}</p>
        </Fold>
      )}
    </SheetCard>
  );
}

/**
 * The files already downloaded (the owner's decision of 2026-11-09). Each
 * can be downloaded again — the same file, the same message id — but only
 * after a plain warning that uploading or paying it twice pays twice.
 */
function FilesCard({ files }: { files: ExportListing[] }) {
  const { tr, locale } = useTr("payments");
  if (files.length === 0) return null;
  return (
    <SheetCard
      title={tr("files.label")}
      foot={
        <Fold>
          <p>{tr("files.foot")}</p>
        </Fold>
      }
    >
      <ul className="py-list">
        {files.map((f) => {
          const date = dateText(f.made_on, locale);
          return (
            <li key={f.id}>
              <span className="py-who">{tr(`files.${f.format}`, { date })}</span>{" "}
              <span className="py-mono">{f.msg_id}</span>{" "}
              <span className="py-fine">
                {tr("files.count", { count: f.count })}
                {" · "}
                {tr("files.paid", { count: f.paid })}
                {f.by && (
                  <>
                    {" · "}
                    {tr("files.by", { name: f.by })}
                  </>
                )}
              </span>
              {f.again ? (
                <details className="fold py-again">
                  <summary>{tr("files.again")}</summary>
                  <p className="py-warn" role="note">
                    {tr("files.warn", { date })}
                  </p>
                  {f.format === "sepa" && (
                    <p className="py-fine">{tr("files.sameId", { id: f.msg_id })}</p>
                  )}
                  <a className="act" href={`/api/payments/file?batch=${f.id}`} download>
                    {tr("files.confirm")}
                  </a>
                </details>
              ) : (
                <p className="py-fine">{tr("files.erased")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </SheetCard>
  );
}

function WaitingCard({ rows }: { rows: PaymentRow[] }) {
  const { tr, locale } = useTr("payments");
  if (rows.length === 0) return null;
  return (
    <SheetCard title={tr("waiting.title", { count: rows.length })}>
      <ul className="py-list">
        {rows.map((r) => (
          <li key={r.id} data-lex={`proposal-${r.proposal_id}`}>
            <span className="py-who">{r.payee_name ?? tr("erased")}</span>{" "}
            <span className="py-mono">{moneyText(r.amount, locale)}</span>{" "}
            {stageWord(r, tr) !== tr("stage.waiting") && (
              <span className="py-fine">{stageWord(r, tr)}</span>
            )}{" "}
            {r.blocked_by_limit && (
              <span className="py-fine">{r.blocked_by_limit.replace(/^13\.5:\s*/, "")} </span>
            )}
            <Link href={`/proposals/${r.proposal_id}`}>{tr("waiting.open")}</Link>
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

function ClosedCard({
  rows,
  act,
  busy,
  canPrepare,
}: {
  rows: PaymentRow[];
  act: Act;
  busy: boolean;
  canPrepare: boolean;
}) {
  const { tr, locale } = useTr("payments");
  if (rows.length === 0) return null;
  return (
    <SheetCard title={tr("closed.title")} foot={tr("closed.foot")}>
      <ul className="py-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="py-who">{r.payee_name ?? tr("erased")}</span>{" "}
            <span className="py-mono">{moneyText(r.amount, locale)}</span>{" "}
            <span className="flag">{stageWord(r, tr)}</span>
            {r.paid_stated_at && (
              <span className="py-fine">
                {" "}
                {tr("paid.on", { date: dateText(r.paid_stated_at.slice(0, 10), locale) })}
              </span>
            )}
            {canPrepare && !r.erased && (
              <button
                type="button"
                className="py-link"
                disabled={busy}
                onClick={() => void act({ action: "erase", payment_id: r.id }, tr("erase.done"))}
              >
                {tr("erase.button")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

function PayerCard({ view, act, busy }: { view: PaymentsView; act: Act; busy: boolean }) {
  const { tr } = useTr("payments");
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");
  const [bic, setBic] = useState("");
  const [open, setOpen] = useState(view.payer === null);
  return (
    <SheetCard
      title={view.payer ? view.payer.holder_name : tr("payer.none")}
      meta={view.payer ? <span className="py-mono">{view.payer.iban_masked}</span> : undefined}
      foot={tr("payer.foot")}
    >
      {!open && view.can_prepare && (
        <button type="button" className="act" onClick={() => setOpen(true)}>
          {tr("payer.change")}
        </button>
      )}
      {open && view.can_prepare && (
        <form
          className="py-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              { action: "state_payer", holder_name: holder, iban, bic },
              tr("payer.done"),
            ).then((ok) => {
              if (ok) setIban("");
            });
          }}
        >
          <label className="py-field">
            <span className="label">{tr("payer.holder")}</span>
            <input value={holder} onChange={(e) => setHolder(e.target.value)} autoComplete="off" />
          </label>
          <label className="py-field">
            <span className="label">{tr("form.iban")}</span>
            <input
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="py-field">
            <span className="label">{tr("form.bic")}</span>
            <input
              value={bic}
              onChange={(e) => setBic(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="needs-row">
            <button className="act" disabled={busy || holder.trim() === "" || iban.trim() === ""}>
              {tr("payer.save")}
            </button>
            <Needs of={[holder.trim() === "" && "name", iban.trim() === "" && "iban"]} />
          </div>
        </form>
      )}
    </SheetCard>
  );
}

function NewPaymentCard({
  view,
  act,
  busy,
  tr,
  preset = null,
}: {
  view: PaymentsView;
  act: Act;
  busy: boolean;
  tr: Tr;
  /** A bill from the due list: the form opens filled in for it. */
  preset?: DueBill | null;
}) {
  const blank = {
    kind: preset ? "fixed_cost" : view.things.suppliers.length > 0 ? "supplier" : "other",
    supplier_id: view.things.suppliers[0]?.id ?? "",
    cost_item_id: preset?.id ?? view.things.fixed_costs[0]?.id ?? "",
    ref: "",
    payee_name: "",
    iban: "",
    bic: "",
    amount: preset ? moneyText(preset.amount, "en").replace(/[^0-9.]/g, "") : "",
    currency: preset?.amount.currency ?? "EUR",
    reference: preset?.label ?? "",
    execution_date: preset && preset.on >= view.today ? preset.on : view.today,
  };
  const nameless = useTr("factsheet.noName").tr;
  /** One with no name: what it is, and its number when several have none. */
  const called = (
    list: readonly { id: string; name?: string | null; label?: string | null }[],
    id: string,
    kind: string,
  ): string => {
    const none = list.filter((x) => (x.name ?? x.label ?? null) === null);
    return numbered(nameless(kind), none.findIndex((x) => x.id === id) + 1, none.length);
  };
  const [f, setF] = useState(blank);
  const minor = amountToMinor(f.amount, f.currency);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const pickCost = (id: string) => {
    const c = view.things.fixed_costs.find((x) => x.id === id);
    setF({
      ...f,
      cost_item_id: id,
      ...(c?.amount && f.amount === ""
        ? {
            currency: c.amount.currency,
            amount: moneyText(c.amount, "en").replace(/[^0-9.]/g, ""),
          }
        : {}),
      ...(c?.label && f.reference === "" ? { reference: c.label } : {}),
    });
  };
  return (
    <SheetCard title={tr("form.title")}>
      <form
        className="py-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (minor === null) return;
          void act(
            {
              action: "propose",
              payment: {
                payee_name: f.payee_name,
                iban: f.iban,
                bic: f.bic,
                amount: { amount_minor: minor, currency: f.currency.trim().toUpperCase() },
                reference: f.reference,
                execution_date: f.execution_date,
                pays: {
                  kind: f.kind,
                  supplier_id: f.kind === "supplier" ? f.supplier_id : null,
                  cost_item_id: f.kind === "fixed_cost" ? f.cost_item_id : null,
                  ref: f.kind === "purchase_order" ? f.ref : null,
                },
              },
            },
            tr("form.done"),
          ).then((ok) => {
            if (ok) setF(blank);
          });
        }}
      >
        <label className="py-field">
          <span className="label">{tr("form.pays")}</span>
          <select value={f.kind} onChange={set("kind")}>
            {view.things.suppliers.length > 0 && (
              <option value="supplier">{tr("pays.supplier")}</option>
            )}
            {view.things.fixed_costs.length > 0 && (
              <option value="fixed_cost">{tr("pays.fixed_cost")}</option>
            )}
            <option value="purchase_order">{tr("pays.purchase_order")}</option>
            <option value="other">{tr("pays.other")}</option>
          </select>
        </label>
        {f.kind === "supplier" && (
          <label className="py-field">
            <span className="label">{tr("form.supplier")}</span>
            <select value={f.supplier_id} onChange={set("supplier_id")}>
              {view.things.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name ?? called(view.things.suppliers, s.id, "kind.supplier")}
                </option>
              ))}
            </select>
          </label>
        )}
        {f.kind === "supplier" &&
          view.things.suppliers.some((s) => s.id === f.supplier_id && s.name === null) && (
            <p className="py-fine">
              <Link href={nameHref(`suppliers.${f.supplier_id}`)}>{nameless("nameIt")}</Link>
            </p>
          )}
        {f.kind === "fixed_cost" && (
          <label className="py-field">
            <span className="label">{tr("form.cost")}</span>
            <select value={f.cost_item_id} onChange={(e) => pickCost(e.target.value)}>
              {view.things.fixed_costs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label ?? called(view.things.fixed_costs, c.id, "kind.cost_fixed")}
                </option>
              ))}
            </select>
          </label>
        )}
        {f.kind === "fixed_cost" &&
          view.things.fixed_costs.some((c) => c.id === f.cost_item_id && c.label === null) && (
            <p className="py-fine">
              <Link href={nameHref(`costs.${f.cost_item_id}`)}>{nameless("nameIt")}</Link>
            </p>
          )}
        {f.kind === "purchase_order" && (
          <label className="py-field">
            <span className="label">{tr("form.order")}</span>
            <input value={f.ref} onChange={set("ref")} />
          </label>
        )}
        <label className="py-field">
          <span className="label">
            {f.kind === "supplier" ? tr("form.payeeOptional") : tr("form.payee")}
          </span>
          <input value={f.payee_name} onChange={set("payee_name")} autoComplete="off" />
        </label>
        <label className="py-field">
          <span className="label">{tr("form.iban")}</span>
          <input value={f.iban} onChange={set("iban")} autoComplete="off" spellCheck={false} />
        </label>
        <label className="py-field">
          <span className="label">{tr("form.bic")}</span>
          <input value={f.bic} onChange={set("bic")} autoComplete="off" spellCheck={false} />
        </label>
        <label className="py-field">
          <span className="label">{tr("form.amount")}</span>
          <input value={f.amount} onChange={set("amount")} inputMode="decimal" />
        </label>
        <label className="py-field">
          <span className="label">{tr("form.currency")}</span>
          <input value={f.currency} onChange={set("currency")} maxLength={3} />
        </label>
        <label className="py-field">
          <span className="label">{tr("form.date")}</span>
          <input
            type="date"
            value={f.execution_date}
            min={view.today}
            onChange={set("execution_date")}
          />
        </label>
        <label className="py-field py-wide">
          <span className="label">{tr("form.reference")}</span>
          <input value={f.reference} onChange={set("reference")} maxLength={140} />
        </label>
        <div className="py-wide">
          {f.amount.trim() !== "" && minor === null && (
            <p className="py-fine">{tr("form.badAmount")}</p>
          )}
          <div className="needs-row">
            <button
              className="act solid"
              disabled={busy || minor === null || f.iban.trim() === "" || f.reference.trim() === ""}
            >
              {tr("form.submit")}
            </button>
            <Needs
              of={[
                f.iban.trim() === "" && "iban",
                f.amount.trim() === "" && "amount",
                f.reference.trim() === "" && "reference",
              ]}
            />
          </div>
        </div>
      </form>
    </SheetCard>
  );
}

export function PaymentsScreen() {
  const { tr } = useTr("payments");
  const [view, setView] = useState<PaymentsView | null>(null);
  const [failed, setFailed] = useState<"signed_out" | "error" | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const plain = useTr("payments.plain");
  const [preset, setPreset] = useState<{ bill: DueBill | null; n: number } | null>(null);
  const openForm = (bill: DueBill | null) => {
    setPreset((x) => ({ bill, n: (x?.n ?? 0) + 1 }));
    window.setTimeout(
      () =>
        document.getElementById("py-new")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/payments");
      if (res.status === 401) return setFailed("signed_out");
      // Owner only (least privilege): a manager or a viewer reads the role refusal, nothing else.
      if (res.status === 403) {
        const j = (await res.json().catch(() => ({}))) as { error?: unknown };
        return setRefused(typeof j.error === "string" ? j.error : "");
      }
      if (!res.ok) return setFailed("error");
      setView((await res.json()) as PaymentsView);
    } catch {
      setFailed("error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act: Act = async (body, done) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setNote(refusalWords(j, tr));
        return false;
      }
      setNote(done);
      await load();
      return true;
    } catch {
      setNote(tr("error.ourSide"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // A NEW file: the server records it as a batch and puts in it only the
  // payments in no file yet, then the browser saves it under its own name.
  const download: Download = (format, count) => {
    setBusy(true);
    setNote(null);
    void (async () => {
      try {
        const res = await fetch("/api/payments/file", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ format }),
        });
        if (!res.ok) {
          setNote(refusalWords((await res.json()) as Record<string, unknown>, tr));
          await load();
          return;
        }
        const name =
          /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ??
          `scalex-${format}.${format === "sepa" ? "xml" : "txt"}`;
        const href = URL.createObjectURL(await res.blob());
        const a = document.createElement("a");
        a.href = href;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
        setNote(tr("download.done", { count }));
        await load();
      } catch {
        setNote(tr("error.ourSide"));
      } finally {
        setBusy(false);
      }
    })();
  };

  if (refused !== null) {
    return (
      <Frame title={tr("refused")}>
        <p className="py-fine">{refused || tr("ownerOnly")}</p>
      </Frame>
    );
  }
  if (failed === "signed_out") {
    return (
      <Frame title={tr("signedOut")}>
        <p className="py-fine">
          <Link href="/start">{tr("start")}</Link>
        </p>
      </Frame>
    );
  }
  if (failed === "error") {
    return (
      <Frame title={tr("error.load")}>
        <Retry />
      </Frame>
    );
  }
  if (view === null) {
    return (
      <Frame title={tr("loading")}>
        <p className="py-fine live">{tr("loading")}</p>
      </Frame>
    );
  }
  const groups = groupPayments(view.payments);
  // With context: nothing prepared yet, and the costs list says what is coming.
  const bills =
    view.payments.length === 0 && view.can_prepare
      ? dueBills(view.things.fixed_costs, view.today)
      : [];
  const undated =
    view.payments.length === 0 && view.can_prepare ? undatedBills(view.things.fixed_costs) : [];
  const first = soonest(bills);
  // The form opens from the head's button; with nothing else to show it is the screen.
  const showForm = preset !== null || (bills.length === 0 && view.payments.length === 0);
  return (
    <Frame
      title={
        groups.ready.length > 0
          ? tr("title.ready", { count: groups.ready.length })
          : first
            ? plain.tr("title", {
                amount: presentMoney(first.total, plain.locale, {
                  whole: first.total.amount_minor % 100 === 0,
                }),
                day: shortDate(first.on, plain.locale),
                count: first.count,
              })
            : tr("title.none")
      }
      action={
        view.can_prepare && !showForm ? (
          <span className="on-desk">
            <button type="button" className="act solid" onClick={() => openForm(null)}>
              {tr("form.title")}
            </button>
          </span>
        ) : undefined
      }
    >
      {(bills.length > 0 || undated.length > 0) && (
        <DueCard
          bills={bills}
          undated={undated}
          onPrepare={(b) => openForm(b)}
          locale={plain.locale}
        />
      )}
      {note && (
        <p className="py-note" role="status">
          {note}
        </p>
      )}
      <ReadyCard view={view} rows={groups.ready} act={act} download={download} busy={busy} />
      <FilesCard files={view.exports} />
      <WaitingCard rows={groups.waiting} />
      {view.can_prepare && showForm && (
        <div id="py-new">
          <NewPaymentCard
            key={preset?.n ?? 0}
            view={view}
            act={act}
            busy={busy}
            tr={tr}
            preset={preset?.bill ?? null}
          />
        </div>
      )}
      <div id="py-payer">
        <PayerCard view={view} act={act} busy={busy} />
      </div>
      <ClosedCard rows={groups.closed} act={act} busy={busy} canPrepare={view.can_prepare} />
      {!view.can_prepare && <p className="py-fine">{tr("ownerOnly")}</p>}
    </Frame>
  );
}
