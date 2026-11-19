// jsdom does no layout, so it has no Element.checkVisibility(). This adds a stand-in that
// follows the CSSOM View rules as far as jsdom's computed styles can tell. An element is not
// visible when it is not in the document, has display: contents, or it or an ancestor has
// display: none, or an ancestor has content-visibility: hidden. The visibilityProperty and
// opacityProperty options, and their older names, add the visibility and opacity checks.
// contentVisibilityAuto is ignored, and slots are not followed: the top of a shadow tree counts
// the shadow host as its parent. It works only in Vitest's jsdom environment.

/** The element's parent in the flat tree, near enough. */
function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function isVisible(target: Element, options: CheckVisibilityOptions): boolean {
  if (!target.isConnected) return false;
  const own = getComputedStyle(target);
  if (own.display === 'contents') return false;
  const visibilityCheck = options.visibilityProperty === true || options.checkVisibilityCSS === true;
  if (visibilityCheck && (own.visibility === 'hidden' || own.visibility === 'collapse')) return false;
  const opacityCheck = options.opacityProperty === true || options.checkOpacity === true;
  for (let element: Element | null = target; element !== null; element = parentOf(element)) {
    const style = getComputedStyle(element);
    if (style.display === 'none') return false;
    if (opacityCheck && style.opacity === '0') return false;
    if (element !== target && style.getPropertyValue('content-visibility') === 'hidden') return false;
  }
  return true;
}

function checkVisibility(this: Element, options: CheckVisibilityOptions = {}): boolean {
  return isVisible(this, options);
}

/** Adds the stand-in when Element.checkVisibility() is missing, and returns a function that takes it away. */
export function installCheckVisibility(): () => void {
  if ('checkVisibility' in Element.prototype) return () => undefined;
  Object.defineProperty(Element.prototype, 'checkVisibility', { value: checkVisibility, configurable: true, writable: true });
  return () => {
    Reflect.deleteProperty(Element.prototype, 'checkVisibility');
  };
}
