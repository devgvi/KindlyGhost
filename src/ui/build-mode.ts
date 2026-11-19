// Which shadow root mode each build of the Ghost_UI uses (design.md "Accessibility checks", Test
// build). axe-core and Playwright locators can't enter a closed shadow root, so only the axe test
// build, made with `vite build --mode axe`, opens it. Every other build, the release build
// included, keeps it closed, so Page scripts can't read into the Ghost_UI.

/** The Vite mode of the test build whose shadow root is open. */
export const OPEN_SHADOW_BUILD_MODE = 'axe';

/** The shadow root mode for a Vite mode: open only in the axe test build. */
export function shadowRootModeFor(mode: string | undefined): ShadowRootMode {
  return mode === OPEN_SHADOW_BUILD_MODE ? 'open' : 'closed';
}
