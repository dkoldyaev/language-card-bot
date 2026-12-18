import type { LanguageCode } from '../types/language';

export type TranslatorAppType = 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini';

/** LLM chosen by the caller for this request, instead of the one in this service's env. */
export interface LlmOverride {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
}

/**
 * How the LLM is asked. standard: answered right away; flex: Gemini Flex inference (half price,
 * minutes of latency; other providers run at standard); batch: the provider's Batch API (half
 * price, may take up to ~24 h).
 */
export type LlmMode = 'standard' | 'flex' | 'batch';

export interface ITranslator {
  translate(texts: string[], sourceLang: LanguageCode, targetLang: LanguageCode): Promise<string[]>;
}
