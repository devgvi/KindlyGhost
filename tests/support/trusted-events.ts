// Dispatches events that listeners see as trusted, the way Chrome marks the User's own input.
// jsdom gives every event that a script dispatches isTrusted false and offers no public way to
// change that, so this marks jsdom's internal event object and dispatches it the way jsdom
// fires its own events. It works only in Vitest's jsdom environment.

/** jsdom's internal object behind a DOM object, which jsdom keeps under a symbol named "impl". */
function implOf<T>(wrapper: object): T {
  const symbol = Object.getOwnPropertySymbols(wrapper).find((candidate) => candidate.description === 'impl');
  const impl = symbol === undefined ? undefined : (wrapper as Record<symbol, T | undefined>)[symbol];
  if (impl === undefined) throw new Error('dispatchTrusted() needs DOM objects from jsdom.');
  return impl;
}

/** Dispatches the event at the target with isTrusted true, and returns false if a listener cancelled it. */
export function dispatchTrusted(target: EventTarget, event: Event): boolean {
  const eventImpl = implOf<{ isTrusted: boolean }>(event);
  eventImpl.isTrusted = true;
  return implOf<{ _dispatch(event: object): boolean }>(target)._dispatch(eventImpl);
}
