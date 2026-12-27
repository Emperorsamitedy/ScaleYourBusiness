// What a role may read of a proposal. A payment's amount, account and
// reference are the owner's to see (role action "payments.read"): in the
// queue as on /payments. The proposal itself stays, by its title.

import { roleAllows, roleOf } from "../auth/roles";

const PAYMENT_KIND = "prepared_payment";
const OWNERS_ONLY = ["amount", "iban_masked", "reference", "execution_date", "pays"];
const OWNERS_WORDS = ["rejection_reason", "change_request"];

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function readableBy<P extends { action: unknown; scenario: unknown }>(
  proposal: P,
  who: Parameters<typeof roleOf>[0],
): P {
  const action = record(proposal.action);
  if (action.kind !== PAYMENT_KIND) return proposal;
  const role = roleOf(who);
  if (role !== null && roleAllows(role, "payments.read")) return proposal;
  const detail = Object.fromEntries(
    Object.entries(record(action.detail)).filter(([key]) => !OWNERS_ONLY.includes(key)),
  );
  const scenario = { ...record(proposal.scenario), assumptions: [] };
  // What the owner said when declining or asking for changes may name the figures.
  const said = Object.fromEntries(OWNERS_WORDS.filter((k) => k in proposal).map((k) => [k, null]));
  return { ...proposal, ...said, action: { ...action, detail }, scenario };
}
