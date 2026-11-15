// Spike 2.2: how Chrome handles presses on disabled controls, and how the overlay host
// behaves under a page's modal <dialog> and in full screen. FINDINGS.md records the results.
// Run from the repository root: node spikes/dom/probe.ts > spikes/dom/results.txt
// Options: --headed, --browser=chromium|chrome, and --probe=<part of a probe title>.
import { chromium, type Browser, type Page } from '@playwright/test';

/** How overlay.html moves and re-shows the overlay when a modal dialog or full screen starts or ends. */
type Strategy = 'none' | 're-show' | 'move' | 'move-and-re-show' | 'place';
type Row = Record<string, unknown>;
interface PageEvent {
  type: string;
  target: string;
  trusted: boolean;
  button: number;
  detail: number;
  pointerType: string | null;
}
interface Probe {
  host: HTMLElement;
  root: ShadowRoot;
  ghostButton: HTMLButtonElement;
  state: { ghostClicks: number; strategy: Strategy; restoreFocus: boolean; fellBack: boolean; dialogChanges: string[] };
  dialog: HTMLDialogElement;
  dialog2: HTMLDialogElement;
  showGhost: () => void;
}
declare global {
  interface Window {
    events: PageEvent[];
    probe: Probe;
  }
}

const option = (name: string): string | undefined =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const headed = process.argv.includes('--headed');
const BROWSERS = [
  { name: 'Playwright Chromium', channel: 'chromium' },
  { name: 'Google Chrome', channel: 'chrome' },
].filter((browser) => !option('browser') || browser.channel === option('browser'));
const pageUrl = (file: string): string => new URL(file, import.meta.url).href;

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

/** Five trusted presses on each control, counted by capture-phase listeners on window. */
async function probePresses(browser: Browser): Promise<Row[]> {
  const page = await browser.newPage();
  await page.goto(pageUrl('disabled-button.html'));
  const press =
    (selector: string, button: 'left' | 'right' = 'left') =>
    async (): Promise<void> => {
      const box = await page.locator(selector).boundingBox();
      if (!box) throw new Error(`${selector} has no box`);
      for (let count = 0; count < 5; count++) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button });
      }
    };
  const cases: [string, () => Promise<void>][] = [
    ['enabled button', press('#enabled')],
    ['disabled button', press('#disabled')],
    ['span inside a disabled button', press('#inner-span')],
    ['disabled submit input', press('#disabled-submit')],
    ['disabled text field', press('#disabled-text')],
    ['button in a disabled fieldset', press('#in-disabled-fieldset')],
    ['aria-disabled button', press('#aria-disabled')],
    ['disabled button, right mouse button', press('#disabled', 'right')],
    [
      'enabled button, 3 Enter and 2 Space presses',
      async () => {
        await page.focus('#enabled');
        for (const key of ['Enter', 'Enter', 'Enter', 'Space', 'Space']) await page.keyboard.press(key);
      },
    ],
  ];
  const rows: Row[] = [];
  for (const [name, act] of cases) {
    await page.evaluate(() => {
      window.events = [];
    });
    await act();
    const events = await page.evaluate(() => window.events);
    const of = (type: string): PageEvent[] => events.filter((event) => event.type === type);
    rows.push({
      case: name,
      pointerdown: of('pointerdown').length,
      mousedown: of('mousedown').length,
      click: of('click').length,
      pointerdownTargets: unique(of('pointerdown').map((event) => event.target)),
      pointerdownButtons: unique(of('pointerdown').map((event) => event.button)),
      clickDetails: unique(of('click').map((event) => event.detail)),
      clickPointerTypes: unique(of('click').map((event) => event.pointerType)),
      allTrusted: events.every((event) => event.trusted),
    });
  }
  await page.close();
  return rows;
}

/**
 * Whether the Ghost button's padding shows as pure white on screen, which means the overlay
 * is drawn in front of everything at that spot. The screenshot is decoded in the page.
 */
async function drawnInFront(page: Page, rect: { x: number; y: number; width: number }): Promise<boolean> {
  if (rect.width === 0) return false;
  const png = await page.screenshot({ clip: { x: rect.x + 4, y: rect.y + 4, width: 4, height: 4 } });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    if (!context) return false;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    for (let index = 0; index < data.length; index += 4) {
      if ((data[index] ?? 0) < 250 || (data[index + 1] ?? 0) < 250 || (data[index + 2] ?? 0) < 250) return false;
    }
    return true;
  }, png.toString('base64'));
}

