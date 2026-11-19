// Scans the Ghost_UI and the Caregiver_Panel with axe-core and the WCAG 2.2 A and AA rule tags, in
// the axe test build, whose shadow root is open (design.md "Accessibility checks"). The Ghost_UI is
// judged only on what it adds to the Page, so its scans include only the overlay host. This run
// covers the offer, the Page_Summary, one Show_Me_Mode step with the Spotlight, and the settings
// page, at Text_Size 100%. axe can't work out the contrast of text in the top layer over a Page,
// so it reports the bubble's color-contrast as incomplete; overlay.spec.ts measures that contrast.
// Criteria: 14.1, 14.5, 16.6.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ERROR_SETTLE_MS } from '../../src/shared/constants.ts';
import { BUTTON_LABELS, OFFER_MESSAGE } from '../../src/ui/text.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, WCAG_TAGS, openForm, openPanel } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR });

/** The rule ids and targets of the axe violations, so a failure shows what to fix. */
async function violations(page: Page, include?: string): Promise<{ id: string; targets: string[] }[]> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (include !== undefined) builder.include(include);
  const { violations: found, passes } = await builder.analyze();
  // Each bubble state has buttons, and the settings page has labelled fields, so a scan that
  // checked none of them never reached inside the shadow root or the page.
  expect(passes.map(({ id }) => id)).toContain(include === undefined ? 'label' : 'button-name');
  return found.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => JSON.stringify(node.target)) }));
}

test('the offer, the Page_Summary, a Show_Me_Mode step, and the settings page have no axe violations', async ({
  context,
  page,
  extensionId,
  fixtureOrigin,
}) => {
  await openPanel(page, extensionId);
  const tab = await openForm(context, fixtureOrigin);

  // An empty form sent twice shows the same errors again, Repeated_Errors enough for an offer.
  await tab.click('#continue');
  await tab.waitForTimeout(ERROR_SETTLE_MS + 500);
  await tab.click('#continue');
  await expect(tab.getByText(OFFER_MESSAGE, { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'offer').toEqual([]);

  await tab.getByRole('button', { name: BUTTON_LABELS.accept }).click();
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.next })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'summary').toEqual([]);

  await tab.getByRole('button', { name: BUTTON_LABELS.next }).click();
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.stop })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'step').toEqual([]);

  await page.bringToFront();
  expect(await violations(page), 'settings page').toEqual([]);
});
