import { GoogleTranslator } from '../adapters/GoogleTranslator';
import { LaratranslateTranslator } from '../adapters/LaratranslateTranslator';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockTranslator } from '../adapters/MockTranslator';
import { env } from './env';
import type { ITranslator, LlmOverride, TranslatorAppType } from './ITranslator';

export const TranslatorFactory = {
  /** `llm`, when not null, replaces the env LLM for the LLM-based translator apps. */
  getTranslator(translatorApp: TranslatorAppType, llm: LlmOverride | null): ITranslator {
    if (llm && (translatorApp === 'mistral' || translatorApp === 'gemini' || translatorApp === 'llm')) {
      return new LLMAdapter({ provider: llm.provider, model: llm.model, llmServiceUrl: env.LLM_SERVICE_URL });
    }
    switch (translatorApp) {
      case 'googletranslate':
        return new GoogleTranslator();
      case 'mock':
        return new MockTranslator();
      case 'laratranslate':
        return new LaratranslateTranslator();
      case 'mistral':
        return new LLMAdapter({ provider: 'mistral', model: env.LLM_MODEL, llmServiceUrl: env.LLM_SERVICE_URL });
      case 'gemini':
        return new LLMAdapter({ provider: 'gemini', model: env.LLM_MODEL, llmServiceUrl: env.LLM_SERVICE_URL });
      case 'llm':
        return new LLMAdapter({
          provider: env.LLM_PROVIDER,
          model: env.LLM_MODEL,
          llmServiceUrl: env.LLM_SERVICE_URL,
        });
    }
  },
};