/** How Chrome's accessibility tree, which screen readers use, shows the Ghost button. */
async function accessibility(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'window.probe.ghostButton' });
    if (!result.objectId) return 'not found';
    const { node } = await cdp.send('DOM.describeNode', { objectId: result.objectId });
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', {
      backendNodeId: node.backendNodeId,
      fetchRelatives: false,
    });
    const button = nodes[0];
    if (!button) return 'not in the tree';
    if (button.ignored) return `hidden (${(button.ignoredReasons ?? []).map((reason) => reason.name).join(', ')})`;
    return `exposed as ${String(button.role?.value)} "${String(button.name?.value)}"`;
  } finally {
    await cdp.detach();
  }
}

/** What the User can do with the Ghost button right now. It presses Tab, so it moves focus. */
async function overlayCheck(page: Page, label: string): Promise<Row> {
  const spot = await page.evaluate(() => {
    const { host, ghostButton, dialog, state } = window.probe;
    const rect = ghostButton.getBoundingClientRect();
    const top = rect.width > 0 ? document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) : null;
    const name = (element: Element | null | undefined): string | null =>
      element ? element.id || element.tagName.toLowerCase() : null;
    return {
      rect: { x: rect.x, y: rect.y, width: rect.width },
      rightBottom: `${Math.round(rect.right)},${Math.round(rect.bottom)}`,
      fullscreen: name(document.fullscreenElement),
      modalDialog: dialog.matches(':modal'),
      parent: name(host.parentElement),
      connected: host.isConnected,
      popoverOpen: host.matches(':popover-open'),
      fellBack: state.fellBack,
      top: name(top),
    };
  });
  const row: Row = {
    case: label,
    fullscreenElement: spot.fullscreen,
    modalDialogOpen: spot.modalDialog,
    hostParent: spot.parent,
    connected: spot.connected,
    popoverOpen: spot.popoverOpen,
    fellBack: spot.fellBack,
    hasBox: spot.rect.width > 0,
    ghostRightBottom: spot.rightBottom,
    drawnInFront: await drawnInFront(page, spot.rect),
    topElementAtGhost: spot.top,
    accessibility: await accessibility(page),
  };
  if (spot.rect.width > 0) {
    const before = await page.evaluate(() => window.probe.state.ghostClicks);
    await page.mouse.click(spot.rect.x + spot.rect.width / 2, spot.rect.y + 20);
    row.clickReachesGhost = (await page.evaluate(() => window.probe.state.ghostClicks)) > before;
  } else {
    row.clickReachesGhost = false;
  }
  row.canFocusGhost = await page.evaluate(() => {
    window.probe.ghostButton.focus();
    const focused = window.probe.root.activeElement === window.probe.ghostButton;
    window.probe.ghostButton.blur();
    return focused;
  });
  // overlay.html has about 15 Tab stops before the overlay.
  let tabReachesGhost = false;
  for (let press = 0; press < 40 && !tabReachesGhost; press++) {
    await page.keyboard.press('Tab');
    tabReachesGhost = await page.evaluate(() => window.probe.root.activeElement === window.probe.ghostButton);
  }
  row.tabReachesGhost = tabReachesGhost;
  return row;
}

/** A fresh tab with the overlay shown and the strategy set. */
async function openTab(browser: Browser, strategy: Strategy): Promise<Page> {
  const tab = await browser.newPage();
  await tab.goto(pageUrl('overlay.html'));
  await tab.evaluate((chosen) => {
    window.probe.state.strategy = chosen;
    window.probe.showGhost();
  }, strategy);
  await tab.bringToFront();
  return tab;
}

