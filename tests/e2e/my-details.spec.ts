// Checks the "My details" copy card in Chromium (task 27.6): with a saved postcode, the postcode step
// of the government form shows "Your postcode: SW1A 1AA" and a Copy button, copying puts the value on
// the clipboard, and the Ghost never types it into the box. The axe test build's open shadow root lets
// locators reach the bubble. The helper is the simple rules, so no AI is called. Criteria: 5.15, 5.16, 6.1.
import AxeBuilder from '@axe-core/playwright';
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { BUTTON_LABELS, DETAIL_COPIED_MESSAGE, copyDetailLabel, detailLabel } from '../../src/ui/text.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, WCAG_TAGS, openForm, openPanel, pressSummonShortcut } from './ghost-flow.ts';
test.use({ extensionDir: AXE_EXTENSION_DIR, browserArgs: [`--host-resolver-rules=MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`] });
const POSTCODE = 'SW1A 1AA';
test('shows the saved postcode on the postcode step, copies it on request, and never types it', async ({ context, page, extensionId, serviceWorker, fixtureOrigin }) => {
  await openPanel(page, extensionId);
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, myDetails: { ...DEFAULT_SETTINGS.myDetails, postcode: POSTCODE } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: fixtureOrigin });
  const tab = await openForm(context, fixtureOrigin);
  await expect(tab.locator('#postcode')).toBeVisible();
  await pressSummonShortcut(serviceWorker, tab);
  const next = tab.getByRole('button', { name: BUTTON_LABELS.next });
  await expect(next).toBeVisible({ timeout: 15_000 });
  // Nothing is asked for before a step: no postcode is on show at the summary.
  await expect(tab.getByText(POSTCODE)).toHaveCount(0);
  const line = tab.getByText(`${detailLabel('postcode')} ${POSTCODE}`, { exact: true });
  // Steps go in page order, so press Next step until the postcode step shows its line.
  await next.click();
  for (let step = 0; step < 4 && (await line.count()) === 0; step += 1) {
    await expect(tab.getByRole('button', { name: BUTTON_LABELS.stop })).toBeVisible({ timeout: 15_000 });
    if ((await line.count()) === 0) await tab.getByRole('button', { name: BUTTON_LABELS.next }).click();
    await tab.waitForTimeout(300);
  }
  await expect(line).toBeVisible({ timeout: 15_000 });
  const copy = tab.getByRole('button', { name: copyDetailLabel('postcode'), exact: true });
  await expect(copy).toBeVisible();
  // The visible label is the accessible name, with no aria-label (2.5.3). The experimental label-in-name rule is switched on.
  await expect(copy).toHaveText('Copy your postcode');
  await expect(copy).not.toHaveAttribute('aria-label', /.*/);
  const scan = await new AxeBuilder({ page: tab }).withTags(WCAG_TAGS).include(GHOST_HOST).analyze();
  expect(scan.violations.map(({ id }) => id), 'copy card').toEqual([]);
  expect(scan.passes.map(({ id }) => id)).toContain('button-name');
  const labelInName = await new AxeBuilder({ page: tab }).withRules(['label-content-name-mismatch']).include(GHOST_HOST).analyze();
  expect(labelInName.violations, 'label in name').toEqual([]);
  await copy.click();
  await expect(tab.getByText(DETAIL_COPIED_MESSAGE, { exact: true }).first()).toBeVisible();
  expect(await tab.evaluate(() => navigator.clipboard.readText())).toBe(POSTCODE);
  // The Ghost typed nothing: the box is still empty.
  await expect(tab.locator('#postcode')).toHaveValue('');
});
