// Prints the outer HTML (cut to 400 characters) of the first matches of each CSS selector on a
// public page, in headless Chromium with no extension. It clicks nothing and prints nothing else.
// Usage: node tools/probe-markup.ts <address> <selector> [<selector> ...]
// Example: node tools/probe-markup.ts https://www.bbc.co.uk/news '[role=search]' 'form[action*=search i]'
//
// With --state in place of the selectors, it prints one line for each dialog-like or consent-like
// element (and each fixed or sticky element with a button) in the page, in open shadow roots, and
// in frames: tag, id, a short class, size, position, display, visibility, opacity, aria-hidden and
// inert (the element or an ancestor), whether it is in the viewport, and where it sits (task 24.2).
// Usage: node tools/probe-markup.ts <address> --state
import { chromium } from '@playwright/test';

const SHOWN_MAX = 400;
const MATCHES_MAX = 8;
const WAIT_MS = 3000;

const STATE_SELECTORS = [
  '[role=dialog]',
  'dialog',
  '[aria-modal]',
  '[id*=consent i]',
  '[id*=didomi i]',
  '[class*=cookie i]',
  '[class*=consent i]',
];
const STATE_MAX = 40;

const [address, ...selectors] = process.argv.slice(2);
if (address === undefined || selectors.length === 0) {
  console.error('Usage: node tools/probe-markup.ts <address> <selector> [<selector> ...]');
  console.error('   or: node tools/probe-markup.ts <address> --state');
  process.exit(1);
}
const stateMode = selectors[0] === '--state';

const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage();
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(WAIT_MS);
  if (stateMode) {
    for (const frame of page.frames()) {
      const where = frame === page.mainFrame() ? 'page' : `iframe ${frame.url().slice(0, 80)}`;
      const lines = await frame.evaluate(
        ([list, max]) => {
          const found = new Set<Element>();
          const roots: (Document | ShadowRoot)[] = [document];
          const inShadow = new Set<Element>();
          for (const root of roots) {
            for (const element of root.querySelectorAll('*')) {
              if (element.shadowRoot) roots.push(element.shadowRoot);
            }
          }
          for (const root of roots) {
            for (const element of root.querySelectorAll((list as string[]).join(','))) {
              found.add(element);
              if (root !== document) inShadow.add(element);
            }
            for (const element of root.querySelectorAll('*')) {
              const { position } = getComputedStyle(element);
              if ((position === 'fixed' || position === 'sticky') && element.querySelector('button, [role=button], a[role=button]')) {
                found.add(element);
                if (root !== document) inShadow.add(element);
              }
            }
          }
          const closest = (element: Element, name: string): boolean => {
            for (let node: Element | null = element; node; node = node.parentElement ?? ((node.getRootNode() as ShadowRoot).host ?? null)) {
              if (node.getAttribute(name) !== null && (name !== 'aria-hidden' || node.getAttribute(name) === 'true')) return true;
            }
            return false;
          };
          return [...found].slice(0, max as number).map((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            const inView = rect.bottom >= 0 && rect.right >= 0 && rect.top <= innerHeight && rect.left <= innerWidth;
            return [
              `<${element.localName}>`,
              `id=${element.id.slice(0, 40)}`,
              `class=${(element.getAttribute('class') ?? '').slice(0, 40)}`,
              `size=${Math.round(rect.width)}x${Math.round(rect.height)}`,
              `at=${Math.round(rect.left)},${Math.round(rect.top)}`,
              `css=${style.position}`,
              `display=${style.display}`,
              `visibility=${style.visibility}`,
              `opacity=${style.opacity}`,
              `aria-hidden=${closest(element, 'aria-hidden')}`,
              `inert=${closest(element, 'inert')}`,
              `inViewport=${inView}`,
              `shadow=${inShadow.has(element)}`,
              `textChars=${(element.textContent ?? '').trim().length}`,
            ].join(' ');
          });
        },
        [STATE_SELECTORS, STATE_MAX],
      );
      console.log(`## ${where} (${lines.length} shown)`);
      for (const line of lines) console.log(line);
    }
  } else {
    for (const selector of selectors) {
      const found = await page.$$eval(
        selector,
        (elements, [max, cut]) => elements.slice(0, max as number).map((element) => element.outerHTML.slice(0, cut as number)),
        [MATCHES_MAX, SHOWN_MAX],
      );
      console.log(`## ${selector} (${found.length} shown)`);
      for (const html of found) console.log(html);
    }
  }
} finally {
  await browser.close();
}
