// The built-in sample Page_Outline for the Caregiver_Panel's "Try the helper" buttons (task 21.4;
// 7.5, 7.11, 7.14). It is a short library newsletter sign-up form with a cookie banner, written
// by hand, so a test sends no real page to any AI and holds no field values.
import type { PageOutline } from '../shared/types.ts';

export const SAMPLE_OUTLINE: PageOutline = {
  domain: 'library.example',
  title: 'Sign up for the library newsletter',
  headings: [{ level: 1, text: 'Sign up for the library newsletter' }],
  text: ['Get news about books and events at your library each month.'],
  forms: [
    {
      selector: '#newsletter',
      fields: [
        { selector: '#name', label: 'Your name', type: 'text', autocomplete: 'name', required: true, filled: false, kind: null, hasError: false },
        { selector: '#email', label: 'Email address', type: 'email', autocomplete: 'email', required: true, filled: false, kind: null, hasError: false },
        { selector: '#agree', label: 'I agree to get emails from the library', type: 'checkbox', required: true, filled: false, kind: null, hasError: false },
      ],
      buttons: [{ selector: '#sign-up', label: 'Sign up', submit: true }],
    },
  ],
  dialogs: [
    {
      selector: '#cookies',
      text: 'We use cookies to make this website work.',
      cookie: true,
      buttons: [
        { selector: '#accept-all', label: 'Accept all' },
        { selector: '#reject-all', label: 'Reject all' },
      ],
    },
  ],
  buttons: [],
  links: [],
  formErrors: [],
};
