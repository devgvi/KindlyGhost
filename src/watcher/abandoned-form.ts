// Abandoned_Form detection (design.md "Watcher", Requirement 1 criterion 4). An Abandoned_Form
// is a form that the User has entered a value in and then left without sending it: no
// Meaningful_Input in that form for the Abandon_Time, counted only while the Page is a
// Visible_Page. A form starts at its first trusted input or change event, and a submit event
// resets it. Its idle time stops while the Page is hidden and goes on from there when the Page
// is a Visible_Page again. Each form records one Abandoned_Form, then none until its next
// Meaningful_Input, and a form that has left the Page by then records none. The service worker
// says whether the Page is a Visible_Page, and the caller
// turns each Abandoned_Form into a Struggle_Signal (task 4.6). Like the rest of the Watcher, it
// never reads what the User types or enters.
import { nearestControl, type WatchedEvent } from './events.ts';
import type { FieldElement } from './fields.ts';

export interface AbandonedFormOptions {
  /** The Abandon_Time in ms, from the `abandonMs` setting. */
  abandonMs: number;
  /** Called with the time of each Abandoned_Form, from Date.now(). */
  onAbandonedForm: (time: number) => void;
}

export interface AbandonedFormDetector {
  /**
   * The onEvent handler for watchEvents(), which passes on only trusted events. An input or
   * change event starts the form it belongs to, each Meaningful_Input in a started form sets
   * the form's idle time back to zero, and a submit event resets the form.
   */
  readonly onEvent: (event: WatchedEvent) => void;
  /**
   * Sets whether the Page is a Visible_Page, from the service worker's latest answer. It starts
   * as false, so no idle time counts until the service worker says the Page is a Visible_Page,
   * and the same answer again changes nothing.
   */
  setVisible(visible: boolean): void;
  /** Sets a new Abandon_Time. Each form keeps the idle time that it has counted (13.4). */
  setAbandonMs(ms: number): void;
  /** Stops watching the Page and drops every form and timer. No Abandoned_Form follows. */
  stop(): void;
}

/** A form that the User has started and not sent since. */
interface StartedForm {
  /** The idle time counted before the current stretch, in ms. */
  idleMs: number;
  /** While the idle time grows: when this stretch began, from performance.now(), and the timer for the rest of the Abandon_Time. */
  growing?: { since: number; timer: ReturnType<typeof setTimeout> };
  /** Whether the form has recorded its Abandoned_Form since its last Meaningful_Input. */
  recorded: boolean;
  /**
   * For the fields outside any form only: the fields that the User has entered something in,
   * from the targets of their input and change events, while they are on the Page.
   */
  readonly fields?: Set<Element>;
}

/** Whether the element is a form field or button, which its form attribute can tie to a form elsewhere on the Page. */
function isFormControl(element: Element): element is FieldElement | HTMLButtonElement {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLButtonElement
  );
}

/**
 * The form that the target belongs to: the form of the control that the target is part of,
 * such as the button around a clicked icon, or else the form around the target. Null stands
 * for everything outside any form, whose fields count as one form, as they do for
 * Form_Or_Dialog (design.md "Watcher").
 */
function formOf(target: Element): HTMLFormElement | null {
  const control = nearestControl(target) ?? target;
  return isFormControl(control) ? control.form : control.closest('form');
}

/**
 * Whether a started form is still on the Page, which means in the document: the form itself, or
 * for the fields outside any form, at least one of the fields that the User entered something in.
 */
function isOnPage(key: HTMLFormElement | null, form: StartedForm): boolean {
  if (key !== null) return key.isConnected;
  return [...(form.fields ?? [])].some((field) => field.isConnected);
}

/** Adds a field that the User entered something in, and forgets the ones that have left the Page. */
function addField(fields: Set<Element>, field: Element): void {
  for (const known of fields) if (!known.isConnected) fields.delete(known);
  fields.add(field);
}

