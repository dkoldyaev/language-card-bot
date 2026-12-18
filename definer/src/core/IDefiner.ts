import type { LanguageCode } from '../types/language';

export type DefinerAppType = 'mistral' | 'gemini' | 'mock' | 'freedictionary' | 'llm';

/** LLM chosen by the caller for this request, instead of the one in this service's env. */
export interface LlmOverride {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
}

/**
 * How the LLM is asked. standard and flex: each request is a queued job answered right away, flex
 * at Gemini Flex inference (half price, minutes of latency; other providers run at standard);
 * batch: the provider's Batch API (half price, may take up to ~24 h).
 */
export type LlmMode = 'standard' | 'flex' | 'batch';

export interface DefinitionItem {
  text: string;
  tags: string[];
  partOfSpeech: string | null;
  levels: string[];
}

export interface IDefiner {
  define(text: string, language: LanguageCode): Promise<DefinitionItem[]>;
  defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]>;
}

