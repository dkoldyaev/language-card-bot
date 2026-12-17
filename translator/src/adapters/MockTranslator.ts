import type { ITranslator } from '../core/ITranslator';
import type { LanguageCode } from '../types/language';

export class MockTranslator implements ITranslator {
  constructor(private readonly delayMs: number) {}

  async translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]> {
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));

    return texts.map((text) => `[MOCK: ${sourceLang} -> ${targetLang}] ${text}`);
  }
}
