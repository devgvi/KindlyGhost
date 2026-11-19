// The restricted.html popup (4.11): one short message and an OK button that closes it. The
// message is the Restricted_Page one, or a lookalike-address Scam_Warning (message.ts).
import { popupMessage } from './message.ts';
import { OK_LABEL } from './text.ts';

const message = document.getElementById('message');
const ok = document.getElementById('ok');
if (message) message.textContent = popupMessage(location.search);
if (ok) {
  ok.textContent = OK_LABEL;
  ok.addEventListener('click', () => window.close());
}