async function probeModalDialog(browser: Browser): Promise<Row[]> {
  const rows: Row[] = [];
  const first = await browser.newPage();
  await first.goto(pageUrl('overlay.html'));
  await first.focus('#page-button');
  await first.evaluate(() => window.probe.showGhost());
  rows.push({
    case: 'showPopover() leaves focus where it was',
    result: await first.evaluate(() => document.activeElement?.id === 'page-button'),
  });
  rows.push(await overlayCheck(first, 'overlay shown, no dialog'));
  await first.close();

  for (const strategy of ['none', 're-show', 'move', 'place'] as const) {
    const tab = await openTab(browser, strategy);
    await tab.evaluate(() => window.probe.dialog.showModal());
    rows.push(await overlayCheck(tab, `page opens a modal dialog, strategy ${strategy}`));
    if (strategy === 'move') {
      await tab.evaluate(() => {
        window.probe.state.strategy = 'none';
        window.probe.dialog.close();
      });
      rows.push(await overlayCheck(tab, 'page closes the dialog, overlay left inside it'));
    }
    if (strategy === 'place') {
      await tab.evaluate(() => window.probe.dialog2.showModal());
      rows.push(await overlayCheck(tab, 'second modal dialog opens on top, strategy place'));
      await tab.evaluate(() => window.probe.dialog2.close());
      rows.push(await overlayCheck(tab, 'second dialog closes, first still open, strategy place'));
      await tab.evaluate(() => window.probe.dialog.close());
      rows.push(await overlayCheck(tab, 'first dialog closes, strategy place'));
      rows.push({
        case: 'open-attribute changes seen by a MutationObserver',
        result: await tab.evaluate(() => window.probe.state.dialogChanges),
      });
      await tab.evaluate(() => window.probe.dialog.showModal());
      await tab.evaluate(() => {
        window.probe.dialog.close();
        window.probe.dialog.remove();
      });
      rows.push(await overlayCheck(tab, 'page closes and removes the dialog in one step, strategy place'));
    }
    await tab.close();
  }
  return rows;
}

/** Polls from Node until full screen starts or ends, for up to 3 seconds, then lets it settle. */
async function waitForFullscreen(page: Page, active: boolean): Promise<boolean> {
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await page.evaluate(() => document.fullscreenElement !== null)) === active) {
      await page.waitForTimeout(500);
      return true;
    }
    await page.waitForTimeout(100);
  }
  return false;
}

/**
 * Each run gets a fresh tab: after Tab presses in a tab, headless Chrome refused that
 * tab's next full-screen request.
 */
async function probeFullscreen(browser: Browser): Promise<Row[]> {
  const rows: Row[] = [];
  const runs: [string, Strategy][] = [
    ['player', 'none'],
    ['player', 're-show'],
    ['player', 'move'],
    ['player', 'place'],
    ['body', 're-show'],
    ['body', 'place'],
    ['root', 'none'],
    ['video', 're-show'],
    ['video', 'place'],
    ['frame', 'place'],
    ['custom-no-slot', 'place'],
    ['custom-with-slot', 'place'],
  ];
  for (const [target, strategy] of runs) {
    const tab = await openTab(browser, strategy);
    await tab.click(`[data-fullscreen="${target}"]`);
    const label = `full screen on ${target}, strategy ${strategy}`;
    if (!(await waitForFullscreen(tab, true))) {
      rows.push({ case: label, result: 'full screen did not start' });
    } else {
      rows.push(await overlayCheck(tab, label));
      if (strategy === 'place') {
        await tab.evaluate(() => document.exitFullscreen().catch(() => undefined));
        if (await waitForFullscreen(tab, false)) rows.push(await overlayCheck(tab, `full screen on ${target} ends, strategy place`));
      }
    }
    await tab.close();
  }
  for (const strategy of ['move', 'move-and-re-show', 'place'] as const) {
    const tab = await openTab(browser, strategy);
    await tab.evaluate(() => window.probe.ghostButton.focus());
    await tab.keyboard.press('f');
    const entered = await waitForFullscreen(tab, true);
    const kept = await tab.evaluate(() => window.probe.root.activeElement === window.probe.ghostButton);
    rows.push({
      case: `focus on the Ghost button when full screen starts, strategy ${strategy}`,
      result: !entered ? 'full screen did not start' : kept ? 'focus stays on the Ghost button' : 'focus leaves the overlay',
    });
    await tab.close();
  }
  return rows;
}

const PROBES: [string, (browser: Browser) => Promise<Row[]>][] = [
  ['Presses', probePresses],
  ['Modal dialog', probeModalDialog],
  ['Full screen', probeFullscreen],
];

for (const { name, channel } of BROWSERS) {
  const browser = await chromium.launch({ channel, headless: !headed });
  console.log(`\n## ${name} ${browser.version()} (${headed ? 'headed' : 'headless'})`);
  for (const [title, probe] of PROBES.filter(([title]) => title.toLowerCase().includes(option('probe') ?? ''))) {
    console.log(`\n### ${title}`);
    for (const row of await probe(browser)) console.log(JSON.stringify(row));
  }
  await browser.close();
}
