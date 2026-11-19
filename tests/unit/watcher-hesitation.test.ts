// @vitest-environment jsdom
// Checks Hesitation detection (design.md "Watcher"): which elements make an open
// Form_Or_Dialog, the re-check at most once per animation frame, and one Hesitation after
// hesitationMs without Meaningful_Input while a Form_Or_Dialog is open on a Visible_Page,
// counted from the later of that state's start and the last Meaningful_Input, scroll, or wheel.
// Only real forms (no search boxes, two boxes or a password) and dialogs on screen count. Criterion: 1.1.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HESITATION_MS, HESITATION_RANGE_MS } from '../../src/shared/constants.ts';
import { setGhostHost } from '../../src/shared/ghost-host.ts';
import { watchEvents, type EventWatcher } from '../../src/watcher/events.ts';
import { detectHesitation, isFormOrDialogOpen, type HesitationDetector } from '../../src/watcher/hesitation.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element;
}

describe('Form_Or_Dialog', () => {
  afterEach(() => {
    setGhostHost(null);
  });

  it.each<[string, string, boolean]>([
    ['a form with two text fields', '<form><label>Name <input></label><input type="email"><button>Send</button></form>', true],
    ['a form with only one text field', '<form><label>Name <input></label><button>Send</button></form>', false],
    ['a form with only a password field', '<form><input type="password"><button>Sign in</button></form>', true],
    ['two fields outside any form', '<input aria-label="Name"><div contenteditable>Dear Sam,</div>', true],
    ['a search box outside any form', '<input type="search" aria-label="Search">', false],
    [
      'search boxes of every kind',
      '<div role="search"><input></div><input name="q"><input placeholder="Search the news"><label>Query <input></label><input id="search">',
      false,
    ],
    ['an element the User can edit, on its own', '<div contenteditable>Dear Sam,</div>', false],
    [
      'a form with no field that takes typing',
      '<form><input type="checkbox"><select><option>UK</option></select><input readonly><input disabled><button>Go</button></form>',
      false,
    ],
    ['a hidden form', '<form hidden><input></form>', false],
    ['a form with visibility: hidden', '<form style="visibility: hidden"><input></form>', false],
    ['an open dialog', '<dialog open><p>Are you sure?</p><button>Yes</button></dialog>', true],
    ['a closed dialog', '<dialog><input></dialog>', false],
    ['an element with the dialog role', '<div role="dialog"><p>Pick a size</p><button>Small</button></div>', true],
    ['an element with the alertdialog role', '<div role="alertdialog"><p>Your time is nearly up</p><button>Stay</button></div>', true],
    ['a hidden element with the dialog role', '<div role="dialog" style="display: none"><button>OK</button></div>', false],
    ['a fixed cookie banner', '<div style="position: fixed"><p>We use <b>cookies</b>.</p><button>Accept all</button></div>', true],
    [
      'a sticky banner about privacy settings, in two spans',
      '<div style="position: sticky"><span>Privacy</span><span>settings</span><a role="button">OK</a></div>',
      true,
    ],
    ['a fixed cookie banner with no button', '<div style="position: fixed"><p>We use cookies.</p><a href="/cookies">More</a></div>', false],
    ['a fixed bar with a button and no cookie words', '<div style="position: fixed"><p>Free delivery today</p><button>Shop</button></div>', false],
    ['cookie words and a button that scroll with the page', '<div><p>We use cookies.</p><button>Accept all</button></div>', false],
    ['a fixed cookie-settings button on its own', '<button style="position: fixed">Cookie settings</button>', false],
    ['a fixed bar whose script reads cookies', '<div style="position: fixed"><script>document.cookie</script><button>Menu</button></div>', false],
    ['text, links, and buttons', '<h1>Opening times</h1><p>We open at 9.</p><a href="/map">Map</a><button>Print</button>', false],
  ])('treats %s as an open Form_Or_Dialog: %s', (_name, html, open) => {
    document.body.innerHTML = html;
    expect(isFormOrDialogOpen(document)).toBe(open);
  });

  it('leaves out the Ghost_UI host', () => {
    const host = document.createElement('div');
    host.setAttribute('role', 'dialog');
    host.attachShadow({ mode: 'closed' }).innerHTML = '<textarea></textarea><button>Close</button>';
    document.body.replaceChildren(host);
    expect(isFormOrDialogOpen(document)).toBe(true);
    setGhostHost(host);
    expect(isFormOrDialogOpen(document)).toBe(false);
  });
});

