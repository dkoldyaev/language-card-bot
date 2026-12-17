import { env } from '../core/env';
import type { DefinitionItem, IDefiner } from '../core/IDefiner';
import type { LanguageCode } from '../types/language';

/** A word starting with this gets no definitions, like a typo a real definer does not know. */
export const MOCK_UNKNOWN_PREFIX = 'nodef';
/** A word starting with this makes the definer fail, like an outage of a real one. */
export const MOCK_FAILING_PREFIX = 'faildef';

export class MockDefiner implements IDefiner {
  async define(text: string, language: LanguageCode): Promise<DefinitionItem[]> {
    const [result] = await this.defineBatch([text], language);
    return result;
  }

  async defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    let delay = Math.floor(Math.random() * 1300) + 200; // Random delay between 200ms and 1500ms
    if (env.MOCK_TIMEOUT !== undefined) {
      delay = parseInt(env.MOCK_TIMEOUT, 10);
      if (Number.isNaN(delay)) delay = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    // Ways to see the app handle a definer that fails or knows no meaning, without a real one.
    if (texts.some((text) => text.startsWith(MOCK_FAILING_PREFIX))) {
      throw new Error(`Mock definer failure for words starting with "${MOCK_FAILING_PREFIX}"`);
    }
    return texts.map((text) => text.startsWith(MOCK_UNKNOWN_PREFIX) ? [] : [
      {
        text: `[Mock] Definition 1 for ${text} in ${language}`,
        tags: ['general', 'common'],
        partOfSpeech: 'noun',
        levels: ['A1', 'A2'],
      },
      {
        text: `[Mock] Definition 2 for ${text} in ${language}`,
        tags: ['informal'],
        partOfSpeech: 'verb',
        levels: ['B1'],
      },
    ]);
  }
}
