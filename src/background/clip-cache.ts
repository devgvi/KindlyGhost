// Kept speech clips for fixed sentences (task 24.6). The service worker holds them in memory only:
// they go when it restarts. Each clip is keyed by the voice and the exact text. The oldest clip
// goes when there are more than `max`. A clip that is used again counts as new.
import type { SpeechResult } from '../helper/cloud-run.ts';

/** The most clips kept at once. */
export const CLIP_CACHE_MAX = 30;

export class ClipCache {
  readonly #clips = new Map<string, SpeechResult>();
  readonly #max: number;

  constructor(max: number = CLIP_CACHE_MAX) {
    this.#max = max;
  }

  /** The key for a voice and the exact text. */
  static key(voice: string, text: string): string {
    return `${voice}\n${text}`;
  }

  get size(): number {
    return this.#clips.size;
  }

  get(key: string): SpeechResult | undefined {
    const clip = this.#clips.get(key);
    if (clip !== undefined) {
      this.#clips.delete(key);
      this.#clips.set(key, clip);
    }
    return clip;
  }

  set(key: string, clip: SpeechResult): void {
    this.#clips.delete(key);
    this.#clips.set(key, clip);
    while (this.#clips.size > this.#max) {
      const oldest = this.#clips.keys().next();
      if (oldest.done === true) break;
      this.#clips.delete(oldest.value);
    }
  }

  clear(): void {
    this.#clips.clear();
  }
}
