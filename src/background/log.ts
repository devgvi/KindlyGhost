/** Logs only the module and the error's name, never page text or settings (design.md "Error Handling"). */
export function logError(error: unknown): void {
  console.error('background:', error instanceof Error ? error.name : 'Error');
}
