/**
 * Freezes a value and everything inside it, so that any write to it throws in strict-mode code,
 * which every ES module is. Tests use it to check that a function leaves its input unchanged.
 */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
