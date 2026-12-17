import { env } from '../core/env';
import type { ITranslator } from '../core/ITranslator';
import type { LanguageCode } from '../types/language';

export class MockTranslator implements ITranslator {
  async translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]> {
    await new Promise((resolve) => setTimeout(resolve, env.MOCK_TIMEOUT));

    return texts.map((text) => `[MOCK: ${sourceLang} -> ${targetLang}] ${text}`);
  }
}
