// The facts for an "Is this safe?" check (task 27.4), read from the content script's own
// detectors with no AI_Model and no network. They hold names and numbers only: no field value, no
// page text, and no full address. The facts go to the Helper as data with the outline.
import { BRANDS } from '../scam/brands.ts';
import { brandLoginBrand } from '../scam/brand-login.ts';
import { lookalikeBrand } from '../scam/lookalike.ts';
import { knownSignOf, readRuleFindings } from '../scam/rules.ts';
import { readTechSupportFacts, techSupportScore } from '../scam/tech-support.ts';
import type { SafetyFacts } from '../shared/types.ts';

/**
 * The facts of this Page now. A trusted website (17.4) has no lookalike or sign-in mismatch,
 * as on the warning cards. `knownSigns` holds one fixed sentence for each rule-based warning of
 * task 27.8 that fires on the Page now. The tech-support score has no countdown history, because a
 * countdown needs ticks over time, so the fixed phrase, phone number, and full screen count.
 */
export function readSafetyFacts(doc: Document, host: string, isTrusted: (host: string) => boolean = () => false): SafetyFacts {
  const trusted = isTrusted(host);
  return {
    host,
    lookalikeBrand: trusted ? null : (lookalikeBrand(host, BRANDS)?.name ?? null),
    techSupportScore: techSupportScore(readTechSupportFacts(doc, new WeakMap())),
    brandLoginMismatch: brandLoginBrand(doc, host, BRANDS, isTrusted) !== null,
    knownSigns: readRuleFindings(doc).map(knownSignOf),
  };
}
