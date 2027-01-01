// What the two buttons under a finding say (intake.reconcile). "Confirm
// both" and "Change one" fit two answers that disagree; a finding about one
// answer asks whether that one is right. Pure.

const ONE_ANSWER: ReadonlySet<string> = new Set(["product_costs_nothing"]);

export function choiceWords(ruleId: string): {
  confirm: "confirm" | "confirmOne";
  fix: "fix" | "fixOne";
} {
  return ONE_ANSWER.has(ruleId)
    ? { confirm: "confirmOne", fix: "fixOne" }
    : { confirm: "confirm", fix: "fix" };
}
