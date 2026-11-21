// Walks the Guidance_Steps one at a time for Show_Me_Mode (design.md "Helper", "Selector
// validation"; 5.12). The page can change between steps, so the cursor checks each step's
// selector again just before its highlight and skips a step that no longer matches exactly one
// element. It only finds the Target_Element; it never acts on the page.
import { onlyMatch } from '../helper/grounding.ts';

export interface StepCursor<T extends { selector: string }> {
  /**
   * The next step whose selector matches exactly one element now, with that element, or null
   * when no step is left. The steps it passes over are skipped for good.
   */
  next(): { step: T; element: Element; index: number } | null;
  /**
   * The step that next() gave last, checked again: it comes back with its element if its
   * selector still matches exactly one element, and null if not. It moves nothing on.
   */
  again(): { step: T; element: Element; index: number } | null;
  /** How many steps have not been shown or skipped yet. */
  readonly remaining: number;
}

export function stepCursor<T extends { selector: string }>(steps: readonly T[], root: ParentNode): StepCursor<T> {
  const plan = [...steps];
  let position = 0;
  return {
    again() {
      const index = position - 1;
      const step = plan[index];
      if (step === undefined) return null;
      const element = onlyMatch(root, step.selector);
      return element === null ? null : { step, element, index };
    },
    next() {
      while (position < plan.length) {
        const index = position++;
        const step = plan[index] as T;
        const element = onlyMatch(root, step.selector);
        if (element !== null) return { step, element, index };
      }
      return null;
    },
    get remaining() {
      return plan.length - position;
    },
  };
}
