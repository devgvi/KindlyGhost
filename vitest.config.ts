import { defineConfig } from 'vitest/config';

// Test files run in plain Node, which the Interruption_Governor tests need. A file that
// builds documents opts into jsdom with a first-line comment: // @vitest-environment jsdom
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
  },
});
