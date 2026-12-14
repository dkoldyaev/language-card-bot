import type { LanguageCode } from '../types/language';

export type TranslatorAppType = 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini';

/** LLM chosen by the caller for this request, instead of the one in this service's env. */
export interface LlmOverride {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
}

export interface ITranslator {
  translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]>;
}
