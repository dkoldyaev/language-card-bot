import type { LanguageCode } from '../types/language';

export type DefinerAppType = 'mistral' | 'gemini' | 'mock' | 'freedictionary' | 'llm';

/** LLM chosen by the caller for this request, instead of the one in this service's env. */
export interface LlmOverride {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
}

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

