import { z } from 'zod';
import type { ITranslator } from '../core/ITranslator';
import { generateStructured } from '../core/llm_client';
import type { LanguageCode } from '../types/language';

const translationsAnswerSchema = z.strictObject({
  translations: z.array(z.string()).describe('The translated texts in the target language in the exact same order'),
});

export interface LLMAdapterOptions {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
  llmServiceUrl: string;
}

export class LLMAdapter implements ITranslator {
  private provider: 'mistral' | 'gemini' | 'mock';
  private model: string;
  private llmServiceUrl: string;

  constructor(options: LLMAdapterOptions) {
    this.provider = options.provider;
    this.model = options.model;
    this.llmServiceUrl = options.llmServiceUrl;
  }

  async translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }

    const prompt = `Please translate the following array of texts from "${sourceLang}" into "${targetLang}". Return only the translations in the exact same order as the input array, without explanations.\n\nTexts:\n${JSON.stringify(texts, null, 2)}`;

    const { translations } = await generateStructured(this.llmServiceUrl, translationsAnswerSchema, prompt, {
      provider: this.provider,
      model: this.model,
    });
    if (translations.length !== texts.length) {
      throw new Error(`LLM returned ${translations.length} translation(s) for ${texts.length} text(s)`);
    }
    return translations;
  }
}

export { LLMAdapter as LLMTranslator };