/**
 * Starts watching this Page for Abandoned_Forms, and calls onAbandonedForm each time a started
 * form has had no Meaningful_Input for abandonMs while the Page is a Visible_Page.
 *
 * Each form keeps its own idle time, which a Meaningful_Input in that form sets back to zero.
 * The idle time grows only while the Page is a Visible_Page: it stops when the Page is hidden,
 * and goes on from the same point when the Page is a Visible_Page again. When it reaches
 * abandonMs, the form records one Abandoned_Form, and its idle time stops until its next
 * Meaningful_Input. A submit event ends the form, which starts again only at its next input or
 * change event. Chrome marks a submit event as trusted even when a Page script calls
 * requestSubmit(), so a submit event never sets the idle time going again. That way a Page
 * script that sends a form cannot make a second Abandoned_Form with no Meaningful_Input between.
 *
 * A form that has left the Page by the time its idle time reaches abandonMs records nothing, as
 * do the fields outside any form when none of the fields that the User entered something in is
 * on the Page any more. Such a form is forgotten, and starts again only at its next input or
 * change event.
 *
 * The idle time is measured with performance.now(), which a change to the computer's clock
 * does not move, so setting the clock forward or back cannot make an Abandoned_Form or put
 * one off.
 */
export function detectAbandonedForms({ abandonMs: startMs, onAbandonedForm }: AbandonedFormOptions): AbandonedFormDetector {
  let abandonMs = startMs;
  const forms = new Map<HTMLFormElement | null, StartedForm>();
  let visible = false;                           // the Page is a Visible_Page
  let stopped = false;

  /** Lets the form's idle time grow from now, while the Page is a Visible_Page and the form has not recorded. */
  function resume(key: HTMLFormElement | null, form: StartedForm): void {
    if (!visible || form.recorded || form.growing) return;
    const timer = setTimeout(() => {
      form.growing = undefined;
      if (!isOnPage(key, form)) {
        forms.delete(key);
        return;
      }
      form.recorded = true;
      onAbandonedForm(Date.now());
    }, Math.max(abandonMs - form.idleMs, 0));
    form.growing = { since: performance.now(), timer };
  }

  /** Stops the form's idle time from growing, and keeps the time that it has counted. */
  function pause(form: StartedForm): void {
    if (!form.growing) return;
    clearTimeout(form.growing.timer);
    form.idleMs += performance.now() - form.growing.since;
    form.growing = undefined;
  }

  /** Sets the form's idle time back to zero, as at a Meaningful_Input in it, and lets it grow again. */
  function restart(key: HTMLFormElement | null, form: StartedForm): void {
    pause(form);
    form.idleMs = 0;
    form.recorded = false;
    resume(key, form);
  }

  /** Ends a form that is sent, so it starts again only at its next input or change event. */
  function end(key: HTMLFormElement): void {
    const form = forms.get(key);
    if (form) pause(form);
    forms.delete(key);
  }

  return {
    onEvent: ({ type, target, meaningful }) => {
      if (stopped) return;
      if (type === 'submit') {
        if (target instanceof HTMLFormElement) end(target);
        return;
      }
      if (!meaningful) return;
      const key = formOf(target);
      const entered = type === 'input' || type === 'change';
      let form = forms.get(key);
      if (form === undefined) {
        if (!entered) return;                    // only a change to a field starts a form
        form = key === null ? { idleMs: 0, recorded: false, fields: new Set() } : { idleMs: 0, recorded: false };
        forms.set(key, form);
      }
      if (entered && form.fields) addField(form.fields, target);
      restart(key, form);
    },
    setVisible(nowVisible) {
      if (nowVisible === visible) return;
      visible = nowVisible;
      for (const [key, form] of forms) {
        if (visible) resume(key, form);
        else pause(form);
      }
    },
    setAbandonMs(ms) {
      if (ms === abandonMs) return;
      abandonMs = ms;
      for (const [key, form] of forms) {
        if (!form.growing) continue;
        pause(form);
        resume(key, form);
      }
    },
    stop() {
      stopped = true;
      for (const form of forms.values()) pause(form);
      forms.clear();
    },
  };
}
