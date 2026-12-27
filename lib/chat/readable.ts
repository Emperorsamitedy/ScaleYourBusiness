// What a role may read of the thread with Lex. The thread is the team's, and
// a payment's amount, payee, account and reference are the owner's to see
// (role action "payments.read"), here as in the queue (lib/proposals/readable).
// A message is a payment's by the map that acted on it (lib/assistant/actions),
// an answer by the screen it cites: both turns stay, without their words.

import { recogniseAction } from "../assistant/actions";
import { linksIn } from "../assistant/guide";
import { detectByRules } from "../assistant/intent";
import type { Role } from "../auth/role-actions";
import { roleAllows } from "../auth/role-actions";

const PAYMENTS = "/payments";
/** An account number as a stored message holds it (lib/payments/iban maskIban). */
const MASKED_ACCOUNT = /[A-Z]{2}•• ••••/;

interface Turn {
  id: string;
  role: "owner" | "system";
  text: string;
  intent: string | null;
}

/** Pure: was this message carried out, or refused, as a payment? Read as postMessage reads it. */
function isPayment(t: Turn): boolean {
  if (MASKED_ACCOUNT.test(t.text)) return true;
  if (t.intent !== "request") return false;
  const ruled = detectByRules(t.text);
  if (ruled.final && ruled.change !== null) return false;
  return recogniseAction(t.text)?.route === PAYMENTS;
}

const citesPayments = (t: Turn): boolean => linksIn(t.text).some((s) => s.route === PAYMENTS);

/** Pure: the thread as this role may read it; `line` stands where a payment's words were. */
export function threadFor<T extends Turn>(
  turns: readonly T[],
  role: Role | null,
  line: string,
): T[] {
  if (role !== null && roleAllows(role, "payments.read")) return [...turns];
  const hidden = new Set<string>();
  turns.forEach((t, i) => {
    if (t.role === "system") {
      // Every reply about a payment ends with its screen, whoever else wrote in between.
      if (!citesPayments(t) && !MASKED_ACCOUNT.test(t.text)) return;
      hidden.add(t.id);
      const before = turns[i - 1];
      // The question names the payee or the sum as often as the answer does.
      if (before?.role === "owner") hidden.add(before.id);
      return;
    }
    if (!isPayment(t)) return;
    hidden.add(t.id);
    const reply = turns.slice(i + 1).find((r) => r.role === "system");
    if (reply) hidden.add(reply.id);
  });
  return turns.map((t) => (hidden.has(t.id) ? { ...t, text: line } : t));
}
