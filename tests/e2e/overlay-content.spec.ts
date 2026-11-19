// Checks in Chromium that the built content script starts the Ghost_UI's overlay as design.md
// "Ghost_UI" describes: a popover="manual" host on <html> after the body, shown in the top layer,
// with its text at BASE_FONT_PX × Text_Size / 100 from the saved Text_Size, letting the Page take
// clicks, and following the Page's modal dialog. tests/e2e/overlay.spec.ts checks the overlay
// itself. Criteria: 2.8, 8.19, 14.6.
import { expect, test } from './fixtures.ts';

test('the content script shows the overlay host at the saved Text_Size, and moves it into a modal dialog', async ({
  context,
  page,
  extensionId,
  fixtureOrigin,
}) => {
  // The test's page shows the Caregiver_Panel, an extension page that can use chrome.storage.
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  await expect
    .poll(() => page.evaluate(async () => (await chrome.storage.local.get('settings')).settings !== undefined))
    .toBe(true);
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get<{ settings: object }>('settings');
    await chrome.storage.local.set({ settings: { ...settings, textSize: 200 } });
  });

  const tab = await context.newPage();
  await tab.goto(new URL('overlay.html', fixtureOrigin).href);
  // The only shown popover on the Page is the host.
  const host = tab.locator(':popover-open');
  await expect(host).toHaveCount(1);
  expect(
    await host.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        parent: element.parentElement?.localName,
        after: element.previousElementSibling?.localName,
        popover: element.getAttribute('popover'),
        position: style.position,
        pointerEvents: style.pointerEvents,
        fontSize: style.fontSize,
      };
    }),
  ).toEqual({ parent: 'html', after: 'body', popover: 'manual', position: 'fixed', pointerEvents: 'none', fontSize: '40px' });

  await tab.click('#page-button');
  await expect(tab.locator('#page-button')).toHaveAttribute('data-clicks', '1');
  await tab.click('#open-dialog');
  await expect.poll(() => host.evaluate((element) => element.parentElement?.id)).toBe('dialog');
  await tab.click('#close-dialog');
  await expect.poll(() => host.evaluate((element) => element.parentElement?.localName)).toBe('html');
});
