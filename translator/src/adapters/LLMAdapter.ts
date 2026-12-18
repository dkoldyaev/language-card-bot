import { z } from 'zod';
import type { ITranslator } from '../core/ITranslator';
import type { AskLlm, LlmTarget } from '../core/llm_client';
import type { LanguageCode } from '../types/language';

const translationsAnswerSchema = z.strictObject({
  translations: z.array(z.string()).describe('The translated texts in the target language in the exact same order'),
});

export interface LLMAdapterOptions {
  llm: LlmTarget;
  /** How the LLM is asked: right away or through a provider batch job. */
  ask: AskLlm;
}

export class LLMAdapter implements ITranslator {
  private llm: LlmTarget;
  private ask: AskLlm;

  constructor(options: LLMAdapterOptions) {
    this.llm = options.llm;
    this.ask = options.ask;
  }

  async translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }

    const prompt = `Please translate the following array of texts from "${sourceLang}" into "${targetLang}". Return only the translations in the exact same order as the input array, without explanations.\n\nTexts:\n${JSON.stringify(texts, null, 2)}`;

    const { translations } = await this.ask(translationsAnswerSchema, prompt, this.llm);
    if (translations.length !== texts.length) {
      throw new Error(`LLM returned ${translations.length} translation(s) for ${texts.length} text(s)`);
    }
    return translations;
  }
}

export { LLMAdapter as LLMTranslator };