describe('Hesitation', () => {
  const PAGE = `
    <h1>Apply for a parking permit</h1>
    <form><label for="plate">Number plate</label><input id="plate"><label for="postcode">Postcode</label><input id="postcode"><button id="next" type="button">Next</button></form>
    <p id="text">It takes about 5 minutes.</p>`;

  /** Each event that the tests send, made the way the User's input makes it. */
  const MAKE = {
    keydown: () => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true }),
    pointerdown: () => new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 }),
    click: () => new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }),
    input: () => new InputEvent('input', { bubbles: true, composed: true }),
  };

  /** The User's own input aimed at #id, which Chrome marks as trusted. */
  function user(type: keyof typeof MAKE, id: string): void {
    dispatchTrusted(byId(id), MAKE[type]());
  }

  /** Lets the time pass, running the timers, animation frames, and MutationObserver callbacks due in it. */
  async function wait(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  /** Lets the MutationObserver see the changes so far, runs the next animation frame, and returns its time. */
  async function nextFrame(): Promise<number> {
    await Promise.resolve();
    vi.advanceTimersToNextFrame();
    return Date.now();
  }

  let hesitations: number[];                     // the time of each Hesitation the detector reports
  let detector: HesitationDetector;
  let watcher: EventWatcher;

  /** Starts the detector on the page as it is now, fed by the Watcher's event capture as task 4.6 will. */
  function start(hesitationMs = HESITATION_MS): HesitationDetector {
    detector = detectHesitation({ hesitationMs, onHesitation: (time) => hesitations.push(time) });
    watcher = watchEvents({ onEvent: detector.onEvent });
    return detector;
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    document.head.innerHTML = '';
    document.body.innerHTML = PAGE;
    hesitations = [];
  });

  afterEach(() => {
    watcher.stop();
    detector.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([HESITATION_MS, HESITATION_RANGE_MS.min])(
    'records one Hesitation %i ms after a Form_Or_Dialog is open on a Visible_Page, and none 1 ms before (1.1)',
    async (hesitationMs) => {
      start(hesitationMs).setVisible(true);
      await wait(hesitationMs - 1);
      expect(hesitations).toEqual([]);
      await wait(1);
      expect(hesitations).toEqual([T0 + hesitationMs]);
      await wait(10 * hesitationMs);
      expect(hesitations).toEqual([T0 + hesitationMs]);
    },
  );

  it('counts from the last Meaningful_Input, which other input does not move', async () => {
    start().setVisible(true);
    await wait(20_000);
    user('click', 'next');
    await wait(20_000);
    user('keydown', 'plate');                    // the last Meaningful_Input, at T0 + 40 s
    await wait(10_000);
    user('pointerdown', 'next');                 // a press comes before the click that may count
    user('click', 'text');                       // a click on text that is not part of a control
    byId('plate').dispatchEvent(MAKE.keydown()); // a key press that a Page script makes
    await wait(HESITATION_MS - 10_001);
    expect(hesitations).toEqual([]);
    await wait(1);
    expect(hesitations).toEqual([T0 + 40_000 + HESITATION_MS]);
  });

  it('records the next Hesitation only after a new Meaningful_Input', async () => {
    start().setVisible(true);
    await wait(5 * HESITATION_MS);
    expect(hesitations).toEqual([T0 + HESITATION_MS]);
    user('input', 'plate');
    await wait(HESITATION_MS);
    expect(hesitations).toEqual([T0 + HESITATION_MS, T0 + 6 * HESITATION_MS]);
  });

  it('counts from the animation frame after a Form_Or_Dialog opens, and stops while none is open', async () => {
    document.body.innerHTML = '<p>Our shop</p><dialog id="sizes"><p>Pick a size</p><button>Small</button></dialog>';
    start().setVisible(true);
    await wait(2 * HESITATION_MS);
    expect(hesitations).toEqual([]);             // no Form_Or_Dialog is open yet
    byId('sizes').setAttribute('open', '');
    await nextFrame();
    await wait(HESITATION_MS - 1_000);
    byId('sizes').removeAttribute('open');       // it closes before the time runs out
    await nextFrame();
    await wait(2 * HESITATION_MS);
    expect(hesitations).toEqual([]);
    byId('sizes').setAttribute('open', '');
    const opened = await nextFrame();
    await wait(HESITATION_MS - 1);
    expect(hesitations).toEqual([]);
    await wait(1);
    expect(hesitations).toEqual([opened + HESITATION_MS]);
  });

  it('counts only while the Page is a Visible_Page, from when it last became one', async () => {
    start();
    await wait(2 * HESITATION_MS);
    expect(hesitations).toEqual([]);             // the service worker has not yet said that it is a Visible_Page
    detector.setVisible(true);
    await wait(HESITATION_MS - 1);
    detector.setVisible(false);
    await wait(2 * HESITATION_MS);
    expect(hesitations).toEqual([]);
    detector.setVisible(true);
    const shown = Date.now();
    await wait(10_000);
    detector.setVisible(true);                   // the same answer again changes nothing
    await wait(HESITATION_MS - 10_000);
    expect(hesitations).toEqual([shown + HESITATION_MS]);
  });

  it('re-checks the Page at most once per animation frame', async () => {
    start();
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame');
    for (const change of [' More words.', ' And more.', ' The end.']) {
      byId('text').append(change);
      await Promise.resolve();                   // the MutationObserver hears of each change on its own
    }
    byId('plate').setAttribute('placeholder', 'AB12 CDE');
    await Promise.resolve();
    expect(frames).toHaveBeenCalledTimes(1);
    vi.advanceTimersToNextFrame();
    byId('text').append(' Thank you.');
    await Promise.resolve();
    expect(frames).toHaveBeenCalledTimes(2);
  });

  it('checks the Page again when the time runs out, so a form that a style sheet hid records nothing', async () => {
    document.head.innerHTML = '<style></style>';
    start().setVisible(true);
    await wait(1_000);
    const sheet = document.styleSheets.item(0);
    if (!sheet) throw new Error('The page has no style sheet.');
    sheet.insertRule('form { display: none }');  // changes no DOM node, so the MutationObserver sees nothing
    await wait(HESITATION_MS);
    expect(hesitations).toEqual([]);
  });

  describe('only real forms and dialogs on screen, and scrolling (task 20.1)', () => {
    const ARTICLE = `
      <header><form role="search"><input name="q" aria-label="Search"><button>Go</button></form></header>
      <article><h1>Ten easy walks</h1><p id="text">The first walk starts at the bridge.</p></article>`;

    /** Puts every element `top` px down the viewport, as if the page were scrolled to there. */
    function placeAt(top: number): void {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: top, left: 0, top, right: 300, bottom: top + 40, width: 300, height: 40, toJSON: () => ({}) });
    }

    /** A trusted scroll of the Page itself, which fires at the document. */
    function scroll(): void {
      dispatchTrusted(document, new Event('scroll'));
    }

    it('records no Hesitation on an article with a search bar', async () => {
      document.body.innerHTML = ARTICLE;
      start().setVisible(true);
      await wait(3 * HESITATION_MS);
      expect(hesitations).toEqual([]);
    });

    it('records no Hesitation for a form with a single name box', async () => {
      document.body.innerHTML = '<form><label>Your name <input></label><button>Send</button></form>';
      start().setVisible(true);
      await wait(3 * HESITATION_MS);
      expect(hesitations).toEqual([]);
    });

    it('records no Hesitation for a real form below the viewport until it scrolls into view', async () => {
      placeAt(innerHeight + 500);
      start().setVisible(true);
      await wait(3 * HESITATION_MS);
      expect(hesitations).toEqual([]);
      placeAt(200);
      scroll();
      const shown = await nextFrame();
      await wait(HESITATION_MS - 1);
      expect(hesitations).toEqual([]);
      await wait(1);
      expect(hesitations).toEqual([shown + HESITATION_MS]);
    });

    it('records a Hesitation at the threshold for a real form on screen', async () => {
      placeAt(100);
      start().setVisible(true);
      await wait(HESITATION_MS - 1);
      expect(hesitations).toEqual([]);
      await wait(1);
      expect(hesitations).toEqual([T0 + HESITATION_MS]);
    });

    it('starts the pause again at each scroll or wheel, without Meaningful_Input', async () => {
      start().setVisible(true);
      await wait(HESITATION_MS - 1_000);
      scroll();
      await wait(HESITATION_MS - 1_000);
      dispatchTrusted(byId('text'), new WheelEvent('wheel', { bubbles: true, composed: true, deltaY: 100 }));
      const wheeled = Date.now();
      await wait(HESITATION_MS - 1);
      expect(hesitations).toEqual([]);
      await wait(1);
      expect(hesitations).toEqual([wheeled + HESITATION_MS]);
    });

    it('still counts an open dialog on a page with only a search bar', async () => {
      document.body.innerHTML = `${ARTICLE}<dialog open><p>Join our mailing list</p><button>No thanks</button></dialog>`;
      start().setVisible(true);
      await wait(HESITATION_MS);
      expect(hesitations).toEqual([T0 + HESITATION_MS]);
    });
  });

  it('records nothing after stop()', async () => {
    start().setVisible(true);
    detector.stop();
    detector.setVisible(false);
    detector.setVisible(true);
    user('input', 'plate');
    await wait(2 * HESITATION_MS);
    expect(hesitations).toEqual([]);
  });
});
