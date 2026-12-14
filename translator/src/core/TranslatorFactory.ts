import { GoogleTranslator } from '../adapters/GoogleTranslator';
import { LaratranslateTranslator } from '../adapters/LaratranslateTranslator';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockTranslator } from '../adapters/MockTranslator';
import { env } from './env';
import type { ITranslator, LlmOverride, TranslatorAppType } from './ITranslator';

export const TranslatorFactory = {
  /** `llm`, when given, replaces the env LLM for the LLM-based translator apps. */
  getTranslator(translatorApp: TranslatorAppType, llm?: LlmOverride): ITranslator {
    if (llm && (translatorApp === 'mistral' || translatorApp === 'gemini' || translatorApp === 'llm')) {
      return new LLMAdapter({ provider: llm.provider, model: llm.model });
    }
    switch (translatorApp) {
      case 'googletranslate':
        return new GoogleTranslator();
      case 'mock':
        return new MockTranslator();
      case 'laratranslate':
        return new LaratranslateTranslator();
      case 'mistral':
        return new LLMAdapter({ provider: 'mistral', model: env.LLM_MODEL });
      case 'gemini':
        return new LLMAdapter({ provider: 'gemini', model: env.LLM_MODEL });
      case 'llm':
        return new LLMAdapter({
          provider: env.LLM_PROVIDER,
          model: env.LLM_MODEL,
        });
      default:
        // Default to mock if unknown at runtime
        return new MockTranslator();
    }
  },
};
