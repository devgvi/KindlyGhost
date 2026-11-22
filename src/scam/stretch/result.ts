// The result of one rule-based scam check (task 27.8). Each rule is a pure function of the
// page's visible text, so it reads no field value, makes no request, and never stores the text.

export interface RuleResult {
  readonly fired: boolean;
  /** What the warning names: for the payment rule, the way to pay, such as "gift cards". */
  readonly detail?: string;
}

export const NOT_FIRED: RuleResult = { fired: false };
