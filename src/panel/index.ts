// Caregiver_Panel entry point (manifest `options_ui`).
import { startPanel } from './panel.ts';

startPanel(document).catch((error: unknown) => {
  console.error('panel:', error instanceof Error ? error.name : 'Error');
});
