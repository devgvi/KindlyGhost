// The restricted.html popup's message for its query string. The service worker opens the popup
// with `?warning=lookalike&brand=<name>` for a lookalike address whose Page did not load (8.1).
// Only a Brand_List name is shown, so nothing in an address can put other text here.
import { BRANDS } from '../scam/brands.ts';
import { LOOKALIKE_ERROR_MESSAGE, RESTRICTED_MESSAGE } from './text.ts';

export function popupMessage(search: string): string {
  const params = new URLSearchParams(search);
  const brand = BRANDS.find(({ name }) => name === params.get('brand'));
  if (params.get('warning') === 'lookalike' && brand !== undefined) return LOOKALIKE_ERROR_MESSAGE.replace('<brand>', brand.name);
  return RESTRICTED_MESSAGE;
}
