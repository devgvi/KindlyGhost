/**
 * The Page_Key: the origin and path, with a trailing slash removed from any path other
 * than "/". The query and fragment are dropped, so reset tokens and session ids in them
 * never reach storage (design.md "Page_Key and Page_Outline").
 */
export function pageKeyOf(url: URL): string {
  const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname;
  return url.origin + path;
}
